package com.itinera.repository;

import com.itinera.model.Payment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import java.util.Optional;

@Repository
public interface PaymentRepository extends JpaRepository<Payment, Long> {
    Optional<Payment> findByCfOrderId(String cfOrderId);

    // Atomic claim before a reconcile attempt calls out to a supplier -
    // mirrors CouponRepository.claimRedemptionSlot's conditional-UPDATE
    // pattern. Two near-simultaneous webhook deliveries (Cashfree retries on
    // any non-2xx/timeout) must never both proceed to call TripJack: the
    // WHERE clause re-checks status=PENDING inside the UPDATE itself, so the
    // second one affects 0 rows and backs off instead of double-booking a
    // real flight.
    @Modifying
    @Query("UPDATE Payment p SET p.status = :claimed WHERE p.id = :id AND p.status = :expected")
    int claimStatus(@Param("id") Long id,
                     @Param("expected") Payment.PaymentStatus expected,
                     @Param("claimed") Payment.PaymentStatus claimed);
}
