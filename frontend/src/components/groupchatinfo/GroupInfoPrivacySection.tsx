/**
 * GroupInfoPrivacySection — the "Privacy & transparency" block on the
 * group details screen. Opens the encryption/storage transparency sheet.
 * Presentation only; wording deliberately avoids claiming end-to-end
 * encryption.
 */
import React from 'react';
import { FlagshipFormSection } from '../flagship';
import { GroupInfoRow } from '../groupchat/GroupInfoRow';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export function GroupInfoPrivacySection({ onPress }: { onPress: () => void }) {
  const { t } = useAppTranslation('groups');
  return (
    <FlagshipFormSection title={t('infoScreen.sectionPrivacy')} variant="flat">
      <GroupInfoRow
        icon="shield"
        label={t('infoScreen.privacyRow')}
        subtitle={t('infoScreen.privacyRowSub')}
        onPress={onPress}
        isLast
      />
    </FlagshipFormSection>
  );
}
