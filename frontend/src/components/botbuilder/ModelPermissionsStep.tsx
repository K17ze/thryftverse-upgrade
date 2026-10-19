import React from 'react';
import { Text, View } from 'react-native';
import type { ThemeColors } from '../../theme/ThemeContext';
import type { ChatAgentConfig } from '../../domain';
import {
  CAPABILITY_RISK_LABELS,
  type AgentCapability,
  type CapabilityGrantConfig } from '../../platform/agents/agentDefinition';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { CollapsibleStep } from './CollapsibleStep';
import { OptionGrid } from './OptionGrid';
import { ChoiceList } from './ChoiceList';
import { CapabilityRow } from './CapabilityRow';
import { RISK_DOT, SUPPORTED_MODELS, type PlannedRiskGroup } from './botBuilderTypes';
import type { BotBuilderStyles } from './botBuilderStyles';
import type { ProviderConnectionInfo } from '../../services/botsApi';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Step 4: Model & permissions (collapsible, advanced) ──

export function ModelPermissionsStep({
  modelId,
  onModelIdChange,
  providerConnectionId,
  onProviderConnectionChange,
  providerConnections,
  conversationContext,
  onToggleConversationContext,
  maxTurns,
  onMaxTurnsChange,
  activeGrants,
  plannedGrantsByRisk,
  onGrantToggle,
  complete,
  open,
  onToggle,
  colors,
  styles }: {
  modelId: ChatAgentConfig['model'];
  onModelIdChange: (value: ChatAgentConfig['model']) => void;
  providerConnectionId: string | null;
  onProviderConnectionChange: (value: string | null) => void;
  providerConnections: ProviderConnectionInfo[];
  conversationContext: boolean;
  onToggleConversationContext: () => void;
  maxTurns: number;
  onMaxTurnsChange: (value: number) => void;
  activeGrants: CapabilityGrantConfig[];
  plannedGrantsByRisk: PlannedRiskGroup[];
  onGrantToggle: (capability: AgentCapability, enabled: boolean) => void;
  complete: boolean;
  open: boolean;
  onToggle: () => void;
  colors: ThemeColors;
  styles: BotBuilderStyles;
}) {
  const { t } = useAppTranslation('agents');
  return (
    <CollapsibleStep
      stepNumber={4}
      title={t('builder.steps.modelPermissions')}
      detail={t('builder.steps.modelPermissionsDetail')}
      complete={complete}
      open={open}
      onToggle={onToggle}
      colors={colors}
      styles={styles}
    >
      <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('builder.fields.model')}</Text>
      <ChoiceList
        options={SUPPORTED_MODELS}
        selected={modelId}
        onSelect={(value) => onModelIdChange(value as ChatAgentConfig['model'])}
      />
      <View style={styles.caution}>
        <AppIcon name="info" size={IconSize.sm} color="textSecondary" opticalCenter accessible={false} />
        <Text style={styles.cautionText}>
          {t('builder.fields.modelCaution')}
        </Text>
      </View>

      {providerConnections.length > 0 ? (
        <>
          <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('builder.fields.providerKey')}</Text>
          <ChoiceList
            options={[
              {
                value: '',
                label: t('builder.fields.platformKey'),
                detail: t('builder.fields.platformKeyDetail'),
              },
              ...providerConnections.map((connection) => ({
                value: connection.id,
                label: connection.label,
                detail: `${connection.provider} · ${connection.maskedKey}`,
              })),
            ]}
            selected={providerConnectionId ?? ''}
            onSelect={(value) => onProviderConnectionChange(value || null)}
          />
          <View style={styles.caution}>
            <AppIcon name="key-outline" size={IconSize.sm} color="textSecondary" opticalCenter accessible={false} />
            <Text style={styles.cautionText}>
              {t('builder.fields.providerKeyCaution')}
            </Text>
          </View>
        </>
      ) : null}

      <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('builder.fields.historyLimit')}</Text>
      <CapabilityRow
        label={t('builder.fields.conversationContext')}
        risk="low"
        enabled={conversationContext}
        onToggle={onToggleConversationContext}
      />
      {conversationContext ? (
        <>
          <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('builder.fields.recentTurns')}</Text>
          <OptionGrid
            options={[
              { value: '8', label: '8' },
              { value: '16', label: '16' },
              { value: '32', label: '32' },
            ]}
            selected={String(maxTurns)}
            onSelect={(value) => onMaxTurnsChange(Number(value))}
          />
        </>
      ) : null}

      <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('builder.fields.permissions')}</Text>
      <View style={styles.capabilityGroup}>
        <Text style={styles.capabilityGroupTitle}>{t('builder.fields.activeCapabilities')}</Text>
        <View style={styles.permissionList}>
          {activeGrants.map((grant, index) => {
            const meta = CAPABILITY_RISK_LABELS[grant.capability];
            return (
              <View key={grant.capability}>
                <CapabilityRow
                  label={t(`builder.capabilities.${grant.capability}`)}
                  risk={meta.risk}
                  enabled={grant.enabled}
                  onToggle={() => onGrantToggle(grant.capability, !grant.enabled)}
                />
                {index < activeGrants.length - 1 ? <View style={styles.divider} /> : null}
              </View>
            );
          })}
        </View>
      </View>

      {plannedGrantsByRisk.length > 0 ? (
      <View style={styles.capabilityGroup}>
        <View style={styles.plannedHeader}>
          <Text style={styles.capabilityGroupTitle}>{t('builder.fields.plannedCapabilities')}</Text>
          <Text style={styles.plannedHint}>
            {t('builder.fields.plannedHint')}
          </Text>
        </View>
        {plannedGrantsByRisk.map((group) => (
          <View key={group.risk} style={styles.riskGroup}>
            <View style={styles.riskGroupHeader}>
              <View style={styles.riskGroupTitleRow}>
                <AppIcon
                  name={RISK_DOT[group.risk]}
                  size={IconSize.sm}
                  color={group.risk === 'critical' ? 'dangerText' : 'textSecondary'}
                  opticalCenter
                  accessible={false}
                />
                <Text style={styles.riskGroupTitle}>{t(`builder.riskGroups.${group.risk}.title`)}</Text>
              </View>
            </View>
            <View style={styles.permissionList}>
              {group.grants.map((grant, index) => {
                return (
                  <View key={grant.capability}>
                    <CapabilityRow
                      label={t(`builder.capabilities.${grant.capability}`)}
                      risk={group.risk}
                      enabled={false}
                      planned
                    />
                    {index < group.grants.length - 1 ? <View style={styles.divider} /> : null}
                  </View>
                );
              })}
            </View>
          </View>
        ))}
      </View>
      ) : null}
    </CollapsibleStep>
  );
}
