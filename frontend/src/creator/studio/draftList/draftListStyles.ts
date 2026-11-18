/**
 * draftListStyles — StyleSheet factory for CreatorDraftListScreen.
 * Extracted verbatim from CreatorDraftListScreen.tsx; consumed by the
 * screen orchestrator and the extracted components under draftList/.
 */
import { StyleSheet } from 'react-native';
import { Space, Radius, Typography, Control } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import type { ThemeColors } from '../../../theme/ThemeContext';

export function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.sm,
    paddingVertical: Space.sm },
  backBtn: {
    width: Control.hit,
    height: Control.hit,
    justifyContent: 'center',
    alignItems: 'center' },
  organizeBtn: {
    width: Control.hit,
    height: Control.hit,
    justifyContent: 'center',
    alignItems: 'center' },
  headerTitle: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.screenTitle.size,
    color: colors.textPrimary },
  searchInput: {
    flex: 1,
    minWidth: 0,
    marginLeft: Space.md,
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.body.size,
    color: colors.textPrimary,
    paddingVertical: Space.xs },
  headerActionBtn: {
    width: Control.hit,
    height: Control.hit,
    justifyContent: 'center',
    alignItems: 'center' },
  // ── Folder tab bar ──
  folderTabBar: {
    flexDirection: 'row',
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs },
  // ── Sort bar ──
  sortBar: {
    flexDirection: 'row',
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs },
  listContent: {
    paddingTop: Space.md,
    paddingHorizontal: Space.xs,
    paddingBottom: Space.md },
  // ── Draft grid tile ──
  draftCard: {
    // Column gutter — pairs with listContent's Space.xs edge padding so
    // media wells align with the folder tabs and keep a 16px gap.
    marginHorizontal: Space.xs,
    marginBottom: Space.md },
  draftMediaWell: {
    borderRadius: Radius.md,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center' },
  draftBadge: {
    position: 'absolute',
    left: Space.xs,
    bottom: Space.xs,
    width: 22,
    height: 22,
    borderRadius: Radius.full,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center' },
  selectionCheck: {
    position: 'absolute',
    top: Space.xs,
    left: Space.xs,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center' },
  draftMoreBtn: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: Control.hit,
    height: Control.hit,
    alignItems: 'flex-end',
    justifyContent: 'flex-start' },
  draftMoreChrome: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Space.xs,
    marginRight: Space.xs },
  draftCardMeta: {
    paddingTop: Space.xs,
    gap: Space.xxs },
  draftCardTitle: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.bodyStrong.size,
    color: colors.textPrimary },
  draftCardSub: {
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.meta.size,
    color: colors.textSecondary },
  // ── Empty state ──
  emptyState: {
    alignItems: 'center',
    paddingVertical: Space.xl * 2,
    gap: Space.md },
  emptyTitle: {
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.body.size,
    color: colors.textMuted,
    textAlign: 'center' },
  emptySubtitle: {
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: Space.xs },
  emptyCtaText: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.body.size,
    color: colors.brand } });
}
