package com.itinera.service;

import com.itinera.model.PasswordResetToken;
import com.itinera.model.User;
import com.itinera.repository.PasswordResetTokenRepository;
import com.itinera.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.Optional;

@Service
public class PasswordResetService {
    private static final Logger log = LoggerFactory.getLogger(PasswordResetService.class);
    private static final int CODE_MINUTES = 15;
    private static final int MAX_ATTEMPTS = 5;
    private static final int RESEND_SECONDS = 60;

    private final SecureRandom random = new SecureRandom();
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();

    @Autowired private UserRepository userRepository;
    @Autowired private PasswordResetTokenRepository tokenRepository;
    @Autowired(required = false) private JavaMailSender mailSender;

    @Value("${spring.mail.username:}")
    private String mailUsername;

    @Value("${app.mail.from:}")
    private String mailFromAddress;

    /**
     * Emails a reset code if the address belongs to an account. Never reveals
     * whether it does - callers always answer with the same message.
     */
    @Transactional
    public void requestReset(String rawEmail) {
        if (rawEmail == null || rawEmail.isBlank()) return;
        Optional<User> userOpt = userRepository.findByEmail(rawEmail.trim().toLowerCase());
        if (userOpt.isEmpty()) return;
        User user = userOpt.get();

        // Throttle: one code per minute per account, so this can't be used to
        // flood someone's inbox.
        Optional<PasswordResetToken> latest =
                tokenRepository.findFirstByUserIdAndUsedFalseOrderByCreatedAtDesc(user.getId());
        if (latest.isPresent() && latest.get().getCreatedAt().plusSeconds(RESEND_SECONDS).isAfter(LocalDateTime.now())) {
            return;
        }

        String code = String.format("%06d", random.nextInt(1_000_000));
        tokenRepository.deleteByUserId(user.getId());
        PasswordResetToken token = new PasswordResetToken();
        token.setUserId(user.getId());
        token.setCodeHash(encoder.encode(code));
        token.setExpiresAt(LocalDateTime.now().plusMinutes(CODE_MINUTES));
        tokenRepository.save(token);

        sendCode(user.getEmail(), code);
    }

    /** Returns true when the code was right and the password has been changed. */
    @Transactional
    public boolean resetPassword(String rawEmail, String code, String newPassword) {
        if (rawEmail == null || code == null || newPassword == null) return false;
        Optional<User> userOpt = userRepository.findByEmail(rawEmail.trim().toLowerCase());
        if (userOpt.isEmpty()) return false;
        User user = userOpt.get();

        Optional<PasswordResetToken> tokenOpt =
                tokenRepository.findFirstByUserIdAndUsedFalseOrderByCreatedAtDesc(user.getId());
        if (tokenOpt.isEmpty()) return false;
        PasswordResetToken token = tokenOpt.get();

        if (token.getExpiresAt().isBefore(LocalDateTime.now()) || token.getAttempts() >= MAX_ATTEMPTS) {
            return false;
        }
        if (!encoder.matches(code.trim(), token.getCodeHash())) {
            token.setAttempts(token.getAttempts() + 1);
            tokenRepository.save(token);
            return false;
        }

        token.setUsed(true);
        tokenRepository.save(token);
        user.setPassword(newPassword);
        userRepository.save(user);
        return true;
    }

    private void sendCode(String to, String code) {
        String body = "Your MyItineri password reset code is " + code + ".\n\n"
                + "It expires in " + CODE_MINUTES + " minutes. If you didn't ask to reset your password, "
                + "you can ignore this email - your password has not changed.";
        if (mailSender == null || mailUsername == null || mailUsername.isBlank()) {
            // Mail isn't configured (local development). Say so loudly; the code
            // itself is deliberately NOT logged.
            log.warn("Password reset requested but MAIL_USERNAME/MAIL_PASSWORD are not set - no email was sent.");
            return;
        }
        try {
            SimpleMailMessage message = new SimpleMailMessage();
            message.setFrom(mailFromAddress != null && !mailFromAddress.isBlank() ? mailFromAddress : mailUsername);
            message.setTo(to);
            message.setSubject("Your MyItineri password reset code");
            message.setText(body);
            mailSender.send(message);
        } catch (Exception e) {
            log.error("Could not send password reset email", e);
        }
    }
}
