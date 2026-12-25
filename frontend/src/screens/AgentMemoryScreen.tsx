/**
 * AgentMemoryScreen — user-facing control surface for agent memory.
 *
 * Agents can remember durable facts about the user (sizes, preferences,
 * directives) across conversations. This screen is the ChatGPT-standard
 * control surface: inspect every stored memory, forget individual records,
 * clear everything, and turn memory or learning off entirely.
 *
 * Backed by the live /agent-memory endpoints — every row and toggle is a
 * real server record, not a device-local claim (AGENTS.md §11).
 *
 * Design (per AGENTS.md §4):
 * - Flat composition, hairline separators via SettingsSection/SettingsRow
 * - The memory text is the label — no decorative badges or chrome
 * - Tap a memory to read it in full and forget it
 * - Full state coverage: loading / error / empty / populated / syncing
 */
import React from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useHaptic } from '../hooks/useHaptic';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { FlagshipScreen, FlagshipHeader, FlagshipState, FlagshipDangerZone } from '../components/flagship';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsRow } from '../components/settings/SettingsRow';
import { Space } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import {
  clearAgentMemoriesFromApi,
  fetchAgentMemoryFromApi,
  retractAgentMemoryFromApi,
  updateAgentMemorySettingsFromApi,
  type AgentMemoryInfo,
  type AgentMemoryKind,
  type AgentMemorySettingsInfo,
} from '../services/botsApi';

type Props = NativeStackScreenProps<RootStackParamList, 'AgentMemory'>;

// Kind labels are catalogue keys, not literals — the screen is localised
// through the aiAgent namespace like every other user-facing surface.
const KIND_LABEL_KEYS: Record<AgentMemoryKind, string> = {
  preference: 'memory.kindPreference',
  fact: 'memory.kindFact',
  directive: 'memory.kindDirective',
  episodic_summary: 'memory.kindEpisodicSummary',
};

type AgentMemoryT = ReturnType<typeof useAppTranslation>['t'];

function memorySubtitle(m: AgentMemoryInfo, t: AgentMemoryT): string {
  const kindLabel = t(KIND_LABEL_KEYS[m.kind] ?? 'memory.kindMemory');
  const scope = m.botId ? t('memory.scopeOneAgent') : t('memory.scopeAllAgents');
  const saved = m.createdAt.slice(0, 10);
  return `${kindLabel} · ${scope} · ${t('memory.savedOn', { date: saved })}`;
}

export default function AgentMemoryScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('aiAgent');
  const haptic = useHaptic();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const [settings, setSettings] = React.useState<AgentMemorySettingsInfo | null>(null);
  const [memories, setMemories] = React.useState<AgentMemoryInfo[]>([]);
  const [phase, setPhase] = React.useState<'loading' | 'error' | 'ready'>('loading');
  const [syncing, setSyncing] = React.useState<'memory' | 'extraction' | null>(null);

  const load = React.useCallback(async () => {
    setPhase('loading');
    try {
      const data = await fetchAgentMemoryFromApi();
      setSettings(data.settings);
      setMemories(data.memories);
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const toggleMemory = async (v: boolean) => {
    if (!settings || syncing) return;
    haptic.selection();
    setSyncing('memory');
    setSettings({ ...settings, memoryEnabled: v });
    try {
      setSettings(await updateAgentMemorySettingsFromApi({ memoryEnabled: v }));
    } catch {
      setSettings((s) => (s ? { ...s, memoryEnabled: !v } : s));
    } finally {
      setSyncing(null);
    }
  };

  const toggleExtraction = async (v: boolean) => {
    if (!settings || syncing) return;
    haptic.selection();
    setSyncing('extraction');
    setSettings({ ...settings, extractionEnabled: v });
    try {
      setSettings(await updateAgentMemorySettingsFromApi({ extractionEnabled: v }));
    } catch {
      setSettings((s) => (s ? { ...s, extractionEnabled: !v } : s));
    } finally {
      setSyncing(null);
    }
  };

  const forgetMemory = (memory: AgentMemoryInfo) => {
    haptic.light();
    Alert.alert(
      t('memory.forgetTitle'),
      memory.content,
      [
        { text: t('memory.keep'), style: 'cancel' },
        {
          text: t('memory.forget'),
          style: 'destructive',
          onPress: async () => {
            haptic.medium();
            const prev = memories;
            setMemories(prev.filter((m) => m.id !== memory.id));
            try {
              await retractAgentMemoryFromApi(memory.id);
            } catch {
              setMemories(prev);
              Alert.alert(t('memory.forgetFailedTitle'), t('memory.forgetFailedBody'));
            }
          },
        },
      ],
    );
  };

  const clearAll = () => {
    haptic.medium();
    Alert.alert(
      t('memory.clearConfirmTitle'),
      t('memory.clearConfirmBody', { count: memories.length }),
      [
        { text: t('memory.cancel'), style: 'cancel' },
        {
          text: t('memory.clearAll'),
          style: 'destructive',
          onPress: async () => {
            haptic.heavy();
            try {
              await clearAgentMemoriesFromApi();
              setMemories([]);
            } catch {
              Alert.alert(t('memory.clearFailedTitle'), t('memory.clearFailedBody'));
            }
          },
        },
      ],
    );
  };

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('memory.title')}
          onBack={() => navigation.goBack()}
        />
      }
    >
      {phase === 'loading' ? (
        <FlagshipState variant="loading" title={t('memory.loading')} />
      ) : phase === 'error' ? (
        <FlagshipState
          variant="error"
          title={t('memory.loadErrorTitle')}
          subtitle={t('memory.loadErrorBody')}
          actionLabel={t('memory.tryAgain')}
          onAction={load}
        />
      ) : (
        <>
          {/* ── Controls ── */}
          <SettingsSection title={t('memory.controls')} noCard>
            <SettingsRow
              icon="bookmark-outline"
              title={t('memory.rememberMe')}
              subtitle={t('memory.rememberMeHint')}
              toggleValue={settings?.memoryEnabled ?? false}
              onToggle={toggleMemory}
              syncing={syncing === 'memory'}
              isFirst
            />
            <SettingsRow
              icon="sparkles"
              title={t('memory.learnFromChats')}
              subtitle={t('memory.learnFromChatsHint')}
              toggleValue={settings?.extractionEnabled ?? false}
              onToggle={toggleExtraction}
              syncing={syncing === 'extraction'}
              disabled={!settings?.memoryEnabled}
              isLast
            />
          </SettingsSection>

          {/* ── Memories ── */}
          <SettingsSection
            title={memories.length > 0 ? t('memory.rememberedCount', { count: memories.length }) : t('memory.remembered')}
            noCard
          >
            {memories.length === 0 ? (
              <View style={styles.emptyBlock}>
                <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
                  {t('memory.emptyTitle')}
                </Text>
                <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
                  {settings?.memoryEnabled
                    ? t('memory.emptyBodyEnabled')
                    : t('memory.emptyBodyDisabled')}
                </Text>
              </View>
            ) : (
              memories.map((m, i) => (
                <SettingsRow
                  key={m.id}
                  title={m.content}
                  subtitle={memorySubtitle(m, t)}
                  onPress={() => forgetMemory(m)}
                  isFirst={i === 0}
                  isLast={i === memories.length - 1}
                  accessibilityLabel={t('memory.memoryA11y', { content: m.content })}
                  accessibilityHint={t('memory.memoryA11yHint')}
                />
              ))
            )}
          </SettingsSection>

          {memories.length > 0 ? (
            <FlagshipDangerZone
              title={t('memory.clearAllTitle')}
              description={t('memory.clearAllDescription')}
              actionLabel={t('memory.clearAllAction')}
              onAction={clearAll}
            />
          ) : null}
        </>
      )}
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    emptyBlock: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.lg,
    },
    emptyTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing,
      marginBottom: Space.xs,
    },
    emptyBody: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
    },
  });
}
