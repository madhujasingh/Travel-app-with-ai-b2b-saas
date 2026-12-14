package com.itinera.controller;

import com.itinera.service.AdminBookingService;
import com.itinera.service.AdminBookingService.AdminBookingSummary;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/admin/bookings")
public class AdminBookingController {

    private final AdminBookingService adminBookingService;

    public AdminBookingController(AdminBookingService adminBookingService) {
        this.adminBookingService = adminBookingService;
    }

    // Admin-only, enforced in SecurityConfig (not @PreAuthorize here) -
    // matches how /activities/admin/** and /itineraries/admin/** are gated
    // elsewhere in this codebase.
    @GetMapping
    public List<AdminBookingSummary> listAll() {
        return adminBookingService.listAll();
    }
}
