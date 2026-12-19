import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, useWindowDimensions, TextInput } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  runOnJS,
  withTiming } from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { ChromeGeometry, Elevation, LetterSpacing, Radius, Space, ZIndex } from '../theme/designTokens';
import { SheetChrome, sheetContentWidthFor, sheetFrameFor } from '../theme/sheetChrome';
import { AppIcon } from './common/AppIcon';
import { Motion } from '../theme/motionTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { AnimatedPressable } from './AnimatedPressable';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useModalFocusManagement } from '../hooks/useModalFocusManagement';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useAppTranslation } from '../i18n/useAppTranslation';

interface Props {
  visible: boolean;
  onClose: () => void;
  title: string;
  options: string[];
  selectedValue?: string;
  onSelect: (value: string) => void;
  searchable?: boolean;
  /**
   * Per-option definition copy, keyed by option value — the guided-attribute
   * pattern eBay uses in its condition picker (each grade carries its
   * definition under the label, so the picker teaches the scale). Options
   * without an entry render exactly as before.
   */
  optionDescriptions?: Record<string, string>;
  /**
   * Optional free-text escape hatch for open-marketplace values. When the
   * typed search does not exactly match an option, a row offers the typed
   * value itself — brands and sizes the vocabulary does not carry stay
   * enterable instead of forcing the seller onto the 'Other' tail. The label
   * comes from the caller (the string lives in the surface's own namespace);
   * omitted (the default) keeps the picker a pure vocabulary picker.
   */
  customEntryLabel?: (query: string) => string;
}

export function BottomSheetPicker({ visible, onClose, title, options, selectedValue, onSelect, searchable, optionDescriptions, customEntryLabel }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('common');
  const { height, width } = useWindowDimensions();
  const sheetFrame = sheetFrameFor(width);
  const sheetContentWidth = sheetContentWidthFor(width);
  const styles = React.useMemo(() => createStyles(colors, sheetContentWidth, height), [colors, sheetContentWidth, height]);
  const [searchQuery, setSearchQuery] = useState('');
  const [shouldRender, setShouldRender] = useState(visible);
  const translateY = useSharedValue(height);
  const overlayOpacity = useSharedValue(0);
  const contextY = useSharedValue(0);
  const reducedMotion = useReducedMotion();
  const sheetContentRef = useRef<View>(null);
  useModalFocusManagement({ visible: shouldRender, contentRef: sheetContentRef });

  // Derived filtered options
  const filteredOptions = options.filter(o => o?.toLowerCase()?.includes(searchQuery.toLowerCase()) ?? false);

  // The free-text escape hatch (open-marketplace values): offered once the
  // query is non-empty and no option already IS the query, so it never
  // duplicates a visible option row.
  const trimmedQuery = searchQuery.trim();
  const hasExactOption = filteredOptions.some(
    (o) => o?.toLowerCase() === trimmedQuery.toLowerCase(),
  );
  const showCustomEntry =
    customEntryLabel != null && trimmedQuery.length > 0 && !hasExactOption;

  useEffect(() => {
    if (visible) {
      setShouldRender(true);
      setSearchQuery('');
      translateY.value = reducedMotion ? withTiming(height * 0.4, { duration: Motion.duration.instant }) : height * 0.4;
      overlayOpacity.value = reducedMotion ? withTiming(1, { duration: Motion.duration.instant }) : withTiming(1, { duration: Motion.transitions.sheet.duration });
    } else if (shouldRender) {
      translateY.value = reducedMotion ? withTiming(height, { duration: Motion.duration.instant }) : height;
      overlayOpacity.value = reducedMotion ? withTiming(0, { duration: Motion.duration.instant }) : withTiming(0, { duration: Motion.duration.normal });
      setShouldRender(false);
    }
  }, [shouldRender, visible, reducedMotion, height, translateY, overlayOpacity]);

  const handleClose = () => {
    translateY.value = reducedMotion ? withTiming(height, { duration: Motion.duration.instant }) : height;
    overlayOpacity.value = reducedMotion ? withTiming(0, { duration: Motion.duration.instant }) : withTiming(0, { duration: Motion.duration.normal });
    onClose();
  };

  const handleSelect = (val: string) => {
    onSelect(val);
    handleClose();
  };

  const gesture = Gesture.Pan()
    .onStart(() => {
      contextY.value = translateY.value;
    })
    .onUpdate((e) => {
      translateY.value = Math.max(height * 0.1, contextY.value + e.translationY);
    })
    .onEnd((e) => {
      if (e.translationY > 80 && e.velocityY > 500) {
        runOnJS(handleClose)();
      } else if (translateY.value > height * 0.7) {
        runOnJS(handleClose)();
      } else {
        translateY.value = reducedMotion ? withTiming(height * 0.4, { duration: Motion.duration.instant }) : height * 0.4;
      }
    });

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }] }));

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: overlayOpacity.value,
    display: overlayOpacity.value > 0 ? 'flex' : 'none',
  }));

  if (!shouldRender) {
    return null;
  }

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: ZIndex.overlay }]} pointerEvents="box-none">
      <Reanimated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }, overlayStyle]}>
        <AnimatedPressable
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          disableAnimation
          onPress={handleClose}
          accessibilityRole="button"
          accessibilityLabel={t('common:accessibility.closePicker')}
          accessibilityHint={t('common:accessibility.closePickerHint')}
        />
      </Reanimated.View>

      <GestureDetector gesture={gesture}>
        <Reanimated.View
          ref={sheetContentRef}
          style={[styles.sheet, {
            width: sheetFrame.width,
            left: sheetFrame.left,
            right: sheetFrame.right,
          }, sheetStyle]}
          accessibilityViewIsModal
        >
          <View style={styles.handleContainer}>
            <View style={styles.handle} />
          </View>

          <View style={styles.header}>
            <Text style={styles.headerTitle}>{title}</Text>
          </View>

          {searchable && (
            <View style={styles.searchContainer}>
              <AppIcon concept="search" size="md" color="textMuted" decorative />
              <TextInput autoCorrect={false} autoCapitalize="none"
                style={styles.searchInput}
                placeholder={t('searchPlaceholder')}
                placeholderTextColor={colors.textMuted}
                value={searchQuery}
                onChangeText={setSearchQuery}
                accessibilityLabel={`Search ${title}`}
              />
            </View>
          )}

          <ScrollView keyboardShouldPersistTaps="handled" style={styles.scrollList} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            {filteredOptions.length === 0 && !showCustomEntry ? (
              <Text style={styles.noResultsText}>{t('noResults')}</Text>
            ) : (
              filteredOptions.map((opt) => {
                const description = optionDescriptions?.[opt];
                return (
                <AnimatedPressable
                  key={opt}
                  style={styles.optionRow}
                  activeOpacity={0.7}
                  onPress={() => handleSelect(opt)}
                  accessibilityRole="button"
                  accessibilityLabel={description ? `${opt}. ${description}` : opt}
                  accessibilityState={{ selected: selectedValue === opt }}
                >
                  <View style={styles.optionTextWrap}>
                    <Text style={[styles.optionText, selectedValue === opt && styles.optionTextActive]}>{opt}</Text>
                    {description ? (
                      <Text style={styles.optionDescription}>{description}</Text>
                    ) : null}
                  </View>
                  {selectedValue === opt && <AppIcon name="checkmark-circle" size="lg" color="brand" decorative />}
                </AnimatedPressable>
                );
              })
            )}
            {showCustomEntry && customEntryLabel ? (
              <AnimatedPressable
                style={styles.customEntryRow}
                activeOpacity={0.7}
                onPress={() => handleSelect(trimmedQuery)}
                accessibilityRole="button"
                accessibilityLabel={customEntryLabel(trimmedQuery)}
              >
                <Text style={styles.customEntryText}>{customEntryLabel(trimmedQuery)}</Text>
              </AnimatedPressable>
            ) : null}
          </ScrollView>
        </Reanimated.View>
      </GestureDetector>
    </View>
  );
}

const createStyles = (colors: ThemeColors, contentWidth: number, height: number) => StyleSheet.create({
  sheet: {
    position: 'absolute',
    bottom: 0,
    height: height,
    backgroundColor: colors.surfaceElevated,
    borderTopLeftRadius: SheetChrome.radius,
    borderTopRightRadius: SheetChrome.radius,
    ...Elevation.modal },
  handleContainer: { alignItems: 'center', justifyContent: 'center', minWidth: SheetChrome.touchTarget.row, height: SheetChrome.handle.touchHeight, marginBottom: SheetChrome.handle.bottomPadding },
  handle: {
    width: SheetChrome.grabber.width,
    height: SheetChrome.grabber.height,
    borderRadius: SheetChrome.grabber.borderRadius,
    // The grabber is hairline chrome on an opaque sheet. In light mode a
    // 0.2 black over the sheet composites to the palette's border value, so
    // one token answers both themes instead of a per-theme blend.
    backgroundColor: colors.border,
  },
  header: { alignItems: 'center', minHeight: SheetChrome.header.minHeight, marginBottom: Space.smMd },
  headerTitle: { fontSize: TypographyV2.priceList.size, fontFamily: TypographyV2.priceList.fontFamily, color: colors.textPrimary, },

  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    // The field is recessed against the sheet, which is what the palette's
    // input role is for; choosing surface/surfaceAlt per theme reached for
    // surfaces instead of naming the control.
    backgroundColor: colors.input,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    marginHorizontal: Space.mdLg,
    paddingHorizontal: Space.md,
    // A search capsule is a published shape, not a number. The 50 here was the same capsule one step off the
    // rung every other search field in the app sits on.
    height: ChromeGeometry.searchField,
    borderRadius: Radius.full,
    marginBottom: Space.md },
  searchInput: { flex: 1, marginLeft: Space.smPlus, color: colors.textPrimary, fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, },

  scrollList: { flex: 1 },
  scrollContent: { width: contentWidth, paddingHorizontal: Space.lg, paddingBottom: 100 },

  optionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle },
  optionTextWrap: { flex: 1, paddingRight: Space.sm },
  optionText: { fontSize: TypographyV2.body.size, fontFamily: TypographyV2.body.fontFamily, color: colors.textPrimary, },
  optionDescription: { fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight, fontFamily: TypographyV2.meta.fontFamily, color: colors.textMuted, marginTop: Space.xxs },
  optionTextActive: { fontFamily: TypographyV2.body.fontFamily, color: colors.brand },

  // The free-text escape row reads as an action, not a vocabulary option —
  // brand colour, same row rhythm as the options above it.
  customEntryRow: {
    paddingVertical: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle },
  customEntryText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.brand },

  noResultsText: { textAlign: 'center', color: colors.textMuted, marginTop: Space.xlXxl, fontFamily: TypographyV2.body.fontFamily } });
