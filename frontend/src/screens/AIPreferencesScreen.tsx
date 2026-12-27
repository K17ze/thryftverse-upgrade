/**
 * AIPreferencesScreen — central control surface for assisted features.
 *
 * Lets the user enable or disable every suggestion surface in Thryftverse:
 * listing suggestions, photo enhancement, search autocomplete, chat agents,
 * auto-negotiation, confidence indicators, and algorithm transparency.
 *
 * Per AGENTS.md §11 (Truthful UI): preferences are persisted on-device only —
 * the backend account-preferences endpoint does not yet support AI feature
 * toggles, so the honesty notice is always shown (not just in demo builds).
 * We never claim the toggles reconfigure a live backend — they record the
 * user's choice on this device.
 *
 * Reader map (updated 2026-12-26): the store's shape, defaults, and storage
 * access live in services/aiPreferences.ts (single source of truth); this
 * screen is its writer, and assisted-feature surfaces read it through the
 * useAIPreferenceEnabled(flag) hook (hooks/useAIPreferences.ts), which
 * returns masterEnabled && flag and fails open to the defaults until the
 * store hydrates. WIRED natively: searchAutocomplete — the discovery
 * typeahead suppresses its ranked autocomplete rows when the flag (or the
 * master switch) is off (hooks/discovery/useDiscoveryTypeahead.ts); recents
 * and trending are not autocomplete and stay. listingSuggestions — the sell
 * composer's "Listing suggestions" assist banner is hidden when the flag (or
 * the master switch) is off (hooks/sell/useSellScreenData.ts), and
 * AIPoweredListingScreen renders an honest off-state without running analysis
 * — so the command-palette and deep-link entries also land on a truthful
 * "this is off" screen rather than a silent empty flow. chatAgents — every
 * chat-agent entry point is suppressed when the flag (or the master switch)
 * is off: the composer agent row, suggestions and quick replies (ChatScreen),
 * the action-sheet "Add assistant" item (ChatActionSheet hideAgent), the
 * context-menu "Ask agent" item (MessageContextMenu showAskAgent), and the
 * picker (ChatSheets + NewMessageScreen) — so no control leads to a
 * suppressed picker. STILL RECORD-ONLY natively: photoEnhancement (no native
 * surface yet), smartSell, confidenceDisplay. The web port
 * ('thryftverse.web.ai-prefs') already wires three of the six. The
 * always-rendered notice below stays truthful throughout: some features are
 * in preview and may not yet respond to these settings.
 *
 * Anti-AI art direction (audit §01): all labels are phrased around benefit,
 * not implementation technology. No "AI" prefix on feature names — the user
 * cares about what the feature does, not how it works internally.
 *
 * Design (per AGENTS.md §4):
 * - Flat composition, hairline separators, no card-on-card
 * - One dominant panel (the feature list)
 * - Max two non-avatar radius sizes (Radius.md for the hero, Radius.lg for
 *   the explanation block)
 * - Max three type sizes per viewport (title, body, caption)
 * - All colors via useAppTheme(), all geometry via design tokens
 *
 * State coverage (per AGENTS.md §14):
 * - Populated: full preference set
 * - Disabled: master toggle disables all dependent rows
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppIcon } from '../components/common/AppIcon';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useHaptic } from '../hooks/useHaptic';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsRow } from '../components/settings/SettingsRow';
import { useAppTranslation } from '../i18n/useAppTranslation';
import {
  DEFAULT_PREFS,
  readStoredAIPreferences,
  writeStoredAIPreferences,
} from '../services/aiPreferences';
import { Control, Space, Radius } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';

type Props = NativeStackScreenProps<RootStackParamList, 'AIPreferences'>;

export default function AIPreferencesScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { t: ts } = useAppTranslation('settings');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  // Preference state — persisted to AsyncStorage so it survives app restarts.
  // The backend account-preferences endpoint does not yet support AI feature
  // toggles, so these are device-local in every build — the honesty notice
  // below is always rendered, not gated on __DEV__ (truthful per AGENTS.md §11).
  const [masterEnabled, setMasterEnabled] = React.useState(DEFAULT_PREFS.masterEnabled);
  const [listingSuggestions, setListingSuggestions] = React.useState(DEFAULT_PREFS.listingSuggestions);
  const [photoEnhancement, setPhotoEnhancement] = React.useState(DEFAULT_PREFS.photoEnhancement);
  const [searchAutocomplete, setSearchAutocomplete] = React.useState(DEFAULT_PREFS.searchAutocomplete);
  const [chatAgents, setChatAgents] = React.useState(DEFAULT_PREFS.chatAgents);
  const [smartSell, setSmartSell] = React.useState(DEFAULT_PREFS.smartSell);
  const [confidenceDisplay, setConfidenceDisplay] = React.useState(DEFAULT_PREFS.confidenceDisplay);
  const [hydrated, setHydrated] = React.useState(false);

  // Hydrate from the shared on-device preference store on mount. The service
  // read never throws and yields {} for a missing or corrupt entry; the
  // per-field guards below keep the default for any field the stored object
  // does not carry as a real boolean, so a partial or stale store degrades
  // field by field rather than all at once.
  React.useEffect(() => {
    let mounted = true;
    void readStoredAIPreferences().then((stored) => {
      if (!mounted) return;
      if (typeof stored.masterEnabled === 'boolean') setMasterEnabled(stored.masterEnabled);
      if (typeof stored.listingSuggestions === 'boolean') setListingSuggestions(stored.listingSuggestions);
      if (typeof stored.photoEnhancement === 'boolean') setPhotoEnhancement(stored.photoEnhancement);
      if (typeof stored.searchAutocomplete === 'boolean') setSearchAutocomplete(stored.searchAutocomplete);
      if (typeof stored.chatAgents === 'boolean') setChatAgents(stored.chatAgents);
      if (typeof stored.smartSell === 'boolean') setSmartSell(stored.smartSell);
      if (typeof stored.confidenceDisplay === 'boolean') setConfidenceDisplay(stored.confidenceDisplay);
      setHydrated(true);
    });
    return () => { mounted = false; };
  }, []);

  // Persist to the shared on-device preference store whenever preferences
  // change (after hydration). The service write swallows storage failures —
  // the in-memory state above stays the source of truth for this session, and
  // the next successful change re-attempts the write.
  React.useEffect(() => {
    if (!hydrated) return;
    void writeStoredAIPreferences({
      masterEnabled,
      listingSuggestions,
      photoEnhancement,
      searchAutocomplete,
      chatAgents,
      smartSell,
      confidenceDisplay });
  }, [hydrated, masterEnabled, listingSuggestions, photoEnhancement, searchAutocomplete, chatAgents, smartSell, confidenceDisplay]);

  const activeCount = [
    listingSuggestions,
    photoEnhancement,
    searchAutocomplete,
    chatAgents,
    smartSell,
    confidenceDisplay,
  ].filter(Boolean).length;

  const handleMasterToggle = (v: boolean) => {
    haptic.selection();
    setMasterEnabled(v);
    if (!v) {
      setListingSuggestions(false);
      setPhotoEnhancement(false);
      setSearchAutocomplete(false);
      setChatAgents(false);
      setSmartSell(false);
      setConfidenceDisplay(false);
    }
  };

  const toggleWithHaptic = (setter: React.Dispatch<React.SetStateAction<boolean>>) => (v: boolean) => {
    haptic.selection();
    setter(v);
  };

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={ts('aiPreferences.title')}
          onBack={() => navigation.goBack()}
        />
      }
    >
      {/* ── Honesty notice (truthful UI per AGENTS.md §11) ──
          Always rendered: these toggles are device-local in every build and
          some features are still in preview, so the notice is not a demo-only
          indicator. */}
      <View
        style={[styles.demoBanner, { backgroundColor: colors.surfaceAlt }]}
        accessibilityRole="header"
        accessibilityLabel={ts('aiPreferences.deviceNoticeA11y')}
      >
        <AppIcon concept="info" size="sm" color="textSecondary" decorative />
        <Text style={styles.demoBannerText}>
          {ts('aiPreferences.deviceNotice')}
        </Text>
      </View>

      {/* ── Summary — flat intro block with active count ── */}
        <View style={styles.summaryBlock}>
          <Text style={[styles.summaryTitle, { color: colors.textPrimary }]}>
            {masterEnabled ? ts('aiPreferences.summaryOn', { count: activeCount }) : ts('aiPreferences.summaryAllOff')}
          </Text>
          <Text style={[styles.summarySubtitle, { color: colors.textSecondary }]}>
            {activeCount === 6 ? ts('aiPreferences.summaryAll') : activeCount === 0 ? ts('aiPreferences.summaryNone') : ts('aiPreferences.summarySome')}
          </Text>
          <View style={styles.progressRow}>
            <View style={[styles.progressTrack, { backgroundColor: colors.surfaceAlt }]}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${(activeCount / 6) * 100}%`, backgroundColor: colors.brand },
                ]}
              />
            </View>
            <Text style={[styles.progressLabel, { color: colors.textMuted }]}>
              {activeCount}/6
            </Text>
          </View>
        </View>

      {/* ── Master toggle ── */}
        <SettingsSection title={ts('aiPreferences.masterSection')} noCard>
          <SettingsRow
            icon="power-outline"
            title={ts('aiPreferences.masterTitle')}
            subtitle={ts('aiPreferences.masterSubtitle')}
            toggleValue={masterEnabled}
            onToggle={handleMasterToggle}
            isFirst
            isLast
          />
        </SettingsSection>

      {/* ── Feature toggles ── */}
        <SettingsSection title={ts('aiPreferences.featuresSection')} noCard>
          <SettingsRow
            icon="bulb-outline"
            title={ts('aiPreferences.listingSuggestions')}
            subtitle={ts('aiPreferences.listingSuggestionsSub')}
            toggleValue={listingSuggestions}
            onToggle={toggleWithHaptic(setListingSuggestions)}
            disabled={!masterEnabled}
            isFirst
          />
          <SettingsRow
            icon="image-outline"
            title={ts('aiPreferences.photoEnhancement')}
            subtitle={ts('aiPreferences.photoEnhancementSub')}
            toggleValue={photoEnhancement}
            onToggle={toggleWithHaptic(setPhotoEnhancement)}
            disabled={!masterEnabled}
          />
          <SettingsRow
            icon="search-outline"
            title={ts('aiPreferences.searchAutocomplete')}
            subtitle={ts('aiPreferences.searchAutocompleteSub')}
            toggleValue={searchAutocomplete}
            onToggle={toggleWithHaptic(setSearchAutocomplete)}
            disabled={!masterEnabled}
          />
          <SettingsRow
            icon="chatbubble-ellipses-outline"
            title={ts('aiPreferences.chatAgents')}
            subtitle={ts('aiPreferences.chatAgentsSub')}
            toggleValue={chatAgents}
            onToggle={toggleWithHaptic(setChatAgents)}
            disabled={!masterEnabled}
          />
          <SettingsRow
            icon="trending-up-outline"
            title={ts('aiPreferences.smartSell')}
            subtitle={ts('aiPreferences.smartSellSub')}
            toggleValue={smartSell}
            onToggle={toggleWithHaptic(setSmartSell)}
            disabled={!masterEnabled}
          />
          <SettingsRow
            icon="stats-chart-outline"
            title={ts('aiPreferences.confidenceDisplay')}
            subtitle={ts('aiPreferences.confidenceDisplaySub')}
            toggleValue={confidenceDisplay}
            onToggle={toggleWithHaptic(setConfidenceDisplay)}
            disabled={!masterEnabled}
            isLast
          />
        </SettingsSection>

      {/* ── Transparency ── */}
        <SettingsSection title={ts('aiPreferences.transparencySection')} noCard>
          <SettingsRow
            icon="git-network-outline"
            title={ts('aiPreferences.algorithmTransparency')}
            subtitle={ts('aiPreferences.algorithmTransparencySub')}
            onPress={() => navigation.navigate('YourAlgorithm')}
            isFirst
          />
          <SettingsRow
            icon="bookmark-outline"
            title={ts('aiPreferences.agentMemory')}
            subtitle={ts('aiPreferences.agentMemorySub')}
            onPress={() => navigation.navigate('AgentMemory')}
            isLast
          />
        </SettingsSection>

      {/* ── Data usage — inline explanation ── */}
        <View style={styles.dataUsageBlock}>
          <View style={styles.dataUsageHeader}>
            <AppIcon name="server-outline" size="compact" color="textSecondary" decorative />
            <Text style={[styles.dataUsageTitle, { color: colors.textPrimary }]}>{ts('aiPreferences.dataUsageTitle')}</Text>
          </View>
          <Text style={[styles.dataUsageBody, { color: colors.textSecondary }]}>
            {ts('aiPreferences.dataUsageBody')}
          </Text>
        </View>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    demoBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      borderRadius: Radius.md,
      marginBottom: Space.md },
    demoBannerText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textSecondary,
      flex: 1 },
    summaryBlock: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      marginBottom: Space.md },
    summaryTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing },
    summarySubtitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      marginTop: Space.xxs,
      letterSpacing: TypographyV2.meta.letterSpacing },
    progressRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      marginTop: Space.md },
    progressTrack: {
      flex: 1,
      height: Space.xsSm,
      borderRadius: Radius.sm,
      backgroundColor: colors.border,
      overflow: 'hidden' },
    progressFill: {
      height: '100%',
      borderRadius: Radius.sm,
      backgroundColor: colors.brand },
    progressLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      letterSpacing: TypographyV2.meta.letterSpacing,
      minWidth: Control.chrome,
      textAlign: 'right' },
    dataUsageBlock: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.md,
      marginBottom: Space.md },
    dataUsageHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      marginBottom: Space.xs },
    dataUsageTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing },
    dataUsageBody: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing } });
}
