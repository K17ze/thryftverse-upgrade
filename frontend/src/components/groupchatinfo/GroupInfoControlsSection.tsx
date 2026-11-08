/**
 * GroupInfoControlsSection — owner/admin "Group controls" block on the
 * group details screen (permissions + automations entries). Presentation
 * only; navigation wiring stays in the screen.
 */
import React from 'react';
import { FlagshipFormSection } from '../flagship';
import { GroupInfoRow } from '../groupchat/GroupInfoRow';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface GroupInfoControlsSectionProps {
  connectedAgentCount: number;
  onPermissionsPress: () => void;
  onAgentsPress: () => void;
}

export function GroupInfoControlsSection({
  connectedAgentCount,
  onPermissionsPress,
  onAgentsPress,
}: GroupInfoControlsSectionProps) {
  const { t } = useAppTranslation('groups');
  return (
    <FlagshipFormSection title={t('infoScreen.sectionControls')} variant="flat">
      <GroupInfoRow
        icon="settings"
        label={t('permissions.title')}
        subtitle={t('infoScreen.controlsPermissionsSub')}
        onPress={onPermissionsPress}
      />
      <GroupInfoRow
        icon="sparkles"
        label={t('infoScreen.controlsAgents')}
        subtitle={
          connectedAgentCount > 0
            ? t('infoScreen.agentsConnected', { count: connectedAgentCount })
            : t('infoScreen.agentsSubtitle')
        }
        onPress={onAgentsPress}
        isLast
      />
    </FlagshipFormSection>
  );
}
