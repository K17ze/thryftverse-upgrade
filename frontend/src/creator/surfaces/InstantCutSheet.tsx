/**
 * InstantCutSheet — Snapchat Quick Cut equivalent for Thryftverse.
 *
 * Takes a set of selected media assets, auto-composes the best layout,
 * and presents an instant preview with a one-tap publish path.
 *
 * The thesis (Snapchat Quick Cut, Dec 2025): "choose your media and go" —
 * zero-timeline path for the casual majority. The user picks photos/clips,
 * Instant Cut picks the best layout, renders a preview, and publishes.
 *
 * Advanced users can still enter the full Look/Poster composer for
 * timeline editing — Instant Cut is the fast path, not the only path.
 */
import React, { useMemo, useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
} from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Control, Elevation, Stroke } from '../../theme/designTokens';
import { AppIcon } from '../../components/common/AppIcon';
import { TypographyV2 } from '../../theme/typography.v2';
import { useHaptic } from '../../hooks/useHaptic';
import { autoCompose } from '../look/layout/autoCompose';
import { LayoutPreviewRenderer } from '../look/layout/LayoutPreviewRenderer';
import { SheetContainer } from '../shared/CreatorAnimations';
import { SheetChrome, useSheetContentWidth } from '../shared/sheetChrome';

interface InstantCutSheetProps {
  visible: boolean;
  assetUris: string[];
  onClose: () => void;
  onPublish: (layoutId: string) => void;
  /** Optional: open the full composer with the current layout. */
  onOpenEditor?: (layoutId: string) => void;
}

export function InstantCutSheet({
  visible,
  assetUris,
  onClose,
  onPublish,
  onOpenEditor,
}: InstantCutSheetProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const sheetContentWidth = useSheetContentWidth();

  const [selectedLayoutId, setSelectedLayoutId] = useState<string | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);

  // Auto-compose layouts from the selected assets
  const { defaultLayout, alternatives } = useMemo(
    () => autoCompose(assetUris, sheetContentWidth, sheetContentWidth * 0.8),
    [assetUris, sheetContentWidth],
  );

  const allLayouts = useMemo(
    () => [defaultLayout, ...alternatives],
    [defaultLayout, alternatives],
  );

  // Select the default layout on open
  React.useEffect(() => {
    if (visible) {
      setSelectedLayoutId(defaultLayout.id);
    }
  }, [visible, defaultLayout.id]);

  const selectedLayout = useMemo(
    () => allLayouts.find((l) => l.id === selectedLayoutId) ?? defaultLayout,
    [allLayouts, selectedLayoutId, defaultLayout],
  );

  // Preview canvas dimensions
  const previewWidth = sheetContentWidth - Space.lg * 2;
  const previewHeight = previewWidth * 0.8;

  const handlePublish = useCallback(() => {
    haptic.medium();
    setIsPublishing(true);
    // The parent handles the actual publish flow (export → upload → publish)
    onPublish(selectedLayout.id);
    setIsPublishing(false);
  }, [haptic, onPublish, selectedLayout.id]);

  const handleOpenEditor = useCallback(() => {
    haptic.light();
    onOpenEditor?.(selectedLayout.id);
  }, [haptic, onOpenEditor, selectedLayout.id]);

  return (
    <SheetContainer visible={visible} onClose={onClose}>
      {/* SheetContainer owns the modal chrome; this header is content-specific
          because Instant Cut needs its asset-count subtitle and close icon. */}
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.title}>Instant Cut</Text>
          <Text style={styles.subtitle}>
            {assetUris.length} {assetUris.length === 1 ? 'photo' : 'photos'} · auto-composed
          </Text>
        </View>
        <Pressable
          style={styles.closeButton}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close instant cut"
          accessibilityHint="Closes the instant cut sheet"
        >
          <AppIcon concept="close" size="standard" color="textPrimary" decorative />
        </Pressable>
      </View>

      {/* Preview — the auto-composed layout with real asset thumbnails */}
      <View style={[styles.previewWrap, { width: previewWidth, height: previewHeight }]}>
        <LayoutPreviewRenderer
          layout={selectedLayout}
          assetUris={assetUris}
          width={previewWidth}
          height={previewHeight}
        />
      </View>

      {/* Layout alternatives — horizontal scroll */}
      {alternatives.length > 0 ? (
        <View style={styles.alternativesSection}>
          <Text style={styles.alternativesLabel}>Try a layout</Text>
          <View style={styles.alternativesRow}>
            {allLayouts.map((layout) => {
              const isSelected = layout.id === selectedLayoutId;
              return (
                <Pressable
                  key={layout.id}
                  onPress={() => {
                    setSelectedLayoutId(layout.id);
                    haptic.selection();
                  }}
                  style={[
                    styles.altThumb,
                    isSelected && { borderColor: colors.brand, borderWidth: Stroke.emphasis },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Layout: ${layout.name}`}
                  accessibilityHint="Applies this layout"
                  accessibilityState={{ selected: isSelected }}
                >
                  <LayoutPreviewRenderer
                    layout={layout}
                    assetUris={assetUris}
                    width={56}
                    height={45}
                  />
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {/* Actions */}
      <View style={styles.actionsRow}>
        {onOpenEditor ? (
          <Pressable
            style={styles.secondaryBtn}
            onPress={handleOpenEditor}
            accessibilityRole="button"
            accessibilityLabel="Open in editor"
            accessibilityHint="Opens the cut in the full editor"
          >
            <AppIcon concept="edit" size="compact" color="textPrimary" decorative />
            <Text style={styles.secondaryBtnText}>Edit</Text>
          </Pressable>
        ) : null}
        <Pressable
          style={[styles.primaryBtn, { backgroundColor: colors.brand }]}
          onPress={handlePublish}
          disabled={isPublishing}
          accessibilityRole="button"
          accessibilityLabel="Publish instant cut"
          accessibilityHint="Opens the publish flow"
        >
          {isPublishing ? (
            <ActivityIndicator size="small" color={colors.textInverse} />
          ) : (
            <>
              <AppIcon concept="send" variant="filled" size="sm" color="textInverse" decorative />
              <Text style={styles.primaryBtnText}>Publish</Text>
            </>
          )}
        </Pressable>
      </View>
    </SheetContainer>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Space.lg,
      paddingVertical: Space.sm,
      minHeight: SheetChrome.header.minHeight,
    },
    headerText: {
      flex: 1,
    },
    title: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary,
    },
    subtitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      marginTop: Space.xxs,
    },
    closeButton: {
      alignItems: 'center',
      justifyContent: 'center',
      minWidth: SheetChrome.done.minWidth,
      minHeight: SheetChrome.done.minHeight,
    },
    previewWrap: {
      alignSelf: 'center',
      borderRadius: Radius.lg,
      overflow: 'hidden',
      marginVertical: Space.md,
      ...Elevation.card,
    },
    alternativesSection: {
      paddingHorizontal: Space.lg,
      marginBottom: Space.md,
    },
    alternativesLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      marginBottom: Space.sm,
      letterSpacing: TypographyV2.meta.letterSpacing,
    },
    alternativesRow: {
      flexDirection: 'row',
      gap: Space.sm,
    },
    altThumb: {
      width: 60,
      height: 48,
      borderRadius: Radius.sm,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
    },
    actionsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      paddingHorizontal: Space.lg,
    },
    secondaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingVertical: Space.md,
      paddingHorizontal: Space.lg,
      borderRadius: Radius.full,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      minHeight: Control.row,
    },
    secondaryBtnText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary,
    },
    primaryBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xs,
      paddingVertical: Space.md,
      borderRadius: Radius.full,
      minHeight: Control.row,
    },
    primaryBtnText: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textInverse,
    },
  });
}
