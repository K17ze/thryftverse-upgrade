import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import type { Listing } from '../../services/listingsApi';
import { CategoryEvidence } from '../commerce';
import { CommerceDetailSection } from '../commerce/detail';
import { CommerceSpecTable } from '../commerce/detail/CommerceSpecTable';
import { resolveEvidenceGroups } from '../../platform/commerce/categoryEvidence';
import { Space, FontFamily, Control, Radius } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { ITEM_DETAIL_DESCRIPTION_LONG_FORM_CHARS, type ItemDetailConditionMeta } from '../../hooks/itemDetail/itemDetailDerived';
import { projectItemSpecifics } from './itemSpecifics';
import { withAlpha } from '../../utils/color';
import { SELLER_SUSTAINABILITY_TAGS } from '../../../../packages/contracts/sustainabilityTags';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { getI18nLocale } from '../../i18n/i18n';

/**
 * Seller-declared sustainability tag ids → their
 * `detail.itemDetails.sustainabilityTags.*` catalogue keys. The contract
 * package carries English labels only; the PDP renders the maintained
 * listing catalogue so the line translates with the rest of the surface.
 * An id missing here renders nothing — the same contract the previous
 * label lookup enforced.
 */
const SUSTAINABILITY_TAG_KEYS: Record<string, string> = {
  'pre-loved': 'preLoved',
  'vintage': 'vintage',
  'sustainable-brand': 'sustainableBrand',
  'upcycled': 'upcycled',
  'plastic-free-packaging': 'plasticFreePackaging',
};

export interface ItemDetailItemDetailsProps {
  /** The resolved listing. */
  item: Listing;
  /** Condition accent + plain-English definition (null when unmapped). */
  conditionMeta: ItemDetailConditionMeta | null;
  /** Progressive-disclosure state for the description block. */
  descriptionExpanded: boolean;
  setDescriptionExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  /** Opens the fullscreen media viewer at the given image index. */
  onOpenViewer: (index: number) => void;
}

/**
 * Zone D — "Item details" section: condition evidence (grade +
 * definition + photo jump), the collapsible description with the
 * gradient fade, the category-evidence attribute groups, and the
 * posted date. Progressive disclosure — sits after trust facts,
 * before shipping.
 */
export function ItemDetailItemDetails({
  item,
  conditionMeta,
  descriptionExpanded,
  setDescriptionExpanded,
  onOpenViewer,
}: ItemDetailItemDetailsProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('listing');

  // Real rendered overflow (F13): collapse is by LINES (numberOfLines=3),
  // so expansion must be offered by lines too — a short description with
  // explicit line breaks still overflows three lines, and a long one-line
  // string never does. A hidden copy measures the true laid-out line count
  // at the same width; the character-length check only survives as the
  // pre-measurement fallback so behaviour never regresses.
  const DESCRIPTION_COLLAPSED_LINES = 3;
  const [measuredDescLines, setMeasuredDescLines] = React.useState(0);
  const descriptionOverflows = measuredDescLines > 0
    ? measuredDescLines > DESCRIPTION_COLLAPSED_LINES
    : (item.description?.length ?? 0) > ITEM_DETAIL_DESCRIPTION_LONG_FORM_CHARS;

  // Seller-declared sustainability tags as a comma-separated metadata
  // line — plain text, not pills: pills are reserved for interactive
  // chips and these tags are inert facts. The contract id list stays the
  // source of truth for which tags exist; the maintained catalogue owns
  // their words.
  const sustainabilityLabels = (item.sustainabilityTags ?? [])
    .map((tag) => {
      if (!SELLER_SUSTAINABILITY_TAGS.some((entry) => entry.id === tag)) return null;
      const suffix = SUSTAINABILITY_TAG_KEYS[tag];
      return suffix ? t(`detail.itemDetails.sustainabilityTags.${suffix}`) : null;
    })
    .filter((label): label is string => label != null);

  return (
    <CommerceDetailSection label={t('detail.itemDetails.sectionLabel')} divider variant="editorial">
      {/* ── Condition evidence ──
          Condition is the primary judgment fact on a second-hand
          listing. Render the grade plus what the grade means inline —
          the buyer should not have to open a sheet to learn what
          "Good" means. The gallery jump below opens the full photo set:
          the listing media contract carries no per-photo role or
          condition tag, so position must never be presented as condition
          evidence — the label stays generic and lands on the first
          photo, not an arbitrary last shot mislabeled as proof (FRESH-09). */}
      {item.condition ? (
        <View
          style={styles.conditionEvidence}
          accessibilityLabel={conditionMeta
            ? t('detail.itemDetails.conditionA11yDefinition', { condition: item.condition, definition: conditionMeta.definition })
            : t('detail.itemDetails.conditionA11y', { condition: item.condition })}
        >
          <View style={styles.conditionEvidenceHeader}>
            <View style={[styles.conditionDot, { backgroundColor: conditionMeta?.color ?? colors.textMuted }]} />
            <Text style={[styles.conditionEvidenceName, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {item.condition}
            </Text>
          </View>
          {conditionMeta ? (
            <Text style={[styles.conditionEvidenceDefinition, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {conditionMeta.definition}
            </Text>
          ) : null}
          {item.images && item.images.length > 1 ? (
            <AnimatedPressable
              style={styles.conditionEvidenceJump}
              scaleValue={0.98}
              hapticFeedback="light"
              onPress={() => {
                // Generic gallery entry — no photo is tagged as condition
                // evidence, so the viewer opens at the start of the set.
                onOpenViewer(0);
              }}
              accessibilityLabel={t('detail.itemDetails.viewAllPhotosA11y')}
              accessibilityRole="button"
            >
              {/* Both glyphs sit inside a labelled control — decorative keeps
                  a private-use codepoint out of the row's accessible name. The
                  trailing chevron is the detail-row affordance size
                  (IconSize.compact), matching the leading glyph's weight. */}
              <AppIcon name="images-outline" size={Control.iconCompact} color="brand" decorative />
              <Text style={[styles.conditionEvidenceJumpText, { color: colors.brand }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {t('detail.itemDetails.viewAllPhotos')}
              </Text>
              <AppIcon concept="forward" size={IconSize.compact} color="brand" decorative />
            </AnimatedPressable>
          ) : null}
        </View>
      ) : null}
      {item.description ? (
        <View style={styles.descriptionWrap}>
          {/* Hidden full-measure copy — lays out the untruncated text at
              the same width to count real rendered lines. Not visible,
              not touchable, not announced. */}
          <Text
            style={[styles.descriptionText, styles.descriptionMeasure]}
            maxFontSizeMultiplier={MAX_FONT_SCALE.content}
            onTextLayout={(e) => setMeasuredDescLines(e.nativeEvent.lines.length)}
            pointerEvents="none"
            accessible={false}
            importantForAccessibility="no-hide-descendants"
          >
            {item.description}
          </Text>
          {/* Full-area tap target — the entire collapsed text is
              tappable, not just the "Read more" link. Buyers often
              do not notice that a description can be expanded via
              a small "see more" link, so the whole collapsed block
              is the hit target. */}
          <Pressable
            onPress={() => {
              if (descriptionOverflows) {
                setDescriptionExpanded((prev) => !prev);
              }
            }}
            accessibilityLabel={descriptionExpanded ? t('detail.itemDetails.showLess') : t('detail.itemDetails.readMore')}
            accessibilityRole="button"
            accessibilityState={{ expanded: descriptionExpanded }}
            disabled={descriptionExpanded || !descriptionOverflows}
          >
            <Text
              style={[styles.descriptionText, { color: colors.textPrimary }]}
              numberOfLines={descriptionExpanded ? undefined : DESCRIPTION_COLLAPSED_LINES}
              maxFontSizeMultiplier={MAX_FONT_SCALE.content}
            >
              {item.description}
            </Text>
            {/* Gradient fade at the collapse edge when collapsed.
                Visual signal that there's more content below. */}
            {!descriptionExpanded && descriptionOverflows && (
              <LinearGradient
                // Fade must keep the background's own hue at 0 alpha —
                // 'transparent' is black-transparent and would tint the
                // mid-stops. withAlpha emits the identical #rrggbb00 stop.
                colors={[withAlpha(colors.background, 0), colors.background]}
                style={styles.descriptionFade}
                pointerEvents="none"
                accessible={false}
              />
            )}
          </Pressable>
          {descriptionOverflows && (
            <AnimatedPressable
              onPress={() => setDescriptionExpanded((prev) => !prev)}
              style={styles.quietTextTarget}
              scaleValue={0.98}
              hapticFeedback="light"
              accessibilityLabel={descriptionExpanded ? t('detail.itemDetails.showLess') : t('detail.itemDetails.readMore')}
              accessibilityRole="button"
              accessibilityState={{ expanded: descriptionExpanded }}
            >
              <Text style={[styles.descriptionToggle, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {descriptionExpanded ? t('detail.itemDetails.showLess') : t('detail.itemDetails.readMore')}
              </Text>
            </AnimatedPressable>
          )}
        </View>
      ) : null}

      {sustainabilityLabels.length > 0 ? (
        <View
          accessibilityLabel={t('detail.itemDetails.sustainabilityA11y', { tags: sustainabilityLabels.join(', ') })}
          style={styles.sustainabilityBlock}
        >
          <Text style={[styles.sustainabilityHeading, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('detail.itemDetails.sellerDeclaredUnverified')}
          </Text>
          <Text style={[styles.sustainabilityTagsText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {sustainabilityLabels.join(', ')}
          </Text>
        </View>
      ) : null}

      {(() => {
        // ── Category evidence ──
        // resolveEvidenceGroups() supports car/yacht fields (make,
        // mileage, transmission, fuelType, bodyType, serviceRecords,
        // motInspection, mechanicalCondition, inspectionAvailable,
        // inspectionReport, v5Logbook, numberOfOwners, financeStatus,
        // length, beam, draft, displacement, engineType, engineHours,
        // surveyAvailable, surveyDate, surveyReport, registration,
        // flag, ownershipDocs, viewingAvailable, viewingLocation,
        // seaTrialAvailable) plus watch/art/electronics extras
        // (material, measurements, flaws, reference, movement,
        // caseSize, serviceHistory, boxPapers, dimensions, hardware,
        // exteriorCondition, interiorCondition, includedAccessories,
        // serialImagery, provenance, model, storage, batteryCondition,
        // functionalIssues, warranty, creator, year, medium, edition).
        //
        // The Listing model does not yet declare these fields, so we
        // read them dynamically from the listing object. When the
        // backend schema is extended to return them, they will flow
        // through here without further frontend changes. Until then
        // only the known fields (category, subcategory, brand, size,
        // condition, description) are guaranteed to be present, which
        // keeps the existing evidence groups rendering correctly.
        const dynamicItem = item as unknown as Record<string, string | null | undefined>;
        const pickStr = (key: string): string | null | undefined => {
          const value = dynamicItem[key];
          return typeof value === 'string' ? value : null;
        };
        const evidenceGroups = resolveEvidenceGroups({
          // Known Listing fields
          category: item.category,
          subcategory: item.subcategory,
          brand: item.brand,
          size: item.size,
          // Condition is omitted — the condition-evidence block directly
          // above already renders the grade + definition. Repeating it as
          // a spec row inside the same section is duplication, not signal.
          description: item.description,
          // Watch / jewellery / electronics / art extras
          // `material` resolves from the real listings.material_composition
          // column (mapped to materialComposition); dynamic keys cover any
          // future payload fields.
          material: item.materialComposition ?? pickStr('material'),
          measurements: pickStr('measurements'),
          flaws: pickStr('flaws'),
          reference: pickStr('reference'),
          movement: pickStr('movement'),
          caseSize: pickStr('caseSize'),
          serviceHistory: pickStr('serviceHistory'),
          boxPapers: pickStr('boxPapers'),
          dimensions: pickStr('dimensions'),
          hardware: pickStr('hardware'),
          exteriorCondition: pickStr('exteriorCondition'),
          interiorCondition: pickStr('interiorCondition'),
          includedAccessories: pickStr('includedAccessories'),
          serialImagery: pickStr('serialImagery'),
          provenance: pickStr('provenance'),
          model: pickStr('model'),
          storage: pickStr('storage'),
          batteryCondition: pickStr('batteryCondition'),
          functionalIssues: pickStr('functionalIssues'),
          warranty: pickStr('warranty'),
          creator: pickStr('creator'),
          year: pickStr('year'),
          medium: pickStr('medium'),
          edition: pickStr('edition'),
          // Car fields
          make: pickStr('make'),
          mileage: pickStr('mileage'),
          transmission: pickStr('transmission'),
          fuelType: pickStr('fuelType'),
          bodyType: pickStr('bodyType'),
          serviceRecords: pickStr('serviceRecords'),
          motInspection: pickStr('motInspection'),
          mechanicalCondition: pickStr('mechanicalCondition'),
          inspectionAvailable: pickStr('inspectionAvailable'),
          inspectionReport: pickStr('inspectionReport'),
          v5Logbook: pickStr('v5Logbook'),
          numberOfOwners: pickStr('numberOfOwners'),
          financeStatus: pickStr('financeStatus'),
          // Yacht fields
          length: pickStr('length'),
          beam: pickStr('beam'),
          draft: pickStr('draft'),
          displacement: pickStr('displacement'),
          engineType: pickStr('engineType'),
          engineHours: pickStr('engineHours'),
          surveyAvailable: pickStr('surveyAvailable'),
          surveyDate: pickStr('surveyDate'),
          surveyReport: pickStr('surveyReport'),
          registration: pickStr('registration'),
          flag: pickStr('flag'),
          ownershipDocs: pickStr('ownershipDocs'),
          viewingAvailable: pickStr('viewingAvailable'),
          viewingLocation: pickStr('viewingLocation'),
          seaTrialAvailable: pickStr('seaTrialAvailable'),
        });
        const existingEvidenceKeys = new Set(evidenceGroups.flatMap((group) => group.items.map((entry) => entry.key)));
        const itemSpecifics = projectItemSpecifics(
          item.category,
          item.subcategory,
          item.attributes,
          existingEvidenceKeys,
        );
        return (
          <>
            {evidenceGroups.length > 0 ? <CategoryEvidence groups={evidenceGroups} embedded /> : null}
            <CommerceSpecTable items={itemSpecifics} />
          </>
        );
      })()}

      {item.createdAt ? (
        <Text style={[styles.postedDate, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {t('detail.itemDetails.postedOn', {
            date: new Date(item.createdAt).toLocaleDateString(getI18nLocale(), { day: 'numeric', month: 'short', year: 'numeric' }),
          })}
        </Text>
      ) : null}
    </CommerceDetailSection>
  );
}

const styles = StyleSheet.create({
  quietTextTarget: {
    minHeight: Control.row,
    justifyContent: 'center',
  },
  // ── Inline condition evidence ──
  // Flat block inside "Item details": dot + grade, plain-English
  // definition, and a quiet media-evidence jump. No card — the canvas
  // and spacing carry the grouping.
  conditionEvidence: {
    gap: Space.xs,
    paddingBottom: Space.md,
  },
  conditionEvidenceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  conditionDot: {
    width: Space.xsSm,
    height: Space.xsSm,
    // A dot is a circle, and a circle is the pill shape — the shape system
    // keeps that in one token so size and shape never drift apart
    // (CIRCLE_SHAPE_TOKEN, surfaceRadiusRules.ts).
    borderRadius: Radius.full,
    flexShrink: 0,
  },
  conditionEvidenceName: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.semibold,
  },
  conditionEvidenceDefinition: {
    fontSize: TypographyV2.bodyCopy.size,
    // Definition prose can run to several lines — `bodyCopy` is the copy
    // role, pairing the 14pt size with its published 22pt box.
    lineHeight: TypographyV2.bodyCopy.lineHeight,
    fontFamily: FontFamily.regular,
  },
  // ── Condition evidence gallery jump ──
  conditionEvidenceJump: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm,
    minHeight: Control.row,
  },
  conditionEvidenceJumpText: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.semibold,
  },
  // ── Description ──
  // Tighter gap (Space.xs) so the "Read more" toggle reads as part of
  // the description block, not a disconnected separate element.
  descriptionWrap: {
    gap: Space.xs,
    paddingBottom: Space.sm,
  },
  sustainabilityBlock: { gap: Space.xs, paddingVertical: Space.sm },
  sustainabilityHeading: { fontSize: TypographyV2.meta.size, fontFamily: FontFamily.semibold },
  // Comma-separated metadata line — plain text at the meta role, matching
  // the other seller-declared facts in this block. No pill chrome: these
  // tags are inert facts, not interactive chips.
  sustainabilityTagsText: { fontSize: TypographyV2.meta.size, fontFamily: FontFamily.regular },
  // Gradient fade overlay at the bottom of collapsed description text.
  // Visual signal that there's more content below — replaces the bare
  // text link that buyers often miss.
  descriptionFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: Space.lg + Space.xs,
  },
  // Description text — 14px body with a 28px line height (body + sm)
  // for generous scannability. Per 2026 PDP research: description copy
  // should be readable, not cramped. The extra 6px over `bodyCopy`'s
  // 22px box gives each line breathing room without making the block
  // feel airy — a deliberate, documented deviation from the copy role.
  descriptionText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight + Space.sm,
    fontFamily: FontFamily.regular,
  },
  // Hidden measurement copy — same width and typography as the visible
  // text so onTextLayout reports the true untruncated line count (F13).
  descriptionMeasure: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    opacity: 0,
  },
  descriptionToggle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium,
    alignSelf: 'flex-start',
    paddingTop: Space.xs,
  },
  postedDate: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular,
    paddingTop: Space.xs,
    fontVariant: ['tabular-nums'],
  },
});
