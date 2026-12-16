import React, { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../constants/Colors';

// Common dial codes, India first. Value passed to/from the parent is always the
// full E.164-style string ("+919876543210") so existing validation and API
// payloads keep working unchanged.
export const COUNTRY_CODES = [
  { name: 'India', code: '+91', flag: '🇮🇳' },
  { name: 'United States / Canada', code: '+1', flag: '🇺🇸' },
  { name: 'United Kingdom', code: '+44', flag: '🇬🇧' },
  { name: 'United Arab Emirates', code: '+971', flag: '🇦🇪' },
  { name: 'Singapore', code: '+65', flag: '🇸🇬' },
  { name: 'Australia', code: '+61', flag: '🇦🇺' },
  { name: 'Saudi Arabia', code: '+966', flag: '🇸🇦' },
  { name: 'Qatar', code: '+974', flag: '🇶🇦' },
  { name: 'Oman', code: '+968', flag: '🇴🇲' },
  { name: 'Kuwait', code: '+965', flag: '🇰🇼' },
  { name: 'Bahrain', code: '+973', flag: '🇧🇭' },
  { name: 'Nepal', code: '+977', flag: '🇳🇵' },
  { name: 'Sri Lanka', code: '+94', flag: '🇱🇰' },
  { name: 'Bangladesh', code: '+880', flag: '🇧🇩' },
  { name: 'Bhutan', code: '+975', flag: '🇧🇹' },
  { name: 'Maldives', code: '+960', flag: '🇲🇻' },
  { name: 'Pakistan', code: '+92', flag: '🇵🇰' },
  { name: 'Thailand', code: '+66', flag: '🇹🇭' },
  { name: 'Malaysia', code: '+60', flag: '🇲🇾' },
  { name: 'Indonesia', code: '+62', flag: '🇮🇩' },
  { name: 'Hong Kong', code: '+852', flag: '🇭🇰' },
  { name: 'Japan', code: '+81', flag: '🇯🇵' },
  { name: 'South Korea', code: '+82', flag: '🇰🇷' },
  { name: 'China', code: '+86', flag: '🇨🇳' },
  { name: 'Germany', code: '+49', flag: '🇩🇪' },
  { name: 'France', code: '+33', flag: '🇫🇷' },
  { name: 'Italy', code: '+39', flag: '🇮🇹' },
  { name: 'Spain', code: '+34', flag: '🇪🇸' },
  { name: 'Netherlands', code: '+31', flag: '🇳🇱' },
  { name: 'Switzerland', code: '+41', flag: '🇨🇭' },
  { name: 'Russia', code: '+7', flag: '🇷🇺' },
  { name: 'South Africa', code: '+27', flag: '🇿🇦' },
  { name: 'New Zealand', code: '+64', flag: '🇳🇿' },
  { name: 'Turkey', code: '+90', flag: '🇹🇷' },
];

// Longest code first so "+971..." isn't mistaken for "+97...".
const BY_LENGTH = [...COUNTRY_CODES].sort((a, b) => b.code.length - a.code.length);

const splitValue = (value) => {
  const v = (value || '').trim();
  if (v.startsWith('+')) {
    const match = BY_LENGTH.find((c) => v.startsWith(c.code));
    if (match) return { country: match, number: v.slice(match.code.length) };
  }
  return { country: COUNTRY_CODES[0], number: v.replace(/^\+/, '') };
};

export default function PhoneInput({ value, onChangeText, placeholder = 'Phone number', style }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const { country, number } = useMemo(() => splitValue(value), [value]);

  const filtered = COUNTRY_CODES.filter(
    (c) => c.name.toLowerCase().includes(query.toLowerCase()) || c.code.includes(query)
  );

  const emit = (c, n) => {
    const digits = n.replace(/\D/g, '');
    onChangeText(digits ? `${c.code}${digits}` : '');
  };

  return (
    <View style={[styles.row, style]}>
      <TouchableOpacity style={styles.codeButton} onPress={() => setOpen(true)} activeOpacity={0.8}>
        <Text style={styles.codeText}>{country.flag} {country.code}</Text>
        <Ionicons name="chevron-down" size={14} color={Colors.textMuted} />
      </TouchableOpacity>
      <TextInput
        style={styles.number}
        value={number}
        onChangeText={(n) => emit(country, n)}
        placeholder={placeholder}
        placeholderTextColor={Colors.textMuted}
        keyboardType="phone-pad"
      />
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <Text style={styles.sheetTitle}>Select country code</Text>
            <TextInput
              style={styles.search}
              value={query}
              onChangeText={setQuery}
              placeholder="Search country or code"
              placeholderTextColor={Colors.textMuted}
            />
            <FlatList
              data={filtered}
              keyExtractor={(c) => c.name}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.option}
                  onPress={() => {
                    emit(item, number);
                    setOpen(false);
                    setQuery('');
                  }}
                >
                  <Text style={styles.optionName}>{item.flag}  {item.name}</Text>
                  <Text style={styles.optionCode}>{item.code}</Text>
                </TouchableOpacity>
              )}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'stretch', marginBottom: 8 },
  codeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    marginRight: 8,
  },
  codeText: { fontSize: 13, color: Colors.text, fontWeight: '600' },
  number: {
    flex: 1,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: Colors.text,
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 },
  sheet: {
    backgroundColor: Colors.card,
    borderRadius: 16,
    padding: 16,
    maxHeight: '75%',
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
  },
  sheetTitle: { fontSize: 16, fontWeight: '800', color: Colors.text, marginBottom: 10 },
  search: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: Colors.text,
    marginBottom: 8,
  },
  option: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 12 },
  optionName: { fontSize: 14, color: Colors.text },
  optionCode: { fontSize: 14, color: Colors.textMuted, fontWeight: '600' },
});
