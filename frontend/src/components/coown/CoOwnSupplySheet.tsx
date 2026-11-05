import React from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BottomSheet } from '../BottomSheet';
import { useAppTheme } from '../../theme/ThemeContext';
import { HitSlop, LetterSpacing, Space } from '../../theme/designTokens'
import { TypographyV2 } from '../../theme/typography.v2';
import { CoOwnOwnershipPanel } from './CoOwnOwnershipPanel';
import type { CoOwnSettlementMode, CoOwnSupplyBuckets } from './CoOwnOwnershipPanel';
import { IconSize } from '../../theme/iconTokens';

/**
 * Supply structure bottom sheet — the full authorised/issued/float/
 * locked/treasury ledger.
 *
 * Per spec 03 §5: "Move authorised/issued/public float/sponsor locked/
 * treasury into: View supply structure; bottom sheet or disclosure
 * section. Do not keep the full five-row accounting ledger expanded
 * by default."
 *
 * The default Availability section on the page shows units available +
 * allocated bar + holder count. This sheet shows the full ledger on
 * demand.
 */
export interface CoOwnSupplySheetProps {
  visible: boolean;
  onClose: () => void;
  unitPriceLabel: string;
  totalUnits: number;
  availableUnits: number;
  allocatedPct: number;
  viewerUnits: number | null;
  viewerPct: number | null;
  settlementMode: CoOwnSettlementMode;
  feePct: number;
  holderCount: number;
  status: 'open' | 'closed' | 'paused';
  supply?: CoOwnSupplyBuckets;
  rightsVersion?: string;
}

export function CoOwnSupplySheet({
  visible,
  onClose,
  ...panelProps
}: CoOwnSupplySheetProps) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();

  return (
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.85} scrollable={false}>
        <View style={[styles.content, { paddingBottom: Math.max(insets.bottom, Space.md) }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              Supply structure
            </Text>
            <Pressable
              onPress={onClose}
              hitSlop={{ top: HitSlop.around(IconSize.standard), bottom: HitSlop.around(IconSize.standard), left: 12, right: 12 }}
              accessibilityLabel="Close"
              accessibilityRole="button"
              style={styles.closeBtn}
            >
              <AppIcon concept="close" size="standard" color="textSecondary" decorative />
            </Pressable>
          </View>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            <CoOwnOwnershipPanel {...panelProps} />
          </ScrollView>
        </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Space.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
  },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
  },
  closeBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.lg,
  },
});
