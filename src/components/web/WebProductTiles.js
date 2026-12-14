// The product tab strip that sits in the hero banner on desktop: one compact
// tab per bookable product, icon inline with its label, underline on the
// active one. A horizontal tab row (Stays / Flights / Car rentals...) is how
// dense, functional travel sites navigate between products - the previous
// version used large standalone icon tiles, which reads as a mobile app's
// icon grid rather than a site's navigation.
import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../constants/Colors';
import SERVICE_IMAGES from '../../data/serviceImages';

export const PRODUCTS = [
  { key: 'home', label: 'Home', route: 'HomeTab', icon: 'home-outline', isTab: true },
  { key: 'flights', label: 'Flights', route: 'Flights', image: SERVICE_IMAGES.flights },
  { key: 'hotels', label: 'Hotels', route: 'Hotels', image: SERVICE_IMAGES.hotels },
  { key: 'activities', label: 'Activities', route: 'Activities', image: SERVICE_IMAGES.activities },
  { key: 'cabs', label: 'Cabs', route: 'Cabs', image: SERVICE_IMAGES.cabs },
  { key: 'packages', label: 'Packages', route: 'LandPackage', image: SERVICE_IMAGES.landPackage },
  { key: 'insurance', label: 'Insurance', route: 'TripSafe', image: SERVICE_IMAGES.tripsafe },
];

const WebProductTiles = ({ active }) => {
  const navigation = useNavigation();

  return (
    <View style={styles.row}>
      {PRODUCTS.map((product) => {
        const isActive = product.key === active;
        return (
          <Pressable
            key={product.key}
            onPress={() => {
              if (isActive) return;
              // Home lives in the tab navigator; the products are stack screens.
              if (product.isTab) {
                navigation.navigate('CustomerTabs', { screen: product.route });
              } else {
                navigation.navigate(product.route);
              }
            }}
            style={({ hovered }) => [styles.tab, hovered && !isActive && styles.tabHovered]}
          >
            {product.image ? (
              <Image source={product.image} style={styles.tabImage} resizeMode="contain" />
            ) : (
              <Ionicons name={product.icon} size={18} color="#FFFFFF" />
            )}
            <Text style={[styles.label, isActive && styles.labelActive]}>{product.label}</Text>
            {isActive && <View style={styles.underline} />}
          </Pressable>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    // The active underline below is absolutely positioned - without this,
    // position:absolute resolves against the nearest positioned ancestor
    // instead of this tab, the same way the search dropdown bug worked
    // (see WebSearchPanel's `panel` style).
    position: 'relative',
    transitionDuration: '150ms',
    transitionProperty: 'background-color',
  },
  tabHovered: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  tabImage: {
    width: 20,
    height: 20,
  },
  label: {
    fontSize: 13.5,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.85)',
  },
  labelActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  underline: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 0,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: Colors.primary,
  },
});

export default WebProductTiles;
