// Desktop hero: a compact solid-colour banner with the page title, the
// product tab strip, and the search panel - the shape dense, functional
// travel sites (Booking.com, Skyscanner) use instead of a big marketing
// photo. Deliberately drops the full-bleed stock photo a landing page would
// use: the search panel is the point of this band, not a photo behind it.
//
// Screens render this only on desktop and keep their existing compact mobile
// hero below the breakpoint, so nothing about the phone layout changes.
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../constants/Colors';
import { CONTENT_MAX_WIDTH } from '../../hooks/useResponsive';
import WebProductTiles from './WebProductTiles';
import WebHeroTopBar from './WebHeroTopBar';

// `compact` is for pages that aren't products - cart, profile, deals, messages.
// They get a shorter band still, so they read as part of the site without a
// full product-search banner over a shopping cart.
const WebHero = ({
  title,
  subtitle,
  activeProduct,
  compact = false,
  // Left-aligned variant for product pages with trust badges.
  align = 'center',
  eyebrow,
  badges,
  children,
}) => {
  const isLeft = align === 'left';

  return (
    <View style={[styles.hero, compact && styles.heroCompact]}>
      <View style={styles.topBar}>
        <WebHeroTopBar />
      </View>

      <View style={styles.tiles}>
        <WebProductTiles active={activeProduct} />
      </View>

      <View
        style={[
          styles.content,
          compact && styles.contentCompact,
          isLeft && styles.contentLeft,
        ]}
      >
        {!!eyebrow && <Text style={styles.eyebrow}>{eyebrow}</Text>}

        <Text style={[styles.title, isLeft && styles.titleLeft]}>{title}</Text>

        {!!subtitle && (
          <Text style={[styles.subtitle, isLeft && styles.subtitleLeft]}>{subtitle}</Text>
        )}

        {!!badges?.length && (
          <View style={styles.badges}>
            {badges.map((badge) => (
              <View key={badge.label} style={styles.badge}>
                <Ionicons name={badge.icon} size={14} color="rgba(255,255,255,0.85)" />
                <Text style={styles.badgeText}>{badge.label}</Text>
              </View>
            ))}
          </View>
        )}

        {children}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  hero: {
    width: '100%',
    backgroundColor: Colors.primaryDark,
    paddingTop: 16,
    paddingBottom: 28,
    paddingHorizontal: 24,
  },
  heroCompact: {
    paddingBottom: 20,
  },
  topBar: {
    width: '100%',
    marginBottom: 14,
  },
  tiles: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: 'center',
    marginBottom: 14,
  },
  content: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: 'center',
    alignItems: 'center',
    gap: 14,
  },
  contentCompact: {
    gap: 10,
  },
  contentLeft: {
    alignItems: 'flex-start',
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.2,
    color: 'rgba(255, 255, 255, 0.8)',
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 26,
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  titleLeft: {
    textAlign: 'left',
    fontSize: 28,
  },
  subtitle: {
    fontSize: 14.5,
    lineHeight: 20,
    color: 'rgba(255, 255, 255, 0.82)',
    textAlign: 'center',
    maxWidth: 640,
  },
  subtitleLeft: {
    textAlign: 'left',
    maxWidth: 560,
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 20,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  badgeText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.85)',
  },
});

export default WebHero;
