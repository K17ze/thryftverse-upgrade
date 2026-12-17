import {
  Control,
  HitSlop } from '../../../theme/designTokens';
import React,
  {
  useState,
  useCallback,
  useEffect,
  useMemo,
  useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import {
  FlashList,
  ListRenderItem } from '@shopify/flash-list';
import { AppIcon } from '../../../components/common/AppIcon';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { fetchLooksFromApi } from '../../../services/looksApi';
import { createStableId } from '../../../utils/createStableId';
import { useHaptic } from '../../../hooks/useHaptic';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { PickerShell, baseLayer, createStyles } from './pickerShared';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ── Look Picker ────────────────────────────────────────────────────

export const LookPicker = React.memo(function LookPicker({ onClose, onAddLayer }: { onClose: () => void; onAddLayer: (layer: CreatorLayer) => void }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const { width: screenWidth } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors, screenWidth), [colors, screenWidth]);
  const [query, setQuery] = useState('');
  const [allLooks, setAllLooks] = useState<Array<{ id: string; caption: string; mediaUrl: string; posterUrl: string | null; mediaType?: string; creatorId: string }>>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const loadLooks = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetchLooksFromApi({ status: 'published', sort: 'recent', limit: 120 });
      if (!mountedRef.current) return;
      setAllLooks(res.items
        .filter((l) => l.visibility === 'public' && l.status === 'published')
        .map((l) => ({
          id: l.id,
          caption: l.caption || l.title,
          mediaUrl: l.mediaUrl,
          posterUrl: l.posterUrl ?? null,
          mediaType: l.mediaType,
          creatorId: l.creatorId })));
    } catch (err) {
      if (!mountedRef.current) return;
      setError((err as Error).message || t('stickers.look.loadError'));
    } finally {
      if (mountedRef.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLooks();
  }, [loadLooks]);

  const filtered = useMemo(() => {
    if (!query.trim()) return allLooks;
    const q = query.trim().toLowerCase();
    return allLooks.filter((l) => l.caption.toLowerCase().includes(q));
  }, [allLooks, query]);

  const handleSelect = useCallback((item: { id: string; caption: string; mediaUrl: string; posterUrl?: string | null; mediaType?: string }) => {
    haptic.selection();
    onAddLayer({
      ...baseLayer(createStableId('look'), 10),
      type: 'look',
      width: 0.2,
      height: 0.08,
      payload: {
        lookId: item.id,
        snapshotCaption: item.caption,
        // Video looks must snapshot the JPEG poster, not the m3u8 playlist.
        snapshotImageUrl: item.mediaType === 'video' ? (item.posterUrl ?? item.mediaUrl) : item.mediaUrl } });
    onClose();
  }, [onAddLayer, onClose, haptic]);

  const renderLookItem = useCallback<ListRenderItem<{ id: string; caption: string; mediaUrl: string; posterUrl: string | null; mediaType?: string; creatorId: string }>>(({ item }) => (
    <AnimatedPressable onPress={() => handleSelect(item)} style={styles.resultRow} accessibilityLabel={t('stickers.look.selectA11y', { name: item.caption })}
    accessibilityHint={t('stickers.look.selectHint')} accessibilityRole="button" >
      <View style={styles.resultAvatar}><AppIcon name="shirt-outline" size="sm" color="textSecondary" decorative /></View>
      <View style={styles.resultInfo}>
        <Text style={styles.resultName} numberOfLines={2}>{item.caption}</Text>
      </View>
    </AnimatedPressable>
  ), [handleSelect, styles, colors, t]);

  return (
    <PickerShell title={t('stickers.look.addTitle')} onClose={onClose} compact>
      <View style={styles.searchRow}>
        <AppIcon concept="search" variant="filled" size="sm" color="textMuted" style={styles.searchIcon} decorative />
        <TextInput
          style={styles.searchInput}
          placeholder={t('stickers.look.searchPlaceholder')}
          placeholderTextColor={colors.textMuted}
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          accessibilityLabel={t('stickers.look.searchA11y')}
          accessibilityHint={t('stickers.look.searchHint')}
        />
        {isLoading && <ActivityIndicator size="small" color={colors.brand} />}
      </View>
      {error ? (
        <View style={styles.errorBody}>
          <Text style={styles.errorText}>{t('stickers.look.loadError')}</Text>
          <AnimatedPressable onPress={loadLooks} style={styles.retryBtn} accessibilityLabel={t('stickers.look.retryA11y')}
          accessibilityHint={t('stickers.look.retryHint')} accessibilityRole="button" hitSlop={HitSlop.around(Control.chrome)} >
            <Text style={styles.retryBtnText}>{t('common:buttons.retry')}</Text>
          </AnimatedPressable>
        </View>
      ) : (
        <FlashList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={renderLookItem}
          style={styles.resultList}
          keyboardShouldPersistTaps="handled"
          drawDistance={250}
          ListEmptyComponent={!isLoading ? <View style={styles.emptyState}><Text style={styles.emptyText}>{t('stickers.look.empty')}</Text></View> : null}
        />
      )}
    </PickerShell>
  );
});
