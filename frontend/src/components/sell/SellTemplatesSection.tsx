import React from 'react';
import { View } from 'react-native';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { ListingTemplates } from './ListingTemplates';
import { SellDisclosureRow, SellHairline } from './SellFieldChrome';
import { sellFormStyles as styles } from './sellFormStyles';
import type { TemplateFields } from '../../services/listingTemplatesApi';

interface SellTemplatesSectionProps {
  /** Current field snapshot a "save template" write captures. */
  fields: TemplateFields;
  /** Apply a template's stored fields to the form (screen resolves
   *  taxonomy display names back to node ids). */
  onApply: (fields: TemplateFields) => void;
  expanded: boolean;
  onToggle: () => void;
}

/**
 * Listing templates — a secondary feature parked behind one collapsed
 * disclosure row directly below the media block. Depop ordering keeps
 * media as the first-viewport object; the old placement rendered the
 * whole template panel above photos and owned the fold (E3 defect —
 * emulator-verified). Collapsed renders nothing but the row: the inner
 * list (and its fetch) mounts lazily on first expand.
 */
export function SellTemplatesSection({
  fields,
  onApply,
  expanded,
  onToggle,
}: SellTemplatesSectionProps) {
  const { t } = useAppTranslation('sell');
  return (
    <View style={styles.sectionGroup}>
      <SellDisclosureRow
        label={t('templates.label')}
        hint={t('templates.hint')}
        expanded={expanded}
        onToggle={onToggle}
        accessibilityLabel={t('templates.label')}
        accessibilityHint={t('templates.hint')}
      />
      <SellHairline />
      {expanded ? (
        <ListingTemplates fields={fields} onApply={onApply} showHeader={false} />
      ) : null}
    </View>
  );
}
