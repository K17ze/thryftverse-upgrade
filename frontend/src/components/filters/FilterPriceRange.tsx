import React from 'react';
import { View, Text, type TextInput } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { PriceInput } from '../ui/PriceInput';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { FilterSection } from './FilterSection';
import { createFilterStyles } from './filterStyles';
import type { PriceHistogram } from '../../services/priceHistogramApi';
// Side-effect import: initializes i18next for this component's namespaced
// copy even when mounted outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  expanded: boolean;
  onToggle: () => void;
  /** Raw input strings — empty string means "no bound" (matches store semantics). */
  priceMin: string;
  priceMax: string;
  onChangeMin: (next: string) => void;
  onChangeMax: (next: string) => void;
  /** Clears both bounds — the refinement panel's per-facet Reset. */
  onClear: () => void;
  /** Inline validation message (e.g. min > max) — renders under the inputs. */
  error?: string;
  /** The live price distribution (GET /search/price-histogram, facet state
   *  minus the price bounds). Drawn above the fields when it carries
   *  buckets; absent, empty (the endpoint's honest "no distribution"
   *  signal for an empty or degenerate domain) or failed → the plain
   *  fields, exactly as before. Never an empty chart frame. */
  histogram?: PriceHistogram;
}

/** Parses a bound string to whole pounds for the histogram emphasis; a
 *  blank or non-finite entry reads as "no bound" (open edge). */
function parseBoundPounds(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

// Price Range section — paired min/max numeric inputs. The refinement
// grammar's price facet: currency glyph always inside the field
// (showCurrencySymbolAlways), Next on the min keyboard jumps into max
// (nextFocusForward), select-all on focus, and a quiet section Clear.
function FilterPriceRangeBase({ expanded, onToggle, priceMin, priceMax, onChangeMin, onChangeMax, onClear, error, histogram }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('filters');
  const styles = React.useMemo(() => createFilterStyles(colors), [colors]);
  const { currencySymbol } = useFormattedPrice();
  const maxInputRef = React.useRef<TextInput>(null);

  const hasBound = priceMin.trim() !== '' || priceMax.trim() !== '';

  // ── Price distribution histogram ──
  // The web draws these buckets pointer-events:none behind the slider's
  // track — the slider is the control and the bars only inform it. This
  // sheet has no slider: the min/max fields (and the flag-gated presets)
  // are the range controls, and the endpoint's ~20 buckets land near 16pt
  // each across the section — far below the 44pt floor a tap target needs.
  // The strip therefore informs the fields (where the density sits, which
  // bounds are worth typing) without inventing gesture grammar the sheet
  // doesn't have. Decorative like its web counterpart: the bars carry no
  // semantics of their own — the section header and fields stay the
  // accessible surface.
  const buckets = histogram?.buckets;
  const histogramBars = React.useMemo(() => {
    if (!buckets || buckets.length === 0) return undefined;
    const maxCount = Math.max(1, ...buckets.map((bucket) => bucket.count));
    // Emphasis mirrors the web: buckets overlapping the live selection read
    // darker; an open bound extends the selection to the domain's edge, so
    // an unbounded range emphasises the whole distribution.
    const minBound = parseBoundPounds(priceMin);
    const maxBound = parseBoundPounds(priceMax);
    const lo = minBound != null ? minBound * 100 : buckets[0].startPence;
    const hi = maxBound != null ? maxBound * 100 : buckets[buckets.length - 1].endPence;
    return buckets.map((bucket) => ({
      key: `${bucket.startPence}-${bucket.endPence}`,
      // A zero-count bucket draws nothing (a gap in the distribution is
      // what the histogram is for); a non-zero bucket keeps a 15% sliver
      // floor so sparse tails stay visible — the web's normalisation.
      height: bucket.count > 0 ? Math.max(15, (bucket.count / maxCount) * 100) : 0,
      emphasised: bucket.startPence <= hi && bucket.endPence >= lo,
    }));
  }, [buckets, priceMin, priceMax]);

  // The header row carries the current range in both states — DEP-048 draws
  // the price facet's skeleton as "label + current-range value, right-
  // aligned" on the facet header, so the range survives the scroll even while
  // the facet is open and being edited. Phrasing follows the marketplace
  // convention for open bounds: an open max reads `Under £50`, an open min
  // reads `£10+`.
  const headerSummary = React.useMemo(() => {
    const min = priceMin.trim();
    const max = priceMax.trim();
    if (min && max) return `${currencySymbol}${min} – ${currencySymbol}${max}`;
    if (max) return `Under ${currencySymbol}${max}`;
    if (min) return `${currencySymbol}${min}+`;
    return undefined;
  }, [priceMin, priceMax, currencySymbol]);

  return (
    <FilterSection
      sectionKey="price"
      title={t('sections.priceRange')}
      expanded={expanded}
      onToggle={onToggle}
      count={[priceMin.trim() !== '', priceMax.trim() !== ''].filter(Boolean).length}
      summary={headerSummary}
    >
      {histogramBars ? (
        <View style={styles.priceHistogramRow}>
          {histogramBars.map((bar) => (
            <View
              key={bar.key}
              style={[
                styles.priceHistogramBar,
                {
                  height: `${bar.height}%`,
                  backgroundColor: colors.textMuted,
                  opacity: bar.emphasised ? 0.6 : 0.25,
                },
              ]}
            />
          ))}
        </View>
      ) : null}
      <View style={styles.priceRangeRow}>
        <View style={styles.priceInputWrap}>
          <Text style={styles.priceInputLabel}>{t('price.min')}</Text>
          <PriceInput
            variant="field"
            value={priceMin}
            onChangeText={onChangeMin}
            keyboardType="numeric"
            placeholder="0"
            returnKeyType="next"
            blurOnSubmit={false}
            onSubmitEditing={() => maxInputRef.current?.focus()}
            accessibilityLabel={t('price.minA11y')}
          />
        </View>
        <Text style={styles.priceRangeDash}>—</Text>
        <View style={styles.priceInputWrap}>
          <Text style={styles.priceInputLabel}>{t('price.max')}</Text>
          <PriceInput
            ref={maxInputRef}
            variant="field"
            value={priceMax}
            onChangeText={onChangeMax}
            keyboardType="numeric"
            placeholder={t('price.noLimit')}
            returnKeyType="done"
            accessibilityLabel={t('price.maxA11y')}
          />
        </View>
      </View>
      {hasBound ? (
        <AnimatedPressable
          style={styles.priceClearRow}
          onPress={onClear}
          disableAnimation
          activeOpacity={0.6}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('price.clearA11y')}
        >
          <Text style={styles.priceClearText}>{t('price.clear')}</Text>
        </AnimatedPressable>
      ) : null}
      {error ? (
        <Text style={styles.priceRangeError} accessibilityLiveRegion="polite">{error}</Text>
      ) : null}
    </FilterSection>
  );
}

const FilterPriceRange = React.memo(FilterPriceRangeBase);
FilterPriceRange.displayName = 'FilterPriceRange';
export { FilterPriceRange };
