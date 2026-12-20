import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { ChromeGeometry, Space, Radius, Control } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppIcon } from '../components/common/AppIcon';
import { AppInput } from '../components/ui/AppInput';
import { Caption } from '../components/ui/Text';
import { useAppTranslation } from '../i18n/useAppTranslation';
import {
  MUTED_WORDS_LIMIT,
  MUTED_WORD_MAX_LENGTH,
} from '../services/accountApi';

type NavT = NativeStackNavigationProp<RootStackParamList>;

/**
 * MutedWordsScreen — the management surface for the receiver-side word
 * list (wave 98). Every word here folds incoming messages behind a
 * tap-to-show row, suppresses the inbox preview, and keeps muted content
 * off the lock screen. The list is the server's (users.muted_words):
 * edits are optimistic with rollback, and a failed save says so instead
 * of pretending the word stuck.
 */
export default function MutedWordsScreen() {
  const navigation = useNavigation<NavT>();
  const { show } = useToast();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');

  const mutedWords = useStore((s) => s.mutedWords);
  const loadMutedWords = useStore((s) => s.loadMutedWords);
  const addMutedWord = useStore((s) => s.addMutedWord);
  const removeMutedWord = useStore((s) => s.removeMutedWord);

  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const styles = useMemo(() => createStyles(colors), [colors]);

  const load = useCallback(() => {
    setLoading(true);
    setLoadFailed(false);
    loadMutedWords()
      .catch(() => setLoadFailed(true))
      .finally(() => setLoading(false));
  }, [loadMutedWords]);

  useEffect(() => {
    load();
  }, [load]);

  const atLimit = mutedWords.length >= MUTED_WORDS_LIMIT;
  const trimmedDraft = draft.trim();
  const canAdd = !atLimit && trimmedDraft.length > 0;

  const handleAdd = () => {
    if (!canAdd) return;
    addMutedWord(trimmedDraft).catch(() => {
      // The optimistic word already rolled back in the store — the toast is
      // the explanation for why it disappeared.
      show(t('mutedWords.saveError'), 'error');
    });
    setDraft('');
  };

  const handleRemove = (word: string) => {
    removeMutedWord(word).catch(() => {
      show(t('mutedWords.saveError'), 'error');
    });
  };

  const renderItem = useCallback(
    ({ item }: { item: string }) => (
      <View style={styles.wordRow}>
        <Text
          style={styles.wordText}
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        >
          {item}
        </Text>
        {/* Remove is a transparent 44pt target with a quiet glyph — the row's
            visible shape is the word, not a grey square (AGENTS.md §4: hit
            area and visible shape are different things). */}
        <AnimatedPressable
          onPress={() => handleRemove(item)}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          activeOpacity={0.6}
          accessibilityRole="button"
          accessibilityLabel={t('mutedWords.removeA11y', { word: item })}
          style={styles.removeTarget}
        >
          <AppIcon name="closeCircle" size="sm" color="textMuted" accessible={false} />
        </AnimatedPressable>
      </View>
    ),
    // handleRemove closes over the store action + toast + t, all stable per render scope.
    [styles, t] // eslint-disable-line react-hooks/exhaustive-deps
  );

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('mutedWords.title')}
          subtitle={t('mutedWords.subtitle')}
          onBack={() => navigation.goBack()}
        />
      }
      scrollEnabled={false}
    >
      <View style={styles.addWrap}>
        <AppInput
          value={draft}
          onChangeText={setDraft}
          placeholder={t('mutedWords.inputPlaceholder')}
          placeholderTextColor={colors.textMuted}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="done"
          onSubmitEditing={handleAdd}
          maxLength={MUTED_WORD_MAX_LENGTH}
          editable={!atLimit}
          containerStyle={styles.addInput}
          accessibilityLabel={t('mutedWords.inputPlaceholder')}
        />
        <AnimatedPressable
          onPress={handleAdd}
          disabled={!canAdd}
          activeOpacity={0.85}
          scaleValue={0.97}
          accessibilityRole="button"
          accessibilityLabel={t('mutedWords.add')}
          accessibilityState={{ disabled: !canAdd }}
          style={[styles.addButton, !canAdd && styles.addButtonDisabled]}
        >
          <Text style={styles.addButtonText}>{t('mutedWords.add')}</Text>
        </AnimatedPressable>
      </View>
      {atLimit ? (
        <Caption color={colors.textMuted} style={styles.limitNote}>
          {t('mutedWords.limitReached')}
        </Caption>
      ) : null}

      {loading ? (
        <View style={styles.skeleton}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={styles.skeletonRow} />
          ))}
        </View>
      ) : loadFailed ? (
        <FlagshipState
          variant="error"
          icon="alert-circle-outline"
          title={t('mutedWords.loadError')}
          subtitle={t('mutedWords.loadErrorSubtitle')}
          actionLabel={t('common.retry')}
          onAction={load}
        />
      ) : mutedWords.length === 0 ? (
        <FlagshipState
          variant="empty"
          icon="eye-off-outline"
          title={t('mutedWords.emptyTitle')}
          subtitle={t('mutedWords.emptyBody')}
        />
      ) : (
        <FlashList
          data={mutedWords}
          keyExtractor={(word) => word.toLowerCase()}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        />
      )}
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    addWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: Space.xs,
    },
    addInput: {
      flex: 1,
    },
    addButton: {
      minHeight: Control.row,
      justifyContent: 'center',
      paddingHorizontal: Space.lg,
      borderRadius: Radius.md,
      backgroundColor: colors.textPrimary,
    },
    addButtonDisabled: {
      opacity: 0.4,
    },
    addButtonText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textInverse,
    },
    limitNote: {
      paddingHorizontal: Space.md,
      paddingBottom: Space.xs,
    },
    listContent: {
      paddingHorizontal: Space.md,
      paddingTop: Space.xs,
      paddingBottom: ChromeGeometry.screenBottomInset,
    },
    wordRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.xsSm,
      minHeight: Control.row,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    wordText: {
      flex: 1,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary,
    },
    removeTarget: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: -Space.sm,
    },
    skeleton: {
      paddingHorizontal: Space.md,
      gap: Space.sm,
      paddingTop: Space.sm,
    },
    skeletonRow: {
      height: Control.row - Space.sm,
      borderRadius: Radius.md,
      backgroundColor: colors.surfaceAlt,
      opacity: 0.6,
    },
  });
}