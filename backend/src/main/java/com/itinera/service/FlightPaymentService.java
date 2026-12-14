package com.itinera.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.itinera.model.FlightBooking;
import com.itinera.model.Payment;
import com.itinera.model.PlatformSettings;
import com.itinera.model.User;
import com.itinera.repository.FlightBookingRepository;
import com.itinera.repository.PaymentRepository;
import com.itinera.repository.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.UUID;

// Orchestrates Cashfree payment for the Flights "Book & Pay Now" (Instant
// Book) path - a meaningfully different shape from PaymentService's package
// flow, because "fulfilling" the order means calling a live supplier
// (TripJack) *after* payment succeeds, not just flipping a DB row.
//
// The whole TripJack book call happens server-side, triggered by
// reconcileStatus (from the webhook or the status-poll endpoint), not by the
// client - if the customer closes the browser tab right after paying, the
// ticket still gets issued. See the plan doc for why.
@Service
public class FlightPaymentService {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

    // Matches PaymentService's RETURN_URL exactly, plus a type marker so
    // PaymentStatusScreen knows to poll the flight-orders endpoint and show
    // flight-appropriate copy instead of assuming a package order.
    private static final String RETURN_URL =
            "https://myitineri.com/payment-return?order_id={order_id}&type=flight";

    // TripJack's documented wait before Booking Detail is reliable - see the
    // identical constant/comment on FlightBookingScreen.js. Server-side now
    // too, since this call moved here from the client.
    private static final long BOOKING_DETAILS_DELAY_MS = 5000;

    private final PaymentRepository paymentRepository;
    private final FlightBookingRepository flightBookingRepository;
    private final UserRepository userRepository;
    private final CouponService couponService;
    private final MarkupService markupService;
    private final PlatformSettingsService platformSettingsService;
    private final CashfreeClient cashfreeClient;
    private final TripJackClient tripJackClient;

    public FlightPaymentService(PaymentRepository paymentRepository,
                                FlightBookingRepository flightBookingRepository,
                                UserRepository userRepository,
                                CouponService couponService,
                                MarkupService markupService,
                                PlatformSettingsService platformSettingsService,
                                CashfreeClient cashfreeClient,
                                TripJackClient tripJackClient) {
        this.paymentRepository = paymentRepository;
        this.flightBookingRepository = flightBookingRepository;
        this.userRepository = userRepository;
        this.couponService = couponService;
        this.markupService = markupService;
        this.platformSettingsService = platformSettingsService;
        this.cashfreeClient = cashfreeClient;
        this.tripJackClient = tripJackClient;
    }

    // bookingBody is exactly buildBookingBody()'s output from
    // FlightBookingScreen.js (bookingId, travellerInfo, deliveryInfo,
    // gstInfo?, contactInfo?) - forwarded to TripJack byte-for-byte later,
    // the same way FlightController already does for every other flights
    // endpoint. totalWithSsr/insuranceAmount are the supplier-facing
    // figures and are trusted from the client same as the rest of this
    // app's flights integration already does (live TripJack/TripSafe
    // pricing, nothing locally stored to validate against) - markup and the
    // convenience fee, which ARE backed by our own DB, are recomputed here
    // rather than trusted.
    public record CreateOrderRequest(
            JsonNode bookingBody,
            BigDecimal totalWithSsr,
            BigDecimal insuranceAmount,
            String markupCategory,
            String couponCode,
            String routeSummary,
            String airlineCode
    ) {}

    public record CreateOrderResult(String orderId, String paymentSessionId, BigDecimal amount, String currency) {}

    @Transactional
    public CreateOrderResult createOrder(Long userId, CreateOrderRequest request) {
        if (request.bookingBody() == null || !request.bookingBody().hasNonNull("bookingId")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Missing booking details.");
        }
        BigDecimal totalWithSsr = request.totalWithSsr();
        if (totalWithSsr == null || totalWithSsr.compareTo(BigDecimal.ZERO) <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid fare amount.");
        }
        BigDecimal insuranceAmount = request.insuranceAmount() == null ? BigDecimal.ZERO : request.insuranceAmount();

        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User not found"));

        int travellerCount = request.bookingBody().path("travellerInfo").isArray()
                ? request.bookingBody().get("travellerInfo").size() : 1;

        // Recomputed server-side from our own DB, not trusted from the
        // client - same split PaymentService/CouponController already use:
        // the supplier fare is live/unvalidatable locally, but our own
        // margin (markup + convenience fee) is ours to compute correctly.
        BigDecimal markupAmount = markupService.markupFor(
                "FLIGHT", request.markupCategory(), "", totalWithSsr, travellerCount);
        PlatformSettings settings = platformSettingsService.get();
        BigDecimal convenienceFee = settings.getFlightConvenienceFee() == null
                ? BigDecimal.ZERO : BigDecimal.valueOf(settings.getFlightConvenienceFee());

        BigDecimal orderAmount = totalWithSsr.add(insuranceAmount).add(markupAmount).add(convenienceFee);
        String orderId = "FLT" + UUID.randomUUID().toString().replace("-", "").substring(0, 20).toUpperCase();

        BigDecimal discount = BigDecimal.ZERO;
        String appliedCouponCode = null;
        String couponCode = request.couponCode();
        if (couponCode != null && !couponCode.isBlank()) {
            // Only markup + convenience fee are ours to discount - the
            // supplier's reviewed fare (totalWithSsr) must reach TripJack
            // untouched or Book/Confirm-Book rejects with errCode 1015.
            // Mirrors CouponController.discountableMargin's FLIGHT branch.
            BigDecimal discountableAmount = markupAmount.add(convenienceFee);
            try {
                var redemption = couponService.redeem(
                        couponCode, orderAmount, discountableAmount, "FLIGHT", userId, orderId);
                discount = redemption.getDiscountAmount();
                appliedCouponCode = redemption.getCouponCode();
            } catch (IllegalArgumentException ex) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, ex.getMessage());
            }
        }

        BigDecimal payableAmount = orderAmount.subtract(discount).setScale(2, RoundingMode.HALF_UP);
        if (payableAmount.compareTo(BigDecimal.ZERO) <= 0) {
            if (appliedCouponCode != null) {
                couponService.release(orderId);
            }
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Order amount must be greater than zero.");
        }

        ObjectNode pendingPayload = OBJECT_MAPPER.createObjectNode();
        pendingPayload.set("bookingBody", request.bookingBody());
        pendingPayload.put("totalWithSsr", totalWithSsr);
        pendingPayload.put("insuranceAmount", insuranceAmount);
        pendingPayload.put("markupAmount", markupAmount);
        pendingPayload.put("convenienceFee", convenienceFee);
        pendingPayload.put("discountAmount", discount);
        pendingPayload.put("customerTotal", payableAmount);
        if (appliedCouponCode != null) {
            pendingPayload.put("couponCode", appliedCouponCode);
        }
        if (request.routeSummary() != null) {
            pendingPayload.put("routeSummary", request.routeSummary());
        }
        if (request.airlineCode() != null) {
            pendingPayload.put("airlineCode", request.airlineCode());
        }

        Payment payment = new Payment();
        payment.setUser(user);
        payment.setCfOrderId(orderId);
        payment.setAmount(payableAmount);
        payment.setCurrency("INR");
        payment.setStatus(Payment.PaymentStatus.PENDING);
        payment.setCouponCode(appliedCouponCode);
        try {
            payment.setPendingPayload(OBJECT_MAPPER.writeValueAsString(pendingPayload));
        } catch (Exception ex) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Unable to prepare this booking.");
        }
        payment = paymentRepository.save(payment);

        // Any failure from here rolls back Payment + the coupon's claimed
        // redemption slot together, same as PaymentService.createOrder.
        JsonNode orderResponse = cashfreeClient.createOrder(
                orderId,
                payableAmount,
                "user_" + user.getId(),
                user.getPhone(),
                user.getEmail(),
                user.getName(),
                RETURN_URL
        );

        String paymentSessionId = orderResponse == null || orderResponse.get("payment_session_id") == null
                ? null : orderResponse.get("payment_session_id").asText();
        if (paymentSessionId == null) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Cashfree did not return a payment session.");
        }
        if (orderResponse.get("cf_order_id") != null) {
            payment.setCfInternalOrderId(orderResponse.get("cf_order_id").asText());
            paymentRepository.save(payment);
        }

        return new CreateOrderResult(orderId, paymentSessionId, payableAmount, "INR");
    }

    // Webhook/poll entry point. Unlike PaymentService's version, "success"
    // here doesn't just mean "settle a DB row" - it means claim this order
    // (see PaymentRepository.claimStatus), call TripJack's real Book API,
    // and only then resolve to SUCCESS (ticketed) or FAILED (refunded).
    @Transactional
    public Payment reconcileStatus(String orderId, String gatewayStatus, String cfPaymentId, String rawStatus) {
        Payment payment = paymentRepository.findByCfOrderId(orderId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown order: " + orderId));

        if (payment.getStatus() != Payment.PaymentStatus.PENDING) {
            // Already resolved, or another request currently owns it
            // (PROCESSING) - never reprocess, that's exactly what would
            // double-book a real flight.
            return payment;
        }

        String status = gatewayStatus == null ? "" : gatewayStatus.toUpperCase();
        boolean success = status.equals("SUCCESS") || status.equals("PAID");
        boolean terminalFailure = status.equals("FAILED") || status.equals("USER_DROPPED")
                || status.equals("EXPIRED") || status.equals("TERMINATED") || status.equals("CANCELLED");

        if (!success && !terminalFailure) {
            return payment;
        }

        if (!success) {
            // Cashfree payment itself never succeeded - nothing was ever
            // sent to TripJack, so there's nothing to undo beyond our own
            // records.
            payment.setStatus(Payment.PaymentStatus.FAILED);
            payment.setRawStatus(rawStatus);
            payment.setPendingPayload(null);
            if (cfPaymentId != null) {
                payment.setCfPaymentId(cfPaymentId);
            }
            paymentRepository.save(payment);
            if (payment.getCouponCode() != null) {
                couponService.release(orderId);
            }
            return payment;
        }

        // Claim before calling TripJack - see PaymentRepository.claimStatus.
        int claimed = paymentRepository.claimStatus(
                payment.getId(), Payment.PaymentStatus.PENDING, Payment.PaymentStatus.PROCESSING);
        if (claimed == 0) {
            // Another request already claimed it between the read above and
            // here - back off rather than risk a second TripJack call.
            return paymentRepository.findByCfOrderId(orderId).orElse(payment);
        }
        if (cfPaymentId != null) {
            payment.setCfPaymentId(cfPaymentId);
        }
        payment.setRawStatus(rawStatus);

        try {
            fulfillFlightBooking(payment);
        } catch (Exception ex) {
            // Any failure fulfilling the flight (TripJack rejected it, a
            // network error, anything) refunds the customer and marks this
            // order FAILED - never leave it stuck in PROCESSING on an
            // exception, or the customer's money is held with no recourse.
            refundAndFail(payment, "Flight booking failed: " + ex.getMessage());
        }

        return paymentRepository.findByCfOrderId(orderId).orElse(payment);
    }

    // Deserializes the stashed request, calls TripJack's real Book API, and
    // on success creates the FlightBooking row - the exact same sequence
    // FlightBookingScreen.js's handleInstantBook used to run client-side
    // (book -> wait 5s -> booking-details -> persist), just server-side now.
    private void fulfillFlightBooking(Payment payment) throws Exception {
        JsonNode stashed = OBJECT_MAPPER.readTree(payment.getPendingPayload());
        JsonNode bookingBody = stashed.get("bookingBody");
        BigDecimal totalWithSsr = new BigDecimal(stashed.get("totalWithSsr").asText());
        BigDecimal insuranceAmount = stashed.has("insuranceAmount")
                ? new BigDecimal(stashed.get("insuranceAmount").asText()) : BigDecimal.ZERO;
        String bookingId = bookingBody.get("bookingId").asText();

        ObjectNode tripjackPayload = bookingBody.deepCopy();
        ObjectNode paymentInfo = OBJECT_MAPPER.createObjectNode();
        paymentInfo.put("amount", totalWithSsr.add(insuranceAmount));
        ArrayNode paymentInfos = OBJECT_MAPPER.createArrayNode();
        paymentInfos.add(paymentInfo);
        tripjackPayload.set("paymentInfos", paymentInfos);

        JsonNode bookResponse = tripJackClient.post("/oms/v1/air/book", tripjackPayload);
        if (!tripJackCallSucceeded(bookResponse)) {
            refundAndFail(payment, extractTripJackError(bookResponse, "TripJack declined this booking."));
            return;
        }

        Thread.sleep(BOOKING_DETAILS_DELAY_MS);

        ObjectNode detailsRequest = OBJECT_MAPPER.createObjectNode();
        detailsRequest.put("bookingId", bookingId);
        JsonNode details = tripJackClient.post("/oms/v1/booking-details", detailsRequest);

        FlightBooking flightBooking = new FlightBooking();
        flightBooking.setUser(payment.getUser());
        flightBooking.setTripjackBookingId(bookingId);
        flightBooking.setRouteSummary(stashed.path("routeSummary").asText(null));
        flightBooking.setAirlineCode(stashed.path("airlineCode").asText(null));
        flightBooking.setTotalFare(details != null && details.path("order").hasNonNull("amount")
                ? new BigDecimal(details.get("order").get("amount").asText()) : totalWithSsr);
        flightBooking.setMarkupAmount(new BigDecimal(stashed.get("markupAmount").asText()));
        flightBooking.setConvenienceFee(new BigDecimal(stashed.get("convenienceFee").asText()));
        flightBooking.setCouponCode(payment.getCouponCode());
        flightBooking.setDiscountAmount(new BigDecimal(stashed.get("discountAmount").asText()));
        flightBooking.setCustomerTotal(payment.getAmount());
        flightBooking.setStatus(details != null && details.path("order").hasNonNull("status")
                ? details.get("order").get("status").asText() : "SUCCESS");
        flightBooking.setPayment(payment);
        flightBookingRepository.save(flightBooking);

        payment.setStatus(Payment.PaymentStatus.SUCCESS);
        payment.setPendingPayload(null);
        paymentRepository.save(payment);
    }

    private void refundAndFail(Payment payment, String reason) {
        try {
            cashfreeClient.createRefund(payment.getCfOrderId(), payment.getAmount(), reason);
        } catch (Exception refundEx) {
            // The refund call itself failing is a real problem (customer
            // paid, no ticket, no refund triggered) but must not prevent
            // marking the order FAILED - that would leave it stuck in
            // PROCESSING forever with no automatic retry. rawStatus records
            // what happened for manual follow-up.
            payment.setRawStatus("REFUND_FAILED: " + refundEx.getMessage());
        }
        payment.setStatus(Payment.PaymentStatus.FAILED);
        payment.setPendingPayload(null);
        paymentRepository.save(payment);
        if (payment.getCouponCode() != null) {
            couponService.release(payment.getCfOrderId());
        }
    }

    private boolean tripJackCallSucceeded(JsonNode response) {
        if (response == null) return false;
        JsonNode statusNode = response.get("status");
        if (statusNode == null || !statusNode.has("success")) {
            // No explicit status.success field - TripJackClient already
            // throws on a non-2xx HTTP response, so reaching here with a
            // parsed body and no explicit failure flag is treated as success,
            // matching the frontend's own `data?.status?.success === false`
            // check (anything other than an explicit false passes).
            return true;
        }
        return statusNode.get("success").asBoolean(true);
    }

    private String extractTripJackError(JsonNode response, String fallback) {
        if (response == null) return fallback;
        JsonNode statusNode = response.get("status");
        if (statusNode != null && statusNode.hasNonNull("httpStatus")) {
            JsonNode errors = statusNode.get("errors");
            if (errors != null && errors.isArray() && errors.size() > 0 && errors.get(0).hasNonNull("message")) {
                return errors.get(0).get("message").asText();
            }
        }
        return fallback;
    }

    // Owner-checked status read for the post-redirect poll - mirrors
    // PaymentService.getStatus, calling CashfreeClient.getOrder directly
    // rather than waiting on the webhook, which can lag behind the redirect.
    public Payment getStatus(String orderId, Long requesterId, String requesterRole) {
        Payment payment = paymentRepository.findByCfOrderId(orderId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown order: " + orderId));
        if (!payment.getUser().getId().equals(requesterId) && !"ADMIN".equals(requesterRole)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You can only view your own payment.");
        }
        if (payment.getStatus() == Payment.PaymentStatus.PENDING) {
            JsonNode gatewayOrder = cashfreeClient.getOrder(orderId);
            String orderStatus = gatewayOrder != null && gatewayOrder.get("order_status") != null
                    ? gatewayOrder.get("order_status").asText() : null;
            if (orderStatus != null) {
                payment = reconcileStatus(orderId, orderStatus, null, orderStatus);
            }
        }
        return payment;
    }
}
