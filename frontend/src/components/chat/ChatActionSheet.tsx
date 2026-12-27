import React, { useMemo } from "react";
import { TypographyV2 } from '../../theme/typography.v2';import { View, Text, StyleSheet, Pressable } from "react-native";
import { Space, Radius } from "../../theme/designTokens";
import { useAppTheme } from "../../theme/ThemeContext";
import { AnimatedPressable } from "../AnimatedPressable";
import { AppIcon } from "../common/AppIcon";
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Control } from '../../theme/designTokens';
import { BottomSheet } from '../BottomSheet';

// "location" was removed: no expo-location dependency, no backend message
// type, and no consumer of pendingLocation ever existed — the sheet never
// rendered the row, so the only reachable behaviour was a "coming soon" toast.
export type ChatAction = "gallery" | "camera" | "document" | "agent" | "offer" | "private_offer" | "share_listing";

interface ChatActionSheetProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (action: ChatAction) => void;
  hasLinkedListing?: boolean;
  isSeller?: boolean;
  hideDocument?: boolean;
  /** Hides "Share listing" where no listing-share send path exists (DM chat). */
  hideShareListing?: boolean;
  /** Hides the "Add assistant" (chat agent) entry when the user has turned
   *  chat agents off in AI preferences — the sheet must not offer an entry
   *  whose picker is suppressed upstream (no dead controls). */
  hideAgent?: boolean;
  /** The seller's private-offer entry — the buyer-side "Make an offer" row's
   *  sibling. Rendered only when the caller passes it (a seller, in a 1:1
   *  thread with a resolved partner, on a linked listing); undefined renders
   *  no row, so a group thread or a buyer never sees a dead control. */
  onSendPrivateOffer?: () => void;
}

interface ActionDef {
  id: ChatAction;
  icon: React.ComponentProps<typeof AppIcon>['name'];
  label: string;
  description: string;
  disabled?: boolean;
  disabledReason?: string;
}

export function ChatActionSheet({
  visible,
  onClose,
  onSelect,
  hasLinkedListing = false,
  isSeller = false,
  hideDocument = false,
  hideShareListing = false,
  hideAgent = false,
  onSendPrivateOffer,
}: ChatActionSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const actions = useMemo<ActionDef[]>(
    () => [
      {
        id: "gallery",
        icon: "images-outline",
        label: t('attachments.photoAndVideo'),
        description: t('attachments.chooseFromLibrary') },
      {
        id: "camera",
        icon: "camera-outline",
        label: t('attachments.camera'),
        description: t('attachments.takePhotoOrVideo') },
      ...(hideDocument
        ? []
        : [
            {
              id: "document" as ChatAction,
              icon: "document-attach-outline" as const,
              label: t('attachments.file'),
              description: t('attachments.fileDescription') },
          ]),
      ...(hasLinkedListing && !isSeller
        ? [
            {
              id: "offer" as ChatAction,
              icon: "offer" as const,
              label: t('attachments.makeOffer'),
              description: t('attachments.offerDescription') },
          ]
        : []),
      // The seller's side of the same rail: one restrained entry, not a
      // toolbar. Gated on the caller passing the handler — a buyer, a group
      // thread, or an unlinked conversation never renders the row.
      ...(hasLinkedListing && isSeller && onSendPrivateOffer
        ? [
            {
              id: "private_offer" as ChatAction,
              icon: "offer" as const,
              label: t('attachments.sendPrivateOffer'),
              description: t('attachments.sendPrivateOfferDescription') },
          ]
        : []),
      ...(hasLinkedListing && !hideShareListing
        ? [
            {
              id: "share_listing" as ChatAction,
              icon: "bag-handle-outline" as const,
              label: t('attachments.shareListing'),
              description: t('attachments.shareListingDescription') },
          ]
        : []),
      ...(hideAgent
        ? []
        : [
            {
              id: "agent" as ChatAction,
              icon: 'bulb-outline' as const,
              label: t('agentPicker.addAssistant'),
              description: t('agentPicker.addAssistantDescription') },
          ]),
    ],
    [t, hasLinkedListing, isSeller, hideDocument, hideShareListing, hideAgent, onSendPrivateOffer],
  );

  return (
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.65} scrollable={false}>
      <View style={styles.content}>
        {/* Attachment choices are a menu, not a list of buttons — the same role
         *  grammar MessageContextMenu.tsx:97, LookOverflowMenu.tsx:70 and
         *  PosterOptionsMenu.tsx:54 use. The visible "Attach" title already names the
         *  group, so no container label is authored on top of it. */}
        <View
          style={styles.menu}
          accessibilityRole="menu"
          onAccessibilityEscape={onClose}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>{t('attachments.actionSheetTitle')}</Text>
            <Text style={[styles.subtitle, { color: colors.textMuted }]}>
              {t('attachments.actionSheetSubtitle')}
            </Text>
          </View>

          <View style={styles.list}>
            {actions.map((action) => (
              <AnimatedPressable
                key={action.id}
                style={[styles.row, { backgroundColor: colors.surfaceAlt }, action.disabled && styles.rowDisabled]}
                onPress={() => {
                  if (action.disabled) return;
                  onSelect(action.id);
                  onClose();
                }}
                activeOpacity={0.7}
                scaleValue={action.disabled ? 1 : 0.98}
                hapticFeedback={action.disabled ? undefined : "light"}
                accessibilityRole="menuitem"
                accessibilityLabel={action.label}
                accessibilityHint={action.description}
                accessibilityState={action.disabled ? { disabled: true } : undefined}
                disabled={action.disabled}
              >
                <AppIcon
                  name={action.icon}
                  size="standard"
                  color={action.disabled ? 'textMuted' : 'brand'}
                  decorative
                />
                <View style={styles.rowText}>
                  <Text
                    style={[
                      styles.rowLabel,
                      { color: colors.textPrimary },
                      action.disabled && { color: colors.textMuted },
                    ]}
                  >
                    {action.label}
                  </Text>
                  <Text style={[styles.rowDescription, { color: colors.textMuted }]}>
                    {action.description}
                  </Text>
                </View>
                {action.disabled ? (
                  <View style={[styles.disabledBadge, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
                    <Text style={[styles.disabledBadgeText, { color: colors.textMuted }]}>
                      {action.disabledReason}
                    </Text>
                  </View>
                ) : (
                  <AppIcon
                    concept="chevron-right"
                    size="compact"
                    color="textMuted"
                    decorative
                  />
                )}
              </AnimatedPressable>
            ))}
          </View>

          <Pressable
            style={[styles.cancelBtn, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('common.cancel')}
          >
            <Text style={[styles.cancelText, { color: colors.textPrimary }]}>
              {t('common.cancel')}
            </Text>
          </Pressable>
        </View>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingBottom: Space.xxl,
  },
  menu: {
    paddingHorizontal: Space.md,
    gap: Space.md,
  },
  header: {
    marginBottom: Space.xs },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  subtitle: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.xxs },
  list: {
    gap: Space.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.smMd,
    paddingVertical: Space.smPlus,
    paddingHorizontal: Space.smPlus,
    borderRadius: Radius.lg },
  rowDisabled: {
    opacity: 0.6 },
  rowText: {
    flex: 1,
    gap: Space.xxs },
  rowLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily },
  rowDescription: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  disabledBadge: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth },
  disabledBadgeText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  cancelBtn: {
    borderRadius: Radius.lg,
    paddingVertical: Space.md + 2,
    alignItems: "center",
    marginTop: Space.sm,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row,
    justifyContent: "center" },
  cancelText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily } });
