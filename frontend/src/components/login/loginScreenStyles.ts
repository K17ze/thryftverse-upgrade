import { StyleSheet } from 'react-native';
import type { ThemeColors } from '../../theme/ThemeContext';
import { Control, DockConstants, LetterSpacing, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

/** Screen-level styles for LoginScreen — extracted verbatim to keep the
 *  orchestrator under the 400-LOC charter. Shared by the screen and the
 *  login section components so every key resolves identically. */
export function createLoginScreenStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: { paddingHorizontal: Space.md, paddingTop: Space.sm, paddingBottom: Space.xs },
  backBtn: { width: Control.hit, height: Control.hit, borderRadius: Radius.xxl, alignItems: 'center', justifyContent: 'center' },
  backBtnSpacer: { width: Control.hit, height: Control.hit },

  keyboardWrap: { flex: 1 },
  content: { flex: 1 },
  contentContainer: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingHorizontal: Space.lg,
    paddingTop: Space.sm,
    paddingBottom: Space.lg },
  title: { fontSize: TypographyV2.display.size, fontFamily: TypographyV2.display.fontFamily, color: colors.textPrimary, lineHeight: TypographyV2.display.lineHeight, letterSpacing: TypographyV2.display.letterSpacing, marginBottom: Space.md },

  form: { marginBottom: Space.lg },
  inputGroup: { marginBottom: Space.md },

  forgotBtn: { alignSelf: 'flex-start', marginTop: Space.sm, minHeight: Control.row, justifyContent: 'center' },
  forgotText: { color: colors.textSecondary, fontSize: TypographyV2.body.size, fontFamily: TypographyV2.body.fontFamily, textDecorationLine: 'underline' },
  // Primary action — the dominant CTA. One radius grammar (full) shared with
  // every full-width action in the auth flow.
  primaryBtn: { backgroundColor: colors.brand, minHeight: DockConstants.primaryButtonHeight, borderRadius: Radius.full, borderWidth: 0, marginTop: Space.md + 2 },
  socialDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smPlus,
    marginTop: Space.md + 2,
    marginBottom: Space.sm },
  socialDividerLine: {
    flex: 1,
    height: Stroke.hairline,
    backgroundColor: colors.border },
  socialDividerText: {
    color: colors.textMuted,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textTransform: 'uppercase',
    letterSpacing: LetterSpacing.caps },
  socialGroup: {
    gap: Space.smPlus,
    marginBottom: Space.sm },
  socialFullBtn: {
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
  socialFullText: {
    color: colors.textPrimary,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
 },
  socialBtnDisabled: { opacity: 0.7 },
  dividerRow: {
    marginTop: Space.md + 2,
    marginBottom: Space.smMd,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smPlus },
  dividerLine: {
    flex: 1,
    height: Stroke.hairline,
    backgroundColor: colors.border },
  dividerText: {
    color: colors.textMuted,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textTransform: 'uppercase',
    letterSpacing: LetterSpacing.caps },
  // OTP + magic-link are alternate paths — quiet underlined links, same
  // grammar as "Forgot password?", not a third row of contained buttons.
  otpRequestBtn: {
    minHeight: Control.row,
    borderRadius: Radius.full,
    borderWidth: 0,
    backgroundColor: 'transparent' },
  otpRequestText: {
    color: colors.textSecondary,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    textDecorationLine: 'underline' },
  otpGroup: {
    marginTop: Space.sm + 6,
    gap: Space.smPlus },
  twoFactorGroup: {
    marginBottom: Space.md,
    gap: Space.sm },
  twoFactorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    marginBottom: Space.xs },
  twoFactorIcon: {
    width: Control.chrome,
    height: Control.chrome,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center' },
  twoFactorTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing },
  twoFactorHint: {
    color: colors.textMuted,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginBottom: Space.xxs },
  magicLinkBtn: {
    minHeight: Control.row,
    borderRadius: Radius.full,
    borderWidth: 0,
    backgroundColor: 'transparent',
    marginTop: Space.xs },
  magicLinkText: {
    color: colors.textSecondary,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    textDecorationLine: 'underline' },
  otpVerifyBtn: {
    minHeight: DockConstants.primaryButtonHeight,
    borderRadius: Radius.full,
    borderWidth: 0,
    backgroundColor: colors.brand },
  otpVerifyText: {
    color: colors.textInverse,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  otpTwoFactorGroup: {
    marginTop: Space.sm,
    gap: Space.sm },
  otpTwoFactorBody: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    lineHeight: TypographyV2.meta.lineHeight },
  otpTwoFactorToggle: {
    alignSelf: 'flex-start',
    paddingVertical: Space.xs,
    minHeight: Control.row,
    justifyContent: 'center' },
  otpTwoFactorToggleText: {
    color: colors.textSecondary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textDecorationLine: 'underline' },
  otpTwoFactorCancel: {
    alignSelf: 'center',
    paddingVertical: Space.xs,
    paddingHorizontal: Space.md,
    minHeight: Control.row,
    justifyContent: 'center' },
  otpTwoFactorCancelText: {
    color: colors.textSecondary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },

  footer: { paddingTop: Space.sm, position: 'relative' },
  infoText: { color: colors.successText, fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily, textAlign: 'center', marginBottom: Space.smMd },
  errorText: { color: colors.dangerText, fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily, textAlign: 'center', marginBottom: Space.smMd },
  primaryBtnDisabled: { opacity: 0.45 },
  // The label follows the same published component as the box above it.
  // Design.md:213 `components.button-primary` is brand fill, text-inverse label at
  // body-strong, `{rounded.full}`, 52px; `primaryBtn` already draws the box and the
  // height from those tokens, so the label reading body (14/400) was the half that
  // had drifted — the sign-up wall's CTA read body/bold and the creator publish CTA
  // read body-strong, three label grammars for one published component.
  primaryText: { color: colors.textInverse, fontSize: TypographyV2.bodyStrong.size, fontFamily: TypographyV2.bodyStrong.fontFamily, letterSpacing: TypographyV2.bodyStrong.letterSpacing },
  switchRow: {
    marginTop: Space.sm + 6,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: Space.xsSm },
  switchText: {
    color: colors.textSecondary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  switchLink: {
    color: colors.textPrimary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textDecorationLine: 'underline' },
  switchLinkTarget: { minHeight: Control.row, justifyContent: 'center' } });
}
