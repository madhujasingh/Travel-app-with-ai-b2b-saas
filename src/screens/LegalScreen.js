import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../constants/Colors';
import { LEGAL } from '../config/legal';

const PRIVACY = [
  ['Information we collect', 'Account details you give us (name, email, phone number), traveller details needed to make a booking (names, dates of birth, passport or ID details where an airline or hotel requires them), booking and payment records, and messages you send us through the app. If you sign in with Google we receive your name and email from Google.'],
  ['How we use it', 'To create and manage your account, search and book flights, hotels, activities, cabs, insurance and packages, send booking confirmations and tickets, provide customer support, prevent fraud, and meet legal and accounting obligations.'],
  ['Who we share it with', 'Travel suppliers and our booking partners (airlines, hotels, activity and transfer providers, insurers) receive the traveller details needed to fulfil your booking. Payments are processed by our payment gateway; we do not store your card details. We do not sell your personal data.'],
  ['Location', 'If you allow it, we use your location only to show places near you. You can turn this off in your device settings.'],
  ['How long we keep it', 'Booking and payment records are kept for the period required by tax and travel regulations. Other account data is kept while your account is active.'],
  ['Your choices and deleting your account', 'You can update your details in Profile. You can delete your account at any time from Profile > Delete Account. Deleting removes your name, email and phone from our systems; booking records that we are legally required to keep are retained without your personal identifiers.'],
  ['Security', 'Data is sent over encrypted connections and passwords are stored hashed. No system is perfectly secure, so please use a strong, unique password.'],
  ['Children', 'The app is not directed at children under 13, and accounts must be created by an adult. Children can be added as travellers on a booking by a parent or guardian.'],
  ['Contact us', `Questions about this policy or your data: ${LEGAL.supportEmail}`],
];

const TERMS = [
  ['About the service', `${LEGAL.companyName} lets you search and book travel services from third-party suppliers. We act as an intermediary; the travel service itself is provided by the airline, hotel or other supplier.`],
  ['Your account', 'You must give accurate information and keep your login secure. You are responsible for activity on your account. Traveller names must match the travel documents exactly.'],
  ['Prices and payment', 'Prices are shown in the currency displayed and may include taxes and our service fee. A booking is confirmed only when you receive a confirmation. Fares and availability can change until payment is completed.'],
  ['Changes and cancellations', "Cancellation, change and refund rules are set by each supplier and are shown before you pay. Fees charged by the supplier and any non-refundable service fee are deducted from refunds."],
  ['Your responsibilities', 'You are responsible for valid passports, visas, health and entry requirements, and for arriving on time. We are not liable for denied boarding or entry caused by missing or incorrect documents.'],
  ['Limits of liability', 'To the extent allowed by law, we are not liable for acts or failures of suppliers, or for indirect losses. Nothing here limits rights you have under consumer law.'],
  ['Acceptable use', 'Do not misuse the app, attempt to access other users\' data, or use it for unlawful purposes. We may suspend accounts that do.'],
  ['Changes to these terms', 'We may update these terms; continued use after an update means you accept them.'],
  ['Contact us', `${LEGAL.supportEmail}`],
];

const CONTENT = {
  privacy: { title: 'Privacy Policy', sections: PRIVACY },
  terms: { title: 'Terms of Service', sections: TERMS },
};

const LegalScreen = ({ navigation, kind }) => {
  const { title, sections } = CONTENT[kind];
  const goBack = () => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('CustomerTabs'));
  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={goBack} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="chevron-back" size={26} color={Colors.secondary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{title}</Text>
        <View style={{ width: 26 }} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.updated}>Last updated {LEGAL.lastUpdated}</Text>
        {sections.map(([heading, body]) => (
          <View key={heading} style={styles.section}>
            <Text style={styles.heading}>{heading}</Text>
            <Text style={styles.body}>{body}</Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
};

export const PrivacyPolicyScreen = (props) => <LegalScreen {...props} kind="privacy" />;
export const TermsScreen = (props) => <LegalScreen {...props} kind="terms" />;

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
  headerTitle: { color: Colors.secondary, fontSize: 18, fontWeight: '800' },
  content: { padding: 20, paddingBottom: 48, width: '100%', maxWidth: 760, alignSelf: 'center' },
  updated: { fontSize: 12, color: Colors.textMuted, marginBottom: 16 },
  section: { marginBottom: 18 },
  heading: { fontSize: 15, fontWeight: '800', color: Colors.text, marginBottom: 6 },
  body: { fontSize: 14, lineHeight: 21, color: Colors.textLight },
});
