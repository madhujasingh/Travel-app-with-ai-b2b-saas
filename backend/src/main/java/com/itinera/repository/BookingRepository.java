package com.itinera.repository;

import com.itinera.model.Booking;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import java.util.List;

@Repository
public interface BookingRepository extends JpaRepository<Booking, Long> {
    // JOIN FETCH, not the derived-query default, because the customer
    // bookings list (CustomerProfileScreen) displays itinerary.title/
    // destination directly - a lazy, uninitialized association there would
    // either serialize as null (see JacksonConfig) or cost one extra query
    // per row if left to load on demand. payment is a LEFT JOIN since
    // bookings created before the Cashfree flow existed have none.
    @Query("SELECT b FROM Booking b JOIN FETCH b.user JOIN FETCH b.itinerary LEFT JOIN FETCH b.payment WHERE b.user.id = :userId")
    List<Booking> findByUserId(@Param("userId") Long userId);
    List<Booking> findByStatus(Booking.BookingStatus status);
    List<Booking> findByPaymentStatus(Booking.PaymentStatus paymentStatus);
    List<Booking> findByPaymentId(Long paymentId);

    // Admin cross-customer listing (AdminBookingService) - JOIN FETCH so it
    // costs one query instead of 1+N lazy loads per row.
    @Query("SELECT b FROM Booking b JOIN FETCH b.user JOIN FETCH b.itinerary")
    List<Booking> findAllWithUserAndItinerary();
}
