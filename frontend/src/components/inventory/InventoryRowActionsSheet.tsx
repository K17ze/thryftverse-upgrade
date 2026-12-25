import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon, type AppIconProps } from '../common/AppIcon';
import { ActionSheet } from '../sheets';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import type { ListingApiItem } from '../../services/listingsApi';
import type { SellerPromotion } from '../../services/promotionsApi';
import { listingRowActions } from '../../hooks/inventory/types';
import { isCheckoutHeldListing } from '../../../../packages/domain/listingHold';

interface RowAction {
  key: string;
  label: string;
  icon: NonNullable<AppIconProps['name']>;
  danger?: boolean;
  onPress: () => void;
}

export interface InventoryRowActionsSheetProps {
  /** The listing the sheet targets — null closes the sheet. */
  listing: ListingApiItem | null;
  /** Live promotion on the target row, if any — suppresses a Promote verb
   *  that would dead-end on an already-promoted listing. */
  promotion?: SellerPromotion | null;
  onDismiss: () => void;
  onEdit: (item: ListingApiItem) => void;
  onTogglePause: (item: ListingApiItem) => void;
  onSellSimilar: (item: ListingApiItem) => void;
  /** Server-draft resume — restores the sell-draft linkage and opens the
   *  Sell composer against the same listing row. Draft rows only. */
  onResumeDraft?: (item: ListingApiItem) => void;
  /** eBay RELIST_ITEM — server clone of a sold/ended row into a new
   *  listing id (404-safe: hosts fall back to the local seed). */
  onRelist?: (item: ListingApiItem) => void;
  /** Move a queued row's go-live (POST /schedule is an upsert — scheduled
   *  rows keep their slot, they just move it). Scheduled rows only. */
  onReschedule?: (item: ListingApiItem) => void;
  onPromote?: (item: ListingApiItem) => void;
  /** One-off paid re-surfacing (migration 423) — active listings only, the
   *  counterpart of onPromote. The sheet gates affordability itself. */
  onBump?: (item: ListingApiItem) => void;
  /** Per-listing offer rules — the eBay seller_hub_lists_action_view_offer_settings
   *  action. Manages the offers opt-out (migration 378) and minimum floor
   *  (migration 362) the server already enforces. Offered on live or about-to-go-
   *  live rows; a draft sets its rules in the composer, a terminal row has no
   *  incoming offers to govern. */
  onOfferSettings?: (item: ListingApiItem) => void;
  onDelete: (item: ListingApiItem) => void;
}

/**
 * Row overflow menu — eBay `seller_hub_lists_action_*` grammar:
 * Edit · Pause/Resume · Sell similar · Promote · End listing/Delete.
 * Every verb is gated on the listing's real lifecycle position (client
 * mirror of LISTING_STATUS_TRANSITIONS) so no action can dead-end in a
 * rejected transition.
 */
export function InventoryRowActionsSheet({
  listing,
  promotion,
  onDismiss,
  onEdit,
  onTogglePause,
  onSellSimilar,
  onResumeDraft,
  onRelist,
  onReschedule,
  onPromote,
  onBump,
  onOfferSettings,
  onDelete }: InventoryRowActionsSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('inventory');
  const { formatFromFiat } = useFormattedPrice();
  const styles = useMemo(() => createStyles(), []);

  const actions = useMemo<RowAction[]>(() => {
    if (!listing) return [];
    const { canPause, canResume, canDelete } = listingRowActions(listing.status);
    const list: RowAction[] = [];
    const run = (fn: (item: ListingApiItem) => void) => () => {
      onDismiss();
      fn(listing);
    };
    // Field edits are permitted on every non-deleted status.
    if (listing.status !== 'deleted' && listing.status !== 'removed') {
      list.push({
        key: 'edit',
        label: t('actions.edit'),
        icon: 'create-outline',
        onPress: run(onEdit) });
    }
    if (canPause) {
      list.push({
        key: 'pause',
        label: t('actions.pause'),
        icon: 'pause-outline',
        onPress: run(onTogglePause) });
    }
    // A checkout hold is not this seller's pause to lift. The API refuses to return a listing to
    // 'active' while a buyer's checkout is open on it (lib/listingCommandService.ts), so the verb is
    // not offered: a control that can only come back rejected is the dead control §11 forbids. The
    // hold ends when that checkout completes or expires, and the row's own badge says which.
    if (canResume && !isCheckoutHeldListing(listing)) {
      list.push({
        key: 'resume',
        label: t('actions.resume'),
        icon: 'play-outline',
        onPress: run(onTogglePause) });
    }
    // Draft resume — eBay drafts-bucket grammar: a draft's primary verb
    // resumes it into the Sell composer with the server-draft linkage
    // intact (publish PATCHes the same row, never a twin).
    if (listing.status === 'draft' && onResumeDraft) {
      list.push({
        key: 'resumeDraft',
        label: t('sell:draft.resume'),
        icon: 'create-outline',
        onPress: run(onResumeDraft) });
    }
    // Sell similar — the server clones the row into a NEW draft (media
    // travels server-side); the local seed is only the 404 fallback the
    // hosts implement.
    list.push({
      key: 'sellSimilar',
      label: t('actions.sellSimilar'),
      icon: 'pricetag-outline',
      onPress: run(onSellSimilar) });
    // Relist — the clone verb for terminal rows. The server owns the
    // eligibility check (409 when the source isn't sold/ended); the row
    // is only offered where a clone is the honest next step.
    if ((listing.status === 'sold' || listing.status === 'ended') && onRelist) {
      list.push({
        key: 'relist',
        label: t('sell:relist.action'),
        icon: 'refresh-outline',
        onPress: run(onRelist) });
    }
    // Reschedule — a queued row's go-live is movable without leaving the
    // queue (the schedule route is an upsert). Scheduled rows only: a
    // row that was never queued has no slot to move.
    if (listing.status === 'scheduled' && onReschedule) {
      list.push({
        key: 'reschedule',
        label: t('listing:manage.reschedule'),
        icon: 'calendar-outline',
        onPress: run(onReschedule) });
    }
    // Promote only on live listings without an active promotion.
    if (listing.status === 'active' && onPromote && !promotion) {
      list.push({
        key: 'promote',
        label: t('actions.promote'),
        icon: 'megaphone-outline',
        onPress: run(onPromote) });
    }
    // Bump to the top (migration 423) — the one-off paid re-surfacing, the
    // counterpart of Promote. Same active-only gate: a paused/sold listing
    // has nothing to re-surface.
    if (listing.status === 'active' && onBump) {
      list.push({
        key: 'bump',
        label: 'Bump to the top',
        icon: 'trending-up-outline',
        onPress: run(onBump) });
    }
    // Offer settings — the per-listing offer rules (opt-out + minimum floor),
    // the eBay "View offer settings" action. Live or about-to-go-live rows
    // only: a sold/ended/deleted row has no incoming offers to govern, and a
    // draft sets its rules in the composer (SellEnhanceSection), so offering
    // the verb there would be a control that edits state nothing reads yet.
    if (
      (listing.status === 'active' ||
        listing.status === 'paused' ||
        listing.status === 'scheduled') &&
      onOfferSettings
    ) {
      list.push({
        key: 'offerSettings',
        label: 'Offer settings',
        icon: 'settings-outline',
        onPress: run(onOfferSettings) });
    }
    if (canDelete) {
      // eBay calls the destructive verb "End listing" on live rows and
      // "Delete" on drafts — the underlying mutation is the same.
      const isDraft = listing.status === 'draft';
      list.push({
        key: 'delete',
        label: isDraft ? t('actions.deleteDraft') : t('actions.endListing'),
        icon: 'trash-outline',
        danger: true,
        onPress: run(onDelete) });
    }
    return list;
  }, [listing, promotion, onDismiss, onEdit, onTogglePause, onSellSimilar, onResumeDraft, onRelist, onReschedule, onPromote, onBump, onDelete, t]);

  return (
    <ActionSheet visible={listing !== null} onDismiss={onDismiss} snapPoint={0.42}>
      <View style={styles.body}>
        {listing ? (
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>
              {listing.title}
            </Text>
            <Text style={[styles.subtitle, { color: colors.textMuted }]} numberOfLines={1}>
              {formatFromFiat(listing.priceGbp, 'GBP')}
            </Text>
          </View>
        ) : null}
        <View>
          {actions.map((action, i) => (
            <View key={action.key}>
              {i > 0 ? <View style={[styles.divider, { backgroundColor: colors.border }]} /> : null}
              <AnimatedPressable
                style={styles.row}
                onPress={action.onPress}
                activeOpacity={0.7}
                scaleValue={0.98}
                hapticFeedback={action.danger ? 'medium' : 'light'}
                accessibilityRole="button"
                accessibilityLabel={action.label}
              >
                <AppIcon
                  decorative
                  name={action.icon}
                  size={Control.icon}
                  color={action.danger ? colors.dangerText : colors.textPrimary}
                />
                <Text
                  style={[
                    styles.rowLabel,
                    { color: action.danger ? colors.dangerText : colors.textPrimary }]}
                >
                  {action.label}
                </Text>
              </AnimatedPressable>
            </View>
          ))}
        </View>
      </View>
    </ActionSheet>
  );
}

const createStyles = () =>
  StyleSheet.create({
    body: { paddingBottom: Space.md },
    header: {
      paddingBottom: Space.sm,
      marginBottom: Space.xs,
      borderBottomWidth: StyleSheet.hairlineWidth },
    title: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily },
    subtitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      marginTop: Space.xxs },
    divider: { height: StyleSheet.hairlineWidth },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.smPlus,
      // A full-width sheet row declares the row box, not the floor.
      minHeight: Control.row },
    rowLabel: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily } });
