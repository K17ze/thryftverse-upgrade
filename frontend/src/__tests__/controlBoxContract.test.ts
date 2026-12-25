/**
 * The box a control declares for itself, and what that box is allowed to be.
 *
 * A touch area has two parts and this repository has always had a token for one
 * of them. `IconHitTarget.preferred` (48) says how big a target must be; what a
 * control actually draws was a second number in a second place - and for the
 * largest family of controls, the vertical extent of a row, a settings line, a
 * list item, a button, that number was `Control.hit` (44): the floor, used as
 * the answer. Measured here (this file's own reader): 712 vertical box
 * declarations, 349 of them `Control.hit`.
 *
 * The reference applications state the box, in their layouts, not in a padding
 * value. Read out of 4,126 compiled layouts with every `@dimen` they cite
 * resolved against that same package's aapt2-decoded resource table
 * (.flagship/w101/axml-surface-census.py; decoder cross-checked against aapt2's
 * own `dump xmltree` - 24 layouts, element trees identical):
 *   - eBay: `min_touch_target_unit` = 48dp, 154 uses across 73 layouts (53 of
 *     them `layout_height`, 42 `minHeight`); `ui_ebaybutton_height` = 48dp, 20
 *     uses across 14 layouts.
 *   - Depop: `space_48dp` = 48dp, 251 uses across 126 layouts (112 `minHeight`,
 *     82 `layout_height`); `min_touch_area_size` = 48dp, 36 uses.
 *   - Pinterest: `button_height_large` = 48dp, 20 uses; Material's
 *     `mtrl_min_touch_target_size` = 48dp, 13 uses.
 * Across the four packages' published dimension tables, 48dp is the second most
 * common value in the 24-72dp band and it outweighs 44dp in every one - 52 vs 8
 * in Depop, 63 vs 3 in eBay, 81 vs 43 in Pinterest, 73 vs 27 in Snapchat, whose
 * build strips 3,809 of its 3,864 dimension names, so that last pair is counted
 * by value alone (.flagship/w101/findings/control-box-census.json).
 *
 * That is `Control.row` = 48, and the 349 `minHeight` declarations and two
 * component defaults that used the floor now name it.
 *
 * Two families are deliberately not moved, and this file records why rather than
 * letting them disappear into a passing test:
 *   - a square icon control keeps 44. The references split there - Pinterest
 *     names `closeup_action_button_size` = 44dp (25 uses) and
 *     `anket_inline_survey_btn_height` = 44dp (10), eBay sizes the same control
 *     from `min_touch_target_unit` = 48dp - and a control that sits beside others
 *     in a bar 52-58pt tall is exactly where guessing wrong is visible.
 *   - a chip or a pill declares the 44 floor for itself instead of assuming
 *     padding will reach it. That assumption was checkable and it was wrong: on
 *     a device (1080x2400 px @420 dpi, 1 dp = 2.625 px) the inbox filter chips -
 *     a label plus `paddingVertical: Space.xs + 1` and no height of their own -
 *     produced a 28.6 dp target ("All tab" [42,454][148,529], "Requests tab"
 *     [554,454][764,529]), 15 dp under the floor. Chips keep the chip family's
 *     own box, `Control.hit`, which is still below the 48 row box and therefore
 *     stays in this register by name.
 *
 * What this test does not claim: it reads source. Nothing here has been looked
 * at on a screen, and rows are 4pt taller than they were.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { Control } from '../theme/designTokens';
import { IconHitTarget } from '../theme/iconTokens';

const testFile = fileURLToPath(import.meta.url);
const SRC = path.dirname(path.dirname(testFile));

const themeSource = readFileSync(path.join(SRC, 'theme/designTokens.ts'), 'utf8');
const iconSource = readFileSync(path.join(SRC, 'theme/iconTokens.ts'), 'utf8');
const parseTable = (source: string, name: string, aliases: Record<string, number> = {}): Record<string, number> => {
  const key = `export const ${name} = {`;
  const start = source.indexOf(key);
  if (start < 0) throw new Error(`${name} could not be read from the theme`);
  const bodyEnd = source.indexOf('} as const;', start + key.length);
  const out: Record<string, number> = {};
  // Raw text first, so published aliases resolve: Control names its glyph sizes
  // as `icon: IconSize.standard`, and a numeric-only reader turns that into NaN.
  for (const m of source.slice(start + key.length, bodyEnd).matchAll(/^\s*(\w+):\s*([^\s,]+)/gm)) {
    const alias = /^(?:IconSize|Control)\.(\w+)$/.exec(m[2]);
    out[m[1]] = alias ? (aliases[alias[1]] ?? Number(m[2])) : Number(m[2]);
  }
  return out;
};
const TOKENS = {
  ...parseTable(themeSource, 'Control', parseTable(iconSource, 'IconSize')),
  ...parseTable(themeSource, 'Space'),
  ...parseTable(themeSource, 'DockConstants'),
};

const walk = (dir: string, acc: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { walk(full, acc); continue; }
    if (!/\.tsx?$/.test(full)) continue;
    if (full.includes('__tests__') || full.includes(`${path.sep}theme${path.sep}`)) continue;
    acc.push(full);
  }
  return acc;
};

const resolveValue = (expression: string): number | null => {
  // Only the simple shapes this app actually writes: a token, a literal, or a
  // token plus a spacing step. Anything more is a layout equation and is not a
  // box declaration this gate can judge.
  const token = /^(Control|Space|DockConstants)\.(\w+)$/.exec(expression.trim());
  if (token) return TOKENS[token[2]] ?? null;
  const sum = /^(Control|Space|DockConstants)\.(\w+)\s*\+\s*(Control|Space|DockConstants)\.(\w+)$/.exec(expression.trim());
  if (sum) {
    const a = TOKENS[sum[2]];
    const b = TOKENS[sum[4]];
    return typeof a === 'number' && typeof b === 'number' ? a + b : null;
  }
  const literal = Number(expression.trim());
  return Number.isFinite(literal) ? literal : null;
};

type Decl = { file: string; line: number; styleKey: string; attr: string; expr: string; value: number };

const readDeclarations = (): Decl[] => {
  const out: Decl[] = [];
  for (const file of walk(SRC)) {
    const text = readFileSync(file, 'utf8');
    const rel = path.relative(SRC, file).replace(/\\/g, '/');
    // One level of nesting, which is what these stylesheets use.
    for (const block of text.matchAll(/(\w+):\s*\{([^{}]*)\}/g)) {
      const styleKey = block[1];
      for (const decl of block[2].matchAll(/\b(minHeight|height):\s*([^,}]+)/g)) {
        const value = resolveValue(decl[2]);
        if (value === null || value <= 0) continue;
        out.push({
          file: rel,
          line: text.slice(0, block.index + decl.index).split(/\r?\n/).length,
          styleKey,
          attr: decl[1],
          expr: decl[2].trim(),
          value,
        });
      }
    }
  }
  return out;
};

const declarations = readDeclarations();
const vertical = declarations.filter((d) => d.attr === 'minHeight' || d.attr === 'height');

/**
 * The square-icon-control and chip families that stay on the floor, named one at
 * a time. A class is only allowed to stay open while it is specific: adding a
 * file to this list is a decision someone has to write down, and taking one out
 * is the point.
 */
const FLOOR_REGISTER = [
  'components/closet/closetStyles.ts filterChip',
  'components/closet/closetStyles.ts brandChip',
  'components/offers/makeOfferScreenStyles.ts quickOfferChip',
  'components/offers/makeOfferScreenStyles.ts expiryChip',
  'components/product/OfferToLikersSheet.tsx expiryChip',
  'components/sell/AuctionFieldsSection.tsx togglePill',
  'components/sell/sellFormStyles.ts togglePill', // toggle pill in the sell form — chip family, declared 44 dp box, `flex: 1` so it fills its row
  'components/sell/SustainabilityTags.tsx chip',
  'components/seller/analytics/AnalyticsDateRangeSheet.tsx quickPresetChip',
  'components/seller/analytics/analyticsStyles.ts productChip',
  'components/sellerfulfilment/sellerFulfilmentScreenStyles.ts extensionChip',
  // The two entries below had stale paths — the camera sheets moved
  // creator/camera/ -> creator/capture/camera/, so the register could never
  // match them. Both are compact chips, which keep the floor by the contract's
  // own chip rule.
  'creator/capture/camera/CaptureToolsSheet.tsx chip',
  'creator/capture/camera/GreenScreenSheet.tsx chip',
  'creator/color/NumericColorFields.tsx advancedToggle', // compact toggle beside color chrome; 44pt box plus hitSlop {top/bottom: 8, left/right: 4} exceeds the 44pt floor named by Pinterest's closeup_action_button_size = 44dp and anket_inline_survey_btn_height = 44dp
  'components/screens/YourAlgorithmScreen.tsx chip',
  // Compact controls that keep the floor, named per surface — the two families
  // the header keeps at 44: square hit targets around compact chrome, and
  // chips/pills. Registering them changes nothing rendered; it names why each
  // surface does not take the 48 row box.
  'components/agents/agentStudioStyles.ts providerChipTarget', // transparent hit box around a compact chip (minWidth==minHeight)
  'components/discovery/DiscoverySearchLanding.tsx bubble', // suggestion pill — Pinterest search_autocomplete_recent_search_pill_height = 44dp
  'components/discovery/DiscoverySearchLanding.tsx suggestionRow', // packed typeahead row — Control.hit (44); the 48 row box belongs to settings-style lists, not suggestion density
  'components/filters/filterStyles.ts appliedChip', // chip — the contract's chip family keeps the floor
  'components/filters/filterStyles.ts appliedClearAll', // trailing "Clear all" text action beside the applied chips — same compact grammar
  'components/filters/filterStyles.ts headerClearBtn', // transparent header action — same grammar as the registered goLiveHit/endHit keepers
  'components/filters/filterStyles.ts priceClearRow', // compact per-facet "Clear" action inside the price section
  'components/groupmembers/createGroupMembersStyles.ts actionBtn', // square hit target around a compact member action
  'components/livestream/liveSellerStyles.ts endHit', // transparent "End" header action, text only — same grammar as goLiveHit
  'components/notifications/NotificationRowBase.tsx trailing', // square trailing icon control inside a row
  'components/OfflineBanner.tsx retryBtn', // compact banner action (minWidth==minHeight hit target)
  'components/SyncRetryBanner.tsx actionBtn', // compact banner action (minWidth==minHeight hit target)
  'components/itemdetail/ItemDetailPriceMarket.tsx alertRetry', // price-market alert band's retry action — 44×44 square (minWidth==minHeight) beside the alert text; same grammar as the registered OfflineBanner retryBtn / SyncRetryBanner actionBtn
  'components/ui/AppInlineBanner.tsx actionBox', // 32pt compact outlined action inside a padded inset banner — the checkout partial-data action grammar transcribed into the shared banner primitive (padH smPlus, padV xs+1, Stroke.standard, RadiusRoleValue.compactControl); the banner's severity supplies its border and ink
  'components/ui/ActionDock.tsx secondaryBtn', // square hit target around the dock's quiet label action
  'creator/capture/CreatorCameraStyles.ts reviewSaveBtn', // compact camera review action beside its sibling controls
  'creator/surfaces/cropSheet/cropSheetStyles.ts ratioChip', // compact aspect-ratio chip; its 44pt box matches Pinterest's closeup_action_button_size = 44dp and anket_inline_survey_btn_height = 44dp
  'creator/studio/folderOrganize/folderOrganizeStyles.ts quickChip', // chip
  'creator/tools/effects/AutoAdjustButton.tsx touch', // square glyph-only touch target
  'creator/tools/effects/EffectPreviewThumb.tsx touch', // square glyph-only touch target
  'creator/tools/effects/ToneCurveEditor.tsx channelBtn', // compact channel-tab chip in the curves editor toolbar; 44pt box matches Pinterest's closeup_action_button_size = 44dp
  'creator/tools/effects/ToneCurveEditor.tsx actionBtn', // compact editor action chip (remove point / reset); same 44pt chip family as channelBtn
  'creator/tools/text/InlineTextColorControls.tsx targetPill', // compact color-target pill; its 44pt box matches Pinterest's closeup_action_button_size = 44dp and anket_inline_survey_btn_height = 44dp
  'creator/tools/text/InlineTextEditor.tsx fontPresetTarget', // compact font-preset target; minWidth/minHeight are both 44pt, matching Pinterest's closeup_action_button_size = 44dp
  'screens/ConversationalSearchScreen.tsx suggestionChip', // chip
  'screens/LiveShoppingHomeScreen.tsx goLiveHit', // transparent "Go live" header action, text only
  'screens/SellScreen.tsx togglePill', // toggle pill
  'screens/CategoryDetailScreen.tsx categoryChip', // subcategory rail chip — AnimatedPressable's default 12pt hitSlop gives a ~60pt target (same grammar as the registered unifiedDiscoveryStyles categoryPill)
  'screens/CategoryDetailScreen.tsx filterPill', // filter-bar rail pill — same chip family and hitSlop-derived target as categoryChip
  // Co-Own discovery/detail compact controls — the chip and inline-link
  // families keep the floor; every one below reaches >=44pt through
  // hitSlop rather than by drawing a bigger box.
  'components/coown/CoOwnWatchButton.tsx container', // compact watch pill on AnimatedPressable — default 12pt hitSlop gives a ~60pt target (chip family)
  'components/coown/CoOwnRangeChips.tsx rangeChip', // chart range chip on AnimatedPressable — hitSlop gives a ~68pt target. The style moved here with the extraction that shares the chip grammar between the candle chart and the portfolio valuation history chart; the register follows the primitive.
  'components/coown/CoOwnPriceChart.tsx periodChip', // chart period chip on AnimatedPressable — hitSlop gives a ~68pt target
  'components/coown/CoOwnAssetProspectus.tsx docChip', // document link chip — explicit hitSlop {12} gives a 56pt target
  'components/coown/CoOwnAssetDossier.tsx infoRow', // compact label:value link row inside the dossier sheet — hitSlop 12 gives a 44pt target
  'components/coown/CoOwnInstrumentCard.tsx title', // two-line title reservation — a text-slot floor, not a control box; minHeight must stay so >100% dynamic type can grow the row
  'components/coown/CoOwnDiscoveryCard.tsx title', // two-line title reservation — same text-slot rule as the instrument card
  // Named non-row/content-slot and compact-control exceptions already present
  // outside this worklist. They remain explicit so the ratchet counts only
  // unreviewed declarations; the ceiling stays 33.
  'components/agents/agentStudioStyles.ts input', // compact input content box; padding and the field wrapper provide the effective target
  'components/ai/AITrustSignal.tsx topRow', // signal metadata band, not a standalone control box
  'components/ai/AITrustSignal.tsx undoBtn', // compact inline undo action beside the signal, not a full settings row
  'components/auctionhome/FilterChipsBar.tsx filterChip', // compact filter chip
  'components/auctionhome/FilterChipsBar.tsx filterChipClear', // compact filter-chip clear action
  'components/chat/ChatComposerBar.tsx quickReplyChip', // compact quick-reply chip
  'components/chat/ChatComposerBar.tsx inputWrap', // composer field wrapper; content minimum is not the touch box
  'components/chat/ChatTopBar.tsx searchFieldWrap', // compact search-field wrapper
  'components/chat/DocumentReviewSheet.tsx header', // sheet header band; the close action owns its own target
  'components/chat/DocumentReviewSheet.tsx captionInput', // text input content minimum; field padding supplies the touch area
  'components/chat/EmojiReactionsBar.tsx chip', // compact reaction chip
  'components/chat/MarketplaceChatCard.tsx offerPass', // compact inline offer action group
  'components/chat/MarketplaceChatCard.tsx offerCounter', // compact inline offer action group
  'components/chat/MarketplaceChatCard.tsx offerAccept', // compact inline offer action group
  'components/chat/MarketplaceChatCard.tsx sharePrimaryBtn', // compact share action in a dense card footer
  'components/chat/MarketplaceChatCard.tsx shareSecondaryBtn', // compact share action in a dense card footer
  'components/chat/MessageBubble.tsx draftConfirmBadge', // inline draft badge, not a row control
  'components/chat/MessageBubble.tsx metaRow', // metadata line, not an interactive target
  'components/chat/MessageBubble.tsx reactionChip', // compact reaction chip
  'components/chat/MessagingSegmentRail.tsx tab', // segment rail tab — declared 36 pt until it was measured against the floor; now a 44 pt box inside a compact rail, so it stays below the 48 row box
  'components/chat/ScamWarningCard.tsx closeBtn', // compact close action inside an already padded warning card
  'components/chat/SuggestedRepliesBar.tsx pill', // compact suggested-reply pill
  'components/groupchatinfo/EditGroupMediaSection.tsx mediaIssueRow', // content row carrying an issue's text + its retry affordance — a metadata strip, not a standalone control box (reviewed 2026-12-05)
  'components/groupchatinfo/EditGroupMediaSection.tsx retryTarget', // compact retry action (56×44 drawn box) — action family, same grammar as CheckoutOrderError retryBtn (reviewed 2026-12-05)
  'creator/shared/EntryMediaLocalizationBanner.tsx action', // compact inline action inside the banner strip — same family as InboxBanners listingFilterShowAll (reviewed 2026-12-05)
  'components/chat/VoiceMessageRecorder.tsx recordingContainer', // recorder content container, not a standalone control
  'components/chat/VoiceMessageRecorder.tsx previewContainer', // recorder preview container, not a standalone control
  'components/checkout/CheckoutCapabilityError.tsx capabilityRetryBtn', // compact retry action inside an error banner
  'components/checkout/CheckoutDeliverySelector.tsx close', // compact close action inside the selector header
  'components/checkout/CheckoutDeliverySelector.tsx retry', // compact retry action inside the selector error state
  'components/checkout/CheckoutOrderError.tsx retryBtn', // compact retry action inside an error banner
  'components/ui/SaveToCollectionModal.tsx header', // modal header band; its action owns the target
  'components/commerce/CommerceRelatedRail.tsx cardTitle', // title reservation, not a control box
  'components/commerce/detail/CommerceDetailStateDock.tsx rowStacked', // compact stacked dock content; action buttons own their targets
  'components/commerce/detail/MakeOfferSheet.tsx chip', // compact offer chip
  'components/commerce/detail/SellerInfoCard.tsx stripRow', // seller metadata strip, not a standalone control
  'components/commerce/detail/SellerInfoCard.tsx followPill', // compact follow pill
  'components/coown/CoOwnInstrumentCard.tsx identityRow', // identity metadata row, not a standalone control
  'components/coown/CoOwnMarketControls.tsx sort', // compact market sort action
  'components/discovery/DiscoverySearchResultsView.tsx chip', // compact discovery chip
  'components/discovery/DiscoverySearchResultsView.tsx clearAll', // compact inline clear action
  'presentation/unifiedDiscoveryStyles.ts categoryPill', // compact category pill
  'components/filters/filterStyles.ts contextIdentity', // compact filter context identity strip
  'components/filters/filterStyles.ts presetChipWrap', // compact filter preset chip wrapper
  'components/filters/filterStyles.ts brandSearchClear', // compact search clear action
  'components/filters/filterStyles.ts seeAllBtn', // compact inline see-all action
  'components/home/HomeStoryRail.tsx posterCreatorOverlay', // overlay label slot, not a standalone control
  'components/inbox/InboxBanners.tsx listingFilterShowAll', // compact inline filter action
  // The inbox/notifications filter chrome, measured on a device and moved off
  // padding-derived height. All four declare the 44 floor (`Control.hit`) and
  // none of them is a row: they are pills inside a rail.
  'components/inbox/InboxFilters.tsx filterChip', // filter pill — 28.6 dp when its box was label + padding; now the chip family's 44 dp box
  'components/lookdetail/LookExploreFilterRail.tsx chip', // related-feed filter rep — same padding-derived defect class; 44 dp box replaces hitSlop={12}
  'components/lookdetail/LookExploreFilterRail.tsx resetChip', // "Reset <tag>" action in the filtered-empty state — same chip grammar, 44 dp box
  'components/notifications/NotificationFilterTabs.tsx filterTab', // primary filter pill — same padding-derived defect class, 44 dp box
  'components/orders/OrdersTabRail.tsx tab', // text tab in a rail — padding-derived (~34dp) until it declared the 44 floor; the rail owns the underline
  'components/RetryState.tsx retryBtn', // quiet recovery action in a full-screen state — a compact bordered button beside the message, not a settings row
  'creator/capture/CreatorCameraStyles.ts stagingDoneBtn', // commit action of the capture staging tray — takes the 44 floor instead of its old 36
  'creator/surfaces/CreatorPreviewOverlay.tsx publishBtnWrap', // the publish pill — 36 until it was measured against the floor; now 44 and growable
  // Creation-adjacent sheets: moodboard and look comments. All three are commit or
  // recovery actions inside a sheet body, so they carry the 44 floor, not a row box.
  'components/MoodboardCommentsSheet.tsx sendButton', // comment send pill — 40 until measured; now the 44 floor and growable
  'components/MoodboardVersionHistorySheet.tsx restoreButton', // version restore — 32 until measured; now the 44 floor and growable
  'components/MoodboardVersionHistorySheet.tsx retryButton', // history retry — 36 until measured; now the 44 floor and growable
  // Wave 87 (moodboard trash + look board picker): the same sheet-action
  // grammar as the version history's restore/retry — a commit or recovery
  // action inside a sheet body, so it carries the 44 floor, not a row box.
  'components/MoodboardTrashSheet.tsx restoreButton', // trash restore — the row's commit action, the version history's restore grammar
  'components/MoodboardTrashSheet.tsx retryButton', // trash load retry — quiet recovery action in the state block
  'components/look/LookSaveToBoardSheet.tsx retryButton', // picker load retry — quiet recovery action in the state block
  'components/notifications/SocialNotificationRow.tsx avatarWrap', // profile target around the 40 dp avatar — reached 56 only via hitSlop={8}; now a declared 44 dp box
  'components/commerce/CommerceMediaStage.tsx countBadge', // "1/8" photo-count pill over the media pager — the gallery's "see all N photos" entry; keeps its drawn pill size but declares a 44 dp target so the item page can open the full-screen gallery from the photo count
  'components/itemdetail/ItemDetailQuantitySelector.tsx valueBox', // the readout between two 44 dp stepper buttons — a display cell in a compact stepper, not a tappable row; the buttons beside it carry the targets
  'components/listing/ListingSellerRow.tsx messageBtn', // compact seller-row action beside the row target
  'components/live/SessionCards.tsx remindHit', // compact reminder action inside a dense card
  'components/livestream/LiveLotDock.tsx checkoutBtn', // compact dock action; the dock owns the larger target
  'components/look/LookCommentsSheet.tsx row', // comment content row, not a standalone control
  'components/look/LookCommentsSheet.tsx input', // text input content minimum; field padding supplies the touch area
  'components/moodboard/MoodboardSyncOverlay.tsx retryTarget', // compact retry action in an overlay banner
  'components/notifications/NotificationRowBase.tsx actionButton', // inline text action under the row body — Pinterest closeup_action_button_size = 44dp, the box named Control.hit; the row keeps its list silhouette
  'components/MoodboardCollaboratorSheet.tsx rolePill', // compact collaborator role pill
  'components/MoodboardCollaboratorSheet.tsx copyButton', // compact copy action beside collaborator metadata
  'components/MoodboardCommentsSheet.tsx input', // text input content minimum; field padding supplies the touch area
  'components/orders/OrderActionsSheet.tsx header', // sheet header band; actions own their targets
  'components/orders/OrdersFilterSheet.tsx header', // sheet header band; actions own their targets
  'components/orders/OrderTrackingTimeline.tsx connector', // timeline connector, not an interactive target
  'creator/publish/CreatorPublishStyles.ts cancelUploadBtn', // upload-cancel pill in the publish sheet — the 44 pt Control.hit box, the compact-action reference floor (Pinterest closeup_action_button_size); surfaced 2026-11-03 by the sell-flow work
  'creator/publish/CreatorPublishStyles.ts saveDraftLink', // draft-save link beside publish metadata — a 44 pt inline text action inside a sheet that owns its rows
  'creator/publish/CreatorPublishStyles.ts viewLink', // link-view action in the publish sheet — same inline-text family as saveDraftLink
  'components/profile/ProfileHero.tsx seamStat', // hero stat cell — declares its 44 pt box after the hitSlop-derived padding was closed under the touch-area gate (2026-11-03); the cell sits in a row that owns the line height
  'components/profile/MyProfileIdentityHero.tsx statLink', // the same shared profile-stat grammar as seamStat, declared box rather than slop
  'components/poster/PosterStickerLayer.tsx stickerInner', // sticker content wrapper; the outer sticker target owns interaction
  'components/ui/AppButton.tsx sizeSm', // the compact button variant at the published `ButtonGeometry.sm` (36) rung — a size variant of the shared button, not a row: full-width/row instances use the default size, and the compact variant is only placed inside chrome that already owns the row target
  // Shop-inventory controls and the profile list's clear action sit inside dense
  // rows that own no row box of their own. Each now DECLARES the 44pt inline floor
  // (`Control.hit`) instead of a bare 44 literal, so the token names them and the
  // register has to as well — otherwise the floor is borrowed without a reason.
  'components/userprofile/ShopInventoryControls.tsx input',
  'components/userprofile/ShopInventoryControls.tsx icon',
  'components/userprofile/ShopInventoryControls.tsx sort',
  'components/userprofile/UserProfileListStates.tsx clearSearch',
  // Inline legal link targets under the signup agreement checkbox. They are text
  // links in a sentence-sized block, not rows; each declares the 44pt inline floor
  // so the link is tappable on its own after the device finding that the links used
  // to steal the checkbox's tap.
  'screens/SignUpScreen.tsx termsLinkTarget',
  // Wave-36 (2026-11-04): the numeric-minHeight rename pass
  // (.flagship/nov03-rea/minheight-sweep-ledger.json) renamed four bare `44`
  // declarations to `Control.hit` — the value they already drew. Renaming
  // changes no pixel, but this gate names what each surface is, so these four
  // are named now that the token does. Each read in context first
  // (.flagship/nov03-rea/minheight-context.txt); each keeps the floor for the
  // family reason the register already states.
  'components/ui/BidSheet.tsx incrementChip', // bid-increment chips laid side-by-side in the ladder strip; each is flex:1 inside a lane that owns the line, and the chip family keeps the floor (same grammar as the registered togglePill/expiryChip)
  'components/ui/PreBidSheet.tsx incrementChip', // the same increment chips in the pre-bid sheet — same grammar
  'screens/OrderSupportScreen.tsx topicRow', // support-topic option row inside a details card: a compact option list under the sheet that owns the card; same grammar as the registered CoOwnAssetDossier infoRow / OrdersTabRail tab. Marked open debt: a device-measured pass may give this one the 48 row box; nothing in this wave claimed it did
  'screens/SyndicateHubScreen.tsx refreshRetry', // the refresh-failure band's retry action: a 44×44 square (minWidth==minHeight) beside the failure text — same grammar as the registered OfflineBanner retryBtn / SyncRetryBanner actionBtn
  // The two text reservations that controlGeometryContract's own register
  // carries with these same reasons. Naming them here too takes them out of
  // this gate's open count — they were already in it as bare `44` literals;
  // the rename left their values alone, and now both gates name what they are.
  'components/product/SizeGuideSheet.tsx tableRow', // size-guide table row: a text-line reservation inside a static table the sheet opens; the table is read, not tapped, and the sheet's controls name their own boxes
  'screens/SupportTicketDetailScreen.tsx timelineEntry', // ticket timeline entry: an information block that grows with its content, not a press target
  // 2026-11-10 (wave 17): two `Control.hit` declarations that appeared in the tree while this campaign
  // was running, each read in context before being named. Both declare a box instead of borrowing
  // hitSlop, which is the grammar this register exists for; naming them here is what keeps the floor
  // from being borrowed without a reason.
  'components/verification/KycFlowCard.tsx closeButton', // transparent 44×44 target (minWidth and minHeight both Control.hit) drawn around a 20pt `close` glyph, with accessibilityRole/label/hint on the Pressable: the hit area is separated from the visible shape exactly as the registered SyndicateHubScreen refreshRetry and OfflineBanner retryBtn do, and no visible container is added to earn it
  'components/support/SupportEvidenceFileList.tsx failedOverlay', // the retry target is the scrim over a 72pt failed-upload tile, not the glyph inside it; the comment at that style states the floor is declared so the tap box is provably ≥44 without hitSlop reaching into the neighbouring tile. Same grammar as the registered overlay surfaces: the drawn surface is already larger than the glyph it carries
  // 2026-11-27 (publish surface): the help row on ListingSuccessScreen.
  'screens/ListingSuccessScreen.tsx supportLink', // a text-and-glyph row whose press target is 44pt while nothing is drawn around it: opacity is the only press state, which is the shape §4 prescribes for utility controls and §13 requires for targets. The box is named at the floor instead of borrowed through hitSlop, the same grammar as the KycFlowCard close button above it
  // (2026-11-27, group chat): `screens/GroupChatScreen.tsx permissionRetry` was registered here for
  // the retry action inside the group send-permission notice. That surface was retired the same day —
  // a group thread is opened on screens/ChatScreen.tsx, whose notice is the composer's own
  // blockedNotice, which already names its box. The entry goes with the file rather than staying as
  // a name for nothing.)
  // 2026-12-09: the seller-standards explain close action. controlGeometryContract
  // flagged its bare `minHeight: 44`; tokenized to Control.hit (the value it already
  // drew — no pixel changes) and named here so the floor is declared, not borrowed.
  // It is a compact close action under the explanation body, not a full-width row.
  'components/commerce/detail/SellerStandardsBadges.tsx explainClose', // seller-standards explainer close action — compact 44pt inline control under the fact row, the row above owns the line height
  // 2026-12-09: the auto-caption transcript-segment input (milestone 11). A single-line
  // text input in the captions sheet's review list; same compact-input grammar as the
  // registered LookCommentsSheet/MoodboardCommentsSheet inputs — the field padding
  // supplies the touch area, the 44 floor is the declared minimum, not a row box.
  'creator/poster/sheetStack/CaptionsSheet.tsx autoEditInput', // auto-caption segment text input — compact inline field, not a full-width row
  // 2026-12-13: the profile wardrobe storefront's utility rail links. The
  // rail receded to a quiet text row (b746d468); each link declares the 44pt
  // inline-control floor as its own box so the quiet text never becomes a
  // sub-target — the same closure ProfileHero's seam stats use. The row adds
  // no chrome; the links are inline text controls, not full-width rows.
  'components/profile/ProfileUtilityRail.tsx link', // profile utility-rail text link — compact 44pt inline control in a quiet text row
  // 2026-12-17 (livestream item 6 — the host's mid-stream lot queue): three
  // compact controls over the locked lot engine, each read in context before
  // being named. The queue sheet's Feature action sits in the seller's 52pt
  // selection rows beside the lot's status line; its picker back button is a
  // transparent square target around a glyph; the lot panel's queue footer
  // targets are quiet text controls on the panel's own canvas. None draws a
  // container — the floor is declared, not borrowed, in the families above.
  'components/livestream/LiveSellerQueueSheet.tsx featureBtn', // feature (pin) text action in a queue row — compact inline control beside the lot's status line, the row owns the line height
  'components/livestream/LiveSellerQueueSheet.tsx backBtn', // transparent 44×44 back target around a 16pt glyph in the picker header — hit area separated from the visible shape, the KycFlowCard close-button grammar
  'components/livestream/liveSellerStyles.ts queueFooterTarget', // the lot panel's queue footer — count and add are quiet inline text controls on the panel canvas, not full-width rows
  // 2026-12-17 (looks department — the saved-looks read-back): the section's
  // failed-read retry is a quiet inline text action beside the error line in
  // the Closet's Saved-tab chrome — the ProfileUtilityRail link closure, not
  // a full-width row. The floor is declared, not borrowed.
  'components/closet/ClosetSavedLooksSection.tsx retryBtn', // saved-looks error-row retry — compact 44pt inline text control beside the error line, the row owns the line height
  // 2026-12-17 (looks department — the explore destination's entry point):
  // the home looks rail's "see all" is a quiet inline text verb on the rail
  // header, right of the section label — the ProfileUtilityRail link closure,
  // not a full-width row. The floor is declared, not borrowed.
  'components/home/HomeLookBreak.tsx seeAllTarget', // looks-rail see-all verb — compact 44pt inline text control in the rail header, the label row owns the line height
  // 2026-12-19 (livestream item 8 — persisted session summaries): the setup
  // header's past-shows action and the history sheet's failed-read retry, each
  // read in context before being named. The header action is a transparent
  // 44pt text target beside the console header (hit area is not a visible
  // shape — no pill, no fill); the sheet retry is the bid ledger's quiet
  // state-row text action. Neither draws a container — the floor is declared,
  // not borrowed, in the families above.
  'components/livestream/liveSellerStyles.ts pastShowsHit', // past-shows header action — transparent 44pt inline text target in the setup console header, the header owns the line height
  'components/livestream/liveSellerStyles.ts pastShowsRetry', // past-shows sheet retry — quiet inline text action in the state block, the sheet's canvas owns the row
  // 2026-12-20 (tax-statement wave): the tax-year picker chips on the two
  // annual-statement surfaces. The chip family's visible box (Control.chrome),
  // the same grammar the filter-chip rail declares — a compact selection chip
  // in a horizontal rail, not a row; the rail's own spacing owns the rhythm.
  'screens/CoOwnStatementsScreen.tsx yearChip', // co-own statement year picker — compact selection chip in the years-with-activity rail
  'screens/SellerTaxStatementScreen.tsx yearChip', // commerce tax statement year picker — same compact chip family, same rail grammar
  // 2026-12-25 (visual-grammar round — coupon sections + timeline furniture):
  // read in context before being named. The two removeTargets are 44×44 square
  // icon controls (minWidth==minHeight) tucked into a coupon row — the square
  // family keeps the floor (ItemDetailPriceMarket alertRetry grammar). The
  // rowAction is a compact inline text verb inside the coupon row — the
  // NotificationRowBase actionButton / ListingSellerRow messageBtn closure.
  // The discountPill is a compact pill on the chrome rung — the chip family.
  // The actionsRow is a container whose buttons own their targets; the
  // sellerRow is a text-slot reservation; the two timelineLines/connectors are
  // hairline vertical connectors, not interactive targets (OrderTrackingTimeline
  // connector grammar). None draws a row box; the floor is declared, not borrowed.
  'components/checkout/CheckoutCouponSection.tsx removeTarget', // 44×44 square remove icon in the applied-coupon row — square-icon family keeps the floor
  'components/promotions/SellerCouponsSection.tsx removeTarget', // 44×44 square remove icon in the coupon row — same square-icon family
  'components/promotions/SellerCouponsSection.tsx rowAction', // compact inline text action inside the coupon row — the actionButton/messageBtn closure, the row owns the line height
  'components/promotions/SellerCouponsSection.tsx discountPill', // compact discount pill on the chrome rung — the chip family's visible box
  'components/promotions/SellerPromotionsPanel.tsx actionsRow', // container row — the actions inside own their targets, the row owns no box
  'components/sell/ListingPreviewCard.tsx sellerRow', // text-slot reservation for the avatar+name row — not a control box; minHeight must stay
  'screens/SupportCaseDetailScreen.tsx timelineLine', // hairline vertical timeline connector — not an interactive target
  'screens/SupportTicketDetailScreen.tsx timelineConnector', // hairline vertical timeline connector — same furniture grammar
  'screens/VerificationStatusScreen.tsx timelineConnector', // hairline vertical timeline connector — same furniture grammar
 ].map((entry) => {
  const [file, styleKey] = entry.split(' ');
  return { file: file.replace(/^components\/screens\//, 'screens/'), styleKey };
});

const isRegistered = (decl: Decl) =>
  FLOOR_REGISTER.some((r) => decl.file.endsWith(r.file) && decl.styleKey === r.styleKey);

describe('a control names the box it declares, at the size the references declare', () => {
  it('the row box is the value the references publish, and it is the target the theme already set', () => {
    expect(Control.row).toBe(48);
    // The theme already called 48 the preferred target. A row that draws 44 was
    // drawing below its own published target.
    expect(Control.row).toBe(IconHitTarget.preferred);
    expect(Control.hit).toBe(IconHitTarget.min);
  });

  it('a row no longer borrows the floor for its box', () => {
    const borrowed = vertical
      .filter((d) => /\bControl\.hit\b/.test(d.expr))
      .filter((d) => d.attr === 'minHeight')
      .filter((d) => !isRegistered(d))
      .map((d) => `${d.file}:${d.line} ${d.styleKey} minHeight: ${d.expr}`);
    expect(borrowed).toEqual([]);
  });

  it('a component does not default its own box to the floor', () => {
    const defaults: string[] = [];
    for (const file of walk(SRC)) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/\bminHeight\s*=\s*Control\.hit\b/g)) {
        defaults.push(`${path.relative(SRC, file)}:${text.slice(0, m.index).split(/\r?\n/).length}`);
      }
    }
    expect(defaults).toEqual([]);
  });

  it('every exception to the row box is a named surface with a reason, not a number class', () => {
    const open = vertical
      .filter((d) => d.value < Control.row)
      .filter((d) => !isRegistered(d))
      // A height that is a *skeleton* or a glyph is not a control box; only a
      // minHeight claims to be one.
      .filter((d) => d.attr === 'minHeight')
      .map((d) => `${d.file}:${d.line} ${d.styleKey} minHeight: ${d.expr} = ${d.value}`);
    // Printed before the assertion, not after it. A red ratchet that fails first
    // and describes itself second leaves the next person with a number and no
    // list, which is how a 118-deep queue stays 118 deep.
    console.log('[control box] declared minHeight below the 48pt row box:', open.length, '\n  ' + open.join('\n  '));
    // Recorded, not excused: each of these is a control that draws below the box
    // the references draw. They are closed one surface at a time.
    expect(open.length).toBeLessThanOrEqual(OPEN_BELOW_ROW.ceiling);
    if (open.length !== OPEN_BELOW_ROW.measured) {
      // Printed rather than hidden: a ratchet is only useful if the next person can
      // see whether the number moved, and in which direction.
      console.log('[control box] measured moved from', OPEN_BELOW_ROW.measured, 'to', open.length);
    }
  });

  it('the floor is still the floor, and it has not drifted', () => {
    expect(IconHitTarget.preferred).toBe(48);
    expect(IconHitTarget.min).toBe(44);
  });
});

/**
 * Measured by this file's own reader. Trajectory: 33 when the gate was
 * written; 153 when re-measured (.flagship/w101/vitest-row2.log — component
 * lanes added sub-48 minHeight declarations faster than the register named
 * them); 135 after the compact-control floor keepers were named in
 * FLOOR_REGISTER. `ceiling` may only go down — the gate stays red until the
 * 2026-10-26: 33 after the creation-department declarations in this worklist
 * were closed or registered and 61 named non-row/compact exceptions were
 * added. Remaining declarations are closed one surface at a time; `measured` is what it
 * reads now, so a change in the reader itself cannot quietly move the bar.
 *
 * 2026-11-01: 32. `RetryState.retryBtn` declared the 44 floor and was registered by
 * name, which took one surface out of the open list - so the ceiling follows it
 * down. A ratchet that only ever holds its number is a ratchet with slack in it.
 *
 * 2026-11-04 (wave-36): 28 -> 22. The numeric-minHeight rename pass moved 75
 * bare literals to the Control token each already equalled - `44` to
 * `Control.hit`, `48` to `Control.row`, `36` to `Control.chrome`, `32` to
 * `Control.chromeCompact` (values unchanged;
 * .flagship/nov03-rea/minheight-sweep-ledger.json). Four of those surfaces
 * were unregistered here and the renamed `Control.hit` expressions surfaced in
 * the "a row no longer borrows the floor" assertion - exactly what that gate
 * is for: the token now names what the literal hid. Each was read in context
 * (.flagship/nov03-rea/minheight-context.txt), each keeps the floor for a
 * family the register already states (chips, banner retry actions), and one -
 * OrderSupportScreen topicRow - is registered as compact-list grammar with the
 * 48 row box explicitly kept as open debt for a device-measured pass. The two
 * text reservations (SizeGuideSheet tableRow, SupportTicketDetailScreen
 * timelineEntry) are named here and in controlGeometryContract with the same
 * reasons. Registration names existing decisions; none of these six changed a
 * rendered pixel.
 *
 * 2026-11-17 (wave 59 tail): 22 -> 21. Three declarations that read as open
 * were named instead: the two camera-sheet `chip` styles had stale register
 * paths after the files moved creator/camera/ -> creator/capture/camera/
 * (the register entries already existed with their reasons; only the paths
 * were wrong), and ItemDetailPriceMarket alertRetry — a 44×44 square retry
 * in an alert band — joined the banner-retry family the register already
 * names. No rendered pixel changed.
 */
const OPEN_BELOW_ROW = { measured: 21, ceiling: 21 };
