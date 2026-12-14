package com.itinera.model;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import jakarta.validation.constraints.NotBlank;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.LocalDateTime;

// Persists TripJack flight bookings against the logged-in user's account.
// Kept separate from Booking (tied to a package Itinerary, with its own
// BookingStatus/PaymentStatus enums) since TripJack's own status vocabulary
// (ON_HOLD, SUCCESS, CANCELLED, PENDING, ...) doesn't map cleanly onto that
// model and flights have no Itinerary to attach to.
@Entity
@Table(name = "flight_bookings", uniqueConstraints = @UniqueConstraint(columnNames = {"user_id", "tripjack_booking_id"}))
@Data
@NoArgsConstructor
@AllArgsConstructor
public class FlightBooking {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    // Not @NotNull: this is always resolved server-side from the requester's
    // JWT (see FlightBookingService.upsert), never supplied by the client -
    // a @Valid check here would reject every legitimate request body.
    // @JsonIgnore: the client already knows who it is and never needs this
    // nested object - also avoids Jackson choking on the unwrapped Hibernate
    // lazy proxy when serializing a list (no serializer for
    // ByteBuddyInterceptor/hibernateLazyInitializer).
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id", nullable = false)
    @JsonIgnore
    private User user;

    @Column(name = "tripjack_booking_id", nullable = false)
    @NotBlank(message = "TripJack booking id is required")
    private String tripjackBookingId;

    // The Cashfree order that funded this booking - nullable because this
    // row only exists at all once TripJack's own Book call already
    // succeeded (see FlightPaymentService.reconcileStatus), so by the time
    // it's ever set, payment has already succeeded; null simply means this
    // specific row predates the Cashfree flow or was booked without it.
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "payment_id")
    @JsonIgnore
    private Payment payment;

    @Column(name = "route_summary")
    private String routeSummary;

    // 2-letter IATA operating-carrier code (e.g. "AI", "6E"), or "MULTI" when the
    // journey's legs use different carriers - powers the airline logo on My Trips.
    // Nullable: older rows synced before this field existed won't have it.
    @Column(name = "airline_code")
    private String airlineCode;

    @Column(name = "total_fare")
    private BigDecimal totalFare;

    // --- Margin breakdown -----------------------------------------------
    // The supplier amount above is what the supplier was actually paid, and it
    // must stay that way - TripJack rejects a booking whose payment differs
    // from the reviewed fare (errCode 1015). These three record what the
    // CUSTOMER was charged on our own rail, so a booking can be reconciled
    // later without re-deriving margin from settings that may since have
    // changed.
    //
    // Nullable: rows created before markup existed simply have no breakdown.
    @Column(name = "markup_amount", precision = 12, scale = 2)
    private BigDecimal markupAmount;

    @Column(name = "convenience_fee", precision = 12, scale = 2)
    private BigDecimal convenienceFee;

    @Column(name = "coupon_code", length = 40)
    private String couponCode;

    @Column(name = "discount_amount", precision = 12, scale = 2)
    private BigDecimal discountAmount;

    // supplier amount + markup + convenience fee - discount.
    @Column(name = "customer_total", precision = 12, scale = 2)
    private BigDecimal customerTotal;

    // Raw TripJack order status (ON_HOLD, SUCCESS, CANCELLED, PENDING, ...),
    // stored as-is rather than a Java enum so a new status TripJack returns
    // never requires a backend redeploy to store - mirrors how the frontend
    // already falls back gracefully for unmapped statuses.
    @Column(nullable = false)
    @NotBlank(message = "Status is required")
    private String status;

    @Column(name = "created_at")
    private LocalDateTime createdAt;

    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    @PrePersist
    protected void onCreate() {
        createdAt = LocalDateTime.now();
        updatedAt = LocalDateTime.now();
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = LocalDateTime.now();
    }
}
