import React, { useMemo } from 'react';
import { View, Text } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { PackageContents } from './PackageContents';
import { EtaBanner } from './EtaBanner';
import { OrderTrackingTimeline, type TimelineEntry } from './OrderTrackingTimeline';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  orderDetailScreenStyles as styles,
  createOrderDetailThemedStyles } from './orderDetailScreenStyles';

interface OrderTrackingSectionProps {
  /** Reports the section's Y offset so the footer "Track parcel" action can scroll to it. */
  onTimelineLayout: (e: LayoutChangeEvent) => void;
  packageTitle: string;
  packageImageUrl: string;
  packageSubtitle?: string;
  onPackagePress?: () => void;
  isBuyer: boolean;
  etaWindow: string | null;
  /** The parcel is on its way and has no outcome yet. Supplied rather than a
   * status string: this section has no business deciding which spellings mean
   * a shipment is in flight, and a delivery promise belongs only in this state. */
  shipmentLive: boolean;
  estimatedDeliveryDate: Date | null;
  estimatedDeliveryLabel: string | null;
  serviceName: string | null;
  isStaleTracking: boolean;
  latestEventSummary: string | null;
  entries: TimelineEntry[];
  warningText?: string;
  /** Delivery note (migration 431) — the buyer's optional instruction to the
   *  seller, verbatim as written at checkout. Both parties read it here so
   *  neither acts on a memory of what was asked. Null/absent renders nothing. */
  deliveryNote?: string | null;
}

/**
 * Tracking / order timeline section — package contents row, ETA banner,
 * stale-tracking warning, latest-event summary line, and the timeline
 * itself. Relocated verbatim from OrderDetailScreen.
 */
export function OrderTrackingSection({
  onTimelineLayout,
  packageTitle,
  packageImageUrl,
  packageSubtitle,
  onPackagePress,
  isBuyer,
  etaWindow,
  shipmentLive,
  estimatedDeliveryDate,
  estimatedDeliveryLabel,
  serviceName,
  isStaleTracking,
  latestEventSummary,
  entries,
  warningText,
  deliveryNote }: OrderTrackingSectionProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');
  const themed = useMemo(() => createOrderDetailThemedStyles(colors), [colors]);

  return (
    <View
      style={styles.timelineSection}
      onLayout={onTimelineLayout}
    >
      {/* Package contents — compact row so buyer can see WHAT is in the parcel */}
      <View style={styles.packageContentsWrap}>
        <Text style={[styles.packageContentsLabel, themed.detailLabel]}>{t('tracking.packageContents')}</Text>
        <PackageContents
          title={packageTitle}
          imageUrl={packageImageUrl}
          subtitle={packageSubtitle}
          onPress={onPackagePress}
        />
      </View>

      {/* ETA banner — shown when in transit with an ETA window.
          Per report §11.3: ETA disappears when stale (past) so the
          buyer is never shown a false delivery promise. The stale
          tracking warning below covers the overdue case. */}
      {/* Delivery note (migration 431) — one quiet line under the package
          contents: what the buyer asked for, in the buyer's own words. Only
          when a note exists — a missing note renders nothing (§11). */}
      {deliveryNote ? (
        <View style={styles.packageContentsWrap}>
          <Text style={[styles.packageContentsLabel, themed.detailLabel]}>{t('tracking.deliveryNote')}</Text>
          <Text style={[styles.latestEventLine, themed.lastUpdated]}>{deliveryNote}</Text>
        </View>
      ) : null}

      {/* ETA banner — a delivery promise belongs only to a parcel that is still
          on its way. Per report §11.3: the window disappears when it has passed
          (the stale-tracking warning covers the overdue case) and when the
          carrier has already reported an outcome, because a box that arrived or
          was lost does not have a delivery date. */}
      {isBuyer && etaWindow && shipmentLive && (!estimatedDeliveryDate || estimatedDeliveryDate.getTime() >= Date.now()) ? (
        <EtaBanner
          etaWindow={etaWindow}
          estimatedDeliveryLabel={estimatedDeliveryLabel}
          serviceName={serviceName}
        />
      ) : null}

      {/* Stale tracking warning — last event > 48h old while in transit.
          Estimate language only ("may be delayed") — never claims a
          carrier-reported delay; only the timeline shows carrier facts. */}
      {isStaleTracking ? (
        <View style={[styles.staleBanner, themed.staleBanner]}>
          <AppIcon concept="pending" size="sm" color="warningText" decorative />
          <Text style={[styles.staleText, themed.staleText]}>
            {t('tracking.staleWarning')}
          </Text>
        </View>
      ) : null}

      {/* Latest parcel event — single muted text line above the timeline.
          Per report §11.3: gives the buyer "where is my parcel now?" at a
          glance. One text line, not a card. Only when there are parcel
          events and the order is not completed. */}
      {latestEventSummary ? (
        <Text style={[styles.latestEventLine, themed.lastUpdated]} numberOfLines={1}>
          {latestEventSummary}
        </Text>
      ) : null}

      <OrderTrackingTimeline
        entries={entries}
        warningText={warningText}
      />
    </View>
  );
}
