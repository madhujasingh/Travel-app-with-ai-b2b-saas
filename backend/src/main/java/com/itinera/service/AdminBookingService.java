package com.itinera.service;

import com.itinera.model.ActivityBooking;
import com.itinera.model.Booking;
import com.itinera.model.CabBooking;
import com.itinera.model.FlightBooking;
import com.itinera.model.HotelBooking;
import com.itinera.model.TripSafeBooking;
import com.itinera.repository.ActivityBookingRepository;
import com.itinera.repository.BookingRepository;
import com.itinera.repository.CabBookingRepository;
import com.itinera.repository.FlightBookingRepository;
import com.itinera.repository.HotelBookingRepository;
import com.itinera.repository.TripSafeBookingRepository;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

// Backs the admin "Total Bookings" screen - a single read-only view across
// all six booking entities (packages, flights, hotels, activities, cabs,
// TripSafe), each with its own table/shape and no common base class. This
// normalizes each into one row an admin can search/skim for customer support
// (who booked what, what they paid, what status it's in) without having to
// know which of the six tables to open.
@Service
public class AdminBookingService {

    private final BookingRepository bookingRepository;
    private final FlightBookingRepository flightBookingRepository;
    private final HotelBookingRepository hotelBookingRepository;
    private final ActivityBookingRepository activityBookingRepository;
    private final CabBookingRepository cabBookingRepository;
    private final TripSafeBookingRepository tripSafeBookingRepository;

    public AdminBookingService(BookingRepository bookingRepository,
                                FlightBookingRepository flightBookingRepository,
                                HotelBookingRepository hotelBookingRepository,
                                ActivityBookingRepository activityBookingRepository,
                                CabBookingRepository cabBookingRepository,
                                TripSafeBookingRepository tripSafeBookingRepository) {
        this.bookingRepository = bookingRepository;
        this.flightBookingRepository = flightBookingRepository;
        this.hotelBookingRepository = hotelBookingRepository;
        this.activityBookingRepository = activityBookingRepository;
        this.cabBookingRepository = cabBookingRepository;
        this.tripSafeBookingRepository = tripSafeBookingRepository;
    }

    public record AdminBookingSummary(
            String type,
            Long id,
            String reference,
            String customerName,
            String customerEmail,
            String customerPhone,
            String summary,
            BigDecimal amount,
            String status,
            String paymentStatus,
            LocalDateTime bookingDate
    ) {}

    public List<AdminBookingSummary> listAll() {
        List<AdminBookingSummary> all = new ArrayList<>();

        for (Booking b : bookingRepository.findAllWithUserAndItinerary()) {
            all.add(new AdminBookingSummary(
                    "PACKAGE",
                    b.getId(),
                    "PKG" + b.getId(),
                    b.getUser().getName(),
                    b.getUser().getEmail(),
                    b.getUser().getPhone(),
                    b.getItinerary() != null ? b.getItinerary().getTitle() : "Package booking",
                    b.getAmount(),
                    b.getStatus() != null ? b.getStatus().name() : null,
                    b.getPaymentStatus() != null ? b.getPaymentStatus().name() : null,
                    b.getBookingDate() != null ? b.getBookingDate() : b.getCreatedAt()
            ));
        }

        for (FlightBooking b : flightBookingRepository.findAllWithUser()) {
            all.add(new AdminBookingSummary(
                    "FLIGHT",
                    b.getId(),
                    b.getTripjackBookingId(),
                    b.getUser().getName(),
                    b.getUser().getEmail(),
                    b.getUser().getPhone(),
                    joinNonBlank(" · ", b.getRouteSummary(), b.getAirlineCode()),
                    b.getCustomerTotal() != null ? b.getCustomerTotal() : b.getTotalFare(),
                    b.getStatus(),
                    null,
                    b.getCreatedAt()
            ));
        }

        for (HotelBooking b : hotelBookingRepository.findAllWithUser()) {
            all.add(new AdminBookingSummary(
                    "HOTEL",
                    b.getId(),
                    b.getTripjackBookingId(),
                    b.getUser().getName(),
                    b.getUser().getEmail(),
                    b.getUser().getPhone(),
                    joinNonBlank(" · ", b.getHotelName(), b.getCityName()),
                    b.getCustomerTotal() != null ? b.getCustomerTotal() : b.getTotalFare(),
                    b.getStatus(),
                    null,
                    b.getCreatedAt()
            ));
        }

        for (ActivityBooking b : activityBookingRepository.findAllWithUser()) {
            all.add(new AdminBookingSummary(
                    "ACTIVITY",
                    b.getId(),
                    b.getBookingReference(),
                    b.getUser().getName(),
                    b.getUser().getEmail(),
                    b.getUser().getPhone(),
                    b.getActivityName(),
                    b.getCustomerTotal() != null ? b.getCustomerTotal() : b.getTotalAmount(),
                    b.getStatus(),
                    null,
                    b.getCreatedAt()
            ));
        }

        for (CabBooking b : cabBookingRepository.findAllWithUser()) {
            all.add(new AdminBookingSummary(
                    "CAB",
                    b.getId(),
                    b.getTripjackBookingId(),
                    b.getUser().getName(),
                    b.getUser().getEmail(),
                    b.getUser().getPhone(),
                    joinNonBlank(" · ", b.getRouteSummary(), b.getVehicleLabel()),
                    b.getCustomerTotal() != null ? b.getCustomerTotal() : b.getTotalFare(),
                    b.getStatus(),
                    null,
                    b.getCreatedAt()
            ));
        }

        for (TripSafeBooking b : tripSafeBookingRepository.findAllWithUser()) {
            all.add(new AdminBookingSummary(
                    "TRIPSAFE",
                    b.getId(),
                    b.getTripjackBookingId(),
                    b.getUser().getName(),
                    b.getUser().getEmail(),
                    b.getUser().getPhone(),
                    joinNonBlank(" · ", b.getPlanName(), b.getDestinationSummary()),
                    b.getCustomerTotal() != null ? b.getCustomerTotal() : b.getAmount(),
                    b.getStatus(),
                    null,
                    b.getCreatedAt()
            ));
        }

        all.sort(Comparator.comparing(
                AdminBookingSummary::bookingDate,
                Comparator.nullsLast(Comparator.reverseOrder())
        ));
        return all;
    }

    private static String joinNonBlank(String separator, String... parts) {
        StringBuilder sb = new StringBuilder();
        for (String part : parts) {
            if (part == null || part.isBlank()) continue;
            if (sb.length() > 0) sb.append(separator);
            sb.append(part);
        }
        return sb.toString();
    }
}
