import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AgentIcon } from '../components/agents/AgentIcon';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { EmptyState } from '../components/EmptyState';
import {
  FlagshipScreen,
  FlagshipHeader,
  FlagshipState,
  SkeletonBlock,
  SkeletonCircle } from '../components/flagship';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { Space, Radius, Typography, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useConnectivity } from '../hooks/useConnectivity';
import { fetchAiCapability, type AiCapabilitySummary } from '../services/aiTruthApi';
import { fetchCustomBotsFromApi, fetchSystemBotsFromApi } from '../services/botsApi';
import { useAppTranslation } from '../i18n/useAppTranslation';

type Props = NativeStackScreenProps<RootStackParamList, 'BotDirectory'>;
type AgentCategory =
  | 'all'
  | 'assistant'
  | 'safety'
  | 'commerce'
  | 'moderation'
  | 'automation'
  | 'styling';

const CATEGORIES: AgentCategory[] = [
  'all',
  'assistant',
  'styling',
  'commerce',
  'safety',
  'moderation',
  'automation',
];

export default function BotDirectoryScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('agents');
  const [selectedCategory, setSelectedCategory] = useState<AgentCategory>('all');
  const systemAgents = useStore((state) => state.availableChatBots);
  const customAgents = useStore((state) => state.customBots);
  const { isOffline } = useConnectivity();

  // P0-9: Honest AI capability labeling. The header subtitle reflects
  // the actual capability level — "AI specialists" only when a real
  // provider is configured, "Heuristic specialists" on baselines, and
  // "Assistant unavailable" when nothing is wired. The product must
  // never market heuristic baselines as trained ML.
  const [aiCapability, setAiCapability] = useState<AiCapabilitySummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    fetchAiCapability().then(setAiCapability).catch(() => undefined);
  }, []);

  // The store's loadBotsFromApi swallows fetch errors, so this screen fetches
  // directly to keep an honest error + retry state, then writes back.
  const refresh = useCallback(async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const [system, custom] = await Promise.all([
        fetchSystemBotsFromApi(),
        fetchCustomBotsFromApi(),
      ]);
      useStore.setState({ availableChatBots: system, customBots: custom });
    } catch {
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const publishedCount = customAgents.filter(
    (agent) => !agent.isDraft && !agent.isDisabled
  ).length;
  const filteredAgents = useMemo(
    () =>
      selectedCategory === 'all'
        ? systemAgents
        : systemAgents.filter((agent) => agent.category === selectedCategory),
    [selectedCategory, systemAgents]
  );

  return (
    <FlagshipScreen
      scrollEnabled={false}
      header={
        <FlagshipHeader
          title={t('directory.title')}
          onBack={() => navigation.goBack()}
          rightAction={
            <AnimatedPressable
              onPress={() => navigation.navigate('BotBuilder', {})}
              style={styles.headerAction}
              scaleValue={0.92}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={
                aiCapability?.capabilityLevel === 'provider_backed'
                  ? t('directory.createA11yAi')
                  : t('directory.createA11ySpecialist')
              }
            >
              <AppIcon name="plus" size={IconSize.lg} color="textPrimary" opticalCenter accessible={false} />
            </AnimatedPressable>
          }
        />
      }
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        stickyHeaderIndices={[2]}
      >
        <AnimatedPressable
          onPress={() => navigation.navigate('CustomBots')}
          style={styles.yourAgents}
          scaleValue={0.985}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('directory.yourAgentsA11y')}
          accessibilityHint={t('directory.yourAgentsHint')}
        >
          <View style={styles.leadingIcon}>
            <AppIcon name="profile" size={IconSize.lg} color="textPrimary" opticalCenter accessible={false} />
          </View>
          <View style={styles.yourAgentsCopy}>
            <Text style={styles.yourAgentsTitle}>{t('directory.yourAgents')}</Text>
            <Text style={styles.yourAgentsDetail} numberOfLines={1}>
              {publishedCount > 0
                ? t('directory.publishedCount', { count: publishedCount })
                : t('directory.createPrivate')}
            </Text>
          </View>
          <AppIcon name="forward" size={IconSize.md} color="textMuted" opticalCenter accessible={false} />
        </AnimatedPressable>

        <View style={styles.sectionIntro} accessible={false} />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filters}
        >
          {CATEGORIES.map((category) => {
            const selected = selectedCategory === category;
            const label = t(`directory.categories.${category}`);
            return (
              <AnimatedPressable
                key={category}
                onPress={() => setSelectedCategory(category)}
                style={[styles.filterChip, selected && styles.filterChipSelected]}
                scaleValue={0.96}
                hapticFeedback="selection"
                hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                accessibilityRole="tab"
                accessibilityLabel={label}
                accessibilityState={{ selected }}
              >
                <Text style={[styles.filterChipText, selected && styles.filterChipTextSelected]}>
                  {label}
                </Text>
              </AnimatedPressable>
            );
          })}
        </ScrollView>

        {isLoading && filteredAgents.length === 0 ? (
          <View style={styles.list}>
            {[0, 1, 2, 3].map((i) => (
              <View key={i} style={styles.skeletonRow}>
                <SkeletonCircle size={Control.hit} />
                <View style={styles.skeletonCopy}>
                  <SkeletonBlock width="55%" height={14} />
                  <SkeletonBlock width="70%" height={12} />
                </View>
              </View>
            ))}
          </View>
        ) : loadError && filteredAgents.length === 0 ? (
          <FlagshipState
            variant={isOffline ? 'offline' : 'error'}
            title={isOffline ? t('common:states.youAreOffline') : t('directory.loadFailed')}
            subtitle={
              isOffline
                ? t('directory.loadFailedOfflineSub')
                : t('directory.loadFailedSub')
            }
            actionLabel={t('common:buttons.retry')}
            onAction={() => void refresh()}
            style={styles.stateWrap}
          />
        ) : filteredAgents.length === 0 ? (
          <EmptyState
            icon="chatbubble-ellipses-outline"
            title={t('directory.emptyTitle')}
            subtitle={t('directory.emptySubtitle')}
          />
        ) : (
          <View style={styles.list}>
            {filteredAgents.map((agent, index) => (
              <View key={agent.id}>
                <AnimatedPressable
                  onPress={() => navigation.navigate('BotDetail', { botId: agent.id })}
                  style={styles.agentRow}
                  scaleValue={0.99}
                  hapticFeedback="light"
                  accessibilityRole="button"
                  accessibilityLabel={t('directory.viewA11y', { name: agent.name })}
                  accessibilityHint={t('directory.viewHint')}
                >
                  <View style={styles.leadingIcon}>
                    <AgentIcon
                      category={agent.category}
                      name={agent.name}
                      size={IconSize.lg}
                      color={colors.textPrimary}
                    />
                  </View>
                  <View style={styles.agentCopy}>
                    <Text style={styles.agentName} numberOfLines={1}>
                      {agent.name}
                    </Text>
                    <Text style={styles.agentDescription} numberOfLines={2}>
                      {agent.description}
                    </Text>
                    <View style={styles.agentMeta}>
                      <Text style={styles.categoryText}>
                        {t(`directory.categories.${agent.category}`, { defaultValue: agent.category })}
                      </Text>
                      <Text style={styles.metaDot}>·</Text>
                      <Text style={styles.agentMetaText} numberOfLines={1}>
                        {agent.commandHint}
                      </Text>
                      <Text style={styles.metaDot}>·</Text>
                      <Text style={styles.statusText}>
                        {agent.status === 'available' ? t('directory.statusReady') : t('directory.statusSetup')}
                      </Text>
                    </View>
                  </View>
                  <AppIcon name="forward" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
                </AnimatedPressable>
                {index < filteredAgents.length - 1 ? <View style={styles.divider} /> : null}
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  content: {
    paddingBottom: Space.xxl },
  headerAction: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  yourAgents: {
    minHeight: Space.xxl + Space.xl + 2,
    marginHorizontal: Space.md,
    marginTop: Space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  leadingIcon: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  yourAgentsCopy: {
    flex: 1,
    gap: Space.xs - 1 },
  yourAgentsTitle: {
    color: colors.textPrimary,
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.sectionTitle.size },
  yourAgentsDetail: {
    color: colors.textMuted,
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight + 1 },
  sectionIntro: {
    paddingHorizontal: Space.md,
    paddingTop: Space.xl,
    paddingBottom: Space.sm },
  filters: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    gap: Space.sm,
    backgroundColor: colors.background },
  filterChip: {
    borderRadius: Radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    justifyContent: 'center',
    alignItems: 'center' },
  filterChipSelected: {
    backgroundColor: colors.brand,
    borderColor: colors.brand },
  filterChipText: {
    color: colors.textSecondary,
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size },
  filterChipTextSelected: {
    color: colors.background,
    fontFamily: Typography.family.semibold },
  list: {
    paddingHorizontal: Space.md },
  agentRow: {
    minHeight: Space.xxl + Space.xxl + Space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.smMd },
  agentCopy: {
    flex: 1,
    gap: Space.xs },
  agentName: {
    color: colors.textPrimary,
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.bodyStrong.size },
  agentDescription: {
    color: colors.textSecondary,
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight },
  agentMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 1,
    overflow: 'hidden' },
  categoryText: {
    color: colors.textMuted,
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    textTransform: 'capitalize' },
  agentMetaText: {
    flexShrink: 1,
    color: colors.textMuted,
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size },
  statusText: {
    flexShrink: 0,
    color: colors.textMuted,
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size },
  metaDot: {
    color: colors.textMuted,
    fontSize: TypographyV2.meta.size },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginLeft: Control.hit },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.smMd,
    minHeight: Space.xxl + Space.xxl + Space.sm },
  skeletonCopy: {
    flex: 1,
    gap: Space.xs },
  stateWrap: {
    paddingTop: Space.xxl } });
}
