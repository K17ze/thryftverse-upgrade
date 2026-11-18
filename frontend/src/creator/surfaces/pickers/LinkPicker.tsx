import React, {
  useState,
  useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  useWindowDimensions,
} from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Space, Control, HitSlop } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { createStableId } from '../../../utils/createStableId';
import { useHaptic } from '../../../hooks/useHaptic';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { PickerShell, baseLayer, createStyles, DEFAULT_STICKER_BG_COLOR } from './pickerShared';
import { stickerInkFor } from './stickerInk';
import { normalizeLinkUrl } from './linkUrl';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ── Link Picker ───────────────────────────────────────────────────

type LinkPayload = Extract<CreatorLayer, { type: 'link' }>['payload'];

type LinkSwatchNameKey = 'warmGold' | 'deepRed' | 'forestGreen' | 'royalBlue' | 'black' | 'white';

// Spoken names for the grounds the row offers — "Link color #C9A46A" reads a
// hex code aloud; the name says which swatch it is. Keys resolve under
// `creator.stickers.link.colors.*`.
//
// One list owns the row: the colour painted on the swatch, the colour written into the
// payload, and the name read aloud are a single entry. A swatch cannot reach this row without
// a name, and a colour change cannot leave a name behind — which is how this row lost two
// spoken labels when two hexes here were replaced with theme token names. The grounds are
// literal colours, not `colors.*` names: `pickerShared.tsx` records why a sticker payload has
// to carry a colour the composer, the draft export and the backend render can all paint.
const LINK_SWATCHES: ReadonlyArray<{ color: string; name: LinkSwatchNameKey }> = [
  { color: '#C9A46A', name: 'warmGold' },
  { color: '#9b0202', name: 'deepRed' },
  { color: '#215634', name: 'forestGreen' },
  { color: '#06489A', name: 'royalBlue' },
  { color: '#000000', name: 'black' },
  { color: '#ffffff', name: 'white' },
];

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
          <AppIcon name="link-outline" size="sm" color="textInverse" decorative />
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
          {LINK_SWATCHES.map(({ color, name: swatchName }) => (
            <AnimatedPressable
              key={color}
              onPress={() => { haptic.selection(); setBgColor(color); }}
              style={[styles.colorOption, { backgroundColor: color }, bgColor === color && styles.colorOptionActive]}
              accessibilityLabel={t(`stickers.link.colors.${swatchName}`)}
              accessibilityHint={t('stickers.link.colorA11yHint')}
              accessibilityRole="button"
              accessibilityState={{ selected: bgColor === color }}
              hitSlop={HitSlop.around(Control.hit)}
            />
          ))}
        </View>
        <AnimatedPressable onPress={handleAdd} style={[styles.saveBtn, !canSave && styles.saveBtnDisabled]} disabled={!canSave} accessibilityLabel={isEditing ? t('stickers.link.saveA11yEdit') : t('stickers.link.saveA11yAdd')}
        accessibilityHint={t('stickers.link.saveA11yHint')} accessibilityRole="button" accessibilityState={{ disabled: !canSave }}>
          <Text style={styles.saveBtnText}>{isEditing ? t('stickers.link.update') : t('stickers.link.addTitle')}</Text>
        </AnimatedPressable>
      </View>
    </PickerShell>
  );
});
