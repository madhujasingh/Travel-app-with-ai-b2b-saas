import React, { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import useResponsive from '../hooks/useResponsive';
import { appAlert } from '../utils/appAlert';
import { useMarkup } from '../context/MarkupContext';
import CouponField from '../components/CouponField';

import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Colors } from '../constants/Colors';
import API_CONFIG from '../config/api';
import { fetchHotelJson } from '../utils/hotelApiErrors';
import { useAuth } from '../context/AuthContext';
import { phoneDigits } from '../utils/inputSanitizers';
import { normalisePan, validatePan } from '../utils/pan';

const TITLES = ['Mr', 'Mrs', 'Ms', 'Miss', 'Master'];

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Doc: "Poll Booking Details every 5 seconds until a terminal status is
// returned or 180 seconds elapses."
const BOOKING_POLL_INTERVAL_MS = 5000;
const MAX_BOOKING_POLL_ATTEMPTS = 36;
const TERMINAL_STATUSES = new Set(['SUCCESS', 'ON_HOLD', 'ABORTED', 'FAILED', 'CANCELLED']);

// Doc: CANCELLATION_PENDING is a distinct "Post-Booking" state, not
// Terminal - "TripJack Ops handles offline. Poll once daily." The 5s/180s
// loop above is the wrong strategy for it, so it's tracked separately: stop
// the aggressive polling immediately rather than burning all 36 attempts in
// 3 minutes for a status that can take a day to resolve.
const SLOW_POLL_STATUS = 'CANCELLATION_PENDING';

// TripJack's authoritative status vocabulary, mapped to user-facing labels.
// PAYMENT_SUCCESS/PAYMENT_PENDING/PENDING are explicitly "Pending" per their
// docs, not success - don't relabel them as anything terminal-sounding.
const STATUS_LABELS = {
  IN_PROGRESS: 'In Progress',
  SUCCESS: 'Confirmed',
  ON_HOLD: 'On Hold',
  PAYMENT_SUCCESS: 'Payment Received - Confirming',
  PAYMENT_PENDING: 'Payment Pending',
  PENDING: 'Pending',
  ABORTED: 'Booking Failed',
  FAILED: 'Booking Failed',
  CANCELLATION_PENDING: 'Cancellation Pending',
  CANCELLED: 'Cancelled',
};

const statusLabel = (status) => STATUS_LABELS[status] || status || STATUS_LABELS.IN_PROGRESS;

const buildInitialTravelers = (rooms) => {
  return (rooms || []).map((room) => {
    const travelers = [];
    for (let i = 0; i < room.adults; i++) {
      travelers.push({ ti: i === 0 ? 'Mr' : 'Mrs', pt: 'ADULT', fN: '', lN: '', pan: '', pNum: '' });
    }
    (room.childAge || []).forEach(() => {
      travelers.push({ ti: 'Master', pt: 'CHILD', fN: '', lN: '', pan: '', pNum: '' });
    });
    return travelers;
  });
};


// Hotel bookings previously lived only inside TripJack, so there was nothing to
// show in My Trips and nothing to reconcile margin against. Best-effort, like
// the flight and cab syncs: a failure here must never block the booking result.
const syncHotelBooking = async (token, entry) => {
  if (!token) return;
  try {
    await fetch(`${API_CONFIG.BASE_URL}/hotel-bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        tripjackBookingId: entry.bookingId,
        hotelName: entry.hotelName,
        cityName: entry.cityName,
        checkIn: entry.checkIn,
        checkOut: entry.checkOut,
        // totalFare is the reviewed rate TripJack was paid - it must stay
        // exactly that. The breakdown is what the customer was charged.
        totalFare: entry.totalFare,
        markupAmount: entry.markupAmount,
        customerTotal: entry.customerTotal,
        status: entry.status,
      }),
    });
  } catch (error) {
    // ignored - best-effort sync
  }
};

const HotelBookingScreen = ({ route, navigation }) => {
  const { centeredForm } = useResponsive();
  const { token } = useAuth();
  const { markupFor } = useMarkup();
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const { tjHotelId, hotelName, searchContext, reviewResult } = route.params;
  const option = reviewResult.option;

  // Charged on top of the reviewed rate; TripJack still receives the rate
  // exactly (paymentInfos below is untouched).
  const supplierTotal = Number(option?.pricing?.totalPrice || 0);
  // Priced with the hotel's own key, the way HotelDetailScreen displays it.
  // Without it a per-hotel markup override showed on the detail page and was
  // not charged here, so the guest saw one price and paid another.
  const markupAmount = markupFor('HOTEL', 'DEFAULT', supplierTotal, 1, tjHotelId || '');
  const couponDiscount = Number(appliedCoupon?.discountAmount || 0);
  // paymentInfos still carries the reviewed rate; only the customer's total moves.
  const customerTotal = Math.max(supplierTotal + markupAmount - couponDiscount, 0);
  const panRequired = Boolean(option?.compliance?.panRequired);
  const passportRequired = Boolean(option?.compliance?.passportRequired);
  const gstType = option?.compliance?.gstType;
  const needsGst = gstType === 'PASSTHROUGH' || gstType === 'RESELLER';

  const [travelers, setTravelers] = useState(() => buildInitialTravelers(searchContext.rooms));
  const [email, setEmail] = useState('');
  const [contact, setContact] = useState('');
  const [countryCode, setCountryCode] = useState('+91');
  const [gstNumber, setGstNumber] = useState('');
  const [gstRegisteredName, setGstRegisteredName] = useState('');
  const [bookingMode, setBookingMode] = useState('HOLD');

  const [submitting, setSubmitting] = useState(false);
  const [bookResponse, setBookResponse] = useState(null);
  const [bookingDetails, setBookingDetails] = useState(null);
  const [polling, setPolling] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [downloadingVoucher, setDownloadingVoucher] = useState(false);

  const updateTraveler = (roomIndex, travelerIndex, field, value) => {
    setTravelers((current) =>
      current.map((room, rIndex) =>
        rIndex !== roomIndex
          ? room
          : room.map((traveler, tIndex) => (tIndex !== travelerIndex ? traveler : { ...traveler, [field]: value }))
      )
    );
  };

  const validate = () => {
    for (const room of travelers) {
      for (const traveler of room) {
        if (!traveler.fN.trim() || !traveler.lN.trim()) {
          return 'Enter a first and last name for every traveller.';
        }
        if (panRequired) {
          // Was a non-empty check only. A wrong PAN is not rejected by the
          // supplier either, so the same structural checks apply here.
          const panIssue = validatePan(traveler.pan, traveler.lN);
          // Named rather than numbered: this loop walks rooms then travellers,
          // so there is no single index, and the name is what the guest will
          // recognise anyway.
          if (panIssue) {
            return `${traveler.fN.trim()} ${traveler.lN.trim()}: ${panIssue}`;
          }
        }
        if (passportRequired && !traveler.pNum.trim()) {
          return 'Passport number is required for every traveller on this rate.';
        }
      }
    }

    const leadNames = travelers.map((room) => `${room[0]?.fN.trim().toLowerCase()} ${room[0]?.lN.trim().toLowerCase()}`);
    if (new Set(leadNames).size !== leadNames.length) {
      return 'The lead traveller name must be unique across rooms.';
    }

    if (!email.trim() || !email.includes('@')) {
      return 'Enter a valid email address for booking confirmation.';
    }
    if (!contact.trim()) {
      return 'Enter a contact phone number.';
    }
    if (!countryCode.trim()) {
      return 'Enter a country dialing code (e.g. +91).';
    }
    if (needsGst && !gstNumber.trim()) {
      return 'This rate requires GST details - enter a GST number.';
    }
    return null;
  };

  const buildBookPayload = () => {
    const roomTravellerInfo = travelers.map((roomTravelers) => ({
      travellerInfo: roomTravelers.map((traveler) => {
        const entry = {
          ti: traveler.ti,
          pt: traveler.pt,
          fN: traveler.fN.trim(),
          lN: traveler.lN.trim(),
        };
        if (panRequired) entry.pan = normalisePan(traveler.pan);
        if (passportRequired) entry.pNum = traveler.pNum.trim();
        return entry;
      }),
    }));

    const payload = {
      bookingId: reviewResult.bookingId,
      roomTravellerInfo,
      deliveryInfo: {
        emails: [email.trim()],
        contacts: [contact.trim()],
        code: [countryCode.trim()],
      },
      type: 'HOTEL',
    };

    if (needsGst) {
      payload.gstInfo = { gstNumber: gstNumber.trim(), registeredName: gstRegisteredName.trim() };
    }

    if (bookingMode === 'INSTANT') {
      payload.paymentInfos = [{ amount: Number(option?.pricing?.totalPrice || 0) }];
    }

    return payload;
  };

  const submitBooking = async () => {
    const validationError = validate();
    if (validationError) {
      appAlert('Check the form', validationError);
      return;
    }

    try {
      setSubmitting(true);
      const payload = buildBookPayload();
      console.log('[hotel book] REQUEST', JSON.stringify(payload));
      const data = await fetchHotelJson(
        `${API_CONFIG.BASE_URL}/hotels/book`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(payload),
        },
        'Unable to submit this booking right now.'
      );
      console.log('[hotel book] RESPONSE', JSON.stringify(data));

      setBookResponse(data);
      pollBookingStatus(data.bookingId || reviewResult.bookingId, 1);
    } catch (err) {
      appAlert('Booking', err.message || 'Unable to submit this booking right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const pollBookingStatus = async (bookingId, attempt) => {
    setPolling(true);
    try {
      const data = await fetchHotelJson(
        `${API_CONFIG.BASE_URL}/hotels/booking-details`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ bookingId }),
        },
        'Unable to check booking status.'
      );

      setBookingDetails(data);
      const status = data?.order?.status;

      syncHotelBooking(token, {
        bookingId,
        hotelName,
        cityName: searchContext?.cityName || searchContext?.destinationLabel,
        checkIn: searchContext?.checkIn,
        checkOut: searchContext?.checkOut,
        totalFare: data?.order?.amount ?? supplierTotal,
        markupAmount,
        customerTotal,
        status: status || 'PENDING',
      });

      const shouldKeepPolling =
        !TERMINAL_STATUSES.has(status) && status !== SLOW_POLL_STATUS && attempt < MAX_BOOKING_POLL_ATTEMPTS;
      if (shouldKeepPolling) {
        await wait(BOOKING_POLL_INTERVAL_MS);
        return pollBookingStatus(bookingId, attempt + 1);
      }
      setPolling(false);
    } catch (err) {
      setPolling(false);
      appAlert('Booking Status', err.message || 'Unable to check booking status.');
    }
  };

  // Confirms a HOLD before its deadline (ddt). Same as Book's async contract -
  // response only acknowledges receipt, so Booking Details must be polled
  // again afterward to learn the real outcome (TripJack: Booking Detail is
  // mandatory after every Hold, Instant, Confirm and Cancel call).
  const confirmHold = async () => {
    const bookingId = bookingDetails?.order?.bookingId || bookResponse?.bookingId || reviewResult.bookingId;

    try {
      setConfirming(true);
      const payload = { bookingId, paymentInfos: [{ amount: Number(option?.pricing?.totalPrice || 0) }] };
      console.log('[hotel confirm-book] REQUEST', JSON.stringify(payload));
      const data = await fetchHotelJson(
        `${API_CONFIG.BASE_URL}/hotels/confirm-book`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(payload),
        },
        'Unable to confirm and pay for this booking.'
      );
      console.log('[hotel confirm-book] RESPONSE', JSON.stringify(data));

      pollBookingStatus(bookingId, 1);
    } catch (err) {
      appAlert('Confirm & Pay', err.message || 'Unable to confirm and pay for this booking.');
    } finally {
      setConfirming(false);
    }
  };

  // Unlike activities (which sometimes get a ready-made supplier voucher),
  // TripJack's hotel API has no equivalent field - we always generate our
  // own from the booking-details response (see HotelVoucherService).
  const downloadVoucher = async () => {
    const bookingId = bookingDetails?.order?.bookingId || bookResponse?.bookingId || reviewResult.bookingId;
    setDownloadingVoucher(true);
    try {
      const pdfResponse = await fetch(`${API_CONFIG.BASE_URL}/hotels/booking-voucher-pdf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ bookingId }),
      });
      if (!pdfResponse.ok) {
        throw new Error('Could not generate your voucher. Please try again.');
      }
      const arrayBuffer = await pdfResponse.arrayBuffer();
      if (Platform.OS === 'web') {
        // expo-file-system has no web implementation - hand the PDF to the browser.
        const url = URL.createObjectURL(new Blob([arrayBuffer], { type: 'application/pdf' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = `hotel-voucher-${bookingId}.pdf`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        return;
      }
      const file = new FileSystem.File(FileSystem.Paths.cache, `hotel-voucher-${bookingId}.pdf`);
      file.create({ overwrite: true });
      file.write(new Uint8Array(arrayBuffer));

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: 'Hotel Voucher' });
      } else {
        appAlert('Voucher Saved', `Saved to ${file.uri}`);
      }
    } catch (error) {
      appAlert('Download Failed', error.message || 'Could not download your voucher.');
    } finally {
      setDownloadingVoucher(false);
    }
  };

  const cancelBooking = () => {
    const bookingId = bookingDetails?.order?.bookingId || bookResponse?.bookingId || reviewResult.bookingId;

    appAlert('Cancel booking', 'Cancellation charges from the policy will apply. Continue?', [
      { text: 'No', style: 'cancel' },
      {
        text: 'Yes, cancel',
        style: 'destructive',
        onPress: async () => {
          try {
            setCancelling(true);
            await fetchHotelJson(
              `${API_CONFIG.BASE_URL}/hotels/cancel-booking/${bookingId}`,
              { method: 'POST', headers: { Authorization: `Bearer ${token}` } },
              'Unable to cancel this booking.'
            );
            appAlert('Cancellation requested', 'Checking the latest status now.');
            pollBookingStatus(bookingId, 1);
          } catch (err) {
            appAlert('Cancel Booking', err.message || 'Unable to cancel this booking.');
          } finally {
            setCancelling(false);
          }
        },
      },
    ]);
  };

  const status = bookingDetails?.order?.status;
  const isSlowPending = status === SLOW_POLL_STATUS;
  const isTerminal = status ? TERMINAL_STATUSES.has(status) : false;
  const canCancel = status === 'SUCCESS' || status === 'ON_HOLD';
  const canConfirm = status === 'ON_HOLD';

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar backgroundColor={Colors.primary} barStyle="light-content" />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="chevron-back" size={28} color={Colors.secondary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {hotelName}
        </Text>
        <View style={{ width: 30 }} />
      </View>

      <ScrollView contentContainerStyle={[styles.content, centeredForm]} showsVerticalScrollIndicator={false}>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryStay}>
            {searchContext.checkIn} → {searchContext.checkOut}
          </Text>
          <Text style={styles.summaryMeal}>{option?.mealBasis}</Text>
          <Text style={styles.summaryTotal}>
            {option?.pricing?.currency} {Math.round(customerTotal).toLocaleString()}
          </Text>
        </View>

        {!bookResponse && (
          <>
            {travelers.map((room, roomIndex) => (
              <View key={roomIndex} style={styles.formCard}>
                <Text style={styles.sectionLabel}>Room {roomIndex + 1} travellers</Text>
                {room.map((traveler, travelerIndex) => (
                  <View key={travelerIndex} style={styles.travelerBlock}>
                    <Text style={styles.travelerLabel}>
                      {traveler.pt === 'ADULT' ? 'Adult' : 'Child'} {travelerIndex + 1}
                    </Text>
                    <View style={styles.titleRow}>
                      {TITLES.map((title) => (
                        <TouchableOpacity
                          key={title}
                          style={[styles.titleChip, traveler.ti === title && styles.titleChipActive]}
                          onPress={() => updateTraveler(roomIndex, travelerIndex, 'ti', title)}
                        >
                          <Text style={[styles.titleChipText, traveler.ti === title && styles.titleChipTextActive]}>
                            {title}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <View style={styles.nameRow}>
                      <TextInput
                        style={[styles.input, styles.nameInput]}
                        placeholder="First name"
                        placeholderTextColor={Colors.textMuted}
                        value={traveler.fN}
                        onChangeText={(value) => updateTraveler(roomIndex, travelerIndex, 'fN', value)}
                      />
                      <TextInput
                        style={[styles.input, styles.nameInput]}
                        placeholder="Last name"
                        placeholderTextColor={Colors.textMuted}
                        value={traveler.lN}
                        onChangeText={(value) => updateTraveler(roomIndex, travelerIndex, 'lN', value)}
                      />
                    </View>
                    {panRequired && (
                      <TextInput
                        style={styles.input}
                        placeholder="PAN number"
                        placeholderTextColor={Colors.textMuted}
                        autoCapitalize="characters"
                        value={traveler.pan}
                        onChangeText={(value) => updateTraveler(roomIndex, travelerIndex, 'pan', value)}
                      />
                    )}
                    {passportRequired && (
                      <TextInput
                        style={styles.input}
                        placeholder="Passport number"
                        placeholderTextColor={Colors.textMuted}
                        autoCapitalize="characters"
                        value={traveler.pNum}
                        onChangeText={(value) => updateTraveler(roomIndex, travelerIndex, 'pNum', value)}
                      />
                    )}
                  </View>
                ))}
              </View>
            ))}

            <View style={styles.formCard}>
              <Text style={styles.sectionLabel}>Booking confirmation details</Text>
              <TextInput
                style={styles.input}
                placeholder="Email"
                placeholderTextColor={Colors.textMuted}
                keyboardType="email-address"
                autoCapitalize="none"
                value={email}
                onChangeText={setEmail}
              />
              <View style={styles.nameRow}>
                <TextInput
                  style={[styles.input, styles.codeInput]}
                  placeholder="+91"
                  placeholderTextColor={Colors.textMuted}
                  keyboardType="phone-pad"
                  value={countryCode}
                  onChangeText={(value) => setCountryCode(phoneDigits(value))}
                  maxLength={4}
                />
                <TextInput
                  style={[styles.input, styles.nameInput]}
                  placeholder="Contact number"
                  placeholderTextColor={Colors.textMuted}
                  keyboardType="phone-pad"
                  value={contact}
                  onChangeText={(value) => setContact(phoneDigits(value))}
                  maxLength={15}
                />
              </View>

              {needsGst && (
                <>
                  <Text style={styles.fieldLabel}>GST details ({gstType})</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="GST number"
                    placeholderTextColor={Colors.textMuted}
                    autoCapitalize="characters"
                    value={gstNumber}
                    onChangeText={setGstNumber}
                  />
                  <TextInput
                    style={styles.input}
                    placeholder="Registered business name"
                    placeholderTextColor={Colors.textMuted}
                    value={gstRegisteredName}
                    onChangeText={setGstRegisteredName}
                  />
                </>
              )}
            </View>

            <View style={styles.formCard}>
              <Text style={styles.sectionLabel}>Booking type</Text>
              <View style={styles.modeRow}>
                <TouchableOpacity
                  style={[styles.modeChip, bookingMode === 'HOLD' && styles.modeChipActive]}
                  onPress={() => setBookingMode('HOLD')}
                >
                  <Text style={[styles.modeChipText, bookingMode === 'HOLD' && styles.modeChipTextActive]}>
                    Hold (no payment)
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modeChip, bookingMode === 'INSTANT' && styles.modeChipActive]}
                  onPress={() => setBookingMode('INSTANT')}
                >
                  <Text style={[styles.modeChipText, bookingMode === 'INSTANT' && styles.modeChipTextActive]}>
                    Instant booking
                  </Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.modeHelper}>
                {bookingMode === 'HOLD'
                  ? 'Reserves the room until the cancellation deadline, without charging payment. Confirm separately before it expires.'
                  : `Charges ${option?.pricing?.currency} ${Number(option?.pricing?.totalPrice || 0).toLocaleString()} and confirms immediately.`}
              </Text>
            </View>

                        <View style={styles.couponBlock}>
              <CouponField
                productType="HOTEL"
                markupEntityKey={tjHotelId || ''}
                orderAmount={supplierTotal + markupAmount}
                applied={appliedCoupon}
                onApplied={setAppliedCoupon}
                onRemoved={() => setAppliedCoupon(null)}
              />
            </View>

<TouchableOpacity style={styles.submitButton} onPress={submitBooking} disabled={submitting}>
              {submitting ? (
                <ActivityIndicator color={Colors.secondary} />
              ) : (
                <Text style={styles.submitButtonText}>
                  {bookingMode === 'HOLD' ? 'Place Hold' : 'Book & Pay'}
                </Text>
              )}
            </TouchableOpacity>
          </>
        )}

        {bookResponse && (
          <View style={styles.statusCard}>
            <Text style={styles.sectionLabel}>Booking status</Text>
            <Text style={styles.statusValue}>{statusLabel(status)}</Text>

            {polling && !isTerminal && (
              <View style={styles.pollingRow}>
                <ActivityIndicator color={Colors.primary} />
                <Text style={styles.pollingText}>Waiting for supplier confirmation...</Text>
              </View>
            )}

            {bookingDetails?.hotelConfirmationNumber && (
              <Text style={styles.statusRow}>Confirmation #: {bookingDetails.hotelConfirmationNumber}</Text>
            )}
            {bookingDetails?.order?.amount !== undefined && (
              <Text style={styles.statusRow}>Amount: {Number(bookingDetails.order.amount).toLocaleString()}</Text>
            )}

            {isSlowPending && (
              <Text style={styles.pendingNote}>
                Your cancellation was received. TripJack processes this offline and it can take up to a day to
                confirm - check back later rather than expecting an instant update.
              </Text>
            )}

            {(isTerminal || isSlowPending) && !polling && (
              <TouchableOpacity style={styles.refreshButton} onPress={() => pollBookingStatus(bookingDetails?.order?.bookingId || reviewResult.bookingId, 1)}>
                <Text style={styles.refreshButtonText}>Refresh status</Text>
              </TouchableOpacity>
            )}

            {canConfirm && (
              <TouchableOpacity style={styles.confirmButton} onPress={confirmHold} disabled={confirming}>
                {confirming ? (
                  <ActivityIndicator color={Colors.secondary} />
                ) : (
                  <Text style={styles.confirmButtonText}>
                    Confirm & Pay {option?.pricing?.currency} {Number(option?.pricing?.totalPrice || 0).toLocaleString()}
                  </Text>
                )}
              </TouchableOpacity>
            )}

            {canCancel && (
              <TouchableOpacity style={styles.voucherButton} onPress={downloadVoucher} disabled={downloadingVoucher}>
                {downloadingVoucher ? (
                  <ActivityIndicator color={Colors.primary} />
                ) : (
                  <Text style={styles.voucherButtonText}>Download Voucher</Text>
                )}
              </TouchableOpacity>
            )}

            {canCancel && (
              <TouchableOpacity style={styles.cancelButton} onPress={cancelBooking} disabled={cancelling}>
                {cancelling ? (
                  <ActivityIndicator color={Colors.error} />
                ) : (
                  <Text style={styles.cancelButtonText}>Cancel booking</Text>
                )}
              </TouchableOpacity>
            )}

            <TouchableOpacity style={styles.doneButton} onPress={() => navigation.popToTop()}>
              <Text style={styles.doneButtonText}>Done</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    backgroundColor: Colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 15,
    paddingTop: 10,
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: 'bold',
    color: Colors.secondary,
    marginHorizontal: 8,
  },
  content: {
    padding: 15,
  },
  summaryCard: {
    backgroundColor: Colors.card,
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  summaryStay: {
    fontSize: 13,
    color: Colors.textMuted,
  },
  summaryMeal: {
    fontSize: 14,
    color: Colors.text,
    marginTop: 4,
  },
  summaryTotal: {
    fontSize: 20,
    fontWeight: 'bold',
    color: Colors.primary,
    marginTop: 6,
  },
  formCard: {
    backgroundColor: Colors.card,
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  sectionLabel: {
    fontSize: 15,
    fontWeight: 'bold',
    color: Colors.text,
    marginBottom: 10,
  },
  travelerBlock: {
    marginBottom: 14,
  },
  travelerLabel: {
    fontSize: 12,
    color: Colors.textMuted,
    marginBottom: 6,
  },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8,
  },
  titleChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
  },
  titleChipActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  titleChipText: {
    fontSize: 12,
    color: Colors.text,
  },
  titleChipTextActive: {
    color: Colors.secondary,
    fontWeight: '600',
  },
  nameRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 8,
  },
  nameInput: {
    flex: 1,
  },
  codeInput: {
    width: 70,
  },
  input: {
    backgroundColor: Colors.background,
    borderRadius: 10,
    padding: 12,
    fontSize: 14,
    color: Colors.text,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 8,
  },
  fieldLabel: {
    fontSize: 13,
    color: Colors.textLight,
    marginBottom: 6,
    marginTop: 4,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  modeChip: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
  },
  modeChipActive: {
    backgroundColor: Colors.primarySoft,
    borderColor: Colors.primary,
  },
  modeChipText: {
    fontSize: 13,
    color: Colors.textLight,
  },
  modeChipTextActive: {
    color: Colors.primaryDark,
    fontWeight: '700',
  },
  modeHelper: {
    fontSize: 12,
    color: Colors.textMuted,
  },
  submitButton: {
    backgroundColor: Colors.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 30,
  },
  submitButtonText: {
    color: Colors.secondary,
    fontWeight: 'bold',
    fontSize: 16,
  },
  statusCard: {
    backgroundColor: Colors.card,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  statusValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: Colors.primary,
    marginBottom: 10,
  },
  statusRow: {
    fontSize: 13,
    color: Colors.text,
    marginBottom: 4,
  },
  pendingNote: {
    fontSize: 12,
    color: Colors.textMuted,
    fontStyle: 'italic',
    marginTop: 8,
    marginBottom: 4,
    lineHeight: 17,
  },
  pollingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  pollingText: {
    fontSize: 13,
    color: Colors.textMuted,
  },
  refreshButton: {
    marginTop: 10,
    alignSelf: 'flex-start',
  },
  refreshButtonText: {
    color: Colors.primary,
    fontWeight: '600',
    fontSize: 13,
  },
  couponBlock: { marginTop: 14, marginBottom: 6 },

  confirmButton: {
    marginTop: 16,
    backgroundColor: Colors.success,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  confirmButtonText: {
    color: Colors.secondary,
    fontWeight: 'bold',
    fontSize: 14,
  },
  voucherButton: {
    marginTop: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.primary,
    paddingVertical: 12,
    alignItems: 'center',
  },
  voucherButtonText: {
    color: Colors.primary,
    fontWeight: 'bold',
    fontSize: 14,
  },
  cancelButton: {
    marginTop: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.error,
    paddingVertical: 12,
    alignItems: 'center',
  },
  cancelButtonText: {
    color: Colors.error,
    fontWeight: 'bold',
    fontSize: 14,
  },
  doneButton: {
    marginTop: 12,
    backgroundColor: Colors.primary,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  doneButtonText: {
    color: Colors.secondary,
    fontWeight: 'bold',
    fontSize: 14,
  },
});

export default HotelBookingScreen;
