import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { IconColorRoleMap, IconSize, type IconColorRole, type IconSizeKey } from '../../theme/iconTokens';

type LibraryGlyphName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

/** Pictogrammers Material Design Icons, Apache-2.0, distributed by Expo.
 * Semantic names keep the product vocabulary independent of the artwork.
 */
export const APP_GLYPH_REGISTRY = {
  'access-key': 'key-outline',
  'account-add': 'account-plus-outline',
  'adjust-sliders': 'tune',
  'ai-smart': 'auto-fix',
  'analytics-chart': 'chart-bar',
  'appearance-palette': 'palette-outline',
  'auction-gavel': 'gavel',
  'blocked-ring': 'cancel',
  'bookmark-save': 'bookmark-outline',
  'calendar-page': 'calendar-blank-outline',
  'camera': 'camera-outline',
  'cash-notes': 'cash',
  'circulation-arrows': 'sync',
  'close-ring': 'close-circle-outline',
  'code-brackets': 'code-tags',
  'connection-link': 'link-variant',
  'content-sliders': 'tune-variant',
  'crop': 'crop',
  'currency-card': 'credit-card-outline',
  'currency-local': 'cash-multiple',
  'delivery-truck': 'truck-outline',
  'device-phone': 'cellphone',
  'dismiss-action': 'close',
  'dropdown-chevron': 'chevron-down',
  'discussion-thread': 'comment-text-outline',
  'download-arrow': 'download-outline',
  'eco-leaf': 'leaf',
  'edit-pencil': 'pencil-outline',
  'effects-filter': 'filter-variant',
  'expiry-clock': 'timer-outline',
  'feed-list': 'view-list-outline',
  'fund-in': 'bank-transfer-in',
  'fund-out': 'bank-transfer-out',
  'gift': 'gift-outline',
  'handbag-orders': 'shopping-outline',
  'heart-like': 'heart-outline',
  'help-ring': 'help-circle-outline',
  'history-clock': 'clock-outline',
  'hourglass': 'timer-sand',
  'info-circle': 'information-outline',
  'label-tag': 'tag-outline',
  'language-globe': 'web',
  'mail-envelope': 'email-outline',
  'map-marker': 'map-marker-outline',
  'market-trade': 'swap-horizontal',
  'media-image': 'image-outline',
  'message-bubble': 'chat-outline',
  'more-grid': 'dots-grid',
  'notification-bell': 'bell-outline',
  'notification-muted': 'bell-off-outline',
  'offer-tag': 'tag-arrow-down-outline',
  'order-delivered': 'check-decagram-outline',
  'parcel-outline': 'package-variant-closed',
  'pause-playback': 'pause-circle-outline',
  'person-access': 'human',
  'plain-wallet': 'wallet-outline',
  'preferences-gear': 'cog-outline',
  'privacy-document': 'file-document-outline',
  'quiet-moon': 'moon-waning-crescent',
  'quiet-search': 'magnify',
  'quote-down': 'trending-down',
  'read-all': 'check-all',
  'receipt-paper': 'receipt-text-outline',
  'review-star': 'star-outline',
  'safeguard': 'shield-check-outline',
  'row-chevron-left': 'chevron-left',
  'row-chevron-right': 'chevron-right',
  'saved-folder': 'folder-outline',
  'scan-qr': 'qrcode-scan',
  'security-lock': 'lock-outline',
  'send-plane': 'send-outline',
  'shipping-package': 'package-variant',
  'shop-bag-alt': 'shopping-search-outline',
  'stacked-pages': 'layers-outline',
  'stop-playback': 'stop-circle-outline',
  'store-bag': 'shopping-outline',
  'suggestion': 'lightbulb-outline',
  'support-case': 'file-alert-outline',
  'terminal-window': 'console-line',
  'text-glyph': 'format-text',
  'theme-palette': 'theme-light-dark',
  'trash-delete': 'trash-can-outline',
  'trending-up': 'trending-up',
  'undo-action': 'undo-variant',
  'unlink': 'link-variant-off',
  'user-profile': 'account-outline',
  'users-group': 'account-multiple-outline',
  'verified-check': 'check-circle-outline',
  'video-camera': 'video-outline',
  'video-play': 'play-circle-outline',
  'visibility-eye': 'eye-outline',
  'visibility-hidden': 'eye-off-outline',
  'voice': 'microphone-outline',
  'wardrobe-stock': 'hanger',
  'warning-circle': 'alert-circle-outline',
  'warning-triangle': 'alert-outline',
  // ── House-glyph sweep (settings depth audit §2) ──
  // The nouns the settings subsections were falling through to Ionicons for.
  // Each maps a semantic house name to its MaterialCommunityIcons artwork;
  // the UTILITY_GLYPHS aliases below route the existing icon= strings here,
  // so every settings row renders one MDI family instead of mixing it with
  // Ionicons -outline glyphs of a different stroke weight and corner language.
  'accessibility-stmt': 'wheelchair-accessibility',
  'archive-box': 'archive-outline',
  'briefcase': 'briefcase-outline',
  'cloud-off': 'cloud-off-outline',
  'contrast': 'contrast-circle',
  'desktop-browser': 'monitor',
  'flag': 'flag-outline',
  'megaphone': 'bullhorn-outline',
  'person-remove': 'account-remove-outline',
  'radio-selection': 'radiobox-marked',
  'share': 'share-outline',
  'shield': 'shield-outline',
  'sign-out': 'logout',
  'trophy': 'trophy-outline',
} as const satisfies Readonly<Record<string, LibraryGlyphName>>;

export type AppGlyphName = keyof typeof APP_GLYPH_REGISTRY;

const UTILITY_GLYPHS: Readonly<Partial<Record<string, AppGlyphName>>> = {
  'accessibility': 'person-access',
  'alarm-outline': 'expiry-clock',
  'albums-outline': 'stacked-pages',
  'alert-circle': 'warning-circle',
  'alert-circle-outline': 'warning-circle',
  'auction': 'auction-gavel',
  'bag-handle-outline': 'handbag-orders',
  'bag-outline': 'handbag-orders',
  'ban': 'blocked-ring',
  'ban-outline': 'blocked-ring',
  'bell': 'notification-bell',
  'bookmark': 'bookmark-save',
  'bookmark-outline': 'bookmark-save',
  'box': 'parcel-outline',
  'bulb-outline': 'suggestion',
  'calendar-clear-outline': 'calendar-page',
  'car-outline': 'delivery-truck',
  'card': 'currency-card',
  'card-outline': 'currency-card',
  'case': 'support-case',
  'cash-outline': 'cash-notes',
  'chat': 'message-bubble',
  'chatbox-outline': 'discussion-thread',
  'chatbubble': 'message-bubble',
  'chatbubble-outline': 'message-bubble',
  'checkmark-circle': 'verified-check',
  'checkmark-done-circle-outline': 'order-delivered',
  'checkmark-done-outline': 'read-all',
  'close-circle-outline': 'close-ring',
  'code-slash-outline': 'code-brackets',
  'color-palette-outline': 'appearance-palette',
  'cube-outline': 'parcel-outline',
  'deposit': 'fund-in',
  'dispatch': 'delivery-truck',
  'document': 'privacy-document',
  'download': 'download-arrow',
  'eye': 'visibility-eye',
  'eye-off-outline': 'visibility-hidden',
  'folder': 'saved-folder',
  'heart': 'heart-like',
  'heart-outline': 'heart-like',
  'help': 'help-ring',
  'hourglass-outline': 'hourglass',
  'info': 'info-circle',
  'information-circle': 'info-circle',
  'information-circle-outline': 'info-circle',
  'inventory': 'wardrobe-stock',
  'key': 'access-key',
  'key-outline': 'access-key',
  'leaf-outline': 'eco-leaf',
  'location': 'map-marker',
  'mail': 'mail-envelope',
  'mail-outline': 'mail-envelope',
  'moon-outline': 'quiet-moon',
  'notifications': 'notification-bell',
  'notifications-off-outline': 'notification-muted',
  'notifications-outline': 'notification-bell',
  'offer': 'offer-tag',
  'options': 'content-sliders',
  'options-outline': 'content-sliders',
  'pause-circle-outline': 'pause-playback',
  'people': 'users-group',
  'people-outline': 'users-group',
  'person-add-outline': 'account-add',
  'person-outline': 'user-profile',
  'phone-portrait-outline': 'device-phone',
  'play-circle-outline': 'video-play',
  'profile': 'user-profile',
  'protection': 'safeguard',
  'receipt': 'receipt-paper',
  'receipt-outline': 'receipt-paper',
  'repeat': 'circulation-arrows',
  'return-down-back-outline': 'undo-action',
  'search-outline': 'quiet-search',
  'send-outline': 'send-plane',
  'settings-outline': 'preferences-gear',
  'star-outline': 'review-star',
  'stop-circle-outline': 'stop-playback',
  'sync-outline': 'circulation-arrows',
  'terminal-outline': 'terminal-window',
  'time-outline': 'history-clock',
  'timer-outline': 'expiry-clock',
  'trade': 'market-trade',
  'trash-outline': 'trash-delete',
  'trending': 'quote-down',
  'unlink-outline': 'unlink',
  'videocam-outline': 'video-camera',
  'wallet': 'plain-wallet',
  'wallet-outline': 'plain-wallet',
  'warning': 'warning-triangle',
  'warning-outline': 'warning-triangle',
  'withdraw': 'fund-out',
  // ── House-glyph sweep aliases ──
  // Legacy/Ionicons-style icon strings the settings screens pass, routed to
  // house names so SettingsRow's resolveUtilityGlyph renders the MDI family
  // instead of falling through to AppIcon/Ionicons. Brand logos
  // (logo-google/apple/facebook) are a documented exception — brand marks
  // have no house equivalent and keep their Ionicons glyphs.
  'accessibility-outline': 'accessibility-stmt',
  'analytics-outline': 'analytics-chart',
  'archive-outline': 'archive-box',
  'bag': 'handbag-orders',
  'briefcase': 'briefcase',
  'calendar-outline': 'calendar-page',
  'cash': 'cash-notes',
  'chatbubble-ellipses-outline': 'message-bubble',
  'chatbubbles-outline': 'message-bubble',
  'clock': 'history-clock',
  'cloud-offline-outline': 'cloud-off',
  'contrast-outline': 'contrast',
  'desktop': 'desktop-browser',
  'document-text-outline': 'privacy-document',
  'eye-outline': 'visibility-eye',
  'flag-outline': 'flag',
  'follower': 'users-group',
  'globe-outline': 'language-globe',
  'lock': 'security-lock',
  'lock-closed-outline': 'security-lock',
  'log-out-outline': 'sign-out',
  'megaphone': 'megaphone',
  'megaphone-outline': 'megaphone',
  'message': 'message-bubble',
  'offline': 'cloud-off',
  'pause-outline': 'pause-playback',
  'person-add': 'account-add',
  'person-remove-outline': 'person-remove',
  'phone': 'device-phone',
  'radio-button-on-outline': 'radio-selection',
  'search': 'quiet-search',
  'share': 'share',
  'shield-outline': 'shield',
  'stats-chart-outline': 'analytics-chart',
  'trending-down': 'quote-down',
  'trash': 'trash-delete',
  'trophy-outline': 'trophy',
};

export function resolveUtilityGlyph(icon?: string): AppGlyphName | undefined {
  return icon && Object.hasOwn(UTILITY_GLYPHS, icon) ? UTILITY_GLYPHS[icon] : undefined;
}

export interface AppGlyphProps {
  name: AppGlyphName;
  size?: IconSizeKey | number;
  color?: string;
  colorRole?: IconColorRole;
  style?: StyleProp<ViewStyle>;
  decorative?: boolean;
  accessible?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

export function AppGlyph({
  name,
  size = 'lg',
  color: colorProp,
  colorRole,
  style,
  decorative,
  accessible,
  accessibilityLabel,
  testID,
}: AppGlyphProps) {
  const { colors } = useAppTheme();
  const requestedColor = colorRole
    ? colors[IconColorRoleMap[colorRole]]
    : colorProp && Object.hasOwn(colors, colorProp)
      ? colors[colorProp as keyof ThemeColors]
      : colorProp;
  const color = typeof requestedColor === 'string' ? requestedColor : colors.textPrimary;
  const glyphSize = typeof size === 'number' ? size : IconSize[size];
  const isAccessible = accessible ?? (!decorative && Boolean(accessibilityLabel));

  // Keep the optical frame stable while Expo finishes loading the bundled font.
  return (
    <View
      style={[styles.frame, { width: glyphSize, height: glyphSize }, style]}
      accessible={isAccessible}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={isAccessible ? 'image' : undefined}
      accessibilityElementsHidden={!isAccessible}
      importantForAccessibility={isAccessible ? 'auto' : 'no-hide-descendants'}
      testID={testID}
    >
      <MaterialCommunityIcons
        name={APP_GLYPH_REGISTRY[name]}
        size={glyphSize}
        color={color}
        style={[styles.glyph, { lineHeight: glyphSize }]}
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { alignItems: 'center', justifyContent: 'center' },
  glyph: { includeFontPadding: false },
});

export default AppGlyph;
