import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Image,
  ActivityIndicator,
  StatusBar,
} from 'react-native';
import useResponsive from '../hooks/useResponsive';
import { appAlert } from '../utils/appAlert';

import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../constants/Colors';
import API_CONFIG from '../config/api';
import { parseActivitiesError } from '../utils/activitiesApiErrors';
import { formatInrEquivalent } from '../utils/currencyConversion';
import { buildPaxBreakdown, contractRemarks, splitRemarks, formatCancellationDate } from '../utils/activityPaxPricing';
import { useAuth } from '../context/AuthContext';

// Content descriptions come back as HTML (<br />, <strong>, etc.) - RN has
// no HTML renderer wired up here, so this strips tags down to plain text
// with paragraph breaks preserved well enough to read.
const stripHtml = (html) => {
  if (!html) return '';
  return html
    .replace(/<\/?br\s*\/?>/gi, '\n')
    .replace(/<\/?strong>/gi, '')
    .replace(/<[^>]+>/g, '')
    // HotelBeds sometimes uses long runs of &nbsp; as an informal paragraph
    // break before a new section (e.g. "...Dublin.&nbsp;&nbsp;...&nbsp;DAY 2
    // AND 3 | ...") - collapse those into an actual paragraph break instead
    // of leaving literal entity text or a wall of spaces.
    .replace(/(&nbsp;\s*){2,}/gi, '\n\n')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

// content.redeemInfo.comments[].description is always populated with a
// human-readable line per HotelBeds' own examples - this is only a
// defensive fallback for the rare case it's missing, keyed off the
// documented redeemInfo.type enum (PRINTED/NONE/EVOUCHER/VOUCHERLESS).
const REDEEM_TYPE_FALLBACK = {
  PRINTED: 'A printed voucher is required.',
  NONE: 'No voucher is needed for this activity.',
  EVOUCHER: 'Show your e-voucher on your mobile device.',
  VOUCHERLESS: 'A printed or electronic voucher is accepted.',
};

// Most modalities are a plain 1-day activity, where calling out the
// duration would just be noise. A handful of real products (Berlin
// WelcomeCard, Orlando's I-Ride Trolley pass - both confirmed live in
// HotelBeds' own certification destinations) are validity-length passes
// sold as several modalities of the same activity, 2/3/4/5/6 days apart -
// with nothing distinguishing them today besides price, so surfacing the
// real duration here is the only way a customer can tell them apart.
const formatModalityDuration = (duration) => {
  if (!duration || duration.value == null) return null;
  const value = duration.value;
  if (duration.metric === 'DAYS') {
    return value === 1 ? null : `Valid for ${value} days`;
  }
  if (duration.metric === 'HOURS') {
    return `${value} hour${value === 1 ? '' : 's'}`;
  }
  return null;
};

const getHeroImage = (content) => {
  const images = content?.media?.images;
  if (!Array.isArray(images) || images.length === 0) return null;
  const urls = images[0]?.urls;
  if (!Array.isArray(urls) || urls.length === 0) return null;
  const large = urls.find((u) => u.sizeType === 'LARGE2') || urls.find((u) => u.sizeType === 'MEDIUM') || urls[0];
  return large?.resource || null;
};

const ActivityDetailScreen = ({ route, navigation }) => {
  const { requireAuth } = useAuth();
  const { centeredContent } = useResponsive();
  const { activityCode, name, from, to, adults, childAges } = route.params;
  const [loading, setLoading] = useState(true);
  const [activity, setActivity] = useState(null);
  const [selectedRate, setSelectedRate] = useState(null);

  // useFocusEffect (not a plain useEffect) - React Navigation keeps this
  // screen mounted when the booking screen pushes on top of it, so a plain
  // useEffect would only ever fetch once and never again on the way back.
  // Since rateKeys expire after ~30 minutes and can't be reused once tried
  // (confirmed live - a failed confirm attempt still burns the rateKey),
  // every time this screen comes back into focus needs a fresh fetch, not
  // the same stale rateKey that just failed.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;

      const fetchDetail = async () => {
        try {
          setLoading(true);
          setSelectedRate(null);
          // Deliberately NOT sending modalityCode even when we have one -
          // confirmed live that HotelBeds' API 500s when it's included (at
          // least in this test environment), while omitting it succeeds and
          // simply returns every modality for the activity instead of just one.
          const payload = {
            code: activityCode,
            from,
            to,
            language: 'en',
            paxes: [
              ...Array.from({ length: adults || 1 }, () => ({ age: 30 })),
              ...(childAges || []).map((age) => ({ age })),
            ],
          };
          const response = await fetch(`${API_CONFIG.BASE_URL}/activities/details/full`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const data = await response.json();
          if (!response.ok || data?.errors) {
            throw new Error(parseActivitiesError(data, 'Unable to load activity details.'));
          }
          if (!cancelled) {
            setActivity(data?.activity || null);
          }
        } catch (error) {
          if (!cancelled) {
            appAlert('Activity Details', error.message || 'Unable to load activity details.');
          }
        } finally {
          if (!cancelled) {
            setLoading(false);
          }
        }
      };

      fetchDetail();

      return () => {
        cancelled = true;
      };
    }, [activityCode, from, to, adults, childAges])
  );

  const heroImage = getHeroImage(activity?.content);
  const breakdown = selectedRate
    ? buildPaxBreakdown({ paxAmounts: selectedRate.paxAmounts, adults, childAges })
    : null;
  const cancellationPolicies = selectedRate?.operationDates?.[0]?.cancellationPolicies || [];

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={22} color={Colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>{name || 'Activity'}</Text>
        <View style={{ width: 22 }} />
      </View>

      {loading && (
        <View style={styles.centerState}>
          <ActivityIndicator color={Colors.primary} size="large" />
        </View>
      )}

      {!loading && !activity && (
        <View style={styles.centerState}>
          <Text style={styles.emptyText}>Unable to load this activity right now.</Text>
        </View>
      )}

      {!loading && activity && (
        <ScrollView contentContainerStyle={[styles.scrollContent, centeredContent]}>
          {heroImage && <Image source={{ uri: heroImage }} style={styles.heroImage} />}

          <Text style={styles.activityName}>{activity?.content?.name || name}</Text>
          {activity?.country?.destinations?.[0]?.name && (
            <Text style={styles.destination}>
              <Ionicons name="location-outline" size={14} color={Colors.textMuted} /> {activity.country.destinations[0].name}
            </Text>
          )}

          {/* Certification doc: operationDays (which days of the week the
              activity runs) is mandatory Detail-page content - distinct from
              the per-rate operationDates used for cancellation policies. */}
          {(activity?.operationDays || []).length > 0 && (
            <Text style={styles.operationDays}>
              <Ionicons name="calendar-outline" size={14} color={Colors.textMuted} />{' '}
              {activity.operationDays.length === 7
                ? 'Runs every day of the week'
                : `Runs: ${activity.operationDays.map((d) => d.name || d.code).join(', ')}`}
            </Text>
          )}

          {!!activity?.content?.description && (
            <Text style={styles.description}>{stripHtml(activity.content.description)}</Text>
          )}

          {!!activity?.content?.redeemInfo && (
            <View style={styles.redeemInfoBox}>
              <Ionicons name="ticket-outline" size={16} color={Colors.primary} />
              <Text style={styles.redeemInfoText}>
                {stripHtml(
                  activity.content.redeemInfo.comments?.[0]?.description ||
                    REDEEM_TYPE_FALLBACK[activity.content.redeemInfo.type] ||
                    'Check voucher requirements after booking.'
                )}
              </Text>
            </View>
          )}

          {(activity?.content?.importantInfo || []).length > 0 && (
            <View style={styles.importantInfoBox}>
              <Text style={styles.importantInfoTitle}>Important Information</Text>
              {activity.content.importantInfo.map((info, index) => (
                <Text key={index} style={styles.importantInfoText}>{stripHtml(info)}</Text>
              ))}
            </View>
          )}

          {/* Certification doc: featureGroups (what's included/excluded) is
              mandatory Detail-page content. Each group can carry included
              and/or excluded items - not every group has both. */}
          {(activity?.content?.featureGroups || []).length > 0 && (
            <View style={styles.featuresSection}>
              <Text style={styles.sectionTitle}>What&apos;s Included</Text>
              {activity.content.featureGroups.map((group, groupIndex) => (
                <View key={groupIndex}>
                  {(group.included || []).map((item, index) => (
                    <View key={`inc-${groupIndex}-${index}`} style={styles.featureRow}>
                      <Ionicons name="checkmark-circle" size={16} color={Colors.success} />
                      <Text style={styles.featureText}>{item.description}</Text>
                    </View>
                  ))}
                  {(group.excluded || []).map((item, index) => (
                    <View key={`exc-${groupIndex}-${index}`} style={styles.featureRow}>
                      <Ionicons name="close-circle" size={16} color={Colors.textMuted} />
                      <Text style={[styles.featureText, styles.featureTextExcluded]}>{item.description}</Text>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          )}

          {(activity?.content?.routes || []).length > 0 && (
            <View style={styles.routesSection}>
              <Text style={styles.sectionTitle}>Itinerary</Text>
              {activity.content.routes.map((route, routeIndex) => (
                <View key={routeIndex} style={styles.routeBlock}>
                  {!!route.description && (
                    <Text style={styles.routeDescription}>{stripHtml(route.description)}</Text>
                  )}
                  {(route.points || [])
                    .slice()
                    .sort((a, b) => (a.order || 0) - (b.order || 0))
                    .map((point, pointIndex) => (
                      <View key={pointIndex} style={styles.routePoint}>
                        <View style={styles.routePointBullet}>
                          <Text style={styles.routePointOrderText}>{point.order}</Text>
                        </View>
                        <View style={styles.routePointContent}>
                          <Text style={styles.routePointName}>
                            {point.pointOfInterest?.description || `Stop ${point.order}`}
                          </Text>
                          {!!point.description && (
                            <Text style={styles.routePointDescription}>{stripHtml(point.description)}</Text>
                          )}
                          {point.stop && <Text style={styles.routeOvernightTag}>Overnight stop</Text>}
                        </View>
                      </View>
                    ))}
                </View>
              ))}
            </View>
          )}

          <Text style={styles.sectionTitle}>Available options</Text>
          {(activity?.modalities || []).map((modality) => (
            <View key={modality.code} style={styles.modalityCard}>
              <Text style={styles.modalityName}>{modality.name}</Text>
              {!!formatModalityDuration(modality.duration) && (
                <View style={styles.durationBadge}>
                  <Ionicons name="time-outline" size={12} color={Colors.primaryDark} />
                  <Text style={styles.durationBadgeText}>{formatModalityDuration(modality.duration)}</Text>
                </View>
              )}
              {modality.minChildrenAge != null && modality.maxChildrenAge != null && (
                <Text style={styles.childAgeNote}>
                  Child pricing applies ages {modality.minChildrenAge}-{modality.maxChildrenAge}; older children are priced as adults
                </Text>
              )}
              {splitRemarks(contractRemarks(modality.comments)).map((line, index) => (
                <Text key={index} style={styles.modalityRemarks}>{'•'} {line}</Text>
              ))}
              {(modality.rates || []).map((rate) => (
                <View key={rate.rateCode}>
                  {/* Certification doc: rates/shortDescription is mandatory
                      when present - "for the moment only GENERIC [rateCode]
                      are implemented" per the doc, so most real rates simply
                      won't carry it and this renders nothing for them. */}
                  {!!rate.shortDescription && (
                    <Text style={styles.rateShortDescription}>{stripHtml(rate.shortDescription)}</Text>
                  )}
                  {(rate.rateDetails || []).map((detail) => {
                    const isSelected = selectedRate?.rateKey === detail.rateKey;
                    return (
                      <TouchableOpacity
                        key={detail.rateKey}
                        style={[styles.rateRow, isSelected && styles.rateRowSelected]}
                        onPress={() =>
                          setSelectedRate({
                            ...detail,
                            questions: modality.questions,
                            freeCancellation: rate.freeCancellation,
                            modalityName: modality.name,
                            duration: modality.duration,
                          })
                        }
                      >
                        <View style={{ flex: 1 }}>
                          {detail.languages?.[0]?.description && (
                            <Text style={styles.rateLanguage}>{detail.languages[0].description}</Text>
                          )}
                          {detail.sessions?.[0]?.name && (
                            <Text style={styles.rateSession}>Session: {detail.sessions[0].name}</Text>
                          )}
                          {rate.freeCancellation === false && (
                            <Text style={styles.rateCancellation}>Non-refundable</Text>
                          )}
                        </View>
                        <View>
                          <Text style={styles.ratePrice}>
                            {activity?.currency} {Number(detail.totalAmount?.amount || 0).toLocaleString()}
                          </Text>
                          {!!formatInrEquivalent(detail.totalAmount?.amount, activity?.currency) && (
                            <Text style={styles.ratePriceInr}>
                              {formatInrEquivalent(detail.totalAmount?.amount, activity?.currency)}
                            </Text>
                          )}
                        </View>
                        <Ionicons
                          name={isSelected ? 'checkmark-circle' : 'chevron-forward'}
                          size={20}
                          color={isSelected ? Colors.primary : Colors.textMuted}
                          style={{ marginLeft: 10 }}
                        />
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ))}
            </View>
          ))}
        </ScrollView>
      )}

      {selectedRate && (
        <View style={styles.footer}>
          {!!formatModalityDuration(selectedRate.duration) && (
            <View style={styles.footerDurationRow}>
              <Ionicons name="time-outline" size={13} color={Colors.primaryDark} />
              <Text style={styles.footerDurationText}>
                {selectedRate.modalityName} - {formatModalityDuration(selectedRate.duration)}
              </Text>
            </View>
          )}
          {breakdown && (
            <View style={styles.breakdownBox}>
              {breakdown.lines.map((line, index) => (
                <View key={index} style={styles.breakdownRow}>
                  <Text style={styles.breakdownLabel}>{line.label}</Text>
                  <Text style={styles.breakdownAmount}>
                    {activity?.currency} {Number(line.lineTotal).toLocaleString()}
                  </Text>
                </View>
              ))}
              <View style={[styles.breakdownRow, styles.breakdownTotalRow]}>
                <Text style={styles.breakdownTotalLabel}>Total</Text>
                <Text style={styles.breakdownTotalAmount}>
                  {activity?.currency} {Number(breakdown.total).toLocaleString()}
                </Text>
              </View>
            </View>
          )}

          <View style={styles.cancellationBox}>
            <Text style={styles.cancellationTitle}>Cancellation Policy</Text>
            {cancellationPolicies.length > 0 ? (
              cancellationPolicies.map((policy, index) => (
                <Text key={index} style={styles.cancellationText}>
                  Free cancellation until {formatCancellationDate(policy.dateFrom)} - {activity?.currency} {policy.amount} penalty after
                </Text>
              ))
            ) : (
              <Text style={styles.cancellationText}>
                {selectedRate.freeCancellation === false ? 'Non-refundable' : 'Free cancellation'}
              </Text>
            )}
          </View>

          <TouchableOpacity
            style={styles.continueButton}
            onPress={() => {
              // Confirm requires from/to to span exactly the modality's
              // duration (e.g. a 1-day pass needs from === to) - confirmed
              // live that passing the broader search date range instead
              // gets rejected as "rateKey ... does not exist", which reads
              // like an invalid-key error but is actually a date mismatch.
              // operationDates lists the specific valid date(s) for this
              // rate; default to the first one rather than the search range.
              const bookingDates = selectedRate.operationDates?.[0];
              requireAuth(
                () =>
                navigation.navigate('ActivityBooking', {
                  activityCode,
                  name: activity?.content?.name || name,
                  rateKey: selectedRate.rateKey,
                  from: bookingDates?.from || from,
                  to: bookingDates?.to || to,
                  adults,
                  childAges,
                  price: selectedRate.totalAmount?.amount,
                  currency: activity?.currency,
                  questions: selectedRate.questions || [],
                  paxAmounts: selectedRate.paxAmounts || [],
                  sessionName: selectedRate.sessions?.[0]?.name || null,
                }),
                'Sign in to continue booking this activity.'
              );
            }}
          >
            <Text style={styles.continueButtonText}>Continue with this option</Text>
          </TouchableOpacity>
        </View>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  headerTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
    marginHorizontal: 10,
    textAlign: 'center',
  },
  centerState: {
    marginTop: 60,
    alignItems: 'center',
  },
  emptyText: {
    color: Colors.textMuted,
    fontSize: 14,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  heroImage: {
    width: '100%',
    height: 200,
    borderRadius: 16,
    marginBottom: 14,
  },
  activityName: {
    fontSize: 19,
    fontWeight: '800',
    color: Colors.text,
  },
  destination: {
    fontSize: 13,
    color: Colors.textMuted,
    marginTop: 4,
    marginBottom: 12,
  },
  operationDays: {
    fontSize: 12.5,
    color: Colors.textMuted,
    marginBottom: 12,
  },
  description: {
    fontSize: 13,
    color: Colors.textLight,
    lineHeight: 20,
    marginBottom: 20,
  },
  redeemInfoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: Colors.primarySoft,
    borderRadius: 10,
    padding: 12,
    marginBottom: 16,
  },
  redeemInfoText: {
    flex: 1,
    fontSize: 12,
    color: Colors.text,
    lineHeight: 18,
  },
  importantInfoBox: {
    backgroundColor: Colors.backgroundAlt,
    borderRadius: 10,
    padding: 12,
    marginBottom: 20,
  },
  importantInfoTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textMuted,
    marginBottom: 4,
  },
  importantInfoText: {
    fontSize: 12,
    color: Colors.text,
    lineHeight: 18,
  },
  featuresSection: {
    marginBottom: 20,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  featureText: {
    flex: 1,
    fontSize: 13,
    color: Colors.text,
  },
  featureTextExcluded: {
    color: Colors.textMuted,
    textDecorationLine: 'line-through',
  },
  routesSection: {
    marginBottom: 4,
  },
  routeBlock: {
    marginBottom: 16,
  },
  routeDescription: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 10,
  },
  routePoint: {
    flexDirection: 'row',
    marginBottom: 10,
  },
  routePointBullet: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    marginTop: 1,
  },
  routePointOrderText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.primary,
  },
  routePointContent: {
    flex: 1,
  },
  routePointName: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.text,
  },
  routePointDescription: {
    fontSize: 12,
    color: Colors.textLight,
    lineHeight: 17,
    marginTop: 2,
  },
  routeOvernightTag: {
    fontSize: 11,
    color: Colors.primary,
    fontWeight: '700',
    marginTop: 2,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 10,
  },
  modalityCard: {
    backgroundColor: Colors.card,
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  modalityName: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 8,
  },
  durationBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: Colors.primarySoft,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginTop: -4,
    marginBottom: 8,
    gap: 4,
    maxWidth: '100%',
  },
  durationBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.primaryDark,
    flexShrink: 1,
  },
  footerDurationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    gap: 5,
  },
  footerDurationText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.primaryDark,
    flex: 1,
    flexShrink: 1,
  },
  childAgeNote: {
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: -4,
    marginBottom: 8,
  },
  modalityRemarks: {
    fontSize: 11,
    color: Colors.textLight,
    marginBottom: 8,
    lineHeight: 16,
  },
  rateShortDescription: {
    fontSize: 11.5,
    fontStyle: 'italic',
    color: Colors.textMuted,
    marginBottom: 6,
  },
  rateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    borderRadius: 10,
    paddingTop: 8,
    paddingBottom: 8,
    paddingHorizontal: 6,
    marginTop: 8,
  },
  rateRowSelected: {
    backgroundColor: Colors.primarySoft,
    borderColor: Colors.primary,
  },
  rateLanguage: {
    fontSize: 12,
    color: Colors.text,
    fontWeight: '600',
  },
  rateSession: {
    fontSize: 12,
    color: Colors.textMuted,
    marginTop: 2,
  },
  rateCancellation: {
    fontSize: 11,
    color: Colors.error,
    marginTop: 2,
  },
  ratePrice: {
    fontSize: 15,
    fontWeight: '800',
    color: Colors.primary,
  },
  ratePriceInr: {
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 2,
    textAlign: 'right',
  },
  footer: {
    padding: 16,
    backgroundColor: Colors.card,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  breakdownBox: {
    marginBottom: 14,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 3,
  },
  breakdownLabel: {
    fontSize: 12,
    color: Colors.textMuted,
  },
  breakdownAmount: {
    fontSize: 12,
    color: Colors.text,
    fontWeight: '600',
  },
  breakdownTotalRow: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    marginTop: 6,
    paddingTop: 8,
  },
  breakdownTotalLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.text,
  },
  breakdownTotalAmount: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.primary,
  },
  cancellationBox: {
    marginBottom: 14,
  },
  cancellationTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textMuted,
    marginBottom: 4,
  },
  cancellationText: {
    fontSize: 12,
    color: Colors.text,
    lineHeight: 17,
  },
  continueButton: {
    backgroundColor: Colors.primary,
    borderRadius: 999,
    paddingVertical: 14,
    alignItems: 'center',
  },
  continueButtonText: {
    color: Colors.secondary,
    fontWeight: '700',
    fontSize: 15,
  },
});

export default ActivityDetailScreen;
