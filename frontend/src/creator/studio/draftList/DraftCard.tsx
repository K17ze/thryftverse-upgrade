/**
 * DraftCard — one draft tile in the CreatorDraftListScreen thumbnail
 * grid. The dominant object is the draft's own composition rendered
 * through CreatorCanvas at its authored aspect ratio. Title + meta sit
 * flat below the media without additional card chrome.
 *
 * Interaction model (Pinterest/Snapchat drafts convention):
 *  - tap opens the draft (normal mode) or toggles selection
 *  - long-press enters selection mode with this draft selected
 *  - selection mode shows check chrome on every tile and hides the
 *    per-draft overflow affordance; bulk delete/move lives in the
 *    header while selecting
 */
import React from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { Control, HitSlop, Stroke } from '../../../theme/designTokens';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { ThemeColors } from '../../../theme/ThemeContext';
import type { DraftLibraryItem } from './useDraftLibrary';
import { formatRelativeTime } from '../../../utils/dateFormat';
import { CreatorCanvas } from '../../canvas/CreatorCanvas';
import type { CreatorDocument } from '../../core/projectStore/composition';
import { resolveCoverPage } from '../../core/projectStore/composition/coverSelection';
import type { createStyles } from './draftListStyles';

// Chrome floating on arbitrary draft imagery — media-overlay roles are
// theme-independent by design (see Design.md media grammar).
const SCRIM = 'rgba(0,0,0,0.55)';
const SCRIM_STRONG = 'rgba(0,0,0,0.72)';

interface DraftCardProps {
  item: DraftLibraryItem;
  doc: CreatorDocument | null | undefined;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  /** Column width in px — drives both tile and canvas sizing. */
  cardWidth: number;
  /** True when this draft is part of the active multi-selection. */
  selected: boolean;
  /** True while the list is in selection (bulk-action) mode. */
  selectionMode: boolean;
  /** Tap — open draft, or toggle selection when selectionMode. */
  onPress: () => void;
  /** Long-press — enter selection mode with this draft selected. */
  onLongPress: () => void;
  /** Overflow menu — open / duplicate / delete for this draft. */
  onMore: () => void;
}

export function DraftCard({
  item,
  doc,
  colors,
  styles,
  cardWidth,
  selected,
  selectionMode,
  onPress,
  onLongPress,
  onMore }: DraftCardProps) {
  const { t } = useAppTranslation('creator');
  const quarantined = !!item.quarantinedAt;

  // The draft's cover page — the frame the creator chose to represent the
  // draft (publish review's cover strip), clamped into bounds. Falls back
  // to the first page when no cover was chosen. The tile must show the
  // same frame the published story will lead with, not whichever page
  // happens to sort first.
  const coverPage = doc ? resolveCoverPage(doc) : null;

  // Fit the complete authored composition inside the grid's square media
  // well. The two-column list is row-based, so variable-height media would
  // leave large gaps beside drafts with a different aspect ratio.
  const aspectRatio = doc?.canvas.aspectRatio ?? (item.type === 'look' ? 0.8 : 9 / 16);
  const thumbWidth = Math.min(cardWidth, cardWidth * aspectRatio);
  const fittedThumbHeight = thumbWidth / aspectRatio;
  const mediaHeight = cardWidth;

  return (
    <AnimatedPressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={[styles.draftCard, { width: cardWidth }]}
      accessibilityRole="button"
      accessibilityLabel={selectionMode
        ? (selected ? t('draftList.cardDeselectA11y', { title: item.title }) : t('draftList.cardSelectA11y', { title: item.title }))
        : t('draftList.cardOpenA11y', { title: item.title })}
      accessibilityState={{ selected: selectionMode ? selected : undefined }}
      accessibilityHint={selectionMode
        ? t('draftList.cardSelectHint')
        : t('draftList.cardHint')}
    >
      {/* ── Media well ─────────────────────────────────────────── */}
      <View style={[styles.draftMediaWell, { height: mediaHeight, backgroundColor: colors.surfaceAlt }]}>
        {doc && coverPage ? (
          <View style={{ width: thumbWidth, height: fittedThumbHeight }}>
            <CreatorCanvas
              document={doc}
              page={coverPage}
              canvasWidth={thumbWidth}
              canvasHeight={fittedThumbHeight}
              mode="view"
              interactionEnabled={false}
            />
          </View>
        ) : (
          <View
            style={{ width: thumbWidth, height: fittedThumbHeight, alignItems: 'center', justifyContent: 'center' }}
            accessible={quarantined}
            accessibilityLabel={quarantined ? t('drafts.quarantinedBadge') : undefined}
            accessibilityHint={quarantined ? t('drafts.quarantinedHint') : undefined}
          >
            <AppIcon
              // Quarantined drafts (unrecoverable stored payload)
              // badge with a warning glyph instead of the type icon.
              name={quarantined ? 'warning-outline' : item.type === 'look' ? 'shirt-outline' : 'film-outline'}
              size="lg"
              color={quarantined ? 'dangerText' : 'textMuted'}
              decorative
            />
          </View>
        )}

        {/* Quarantine badge — unreadable drafts are never presented as
            ordinary empty drafts; the warning rides on the media. */}
        {quarantined && coverPage && (
          <View
            style={styles.draftBadge}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <AppIcon concept="warning" size="xs" color="mediaOverlayText" decorative />
          </View>
        )}

        {/* Selection check — only rendered while selecting so the
            populated grid stays chrome-free. */}
        {selectionMode && (
          <View
            style={[
              styles.selectionCheck,
              { backgroundColor: selected ? colors.brand : SCRIM },
              !selected && { borderColor: 'rgba(255,255,255,0.65)', borderWidth: Stroke.emphasis },
            ]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {selected && <AppIcon concept="check" size="xs" color="mediaOverlayText" decorative />}
          </View>
        )}

        {/* Per-draft overflow — hidden while selecting so bulk mode
            reads as a distinct interaction state. */}
        {!selectionMode && (
          <AnimatedPressable
            onPress={onMore}
            hitSlop={HitSlop.around(Control.hit)}
            style={styles.draftMoreBtn}
            accessibilityRole="button"
            accessibilityLabel={t('draftList.cardMoreA11y', { title: item.title })}
            accessibilityHint={t('draftList.cardMoreHint')}
          >
            <View style={[styles.draftMoreChrome, { backgroundColor: SCRIM_STRONG }]}>
              <AppIcon concept="more" size="xs" color="mediaOverlayText" decorative />
            </View>
          </AnimatedPressable>
        )}
      </View>

      {/* ── Label block — flat on the canvas, no card chrome ────── */}
      <View style={styles.draftCardMeta}>
        <Text style={styles.draftCardTitle} numberOfLines={1}>
          {item.title}
        </Text>
        <Text style={styles.draftCardSub} numberOfLines={1}>
          {item.type === 'look' ? t('draftList.typeLook') : t('draftList.typePoster')} · {originLabel(item, t)} · {formatRelativeTime(item.updatedAt)}
        </Text>
      </View>
    </AnimatedPressable>
  );
}

function originLabel(item: DraftLibraryItem, t: (key: string) => string): string {
  if (item.origin.kind === 'legacy-device') return t('draftList.sourceDeviceShort');
  if (item.origin.kind === 'guest') return t('draftList.sourceGuestShort');
  return t('draftList.sourceAccountShort');
}
