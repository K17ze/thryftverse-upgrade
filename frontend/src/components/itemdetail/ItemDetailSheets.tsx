import { SellerPolicyDisclosure } from '../commerce/detail/SellerPolicyDisclosure';
import React from 'react';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { AnimatedPressable } from '../AnimatedPressable';
import type { Listing } from '../../services/listingsApi';
import { SaveToCollectionModal } from '../ui/SaveToCollectionModal';
import { ShareSheet } from '../ShareSheet';
import { ShareCard, buildListingShareUrl } from '../share';
import { ForwardSheet } from '../chat/ForwardSheet';
import { sendListingShareMessage } from '../../services/chatApi';
import { useStore } from '../../store/useStore';
import { useToast } from '../../context/ToastContext';
import { useSignupWall } from '../../hooks/useSignupWall';
import { BottomSheet } from '../BottomSheet';
import { FullscreenMediaViewer, SizeGuideSheet, ListingQA } from '../product';
import {
  CommerceDetailMetricRow,
  MakeOfferSheet,
  type MakeOfferSheetProps,
} from '../commerce/detail';
import { ShippingReturnsInfo } from '../commerce/detail/ShippingReturnsInfo';
import type { ListingCommerceContext, ProductMediaItem } from '../../platform/product';
import type { ItemDetailMediaResult } from '../../hooks/itemDetail/useItemDetailMedia';
import type {
  ItemDetailOverlayVisibility,
  ItemDetailOverlayControls,
} from '../../hooks/itemDetail/useItemDetailOverlays';
import { Control, FontFamily, HitSlop, IconGrammar, Radius, Space } from '../../theme/designTokens';
import { SheetChrome } from '../../theme/sheetChrome';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { DEFAULT_CURRENCY_CODE } from '../../constants/currencies';
import type { useFormattedPrice } from '../../hooks/useFormattedPrice';
import type { ItemDetailConditionMeta } from '../../hooks/itemDetail/itemDetailDerived';
import { resolveListingPurchaseTerms } from '../../platform/product/listingPurchaseTerms';

type FormatFromFiat = ReturnType<typeof useFormattedPrice>['formatFromFiat'];

export interface ItemDetailSheetsProps {
  /** The resolved listing (non-null — sheets only render with an item). */
  item: Listing;
  displayTitle: string;
  formattedPrice: string;
  hasPrice: boolean;
  commerce: ListingCommerceContext;
  formattedProtectionTotal: string | null;
  /** Buyer's chosen quantity (screen-owned, clamped to availability). The
   *  server quote is per-unit, so a multi-unit selection states the quantity
   *  and qualifies the money rows as per-item — the order total stays
   *  checkout's fact to confirm. Defaults to 1. */
  selectedQuantity?: number;
  conditionMeta: ItemDetailConditionMeta | null;
  isFav: boolean;
  /** item.seller?.id === currentUser?.id — forwarded for ListingQA. */
  isSeller: boolean;
  /** currentUser?.username ?? 'You' — forwarded for ListingQA. */
  currentUserName: string;
  /** Viewer blocked this seller — forwarded to ListingQA so the public
   *  ask composer is replaced by an honest capability note while READ
   *  access to existing Q&A is preserved (S20-06). */
  isSellerBlocked: boolean;
  formatFromFiat: FormatFromFiat;

  /** Canonical PDP media — the same ProductMediaItem[] the hero stage
   *  renders (kind, focal point, poster, blurhash/LQIP, derivatives),
   *  forwarded verbatim to the fullscreen viewer. */
  mediaItems: ProductMediaItem[];
  /** Media-stage state — owns the fullscreen viewer index/visibility. */
  media: ItemDetailMediaResult;
  /** Screen-owned overlay visibility + dismissers. */
  visibility: ItemDetailOverlayVisibility;
  dismiss: ItemDetailOverlayControls;

  /** Share sheet (visibility owned by the actions hook). */
  shareVisible: boolean;
  onShareDismiss: () => void;
  /** Overflow actions — each row dismisses the sheet, then dispatches. */
  onShare: () => void;
  onToggleFav: () => void;
  /** Supplied only when the displayed media has a still image/poster the
   *  backend can score — otherwise the row is omitted entirely rather
   *  than disabled. */
  onSearchImage?: () => void;
  onReport: () => void;
  /** Make-offer completion payload handler (toast + optional Chat nav). */
  onOfferSent: MakeOfferSheetProps['onSent'];
  canSubmitOffer?: boolean;
}

/**
 * Every sheet/modal for the item detail screen — rendered outside the
 * a11y-hidden content wrap so TalkBack can reach the sheet while the
 * content behind it is hidden (audit M2). Mount order matches the
 * original screen: fullscreen viewer, collection modal, share, size
 * guide, purchase details, Q&A, overflow, make offer, condition info.
 */
export function ItemDetailSheets({
  item,
  displayTitle,
  formattedPrice,
  hasPrice,
  commerce,
  formattedProtectionTotal,
  selectedQuantity,
  conditionMeta,
  isFav,
  isSeller,
  currentUserName,
  isSellerBlocked,
  formatFromFiat,
  mediaItems,
  media,
  visibility,
  dismiss,
  shareVisible,
  onShareDismiss,
  onShare,
  onToggleFav,
  onSearchImage,
  onReport,
  onOfferSent,
  canSubmitOffer,
}: ItemDetailSheetsProps) {
  const { colors } = useAppTheme();
  const { t: translate } = useAppTranslation('listing');
  const { show } = useToast();
  const { requireAuth } = useSignupWall();
  const conversations = useStore((s) => s.conversations);
  const currentUserId = useStore((s) => s.currentUser?.id);
  const [chatPickerVisible, setChatPickerVisible] = React.useState(false);

  // The purchase sheet quotes per-unit money: the detail endpoint takes no
  // quantity, so the item price, protection fee and estimated total are
  // per-item facts. A multi-unit selection states the quantity and qualifies
  // each money row instead of letting a per-unit estimate read as the order
  // total. Nothing is multiplied client-side — checkout confirms the total.
  const quantity =
    selectedQuantity != null && Number.isFinite(selectedQuantity)
      ? Math.max(1, Math.floor(selectedQuantity))
      : 1;
  const multiUnit = quantity > 1;
  const terms = resolveListingPurchaseTerms(commerce);
  const perItem = multiUnit ? translate('detail.buying.perItem') : undefined;
  const estimateQualifier = [
    perItem,
    terms.sellerCoversPostage ? null : translate('detail.sheets.exclShipping'),
  ].filter(Boolean).join(' · ');

  const handleSendToChat = React.useCallback(async (conversationId: string) => {
    setChatPickerVisible(false);
    onShareDismiss();
    try {
      await sendListingShareMessage(conversationId, {
        id: item.id,
        title: item.title ?? displayTitle,
      }, currentUserId);
      show(translate('detail.sheets.sentToChat'), 'success');
    } catch {
      show(translate('detail.sheets.sendToChatFailed'), 'error');
    }
  }, [item, displayTitle, currentUserId, show, onShareDismiss, translate]);

  return (
    <>
      <FullscreenMediaViewer
        media={mediaItems}
        initialIndex={media.activeIndex}
        visible={media.isViewerVisible}
        onActiveIndexChange={media.setActiveIndex}
        onClose={media.closeViewer}
      />

      <SaveToCollectionModal
        visible={visibility.collection}
        itemId={item.id}
        itemPreview={{ title: displayTitle, imageUri: item.images?.[0], brand: item.brand ?? undefined }}
        onClose={dismiss.collection}
      />

      <ShareSheet
        visible={shareVisible}
        onDismiss={onShareDismiss}
        url={buildListingShareUrl(item.id)}
        title={displayTitle}
        subtitle={item.brand ? `${item.brand} · ${formattedPrice}` : formattedPrice}
        imageUri={item.images?.[0]}
        contentType="listing"
        contentId={item.id}
        preview={
          <ShareCard
            variant="listing"
            title={displayTitle}
            imageUri={item.images?.[0]}
            formattedPrice={hasPrice ? formattedPrice : undefined}
            brand={item.brand}
            sellerUsername={item.seller?.username}
            url={buildListingShareUrl(item.id)}
          />
        }
        onSendToChat={() => {
          if (!requireAuth('message_seller')) return;
          setChatPickerVisible(true);
        }}
      />

      {/* Send-to-chat people picker — reuses the forward sheet. */}
      <ForwardSheet
        visible={chatPickerVisible}
        conversations={conversations}
        onForward={(id) => { void handleSendToChat(id); }}
        onClose={() => setChatPickerVisible(false)}
      />

      <SizeGuideSheet
        visible={visibility.sizeGuide}
        category={item.category}
        brand={item.brand}
        currentSize={item.size}
        onClose={dismiss.sizeGuide}
      />

      <BottomSheet
        visible={visibility.purchaseDetails}
        onDismiss={dismiss.purchaseDetails}
        snapPoint={0.72}
        variant="transaction"
        header={(
          <View style={[styles.purchaseSheetHeader, { borderBottomColor: colors.borderSubtle }]}>
            <Text style={[styles.purchaseSheetTitle, { color: colors.textPrimary }]}
              accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
              {translate('detail.sheets.purchaseTitle')}
            </Text>
            <AnimatedPressable
              onPress={dismiss.purchaseDetails}
              style={styles.sheetCloseTarget}
              scaleValue={0.98}
              hapticFeedback="light"
              hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
              accessibilityLabel={translate('detail.sheets.purchaseCloseA11y')}
              accessibilityRole="button"
            >
              <AppIcon name="close" size={IconGrammar.standard} color="textSecondary" decorative />
            </AnimatedPressable>
          </View>
        )}
      >
        <View style={styles.purchaseSheetBody}>
          {formattedProtectionTotal ? (
            <View style={[styles.purchaseEstimate, { borderBottomColor: colors.borderSubtle }]}>
              <Text style={[styles.purchaseEstimateLabel, { color: colors.textSecondary }]}>{translate('detail.sheets.estimatedTotal')}</Text>
              <Text style={[styles.purchaseEstimateValue, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                {formattedProtectionTotal}
              </Text>
              {estimateQualifier ? (
                <Text style={[styles.purchasePolicyText, { color: colors.textSecondary }]}>{estimateQualifier}</Text>
              ) : null}
            </View>
          ) : null}
          {multiUnit ? (
            <CommerceDetailMetricRow
              label={translate('detail.quantity.label')}
              value={String(quantity)}
            />
          ) : null}
          {hasPrice ? (
            <CommerceDetailMetricRow
              label={translate('detail.sheets.itemPrice')}
              value={formattedPrice}
              subLabel={perItem}
            />
          ) : null}
          {terms.buyerProtectionFee != null ? (
            <CommerceDetailMetricRow
              label={translate('detail.sheets.buyerProtectionFee')}
              value={formatFromFiat(terms.buyerProtectionFee, DEFAULT_CURRENCY_CODE, { displayMode: 'fiat' })}
              subLabel={perItem}
            />
          ) : null}
          {commerce.protectionPolicy ? (
            <View style={[styles.purchaseProtection, { borderTopColor: colors.borderSubtle }]}>
              <Text style={[styles.purchaseProtectionHeading, { color: colors.textPrimary }]} accessibilityRole="header">
                {commerce.protectionPolicy.available
                  ? commerce.protectionPolicy.label || translate('detail.sheets.buyerProtection')
                  : translate('detail.buying.protectionUnavailable')}
              </Text>
              {commerce.protectionPolicy.summary?.trim() ? (
                <Text style={[styles.purchasePolicyText, { color: colors.textSecondary }]}>
                  {commerce.protectionPolicy.summary}
                </Text>
              ) : null}
            </View>
          ) : null}
          <ShippingReturnsInfo commerce={commerce} presentation="sheet" />
          <SellerPolicyDisclosure key={item.id} policies={commerce.sellerPolicies} initiallyExpanded />
          {commerce.authenticity && commerce.authenticity.status !== 'not_offered' && (
            <CommerceDetailMetricRow
              label={translate('detail.sheets.authenticity')}
              value={
                commerce.authenticity.label
                  ?? (commerce.authenticity.status === 'verified'
                    ? translate('detail.sheets.verified')
                    : commerce.authenticity.status === 'in_progress'
                      ? translate('detail.sheets.verificationInProgress')
                      : translate('detail.sheets.eligible'))
              }
            />
          )}
        </View>
      </BottomSheet>

      <BottomSheet
        visible={visibility.qa}
        onDismiss={dismiss.qa}
        snapPoint={0.7}
      >
        <View style={[styles.qaSheetHeader, { borderBottomColor: colors.borderSubtle }]}>
          <Text style={[styles.qaSheetTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
            {translate('detail.sheets.qaTitle')}
          </Text>
          <AnimatedPressable
            onPress={dismiss.qa}
            style={styles.sheetCloseTarget}
            scaleValue={0.98}
            hapticFeedback="light"
            accessibilityLabel={translate('detail.sheets.qaCloseA11y')}
            accessibilityRole="button"
          >
            <AppIcon name="close" size={IconGrammar.standard} color="textSecondary" decorative />
          </AnimatedPressable>
        </View>
        <ListingQA
          listingId={item.id}
          currentUserName={currentUserName}
          isSeller={isSeller}
          isSellerBlocked={isSellerBlocked}
        />
      </BottomSheet>

      {/* Overflow sheet — lower-frequency hero actions (Fav, Report). */}
      <BottomSheet
        visible={visibility.overflow}
        onDismiss={dismiss.overflow}
        snapPoint={0.4}
      >
        <View style={[styles.overflowHeader, { borderColor: colors.border }]}>
          <Text style={[styles.overflowTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{translate('detail.sheets.moreActions')}</Text>
        </View>
        {/* Long-press media parity — the same entry the overflow's media
            long-press opens. Seeds VisualSearch with the displayed photo
            (poster frame for video pages). */}
        {onSearchImage ? (
          <AnimatedPressable
            style={styles.overflowRow}
            scaleValue={0.98}
            hapticFeedback="light"
            onPress={() => {
              dismiss.overflow();
              onSearchImage();
            }}
            accessibilityRole="button"
            accessibilityLabel={translate('detail.sheets.searchImageA11y', { title: displayTitle })}
            accessibilityHint={translate('detail.sheets.searchImageHint')}
          >
            <AppIcon name="images-outline" size={IconSize.md} color="textPrimary" decorative />
            <Text style={[styles.overflowRowText, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{translate('detail.sheets.searchImage')}</Text>
          </AnimatedPressable>
        ) : null}
        <AnimatedPressable
          style={styles.overflowRow}
          scaleValue={0.98}
          hapticFeedback="light"
          onPress={() => {
            dismiss.overflow();
            onShare();
          }}
          accessibilityRole="button"
          accessibilityLabel={translate('detail.shareListing')}
        >
          <AppIcon name="share-outline" size={IconSize.md} color="textPrimary" decorative />
          <Text style={[styles.overflowRowText, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{translate('detail.shareListing')}</Text>
        </AnimatedPressable>
        <AnimatedPressable
          style={styles.overflowRow}
          scaleValue={0.98}
          hapticFeedback="light"
          onPress={() => {
            dismiss.overflow();
            onToggleFav();
          }}
          accessibilityRole="button"
          accessibilityState={{ selected: isFav }}
          accessibilityLabel={isFav ? translate('detail.sheets.removeFromSaved') : translate('detail.sheets.addToSaved')}
        >
          <AppIcon name="heart" focused={isFav} size={IconSize.md} color={isFav ? 'dangerText' : 'textPrimary'} decorative />
          <Text style={[styles.overflowRowText, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {isFav ? translate('detail.sheets.removeFromSaved') : translate('detail.sheets.addToSaved')}
          </Text>
        </AnimatedPressable>
        <AnimatedPressable
          style={styles.overflowRow}
          scaleValue={0.98}
          hapticFeedback="light"
          onPress={() => {
            dismiss.overflow();
            onReport();
          }}
          accessibilityRole="button"
          accessibilityLabel={translate('detail.sheets.reportListingA11y')}
        >
          <AppIcon name="flag-outline" size={IconSize.md} color="textSecondary" decorative />
          <Text style={[styles.overflowRowText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{translate('detail.sheets.reportListing')}</Text>
        </AnimatedPressable>
      </BottomSheet>

      <MakeOfferSheet
        visible={visibility.makeOffer}
        canSubmitOffer={canSubmitOffer}
        onDismiss={dismiss.makeOffer}
        listing={item ? {
          id: item.id,
          title: displayTitle,
          price: item.price ?? 0,
          image: item.images?.[0],
          offerFloorGbp: item.offerFloorGbp ?? null,
          shippingPayer: commerce.shippingPayer ?? null,
          shippingMethod: commerce.shippingMethod ?? null,
        } : null}
        sellerId={item?.sellerId ?? item?.seller?.id ?? null}
        onSent={onOfferSent}
      />

      <BottomSheet
        visible={visibility.conditionInfo}
        onDismiss={dismiss.conditionInfo}
        snapPoint={0.42}
      >
        <View style={styles.conditionSheetWrap}>
          <View style={styles.conditionSheetHeader}>
            <Text style={[styles.conditionSheetTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
              {translate('detail.itemCondition')}
            </Text>
            <AnimatedPressable
              onPress={dismiss.conditionInfo}
              style={styles.sheetCloseTarget}
              scaleValue={0.98}
              hapticFeedback="light"
              accessibilityLabel={translate('detail.sheets.conditionCloseA11y')}
              accessibilityRole="button"
            >
              <AppIcon name="close" size={IconGrammar.standard} color="textSecondary" decorative />
            </AnimatedPressable>
          </View>
          <View style={styles.conditionSheetBody}>
            {/* Grade echo — flat dot + name, matching the condition
                evidence block in "Item details". One primitive for the
                same fact; a tinted badge would be a second grammar. */}
            <View style={styles.conditionSheetGrade}>
              <View style={[styles.conditionDot, { backgroundColor: conditionMeta?.color ?? colors.textMuted }]} />
              <Text style={[styles.conditionSheetGradeText, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {item.condition}
              </Text>
            </View>
            {conditionMeta ? (
              <Text style={[styles.conditionSheetDefinition, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {conditionMeta.definition}
              </Text>
            ) : null}
            {item.images && item.images.length > 1 ? (
              <AnimatedPressable
                style={styles.conditionEvidenceJump}
                scaleValue={0.98}
                hapticFeedback="light"
                onPress={() => {
                  dismiss.conditionInfo();
                  // Generic gallery entry — the media contract carries no
                  // condition-photo tag, so no position is presented as
                  // evidence (FRESH-09).
                  media.openViewer(0);
                }}
                accessibilityLabel={translate('detail.itemDetails.viewAllPhotosA11y')}
                accessibilityRole="button"
              >
                {/* Labelled control — both glyphs are decorative; the trailing
                    affordance rides the named detail-row size (IconSize.compact). */}
                <AppIcon name="images-outline" size={Control.iconCompact} color="brand" decorative />
                <Text style={[styles.conditionEvidenceJumpText, { color: colors.brand }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {translate('detail.itemDetails.viewAllPhotos')}
                </Text>
                <AppIcon name="chevron-forward" size={IconSize.compact} color="brand" decorative />
              </AnimatedPressable>
            ) : null}
          </View>
        </View>
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  sheetCloseTarget: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // ── Purchase details ──
  purchaseSheetHeader: {
    // Published sheet-header height (Pinterest `comp_sheet_header_min_height`
    // = 64dp via `ChromeGeometry.sheetHeader`) — one header grammar for
    // every sheet this screen raises.
    minHeight: SheetChrome.header.minHeight,
    paddingLeft: Space.md,
    paddingRight: Space.xs,
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
  },
  purchaseSheetTitle: {
    flex: 1,
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: FontFamily.semibold,
  },
  purchaseSheetBody: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Space.md,
  },
  purchaseEstimate: { paddingTop: Space.xs, paddingBottom: Space.md, gap: Space.xxs, borderBottomWidth: StyleSheet.hairlineWidth },
  purchaseEstimateLabel: {
    fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight, fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  purchaseEstimateValue: {
    fontSize: TypographyV2.priceHero.size, lineHeight: TypographyV2.priceHero.lineHeight,
    fontFamily: TypographyV2.priceHero.fontFamily, fontVariant: ['tabular-nums'],
  },
  purchaseProtection: { paddingTop: Space.sm, gap: Space.xs, borderTopWidth: StyleSheet.hairlineWidth },
  purchaseProtectionHeading: {
    fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight, fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  purchasePolicyText: {
    fontSize: TypographyV2.bodyCopy.size, lineHeight: TypographyV2.bodyCopy.lineHeight, fontFamily: TypographyV2.bodyCopy.fontFamily,
  },
  qaSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    // Same published sheet-header height as the purchase and condition
    // sheets (`ChromeGeometry.sheetHeader` = 64dp) — one header grammar.
    minHeight: SheetChrome.header.minHeight,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  qaSheetTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: FontFamily.semibold,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
  },
  // ── Overflow sheet (rendered inside canonical BottomSheet) ──
  overflowHeader: {
    paddingBottom: Space.sm,
    marginBottom: Space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  overflowTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: FontFamily.semibold,
  },
  overflowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.md,
    minHeight: Control.row + Space.xs,
  },
  overflowRowText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.medium,
  },
  conditionDot: {
    width: Space.xsSm,
    height: Space.xsSm,
    // Circle = pill shape (CIRCLE_SHAPE_TOKEN) — identical to the dot in
    // the "Item details" evidence block, one grammar for the same mark.
    borderRadius: Radius.full,
    flexShrink: 0,
  },
  // ── Condition definition sheet ──
  conditionSheetWrap: {
    paddingBottom: Space.md,
  },
  conditionSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: Space.md,
    paddingRight: Space.xs,
    paddingVertical: Space.sm,
    minHeight: SheetChrome.header.minHeight,
  },
  conditionSheetTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: FontFamily.semibold,
  },
  conditionSheetBody: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    gap: Space.md,
  },
  conditionSheetGrade: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  conditionSheetGradeText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.semibold,
  },
  conditionSheetDefinition: {
    fontSize: TypographyV2.bodyCopy.size,
    lineHeight: TypographyV2.bodyCopy.lineHeight,
    fontFamily: FontFamily.regular,
  },
  // ── Condition evidence gallery jump ──
  conditionEvidenceJump: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm,
    minHeight: Control.row,
  },
  conditionEvidenceJumpText: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.semibold,
  },
});
