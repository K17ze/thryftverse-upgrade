import React, { useState, useEffect } from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import { AnimatedPressable } from '../AnimatedPressable';
import { Caption, BodyEmphasis, Meta } from '../ui/Text';
import { CachedImage } from '../CachedImage';
import * as WebBrowser from 'expo-web-browser';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface LinkPreviewData {
  title?: string;
  description?: string;
  image?: string;
  domain?: string;
}

interface LinkPreviewCardProps {
  url: string;
  preview?: LinkPreviewData;
  onPress?: () => void;
  style?: ViewStyle;
}

// Simple regex to detect URLs
export function extractFirstUrl(text: string): string | null {
  const urlRegex = /https?:\/\/[^\s]+/i;
  const match = text.match(urlRegex);
  return match?.[0] ?? null;
}

export function LinkPreviewCard({
  url,
  preview,
  onPress,
  style,
}: LinkPreviewCardProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [localPreview, setLocalPreview] = useState<LinkPreviewData | undefined>(preview);

  useEffect(() => {
    if (preview) return;
    // No real preview source available: show only truthful data derived from the URL itself
    // (domain + URL). Never fabricate an article title or image.
    try {
      const urlObj = new URL(url);
      setLocalPreview({ domain: urlObj.hostname.replace(/^www\./, '') });
    } catch {
      setLocalPreview({ domain: 'Link' });
    }
  }, [url, preview]);

  const handlePress = () => {
    if (onPress) {
      onPress();
      return;
    }
    void WebBrowser.openBrowserAsync(url);
  };

  if (!localPreview) return null;

  return (
    <AnimatedPressable
      style={[styles.container, style]}
      onPress={handlePress}
      accessibilityRole="link"
      accessibilityLabel={t('conversation.openLink', { domain: localPreview.domain })}
      activeOpacity={0.7}
      scaleValue={0.98}
      hapticFeedback="light"
    >
      {localPreview.image && (
        <CachedImage
          uri={localPreview.image}
          style={styles.image}
          contentFit="cover"
        />
      )}
      <View style={styles.textWrap}>
        {localPreview.title ? (
          <BodyEmphasis numberOfLines={1}>{localPreview.title}</BodyEmphasis>
        ) : (
          <BodyEmphasis numberOfLines={1}>{localPreview.domain}</BodyEmphasis>
        )}
        {localPreview.description ? (
          <Caption color={colors.textSecondary} numberOfLines={2}>
            {localPreview.description}
          </Caption>
        ) : (
          <Caption color={colors.textSecondary} numberOfLines={1}>{url}</Caption>
        )}
        <View style={styles.domainRow}>
          <Ionicons name="link-outline" size={12} color={colors.textMuted} />
          <Caption color={colors.textMuted}>{localPreview.domain}</Caption>
        </View>
      </View>
    </AnimatedPressable>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
    marginTop: Space.xs + 2,
  },
  image: {
    width: '100%',
    height: 120,
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
  },
  textWrap: {
    padding: Space.smMd,
    gap: Space.xxs,
  },
  domainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 2,
    marginTop: Space.xs,
  },
});
