import React, {
  useState,
  useCallback } from 'react';
import {
  View,
  Text,
  Pressable,
  TextInput,
  useWindowDimensions } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Space } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { createStableId } from '../../../utils/createStableId';
import { useHaptic } from '../../../hooks/useHaptic';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { PickerShell, baseLayer, createStyles, DEFAULT_STICKER_BG_COLOR } from './pickerShared';
import { stickerInkFor } from './stickerInk';
import { normalizeLinkUrl } from './linkUrl';

// ── Link Picker ───────────────────────────────────────────────────

type LinkPayload = Extract<CreatorLayer, { type: 'link' }>['payload'];

type LinkSwatchNameKey = 'warmGold' | 'deepRed' | 'forestGreen' | 'royalBlue' | 'black' | 'white';

// Spoken names for the grounds the row offers — "Link color #C9A46A" reads a
// hex code aloud; the name says which swatch it is. Keys resolve under
// `creator.stickers.link.colors.*`.
const LINK_SWATCH_NAMES: Record<string, LinkSwatchNameKey> = {
  '#C9A46A': 'warmGold',
  '#9b0202': 'deepRed',
  '#215634': 'forestGreen',
  '#06489A': 'royalBlue',
  '#000000': 'black',
  '#ffffff': 'white',
};

export const LinkPicker = React.memo(function LinkPicker({ onClose, onAddLayer, editingLayer }: { onClose: () => void; onAddLayer: (layer: CreatorLayer) => void; editingLayer?: CreatorLayer | null }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const { width: screenWidth } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors, screenWidth), [colors, screenWidth]);
  const isEditing = editingLayer?.type === 'link';
  const existingPayload = editingLayer?.type === 'link' ? editingLayer.payload : null;

  const [url, setUrl] = useState(existingPayload?.url ?? '');
  const [ctaText, setCtaText] = useState(existingPayload?.ctaText ?? t('stickers.link.defaultCta'));
  const [bgColor, setBgColor] = useState(existingPayload?.backgroundColor ?? DEFAULT_STICKER_BG_COLOR);

  // One rule for the gate and the write: bare hosts upgrade to https,
  // non-web schemes (javascript:, data:, file:, mailto:, intent:…) are
  // rejected outright, and the normalized URL — not raw input — is what the
  // layer payload persists.
  const linkUrl = React.useMemo(() => normalizeLinkUrl(url), [url]);
  const canSave = linkUrl.ok;

  const handleAdd = useCallback(() => {
    if (!linkUrl.ok) return;
    const payload: LinkPayload = {
      url: linkUrl.url,
      ctaText: ctaText.trim() || t('stickers.link.defaultCta'),
      backgroundColor: bgColor,
      // The colour row below offers eight grounds and the payload used to carry
      // one ink for all of them. The ink is now chosen from the chosen ground,
      // which is what the composer, the draft export and the published render
      // will all paint.
      textColor: stickerInkFor(bgColor, colors) };
    if (isEditing && editingLayer) {
      onAddLayer({ ...editingLayer, payload: { ...editingLayer.payload, ...payload } } as CreatorLayer);
    } else {
      onAddLayer({
        ...baseLayer(createStableId('link'), 10),
        type: 'link',
        width: 0.5,
        height: 0.08,
        payload });
    }
    haptic.medium();
    onClose();
  }, [linkUrl, ctaText, bgColor, colors, isEditing, editingLayer, onAddLayer, onClose, haptic, t]);

  return (
    <PickerShell title={isEditing ? t('stickers.link.editTitle') : t('stickers.link.addTitle')} onClose={onClose} compact>
      <View style={styles.textPickerBody}>
        <View style={styles.stickerPreviewPill}>
          <AppIcon name="link-outline" size="sm" color="scrimTextPrimary" decorative />
          <Text style={styles.stickerPreviewPillText}>{ctaText || t('stickers.link.defaultCta')}</Text>
        </View>
        <Text style={styles.pickerSectionLabel}>{t('stickers.link.urlLabel')}</Text>
        <TextInput
          style={styles.textInput}
          placeholder={t('stickers.link.urlPlaceholder')}
          placeholderTextColor={colors.textMuted}
          value={url}
          onChangeText={setUrl}
          keyboardType="url"
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel={t('stickers.link.urlA11y')}
          accessibilityHint={t('stickers.link.urlA11yHint')}
        />
        {/* Scheme rejection is said, not just enforced — a disabled save
            alone never explains why a pasted link won't take. */}
        {!linkUrl.ok && url.trim().length > 0 ? (
          <Text
            style={{ color: colors.dangerText, fontSize: TypographyV2.meta.size, marginTop: Space.xs }}
            accessibilityLiveRegion="polite"
          >
            {linkUrl.reason === 'unsupportedScheme'
              ? t('stickers.link.errorUnsupportedScheme')
              : linkUrl.reason === 'tooLong'
                ? t('stickers.link.errorTooLong')
                : t('stickers.link.errorInvalid')}
          </Text>
        ) : null}
        <Text style={styles.pickerSectionLabel}>{t('stickers.link.ctaLabel')}</Text>
        <TextInput
          style={styles.textInput}
          placeholder={t('stickers.link.defaultCta')}
          placeholderTextColor={colors.textMuted}
          value={ctaText}
          onChangeText={setCtaText}
          maxLength={40}
          accessibilityLabel={t('stickers.link.ctaA11y')}
          accessibilityHint={t('stickers.link.ctaA11yHint')}
        />
        <Text style={styles.pickerSectionLabel}>{t('stickers.link.colorLabel')}</Text>
        <View style={styles.colorRow}>
          {['#C9A46A', '#9b0202', '#215634', '#06489A', '#000000', '#ffffff'].map((c) => {
            const swatchName = LINK_SWATCH_NAMES[c];
            return (
              <Pressable
                key={c}
                onPress={() => { haptic.selection(); setBgColor(c); }}
                style={[styles.colorOption, { backgroundColor: c }, bgColor === c && styles.colorOptionActive]}
                accessibilityLabel={swatchName ? t(`stickers.link.colors.${swatchName}`) : c}
                accessibilityHint={t('stickers.link.colorA11yHint')}
                accessibilityRole="button"
                accessibilityState={{ selected: bgColor === c }}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              />
            );
          })}
        </View>
        <Pressable onPress={handleAdd} style={[styles.saveBtn, !canSave && styles.saveBtnDisabled]} disabled={!canSave} accessibilityLabel={isEditing ? t('stickers.link.saveA11yEdit') : t('stickers.link.saveA11yAdd')}
        accessibilityHint={t('stickers.link.saveA11yHint')} accessibilityRole="button" accessibilityState={{ disabled: !canSave }} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Text style={styles.saveBtnText}>{isEditing ? t('stickers.link.update') : t('stickers.link.addTitle')}</Text>
        </Pressable>
      </View>
    </PickerShell>
  );
});
