package com.itinera.repository;

import com.itinera.model.TripSafeBooking;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface TripSafeBookingRepository extends JpaRepository<TripSafeBooking, Long> {
    List<TripSafeBooking> findByUserIdOrderByCreatedAtDesc(Long userId);
    Optional<TripSafeBooking> findByUserIdAndTripjackBookingId(Long userId, String tripjackBookingId);

    // Admin cross-customer listing (AdminBookingService) - JOIN FETCH so it
    // costs one query instead of 1+N lazy loads per row.
    @Query("SELECT t FROM TripSafeBooking t JOIN FETCH t.user")
    List<TripSafeBooking> findAllWithUser();
}
