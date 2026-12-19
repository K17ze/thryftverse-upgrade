/**
 * dominantTextScaleContract.test.ts — ratchet for the 2026-12-16 dynamic-type
 * sweeps of the commit/conversation surfaces (tier 1), the inbox,
 * notification, orders, profile, chat-chrome, auction-discovery and search
 * rows (tier 2), and the orders-detail chain, the commerce state dock, the
 * co-own pools/asset dock, the auction bid-ledger rows, the chat composer
 * and the seller-hub modules (tier 3).
 *
 * The gap this closes: the repo publishes four dynamic-type ceiling tiers
 * (`MAX_FONT_SCALE` in theme/typography.v2.ts) but only five files were
 * locked to them. The three auction commit sheets — the surfaces where the
 * user is about to spend money — carried the dominant bid/price amount at
 * `display.size + 4` with `numberOfLines={1}` and no ceiling: at large OS
 * text the exact number being committed ellipsised on one line. The chat
 * body, the co-own position card's money rows and the look-comment body
 * were uncapped in the same wave.
 *
 * Tier 2 extended the same grammar to the next tier of high-traffic rows:
 * the inbox conversation row and its message-request variant, all five
 * notification presenters (the row family's shared title/body grammar is
 * rendered per presenter, so the ceiling is restated at each usage — the
 * base's own metadata and action texts were already locked), the order
 * ledger row and the orders screen's section headers, the profile hero's
 * identity/stat/action rungs and the utility rail, the chat header and the
 * offer / listing-share cards, the shared auction money lockup (its eight
 * consumers inherit the ceiling from the one component), the auction grid
 * and programme rows, the discovery grid tiles, and the two search
 * surfaces whose chrome was already mostly locked.
 *
 * Tier 3 pushed the grammar into the next tier of high-traffic surfaces:
 * the order-detail chain (status header, item summary, the shared monetary
 * TxRow / DetailRow grammar, completed summary, shipment details), the
 * commerce state dock (the one dock whose value cluster carries the
 * dominant price of the auction, product and co-own asset detail screens),
 * the co-own syndicate pools panel and asset-detail dock, the auction bid
 * history ledger and the auction detail's standing-bid/ledger rows, the
 * chat composer's safety banners and input, and the seller hub's orders
 * module and executive hero. Two mechanics were new this wave:
 *   - AnimatedNumber gained a maxFontSizeMultiplier passthrough — the
 *     component previously dropped the prop, which left the seller hub's
 *     hero balance the one uncapped money figure on its screen.
 *   - The syndicate funding line and the seller task-consequence line
 *     reflowed (their numberOfLines={1} was dropped) because they carry
 *     commit-relevant amounts; a ceiling alone still ellipsises them.
 *
 * What is checked (contract locks in the accessibilityStateContract style —
 * source-read, scoped, and named after a defect that existed):
 *
 *   1. The published tiers have not drifted (utility 1.3 / heading 1.5 /
 *      content 2 / financial 2).
 *   2. Every swept file imports the tier table rather than restating values,
 *      and every ceiling it carries names a tier instead of a literal.
 *   3. The DOMINANT_CAPS register: every JSX <Text> that references a
 *      registered style key carries the registered tier's ceiling. Removing
 *      a ceiling from a registered dominant element — or adding a new usage
 *      of one of these keys without a ceiling — fails here.
 *   4. The reflow register: the dominant commit amounts must not return
 *      `numberOfLines={1}`. The financial tier's own documentation ("these
 *      surfaces MUST reflow (minHeight + wrap) instead of capping the
 *      user's text") is what this enforces — a ceiling alone still
 *      ellipsises a 2x amount on one line.
 *
 * Two lock shapes exist. The original anchors on a style-key reference
 * (`styles.heroValue`) and finds the `<Text>` tag enclosing it. A handful of
 * tier-2 dominants carry inline computed styles instead — AuctionValueLockup
 * spreads a role-derived style object because RN's StyleSheet types cannot
 * carry `fontFeatureSettings`, so no style key exists to anchor on. Those
 * locks set `tagContains` instead: every `<Text>` opening tag containing the
 * given substring must carry the tier. The anchors are the role references
 * inside the tag (`roles.ize.size`), unique per element in that file.
 *
 * Scope limit, stated honestly: this is a register lock, not a census. It
 * fails when a registered element loses its ceiling or a new usage of a
 * registered key arrives uncapped — it cannot detect a brand-new dominant
 * element under a brand-new style key. The repo-wide population is
 * deliberately out of scope; extending the register is how the next wave
 * joins. Known uncapped hold-outs from tier 2, left for a wave that can
 * anchor them: PinterestMasonryGrid's inline-styled scrim overlays (look
 * breaks, moodboard titles) and the ProfileHero bio, whose style is
 * forwarded as a prop into BioText — neither has a registerable key today.
 *
 * Tier 3 hold-outs, capped in source but not lockable by either shape:
 * the inline-styled nested amounts (the syndicate target/committed figures,
 * the seller triage line's payment/at-stake segments), the composer's
 * TextInput (a `<TextInput>`, not a `<Text>`), and the seller hero's
 * AnimatedNumber usage — the register's scanners anchor `<Text>` tags, so
 * component-wrapped or inline-styled dominants stay code-capped only. A
 * lock shape that scans arbitrary component tags (or forwards style props)
 * is the future improvement that would close these.
 *
 * One element is intentionally absent: the lot title (`styles.itemTitle`)
 * in all three sheets renders through the `Headline` primitive
 * (components/ui/Text.tsx), which already applies the heading ceiling
 * internally. Its `numberOfLines={1}` stays — a truncated *context* title
 * with ellipsis is the platform pattern; the value being committed is what
 * must reflow. The same primitive-inheritance rule is why MyProfileIdentityHero,
 * ProfileReviews and the notification base's Headline-rendered copy are not
 * in this register.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { MAX_FONT_SCALE } from '../theme/typography.v2';

const src = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

// ── Tier 1 — the commit sheets and conversation surfaces ──
const BID_SHEET = 'components/ui/BidSheet.tsx';
const PRE_BID_SHEET = 'components/ui/PreBidSheet.tsx';
const BUY_NOW_SHEET = 'components/ui/BuyNowSheet.tsx';
const MESSAGE_BUBBLE = 'components/chat/MessageBubble.tsx';
const CO_OWN_POSITION_CARD = 'components/coown/CoOwnPositionCard.tsx';
const LOOK_COMMENTS_SHEET = 'components/look/LookCommentsSheet.tsx';

// ── Tier 2 — inbox, notifications, orders, profile, chat chrome, ──
// ── auction discovery, search ──
const INBOX_CONVERSATION_ROW = 'components/chat/InboxConversationRow.tsx';
const INBOX_ROW = 'components/inbox/InboxRow.tsx';
const AUCTION_NOTIFICATION_ROW = 'components/notifications/AuctionNotificationRow.tsx';
const COMMERCE_NOTIFICATION_ROW = 'components/notifications/CommerceNotificationRow.tsx';
const FINANCIAL_NOTIFICATION_ROW = 'components/notifications/FinancialNotificationRow.tsx';
const SOCIAL_NOTIFICATION_ROW = 'components/notifications/SocialNotificationRow.tsx';
const SYSTEM_NOTIFICATION_ROW = 'components/notifications/SystemNotificationRow.tsx';
const ORDER_LEDGER_ROW = 'components/orders/OrderLedgerRow.tsx';
const MY_ORDERS_SCREEN = 'screens/MyOrdersScreen.tsx';
const PROFILE_HERO = 'components/profile/ProfileHero.tsx';
const MY_PROFILE_IDENTITY_HERO = 'components/profile/MyProfileIdentityHero.tsx';
const PROFILE_UTILITY_RAIL = 'components/profile/ProfileUtilityRail.tsx';
const CHAT_TOP_BAR = 'components/chat/ChatTopBar.tsx';
const MARKETPLACE_CHAT_CARD = 'components/chat/MarketplaceChatCard.tsx';
const AUCTION_VALUE_LOCKUP = 'components/auction/AuctionValueLockup.tsx';
const AUCTION_GRID_CARD = 'components/auction/AuctionGridCard.tsx';
const AUCTION_RESULT_ROW = 'components/auction/ResultRow.tsx';
const AUCTION_UPCOMING_ROW = 'components/auction/UpcomingRow.tsx';
const HOME_DISCOVERY_CARD = 'components/discover/HomeDiscoveryCard.tsx';
const PRODUCT_CARD = 'components/ProductCard.tsx';
const DISCOVERY_SEARCH_RESULTS_VIEW = 'components/discovery/DiscoverySearchResultsView.tsx';
const AUCTION_SEARCH_OVERLAY = 'components/auctionhome/SearchOverlay.tsx';

// ── Tier 3 — orders detail, commerce dock, co-own pools/asset dock, ──
// ── auction bid ledger, chat composer, seller hub modules ──
const ORDER_DETAIL_STATUS_HEADER = 'components/orders/OrderDetailStatusHeader.tsx';
const ORDER_DETAIL_SUMMARY = 'components/orders/OrderDetailSummary.tsx';
const ORDER_DETAIL_ROWS = 'components/orders/OrderDetailRows.tsx';
const COMPLETED_ORDER_SUMMARY = 'components/orders/CompletedOrderSummary.tsx';
const SHIPMENT_DETAILS = 'components/orders/ShipmentDetails.tsx';
const COMMERCE_DETAIL_STATE_DOCK = 'components/commerce/detail/CommerceDetailStateDock.tsx';
const COMMERCE_DOCK_BUTTON = 'components/commerce/detail/CommerceDockButton.tsx';
const SYNDICATE_POOLS_PANEL = 'components/coown/syndicate/SyndicatePoolsPanel.tsx';
const ASSET_DETAIL_DOCK = 'components/coown/asset-detail/AssetDetailDock.tsx';
const AUCTION_BID_HISTORY_SHEET = 'components/auction/AuctionBidHistorySheet.tsx';
const AUCTION_DETAIL_INFO_SECTIONS = 'components/auctiondetail/AuctionDetailInfoSections.tsx';
const CHAT_COMPOSER_BAR = 'components/chat/ChatComposerBar.tsx';
const SELLER_ORDERS_MODULE = 'components/seller/SellerOrdersModule.tsx';
const SELLER_EXECUTIVE_HERO = 'components/seller/SellerExecutiveHero.tsx';

const SWEPT_FILES = [
  BID_SHEET,
  PRE_BID_SHEET,
  BUY_NOW_SHEET,
  MESSAGE_BUBBLE,
  CO_OWN_POSITION_CARD,
  LOOK_COMMENTS_SHEET,
  INBOX_CONVERSATION_ROW,
  INBOX_ROW,
  AUCTION_NOTIFICATION_ROW,
  COMMERCE_NOTIFICATION_ROW,
  FINANCIAL_NOTIFICATION_ROW,
  SOCIAL_NOTIFICATION_ROW,
  SYSTEM_NOTIFICATION_ROW,
  ORDER_LEDGER_ROW,
  MY_ORDERS_SCREEN,
  PROFILE_HERO,
  MY_PROFILE_IDENTITY_HERO,
  PROFILE_UTILITY_RAIL,
  CHAT_TOP_BAR,
  MARKETPLACE_CHAT_CARD,
  AUCTION_VALUE_LOCKUP,
  AUCTION_GRID_CARD,
  AUCTION_RESULT_ROW,
  AUCTION_UPCOMING_ROW,
  HOME_DISCOVERY_CARD,
  PRODUCT_CARD,
  DISCOVERY_SEARCH_RESULTS_VIEW,
  AUCTION_SEARCH_OVERLAY,
  ORDER_DETAIL_STATUS_HEADER,
  ORDER_DETAIL_SUMMARY,
  ORDER_DETAIL_ROWS,
  COMPLETED_ORDER_SUMMARY,
  SHIPMENT_DETAILS,
  COMMERCE_DETAIL_STATE_DOCK,
  COMMERCE_DOCK_BUTTON,
  SYNDICATE_POOLS_PANEL,
  ASSET_DETAIL_DOCK,
  AUCTION_BID_HISTORY_SHEET,
  AUCTION_DETAIL_INFO_SECTIONS,
  CHAT_COMPOSER_BAR,
  SELLER_ORDERS_MODULE,
  SELLER_EXECUTIVE_HERO,
];

type Tier = keyof typeof MAX_FONT_SCALE;

interface CapLock {
  file: string;
  /** Style key reference as it appears in JSX, e.g. `styles.heroValue`.
   *  Mutually exclusive with `tagContains`. */
  styleRef?: string;
  /** For dominants whose style is an inline computed object with no key to
   *  anchor on: every `<Text>` opening tag containing this substring must
   *  carry the tier. */
  tagContains?: string;
  tier: Tier;
  /** True when the element's value must not ellipsis on one line at large
   *  text — the reflow half of the financial/content grammar. */
  mustReflow?: boolean;
}

const DOMINANT_CAPS: CapLock[] = [
  // ── BidSheet — the bid commit path ──
  { file: BID_SHEET, styleRef: 'styles.reviewAmountValue', tier: 'financial', mustReflow: true },
  { file: BID_SHEET, styleRef: 'styles.reviewAmountIze', tier: 'financial' },
  { file: BID_SHEET, styleRef: 'styles.reviewGbpEquivalent', tier: 'financial' },
  { file: BID_SHEET, styleRef: 'styles.amountIzeEquivalent', tier: 'financial' },
  { file: BID_SHEET, styleRef: 'styles.bidContextValue', tier: 'financial' },
  { file: BID_SHEET, styleRef: 'styles.reviewReceiptValue', tier: 'financial' },
  { file: BID_SHEET, styleRef: 'styles.entryHeading', tier: 'heading' },
  { file: BID_SHEET, styleRef: 'styles.reviewHeading', tier: 'heading' },
  { file: BID_SHEET, styleRef: 'styles.successTitle', tier: 'heading' },
  { file: BID_SHEET, styleRef: 'styles.conflictHeading', tier: 'heading' },

  // ── PreBidSheet — the pre-bid commit path ──
  { file: PRE_BID_SHEET, styleRef: 'styles.reviewAmountValue', tier: 'financial', mustReflow: true },
  { file: PRE_BID_SHEET, styleRef: 'styles.reviewAmountIze', tier: 'financial' },
  { file: PRE_BID_SHEET, styleRef: 'styles.reviewGbpEquivalent', tier: 'financial' },
  { file: PRE_BID_SHEET, styleRef: 'styles.amountIzeEquivalent', tier: 'financial' },
  { file: PRE_BID_SHEET, styleRef: 'styles.bidContextValue', tier: 'financial' },
  { file: PRE_BID_SHEET, styleRef: 'styles.reviewReceiptValue', tier: 'financial' },
  { file: PRE_BID_SHEET, styleRef: 'styles.ownPreBidTitle', tier: 'financial' },
  { file: PRE_BID_SHEET, styleRef: 'styles.entryHeading', tier: 'heading' },
  { file: PRE_BID_SHEET, styleRef: 'styles.reviewHeading', tier: 'heading' },
  { file: PRE_BID_SHEET, styleRef: 'styles.successTitle', tier: 'heading' },
  { file: PRE_BID_SHEET, styleRef: 'styles.errorTitle', tier: 'heading' },

  // ── BuyNowSheet — the fixed-price commit path ──
  { file: BUY_NOW_SHEET, styleRef: 'styles.fixedPriceValue', tier: 'financial', mustReflow: true },
  { file: BUY_NOW_SHEET, styleRef: 'styles.fixedPriceIze', tier: 'financial' },
  { file: BUY_NOW_SHEET, styleRef: 'styles.fixedPriceEquivalent', tier: 'financial' },
  { file: BUY_NOW_SHEET, styleRef: 'styles.fixedPriceLabel', tier: 'heading' },
  { file: BUY_NOW_SHEET, styleRef: 'styles.fixedPriceContext', tier: 'content' },
  { file: BUY_NOW_SHEET, styleRef: 'styles.successTitle', tier: 'heading' },
  { file: BUY_NOW_SHEET, styleRef: 'styles.errorTitle', tier: 'heading' },

  // ── MessageBubble — the highest-traffic conversation surface ──
  { file: MESSAGE_BUBBLE, styleRef: 'styles.messageText', tier: 'content' },
  { file: MESSAGE_BUBBLE, styleRef: 'styles.translatedText', tier: 'content' },
  { file: MESSAGE_BUBBLE, styleRef: 'styles.documentName', tier: 'heading', mustReflow: true },
  { file: MESSAGE_BUBBLE, styleRef: 'styles.documentMime', tier: 'utility' },

  // ── CoOwnPositionCard — the money/trust card ──
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.title', tier: 'heading' },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.heroValue', tier: 'financial' },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.heroLabel', tier: 'utility' },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.contextLabel', tier: 'utility' },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.contextValue', tier: 'financial', mustReflow: true },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.markValue', tier: 'financial', mustReflow: true },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.localFiat', tier: 'financial', mustReflow: true },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.navLabel', tier: 'financial', mustReflow: true },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.premiumValue', tier: 'financial' },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.buyBtnText', tier: 'financial' },
  { file: CO_OWN_POSITION_CARD, styleRef: 'styles.sellBtnText', tier: 'financial' },

  // ── LookCommentsSheet — the comment body surface ──
  { file: LOOK_COMMENTS_SHEET, styleRef: 'rowStyles.text', tier: 'content' },
  { file: LOOK_COMMENTS_SHEET, styleRef: 'rowStyles.author', tier: 'utility' },
  { file: LOOK_COMMENTS_SHEET, styleRef: 'styles.headerTitle', tier: 'heading' },
  { file: LOOK_COMMENTS_SHEET, styleRef: 'styles.sortText', tier: 'utility' },
  { file: LOOK_COMMENTS_SHEET, styleRef: 'styles.menuTitle', tier: 'utility' },

  // ── Tier 2 ──────────────────────────────────────────────────────────────

  // ── InboxConversationRow — the canonical conversation row. The identity
  //    line keeps its one-line ellipsis (the platform's list-row pattern for
  //    a context title); the preview is message content, not chrome. ──
  { file: INBOX_CONVERSATION_ROW, styleRef: 'styles.name', tier: 'heading' },
  { file: INBOX_CONVERSATION_ROW, styleRef: 'styles.preview', tier: 'content' },

  // ── InboxRow — the message-request row variant ──
  { file: INBOX_ROW, styleRef: 'styles.nameText', tier: 'heading' },
  { file: INBOX_ROW, styleRef: 'styles.snippet', tier: 'content' },
  { file: INBOX_ROW, styleRef: 'styles.requestBtnDeclineText', tier: 'content' },
  { file: INBOX_ROW, styleRef: 'styles.requestBtnAcceptText', tier: 'content' },

  // ── The five notification presenters. The row family's title/body grammar
  //    is owned by createRowTextStyles but rendered per presenter, so the
  //    ceiling is restated at each usage — the base's own metadata and
  //    action texts were already locked before this wave. ──
  { file: AUCTION_NOTIFICATION_ROW, styleRef: 'styles.title', tier: 'heading' },
  { file: AUCTION_NOTIFICATION_ROW, styleRef: 'styles.body', tier: 'content' },
  { file: AUCTION_NOTIFICATION_ROW, styleRef: 'styles.bidAmount', tier: 'financial', mustReflow: true },
  { file: COMMERCE_NOTIFICATION_ROW, styleRef: 'styles.title', tier: 'heading' },
  { file: COMMERCE_NOTIFICATION_ROW, styleRef: 'styles.body', tier: 'content' },
  { file: FINANCIAL_NOTIFICATION_ROW, styleRef: 'styles.title', tier: 'heading' },
  { file: FINANCIAL_NOTIFICATION_ROW, styleRef: 'styles.amount', tier: 'financial', mustReflow: true },
  { file: FINANCIAL_NOTIFICATION_ROW, styleRef: 'styles.body', tier: 'content' },
  { file: SOCIAL_NOTIFICATION_ROW, styleRef: 'styles.title', tier: 'heading' },
  { file: SOCIAL_NOTIFICATION_ROW, styleRef: 'styles.body', tier: 'content' },
  { file: SYSTEM_NOTIFICATION_ROW, styleRef: 'styles.title', tier: 'heading' },
  { file: SYSTEM_NOTIFICATION_ROW, styleRef: 'styles.body', tier: 'content' },

  // ── OrderLedgerRow — the orders list row ──
  { file: ORDER_LEDGER_ROW, styleRef: 'styles.title', tier: 'heading' },
  { file: ORDER_LEDGER_ROW, styleRef: 'styles.total', tier: 'financial' },
  { file: ORDER_LEDGER_ROW, styleRef: 'styles.nextActionText', tier: 'content' },

  // ── MyOrdersScreen — the list's section headers and the error state's
  //    title (the retry/filter/banner chrome is utility and stays out). ──
  { file: MY_ORDERS_SCREEN, styleRef: 'styles.groupHeaderText', tier: 'heading' },
  { file: MY_ORDERS_SCREEN, styleRef: 'styles.errorTitle', tier: 'heading' },

  // ── ProfileHero — identity, the seam stats (the value is the cell's
  //    dominant figure at the section-title rung; the label is the caption
  //    rung), and the hero's action labels. ──
  { file: PROFILE_HERO, styleRef: 'styles.displayName', tier: 'heading' },
  { file: PROFILE_HERO, styleRef: 'styles.seamStatValue', tier: 'heading' },
  { file: PROFILE_HERO, styleRef: 'styles.seamStatLabel', tier: 'utility' },
  { file: PROFILE_HERO, styleRef: 'styles.actionBtnText', tier: 'content' },

  // ── MyProfileIdentityHero — the owner-side twin of the same stat grammar;
  //    capped in the same wave so the owner's profile is not the one
  //    inconsistent profile surface. ──
  { file: MY_PROFILE_IDENTITY_HERO, styleRef: 'styles.displayName', tier: 'heading' },
  { file: MY_PROFILE_IDENTITY_HERO, styleRef: 'styles.statValue', tier: 'heading' },
  { file: MY_PROFILE_IDENTITY_HERO, styleRef: 'styles.statWord', tier: 'utility' },

  // ── ProfileUtilityRail — the quiet storefront links; the rail is utility
  //    chrome by its own design, so its links take the utility ceiling. ──
  { file: PROFILE_UTILITY_RAIL, styleRef: 'styles.linkText', tier: 'utility' },

  // ── ChatTopBar — the conversation header's identity line ──
  { file: CHAT_TOP_BAR, styleRef: 'styles.title', tier: 'heading' },

  // ── MarketplaceChatCard — the offer and listing-share cards. The offered
  //    amount and the shared price reflow (the Accept/Counter buttons act on
  //    the former); the struck originals keep their one line as context. ──
  { file: MARKETPLACE_CHAT_CARD, styleRef: 'styles.offerItemTitle', tier: 'heading' },
  { file: MARKETPLACE_CHAT_CARD, styleRef: 'styles.offerPrice', tier: 'financial', mustReflow: true },
  { file: MARKETPLACE_CHAT_CARD, styleRef: 'styles.offerStrike', tier: 'financial' },
  { file: MARKETPLACE_CHAT_CARD, styleRef: 'styles.offerWithdrawText', tier: 'financial' },
  { file: MARKETPLACE_CHAT_CARD, styleRef: 'styles.offerPassText', tier: 'financial' },
  { file: MARKETPLACE_CHAT_CARD, styleRef: 'styles.offerCounterText', tier: 'financial' },
  { file: MARKETPLACE_CHAT_CARD, styleRef: 'styles.offerAcceptText', tier: 'financial' },
  { file: MARKETPLACE_CHAT_CARD, styleRef: 'styles.shareTitle', tier: 'heading' },
  { file: MARKETPLACE_CHAT_CARD, styleRef: 'styles.sharePrice', tier: 'financial', mustReflow: true },
  { file: MARKETPLACE_CHAT_CARD, styleRef: 'styles.sharePriceWas', tier: 'financial' },
  { file: MARKETPLACE_CHAT_CARD, styleRef: 'styles.sharePrimaryText', tier: 'content' },
  { file: MARKETPLACE_CHAT_CARD, styleRef: 'styles.shareSecondaryText', tier: 'content' },

  // ── AuctionValueLockup — the shared auction money lockup its eight
  //    consumers render through, so the ceiling is fixed once at the owner.
  //    Its texts carry inline computed styles (StyleSheet cannot type
  //    fontFeatureSettings), so these locks anchor on the role reference
  //    inside the opening tag. Monetary figures never truncate — the
  //    ceiling bounds growth, it does not ellipsis. ──
  { file: AUCTION_VALUE_LOCKUP, tagContains: 'roles.ize.size', tier: 'financial', mustReflow: true },
  { file: AUCTION_VALUE_LOCKUP, tagContains: 'roles.prefix.size', tier: 'financial' },
  { file: AUCTION_VALUE_LOCKUP, tagContains: 'roles.local.size', tier: 'financial', mustReflow: true },

  // ── Auction discovery rows — the lot title; the value itself rides the
  //    lockup above. ──
  { file: AUCTION_GRID_CARD, styleRef: 'styles.title', tier: 'heading' },
  { file: AUCTION_RESULT_ROW, styleRef: 'styles.resultTitle', tier: 'heading' },
  { file: AUCTION_UPCOMING_ROW, styleRef: 'styles.upcomingTitle', tier: 'heading' },
  { file: AUCTION_UPCOMING_ROW, styleRef: 'styles.upcomingBrandInline', tier: 'heading' },

  // ── HomeDiscoveryCard / ProductDiscoveryTile — the discovery grid tiles.
  //    On-media money keeps HomeRailTile's grammar: the financial ceiling
  //    with the one-line constraint held over the scrim. ──
  { file: HOME_DISCOVERY_CARD, styleRef: 'styles.identity', tier: 'heading' },
  { file: HOME_DISCOVERY_CARD, styleRef: 'priceStyles.priceOnMedia', tier: 'financial' },
  { file: HOME_DISCOVERY_CARD, styleRef: 'priceStyles.priceWasOnMedia', tier: 'financial' },
  { file: PRODUCT_CARD, styleRef: 'tileStyles.title', tier: 'heading' },
  { file: PRODUCT_CARD, styleRef: 'priceStyles.priceOnMedia', tier: 'financial' },
  { file: PRODUCT_CARD, styleRef: 'priceStyles.priceWasOnMedia', tier: 'financial' },

  // ── Search chrome completions — the two surfaces whose remaining chrome
  //    was already locked before this wave. The auction overlay's scope band
  //    and recents pill cloud were re-authored into the grammar the discovery
  //    landing and the category index already ship (flat clock rows, the
  //    shared search capsule, index tiles); the row text and the cold-start
  //    note keep the same utility ceiling the band and the pills carried. ──
  { file: DISCOVERY_SEARCH_RESULTS_VIEW, styleRef: 'styles.resultsMetaText', tier: 'utility' },
  { file: AUCTION_SEARCH_OVERLAY, styleRef: 'styles.searchIdleRowText', tier: 'utility' },
  { file: AUCTION_SEARCH_OVERLAY, styleRef: 'styles.searchIdleFallbackTitle', tier: 'utility' },
  { file: AUCTION_SEARCH_OVERLAY, styleRef: 'styles.searchIdleFallbackBody', tier: 'utility' },

  // ── Tier 3 ──────────────────────────────────────────────────────────────

  // ── OrderDetailStatusHeader — the status label is the order's dominant
  //    state; the explanation is its body copy. The order number and the
  //    updated stamp are reference chrome. ──
  { file: ORDER_DETAIL_STATUS_HEADER, styleRef: 'styles.statusBadgeText', tier: 'content' },
  { file: ORDER_DETAIL_STATUS_HEADER, styleRef: 'styles.statusExplanation', tier: 'content' },
  { file: ORDER_DETAIL_STATUS_HEADER, styleRef: 'styles.orderNumber', tier: 'utility' },
  { file: ORDER_DETAIL_STATUS_HEADER, styleRef: 'styles.lastUpdated', tier: 'utility' },

  // ── OrderDetailSummary — the item title reflows on two lines; the price
  //    is the row's money. ──
  { file: ORDER_DETAIL_SUMMARY, styleRef: 'styles.title', tier: 'heading' },
  { file: ORDER_DETAIL_SUMMARY, styleRef: 'styles.price', tier: 'financial' },
  { file: ORDER_DETAIL_SUMMARY, styleRef: 'styles.subtitle', tier: 'utility' },
  { file: ORDER_DETAIL_SUMMARY, styleRef: 'styles.unavailableText', tier: 'utility' },

  // ── OrderDetailRows — the shared monetary and detail row grammar. The
  //    TxRow value (bold = the paid total) is financial; the DetailRow
  //    value is the row's dominant datum (tracking number, destination)
  //    and wraps at the content ceiling. ──
  { file: ORDER_DETAIL_ROWS, styleRef: 'txStyles.value', tier: 'financial' },
  { file: ORDER_DETAIL_ROWS, styleRef: 'txStyles.label', tier: 'utility' },
  { file: ORDER_DETAIL_ROWS, styleRef: 'styles.detailValue', tier: 'content' },
  { file: ORDER_DETAIL_ROWS, styleRef: 'styles.detailLabel', tier: 'utility' },

  // ── CompletedOrderSummary — the completion title and the action rows
  //    that lead somewhere. ──
  { file: COMPLETED_ORDER_SUMMARY, styleRef: 'styles.completedTitle', tier: 'heading' },
  { file: COMPLETED_ORDER_SUMMARY, styleRef: 'styles.completedActionText', tier: 'content' },
  { file: COMPLETED_ORDER_SUMMARY, styleRef: 'styles.sectionLabel', tier: 'utility' },

  // ── ShipmentDetails — the tracking number is the section's dominant
  //    datum; the rest is quiet shipment chrome. ──
  { file: SHIPMENT_DETAILS, styleRef: 'styles.detailValueLink', tier: 'content' },
  { file: SHIPMENT_DETAILS, styleRef: 'styles.detailLabel', tier: 'utility' },
  { file: SHIPMENT_DETAILS, styleRef: 'styles.sectionLabel', tier: 'utility' },
  { file: SHIPMENT_DETAILS, styleRef: 'styles.textLink', tier: 'utility' },
  { file: SHIPMENT_DETAILS, styleRef: 'styles.shippingLabelBtnText', tier: 'utility' },

  // ── CommerceDetailStateDock — the one dock whose value cluster carries
  //    the dominant price of the auction, product and co-own asset detail
  //    screens. Its value keeps adjustsFontSizeToFit as the shrink guard;
  //    the financial ceiling bounds OS growth on top of it. The action
  //    labels' ceiling lives in CommerceDockButton — the dock's one button
  //    owner (wave 92 item 1), where the label grammar moved with them. ──
  { file: COMMERCE_DETAIL_STATE_DOCK, styleRef: 'styles.value', tier: 'financial' },
  { file: COMMERCE_DETAIL_STATE_DOCK, styleRef: 'styles.originalValue', tier: 'financial' },
  { file: COMMERCE_DETAIL_STATE_DOCK, styleRef: 'styles.valueEquivalent', tier: 'financial' },
  { file: COMMERCE_DETAIL_STATE_DOCK, styleRef: 'styles.valueLabel', tier: 'utility' },
  { file: COMMERCE_DETAIL_STATE_DOCK, styleRef: 'styles.subtitle', tier: 'utility' },
  { file: COMMERCE_DETAIL_STATE_DOCK, styleRef: 'styles.shippingHint', tier: 'utility' },
  { file: COMMERCE_DETAIL_STATE_DOCK, styleRef: 'styles.lowStockHint', tier: 'utility' },
  { file: COMMERCE_DETAIL_STATE_DOCK, styleRef: 'styles.protectionText', tier: 'utility' },
  { file: COMMERCE_DOCK_BUTTON, styleRef: 'styles.actionText', tier: 'content' },

  // ── SyndicatePoolsPanel — the pool detail's funding line is the
  //    dominant object and reflows: the one-line constraint on the amount
  //    row was dropped so the held amount never ellipsises at 2x. The
  //    nested inline-styled target/committed figures are code-capped but
  //    not registerable (hold-out, see header). ──
  { file: SYNDICATE_POOLS_PANEL, styleRef: 'styles.meterAmountRow', tier: 'financial' },
  { file: SYNDICATE_POOLS_PANEL, styleRef: 'styles.meterAmount', tier: 'financial' },
  { file: SYNDICATE_POOLS_PANEL, styleRef: 'styles.meterContext', tier: 'financial' },
  { file: SYNDICATE_POOLS_PANEL, styleRef: 'styles.positionLine', tier: 'content' },
  { file: SYNDICATE_POOLS_PANEL, styleRef: 'styles.detailTitle', tier: 'heading' },
  { file: SYNDICATE_POOLS_PANEL, styleRef: 'styles.fallbackName', tier: 'heading' },
  { file: SYNDICATE_POOLS_PANEL, styleRef: 'styles.targetTitle', tier: 'heading' },
  { file: SYNDICATE_POOLS_PANEL, styleRef: 'styles.emptyTitle', tier: 'heading' },
  { file: SYNDICATE_POOLS_PANEL, styleRef: 'styles.emptyBody', tier: 'content' },
  { file: SYNDICATE_POOLS_PANEL, styleRef: 'styles.phaseNote', tier: 'content' },
  { file: SYNDICATE_POOLS_PANEL, styleRef: 'styles.issueText', tier: 'content' },
  { file: SYNDICATE_POOLS_PANEL, styleRef: 'styles.pendingText', tier: 'content' },
  { file: SYNDICATE_POOLS_PANEL, styleRef: 'styles.pendingAction', tier: 'content' },
  { file: SYNDICATE_POOLS_PANEL, styleRef: 'styles.actionButtonText', tier: 'content' },

  // ── AssetDetailDock — the dock's own state badge is the dock's
  //    dominant state label; the chips and the fee line are quiet
  //    indicators riding the notice slot. ──
  { file: ASSET_DETAIL_DOCK, styleRef: 'styles.stateBadge', tier: 'content' },
  { file: ASSET_DETAIL_DOCK, styleRef: 'styles.chipText', tier: 'utility' },
  { file: ASSET_DETAIL_DOCK, styleRef: 'styles.feeDisclosureText', tier: 'utility' },

  // ── AuctionBidHistorySheet — the bid amount is the ledger row's
  //    primary datum and wraps; the masked handle keeps its one-line
  //    ellipsis by design. The footer statements about the reading are
  //    utility chrome. ──
  { file: AUCTION_BID_HISTORY_SHEET, styleRef: 'styles.bidAmount', tier: 'financial' },
  { file: AUCTION_BID_HISTORY_SHEET, styleRef: 'styles.bidderName', tier: 'utility' },
  { file: AUCTION_BID_HISTORY_SHEET, styleRef: 'styles.noBidsText', tier: 'content' },
  { file: AUCTION_BID_HISTORY_SHEET, styleRef: 'styles.subSectionErrorText', tier: 'utility' },
  { file: AUCTION_BID_HISTORY_SHEET, styleRef: 'styles.coverageNote', tier: 'utility' },
  { file: AUCTION_BID_HISTORY_SHEET, styleRef: 'styles.olderErrorText', tier: 'utility' },
  { file: AUCTION_BID_HISTORY_SHEET, styleRef: 'styles.retractionNote', tier: 'utility' },
  { file: AUCTION_BID_HISTORY_SHEET, styleRef: 'styles.retryText', tier: 'utility' },
  { file: AUCTION_BID_HISTORY_SHEET, styleRef: 'styles.loadOlderText', tier: 'utility' },

  // ── AuctionDetailInfoSections — the standing bid and the recent ledger
  //    rows. The row already stacks above fontScale 1.2, so the financial
  //    ceiling bounds growth and the stacked layout carries the width. ──
  { file: AUCTION_DETAIL_INFO_SECTIONS, styleRef: 'styles.bidActivityAmount', tier: 'financial' },
  { file: AUCTION_DETAIL_INFO_SECTIONS, styleRef: 'styles.ledgerAmount', tier: 'financial' },
  { file: AUCTION_DETAIL_INFO_SECTIONS, styleRef: 'styles.bidActivityBidder', tier: 'content' },
  { file: AUCTION_DETAIL_INFO_SECTIONS, styleRef: 'styles.ledgerBidder', tier: 'content' },
  { file: AUCTION_DETAIL_INFO_SECTIONS, styleRef: 'styles.bidActivityLabel', tier: 'utility' },

  // ── ChatComposerBar — the danger/caution warnings are the composer's
  //    dominant content (the scam copy the user must read); the standing
  //    reminder and quick replies are quiet chrome. ──
  { file: CHAT_COMPOSER_BAR, styleRef: 'styles.dangerBannerText', tier: 'content' },
  { file: CHAT_COMPOSER_BAR, styleRef: 'styles.cautionBannerText', tier: 'content' },
  { file: CHAT_COMPOSER_BAR, styleRef: 'styles.safetyBannerText', tier: 'utility' },
  { file: CHAT_COMPOSER_BAR, styleRef: 'styles.quickReplyText', tier: 'utility' },

  // ── SellerOrdersModule — the order queue's title and money, the task
  //    rows, and the triage line. The consequence line reflows: it carries
  //    the at-stake amount, which must not ellipsis on one line. ──
  { file: SELLER_ORDERS_MODULE, styleRef: 'styles.sectionTitle', tier: 'heading' },
  { file: SELLER_ORDERS_MODULE, styleRef: 'styles.orderTitle', tier: 'heading' },
  { file: SELLER_ORDERS_MODULE, styleRef: 'styles.orderPrice', tier: 'financial' },
  { file: SELLER_ORDERS_MODULE, styleRef: 'styles.orderStatus', tier: 'content' },
  { file: SELLER_ORDERS_MODULE, styleRef: 'styles.triageLine', tier: 'content' },
  { file: SELLER_ORDERS_MODULE, styleRef: 'styles.triageShip', tier: 'content' },
  { file: SELLER_ORDERS_MODULE, styleRef: 'styles.taskTitle', tier: 'heading' },
  { file: SELLER_ORDERS_MODULE, styleRef: 'styles.taskConsequence', tier: 'content' },
  { file: SELLER_ORDERS_MODULE, styleRef: 'styles.taskDue', tier: 'utility' },
  { file: SELLER_ORDERS_MODULE, styleRef: 'styles.clearTitle', tier: 'heading' },
  { file: SELLER_ORDERS_MODULE, styleRef: 'styles.clearSub', tier: 'content' },
  { file: SELLER_ORDERS_MODULE, styleRef: 'styles.viewAllText', tier: 'utility' },
  { file: SELLER_ORDERS_MODULE, styleRef: 'styles.emptyTitle', tier: 'utility' },

  // ── SellerExecutiveHero — the hub's dominant object is the payout
  //    figure. The fallback dash Text carries the lock; the AnimatedNumber
  //    usage is code-capped through the new passthrough but is not a
  //    <Text> tag the register can anchor (hold-out, see header). ──
  { file: SELLER_EXECUTIVE_HERO, tagContains: 'styles.heroValue', tier: 'financial' },
  { file: SELLER_EXECUTIVE_HERO, styleRef: 'styles.reserveLine', tier: 'financial' },
  { file: SELLER_EXECUTIVE_HERO, styleRef: 'styles.subValue', tier: 'financial' },
  { file: SELLER_EXECUTIVE_HERO, styleRef: 'styles.subLabel', tier: 'utility' },
  { file: SELLER_EXECUTIVE_HERO, styleRef: 'styles.transferText', tier: 'utility' },
];

/**
 * Extract the `<Text ...>` opening tag that starts at `tagStart`. Anchored
 * at a known tag start (not a whole-file scan): a registered usage always
 * sits inside a Text opening tag, and everything between the tag start and
 * the closing `>` is attribute syntax — so the depth scanner only ever
 * walks strings and expressions, never JSX text nodes with apostrophes.
 * `>` inside expressions (the premiumValue style compares
 * `premiumLastNavPct > 0`) is skipped because the scanner tracks (), [], {}.
 */
function textTagFrom(source: string, tagStart: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = tagStart + 1; i < source.length; i++) {
    const c = source[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '/' && source[i + 1] === '*') {
      const close = source.indexOf('*/', i + 2);
      if (close < 0) break;
      i = close + 1;
      continue;
    }
    if (c === '{' || c === '(' || c === '[') { depth++; continue; }
    if (c === '}' || c === ')' || c === ']') { depth--; continue; }
    if (c === '>' && depth === 0) return source.slice(tagStart, i + 1);
  }
  return '';
}

/**
 * Extract the `<Text ...>` opening tag that encloses the usage at
 * `usageIndex`. Anchored at the usage (not a whole-file scan): a registered
 * usage always sits inside a Text opening tag, and everything between the
 * tag start and the usage is attribute syntax — so the depth scanner only
 * ever walks strings and expressions, never JSX text nodes with apostrophes.
 */
function enclosingTag(source: string, usageIndex: number): string {
  const tagStart = source.lastIndexOf('<Text', usageIndex);
  if (tagStart < 0) return '';
  return textTagFrom(source, tagStart);
}

/**
 * Every `<Text ...>` opening tag in the file, for the `tagContains` lock
 * shape. `<Text` must be the whole JSX name — `<TextInput` and any other
 * longer identifier starting with those letters is skipped.
 */
function allTextTags(source: string): string[] {
  const tags: string[] = [];
  let searchFrom = 0;
  for (;;) {
    const start = source.indexOf('<Text', searchFrom);
    if (start < 0) break;
    searchFrom = start + 5;
    const next = source[start + 5];
    if (next !== undefined && /[A-Za-z0-9]/.test(next)) continue;
    const tag = textTagFrom(source, start);
    if (tag) tags.push(tag);
  }
  return tags;
}

describe('dynamic-type ceiling — the published tiers', () => {
  it('carry the published values the sweep applied by role', () => {
    expect(MAX_FONT_SCALE.utility).toBe(1.3);
    expect(MAX_FONT_SCALE.heading).toBe(1.5);
    expect(MAX_FONT_SCALE.content).toBe(2);
    expect(MAX_FONT_SCALE.financial).toBe(2);
  });
});

describe('dynamic-type ceiling — swept files read the tier table', () => {
  it.each(SWEPT_FILES)('%s imports MAX_FONT_SCALE and names tiers, never literals', (rel) => {
    const source = src(rel);
    // One or two `../` segments — screens/ sits one level up from components/.
    expect(source).toMatch(/import\s*\{[^}]*\bMAX_FONT_SCALE\b[^}]*\}\s*from\s*'(?:\.\.\/)+theme\/typography\.v2'/);
    const caps = [...source.matchAll(/maxFontSizeMultiplier=\{([^}]*)\}/g)];
    // The sweep landed caps, so the register is non-empty by construction.
    expect(caps.length).toBeGreaterThan(0);
    for (const [, value] of caps) {
      expect(value.trim(), `maxFontSizeMultiplier={${value}} in ${rel}`).toMatch(/^MAX_FONT_SCALE\./);
    }
  });
});

describe('dynamic-type ceiling — dominant elements keep their tier', () => {
  for (const file of SWEPT_FILES) {
    it(`${file} — every registered dominant element carries its tier`, () => {
      const source = src(file);
      const locks = DOMINANT_CAPS.filter((lock) => lock.file === file);
      expect(locks.length).toBeGreaterThan(0);
      for (const lock of locks) {
        if (lock.tagContains) {
          // Inline-style dominants: every <Text> tag whose opening tag
          // carries the anchor substring must hold the ceiling.
          const tags = allTextTags(source).filter((tag) => tag.includes(lock.tagContains!));
          expect(
            tags.length,
            `${lock.tagContains} in ${lock.file} could not be located in any <Text> tag`,
          ).toBeGreaterThan(0);
          for (const tag of tags) {
            expect(
              tag,
              `${lock.tagContains} in ${lock.file} lost its ${lock.tier} ceiling`,
            ).toContain(`maxFontSizeMultiplier={MAX_FONT_SCALE.${lock.tier}}`);
            if (lock.mustReflow) {
              expect(
                tag,
                `${lock.tagContains} in ${lock.file} must reflow — no one-line truncation of the dominant value`,
              ).not.toMatch(/numberOfLines=\{1\}/);
            }
          }
          continue;
        }
        const styleRef = lock.styleRef!;
        // Boundary guard: `styles.bidContextValue` must not swallow
        // `styles.bidContextValueSecondary`, `styles.markValue` not
        // `styles.markValueLabel`.
        const boundary = new RegExp(
          `${styleRef.replace(/\./g, '\\.')}(?![A-Za-z0-9])`,
          'g',
        );
        let usages = 0;
        let match: RegExpExecArray | null;
        while ((match = boundary.exec(source)) !== null) {
          usages += 1;
          const tag = enclosingTag(source, match.index);
          expect(
            tag,
            `${styleRef} in ${lock.file} could not be located in a <Text> tag`,
          ).not.toBe('');
          expect(
            tag,
            `${styleRef} in ${lock.file} lost its ${lock.tier} ceiling`,
          ).toContain(`maxFontSizeMultiplier={MAX_FONT_SCALE.${lock.tier}}`);
          if (lock.mustReflow) {
            expect(
              tag,
              `${styleRef} in ${lock.file} must reflow — no one-line truncation of the dominant value`,
            ).not.toMatch(/numberOfLines=\{1\}/);
          }
        }
        // The element must still exist — a deleted key would vacuously pass.
        expect(usages, `${styleRef} usage in ${lock.file}`).toBeGreaterThan(0);
      }
    });
  }
});
