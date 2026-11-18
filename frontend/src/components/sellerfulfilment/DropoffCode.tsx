import React, { useMemo } from 'react';
import { View, Text, Pressable, ActivityIndicator, StyleSheet } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import QRCode from 'qrcode';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, Control } from '../../theme/designTokens';
import { QR_CODE_BACKGROUND, QR_CODE_FOREGROUND } from '../../constants/colors';
import { TypographyV2 } from '../../theme/typography.v2';
import type { OrderDropoffCode } from '../../services/commerceApi';

const QR_SIZE = 200;
const QUIET_ZONE = 2;

/** Dark modules as one SVG path; null when the payload can't be encoded. */
function qrPath(payload: string): { d: string; modules: number } | null {
  try {
    const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
    const size = qr.modules.size;
    let d = '';
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (qr.modules.get(x, y)) d += `M${x + QUIET_ZONE} ${y + QUIET_ZONE}h1v1h-1z`;
      }
    }
    return { d, modules: size + QUIET_ZONE * 2 };
  } catch {
    return null;
  }
}

export type DropoffCodeState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; code: OrderDropoffCode };

/**
 * The code a seller shows at the counter. Scanners need dark-on-light at
 * full contrast, so the code sits on its own white plate in both themes.
 * Copy follows `codeSource`: only a carrier-issued code is presented as
 * something the carrier scans; the platform reference is labelled as the
 * order's tracking reference.
 */
export function DropoffCode({ state, onRetry, onOpenLabel }: {
  state: DropoffCodeState;
  onRetry: () => void;
  onOpenLabel: () => void;
}) {
  const { colors } = useAppTheme();
  const qr = useMemo(() => (state.status === 'ready' ? qrPath(state.code.payload) : null), [state]);

  if (state.status === 'loading') {
    return (
      <View style={[styles.plateSlot, styles.centered]} accessibilityLabel="Loading drop-off code">
        <ActivityIndicator color={colors.textMuted} />
      </View>
    );
  }

  if (state.status === 'error' || !qr) {
    return (
      <View style={styles.errorBlock}>
        <Text style={[styles.meta, { color: colors.textSecondary }]}>
          {state.status === 'error' ? state.message : 'This code could not be drawn.'}
        </Text>
        <View style={styles.linkRow}>
          <Pressable onPress={onRetry} style={styles.link} accessibilityRole="button" accessibilityLabel="Retry loading drop-off code">
            <Text style={[styles.body, { color: colors.brand }]}>Retry</Text>
          </Pressable>
          <Pressable onPress={onOpenLabel} style={styles.link} accessibilityRole="button" accessibilityLabel="Open shipping label">
            <Text style={[styles.body, { color: colors.brand }]}>Open label</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const { code } = state;
  const carrierIssued = code.codeSource === 'carrier_issued';
  const caption = carrierIssued
    ? `Show this at ${code.carrierLabel ?? 'the carrier'} drop-off`
    : 'Order tracking reference. Bring the printed label to drop off';

  return (
    <View style={styles.wrap}>
      <View
        style={styles.plate}
        accessible
        accessibilityRole="image"
        accessibilityLabel={carrierIssued ? `Drop-off QR code for ${code.carrierLabel ?? 'the carrier'}` : 'Order tracking reference QR code'}
      >
        <Svg width={QR_SIZE} height={QR_SIZE} viewBox={`0 0 ${qr.modules} ${qr.modules}`}>
          <Rect width={qr.modules} height={qr.modules} fill={QR_CODE_BACKGROUND} />
          <Path d={qr.d} fill={QR_CODE_FOREGROUND} />
        </Svg>
      </View>
      <Text style={[styles.body, { color: colors.textPrimary }]} selectable>
        {code.trackingNumber}
      </Text>
      <Text style={[styles.meta, { color: colors.textSecondary, textAlign: 'center' }]}>{caption}</Text>
      {!code.live && (
        <Text style={[styles.meta, { color: colors.textMuted, textAlign: 'center' }]}>
          Label issued in test mode. No carrier will accept it
        </Text>
      )}
      <Pressable onPress={onOpenLabel} style={styles.link} accessibilityRole="button" accessibilityLabel="Open shipping label">
        <Text style={[styles.body, { color: colors.brand }]}>Open label</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: Space.xs },
  plate: { padding: Space.sm, borderRadius: Radius.md, backgroundColor: QR_CODE_BACKGROUND },
  plateSlot: { height: QR_SIZE + Space.md },
  centered: { alignItems: 'center', justifyContent: 'center' },
  errorBlock: { gap: Space.xs },
  linkRow: { flexDirection: 'row', gap: Space.lg },
  link: { minHeight: Control.row, justifyContent: 'center' },
  body: { fontSize: TypographyV2.body.size, fontFamily: TypographyV2.body.fontFamily },
  meta: { fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily, lineHeight: TypographyV2.meta.lineHeight },
});
