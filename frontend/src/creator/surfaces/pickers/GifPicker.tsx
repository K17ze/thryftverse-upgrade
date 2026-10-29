import { Control, HitSlop } from '../../../theme/designTokens';
import React, {
  useState,
  useCallback,
  useEffect,
  useRef } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  TextInput,
  ActivityIndicator,
  useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import {
  FlashList,
  ListRenderItem } from '@shopify/flash-list';
import { AppIcon } from '../../../components/common/AppIcon';
import { useAppTheme } from '../../../theme/ThemeContext';
import { createStableId } from '../../../utils/createStableId';
import { useHaptic } from '../../../hooks/useHaptic';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { PickerShell, baseLayer, createStyles } from './pickerShared';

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

const GIF_CATEGORIES: Array<{ key: string; label: string; tag: string }> = [
  { key: 'trending', label: 'Trending', tag: '' },
  { key: 'reactions', label: 'Reactions', tag: 'reactions' },
  { key: 'emotions', label: 'Emotions', tag: 'emotions' },
  { key: 'animals', label: 'Animals', tag: 'animals' },
  { key: 'celebrate', label: 'Celebrate', tag: 'celebrate' },
  { key: 'memes', label: 'Mem', tag: 'memes' },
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
  const haptic = useHaptic();
  const { width: screenWidth } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors, screenWidth), [colors, screenWidth]);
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
      setError((err as Error).message || 'Failed to load GIFs');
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
    <Pressable
      onPress={() => handleSelect(item)}
      style={styles.gifCell}
      accessibilityLabel={`Select GIF ${item.altText}`}
      accessibilityHint="Adds this GIF to the canvas"
      accessibilityRole="button"
      
    >
      <Image
        source={{ uri: item.stillUrl || item.gifUrl }}
        style={styles.gifThumb}
        contentFit="cover"
      />
    </Pressable>
  ), [handleSelect, styles]);

  return (
    <PickerShell title="GIF" onClose={onClose} compact>
      {/* Category chips — premium style matching sticker tray */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.gifCategoryScroll} contentContainerStyle={styles.gifCategoryContent}>
        {GIF_CATEGORIES.map((cat) => {
          const isActive = activeCategory === cat.key;
          return (
            <Pressable
              key={cat.key}
              onPress={() => handleCategorySelect(cat.key)}
              style={({ pressed }) => [
                styles.gifCategoryChip,
                isActive && { backgroundColor: colors.brand },
                pressed && { opacity: 0.7 },
              ]}
              accessibilityLabel={`GIF category ${cat.label}`}
              accessibilityHint="Shows GIFs in this category"
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
            hitSlop={HitSlop.around(Control.chrome)}
              
            >
              <Text style={[styles.gifCategoryChipText, isActive && { color: colors.textInverse }]}>
                {cat.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={styles.searchRow}>
        <AppIcon concept="search" variant="filled" size="sm" color="textMuted" style={styles.searchIcon} decorative />
        <TextInput
          style={styles.searchInput}
          placeholder="Search GIFs..."
          placeholderTextColor={colors.textMuted}
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          accessibilityLabel="Search GIFs"
          accessibilityHint="Type to search for GIFs"
        />
        {isLoading && <ActivityIndicator size="small" color={colors.brand} />}
      </View>
      {!GIPHY_CONFIGURED ? (
        // No API key configured — fail closed with an honest unavailable
        // state rather than calling GIPHY with a dead key.
        <View style={styles.errorBody}>
          <Text style={styles.errorText}>GIFs aren't available right now</Text>
        </View>
      ) : error ? (
        <View style={styles.errorBody}>
          <Text style={styles.errorText}>Couldn't load GIFs</Text>
          <Pressable onPress={() => fetchGifs(query, activeCategory)} style={styles.retryBtn} hitSlop={HitSlop.around(Control.chrome)} accessibilityLabel="Retry GIF search"
          accessibilityHint="Retries the GIF search" accessibilityRole="button" >
            <Text style={styles.retryBtnText}>Retry</Text>
          </Pressable>
        </View>
      ) : (
        <FlashList
          data={results}
          keyExtractor={(item) => item.id}
          numColumns={2}
          renderItem={renderGifItem}
          style={styles.gifList}
          keyboardShouldPersistTaps="handled"
          drawDistance={250}
          ListEmptyComponent={!isLoading ? <View style={styles.emptyState}><Text style={styles.emptyText}>No GIFs found</Text></View> : null}
        />
      )}
    </PickerShell>
  );
});
