package com.itinera.repository;

import com.itinera.model.CabBooking;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface CabBookingRepository extends JpaRepository<CabBooking, Long> {
    List<CabBooking> findByUserIdOrderByCreatedAtDesc(Long userId);
    Optional<CabBooking> findByUserIdAndTripjackBookingId(Long userId, String tripjackBookingId);

    // Admin cross-customer listing (AdminBookingService) - JOIN FETCH so it
    // costs one query instead of 1+N lazy loads per row.
    @Query("SELECT c FROM CabBooking c JOIN FETCH c.user")
    List<CabBooking> findAllWithUser();
}
