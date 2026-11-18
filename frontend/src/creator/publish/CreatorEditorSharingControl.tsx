import React, { useState } from 'react';
import { Modal, ScrollView, Text } from 'react-native';
import type { CreatorDocument } from '../core/projectStore/composition';
import { CreatorPublicationTools } from './CreatorPublicationTools';
import { useAppTheme } from '../../theme/ThemeContext';
import { IconHitTarget, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/** Collaboration/presence/history stays reachable from the active editor on
 * both creator surfaces without permanently occupying canvas chrome. */
export function CreatorEditorSharingControl({ document, topInset, bottomInset }: {
  document: CreatorDocument;
  topInset: number;
  bottomInset: number;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const [open, setOpen] = useState(false);
  return (
    <>
      <AnimatedPressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={t('publish.tools.openSharingA11y')}
        accessibilityHint={t('publish.tools.openSharingHint')}
        hapticFeedback="selection"
        style={{
          position: 'absolute',
          zIndex: 100,
          top: topInset + Space.sm,
          right: Space.smMd,
          minHeight: IconHitTarget.preferred,
          paddingHorizontal: Space.smMd,
          justifyContent: 'center',
          borderRadius: Radius.full,
          backgroundColor: colors.mediaOverlayScrim,
        }}
      >
        <Text
          style={{
            color: colors.scrimTextPrimary,
            fontWeight: '700',
            fontSize: TypographyV2.meta.size,
            lineHeight: TypographyV2.meta.lineHeight,
          }}
        >
          {t('publish.tools.openSharing')}
        </Text>
      </AnimatedPressable>
      <Modal
        visible={open}
        animationType="slide"
        presentationStyle="formSheet"
        onRequestClose={() => setOpen(false)}
      >
        <ScrollView
          contentContainerStyle={{
            padding: Space.mdLg,
            paddingBottom: bottomInset + Space.lg,
          }}
        >
          <AnimatedPressable
            onPress={() => setOpen(false)}
            accessibilityRole="button"
            accessibilityLabel={t('publish.tools.closeSharingA11y')}
            accessibilityHint={t('publish.tools.closeSharingHint')}
            hapticFeedback="light"
            style={{
              minHeight: IconHitTarget.preferred,
              justifyContent: 'center',
              alignSelf: 'flex-end',
              paddingHorizontal: Space.sm,
            }}
          >
            <Text
              style={{
                color: colors.textPrimary,
                fontWeight: '700',
                fontSize: TypographyV2.bodyStrong.size,
                lineHeight: TypographyV2.bodyStrong.lineHeight,
              }}
            >
              {t('publish.tools.closeSharing')}
            </Text>
          </AnimatedPressable>
          <CreatorPublicationTools document={document} />
        </ScrollView>
      </Modal>
    </>
  );
}
