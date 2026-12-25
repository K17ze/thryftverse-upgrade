import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Radius, Space, Control, HitSlop } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { IconSize } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { AppButton } from '../ui/AppButton';
import { SettingsSection } from '../settings/SettingsSection';
import { useToast } from '../../context/ToastContext';
import { useStore } from '../../store/useStore';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  addMyFeedMute,
  fetchMyFeedMutes,
  removeMyFeedMute,
  type FeedMute,
  type FeedMuteKind,
} from '../../services/accountApi';

/**
 * Hidden from your feed — the buyer's category/brand mutes (migration 427;
 * eBay FeedPreferencesActivity grammar, OBSERVED via REA). The per-listing
 * "Not interested" loop stays on the feed tiles; this is the coarser taste
 * statement, enforced server-side in /feed/home.
 *
 * Account-backed: the section renders for signed-in users only — guests get
 * no dead control (the browse-first philosophy this screen already follows).
 * A failed read states itself quietly instead of pretending the list is
 * empty; adds and removes repaint from the server's answer.
 */
export function FeedMutesSection() {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('personalisation');
  const { show } = useToast();
  const currentUser = useStore((state) => state.currentUser);

  const [mutes, setMutes] = useState<FeedMute[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [kind, setKind] = useState<FeedMuteKind>('category');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await fetchMyFeedMutes();
      setMutes(next);
      setLoadFailed(false);
    } catch {
      setMutes(null);
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    void load();
  }, [currentUser, load]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        body: {
          paddingHorizontal: Space.md,
          paddingVertical: Space.smMd,
        },
        intro: {
          ...TypographyV2.body,
          color: colors.textMuted,
        },
        kindRow: {
          flexDirection: 'row',
          gap: Space.xs,
          marginTop: Space.smMd,
        },
        kindPill: {
          minHeight: Control.chrome,
          paddingHorizontal: Space.smMd,
          borderRadius: Radius.full,
          borderWidth: 1,
          borderColor: colors.border,
          alignItems: 'center',
          justifyContent: 'center',
        },
        kindPillActive: {
          backgroundColor: colors.brandSubtle,
          borderColor: colors.brand,
        },
        kindText: {
          ...TypographyV2.label,
          color: colors.textMuted,
        },
        kindTextActive: {
          color: colors.textPrimary,
        },
        inputRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Space.sm,
          marginTop: Space.smMd,
        },
        input: {
          flex: 1,
          minHeight: Control.row,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: Radius.md,
          paddingHorizontal: Space.smMd,
          color: colors.textPrimary,
        },
        chips: {
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: Space.xs,
          marginTop: Space.smMd,
        },
        chip: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Space.xxs,
          minHeight: Control.chrome,
          paddingLeft: Space.smMd,
          paddingRight: Space.xs,
          borderRadius: Radius.full,
          borderWidth: 1,
          borderColor: colors.border,
        },
        chipText: {
          ...TypographyV2.label,
          color: colors.textPrimary,
        },
        chipKind: {
          ...TypographyV2.label,
          color: colors.textMuted,
        },
        empty: {
          ...TypographyV2.body,
          color: colors.textSecondary,
          marginTop: Space.smMd,
        },
        loadFailed: {
          ...TypographyV2.body,
          color: colors.dangerText,
          marginTop: Space.smMd,
        },
      }),
    [colors],
  );

  // Guests never see the section — account-backed tuning only.
  if (!currentUser) return null;

  const add = async () => {
    const value = draft.trim();
    if (!value || busy) return;
    setBusy(true);
    try {
      await addMyFeedMute(kind, value);
      setDraft('');
      show(t('feedMutes.hiddenToast', { value }), 'success');
      await load();
    } catch {
      show(t('feedMutes.addFailed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (mute: FeedMute) => {
    try {
      await removeMyFeedMute(mute.id);
      await load();
    } catch {
      show(t('feedMutes.removeFailed'), 'error');
    }
  };

  return (
    <SettingsSection title={t('feedMutes.title')}>
      <View style={styles.body}>
        <Text style={styles.intro} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {t('feedMutes.intro')}
        </Text>

        <View style={styles.kindRow} role="group" aria-label={t('feedMutes.kindGroupA11y')}>
          {(['category', 'brand'] as const).map((k) => {
            const active = kind === k;
            return (
              <Pressable
                key={k}
                onPress={() => setKind(k)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={k === 'category' ? t('feedMutes.kindCategory') : t('feedMutes.kindBrand')}
                style={[styles.kindPill, active && styles.kindPillActive]}
              >
                <Text
                  style={[styles.kindText, active && styles.kindTextActive]}
                  maxFontSizeMultiplier={MAX_FONT_SCALE.content}
                >
                  {k === 'category' ? t('feedMutes.kindCategory') : t('feedMutes.kindBrand')}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={() => void add()}
            placeholder={
              kind === 'category' ? t('feedMutes.placeholderCategory') : t('feedMutes.placeholderBrand')
            }
            placeholderTextColor={colors.textMuted}
            maxLength={60}
            autoCorrect={false}
            accessibilityLabel={kind === 'category' ? t('feedMutes.placeholderCategory') : t('feedMutes.placeholderBrand')}
          />
          <AppButton
            title={busy ? t('feedMutes.hiding') : t('feedMutes.hide')}
            variant="primary"
            size="md"
            disabled={draft.trim().length === 0}
            loading={busy}
            onPress={() => void add()}
            accessibilityLabel={t('feedMutes.hide')}
          />
        </View>

        {loadFailed ? (
          <Text style={styles.loadFailed} accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('feedMutes.loadFailed')}
          </Text>
        ) : mutes === null ? (
          <View style={styles.chips} aria-busy>
            <ActivityIndicator size="small" color={colors.textMuted} />
          </View>
        ) : mutes.length === 0 ? (
          <Text style={styles.empty} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('feedMutes.empty')}
          </Text>
        ) : (
          <View style={styles.chips}>
            {mutes.map((mute) => (
              <View key={mute.id} style={styles.chip}>
                <Text style={styles.chipKind} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {mute.kind === 'brand' ? t('feedMutes.kindBrand') : t('feedMutes.kindCategory')} ·
                </Text>
                <Text style={styles.chipText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {mute.value}
                </Text>
                // Glyph-only control: the drawn xs glyph IS the box — the
                // derivation follows it to the 44pt floor (hit-area contract).
                <Pressable
                  onPress={() => void remove(mute)}
                  hitSlop={HitSlop.around(IconSize.xs)}
                  accessibilityRole="button"
                  accessibilityLabel={t('feedMutes.removeA11y', { value: mute.value })}
                >
                  <AppIcon concept="close" size={IconSize.xs} color="textMuted" decorative />
                </Pressable>
              </View>
            ))}
          </View>
        )}
      </View>
    </SettingsSection>
  );
}