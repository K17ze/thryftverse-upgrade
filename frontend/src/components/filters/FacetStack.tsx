import React from 'react';
import { View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { createFilterStyles } from './filterStyles';

/**
 * The facet stack — the filter sheet's single container for its facet rows.
 *
 * Both fresh marketplace references converge on this grammar from independent
 * artifacts:
 * - Vinted (VNT-041): the filter sheet is a `ScrollView` holding one
 *   `VintedLinearLayout` with nine `<include layout="@layout/filter_cell">`
 *   rows — one shared row component per facet, separators and gap owned by
 *   the container (`vinted_divider_type`, `vinted_spacer_size`), facet
 *   behaviour distinguished by id only.
 * - Depop (DEP-048): the facet skeleton's separators are a named row style
 *   (`style="@style/Divider"`, `marginTop=8dp`, `marginHorizontal=keyline`)
 *   — a container rhythm, not per-facet decoration.
 *
 * Before this component the screen hand-inserted a divider View between
 * every pair of facets (seven copies of one style keyed by hand-maintained
 * adjacency). The stack owns separators now: a facet never draws its own
 * boundary to the next facet, and mounting a new facet cannot forget the
 * line, because there is no line to forget.
 */
function FacetStackBase({ children }: { children: React.ReactNode }) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createFilterStyles(colors), [colors]);
  // toArray drops the null slots of conditionally mounted facets (the
  // feature-flagged advanced facet), so separators stay correct when a
  // facet is absent — separators follow adjacency, not slot positions.
  const items = React.Children.toArray(children);

  return (
    <>
      {items.map((item, index) => (
        <React.Fragment key={index}>
          {index > 0 ? <View style={styles.facetSeparator} /> : null}
          {item}
        </React.Fragment>
      ))}
    </>
  );
}

const FacetStack = React.memo(FacetStackBase);
FacetStack.displayName = 'FacetStack';
export { FacetStack };
