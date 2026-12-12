/**
 * The sort control, once.
 *
 * Sorting a list is one interaction, and this app had five renderings of it: an
 * inline panel in Browse, another inline panel written out again inside
 * `CategoryDetailScreen`, a third in `ClosetSortMenu`, a fourth in
 * `InventorySortMenu`, and a fifth written inline in `DiscoverySearchResultsView`
 * using the sheet. Only the sheet version behaved like a flagship control. The
 * inline ones pushed the results down the page and read as a stack of identical
 * grey rows, and because each was written separately they disagreed about how the
 * selected option is announced — which is exactly the bug the comments in two of
 * them describe fixing, locally, twice.
 *
 * The reference apps do not expand a sort list into the page. eBay keeps browse
 * filtering in its own surface and launches the result page separately
 * (`BrowseCategoriesResultPageLauncher`, evidence
 * ev_60dc5e8fe362bd9970b86ef1325aeaf47fd028e9610f6731d5ab5ec9b54b450a); Depop's
 * browse results page carries its own toolbar and an in-results search bar over a
 * single list adapter (`com.depop.results_page.search.app.BrowseSearchActivity` →
 * `com.depop.rr3`, evidence ev_d35a7dadf83cf72dbfbbad4d2ccf50d956a3fb72bfd1520ce48019fb4e60f8a9
 * and ev_bfe932f883960620ff77b84639731b1f8a4cb23fffb2f624d5f92e638ff95b09). In
 * both, choosing how to order a list never reflows the list itself.
 *
 * So this component owns: the sheet presentation, the radiogroup semantics, the
 * selected state, and the wording source (`useContextualSortOptions`, which is
 * already the single vocabulary). Screens supply their own options and their own
 * trigger element, and the results stay exactly where they were.
 */

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ModalBottomSheet } from '../ModalBottomSheet';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { TypographyV2 } from '../../theme/typography.v2';
import { Space } from '../../theme/designTokens';
import { FilterOptionRow } from './FilterOptionRow';

export interface SortOptionsMenuProps<T extends string> {
  /** The options the surface resolved — contextual sort is owned by
   *  `useContextualSortOptions`, never re-listed per screen. */
  options: Array<{ value: T; label: string; accessibilityLabel: string }>;
  activeValue: T;
  onSelect: (value: T) => void;
  open: boolean;
  onDismiss: () => void;
  /** Optional anchor: the control that opened the sheet, so the sheet can be
   *  returned focus to and positioned against it. Surfaces whose trigger is a
   *  pressable that does not forward a ref simply omit this. */
  triggerRef?: React.RefObject<View | null>;
  /** Heading voiced and shown inside the sheet. Surfaces that own a different
   *  translation namespace pass their resolved words; everyone else gets the
   *  shared sort vocabulary. */
  title?: string;
}

export function SortOptionsMenu<T extends string>({
  options,
  activeValue,
  onSelect,
  open,
  onDismiss,
  triggerRef,
  title }: SortOptionsMenuProps<T>) {
  const { t } = useAppTranslation('filters');
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  /* The browse/category/search surfaces all share the filters vocabulary, so they
     pass nothing and get the same heading. A surface that owns its own namespace
     (inventory) passes its resolved words rather than borrowing a foreign one. */
  const heading = title ?? t('sections.sortBy');
  if (options.length === 0) return null;
  return (
    <ModalBottomSheet
      visible={open}
      onDismiss={onDismiss}
      triggerRef={triggerRef}
      header={<Text accessibilityRole="header" style={styles.title}>{heading}</Text>}
    >
      {/* Single-select: radios report through `checked`. A button's `selected`
         state is not voiced for this pattern, which is why the active sort used
         to be silent on two of these surfaces. */}
      <View accessibilityRole="radiogroup" accessibilityLabel={heading}>
        {options.map((option, index) => (
          <FilterOptionRow
            key={option.value}
            label={option.label}
            role="radio"
            selected={option.value === activeValue}
            showDivider={index < options.length - 1}
            onPress={() => {
              onSelect(option.value);
              onDismiss();
            }}
          />
        ))}
      </View>
    </ModalBottomSheet>
  );
}

function createStyles(colors: ReturnType<typeof useAppTheme>['colors']) {
  return StyleSheet.create({
    title: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      color: colors.textPrimary,
      marginBottom: Space.sm,
    },
  });
}
