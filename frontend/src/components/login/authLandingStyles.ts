import { StyleSheet } from 'react-native';
import { Typography, Radius, Space, Stroke, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { ThemeColors } from '../../theme/ThemeContext';

export function createAuthLandingStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background },
  safeArea: {
    flex: 1,
    justifyContent: 'flex-end' },
  // Wordmark — top-left, restrained. No giant centered title.
  wordmark: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: Typography.family.extrabold,
    color: colors.textPrimary,
    letterSpacing: -0.5,
    paddingHorizontal: Space.lg,
    paddingTop: Space.xxl },
  footer: {
    paddingHorizontal: Space.lg,
    paddingBottom: Space.xxl,
    gap: Space.sm + 2 },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs + 2,
    marginHorizontal: Space.lg,
    marginBottom: Space.xs + 2,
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
  twoFactorNotice: {
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md + 2,
    marginHorizontal: Space.lg,
    marginBottom: Space.xs + 2,
    borderRadius: Radius.lg,
    backgroundColor: colors.surface,
    borderWidth: Stroke.standard,
    borderColor: colors.border },
  twoFactorNoticeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 2,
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
    marginBottom: Space.sm + 2 },
  twoFactorNoticePrimaryBtn: {
    backgroundColor: colors.brand,
    minHeight: 52,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  twoFactorNoticePrimaryText: {
    color: colors.textInverse,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: 0.2 },
  twoFactorNoticeCancel: {
    alignSelf: 'center',
    marginTop: Space.sm,
    paddingVertical: Space.xs,
    paddingHorizontal: Space.md,
    minHeight: Control.hit,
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
    minHeight: Control.hit,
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
  // Primary social buttons — Apple + Google. Full-width, clear hierarchy.
  socialFullBtn: {
    flexDirection: 'row',
    minHeight: 52,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm + 2,
    backgroundColor: colors.surface,
    borderWidth: Stroke.standard,
    borderColor: colors.border },
  socialFullText: {
    color: colors.textPrimary,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: 0.1 },
  socialBtnDisabled: {
    opacity: 0.7 },
  // Secondary paths — text links, not pills. Creates clear hierarchy.
  textLinkBtn: {
    minHeight: Control.hit,
    paddingVertical: Space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Space.xs },
  textLinkText: {
    color: colors.textSecondary,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  primaryEmailButton: {
    minHeight: 52,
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
  termsLink: {
    color: colors.textSecondary,
    fontFamily: Typography.family.semibold,
    textDecorationLine: 'underline' },
  devBypassBtn: {
    marginTop: Space.smMd,
    paddingVertical: Space.sm + 2,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
    backgroundColor: colors.successSubtle,
    borderWidth: Stroke.standard,
    borderColor: colors.successBorder,
    alignSelf: 'center' },
  devBypassText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.successText,
    textAlign: 'center' } });
}
