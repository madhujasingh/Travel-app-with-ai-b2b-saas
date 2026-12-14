package com.itinera.repository;

import com.itinera.model.FlightBooking;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface FlightBookingRepository extends JpaRepository<FlightBooking, Long> {
    List<FlightBooking> findByUserIdOrderByCreatedAtDesc(Long userId);
    Optional<FlightBooking> findByUserIdAndTripjackBookingId(Long userId, String tripjackBookingId);

    // Admin cross-customer listing (AdminBookingService) - JOIN FETCH so it
    // costs one query instead of 1+N lazy loads per row.
    @Query("SELECT f FROM FlightBooking f JOIN FETCH f.user")
    List<FlightBooking> findAllWithUser();
}
