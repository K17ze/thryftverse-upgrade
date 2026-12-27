import type { NavigatorScreenParams } from '@react-navigation/native';
import type {
  NativeStackScreenProps as RNNativeStackScreenProps,
  NativeStackNavigationProp as RNNativeStackNavigationProp,
} from '@react-navigation/native-stack';
// The record the creator routes carry. Imported from its owner rather than declared here; see the
// re-export below for why a router may name a record it does not own.
import type { CreatorInitialMedia } from '../creator/core/projectStore/composition/entryMedia';
// The catalogue-import flow's source union lives with the API contract; the param list below names it.
import type { CatalogSource } from '../services/catalogImportApi';
import type { BrowseFilterState } from '../store/useStore';
import type { ListingTrafficSource } from '../services/listingsApi';

// ---------------------------------------------------------------------------
// Navigator migration: @react-navigation/stack → @react-navigation/native-stack
// ---------------------------------------------------------------------------
// AppNavigator now uses createNativeStackNavigator. The navigator passes
// NativeStackNavigationProp to every screen at runtime.
//
// ~100 screen files still import StackScreenProps / StackNavigationProp from
// '@react-navigation/stack'. Those types are structurally similar but NOT
// identical to the native-stack equivalents. The @react-navigation/stack
// package remains installed so those imports continue to resolve.
//
// During the incremental migration, screens should switch their imports to
// the aliases below. See docs/NAVIGATOR_MIGRATION_PLAN.md for the full plan.
// ---------------------------------------------------------------------------

/** Drop-in replacement for StackScreenProps from @react-navigation/stack. */
export type NativeStackScreenProps<ParamList extends Record<string, any | undefined>, RouteName extends keyof ParamList = keyof ParamList> =
  RNNativeStackScreenProps<ParamList, RouteName>;

/** Drop-in replacement for StackNavigationProp from @react-navigation/stack. */
export type NativeStackNavigationProp<ParamList extends Record<string, any | undefined>, RouteName extends keyof ParamList = keyof ParamList> =
  RNNativeStackNavigationProp<ParamList, RouteName>;

// ---------------------------------------------------------------------------
// Creator initial media acquisition record (owned by the document layer)
// ---------------------------------------------------------------------------
// Re-exported, not declared. The record is authored by `creator/capture` and
// `creator/studio`, and the fields that survive into a document are decided by
// `creator/core/projectStore/composition/mediaBuilders.ts` — so that layer owns the declaration
// (`composition/entryMedia.ts`). This file carries it because a route parameter names it; a router
// that transports a record does not get to define it.
export type { CreatorInitialMedia };

/**
 * The intent carried by a capture-review confirm. Snapchat's preview
 * launches the editor with a preselected plugin (e.g. tapping the preview
 * opens CAPTION, the send-to button preloads SEND); our review chrome maps
 * the same intents onto composer landing actions:
 *  - 'edit'    → land in the composer (default)
 *  - 'caption' → land with the caption/text tool open
 *  - 'send'    → land with the publish sheet open
 */
export type CreatorEntryIntent = 'edit' | 'caption' | 'send';

// ---------------------------------------------------------------------------
// Creator acquisition result (Phase 2 — Poster vs Look semantic model)
// ---------------------------------------------------------------------------
// Removed 2026-11-11. This union declared the Poster-frames / Look-layers / single-media distinction
// and nothing ever used it: no file imported it and no function ever produced one. The real mechanism
// lives where it is decided — `creator/core/session/usePosterFrames.ts` adds pages,
// `useEntryMediaSeeding.ts` adds layers, `CreatorContext.createCompositionFromClips` builds a poster
// document — and each names its own entry mode in its own calls. A declared semantic model that no
// producer ever fills is a second, unwired story about how entry works; the callers were not asked
// whether they wanted it, and they did not.
// ---------------------------------------------------------------------------

export type RootStackParamList = {
  // ── Auth & Onboarding ──
  // Age gate — shown before onboarding/auth on first launch (18+ marketplace).
  AgeVerification: undefined;
  Onboarding: undefined;
  AuthLanding: undefined;
  Login: undefined;
  SignUp: undefined;
  BiometricLogin: undefined;

  // ── Main Tabs ──
  MainTabs: NavigatorScreenParams<TabParamList> | undefined;

  // ── Commerce ──
  CategoryDetail: {
    categoryId: string;
    /**
     * Section of `categoryId` to narrow the page to. The category page owns
     * its own drill-down, so a section arrives here rather than on Browse —
     * the buyer keeps the category's sort, filters and scroll context instead
     * of being moved to another surface. A value outside the category's own
     * tree is ignored and the whole category shows.
     */
    subcategoryId?: string;
  };
  Browse: {
    categoryId: string;
    subcategoryId?: string;
    title: string;
    searchQuery?: string;
    initialFilters?: Partial<BrowseFilterState>;
  };
  ItemDetail: {
    itemId: string;
    /** Media uri the buyer was viewing when they tapped through (discovery
     *  gallery page N) — the PDP gallery opens on that photo instead of the
     *  cover. Absent/ unmatched opens the cover. */
    initialMediaUri?: string;
    /** Source feed section (e.g. 'for_you', 'following', 'browse', 'search'). */
    sectionKey?: string;
    /** Position of the item in the source feed (0-indexed). */
    position?: number;
    /** Algorithmic reason code for why the item was shown. */
    reasonCode?: string;
    /** Whether the item was personalised to the user. */
    personalised?: boolean;
    /** Traffic origin the pushing surface honestly knows (seller analytics
     *  traffic-by-source). Absent = origin unknown; never guessed. */
    trafficSource?: ListingTrafficSource;
  };
  Closet: undefined;

  // ── Creator Studio ──
  PosterViewer: { storyId: string; startFrameIndex?: number };
  PosterStoryActivity: { storyId: string };
  PosterArchive: undefined;
  PosterHighlightViewer: { highlightId: string };
  CreatePosterHighlight: { storyId?: string; frameIds?: string[]; highlightId?: string } | undefined;

  // ── Auctions & Trading ──
  AuctionHome: undefined;
  SellerAuctionCentre: undefined;
  CreateAuction:
    | {
        listingId?: string;
        /** Sell-form auction economics carried into the create wizard
         *  (F1 supply side). All fields optional and read defensively:
         *  money fields are display-currency decimal strings verbatim
         *  from the sell inputs; duration is hours. Absent/invalid
         *  fields keep the screen's own defaults. */
        auctionPrefill?: {
          startingBid?: string;
          reservePrice?: string;
          auctionDurationHours?: number;
        };
      }
    | undefined;
  AuctionDetail: {
    auctionId: string;
    /** Auto-open the BidSheet on arrival (e.g. from an outbid notification) */
    openBidSheet?: boolean;
    /** Pre-fill the bid input with this amount (GBP) */
    initialBidAmount?: number;
  };

  // ── Co-Own / Syndicate ──
  CreateCoOwn:
    | {
        listingId?: string;
        totalUnits?: number;
        unitPriceDisplay?: number;
        offeringWindowHours?: number;
        authPhotos?: string[];
      }
    | undefined;
  CoOwnHub: {
    initialSegment?: 'active' | 'new_issues' | 'watchlist';
  } | undefined;
  AssetDetail: { assetId: string };
  AssetDueDiligence: { assetId: string };
  Trade: { assetId: string; side: 'buy' | 'sell'; limitPrice?: number };
  Portfolio: undefined;
  CoOwnOrderHistory: undefined;
  AssetLeaderboard: undefined;
  Buyout: { assetId: string };
  CoOwnOnboarding: undefined;
  CorporateActionDetail: {
    assetId: string;
    actionType: string;
    dateLabel: string;
    effectLabel: string;
    amountLabel?: string;
    status: string;
    recordDateLabel?: string;
    paymentDateLabel?: string;
    actionId?: string;
  };
  CorporateActionVote: { actionId: string; assetId: string };
  DistributionHistory: { assetId?: string } | undefined;

  // ── Chat & Messaging ──
  // Optional listingId preserves the source listing context when navigating
  // from ManageListing → Questions, so the inbox can scope to that item's
  // conversations instead of dropping context (P2-06).
  Inbox: { listingId?: string } | undefined;
  /** The viewer's saved-messages collection (GET /chat/messages/saved). */
  SavedMessages: undefined;
  Chat: {
    conversationId: string;
    focusQuery?: string;
    /** Open the in-conversation search with the field focused, for no query yet.
     *  Reached from GroupChatInfo's Search action. */
    initialSearch?: boolean;
    partnerUserId?: string;
    itemId?: string;
    /** Offer metadata to attach when navigating from MakeOfferScreen */
    offerPayload?: {
      /** Server-authoritative offer id from POST /listings/:id/offers */
      offerId?: string;
      price: number;
      originalPrice: number;
      expiresAt: string;
      counterRound: number;
    };
  };
  CreateGroupChat: { prefillMemberIds?: string[]; prefillTitle?: string } | undefined;
  GroupChatInfo: { conversationId: string };
  GroupMembers: { conversationId: string };
  GroupBotManagement: { conversationId: string };
  BotDirectory: undefined;
  BotDetail: { botId: string; conversationId?: string };
  CustomBots: undefined;
  BotBuilder: { botId?: string };
  EditGroup: { conversationId: string };
  GroupPermissions: { conversationId: string };

  // ── Social / Profile ──
  UserProfile: { userId: string };
  // `/@{username}` share links resolve a handle to a userId before the
  // profile aggregate loads (GET /users/by-username/:username).
  UserProfileResolve: { username: string };
  // Unified followers/following list — mode determines which to show.
  ConnectionList: { userId: string; mode: 'followers' | 'following' };
  // Standalone seller reviews — a pushed surface reached from the item page's
  // "See all reviews" row. Reviews stay a tab on the seller profile; this
  // route is the surface that row opens, and it is deep-linkable on its own.
  SellerReviews: { sellerId: string; sellerName?: string };

  // ── Wallet & Payments ──
  Wallet: undefined;
  // Wallet V3 — focused money-movement destinations (spec 17)
  SellerEarnings: undefined;
  // The seller's annual tax-year money statement (commerce leg) — the
  // co-own statements grammar applied to the seller's own ledger tape.
  SellerTaxStatement: undefined;
  WalletConvert: undefined;
  // Fiat↔fiat currency exchange across wallet pockets (multi-currency FX)
  WalletExchange: undefined;
  WalletSend: undefined;
  CoOwnStatements: undefined;
  CoOwnIssuances: undefined;
  CoOwnRecurring: undefined;
  WalletHistory: undefined;
  /**
   * Orders ledger — optional deep-link scope. `tab` selects the rail
   * ('selling' scopes to seller-side orders); `classification` pre-applies
   * the same filter the orders filter sheet offers ('needs_action' is the
   * seller "orders to ship" view). Both mirror MyOrdersScreen's own
   * state — no values exist here that the screen cannot express.
   */
  MyOrders:
    | {
        tab?: 'all' | 'buying' | 'selling' | 'completed';
        classification?: 'all' | 'needs_action' | 'active' | 'completed' | 'cancelled';
      }
    | undefined;

  /**
   * The reader's own returns, as the buyer who raised them. No parameters: the
   * surface has one scope, and the seller's queue lives in the Seller Hub.
   */
  MyReturns: undefined;

  // ── Settings & Account ──
  Personalisation: { fromOnboarding?: boolean } | undefined;
  Settings: undefined;
  EditProfile: { focus?: 'avatar' | 'cover' };
  AccountSettings: undefined;
  AccountControl: undefined;
  AccountSecurity: undefined;
  AccountSecurityRecovery: { caseId: string } | undefined;
  AccountSecurityCheck: undefined;
  SavedAddresses: undefined;
  ReturnAddress: undefined;
  BatchLabels: undefined;
  Payments: undefined;

  // ── Commerce ── (orders, offers, checkout, listings)
  // Phase 16 new screens
  MakeOffer: { itemId: string; price: number; title: string; counterOffer?: boolean; previousOffer?: number; counterRound?: number; parentOfferId?: string; conversationId?: string; /** Seller-authored targeting: the buyer this private offer is composed for. Present when the listing's own seller composes from their chat with that buyer — the composer's buyer-side gates (floor, seller trust) do not apply and the copy speaks from the seller's side. */ targetUserId?: string };
  /**
   * Offers surface — both directions of GET /users/me/offers.
   * `listingId` scopes the list to one listing (ManageListing entry point),
   * and `segment` selects the buyer/seller side for a known offer owner.
   */
  Offers: { listingId?: string; segment?: 'received' | 'sent' } | undefined;
  PushNotifications: undefined;
  Postage: undefined;
  InviteFriends: undefined;
  BalanceHistory: undefined;
  // Phase 17 new screens
  AddBankAccount: undefined;
  HelpSupport: undefined;
  // Phase 18 new screens
  OrderDetail: {
    orderId: string;
    /** Which case of this order to open, when the reader came from their own
     *  returns list. An order can hold a settled case and an open one, so the
     *  row that was picked is named instead of left to the destination. */
    returnCaseId?: string;
  };
  SellerFulfilment: { orderId: string };
  OrderReceipt: { orderId: string };
  // Phase 19 new screens
  // `itemId` drives the listing-checkout path. `orderId` (with its
  // `reservationId`) resumes an existing order — e.g. the one created when a
  // seller accepted an offer — and is authoritative when both are present.
  // `quantity` is the multi-unit count chosen on the item page (migration 392);
  // absent means one unit, which is what a unique listing always is.
  // `bundleListingIds` declares the same-seller siblings a bundle checkout
  // intends to buy together (BundleBag → Checkout); the server validates
  // each against purchase evidence before any bundle discount prices.
  Checkout: { itemId?: string; orderId?: string; reservationId?: string; quantity?: number; bundleListingIds?: string[] };
  AddressForm:
    | {
        mode: 'add' | 'edit';
        source?: 'postage' | 'checkout';
      }
    | undefined;
  Success: { orderId: string };
  ManageListing: { itemId: string; listingKind?: 'standard' | 'auction' | 'coown' };
  EditListing: { itemId: string; focus?: 'price' | 'shipping' | 'format' };
  Withdraw: undefined;
  /** No prefix (or '') opens the root index of top-level categories. */
  CategoryTree: { categoryPrefix?: string } | undefined;
  // Phase 24 new screens
  /** Unified discovery surface — combines Galleria editorial, personalised
   *  listings, looks, mood boards, pulse and curated collections into one
   *  flagship discovery entry from the Home search button. */
  UnifiedDiscovery: { initialQuery?: string } | undefined;
  // Collections feature
  CollectionDetail: { collectionId: string };
  // Phase 25 new screens
  Filter:
    | {
        categoryId?: string;
        title?: string;
        subcategoryId?: string;
        browseContextKey?: string;
        searchQuery?: string;
      }
    | undefined;
  ListingSuccess:
    | {
        listingId?: string;
        title?: string;
        price?: number;
        categoryId?: string;
        photoUri?: string;
        /** Server-committed status from the create response — a held publish
         *  is 'risk_pending', surfaced honestly as "under review". */
        status?: string;
      }
    | undefined;

  // ── Settings & Account ── (notifications, security)
  // Phase 27
  NotificationsList: undefined;
  // Phase 28
  ForgotPassword: undefined;
  ResetPassword: { token: string };
  /** Email-verification landing: the step_up signup outcome lands here
   *  (no token — send the link), and the verification email's deep link
   *  lands here with the token to consume. */
  VerifyEmail: { token?: string };
  ChangePassword: undefined;
  TwoFactorSetup: undefined;
  WriteReview: { orderId: string; initialRating?: number };

  // ── Support & Help ──
  Report: {
    type: 'item' | 'user' | 'group' | 'ugc';
    targetId?: string;
    /** Required when type === 'ugc' — the concrete content surface. Mirrors
     *  the backend's UGC_SUBJECT_TYPES (routes/ugcReports.ts); 'moodboard' is
     *  the board itself (title/description/cover), 'moodboard_comment' a
     *  comment under it. */
    ugcSubjectType?:
      | 'look'
      | 'look_comment'
      | 'poster'
      | 'moodboard'
      | 'moodboard_comment'
      | 'listing_qa';
  };
  Appeal: { decisionId: string };

  // ── Auctions & Trading ──
  MyBids: undefined;

  // ── Seller Tools ──

  SavedSearches: undefined;

  // ── Creator Studio ── (looks, camera, studio, outfits, explore)
  // Explore / Creator screens
  CreatorStudio: {
    type: 'look' | 'poster' | 'moodboard';
    draftId?: string;
    /** Explicit local draft namespace; absent for new, template, or remix sessions. */
    draftOrigin?:
      | { kind: 'legacy-device' }
      | { kind: 'guest' }
      | { kind: 'account'; ownerId: string };
    templateId?: string;
    sourceDocumentId?: string;
    sourceMode?: 'edit' | 'remix';
    /**
     * Backward-compatible single-asset entry point (camera capture, legacy
     * callers). Prefer `initialMedia` for multi-asset acquisition.
     */
    initialMediaUri?: string;
    /**
     * Typed multi-asset acquisition payload. When present, every asset is
     * seeded as a media layer in deterministic order, preserving kind,
     * dimensions and video duration.
     */
    initialMedia?: CreatorInitialMedia[];
    startBlank?: boolean;
    openTemplates?: boolean;
    /**
     * Signal to show the CreatorEntryScreen (camera/gallery) overlay on
     * open. Used by the Create tab action and the CreateCamera redirect so
     * the user lands in the in-studio capture surface instead of a blank
     * composer.
     */
    openEntry?: boolean;
  };
  VisualSearch: { initialImageUri?: string } | undefined;
  CreatorDraftList: undefined;
  CoOwnIssue: { assetId?: string };
  OutfitBuilder: undefined;
  // Experience elevation
  LookDetail: { lookId: string };
  /** The paged looks explore destination — the "see all" behind the home
   *  looks rail and the discovery Looks chapter. No params: the ranked lane
   *  is the only order this surface walks. */
  LooksExplore: undefined;
  PulseFeed: undefined;
  ExploreCollection: {
    title: string;
    subtitle?: string;
    source:
      | { type: 'category'; categoryId: string }
      | { type: 'brand'; brand: string }
      | { type: 'price_drop' }
      | { type: 'newest' }
      | { type: 'closet_affinity' }
      | { type: 'auction' };
  };

  // ── Settings & Account ── (chat settings, sessions, privacy, about)
  // Phase 13 — Settings integrity
  ChatSettings: undefined;
  ActiveSessions: undefined;
  BlockedUsers: undefined;
  RestrictedAccounts: undefined;
  PrivacySettings: undefined;
  About: undefined;
  MutedConversations: undefined;
  MutedWords: undefined;
  ArchivedConversations: undefined;
  ManageQuickReplies: { role: 'seller' | 'buyer' };

  // ── Chat & Messaging ── (conversations, messages, media)
  // UI Architecture + Feature Depth
  ConversationInfo: { conversationId: string };
  MessageRequests: undefined;
  NewMessage:
    | { preselectedUserId?: string; preselectedDisplayName?: string }
    | undefined;
  SharedConversationMedia: { conversationId: string };

  // ── Commerce ── (collections)
  ManageCollectionItems: { collectionId: string };
  CreateCollection: undefined;

  // ── Support & Help ── (order support, buyer protection)
  OrderSupport: { orderId: string; categoryId?: string; categoryLabel?: string };
  BuyerProtection: { orderId: string };

  // ── Settings & Account ── (connected accounts, accessibility, co-own prefs)
  ConnectedAccounts: undefined;
  EmailNotifications: undefined;
  AccessibilitySettings: undefined;

  // ── Co-Own / Syndicate ── (price alerts)
  CoOwnPriceAlerts: undefined;

  // ── Chat & Messaging ── (media preview)
  ChatMediaPreview: { mediaUri: string; mediaType?: 'image' | 'video'; senderLabel?: string; timestamp?: string; messageId?: string };

  // ── Commerce ── (collection editing)
  // Reference-perfect product UX
  EditCollection: { collectionId: string };

  // ── Support & Help ── (tickets, resolution centre, conversations)
  SupportTicketDetail: { ticketId: string };
  ResolutionCentre: undefined;
  SupportConversation: {
    conversationId: string;
    contextKind?: 'general' | 'order' | 'listing' | 'payout' | 'report' | 'auction' | 'coown_asset' | 'catalog_import' | 'media_job';
    contextId?: string;
  };
  SupportCaseDetail: { caseId: string };

  // ── Seller Tools ── (listing preview)
  // Sell / Co-own / Chat marketplace UX
  ListingPreview: {
    preview: {
      title?: string;
      price?: number;
      originalPrice?: number;
      brand?: string;
      condition?: string;
      category?: string;
      size?: string;
      description?: string;
      photos: string[];
      shippingMethod?: string;
      shippingPayer?: string;
      /** Seller-declared postage cost in GBP minor units (migration 424);
       *  absent = undeclared. The preview states it as the seller stated it. */
      shippingCostMinor?: number;
      listingMode?: 'sell_now' | 'auction' | 'co_own';
      /** Second-level picker value (display name, same convention as
       *  `category`). Rendered when present. */
      subcategory?: string;
      /** Authoring-only eco badges published with the listing. */
      sustainabilityTags?: string[];
      /** Offer-settings pair from the collapsed "enhance" section. */
      acceptsOffers?: boolean;
      /** Floor as a percent of list price (e.g. 80 = "80% of price"). */
      minOfferPct?: number;
      /** Auction economics entered on the sell form. Same unit convention
       *  as `price` (display-entered fiat). Rendered only for
       *  `listingMode === 'auction'`. */
      startingBid?: number;
      reservePrice?: number;
      auctionDurationHours?: number;
    };
    origin?: 'sell' | 'edit';
  };
  TradeConfirm: {
    assetId: string;
    assetTitle?: string;
    assetImageUrl?: string | null;
    side: 'buy' | 'sell';
    quantity: number;
    totalValue: number;
    fee: number;
    netValue: number;
    orderMode: 'market' | 'limit';
    ticketOrderType: 'protected_market' | 'protected_instant' | 'limit';
    // P0.1: backend order type — 'protected_market' for protected_instant
    backendOrderType?: 'market' | 'limit' | 'protected_market';
    limitPriceGbp: number;
    // P0.1: protection cap price for protected_market orders
    protectionPriceGbp?: number;
    averageFillPriceGbp: number;
    worstPriceGbp: number;
    estimatedFilledUnits: number;
    estimatedRemainingUnits: number;
    reservationId: string;
    reservationExpiresAt: string;
    previewValidUntil: string;
    maxReserved1ze: number;
    /** Source watermark for secondary markets; omitted for a primary offering
     * when no order-book snapshot exists yet. */
    marketDataTimestamp?: string;
    /** Limit-order lifetime selected on the trade ticket. */
    ticketDuration?: 'GFD' | 'GTC90';
    /** Snapshot values used by the hold-to-submit ownership guard. */
    feeRate?: number;
    publicFloatUnits?: number;
    circulatingUnits?: number;
  };

  // ── Auctions & Trading ── (trade confirm)
  // Diagnostic — dev only
  RuntimeSmokeTest: undefined;
  // Model artifact registry — operator surface (entry via Settings → Advanced)
  ModelRegistry: undefined;

  // ── Seller Tools ── (sell, trade hub, seller hub, analytics, verification)
  Sell: undefined;
  // Catalogue Import — concierge importer flow
  CatalogImportStart: CatalogImportStackParamList['CatalogImportStart'];
  CatalogImportConsent: CatalogImportStackParamList['CatalogImportConsent'];
  CatalogImportProgress: CatalogImportStackParamList['CatalogImportProgress'];
  CatalogImportReview: CatalogImportStackParamList['CatalogImportReview'];
  CatalogImportItem: CatalogImportStackParamList['CatalogImportItem'];
  CatalogImportSummary: CatalogImportStackParamList['CatalogImportSummary'];
  // GDPR — Account deletion & data export
  DeleteAccount: undefined;
  DataExport: undefined;
  // Trust & Verification
  Verification: undefined;
  VerificationStatus: undefined;
  // Seller analytics (entry via ManageListing / Seller Hub)
  // Optional listing context preserves the source listing so the analytics
  // surface can scope to a single item instead of dropping context (P2-06).
  SellerAnalytics: { listingId?: string; listingTitle?: string; listingImage?: string } | undefined;
  // Seller Hub — unified seller management dashboard
  SellerHub: undefined;
  // Creator analytics — creator-side performance insights (views, engagement, timeline)
  CreatorAnalyticsDashboard: undefined;
  BundleBag: { sellerId: string; sellerName?: string } | undefined;
  /** The bag (local-first cart) — collected purchase intent across sellers. No params. */
  Cart: undefined;
  /** "In Search Of" demand board (migration 421) — no params. */
  // "In Search Of" demand board. The optional highlightWantedItemId carries
  // the request a wanted_item_match push should spotlight — the seller taps
  // the push, lands here, and the exact request is highlighted in the matches
  // section instead of being one row among many.
  WantedItems: { highlightWantedItemId?: string } | undefined;
  // Seller verification response — sellers view and respond to Co-Own verification demands
  SellerVerification: undefined;
  VerificationResponse: { assetId: string; demandId: number } | undefined;

  // ── Live Shopping ──
  // Live shopping — live commerce
  LiveShopping: undefined;
  // Live stream viewer — watch + bid + chat
  LiveStreamViewer: { sessionId: string };
  // Live stream replay — VOD playback of an ended session (deep-linkable)
  LiveStreamReplay: { sessionId: string };
  // Live stream seller — broadcast + manage lots
  LiveStreamSeller: { sessionId?: string };

  // ── Seller Tools ── (AI listing, bulk, inventory, KYC)
  AIPoweredListing: undefined;
  // Pro seller tools
  BulkListing: undefined;
  // Inventory management — full seller inventory dashboard
  InventoryManagement: undefined;
  // Full KYC verification flow — multi-step identity verification
  KYCVerification: undefined;

  // ── Discovery & Editorial ── (galleria, algorithm, moodboards, AI search)
  // Galleria — editorial discovery surface for Co-Own assets & curated collections
  Galleria: undefined;
  GalleriaCollectionDetail: { collectionId: string };
  // Full editorial article reader — resolves the piece by ID and renders
  // its body (S21-02). Missing/unpublished IDs get an honest recovery state.
  GalleriaEditorial: { editorialId: string };
  // The member's own editorial desk — drafts + published pieces, composer,
  // withdraw (web parity: /galleria/desk). Members only; guests get a
  // sign-in gate, publishing gets the backend's honest 403.
  GalleriaDesk: undefined;
  // Algorithm transparency — "Your Algorithm" dashboard
  YourAlgorithm: undefined;
  // AI photo enhancement — Photoroom-equivalent editing surface
  AIPhotoEnhancement: { imageUri: string; itemId?: string };
  // Conversational AI search — natural language search
  ConversationalSearch: undefined;
  // Moodboard — user-generated editorial collage tools
  MoodboardHome: undefined;
  MoodboardEditor: { moodboardId?: string };

  // ── Settings & Account ── (AI prefs, sustainability, data privacy, notifications)
  // Settings sub-departments — 2026 settings enhancement
  AIPreferences: undefined;
  SustainabilityPreferences: undefined;
  DataPrivacy: undefined;
  NotificationPreferences: undefined;
  // AI provider API integration — bring-your-own-key for OpenAI / Anthropic / Gemini / custom
  AIAgentIntegration: undefined;
  // Agent activity ledger — transparent record of agent actions and approvals
  AgentLedger: undefined;
  // Agent memory — inspect, forget and disable what agents remember
  AgentMemory: undefined;
};

export const ROOT_STACK_ROUTES = [
  'AgeVerification',
  'Onboarding',
  'AuthLanding',
  'Login',
  'SignUp',
  'BiometricLogin',
  'MainTabs',
  'CategoryDetail',
  'Browse',
  'ItemDetail',
  'Closet',
  'PosterViewer',
  'PosterStoryActivity',
  'PosterArchive',
  'PosterHighlightViewer',
  'SavedMessages',
  'CreatePosterHighlight',
  'AuctionHome',
  'SellerAuctionCentre',
  'CreateAuction',
  'AuctionDetail',
  'CreateCoOwn',
  'CoOwnHub',
  'AssetDetail',
  'AssetDueDiligence',
  'Trade',
  'Portfolio',
  'CoOwnOrderHistory',
  'AssetLeaderboard',
  'Buyout',
  'CoOwnOnboarding',
  'CorporateActionDetail',
  'CorporateActionVote',
  'DistributionHistory',
  'Inbox',
  'Chat',
  'CreateGroupChat',
  'GroupChatInfo',
  'GroupMembers',
  'GroupBotManagement',
  'BotDirectory',
  'BotDetail',
  'CustomBots',
  'BotBuilder',
  'EditGroup',
  'UserProfile',
  'UserProfileResolve',
  'ConnectionList',
  'SellerReviews',
  'Wallet',
  'SellerEarnings',
  'SellerTaxStatement',
  'WalletConvert',
  'WalletExchange',
  'WalletSend',
  'CoOwnStatements',
  'CoOwnIssuances',
  'CoOwnRecurring',
  'WalletHistory',
  'MyOrders',
  'MyReturns',
  'Personalisation',
  'Settings',
  'EditProfile',
  'AccountControl',
  'AccountSecurity',
  'AccountSecurityRecovery',
  'AccountSecurityCheck',
  'SavedAddresses',
  'ReturnAddress',
  'BatchLabels',
  'Payments',
  'MakeOffer',
  'Offers',
  'PushNotifications',
  'Postage',
  'InviteFriends',
  'BalanceHistory',
  'AddBankAccount',
  'HelpSupport',
  'OrderDetail',
  'SellerFulfilment',
  'OrderReceipt',
  'Checkout',
  'AddressForm',
  'Success',
  'ManageListing',
  'EditListing',
  'Withdraw',
  'CategoryTree',
  'CollectionDetail',
  'Filter',
  'ListingSuccess',
  'NotificationsList',
  'ForgotPassword',
  'ResetPassword',
  'VerifyEmail',
  'ChangePassword',
  'TwoFactorSetup',
  'WriteReview',
  'Report',
  'Appeal',
  'MyBids',
  'SavedSearches',
  'CreatorStudio',
  'VisualSearch',
  'CreatorDraftList',
  'CoOwnIssue',
  'OutfitBuilder',
  'LookDetail',
  'LooksExplore',
  'PulseFeed',
  'ExploreCollection',
  'ChatSettings',
  'ActiveSessions',
  'BlockedUsers',
  'RestrictedAccounts',
  'PrivacySettings',
  'About',
  'MutedConversations',
  'MutedWords',
  'ArchivedConversations',
  'ManageQuickReplies',
  'ConversationInfo',
  'MessageRequests',
  'NewMessage',
  'SharedConversationMedia',
  'ManageCollectionItems',
  'CreateCollection',
  'OrderSupport',
  'BuyerProtection',
  'ConnectedAccounts',
  'EmailNotifications',
  'AccessibilitySettings',
  'CoOwnPriceAlerts',
  'ChatMediaPreview',
  'EditCollection',
  'SupportTicketDetail',
  'ResolutionCentre',
  'SupportConversation',
  'SupportCaseDetail',
  'ListingPreview',
  'TradeConfirm',
  'RuntimeSmokeTest',
  'ModelRegistry',
  'Sell',
  'CatalogImportStart',
  'CatalogImportConsent',
  'CatalogImportProgress',
  'CatalogImportReview',
  'CatalogImportItem',
  'CatalogImportSummary',
  'DeleteAccount',
  'DataExport',
  'Verification',
  'VerificationStatus',
  'SellerAnalytics',
  'SellerHub',
  'CreatorAnalyticsDashboard',
  'BundleBag',
  'Cart',
  'WantedItems',
  'SellerVerification',
  'VerificationResponse',
  'LiveShopping',
  'LiveStreamViewer',
  'LiveStreamReplay',
  'LiveStreamSeller',
  'AIPoweredListing',
  'BulkListing',
  'InventoryManagement',
  'KYCVerification',
  'Galleria',
  'GalleriaCollectionDetail',
  'GalleriaEditorial',
  'GalleriaDesk',
  'UnifiedDiscovery',
  'YourAlgorithm',
  'AIPhotoEnhancement',
  'ConversationalSearch',
  'MoodboardHome',
  'MoodboardEditor',
  'AIPreferences',
  'SustainabilityPreferences',
  'DataPrivacy',
  'NotificationPreferences',
  'AIAgentIntegration',
  'AgentLedger',
  'AgentMemory',
] as const;

export type RootStackRouteName = typeof ROOT_STACK_ROUTES[number];

// ── Per-tab stack param lists ──
// Each tab wraps a native-stack navigator so tab switches preserve per-tab
// navigation history. Screens that are shared across tabs (ItemDetail, Chat,
// Checkout, etc.) remain in the root stack for cross-tab navigation.

export type HomeTabParamList = {
  Home: undefined;
  // Discovery surfaces (ExploreCollection, GalleriaCollectionDetail,
  // MoodboardHome, YourAlgorithm, LookDetail) are registered
  // in the root stack only for cross-tab navigation.
};

export type ExploreTabParamList = {
  Explore: undefined;
  CategoryDetail: RootStackParamList['CategoryDetail'];
  CategoryTree: RootStackParamList['CategoryTree'];
  Browse: RootStackParamList['Browse'];
  Filter: RootStackParamList['Filter'];
  SavedSearches: undefined;
  CollectionDetail: RootStackParamList['CollectionDetail'];
  // Discovery surfaces (PulseFeed, Galleria, ConversationalSearch, LookDetail)
  // are registered in the root stack only for cross-tab navigation.
};

export type InboxTabParamList = {
  Inbox: { listingId?: string } | undefined;
};

export type ProfileTabParamList = {
  Profile: undefined;
  // LookDetail is registered in the root stack only.
};

// ── Main Tabs ──
export type TabParamList = {
  Home: NavigatorScreenParams<HomeTabParamList> | undefined;
  Explore: NavigatorScreenParams<ExploreTabParamList> | undefined;
  Create: undefined;
  Inbox: NavigatorScreenParams<InboxTabParamList> | undefined;
  Profile: NavigatorScreenParams<ProfileTabParamList> | undefined;
};

// ── Catalogue Import flow ──
// The six screens of the concierge importer share this record for their
// useNavigation/useRoute typing. It used to live inside CatalogImportStartScreen
// and the sibling screens imported it across a screen boundary; a navigation
// contract belongs with the other param lists, not inside one screen's file.
export type CatalogImportStackParamList = {
  CatalogImportStart: undefined;
  CatalogImportConsent: { source: CatalogSource };
  CatalogImportProgress: { batchId: string };
  CatalogImportReview: { batchId: string };
  CatalogImportSummary: { batchId: string };
  CatalogImportItem: { itemId: string; batchId: string };
};
