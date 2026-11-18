import { PixelRatio, AccessibilityInfo } from 'react-native';

// Minimum touch target sizes (WCAG 2.5.5)
export const MIN_TOUCH_TARGET = {
  default: 44, // 44x44pt minimum
  critical: 48, // 48x48pt for critical actions
};

// Spacing between touch targets
export const MIN_TOUCH_SPACING = 8;

/**
 * Get scaled font size based on user's accessibility settings
 * @param baseSize - Base font size
 * @returns Scaled font size
 */
export function getScaledFontSize(baseSize: number): number {
  const fontScale = PixelRatio.getFontScale();
  return Math.round(baseSize * fontScale);
}

/**
 * Check if large text mode is enabled
 */
export async function isLargeTextEnabled(): Promise<boolean> {
  return AccessibilityInfo.isBoldTextEnabled?.() || Promise.resolve(false);
}

/**
 * Touch target enforcement
 * Ensures minimum 44x44pt for all interactive elements
 */
export function enforceTouchTarget(
  size: number,
  isCritical: boolean = false
): number {
  const min = isCritical ? MIN_TOUCH_TARGET.critical : MIN_TOUCH_TARGET.default;
  return Math.max(size, min);
}

/**
 * Accessible touch target style
 */
export function accessibleTouchTarget(
  isCritical: boolean = false
): { width: number; height: number } {
  const size = isCritical ? MIN_TOUCH_TARGET.critical : MIN_TOUCH_TARGET.default;
  return { width: size, height: size };
}

/**
 * Contrast maths. `utils/color` owns the WCAG colour primitives (sRGB transfer
 * function, Rec. 709 coefficients, hex parsing); this module keeps the
 * accessibility-facing API and re-exports the ratio so existing callers keep
 * the path they already import from.
 *
 * Before this change the same maths existed twice: a private `getLuminance` +
 * `hexToRgb` here (which silently rejected 3-digit `#rgb` shorthand) and
 * `getContrastRatio` in `utils/color` (which accepts it). Two implementations of
 * one standard is how two surfaces end up disagreeing about whether text passes.
 */
import { getContrastRatio } from './color';

export { getContrastRatio };

/**
 * Check if color combination meets WCAG contrast requirements
 * @param foreground - Text color
 * @param background - Background color
 * @param isLargeText - Whether text is 18pt+ or 14pt+ bold
 */
export function meetsContrastRequirements(
  foreground: string,
  background: string,
  isLargeText: boolean = false
): boolean {
  const ratio = getContrastRatio(foreground, background);
  return isLargeText ? ratio >= 3 : ratio >= 4.5;
}

/**
 * Accessibility props helper for components
 */
export function getAccessibilityProps(
  label: string,
  hint?: string,
  role?: 'button' | 'link' | 'header' | 'image' | 'text'
): {
  accessibilityLabel: string;
  accessibilityHint?: string;
  accessibilityRole?: 'button' | 'link' | 'header' | 'image' | 'text';
} {
  return {
    accessibilityLabel: label,
    ...(hint && { accessibilityHint: hint }),
    ...(role && { accessibilityRole: role }),
  };
}

/**
 * Common accessibility labels for reuse
 */
export const accessibilityLabels = {
  // Navigation
  home: 'Home',
  search: 'Search',
  sell: 'Sell',
  inbox: 'Inbox',
  profile: 'Profile',

  // Actions
  like: 'Like',
  unlike: 'Unlike',
  save: 'Save',
  unsave: 'Remove from saved',
  share: 'Share',
  more: 'More options',

  // Product
  productImage: 'Listing image',
  sellerAvatar: 'Seller avatar',
  price: 'Price',

  // Profile
  editProfile: 'Edit profile',
  changePhoto: 'Change profile photo',
  followers: 'Followers',
  following: 'Following',
} as const;