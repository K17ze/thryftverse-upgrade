/**
 * useSafeOpenURL — opens a link with graceful failure handling.
 *
 * The app's one open-a-link boundary. It takes the value as it is stored — a
 * website a person typed, a document URI, a guide link — resolves it through
 * `utils/externalLink`, and either opens it or says it could not and puts the
 * address on the clipboard so the person can still use it.
 *
 * Linking.openURL can reject (no handler, invalid URL, permission denied). Every
 * caller that used to write `Linking.openURL(x).catch(() => {})` was hiding that
 * rejection from the person who just tapped the control.
 *
 * Returns a stable callback that can be dropped into any onPress handler.
 */
import { useCallback } from 'react';
import { Linking } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useToast } from '../context/ToastContext';
import { useHaptic } from './useHaptic';
import { resolveOpenableLink } from '../utils/externalLink';

export function useSafeOpenURL() {
  const { show } = useToast();
  const haptic = useHaptic();

  return useCallback(
    async (value?: string | null, contextLabel?: string) => {
      const url = resolveOpenableLink(value);
      if (!url) {
        // Nothing here is openable, and copying it would copy nothing. Say so.
        haptic.error();
        show(
          contextLabel
            ? `Cannot open "${contextLabel}"`
            : 'Cannot open this link',
          'info',
        );
        return;
      }
      const copyLink = async () => {
        try {
          await Clipboard.setStringAsync(url);
          show(
            contextLabel
              ? `Cannot open "${contextLabel}" — link copied to clipboard`
              : 'Cannot open link — copied to clipboard',
            'info',
          );
        } catch {
          show('Unable to open or copy this link', 'error');
        }
      };

      const supported = await Linking.canOpenURL(url).catch(() => false);
      if (!supported) {
        haptic.error();
        await copyLink();
        return;
      }
      try {
        await Linking.openURL(url);
      } catch {
        haptic.error();
        await copyLink();
      }
    },
    [show, haptic],
  );
}
