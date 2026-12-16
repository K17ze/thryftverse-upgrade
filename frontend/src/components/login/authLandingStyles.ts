import { StyleSheet } from 'react-native';
import { Control, DockConstants, LetterSpacing, Radius, Space, Stroke, Typography } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { ThemeColors } from '../../theme/ThemeContext';

export function createAuthLandingStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background },
  safeArea: {
    flex: 1 },
  // Wordmark — top-left, restrained. The only identity element above the hero.
  wordmark: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: Typography.family.extrabold,
    color: colors.textPrimary,
    paddingHorizontal: Space.lg,
    paddingTop: Space.xxl },
  // Hero — the dominant object. A single typographic statement anchored just
  // above the actions, so the screen reads bottom-up: brand, promise, entry.
  hero: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingHorizontal: Space.lg,
    paddingBottom: Space.xl },
  heroHeadline: {
    fontSize: TypographyV2.display.size,
    fontFamily: TypographyV2.display.fontFamily,
    color: colors.textPrimary,
    lineHeight: TypographyV2.display.lineHeight,
    letterSpacing: TypographyV2.display.letterSpacing,
    marginBottom: Space.smPlus,
    maxWidth: 300 },
  heroSupport: {
    fontSize: TypographyV2.bodyCopy.size,
    fontFamily: TypographyV2.bodyCopy.fontFamily,
    color: colors.textSecondary,
    lineHeight: TypographyV2.bodyCopy.lineHeight,
    maxWidth: 300 },
  footer: {
    paddingHorizontal: Space.lg,
    paddingBottom: Space.xxl,
    gap: Space.smPlus },
  // Offline notice — quiet text+icon line, no panel. Sign-in still attempts;
  // the notice only explains why a tap may fail before the user asks.
  offlineNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xsSm,
    marginBottom: Space.xs },
  offlineNoticeText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.warningText,
    lineHeight: TypographyV2.meta.lineHeight },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xsSm,
    marginHorizontal: Space.lg,
    marginBottom: Space.xsSm,
    borderRadius: Radius.lg,
    backgroundColor: colors.dangerSubtle,
    borderWidth: Stroke.standard,
    borderColor: colors.dangerBorder },
  errorBannerText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.dangerText,
    lineHeight: TypographyV2.meta.lineHeight },
  // Session-death resume line — the offline notice's quiet grammar
  // (text+icon line, no panel), warning tone: the bid was interrupted and
  // its outcome is genuinely unknown, not failed.
  resumeNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xsSm,
    marginHorizontal: Space.lg,
    marginBottom: Space.xsSm },
  resumeNoticeText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    lineHeight: TypographyV2.meta.lineHeight },
  twoFactorNotice: {
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md + 2,
    marginHorizontal: Space.lg,
    marginBottom: Space.xsSm,
    borderRadius: Radius.lg,
    backgroundColor: colors.surface,
    borderWidth: Stroke.standard,
    borderColor: colors.border },
  twoFactorNoticeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    marginBottom: Space.xs },
  twoFactorNoticeIcon: {
    width: Control.icon,
    height: Control.icon,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center' },
  twoFactorNoticeTitle: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing },
  twoFactorNoticeBody: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    lineHeight: TypographyV2.meta.lineHeight,
    marginBottom: Space.smPlus },
  twoFactorNoticePrimaryBtn: {
    backgroundColor: colors.brand,
    minHeight: DockConstants.primaryButtonHeight,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  twoFactorNoticePrimaryText: {
    color: colors.textInverse,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
 },
  twoFactorNoticeCancel: {
    alignSelf: 'center',
    marginTop: Space.sm,
    paddingVertical: Space.xs,
    paddingHorizontal: Space.md,
    minHeight: Control.row,
    justifyContent: 'center' },
  twoFactorNoticeCancelText: {
    color: colors.textSecondary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  twoFactorNoticeInput: {
    marginBottom: Space.sm },
  twoFactorNoticeToggle: {
    alignSelf: 'flex-start',
    paddingVertical: Space.xs,
    paddingHorizontal: Space.xs,
    marginBottom: Space.xs,
    minHeight: Control.row,
    justifyContent: 'center' },
  twoFactorNoticeToggleText: {
    color: colors.textSecondary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textDecorationLine: 'underline' },
  twoFactorNoticeError: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.dangerText,
    lineHeight: TypographyV2.meta.lineHeight,
    marginBottom: Space.sm },
  // ── Provider buttons — native grammar, not one generic pill ──
  // Apple HIG: the Apple button must be at least as prominent as other
  // providers, so it takes the solid slot. Foreground/background invert with
  // the theme: black button + white glyph in light mode, white + black in
  // dark — which is exactly what Apple's own style guide prescribes.
  appleBtn: {
    flexDirection: 'row',
    minHeight: DockConstants.primaryButtonHeight,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.smPlus,
    backgroundColor: colors.textPrimary },
  appleBtnText: {
    color: colors.background,
    fontSize: TypographyV2.body.size,
    fontFamily: Typography.family.semibold,
 },
  googleBtn: {
    flexDirection: 'row',
    minHeight: DockConstants.primaryButtonHeight,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.smPlus,
    backgroundColor: colors.surface,
    borderWidth: Stroke.standard,
    borderColor: colors.border },
  googleBtnText: {
    color: colors.textPrimary,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
 },
  socialBtnDisabled: {
    opacity: 0.7 },
  // Email entry — same geometry as the social capsules, outline treatment
  // only. Depop welcome evidence (observation-depop-welcome-2026-10-16):
  // secondary actions keep identical width/height/radius; hierarchy is
  // expressed by fill vs. stroke, never by shrinking the control.
  emailBtn: {
    flexDirection: 'row',
    minHeight: DockConstants.primaryButtonHeight,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.smPlus,
    backgroundColor: 'transparent',
    borderWidth: Stroke.standard,
    borderColor: colors.border },
  emailBtnText: {
    color: colors.textPrimary,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
 },
  // "or" — bare centred text, no rules either side (Depop welcome evidence:
  // hierarchy through absence, not ornament).
  orSeparator: {
    alignSelf: 'center',
    color: colors.textMuted,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginVertical: Space.xxs },
  // Secondary paths — text links, not pills. Creates clear hierarchy.
  textLinkBtn: {
    minHeight: Control.row,
    paddingVertical: Space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Space.xs },
  textLinkText: {
    color: colors.textSecondary,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  primaryEmailButton: {
    minHeight: DockConstants.primaryButtonHeight,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.full,
    backgroundColor: colors.brand },
  magicLinkLoadingText: {
    color: colors.textSecondary,
    fontSize: TypographyV2.meta.size,
    textAlign: 'center',
    fontFamily: TypographyV2.meta.fontFamily,
    paddingHorizontal: Space.lg,
    marginBottom: Space.sm },
  termsText: {
    color: colors.textMuted,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center',
    lineHeight: TypographyV2.meta.lineHeight,
    marginTop: Space.sm },
  // Legal links read by weight, not hue — Depop welcome evidence: on a
  // coloured field the link affordance is bold, not colour or underline.
  termsLink: {
    color: colors.textMuted,
    fontFamily: Typography.family.semibold },
  // Dev bypass — debug chrome, not product chrome. A muted glyph + meta line
  // with a transparent hit area; it reads as tooling, not as a feature.
  devBypassBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xsSm,
    alignSelf: 'center',
    marginTop: Space.xs,
    paddingHorizontal: Space.md,
    minHeight: Control.row },
  devBypassText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase',
    textAlign: 'center' } });
}
