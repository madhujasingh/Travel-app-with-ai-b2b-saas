// Maps navigator routes to real URLs so the web build has addressable pages:
// the browser back button works, refresh keeps you where you were, and hotel /
// flight pages can be shared. Native uses the same config through the
// `travelapp2://` scheme, so deep links resolve identically on both.
const linking = {
  prefixes: ['travelapp2://', 'https://myitineri.com', 'https://www.myitineri.com'],
  config: {
    screens: {
      // Splash used to claim '' as well, which CustomerTabs needs for its
      // tabs to sit at /home, /deals and so on. Two screens on one path leaves
      // the route map ambiguous, and an empty-path parent can absorb URLs its
      // own children do not match - which sends a deep link to the first tab
      // instead of the screen it named.
      Splash: 'welcome',
      Login: 'login',
      PrivacyPolicy: 'privacy',
      Terms: 'terms',
      CustomerTabs: {
        path: '',
        screens: {
          HomeTab: 'home',
          GroupTab: 'group-trips',
          PromotionsTab: 'deals',
          CartTab: 'cart',
          ProfileTab: 'profile',
        },
      },
      B2BDashboard: 'dashboard',

      // Packages and itineraries
      LandPackage: 'packages',
      ItineraryList: 'itineraries',
      ItineraryDetail: 'itineraries/:itineraryId',
      Customization: 'itineraries/:itineraryId/customize',
      Checkout: 'checkout',
      TalkToAgent: 'talk-to-agent',
      // Cashfree's return_url after the hosted checkout page - the browser
      // redirects here with ?order_id=..., which the OS hands back to the
      // app via the travelapp2:// scheme (see CheckoutScreen/PaymentService).
      // `type` distinguishes which order-status endpoint/copy to use
      // (absent = package, matching the original return_url before Flights
      // payment existed) - see FlightPaymentService's RETURN_URL and
      // PaymentStatusScreen.
      PaymentStatus: {
        path: 'payment-return',
        parse: { order_id: String, type: String },
      },

      // Hotels
      Hotels: 'hotels',
      // Criteria ride in the query string so a refresh or a shared link
      // re-runs the search. The resolved hotel ids deliberately do not - Dubai
      // alone is 6,772 of them.
      HotelSearchResults: {
        path: 'hotels/search',
        parse: { city: String, checkIn: String, checkOut: String },
      },
      HotelDetail: 'hotels/:hotelId',
      HotelBooking: 'hotels/:hotelId/book',

      // Flights - search criteria ride in the query string (one-way/return
      // only, see FlightsScreen's restore effect) so a refresh re-runs the
      // search instead of landing back on the blank form.
      Flights: {
        path: 'flights',
        parse: {
          tripType: String,
          from: String,
          to: String,
          date: String,
          returnDate: String,
          adults: String,
          children: String,
          infants: String,
          cabinClass: String,
          fareType: String,
          connectionFilter: String,
          preferredAirlines: String,
        },
      },
      // The fare review is a large object; leave it out of the URL (it would
      // serialise to "[object Object]") - FlightBookingScreen restores it from
      // sessionStorage on refresh instead.
      FlightBooking: {
        path: 'flights/book',
        stringify: {
          flights: () => undefined,
          reviewResponse: () => undefined,
          passengerCounts: () => undefined,
        },
      },
      FlightReissue: 'flights/reissue',
      MyFlightBookings: 'my-bookings/flights',

      // Activities
      Activities: 'activities',
      ActivityResults: 'activities/search',
      ActivityDetail: 'activities/:activityCode',
      ActivityBooking: 'activities/:activityCode/book',

      // Cabs
      Cabs: 'cabs',
      CabResults: 'cabs/search',
      CabBooking: 'cabs/book',

      // TripSafe insurance
      TripSafe: 'insurance',
      TripSafeResults: 'insurance/quotes',
      TripSafeBooking: 'insurance/book',

      // Messaging
      ChatInbox: 'messages',
      ChatScreen: 'messages/:conversationId',

      // B2B / admin
      AdminItineraries: 'admin/itineraries',
      AdminItineraryUpload: 'admin/itineraries/upload',
      SupplierNetwork: 'admin/suppliers',
      PromoBanners: 'admin/promo-banners',
      HotelCatalogAdmin: 'admin/hotel-catalog',
      AdminPlatformSettings: 'admin/settings',
      BookingManagement: 'admin/bookings',
      AdminPosterStudio: 'admin/poster-studio',
      AdminCoupons: 'admin/coupons',
      AdminMarkup: 'admin/markup',
      RequestDetail: 'admin/requests/:requestId',
      CreatePackage: 'supplier/packages/new',
      SupplierRequests: 'supplier/requests',
      Reports: 'reports',
    },
  },
};

export default linking;
