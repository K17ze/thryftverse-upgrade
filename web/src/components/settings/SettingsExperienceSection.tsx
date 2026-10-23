'use client';

import { useState } from 'react';
import { SettingsSection } from './SettingsSection';
import { SettingsRow } from './SettingsRow';
import { settingsSectionId, type SettingsSheetId } from './settingsDestinations';
import type { ThemeMode } from './SettingsView';
import { Chip } from '@/components/ui/Chip';
import { ConfirmSheet } from '@/components/orders/ConfirmSheet';
import { useToast } from '@/components/ui/Toast';
import { useRecentSearches } from '@/components/search/searchHistory';
import { getAccentPreset, type AccentPreset } from '@/lib/accent';
import { CURRENCIES, type SupportedCurrencyCode } from '@/lib/constants/currencies';
import type { Density } from '@/lib/density';

const DENSITY_LABELS: Record<Density, string> = {
  compact: 'Compact',
  regular: 'Regular',
  editorial: 'Editorial',
};

const THEME_MODES: { value: ThemeMode; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

interface SettingsExperienceSectionProps {
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  hydrated: boolean;
  accent: AccentPreset;
  density: Density;
  /** The persisted display-currency pref — hydrated-gated like accent/density. */
  currencyCode: SupportedCurrencyCode;
  language: string;
  onOpenSheet: (sheet: Extract<SettingsSheetId, 'accent' | 'density' | 'language' | 'currency'>) => void;
}

/**
 * Visual & interaction experience preferences:
 * Appearance (System/Light/Dark), accent palette, local display currency,
 * layout density, i18n language, search history, and algorithm curation.
 */
export function SettingsExperienceSection({
  themeMode,
  setThemeMode,
  hydrated,
  accent,
  density,
  currencyCode,
  language,
  onOpenSheet,
}: SettingsExperienceSectionProps) {
  const { show } = useToast();
  const { recent, clear } = useRecentSearches();
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);

  /** Honest pre-state — an already-empty history gets the truth up front,
   *  not a confirm sheet pretending there's something to clear. */
  const requestClearHistory = () => {
    if (recent.length === 0) {
      show('Search history is already empty', 'info');
      return;
    }
    setConfirmClearHistory(true);
  };

  return (
    <>
      <SettingsSection
        id={settingsSectionId('Experience')}
        title="Experience"
      >
        <SettingsRow
          icon="moon"
          label="Appearance"
          trailing={
            <div
              role="group"
              aria-label="Appearance"
              className="flex flex-wrap items-center justify-end gap-1.5"
            >
              {THEME_MODES.map((m) => (
                <Chip
                  key={m.value}
                  selected={themeMode === m.value}
                  onClick={() => setThemeMode(m.value)}
                >
                  {m.label}
                </Chip>
              ))}
            </div>
          }
        />
        <SettingsRow
          icon="palette"
          label="Accent colour"
          value={hydrated ? getAccentPreset(accent)?.label : undefined}
          onClick={() => onOpenSheet('accent')}
        />
        <SettingsRow
          icon="globe"
          label="Local currency"
          subtitle="How prices display across the app"
          value={hydrated ? `${currencyCode} (${CURRENCIES[currencyCode].symbol})` : undefined}
          onClick={() => onOpenSheet('currency')}
        />
        <SettingsRow
          icon="layers"
          label="Density"
          subtitle="How roomy lists and feeds feel"
          value={hydrated ? DENSITY_LABELS[density] : undefined}
          onClick={() => onOpenSheet('density')}
        />
        <SettingsRow
          icon="language"
          label="Language"
          value={language}
          onClick={() => onOpenSheet('language')}
        />
        <SettingsRow
          icon="options"
          label="Personalisation"
          subtitle="Audience, sizes, brands and members"
          href="/settings/personalisation"
        />
        <SettingsRow
          icon="sparkles"
          label="Recommendations"
          subtitle="Photo enhancement, title and price suggestions"
          href="/settings/recommendations"
        />
        <SettingsRow
          icon="accessibility"
          label="Accessibility"
          subtitle="Text size, motion and contrast"
          href="/settings/accessibility"
        />
        <SettingsRow
          icon="feed"
          label="Your feed"
          subtitle="Tune what your feed favours"
          href="/agents/algorithm"
        />
        <SettingsRow
          icon="leaf"
          label="Sustainability"
          href="/settings/sustainability"
        />
        {/* Search history — the mobile rows.searchHistory port. Scoped to
            the session identity's localStorage bucket (same key the
            search surfaces read), cleared via an explicit confirm. */}
        <SettingsRow
          icon="clock"
          label="Search history"
          subtitle="Clear recent searches"
          onClick={requestClearHistory}
        />
      </SettingsSection>

      <ConfirmSheet
        sheet={
          confirmClearHistory
            ? {
                title: 'Clear search history?',
                message:
                  'Your recent searches on this device will be removed. This can’t be undone.',
                confirmLabel: 'Clear',
                variant: 'destructive',
                onConfirm: () => {
                  setConfirmClearHistory(false);
                  clear();
                  show('Search history cleared', 'success');
                },
              }
            : null
        }
        onDismiss={() => setConfirmClearHistory(false)}
      />
    </>
  );
}
