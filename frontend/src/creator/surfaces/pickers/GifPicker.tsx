import { Control, HitSlop } from '../../../theme/designTokens';
import React, {
  useState,
  useCallback,
  useEffect,
  useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  ActivityIndicator } from 'react-native';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { Image } from 'expo-image';
import {
  FlashList,
  ListRenderItem } from '@shopify/flash-list';
import { AppIcon } from '../../../components/common/AppIcon';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { createStableId } from '../../../utils/createStableId';
import { useHaptic } from '../../../hooks/useHaptic';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { PickerShell, baseLayer, createStyles, GIF_GRID_COLUMNS } from './pickerShared';
import { useSheetContentWidth } from '../../shared/sheetChrome';

// ── GIF Picker ────────────────────────────────────────────────────
// GIPHY-style search: trending GIFs on load, search by query.
// Uses the GIPHY public API with a configured key
// (EXPO_PUBLIC_GIPHY_API_KEY). The retired 'dc6zaTOxFJmzC' beta key is
// deliberately not used as a fallback — when no key is configured the
// picker fails closed and shows an honest unavailable state instead of
// hammering a dead key.

const GIPHY_API_KEY = process.env.EXPO_PUBLIC_GIPHY_API_KEY?.trim() ?? '';
const GIPHY_CONFIGURED = GIPHY_API_KEY.length > 0;
const GIPHY_BASE = 'https://api.giphy.com/v1/gifs';

const GIF_CATEGORIES: Array<{ key: string; labelKey: string; tag: string }> = [
  { key: 'trending', labelKey: 'stickers.gif.catTrending', tag: '' },
  { key: 'reactions', labelKey: 'stickers.gif.catReactions', tag: 'reactions' },
  { key: 'emotions', labelKey: 'stickers.gif.catEmotions', tag: 'emotions' },
  { key: 'animals', labelKey: 'stickers.gif.catAnimals', tag: 'animals' },
  { key: 'celebrate', labelKey: 'stickers.gif.catCelebrate', tag: 'celebrate' },
  { key: 'memes', labelKey: 'stickers.gif.catMem', tag: 'memes' },
];

interface GifResult {
  id: string;
  gifUrl: string;
  stillUrl: string;
  altText: string;
  width: number;
  height: number;
}

// Minimal shape of a GIPHY API gif object — only the fields this picker reads.
interface GiphyImageVariant {
  url?: string;
  width?: string;
  height?: string;
}
interface GiphyGif {
  id: string;
  title?: string;
  images?: {
    fixed_height?: GiphyImageVariant;
    fixed_height_still?: GiphyImageVariant;
    original?: GiphyImageVariant;
    original_still?: GiphyImageVariant;
  };
}

export const GifPicker = React.memo(function GifPicker({ onClose, onAddLayer }: { onClose: () => void; onAddLayer: (layer: CreatorLayer) => void }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  /* Tiles are measured from the sheet's content width through the shared picker
     owner, like every other picker in this family. This previously used the window
     width while the grid sits inside a sheet narrower than the window, so the tiles
     were sized against a width they never actually occupied. Gif density is the
     picker's own choice — two across for readable previews — not the product-feed
     ladder's. */
  const sheetContentWidth = useSheetContentWidth();
  const styles = React.useMemo(
    () => createStyles(colors, sheetContentWidth, GIF_GRID_COLUMNS),
    [colors, sheetContentWidth],
  );
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('trending');
  const [results, setResults] = useState<GifResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const fetchGifs = useCallback(async (searchQuery: string, category: string) => {
    if (!mountedRef.current || !GIPHY_CONFIGURED) return;
    setIsLoading(true);
    setError(null);
    try {
      const catDef = GIF_CATEGORIES.find((c) => c.key === category);
      const catTag = catDef?.tag ?? '';
      const useTrending = !searchQuery.trim() && (!catTag || category === 'trending');
      const endpoint = searchQuery.trim()
        ? `${GIPHY_BASE}/search?api_key=${GIPHY_API_KEY}&q=${encodeURIComponent(searchQuery.trim())}&limit=24&rating=g`
        : useTrending
          ? `${GIPHY_BASE}/trending?api_key=${GIPHY_API_KEY}&limit=24&rating=g`
          : `${GIPHY_BASE}/search?api_key=${GIPHY_API_KEY}&q=${encodeURIComponent(catTag)}&limit=24&rating=g`;
      const res = await fetch(endpoint);
      if (!res.ok) throw new Error(`GIPHY ${res.status}`);
      const json = (await res.json()) as { data?: GiphyGif[] };
      if (!mountedRef.current) return;
      const gifs: GifResult[] = (json.data ?? []).map((g) => ({
        id: g.id,
        gifUrl: g.images?.fixed_height?.url ?? g.images?.original?.url ?? '',
        stillUrl: g.images?.fixed_height_still?.url ?? g.images?.original_still?.url ?? '',
        altText: g.title?.slice(0, 80) ?? 'GIF',
        width: parseInt(g.images?.fixed_height?.width ?? '200', 10),
        height: parseInt(g.images?.fixed_height?.height ?? '200', 10) })).filter((g: GifResult) => g.gifUrl);
      setResults(gifs);
    } catch (err) {
      if (!mountedRef.current) return;
      setError((err as Error).message || t('stickers.gif.loadError'));
    } finally {
      if (mountedRef.current) setIsLoading(false);
    }
  }, []);

  // Load trending on mount — only when a key is configured.
  useEffect(() => {
    if (GIPHY_CONFIGURED) fetchGifs('', 'trending');
  }, [fetchGifs]);

  // Debounced search — refetch when query or category changes
  useEffect(() => {
    if (!GIPHY_CONFIGURED) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      fetchGifs(query, activeCategory);
    }, 350);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [query, activeCategory, fetchGifs]);

  const handleCategorySelect = useCallback((catKey: string) => {
    haptic.selection();
    setActiveCategory(catKey);
    setQuery('');
  }, [haptic]);

  const handleSelect = useCallback((gif: GifResult) => {
    haptic.selection();
    onAddLayer({
      ...baseLayer(createStableId('gif'), 10),
      type: 'gif',
      width: 0.25,
      height: 0.25 * (gif.height / gif.width),
      payload: {
        gifUrl: gif.gifUrl,
        stillUrl: gif.stillUrl,
        altText: gif.altText,
        source: 'giphy',
        opacity: 1 } });
    onClose();
  }, [onAddLayer, onClose, haptic]);

  const renderGifItem = useCallback<ListRenderItem<GifResult>>(({ item }) => (
    <AnimatedPressable
      onPress={() => handleSelect(item)}
      style={styles.gifCell}
      accessibilityLabel={t('stickers.gif.selectA11y', { name: item.altText })}
      accessibilityHint={t('stickers.gif.selectHint')}
      accessibilityRole="button"

    >
      <Image
        source={{ uri: item.stillUrl || item.gifUrl }}
        style={styles.gifThumb}
        contentFit="cover"
      />
    </AnimatedPressable>
  ), [handleSelect, styles, t]);

  return (
    <PickerShell title={t('stickers.gif.sheetTitle')} onClose={onClose} compact>
      {/* Category chips — premium style matching sticker tray */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.gifCategoryScroll} contentContainerStyle={styles.gifCategoryContent}>
        {GIF_CATEGORIES.map((cat) => {
          const isActive = activeCategory === cat.key;
          const catLabel = t(cat.labelKey);
          return (
            <AnimatedPressable
              key={cat.key}
              onPress={() => handleCategorySelect(cat.key)}
              style={[
                styles.gifCategoryChip,
                isActive && { backgroundColor: colors.brand },
              ]}
              accessibilityLabel={t('stickers.gif.categoryA11y', { name: catLabel })}
              accessibilityHint={t('stickers.gif.categoryHint')}
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
            hitSlop={HitSlop.around(Control.chrome)}
              
            >
              <Text style={[styles.gifCategoryChipText, isActive && { color: colors.textInverse }]}>
                {catLabel}
              </Text>
            </AnimatedPressable>
          );
        })}
      </ScrollView>
      <View style={styles.searchRow}>
        <AppIcon concept="search" variant="filled" size="sm" color="textMuted" style={styles.searchIcon} decorative />
        <TextInput
          style={styles.searchInput}
          placeholder={t('stickers.gif.searchPlaceholder')}
          placeholderTextColor={colors.textMuted}
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          accessibilityLabel={t('stickers.gif.searchA11y')}
          accessibilityHint={t('stickers.gif.searchHint')}
        />
        {isLoading && <ActivityIndicator size="small" color={colors.brand} />}
      </View>
      {!GIPHY_CONFIGURED ? (
        // No API key configured — fail closed with an honest unavailable
        // state rather than calling GIPHY with a dead key.
        <View style={styles.errorBody}>
          <Text style={styles.errorText}>{t('stickers.gif.unavailable')}</Text>
        </View>
      ) : error ? (
        <View style={styles.errorBody}>
          <Text style={styles.errorText}>{t('stickers.gif.loadError')}</Text>
          <AnimatedPressable onPress={() => fetchGifs(query, activeCategory)} style={styles.retryBtn} hitSlop={HitSlop.around(Control.chrome)} accessibilityLabel={t('stickers.gif.retryA11y')}
          accessibilityHint={t('stickers.gif.retryHint')} accessibilityRole="button" >
            <Text style={styles.retryBtnText}>{t('common:buttons.retry')}</Text>
          </AnimatedPressable>
        </View>
      ) : (
        <FlashList
          data={results}
          keyExtractor={(item) => item.id}
          numColumns={GIF_GRID_COLUMNS}
          renderItem={renderGifItem}
          style={styles.gifList}
          keyboardShouldPersistTaps="handled"
          drawDistance={250}
          ListEmptyComponent={!isLoading ? <View style={styles.emptyState}><Text style={styles.emptyText}>{t('stickers.gif.empty')}</Text></View> : null}
        />
      )}
    </PickerShell>
  );
});
