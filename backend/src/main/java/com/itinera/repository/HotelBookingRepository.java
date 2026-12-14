package com.itinera.repository;

import com.itinera.model.HotelBooking;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface HotelBookingRepository extends JpaRepository<HotelBooking, Long> {

    List<HotelBooking> findByUserIdOrderByCreatedAtDesc(Long userId);

    Optional<HotelBooking> findByUserIdAndTripjackBookingId(Long userId, String tripjackBookingId);

    // Admin cross-customer listing (AdminBookingService) - JOIN FETCH so it
    // costs one query instead of 1+N lazy loads per row.
    @Query("SELECT h FROM HotelBooking h JOIN FETCH h.user")
    List<HotelBooking> findAllWithUser();
}
