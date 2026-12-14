import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  StatusBar,
  FlatList,
  ActivityIndicator,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import API_CONFIG from '../config/api';
import usePolling from '../hooks/usePolling';

const INCOMING_REQUESTS_POLL_INTERVAL_MS = 20000;

// A deliberately neutral palette local to this screen only - the shared
// Colors.js orange/peach theme is the customer-facing brand identity, but an
// operator-facing admin console reads as more professional in slate + a
// single muted accent, the way Stripe/Linear-style dashboards look rather
// than a consumer app. Scoped here so customer screens are untouched.
const ADMIN = {
  bg: '#F3F4F6',
  headerBg: '#0F172A',
  headerBorder: '#1E293B',
  card: '#FFFFFF',
  border: '#E5E7EB',
  text: '#111827',
  textMuted: '#6B7280',
  textLight: '#4B5563',
  accent: '#2563EB',
  accentSoft: '#EFF6FF',
  slate: '#334155',
  slateSoft: '#F1F5F9',
  success: '#059669',
  successSoft: '#ECFDF5',
  warning: '#D97706',
  warningSoft: '#FFFBEB',
  danger: '#DC2626',
  dangerSoft: '#FEF2F2',
};

const timeAgo = (isoDate) => {
  if (!isoDate) return '';
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
};

const B2BDashboard = ({ navigation }) => {
  const { user, token, logout } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [incomingRequests, setIncomingRequests] = useState([]);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const hasLoadedRequestsOnceRef = useRef(false);

  const loadIncomingRequests = useCallback(async () => {
    if (isAdmin || !token) {
      return;
    }

    if (!hasLoadedRequestsOnceRef.current) {
      setLoadingRequests(true);
    }
    try {
      const response = await fetch(`${API_CONFIG.BASE_URL}/messages/conversations/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.message || 'Failed to load requests');
      }
      setIncomingRequests(Array.isArray(data) ? data : []);
    } catch (error) {
      // silent on background polls; the list simply keeps its last known state
    } finally {
      hasLoadedRequestsOnceRef.current = true;
      setLoadingRequests(false);
    }
  }, [isAdmin, token]);

  usePolling(loadIncomingRequests, INCOMING_REQUESTS_POLL_INTERVAL_MS);

  // Real cross-customer booking data (AdminBookingService on the backend) -
  // backs both the "Total Bookings" tile below and the stat cards. Admin
  // only - a supplier has no business seeing every customer's bookings.
  const [bookingStats, setBookingStats] = useState(null);
  const [bookingStatsLoading, setBookingStatsLoading] = useState(true);

  useEffect(() => {
    if (!isAdmin || !token) {
      setBookingStatsLoading(false);
      return;
    }
    let active = true;
    (async () => {
      try {
        const response = await fetch(`${API_CONFIG.BASE_URL}/admin/bookings`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await response.json();
        if (!active || !response.ok || !Array.isArray(data)) return;
        const totalBookings = data.length;
        const totalRevenue = data.reduce((sum, b) => sum + Number(b.amount || 0), 0);
        const needsAttention = data.filter((b) => {
          const s = (b.status || '').toUpperCase();
          return s.includes('FAIL') || s.includes('PENDING') || s.includes('HOLD') || s.includes('PROCESSING');
        }).length;
        setBookingStats({ totalBookings, totalRevenue, needsAttention });
      } catch (error) {
        if (active) setBookingStats(null);
      } finally {
        if (active) setBookingStatsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [isAdmin, token]);

  // TripJack's own agent wallet balance (/ums/v1/user-detail passthrough) -
  // one shared platform-level balance, not per-user, so shown to both admin
  // and supplier roles rather than gated like the admin-only stats below.
  const [wallet, setWallet] = useState(null);
  const [walletLoading, setWalletLoading] = useState(true);

  // What could actually fund a booking: the wallet plus any unused credit.
  // A booking debits this, so when it is near zero bookings fail - which has
  // already happened once in production.
  const LOW_BALANCE_THRESHOLD = 5000;
  const spendableBalance =
    Number(wallet?.walletBalance || 0) + Number(wallet?.creditBalance || 0);
  const walletIsLow = !!wallet && spendableBalance < LOW_BALANCE_THRESHOLD;

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await fetch(`${API_CONFIG.BASE_URL}/flights/user-balance`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await response.json();
        const bs = data?.user?.bs || data?.bs || null;
        if (active) setWallet(bs);
      } catch (error) {
        if (active) setWallet(null);
      } finally {
        if (active) setWalletLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  const adminFeatures = [
    {
      id: 1,
      title: 'Client Management',
      description: 'Manage your client database',
      icon: 'people-outline',
      screen: 'ClientManagement',
    },
    {
      id: 2,
      title: 'Supplier Network',
      description: 'Connect with suppliers',
      icon: 'git-network-outline',
      screen: 'SupplierNetwork',
    },
    {
      id: 3,
      title: 'Booking Management',
      description: 'Track all bookings',
      icon: 'clipboard-outline',
      screen: 'BookingManagement',
    },
    {
      id: 4,
      title: 'Analytics',
      description: 'Business insights',
      icon: 'bar-chart-outline',
      screen: 'Analytics',
    },
    {
      id: 5,
      title: 'Commission Tracking',
      description: 'Track your earnings',
      icon: 'cash-outline',
      screen: 'CommissionTracking',
    },
    {
      id: 6,
      title: 'Promo Banners',
      description: 'Manage homepage & hotel deal banners',
      icon: 'megaphone-outline',
      screen: 'PromoBanners',
    },
    {
      id: 7,
      title: 'Hotel Catalog',
      description: 'Sync TripJack hotel static content',
      icon: 'business-outline',
      screen: 'HotelCatalogAdmin',
    },
    {
      id: 8,
      title: 'Platform Settings',
      description: 'Adjust the flight convenience fee',
      icon: 'pricetag-outline',
      screen: 'AdminPlatformSettings',
    },
    {
      id: 9,
      title: 'HotelBeds Bookings',
      description: 'Look up activity bookings directly from HotelBeds',
      icon: 'search-outline',
      screen: 'ActivityBookingListAdmin',
    },
  ];

  const renderSupplierRequest = ({ item }) => (
    <TouchableOpacity
      style={styles.requestCard}
      onPress={() => navigation.navigate('ChatScreen', { conversation: item })}
      activeOpacity={0.8}
    >
      <View style={styles.requestHeader}>
        <View style={styles.requestTitleRow}>
          <Ionicons name="location-outline" size={18} color={ADMIN.accent} />
          <Text style={styles.requestDestination}>{item.destination || 'General request'}</Text>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: ADMIN.accentSoft }]}>
          <Text style={[styles.statusText, { color: ADMIN.accent }]}>New</Text>
        </View>
      </View>

      <View style={styles.requestDetails}>
        {item.numberOfPeople ? (
          <View style={styles.requestDetailRow}>
            <Ionicons name="people-outline" size={14} color={ADMIN.textMuted} />
            <Text style={styles.requestDetailText}>{item.numberOfPeople} Travelers</Text>
          </View>
        ) : null}
        {item.budget ? (
          <View style={styles.requestDetailRow}>
            <Ionicons name="cash-outline" size={14} color={ADMIN.textMuted} />
            <Text style={styles.requestDetailText}>Budget: {item.budget}</Text>
          </View>
        ) : null}
        {item.summary ? (
          <View style={styles.requestDetailRow}>
            <Ionicons name="document-text-outline" size={14} color={ADMIN.textMuted} />
            <Text style={styles.requestDetailText} numberOfLines={1}>
              {item.summary}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.requestFooter}>
        <View style={styles.deadlineRow}>
          <Ionicons name="time-outline" size={12} color={ADMIN.textMuted} />
          <Text style={styles.deadlineText}>Received {timeAgo(item.createdAt)}</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={ADMIN.accent} />
      </View>
    </TouchableOpacity>
  );

  // One shared row component for every admin link/action - icon chip, title,
  // description, chevron. Each item used to carry its own bespoke card
  // (different background colour, border, shape) which read as inconsistent
  // rather than designed; a single component with only the icon chip colour
  // varying keeps a coherent visual language across the whole dashboard.
  const renderActionRow = (item) => (
    <TouchableOpacity
      key={item.id}
      style={styles.actionRow}
      activeOpacity={0.75}
      onPress={item.onPress}
    >
      <View style={[styles.actionIconChip, { backgroundColor: item.iconBg }]}>
        <Ionicons name={item.icon} size={20} color={item.iconColor} />
      </View>
      <View style={styles.actionRowContent}>
        <Text style={styles.actionRowTitle}>{item.title}</Text>
        {!!item.description && (
          <Text style={styles.actionRowDescription} numberOfLines={2}>{item.description}</Text>
        )}
      </View>
      <Ionicons name="chevron-forward" size={18} color={ADMIN.textMuted} />
    </TouchableOpacity>
  );

  const quickActions = [
    {
      id: 'markup',
      title: 'Markup',
      description: 'Set what you add on top of supplier fares, per service.',
      icon: 'trending-up-outline',
      iconBg: ADMIN.successSoft,
      iconColor: ADMIN.success,
      onPress: () => navigation.navigate('AdminMarkup'),
    },
    {
      id: 'coupons',
      title: 'Coupon codes',
      description: 'Create and configure discount codes customers can apply at checkout.',
      icon: 'pricetag-outline',
      iconBg: ADMIN.accentSoft,
      iconColor: ADMIN.accent,
      onPress: () => navigation.navigate('AdminCoupons'),
    },
    {
      id: 'storefront',
      title: 'View storefront',
      description: 'See flights, hotels, cabs and packages exactly as a customer does.',
      icon: 'storefront-outline',
      iconBg: ADMIN.accentSoft,
      iconColor: ADMIN.accent,
      onPress: () => navigation.navigate('CustomerTabs'),
    },
    {
      id: 'upload-itinerary',
      title: 'Upload a new itinerary',
      description: 'Publish destination packages with highlights, inclusions, and day-wise plans.',
      icon: 'cloud-upload-outline',
      iconBg: ADMIN.slateSoft,
      iconColor: ADMIN.slate,
      onPress: () => navigation.navigate('AdminItineraryUpload'),
    },
    {
      id: 'manage-packages',
      title: 'Manage packages',
      description: 'Every package in the catalogue - edit, change its photo, or take it off sale.',
      icon: 'albums-outline',
      iconBg: ADMIN.slateSoft,
      iconColor: ADMIN.slate,
      onPress: () => navigation.navigate('AdminItineraries'),
    },
    {
      id: 'poster-studio',
      title: 'Auto-create flyers and posters',
      description: 'Pick an itinerary, apply a saved template, and generate promo drafts.',
      icon: 'image-outline',
      iconBg: ADMIN.warningSoft,
      iconColor: ADMIN.warning,
      onPress: () => navigation.navigate('AdminPosterStudio'),
    },
  ];

  const shortcuts = [
    { id: 'messages', title: 'Messages', icon: 'chatbubble-ellipses-outline', onPress: () => navigation.navigate('ChatInbox') },
    { id: 'new-booking', title: 'New Booking', icon: 'add-circle-outline', onPress: null },
    { id: 'send-quote', title: 'Send Quote', icon: 'paper-plane-outline', onPress: null },
    { id: 'reports', title: 'Reports', icon: 'bar-chart-outline', onPress: null },
  ];

  const renderAdminQuickActions = () => (
    <View style={styles.quickActions}>
      <Text style={styles.sectionTitle}>Quick Actions</Text>
      <View style={styles.actionList}>
        {quickActions.map(renderActionRow)}
      </View>

      <View style={styles.shortcutRow}>
        {shortcuts.map((item) => (
          <TouchableOpacity key={item.id} style={styles.shortcutButton} onPress={item.onPress || undefined}>
            <Ionicons name={item.icon} size={20} color={ADMIN.accent} style={styles.shortcutIcon} />
            <Text style={styles.shortcutText}>{item.title}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar backgroundColor={ADMIN.headerBg} barStyle="light-content" />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.logoutButton} onPress={logout}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{isAdmin ? 'Admin Dashboard' : 'Supplier Dashboard'}</Text>
        <View style={styles.headerIcons}>
          <TouchableOpacity
            style={styles.messageButton}
            onPress={() => navigation.navigate('ChatInbox')}
          >
            <Ionicons name="chatbubble-ellipses-outline" size={22} color="rgba(255,255,255,0.9)" />
          </TouchableOpacity>
          {/* No onPress yet - there's no notification system behind this
              icon. It previously showed a hardcoded "3" badge implying
              unread alerts that were never real; removed rather than kept
              as a silent lie. */}
          <TouchableOpacity style={styles.notificationButton}>
            <Ionicons name="notifications-outline" size={22} color="rgba(255,255,255,0.9)" />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Welcome Section */}
        <View style={styles.welcomeSection}>
          <Text style={styles.welcomeText}>Welcome back</Text>
          <Text style={styles.businessName}>{user?.name || 'Travel Agency Pro'}</Text>
          <View style={styles.planBadge}>
            <Text style={styles.planBadgeText}>{isAdmin ? 'Administrator' : 'Supplier Access'}</Text>
          </View>
        </View>

        {/* TripJack Wallet Balance */}
        <View style={styles.walletCard}>
          <View style={styles.walletIconWrap}>
            <Ionicons name="wallet-outline" size={20} color="#FFFFFF" />
          </View>
          <View style={styles.walletInfo}>
            <Text style={styles.walletLabel}>TripJack Wallet Balance</Text>
            {walletLoading ? (
              <ActivityIndicator size="small" color="#FFFFFF" style={styles.walletLoader} />
            ) : wallet ? (
              <>
                <Text style={styles.walletAmount}>
                  ₹{Number(wallet.walletBalance || 0).toLocaleString('en-IN')}
                </Text>

                <View style={styles.walletMetaRow}>
                  {/* Null means TripJack has not extended a credit line at all,
                      which is different from a line that is used up - so the two
                      read differently rather than both showing zero. */}
                  <Text style={styles.walletSubtext}>
                    {wallet.creditBalance == null
                      ? 'No credit line'
                      : `Credit: ₹${Number(wallet.creditBalance).toLocaleString('en-IN')}`}
                  </Text>
                  {wallet.totalOutStanding ? (
                    <Text style={styles.walletSubtext}>
                      Outstanding: ₹{Number(wallet.totalOutStanding).toLocaleString('en-IN')}
                    </Text>
                  ) : null}
                </View>

                {walletIsLow ? (
                  <View style={styles.walletWarning}>
                    <Ionicons name="warning-outline" size={14} color={ADMIN.warning} />
                    <Text style={styles.walletWarningText}>
                      Too low to book. Bookings fail on an empty balance - top up before selling.
                    </Text>
                  </View>
                ) : null}
              </>
            ) : (
              <Text style={styles.walletSubtext}>Unable to load balance right now</Text>
            )}
          </View>
        </View>

        {/* Overview stats - Admin only, real data from AdminBookingService */}
        {isAdmin && (
          <View style={styles.statsSection}>
            {bookingStatsLoading ? (
              <ActivityIndicator size="small" color={ADMIN.accent} />
            ) : bookingStats ? (
              <View style={styles.statsGrid}>
                <TouchableOpacity
                  style={styles.statCard}
                  onPress={() => navigation.navigate('BookingManagement')}
                  activeOpacity={0.85}
                >
                  <View style={[styles.statIconChip, { backgroundColor: ADMIN.accentSoft }]}>
                    <Ionicons name="receipt-outline" size={18} color={ADMIN.accent} />
                  </View>
                  <Text style={styles.statValue}>{bookingStats.totalBookings}</Text>
                  <Text style={styles.statTitle}>Total Bookings</Text>
                </TouchableOpacity>
                <View style={styles.statCard}>
                  <View style={[styles.statIconChip, { backgroundColor: ADMIN.successSoft }]}>
                    <Ionicons name="cash-outline" size={18} color={ADMIN.success} />
                  </View>
                  <Text style={styles.statValue}>₹{bookingStats.totalRevenue.toLocaleString('en-IN')}</Text>
                  <Text style={styles.statTitle}>Revenue</Text>
                </View>
                <TouchableOpacity
                  style={styles.statCard}
                  onPress={() => navigation.navigate('BookingManagement')}
                  activeOpacity={0.85}
                >
                  <View style={[styles.statIconChip, { backgroundColor: ADMIN.warningSoft }]}>
                    <Ionicons name="alert-circle-outline" size={18} color={ADMIN.warning} />
                  </View>
                  <Text style={styles.statValue}>{bookingStats.needsAttention}</Text>
                  <Text style={styles.statTitle}>Needs Attention</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        )}

        {/* Quick Actions - Admin only */}
        {isAdmin && renderAdminQuickActions()}

        {/* Incoming Requests - Supplier only */}
        {!isAdmin && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Incoming Requests</Text>
              <TouchableOpacity onPress={() => navigation.navigate('ChatInbox')}>
                <Text style={styles.viewAll}>View All</Text>
              </TouchableOpacity>
            </View>
            {loadingRequests ? (
              <ActivityIndicator size="small" color={ADMIN.accent} style={styles.requestsLoader} />
            ) : incomingRequests.length === 0 ? (
              <View style={styles.emptyRequests}>
                <Ionicons name="mail-open-outline" size={28} color={ADMIN.textMuted} />
                <Text style={styles.emptyRequestsText}>
                  No requests yet. New customer requests forwarded by admin will show up here.
                </Text>
              </View>
            ) : (
              <FlatList
                data={incomingRequests}
                renderItem={renderSupplierRequest}
                keyExtractor={(item) => item.id.toString()}
                scrollEnabled={false}
              />
            )}
          </View>
        )}

        {/* Features - Admin only */}
        {isAdmin && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Features</Text>
            <View style={styles.actionList}>
              {adminFeatures.map((feature) =>
                renderActionRow({
                  id: feature.id,
                  title: feature.title,
                  description: feature.description,
                  icon: feature.icon,
                  iconBg: ADMIN.slateSoft,
                  iconColor: ADMIN.slate,
                  onPress: () => feature.screen && navigation.navigate(feature.screen),
                })
              )}
            </View>
          </View>
        )}

        {/* Bottom Spacing */}
        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: ADMIN.bg,
  },
  header: {
    backgroundColor: ADMIN.headerBg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 15,
    paddingTop: 10,
    borderBottomWidth: 1,
    borderBottomColor: ADMIN.headerBorder,
  },
  logoutButton: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  logoutText: {
    color: 'rgba(255,255,255,0.9)',
    fontWeight: '600',
    fontSize: 12,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  headerIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  messageButton: {
    position: 'relative',
  },
  notificationButton: {
    position: 'relative',
  },
  welcomeSection: {
    padding: 20,
    paddingBottom: 10,
  },
  welcomeText: {
    fontSize: 13,
    color: ADMIN.textMuted,
    fontWeight: '600',
  },
  businessName: {
    fontSize: 24,
    fontWeight: '800',
    color: ADMIN.text,
    marginTop: 3,
  },
  planBadge: {
    marginTop: 8,
    alignSelf: 'flex-start',
    backgroundColor: ADMIN.accentSoft,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  planBadgeText: {
    fontSize: 12.5,
    color: ADMIN.accent,
    fontWeight: '700',
  },
  walletCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: ADMIN.headerBg,
    marginHorizontal: 20,
    marginTop: 10,
    padding: 16,
    borderRadius: 14,
  },
  walletIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  walletInfo: {
    flex: 1,
  },
  walletLabel: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.65)',
    fontWeight: '600',
  },
  walletAmount: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#FFFFFF',
    marginTop: 2,
  },
  walletMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 2,
  },
  walletWarning: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    marginTop: 9,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: 'rgba(217,119,6,0.15)',
  },
  walletWarningText: {
    flex: 1,
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: '700',
    color: '#FBBF24',
  },

  walletSubtext: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.65)',
    marginTop: 2,
  },
  walletLoader: {
    marginTop: 6,
    alignSelf: 'flex-start',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: ADMIN.text,
    marginBottom: 12,
  },
  statsSection: {
    paddingHorizontal: 20,
    paddingTop: 18,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  statCard: {
    flex: 1,
    backgroundColor: ADMIN.card,
    borderRadius: 14,
    padding: 14,
    alignItems: 'flex-start',
    borderWidth: 1,
    borderColor: ADMIN.border,
  },
  statIconChip: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  statValue: {
    fontSize: 16,
    fontWeight: '800',
    color: ADMIN.text,
  },
  statTitle: {
    fontSize: 11,
    color: ADMIN.textMuted,
    marginTop: 3,
    fontWeight: '600',
  },

  quickActions: {
    padding: 20,
  },
  actionList: {
    gap: 10,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: ADMIN.card,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: ADMIN.border,
  },
  actionIconChip: {
    width: 40,
    height: 40,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionRowContent: {
    flex: 1,
  },
  actionRowTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: ADMIN.text,
  },
  actionRowDescription: {
    fontSize: 12,
    lineHeight: 16,
    color: ADMIN.textMuted,
    marginTop: 2,
  },
  shortcutRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 16,
  },
  shortcutButton: {
    flex: 1,
    backgroundColor: ADMIN.card,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: ADMIN.border,
  },
  shortcutIcon: {
    marginBottom: 6,
  },
  shortcutText: {
    fontSize: 11,
    color: ADMIN.textLight,
    fontWeight: '600',
    textAlign: 'center',
  },
  section: {
    padding: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  viewAll: {
    fontSize: 13,
    color: ADMIN.accent,
    fontWeight: '600',
  },
  statusBadge: {
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusText: {
    fontSize: 12,
    fontWeight: 'bold',
  },
  requestCard: {
    backgroundColor: ADMIN.card,
    borderRadius: 12,
    padding: 15,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: ADMIN.border,
  },
  requestHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  requestTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  requestDestination: {
    fontSize: 16,
    fontWeight: 'bold',
    color: ADMIN.text,
    marginLeft: 8,
    flex: 1,
  },
  requestDetails: {
    marginBottom: 12,
  },
  requestDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  requestDetailText: {
    fontSize: 13,
    color: ADMIN.textLight,
    marginLeft: 8,
    flexShrink: 1,
  },
  requestsLoader: {
    marginVertical: 20,
  },
  emptyRequests: {
    alignItems: 'center',
    paddingVertical: 30,
    paddingHorizontal: 20,
    backgroundColor: ADMIN.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: ADMIN.border,
  },
  emptyRequestsText: {
    marginTop: 10,
    textAlign: 'center',
    color: ADMIN.textMuted,
    fontSize: 13,
    lineHeight: 19,
  },
  requestFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: ADMIN.border,
    paddingTop: 12,
  },
  deadlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  deadlineText: {
    fontSize: 12,
    color: ADMIN.textMuted,
    marginLeft: 4,
  },
});

export default B2BDashboard;
