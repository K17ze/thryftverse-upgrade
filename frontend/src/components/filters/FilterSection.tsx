import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme } from '../../theme/ThemeContext';
// Side-effect import: initializes i18next for this component's namespaced
// copy even when mounted outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { createFilterStyles } from './filterStyles';

interface Props {
  /** Lowercase domain key ('sort', 'brand', …) — drives the expand/collapse
   *  accessibility label exactly as the original inline headers did. */
  sectionKey: string;
  /** Visible heading text ('Sort By', 'Brand', …). */
  title: string;
  expanded: boolean;
  onToggle: () => void;
  /** When provided, the heading renders inside the flex row with a count
   *  badge that appears only while count > 0 (matches the original brand /
   *  size / condition / price headers). Omit for plain headings. */
  count?: number;
  /** The facet's current value, rendered on the header row in BOTH states —
   *  right-aligned beside the chevron while collapsed, beside the chevron
   *  while expanded. The facet header owns the current value exactly as the
   *  fresh references draw it: Depop's facet skeleton puts the label plus
   *  "current-range value right-aligned" on the header row (DEP-048), and
   *  Vinted's `filter_cell` carries the chosen value on the row itself
   *  (VNT-041). 'Newest' on sort, 'New with tags' on condition, '£10 – £50'
   *  on price. */
  summary?: string;
  children?: React.ReactNode;
}

// Collapsible section header shared by every filter domain section.
// Progressive disclosure per 2026 mobile filter UX — children render only
// while expanded, matching the original conditional render exactly.
function FilterSectionBase({ sectionKey, title, expanded, onToggle, count, summary, children }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('filters');
  const styles = React.useMemo(() => createFilterStyles(colors), [colors]);

  return (
    <>
      <Pressable
        style={styles.collapsibleHeader}
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityLabel={expanded ? t('sections.collapse', { section: sectionKey }) : t('sections.expand', { section: sectionKey })}
        accessibilityState={{ expanded }}
      >
        {count !== undefined ? (
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionHeading}>{title}</Text>
            {count > 0 && (
              <View style={styles.sectionCountBadge}>
                <Text style={styles.sectionCountBadgeText}>{count}</Text>
              </View>
            )}
          </View>
        ) : (
          <Text style={styles.sectionHeading}>{title}</Text>
        )}
        <View style={styles.sectionHeaderMeta}>
          {summary ? (
            <Text style={styles.sectionHeaderValue} numberOfLines={1}>
              {summary}
            </Text>
          ) : null}
          <AppIcon name={expanded ? 'chevron-up' : 'chevron-down'} size={IconSize.sm} color="textMuted" accessible={false} />
        </View>
      </Pressable>
      {expanded && children}
    </>
  );
}

const FilterSection = React.memo(FilterSectionBase);
FilterSection.displayName = 'FilterSection';
export { FilterSection };
