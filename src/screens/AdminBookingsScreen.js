import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../constants/Colors';
import { useAuth } from '../context/AuthContext';
import API_CONFIG from '../config/api';
import { appAlert } from '../utils/appAlert';

// Unified read-only view across all six booking entities (packages,
// flights, hotels, activities, cabs, TripSafe) - see AdminBookingService on
// the backend. Exists so an admin can look up "what did this customer book
// and what's the status" without knowing which of the six tables it lives
// in.
const TYPE_FILTERS = [
  { label: 'All', value: 'ALL' },
  { label: 'Packages', value: 'PACKAGE' },
  { label: 'Flights', value: 'FLIGHT' },
  { label: 'Hotels', value: 'HOTEL' },
  { label: 'Activities', value: 'ACTIVITY' },
  { label: 'Cabs', value: 'CAB' },
  { label: 'TripSafe', value: 'TRIPSAFE' },
];

const TYPE_META = {
  PACKAGE: { label: 'Package', color: Colors.primary, icon: 'briefcase-outline' },
  FLIGHT: { label: 'Flight', color: Colors.accentBlue, icon: 'airplane-outline' },
  HOTEL: { label: 'Hotel', color: '#8E44AD', icon: 'business-outline' },
  ACTIVITY: { label: 'Activity', color: '#D68910', icon: 'ticket-outline' },
  CAB: { label: 'Cab', color: '#16A085', icon: 'car-outline' },
  TRIPSAFE: { label: 'TripSafe', color: '#C0392B', icon: 'shield-checkmark-outline' },
};

const statusTone = (status) => {
  const s = (status || '').toUpperCase();
  if (s.includes('FAIL') || s.includes('CANCEL') || s.includes('REFUND')) return Colors.error;
  if (s.includes('PENDING') || s.includes('HOLD') || s.includes('PROCESSING')) return '#D68910';
  if (s.includes('SUCCESS') || s.includes('CONFIRM') || s.includes('COMPLETE') || s === 'PAID') return Colors.success;
  return Colors.textMuted;
};

const formatAmount = (amount) =>
  amount == null ? '—' : `₹${Number(amount).toLocaleString('en-IN')}`;

const formatDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

const AdminBookingsScreen = ({ navigation }) => {
  const { token } = useAuth();

  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [query, setQuery] = useState('');

  const load = async ({ background = false } = {}) => {
    if (!background) setLoading(true);
    try {
      const response = await fetch(`${API_CONFIG.BASE_URL}/admin/bookings`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.message || 'Failed to load bookings');
      }
      setBookings(Array.isArray(data) ? data : []);
    } catch (error) {
      appAlert('Bookings', error.message || 'Unable to load bookings right now.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const onRefresh = () => {
    setRefreshing(true);
    load({ background: true });
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bookings.filter((b) => {
      if (typeFilter !== 'ALL' && b.type !== typeFilter) return false;
      if (!q) return true;
      return (
        b.customerName?.toLowerCase().includes(q) ||
        b.customerEmail?.toLowerCase().includes(q) ||
        b.customerPhone?.toLowerCase().includes(q) ||
        b.reference?.toLowerCase().includes(q) ||
        b.summary?.toLowerCase().includes(q)
      );
    });
  }, [bookings, typeFilter, query]);

  const renderItem = ({ item }) => {
    const meta = TYPE_META[item.type] || { label: item.type, color: Colors.textMuted, icon: 'help-circle-outline' };
    const tone = statusTone(item.status);
    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={[styles.typeBadge, { backgroundColor: meta.color }]}>
            <Ionicons name={meta.icon} size={12} color={Colors.secondary} />
            <Text style={styles.typeBadgeText}>{meta.label}</Text>
          </View>
          {item.status ? (
            <View style={[styles.statusBadge, { backgroundColor: tone }]}>
              <Text style={styles.statusBadgeText}>{item.status}</Text>
            </View>
          ) : null}
        </View>

        <Text style={styles.summary} numberOfLines={2}>{item.summary || '—'}</Text>

        <View style={styles.row}>
          <Ionicons name="person-outline" size={14} color={Colors.textMuted} />
          <Text style={styles.rowText}>{item.customerName || 'Unknown customer'}</Text>
        </View>
        {!!item.customerPhone && (
          <View style={styles.row}>
            <Ionicons name="call-outline" size={14} color={Colors.textMuted} />
            <Text style={styles.rowText}>{item.customerPhone}</Text>
          </View>
        )}
        {!!item.customerEmail && (
          <View style={styles.row}>
            <Ionicons name="mail-outline" size={14} color={Colors.textMuted} />
            <Text style={styles.rowText} numberOfLines={1}>{item.customerEmail}</Text>
          </View>
        )}

        <View style={styles.footer}>
          <View>
            <Text style={styles.footerLabel}>Booking ID</Text>
            <Text style={styles.footerValue}>{item.reference || item.id}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.footerLabel}>Amount</Text>
            <Text style={styles.footerValue}>{formatAmount(item.amount)}</Text>
          </View>
        </View>
        {item.paymentStatus ? (
          <Text style={styles.paymentStatus}>Payment: {item.paymentStatus}</Text>
        ) : null}
        <Text style={styles.dateText}>{formatDate(item.bookingDate)}</Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar backgroundColor={Colors.primary} barStyle="light-content" />
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="chevron-back" size={26} color={Colors.secondary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Total Bookings</Text>
        <View style={{ width: 26 }} />
      </View>

      <View style={styles.searchWrap}>
        <Ionicons name="search-outline" size={16} color={Colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Search by name, email, phone or booking ID"
          placeholderTextColor={Colors.textMuted}
        />
      </View>

      <View style={styles.chipRow}>
        <FlatList
          data={TYPE_FILTERS}
          horizontal
          showsHorizontalScrollIndicator={false}
          keyExtractor={(item) => item.value}
          contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[styles.chip, typeFilter === item.value && styles.chipActive]}
              onPress={() => setTypeFilter(item.value)}
            >
              <Text style={[styles.chipText, typeFilter === item.value && styles.chipTextActive]}>
                {item.label}
              </Text>
            </TouchableOpacity>
          )}
        />
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={Colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => `${item.type}-${item.id}`}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              {bookings.length === 0 ? 'No bookings yet.' : 'No bookings match this search.'}
            </Text>
          }
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  headerTitle: { color: Colors.secondary, fontSize: 17, fontWeight: '700' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.card,
    marginHorizontal: 16,
    marginTop: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  searchInput: { flex: 1, fontSize: 13.5, color: Colors.text },
  chipRow: { marginTop: 12 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
  },
  chipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: { fontSize: 12.5, color: Colors.text },
  chipTextActive: { color: Colors.secondary, fontWeight: '700' },
  listContent: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 30 },
  card: {
    backgroundColor: Colors.card,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  typeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  typeBadgeText: { fontSize: 10.5, fontWeight: '700', color: Colors.secondary },
  statusBadge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  statusBadgeText: { fontSize: 10.5, fontWeight: '700', color: Colors.secondary },
  summary: { fontSize: 14.5, fontWeight: '700', color: Colors.text, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 4 },
  rowText: { fontSize: 12.5, color: Colors.textLight, flexShrink: 1 },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    marginTop: 8,
    paddingTop: 8,
  },
  footerLabel: { fontSize: 10.5, color: Colors.textMuted, marginBottom: 2 },
  footerValue: { fontSize: 13, color: Colors.text, fontWeight: '700' },
  paymentStatus: { fontSize: 11.5, color: Colors.textMuted, marginTop: 6 },
  dateText: { fontSize: 11, color: Colors.textMuted, marginTop: 4 },
  emptyText: { textAlign: 'center', color: Colors.textMuted, marginTop: 40, fontSize: 13 },
});

export default AdminBookingsScreen;
