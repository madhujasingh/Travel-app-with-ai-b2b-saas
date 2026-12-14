package com.itinera.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.itinera.model.Payment;
import com.itinera.service.FlightPaymentService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.Map;

// Cashfree payment for the Flights "Book & Pay Now" path - a sibling of
// PaymentController's package flow, kept separate because the fulfillment
// logic genuinely differs (a live TripJack call after payment, not just a DB
// write) - see FlightPaymentService.
@RestController
@RequestMapping("/payments/cashfree/flight-orders")
public class FlightPaymentController {

    private final FlightPaymentService flightPaymentService;

    public FlightPaymentController(FlightPaymentService flightPaymentService) {
        this.flightPaymentService = flightPaymentService;
    }

    public record CreateOrderPayload(
            JsonNode bookingBody,
            BigDecimal totalWithSsr,
            BigDecimal insuranceAmount,
            String markupCategory,
            String couponCode,
            String routeSummary,
            String airlineCode
    ) {}

    @PostMapping
    public ResponseEntity<?> createOrder(
            @RequestBody CreateOrderPayload request,
            @RequestAttribute(name = "userId", required = false) Long requesterId
    ) {
        if (requesterId == null) {
            return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        }
        FlightPaymentService.CreateOrderResult result = flightPaymentService.createOrder(
                requesterId,
                new FlightPaymentService.CreateOrderRequest(
                        request.bookingBody(),
                        request.totalWithSsr(),
                        request.insuranceAmount(),
                        request.markupCategory(),
                        request.couponCode(),
                        request.routeSummary(),
                        request.airlineCode()
                )
        );
        return ResponseEntity.ok(Map.of(
                "orderId", result.orderId(),
                "paymentSessionId", result.paymentSessionId(),
                "amount", result.amount(),
                "currency", result.currency()
        ));
    }

    // Lets the app confirm status right after the checkout browser tab
    // returns, without waiting on webhook delivery - same role as
    // PaymentController's /orders/{orderId}, just routed to the
    // flight-specific service since a flight order's "success" also means a
    // TripJack ticket was actually issued (see FlightPaymentService).
    @GetMapping("/{orderId}")
    public ResponseEntity<?> getOrderStatus(
            @PathVariable String orderId,
            @RequestAttribute(name = "userId", required = false) Long requesterId,
            @RequestAttribute(name = "role", required = false) String requesterRole
    ) {
        if (requesterId == null) {
            return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        }
        Payment payment = flightPaymentService.getStatus(orderId, requesterId, requesterRole);
        return ResponseEntity.ok(Map.of(
                "orderId", payment.getCfOrderId(),
                "status", payment.getStatus(),
                "amount", payment.getAmount()
        ));
    }
}
