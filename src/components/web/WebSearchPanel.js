// The dark translucent search panel that overlaps the bottom of the hero on
// desktop. Fields sit in one row with their labels above them, and the search
// action is a square orange button on the right.
//
// `tabs` renders an optional row above the fields (One Way / Round Trip style),
// `chips` an optional row below (special fares, trip options).
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../constants/Colors';
import { CONTENT_MAX_WIDTH } from '../../hooks/useResponsive';

export const WebPanelTabs = ({ options, value, onChange }) => (
  <View style={styles.tabRow}>
    {options.map((option) => {
      const isActive = option.value === value;
      return (
        <Pressable
          key={option.value}
          onPress={() => onChange(option.value)}
          style={({ hovered }) => [styles.tab, hovered && styles.tabHovered]}
        >
          <Text style={[styles.tabText, isActive && styles.tabTextActive]}>{option.label}</Text>
          {isActive && <View style={styles.tabUnderline} />}
        </Pressable>
      );
    })}
  </View>
);

export const WebPanelChips = ({ label, options, value, onChange }) => (
  <View style={styles.chipRow}>
    {!!label && <Text style={styles.chipRowLabel}>{label}</Text>}
    {options.map((option) => {
      const isActive = option.value === value;
      return (
        <Pressable
          key={option.value}
          onPress={() => onChange(option.value)}
          style={({ hovered }) => [
            styles.chip,
            isActive && styles.chipActive,
            hovered && !isActive && styles.chipHovered,
          ]}
        >
          <Text style={[styles.chipText, isActive && styles.chipTextActive]}>{option.label}</Text>
        </Pressable>
      );
    })}
  </View>
);

const WebSearchPanel = ({
  tabs,
  chips,
  children,
  // An optional second row of fields, for forms with more inputs than fit on
  // one line - keeps them in the panel instead of pushing them below the fold.
  secondary,
  onSearch,
  searching = false,
  // 'light' is the white card used on Hotels: the fields sit on white rather
  // than over the photo, so labels go dark and the search button gets a label.
  variant = 'dark',
  // Multi-city has a variable number of legs, so its fields stack in rows and
  // the search button moves to its own line instead of sitting in the row.
  stacked = false,
  searchLabel,
}) => {
  const isLight = variant === 'light';

  const searchButton = (
    <Pressable
      onPress={onSearch}
      disabled={searching}
      style={({ hovered }) => [
        styles.searchButton,
        stacked && styles.searchButtonWide,
        !!searchLabel && styles.searchButtonLabelled,
        hovered && styles.searchButtonHovered,
        searching && styles.searchButtonDisabled,
      ]}
      accessibilityLabel="Search"
    >
      {searching ? (
        <ActivityIndicator color="#FFFFFF" />
      ) : searchLabel ? (
        <>
          <Ionicons name="search" size={18} color="#FFFFFF" />
          <Text style={styles.searchButtonText}>{searchLabel}</Text>
        </>
      ) : (
        <Ionicons name="search" size={24} color="#FFFFFF" />
      )}
    </Pressable>
  );

  return (
    <View style={[styles.panel, isLight && styles.panelLight]}>
      {tabs}
      {stacked ? (
        <>
          <View style={styles.stack}>{children}</View>
          <View style={styles.stackAction}>{searchButton}</View>
        </>
      ) : (
        <>
          <View style={styles.fieldRow}>
            {children}
            {searchButton}
          </View>
          {!!secondary && <View style={styles.secondaryRow}>{secondary}</View>}
        </>
      )}
      {chips}
    </View>
  );
};

const styles = StyleSheet.create({
  panelLight: {
    backgroundColor: Colors.card,
    paddingHorizontal: 26,
    paddingVertical: 24,
    borderRadius: 18,
  },
  // A solid white card, not the previous translucent dark glass - sitting
  // directly in the colour banner the way Booking.com/Skyscanner-style search
  // forms do, rather than overlapping a photo. `variant="light"` (Hotels)
  // renders identically now; kept as a separate prop rather than removed so
  // call sites don't need to change.
  panel: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: 'center',
    backgroundColor: Colors.card,
    borderRadius: 16,
    paddingHorizontal: 22,
    paddingVertical: 20,
    gap: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.12,
    shadowRadius: 24,
    // Establishes the stacking context the zIndex values below actually need -
    // on web, z-index is a no-op on a statically-positioned element, which
    // every view here was until now. Without this, the panel's own stacking
    // order fell back to plain document order regardless of the zIndex
    // values, so the chips/secondary row (rendered after fieldRow) painted
    // over an open autocomplete dropdown instead of under it - the dropdown
    // still showed its first row or so (whatever fit above where the next
    // row's content began), with the rest hidden under opaque siblings.
    position: 'relative',
  },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
    // A field's autocomplete dropdown is absolutely positioned and must paint
    // over the chips row below it, which comes later in document order -
    // position is required for zIndex to do anything at all on web.
    position: 'relative',
    zIndex: 20,
  },
  searchButton: {
    width: 68,
    height: 56,
    borderRadius: 10,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    transitionDuration: '150ms',
    transitionProperty: 'background-color',
  },
  searchButtonHovered: {
    backgroundColor: Colors.primaryDark,
  },
  searchButtonDisabled: {
    opacity: 0.7,
  },
  searchButtonWide: {
    width: 'auto',
    paddingHorizontal: 36,
  },
  searchButtonLabelled: {
    width: 'auto',
    flexDirection: 'row',
    gap: 9,
    paddingHorizontal: 30,
  },
  searchButtonText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  stack: {
    gap: 12,
    position: 'relative',
    zIndex: 20,
  },
  stackAction: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },

  tabRow: {
    flexDirection: 'row',
    gap: 26,
  },
  tab: {
    paddingBottom: 6,
  },
  tabHovered: {
    opacity: 0.7,
  },
  tabText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.textLight,
  },
  tabTextActive: {
    color: Colors.primaryDark,
    fontWeight: '700',
  },
  tabUnderline: {
    height: 2.5,
    borderRadius: 2,
    backgroundColor: Colors.primary,
    marginTop: 5,
  },

  secondaryRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    flexWrap: 'wrap',
    gap: 12,
    position: 'relative',
    zIndex: 10,
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    position: 'relative',
    zIndex: 1,
  },
  chipRowLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Colors.textLight,
    marginRight: 4,
  },
  chip: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    transitionDuration: '150ms',
    transitionProperty: 'border-color, background-color',
  },
  chipHovered: {
    borderColor: Colors.primary,
  },
  chipActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primarySoft,
  },
  chipText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.textLight,
  },
  chipTextActive: {
    color: Colors.primaryDark,
    fontWeight: '700',
  },
});

export default WebSearchPanel;
