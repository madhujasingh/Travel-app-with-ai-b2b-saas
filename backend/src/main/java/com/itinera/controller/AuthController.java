package com.itinera.controller;

import com.itinera.config.JwtUtil;
import com.google.api.client.googleapis.auth.oauth2.GoogleIdToken;
import com.google.api.client.googleapis.auth.oauth2.GoogleIdTokenVerifier;
import com.google.api.client.http.javanet.NetHttpTransport;
import com.google.api.client.json.jackson2.JacksonFactory;
import com.itinera.model.User;
import com.itinera.repository.SupplierRepository;
import com.itinera.repository.UserRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigInteger;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.spec.RSAPublicKeySpec;
import java.util.Base64;
import java.io.IOException;
import java.security.GeneralSecurityException;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/auth")
@CrossOrigin(origins = {"http://localhost:19006", "http://localhost:8081", "exp://localhost:19000"})
public class AuthController {
    private static final Logger log = LoggerFactory.getLogger(AuthController.class);

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private JwtUtil jwtUtil;

    @Autowired
    private SupplierRepository supplierRepository;

    @Value("${auth.max-admin-count:2}")
    private long maxAdminCount;

    @Value("${auth.authorized-admin-emails:admin@itinera.com}")
    private String authorizedAdminEmails;

    @Autowired
    private com.itinera.service.PasswordResetService passwordResetService;

    @Value("${apple.client-id:com.madhujasingh.travelapp2}")
    private String appleClientId;

    @Value("${google.web-client-id:}")
    private String googleWebClientId;
    @Value("${google.ios-client-id:}")
    private String googleIosClientId;
    @Value("${google.android-client-id:}")
    private String googleAndroidClientId;

    private static final int MIN_PASSWORD_LENGTH = 6;

    // Simple in-memory brute-force guard for login - fine for this app's single-instance
    // deployment. Keyed by email (not IP) so it can't be sidestepped by rotating IPs
    // against one target account.
    private static final int MAX_FAILED_LOGIN_ATTEMPTS = 5;
    private static final long LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
    private final Map<String, FailedLoginState> failedLoginAttempts = new ConcurrentHashMap<>();

    private static class FailedLoginState {
        int count;
        long lockedUntil;
    }

    @PostMapping("/register")
    public ResponseEntity<?> register(@RequestBody RegisterRequest request) {
        if (request.getEmail() == null || request.getEmail().isBlank()
                || request.getPassword() == null || request.getPassword().isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Email and password are required"));
        }

        if (request.getPassword().length() < MIN_PASSWORD_LENGTH) {
            return ResponseEntity.badRequest().body(Map.of(
                    "error", "Password too short",
                    "message", "Password must be at least " + MIN_PASSWORD_LENGTH + " characters"
            ));
        }

        String email = request.getEmail().trim().toLowerCase();
        String name = request.getName() == null || request.getName().isBlank()
                ? deriveDisplayNameFromEmail(email)
                : request.getName().trim();
        String phone = request.getPhone() == null || request.getPhone().isBlank()
                ? "0000000000"
                : request.getPhone().trim();

        // Check if email already exists
        if (userRepository.findByEmail(email).isPresent()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Email already registered"));
        }

        User.UserRole requestedRole;
        try {
            requestedRole = request.getRole() == null || request.getRole().isBlank()
                    ? User.UserRole.CUSTOMER
                    : User.UserRole.valueOf(request.getRole().trim().toUpperCase());
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest().body(Map.of("error", "Invalid role"));
        }

        // Public users can always sign up as CUSTOMER
        if (requestedRole == User.UserRole.CUSTOMER) {
            // allowed
        } else if (requestedRole == User.UserRole.SUPPLIER) {
            // Supplier registration allowed only for pre-authorized suppliers
            boolean isAuthorizedSupplier = supplierRepository.existsByEmailAndIsVerifiedTrueAndIsActiveTrue(email);
            if (!isAuthorizedSupplier) {
                return ResponseEntity.status(403).body(Map.of(
                        "error", "Supplier signup is restricted",
                        "message", "Your email is not an authorized verified supplier"
                ));
            }
        } else if (requestedRole == User.UserRole.ADMIN) {
            // Admin signup allowed only for explicitly authorized emails and limited count
            List<String> allowedAdminEmails = Arrays.stream(authorizedAdminEmails.split(","))
                    .map(String::trim)
                    .map(String::toLowerCase)
                    .filter(s -> !s.isBlank())
                    .collect(Collectors.toList());

            if (!allowedAdminEmails.contains(email)) {
                return ResponseEntity.status(403).body(Map.of(
                        "error", "Admin signup is restricted",
                        "message", "Your email is not authorized for admin access"
                ));
            }

            long existingAdmins = userRepository.countByRole(User.UserRole.ADMIN);
            if (existingAdmins >= maxAdminCount) {
                return ResponseEntity.status(403).body(Map.of(
                        "error", "Admin limit reached",
                        "message", "Maximum allowed admin accounts: " + maxAdminCount
                ));
            }
        } else {
            return ResponseEntity.status(403).body(Map.of(
                    "error", "Role not allowed for public signup",
                    "message", "Please sign up as CUSTOMER"
            ));
        }

        User user = new User();
        user.setName(name);
        user.setEmail(email);
        user.setPhone(phone);
        user.setRole(requestedRole);
        user.setPassword(request.getPassword());

        User savedUser = userRepository.save(user);

        // Generate JWT token
        String token = jwtUtil.generateToken(savedUser.getId(), savedUser.getEmail(), savedUser.getRole().name());

        return ResponseEntity.ok(buildAuthResponse(savedUser, token));
    }

    @PostMapping("/login")
    public ResponseEntity<?> login(@RequestBody Map<String, String> credentials) {
        String email = credentials.get("email");
        String password = credentials.get("password");

        if (email == null || password == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Email and password are required"));
        }

        String normalizedEmail = email.trim().toLowerCase();

        FailedLoginState state = failedLoginAttempts.get(normalizedEmail);
        if (state != null && state.lockedUntil > System.currentTimeMillis()) {
            long minutesLeft = Math.max(1,
                    (long) Math.ceil((state.lockedUntil - System.currentTimeMillis()) / 60000.0));
            return ResponseEntity.status(429).body(Map.of(
                    "error", "Too many attempts",
                    "message", "Too many failed login attempts. Try again in " + minutesLeft
                            + (minutesLeft == 1 ? " minute." : " minutes.")
            ));
        }

        Optional<User> userOpt = userRepository.findByEmail(normalizedEmail);
        if (userOpt.isEmpty()) {
            recordFailedLogin(normalizedEmail);
            return ResponseEntity.status(401).body(Map.of("error", "Invalid email or password"));
        }

        User user = userOpt.get();
        if (!user.checkPassword(password)) {
            recordFailedLogin(normalizedEmail);
            return ResponseEntity.status(401).body(Map.of("error", "Invalid email or password"));
        }

        failedLoginAttempts.remove(normalizedEmail);

        // Generate JWT token
        String token = jwtUtil.generateToken(user.getId(), user.getEmail(), user.getRole().name());

        return ResponseEntity.ok(buildAuthResponse(user, token));
    }

    @PostMapping("/google")
    public ResponseEntity<?> googleAuth(@RequestBody GoogleAuthRequest request) {
        try {
            if (request == null || request.getIdToken() == null || request.getIdToken().isBlank()) {
                return ResponseEntity.badRequest().body(Map.of("error", "idToken is required"));
            }

            List<String> audiences = getGoogleAudiences();
            if (audiences.isEmpty()) {
                return ResponseEntity.status(500).body(Map.of(
                        "error", "Google auth not configured",
                        "message", "Set GOOGLE_WEB_CLIENT_ID (and optionally GOOGLE_IOS_CLIENT_ID / GOOGLE_ANDROID_CLIENT_ID) in backend/.env"
                ));
            }

            GoogleIdToken.Payload payload;
            try {
                payload = verifyGoogleIdToken(request.getIdToken(), audiences);
            } catch (GeneralSecurityException | IOException | IllegalArgumentException e) {
                return ResponseEntity.status(401).body(Map.of(
                        "error", "Invalid Google token",
                        "message", "Could not validate Google sign-in token"
                ));
            }

            if (payload == null || payload.getEmail() == null) {
                return ResponseEntity.status(401).body(Map.of(
                        "error", "Invalid Google token",
                        "message", "Google token verification failed"
                ));
            }

            boolean emailVerified = Boolean.TRUE.equals(payload.getEmailVerified());
            if (!emailVerified) {
                return ResponseEntity.status(401).body(Map.of(
                        "error", "Email not verified",
                        "message", "Google account email is not verified"
                ));
            }

            String email = payload.getEmail().trim().toLowerCase();
            String nameFromGoogle = payload.get("name") != null ? String.valueOf(payload.get("name")) : "Google User";

            User user = userRepository.findByEmail(email).orElseGet(() -> {
                User newUser = new User();
                newUser.setEmail(email);
                newUser.setName(nameFromGoogle);
                newUser.setPhone("0000000000");
                newUser.setRole(User.UserRole.CUSTOMER);
                // Random unusable password since Google handles identity
                newUser.setPassword(UUID.randomUUID().toString());
                return userRepository.save(newUser);
            });

            // Backfill old/malformed rows to avoid auth crashes.
            if (user.getRole() == null) {
                user.setRole(User.UserRole.CUSTOMER);
            }
            if (user.getName() == null || user.getName().isBlank()) {
                user.setName(nameFromGoogle);
            }
            if (user.getPhone() == null || user.getPhone().isBlank()) {
                user.setPhone("0000000000");
            }
            user = userRepository.save(user);

            String token = jwtUtil.generateToken(user.getId(), user.getEmail(), user.getRole().name());
            return ResponseEntity.ok(buildAuthResponse(user, token));
        } catch (Exception ex) {
            log.error("Google auth failed", ex);
            return ResponseEntity.status(500).body(Map.of(
                    "error", "Google auth failed",
                    "message", ex.getClass().getSimpleName() + ": " +
                            (ex.getMessage() != null ? ex.getMessage() : "Unexpected Google auth error")
            ));
        }
    }

    // Sign in with Apple. The app sends the identity token Apple signed for the
    // user; we verify the signature against Apple's published keys, the issuer
    // and that it was issued for this app, then find-or-create the account the
    // same way the Google flow does. Apple only supplies the user's name on the
    // very first sign-in, so the app forwards it alongside the token.
    @PostMapping("/apple")
    public ResponseEntity<?> appleAuth(@RequestBody AppleAuthRequest request) {
        try {
            if (request == null || request.getIdentityToken() == null || request.getIdentityToken().isBlank()) {
                return ResponseEntity.badRequest().body(Map.of("error", "identityToken is required"));
            }

            Claims claims;
            try {
                claims = verifyAppleIdentityToken(request.getIdentityToken());
            } catch (Exception e) {
                log.warn("Apple identity token rejected: {}", e.getMessage());
                return ResponseEntity.status(401).body(Map.of(
                        "error", "Invalid Apple token",
                        "message", "Could not validate Apple sign-in token"
                ));
            }

            Object emailClaim = claims.get("email");
            if (emailClaim == null || String.valueOf(emailClaim).isBlank()) {
                return ResponseEntity.status(401).body(Map.of(
                        "error", "Email unavailable",
                        "message", "Apple did not share an email address. Please try again or use email sign-in."
                ));
            }
            // Apple sends email_verified as either a boolean or the string "true".
            if (!"true".equalsIgnoreCase(String.valueOf(claims.get("email_verified")))) {
                return ResponseEntity.status(401).body(Map.of(
                        "error", "Email not verified",
                        "message", "Apple account email is not verified"
                ));
            }

            String email = String.valueOf(emailClaim).trim().toLowerCase();
            String requestedName = request.getFullName() == null ? "" : request.getFullName().trim();
            String displayName = requestedName.isBlank() ? "Apple User" : requestedName;

            User user = userRepository.findByEmail(email).orElseGet(() -> {
                User newUser = new User();
                newUser.setEmail(email);
                newUser.setName(displayName);
                newUser.setPhone("0000000000");
                newUser.setRole(User.UserRole.CUSTOMER);
                newUser.setPassword(UUID.randomUUID().toString() + UUID.randomUUID());
                return userRepository.save(newUser);
            });

            if (user.getRole() == null) {
                user.setRole(User.UserRole.CUSTOMER);
            }
            if (user.getName() == null || user.getName().isBlank()) {
                user.setName(displayName);
            }
            if (user.getPhone() == null || user.getPhone().isBlank()) {
                user.setPhone("0000000000");
            }
            user = userRepository.save(user);

            String token = jwtUtil.generateToken(user.getId(), user.getEmail(), user.getRole().name());
            return ResponseEntity.ok(buildAuthResponse(user, token));
        } catch (Exception ex) {
            log.error("Apple auth failed", ex);
            return ResponseEntity.status(500).body(Map.of(
                    "error", "Apple auth failed",
                    "message", "Unexpected Apple sign-in error"
            ));
        }
    }

    private Claims verifyAppleIdentityToken(String identityToken) throws Exception {
        String[] parts = identityToken.split("\\.");
        if (parts.length != 3) {
            throw new IllegalArgumentException("Malformed token");
        }
        ObjectMapper mapper = new ObjectMapper();
        String kid = mapper.readTree(Base64.getUrlDecoder().decode(parts[0])).path("kid").asText();

        HttpResponse<String> keysResponse = HttpClient.newHttpClient().send(
                HttpRequest.newBuilder(URI.create("https://appleid.apple.com/auth/keys")).GET().build(),
                HttpResponse.BodyHandlers.ofString()
        );
        PublicKey publicKey = null;
        for (JsonNode key : mapper.readTree(keysResponse.body()).path("keys")) {
            if (kid.equals(key.path("kid").asText())) {
                BigInteger modulus = new BigInteger(1, Base64.getUrlDecoder().decode(key.path("n").asText()));
                BigInteger exponent = new BigInteger(1, Base64.getUrlDecoder().decode(key.path("e").asText()));
                publicKey = KeyFactory.getInstance("RSA").generatePublic(new RSAPublicKeySpec(modulus, exponent));
                break;
            }
        }
        if (publicKey == null) {
            throw new IllegalArgumentException("No matching Apple signing key");
        }

        // parseClaimsJws verifies the signature and expiry; issuer and audience
        // are enforced so a token minted for a different app is refused.
        return Jwts.parserBuilder()
                .setSigningKey(publicKey)
                .requireIssuer("https://appleid.apple.com")
                .requireAudience(appleClientId)
                .build()
                .parseClaimsJws(identityToken)
                .getBody();
    }

    public static class AppleAuthRequest {
        private String identityToken;
        private String fullName;

        public String getIdentityToken() { return identityToken; }
        public void setIdentityToken(String identityToken) { this.identityToken = identityToken; }
        public String getFullName() { return fullName; }
        public void setFullName(String fullName) { this.fullName = fullName; }
    }

    // Forgot password, step 1: email a 6-digit code. Always answers the same way
    // so it can't be used to discover which emails have accounts.
    @PostMapping("/forgot-password")
    public ResponseEntity<?> forgotPassword(@RequestBody ForgotPasswordRequest request) {
        passwordResetService.requestReset(request == null ? null : request.getEmail());
        return ResponseEntity.ok(Map.of(
                "message", "If an account exists for that email, we've sent a reset code. It expires in 15 minutes."
        ));
    }

    // Step 2: the code plus the new password.
    @PostMapping("/reset-password")
    public ResponseEntity<?> resetPassword(@RequestBody ResetPasswordRequest request) {
        if (request == null || request.getNewPassword() == null
                || request.getNewPassword().length() < MIN_PASSWORD_LENGTH) {
            return ResponseEntity.badRequest().body(Map.of(
                    "error", "Password too short",
                    "message", "Password must be at least " + MIN_PASSWORD_LENGTH + " characters"
            ));
        }
        boolean ok = passwordResetService.resetPassword(request.getEmail(), request.getCode(), request.getNewPassword());
        if (!ok) {
            return ResponseEntity.badRequest().body(Map.of(
                    "error", "Invalid or expired code",
                    "message", "That code is incorrect or has expired. Request a new one and try again."
            ));
        }
        return ResponseEntity.ok(Map.of("message", "Your password has been reset. You can now sign in."));
    }

    public static class ForgotPasswordRequest {
        private String email;
        public String getEmail() { return email; }
        public void setEmail(String email) { this.email = email; }
    }

    public static class ResetPasswordRequest {
        private String email;
        private String code;
        private String newPassword;
        public String getEmail() { return email; }
        public void setEmail(String email) { this.email = email; }
        public String getCode() { return code; }
        public void setCode(String code) { this.code = code; }
        public String getNewPassword() { return newPassword; }
        public void setNewPassword(String newPassword) { this.newPassword = newPassword; }
    }

    @PutMapping("/change-password")
    public ResponseEntity<?> changePassword(
            @RequestAttribute(name = "userId", required = false) Long userId,
            @RequestBody ChangePasswordRequest request
    ) {
        if (userId == null) {
            return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        }
        if (request.getOldPassword() == null || request.getNewPassword() == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Current and new password are required"));
        }
        if (request.getNewPassword().length() < MIN_PASSWORD_LENGTH) {
            return ResponseEntity.badRequest().body(Map.of(
                    "error", "Password too short",
                    "message", "Password must be at least " + MIN_PASSWORD_LENGTH + " characters"
            ));
        }

        Optional<User> userOpt = userRepository.findById(userId);
        if (userOpt.isEmpty()) {
            return ResponseEntity.status(404).body(Map.of("error", "User not found"));
        }

        User user = userOpt.get();
        if (!user.checkPassword(request.getOldPassword())) {
            return ResponseEntity.status(401).body(Map.of("error", "Current password is incorrect"));
        }

        user.setPassword(request.getNewPassword());
        userRepository.save(user);

        return ResponseEntity.ok(Map.of("message", "Password updated successfully"));
    }

    // Required by the App Store (5.1.1(v)) and Google Play: users must be able
    // to delete their account from inside the app. Booking rows are financial
    // records that must be retained, so rather than hard-deleting the user we
    // strip every piece of personal data and make the login unusable.
    @DeleteMapping("/account")
    public ResponseEntity<?> deleteAccount(
            @RequestAttribute(name = "userId", required = false) Long userId
    ) {
        if (userId == null) {
            return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        }

        Optional<User> userOpt = userRepository.findById(userId);
        if (userOpt.isEmpty()) {
            return ResponseEntity.status(404).body(Map.of("error", "User not found"));
        }

        User user = userOpt.get();
        if (user.getRole() != User.UserRole.CUSTOMER) {
            return ResponseEntity.status(403).body(Map.of(
                    "error", "Not allowed",
                    "message", "Staff accounts can't be deleted here. Please contact support."
            ));
        }

        user.setName("Deleted User");
        user.setEmail("deleted-" + user.getId() + "@deleted.invalid");
        user.setPhone("0000000000");
        // Random password nobody knows, so the account can never be logged into again.
        user.setPassword(UUID.randomUUID().toString() + UUID.randomUUID());
        userRepository.save(user);

        log.info("Account {} deleted (anonymised) at the user's request", userId);
        return ResponseEntity.ok(Map.of("message", "Your account has been deleted."));
    }

    @GetMapping("/me")
    public ResponseEntity<?> getCurrentUser(@RequestAttribute(name = "userId", required = false) Long userId) {
        if (userId == null) {
            return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        }

        Optional<User> userOpt = userRepository.findById(userId);
        if (userOpt.isEmpty()) {
            return ResponseEntity.status(404).body(Map.of("error", "User not found"));
        }

        User user = userOpt.get();
        Map<String, Object> response = new HashMap<>();
        response.put("id", user.getId());
        response.put("name", user.getName());
        response.put("email", user.getEmail());
        response.put("phone", user.getPhone());
        response.put("role", user.getRole());

        return ResponseEntity.ok(response);
    }

    @PutMapping("/profile")
    public ResponseEntity<?> updateProfile(
            @RequestAttribute(name = "userId", required = false) Long userId,
            @RequestBody UpdateProfileRequest request
    ) {
        if (userId == null) {
            return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        }

        Optional<User> userOpt = userRepository.findById(userId);
        if (userOpt.isEmpty()) {
            return ResponseEntity.status(404).body(Map.of("error", "User not found"));
        }

        User user = userOpt.get();

        if (request.getName() != null) {
            if (request.getName().isBlank()) {
                return ResponseEntity.badRequest().body(Map.of("error", "Name cannot be empty"));
            }
            user.setName(request.getName().trim());
        }

        if (request.getPhone() != null) {
            if (request.getPhone().isBlank()) {
                return ResponseEntity.badRequest().body(Map.of("error", "Phone number cannot be empty"));
            }
            user.setPhone(request.getPhone().trim());
        }

        userRepository.save(user);

        Map<String, Object> response = new HashMap<>();
        response.put("id", user.getId());
        response.put("name", user.getName());
        response.put("email", user.getEmail());
        response.put("phone", user.getPhone());
        response.put("role", user.getRole());
        return ResponseEntity.ok(response);
    }

    private void recordFailedLogin(String normalizedEmail) {
        FailedLoginState state = failedLoginAttempts.computeIfAbsent(normalizedEmail, k -> new FailedLoginState());
        state.count++;
        if (state.count >= MAX_FAILED_LOGIN_ATTEMPTS) {
            state.lockedUntil = System.currentTimeMillis() + LOGIN_LOCKOUT_MS;
            state.count = 0;
        }
    }

    private GoogleIdToken.Payload verifyGoogleIdToken(String idTokenString, List<String> audiences) throws GeneralSecurityException, IOException {
        GoogleIdTokenVerifier verifier = new GoogleIdTokenVerifier.Builder(new NetHttpTransport(), JacksonFactory.getDefaultInstance())
                .setAudience(audiences)
                .build();

        GoogleIdToken idToken = verifier.verify(idTokenString);
        return idToken == null ? null : idToken.getPayload();
    }

    private List<String> getGoogleAudiences() {
        return Arrays.asList(googleWebClientId, googleIosClientId, googleAndroidClientId)
                .stream()
                .map(v -> v == null ? "" : v.trim())
                .filter(v -> !v.isBlank())
                .distinct()
                .collect(Collectors.toList());
    }

    private String deriveDisplayNameFromEmail(String email) {
        String localPart = email.contains("@") ? email.substring(0, email.indexOf('@')) : email;
        if (localPart.isBlank()) {
            return "Traveler";
        }

        String normalized = localPart.replaceAll("[._-]+", " ").trim();
        if (normalized.isBlank()) {
            return "Traveler";
        }

        String[] parts = normalized.split("\\s+");
        return Arrays.stream(parts)
                .filter(part -> !part.isBlank())
                .map(part -> Character.toUpperCase(part.charAt(0)) + part.substring(1).toLowerCase())
                .collect(Collectors.joining(" "));
    }

    private Map<String, Object> buildAuthResponse(User user, String token) {
        Map<String, Object> response = new HashMap<>();
        response.put("token", token);
        response.put("user", Map.of(
                "id", user.getId(),
                "name", user.getName(),
                "email", user.getEmail(),
                "role", user.getRole(),
                "phone", user.getPhone() == null ? "" : user.getPhone()
        ));
        return response;
    }

    public static class RegisterRequest {
        private String name;
        private String email;
        private String phone;
        private String password;
        private String role;

        public String getName() {
            return name;
        }

        public void setName(String name) {
            this.name = name;
        }

        public String getEmail() {
            return email;
        }

        public void setEmail(String email) {
            this.email = email;
        }

        public String getPhone() {
            return phone;
        }

        public void setPhone(String phone) {
            this.phone = phone;
        }

        public String getPassword() {
            return password;
        }

        public void setPassword(String password) {
            this.password = password;
        }

        public String getRole() {
            return role;
        }

        public void setRole(String role) {
            this.role = role;
        }
    }

    public static class GoogleAuthRequest {
        private String idToken;

        public String getIdToken() {
            return idToken;
        }

        public void setIdToken(String idToken) {
            this.idToken = idToken;
        }
    }

    public static class ChangePasswordRequest {
        private String oldPassword;
        private String newPassword;

        public String getOldPassword() {
            return oldPassword;
        }

        public void setOldPassword(String oldPassword) {
            this.oldPassword = oldPassword;
        }

        public String getNewPassword() {
            return newPassword;
        }

        public void setNewPassword(String newPassword) {
            this.newPassword = newPassword;
        }
    }

    public static class UpdateProfileRequest {
        private String name;
        private String phone;

        public String getName() {
            return name;
        }

        public void setName(String name) {
            this.name = name;
        }

        public String getPhone() {
            return phone;
        }

        public void setPhone(String phone) {
            this.phone = phone;
        }
    }
}
