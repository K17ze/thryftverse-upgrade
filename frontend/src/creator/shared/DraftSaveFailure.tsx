import React from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { AnimatedPressable } from '../../components/AnimatedPressable';

/**
 * Draft-save failure notice.
 *
 * Three defects this used to carry, all of them visible to the person using it:
 *
 *  1. It was painted neutral. `surfaceAlt` + `textPrimary` + `brand` is the
 *     visual language of a disabled chip, so a collapsed draft read as "nothing
 *     to see here". A failure wears the warning role: tinted fill, status text,
 *     status-coloured action. Colour is not the only signal — the copy says
 *     "Draft not saved" — but a neutral surface actively argues against it.
 *
 *  2. The retry swallowed its own failure (`onRetry().catch(() => {})`). Pressing
 *     Retry while offline did nothing at all: no state change, no message, no
 *     second attempt the person could tell apart from the first. A retry that
 *     can fail silently is worse than no retry, because it spends the user's
 *     trust in the button.
 *
 *  3. It could be pressed while already retrying. A save retry is a write
 *     against server state, not a local toggle, so it is now non-re-entrant:
 *     the control reports `busy`, refuses presses while in flight, and holds a
 *     short cooldown after a failure so a stuck request cannot be hammered.
 *
 * The draft itself is never discarded here: this notice is about the save, and
 * the person's edits stay on screen until they choose to leave.
 */
const RETRY_COOLDOWN_MS = 600;

type Phase = 'idle' | 'retrying' | 'failed';

export function DraftSaveFailure({ onRetry, accountChanged = false, onSaveDeviceCopy }: {
  onRetry: () => Promise<void>;
  accountChanged?: boolean;
  onSaveDeviceCopy?: () => Promise<void>;
}) {
  const { t } = useAppTranslation('creator');
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = React.useState<Phase>('idle');
  const lastFailureAt = React.useRef(0);
  const mounted = React.useRef(false);
  React.useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const handleRetry = React.useCallback(async () => {
    if (phase === 'retrying') return;
    if (Date.now() - lastFailureAt.current < RETRY_COOLDOWN_MS) return;

    setPhase('retrying');
    try {
      await onRetry();
      // Success unmounts this notice via the parent's own state. Nothing to do.
    } catch {
      lastFailureAt.current = Date.now();
      setPhase('failed');
    }
  }, [onRetry, phase]);

  const busy = phase === 'retrying';
  const failed = phase === 'failed';

  const handleDeviceCopy = () => {
    if (busy || !onSaveDeviceCopy) return;
    Alert.alert(t('shared.deviceRecoveryTitle'), t('shared.deviceRecoveryExplanation'), [
      { text: t('shared.cancel'), style: 'cancel' },
      { text: t('shared.deviceRecoveryAction'), onPress: () => {
        if (!mounted.current) return;
        setPhase('retrying');
        void onSaveDeviceCopy().then(() => {
          if (!mounted.current) return;
          setPhase('idle');
          Alert.alert(t('shared.deviceRecoverySaved'), t('shared.deviceRecoverySavedDetail'));
        }).catch(() => { if (mounted.current) setPhase('failed'); });
      } },
    ]);
  };

  const message = accountChanged
    ? t(failed ? 'shared.deviceRecoveryFailed' : 'shared.deviceRecoveryAccountChanged')
    : failed ? t('shared.draftSaveFailedRetry') : t('shared.draftSaveFailed');
  const actionLabel = busy ? t(accountChanged ? 'shared.deviceRecoverySaving' : 'shared.retrying') : accountChanged ? t('shared.deviceRecoveryAction') : failed ? t('shared.tryAgain') : t('shared.retry');

  return (
    <View
      style={[styles.banner, { top: insets.top + 52, backgroundColor: colors.warningSubtle }]}
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
    >
      <Text style={[styles.message, { color: colors.warningText }]}>{message}</Text>
      <AnimatedPressable
        onPress={accountChanged ? handleDeviceCopy : () => { void handleRetry(); }}
        disabled={busy || (accountChanged && !onSaveDeviceCopy)}
        accessibilityRole="button"
        accessibilityLabel={accountChanged ? t('shared.deviceRecoveryAction') : busy ? t('shared.retryingDraftSaveA11y') : t('shared.retryDraftSaveA11y')}
        accessibilityHint={accountChanged ? t('shared.deviceRecoveryHint') : t('shared.retryDraftSaveHint')}
        accessibilityState={{ busy, disabled: busy || (accountChanged && !onSaveDeviceCopy) }}
        style={styles.retry}
      >
        <Text style={[styles.message, { color: colors.warningText, opacity: busy ? 0.6 : 1 }]}>
          {actionLabel}
        </Text>
      </AnimatedPressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { position: 'absolute', left: Space.md, right: Space.md, zIndex: 150,
    flexDirection: 'row', alignItems: 'center', paddingLeft: Space.md },
  message: { fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight, flexShrink: 1 },
  retry: { minWidth: Control.hit, minHeight: Control.row, justifyContent: 'center', alignItems: 'center',
    paddingHorizontal: Space.md, marginLeft: 'auto' },
});
