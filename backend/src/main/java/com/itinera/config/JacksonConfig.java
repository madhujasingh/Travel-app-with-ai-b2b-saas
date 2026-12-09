package com.itinera.config;

import com.fasterxml.jackson.datatype.hibernate6.Hibernate6Module;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

// Without this, Jackson tries to serialize a lazy @ManyToOne/@OneToMany
// association's raw Hibernate proxy object directly and throws
// InvalidDefinitionException ("no serializer found for
// ByteBuddyInterceptor") instead of either the real entity or null. Left at
// its default settings - FORCE_LAZY_LOADING stays off, so an uninitialized
// association serializes as null rather than triggering a fresh query;
// callers that need the real data use a JOIN FETCH query instead (see
// BookingRepository.findByUserId).
@Configuration
public class JacksonConfig {

    @Bean
    public Hibernate6Module hibernate6Module() {
        return new Hibernate6Module();
    }
}
