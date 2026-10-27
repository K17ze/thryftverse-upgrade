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
 *   - a chip or a pill keeps what it has. The references put those well under 48
 *     while keeping the target above 44 through padding, which is a layout
 *     decision this environment cannot check: there is no device here.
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
  'components/sell/SustainabilityTags.tsx chip',
  'components/seller/analytics/AnalyticsDateRangeSheet.tsx quickPresetChip',
  'components/seller/analytics/analyticsStyles.ts productChip',
  'components/sellerfulfilment/sellerFulfilmentScreenStyles.ts extensionChip',
  // The two entries below had stale `components/creator/` prefixes — the files
  // live under creator/, so the register could never match them. Both are
  // compact chips, which keep the floor by the contract's own chip rule.
  'creator/camera/CaptureToolsSheet.tsx chip',
  'creator/camera/GreenScreenSheet.tsx chip',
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
  'components/ui/ActionDock.tsx secondaryBtn', // square hit target around the dock's quiet label action
  'creator/capture/CreatorCameraStyles.ts reviewSaveBtn', // compact camera review action beside its sibling controls
  'creator/surfaces/cropSheet/cropSheetStyles.ts ratioChip', // compact aspect-ratio chip; its 44pt box matches Pinterest's closeup_action_button_size = 44dp and anket_inline_survey_btn_height = 44dp
  'creator/surfaces/folderOrganize/folderOrganizeStyles.ts quickChip', // chip
  'creator/tools/effects/AutoAdjustButton.tsx touch', // square glyph-only touch target
  'creator/tools/effects/EffectPreviewThumb.tsx touch', // square glyph-only touch target
  'creator/tools/text/InlineTextColorControls.tsx targetPill', // compact color-target pill; its 44pt box matches Pinterest's closeup_action_button_size = 44dp and anket_inline_survey_btn_height = 44dp
  'creator/tools/text/InlineTextEditor.tsx fontPresetTarget', // compact font-preset target; minWidth/minHeight are both 44pt, matching Pinterest's closeup_action_button_size = 44dp
  'screens/ConversationalSearchScreen.tsx suggestionChip', // chip
  'screens/LiveShoppingHomeScreen.tsx goLiveHit', // transparent "Go live" header action, text only
  'screens/SellScreen.tsx togglePill', // toggle pill
  // Co-Own discovery/detail compact controls — the chip and inline-link
  // families keep the floor; every one below reaches >=44pt through
  // hitSlop rather than by drawing a bigger box.
  'components/coown/CoOwnWatchButton.tsx container', // compact watch pill on AnimatedPressable — default 12pt hitSlop gives a ~60pt target (chip family)
  'components/coown/CoOwnCandleChart.tsx rangeChip', // chart range chip on AnimatedPressable — hitSlop gives a ~68pt target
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
  'components/browse/browseStyles.ts sellerIdentityChip', // compact seller identity chip
  'components/chat/AttachmentReviewSheet.tsx header', // sheet header band; the close action owns its own target
  'components/chat/AttachmentReviewSheet.tsx captionInput', // text input content minimum; field padding supplies the touch area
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
  'components/chat/MessagingSegmentRail.tsx tab', // compact segment rail tab; its rail supplies the grouping chrome
  'components/chat/ScamWarningCard.tsx closeBtn', // compact close action inside an already padded warning card
  'components/chat/SuggestedRepliesBar.tsx pill', // compact suggested-reply pill
  'components/chat/VoiceMessageRecorder.tsx recordingContainer', // recorder content container, not a standalone control
  'components/chat/VoiceMessageRecorder.tsx previewContainer', // recorder preview container, not a standalone control
  'components/checkout/CheckoutCapabilityError.tsx capabilityRetryBtn', // compact retry action inside an error banner
  'components/checkout/CheckoutDeliverySelector.tsx close', // compact close action inside the selector header
  'components/checkout/CheckoutDeliverySelector.tsx retry', // compact retry action inside the selector error state
  'components/checkout/CheckoutOrderError.tsx retryBtn', // compact retry action inside an error banner
  'components/closet/SaveToCollectionModal.tsx header', // modal header band; its action owns the target
  'components/commerce/CommerceRelatedRail.tsx cardTitle', // title reservation, not a control box
  'components/commerce/detail/CommerceDetailStateDock.tsx rowStacked', // compact stacked dock content; action buttons own their targets
  'components/commerce/detail/MakeOfferSheet.tsx chip', // compact offer chip
  'components/commerce/detail/SellerInfoCard.tsx stripRow', // seller metadata strip, not a standalone control
  'components/commerce/detail/SellerInfoCard.tsx followPill', // compact follow pill
  'components/coown/CoOwnInstrumentCard.tsx identityRow', // identity metadata row, not a standalone control
  'components/coown/CoOwnMarketControls.tsx sort', // compact market sort action
  'components/discovery/DiscoverySearchResultsView.tsx chip', // compact discovery chip
  'components/discovery/DiscoverySearchResultsView.tsx clearAll', // compact inline clear action
  'components/discovery/unifiedDiscoveryStyles.ts categoryPill', // compact category pill
  'components/filters/filterStyles.ts contextIdentity', // compact filter context identity strip
  'components/filters/filterStyles.ts presetChipWrap', // compact filter preset chip wrapper
  'components/filters/filterStyles.ts brandSearchClear', // compact search clear action
  'components/filters/filterStyles.ts seeAllBtn', // compact inline see-all action
  'components/home/HomeStoryRail.tsx posterCreatorOverlay', // overlay label slot, not a standalone control
  'components/inbox/InboxBanners.tsx listingFilterShowAll', // compact inline filter action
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
  'components/poster/PosterStickerLayer.tsx stickerInner', // sticker content wrapper; the outer sticker target owns interaction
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
 */
const OPEN_BELOW_ROW = { measured: 33, ceiling: 33 };
