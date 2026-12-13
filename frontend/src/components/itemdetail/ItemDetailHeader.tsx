import React from 'react';
import type { ComponentProps } from 'react';
import Reanimated, { type SharedValue } from 'react-native-reanimated';
import { CommerceDetailHeader } from '../commerce/detail';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface ItemDetailHeaderProps {
  chromeStyle: ComponentProps<typeof Reanimated.View>['style'];
  scrollY: SharedValue<number>;
  title: string;
  titleAfter: number | null;
  onBack: () => void;
  onShare: () => void;
  onSave: () => void;
  onSaveLongPress: () => void;
  onOverflow?: () => void;
  isSaved: boolean;
  savePending: boolean;
  isCurrent: boolean;
}

export function ItemDetailHeader({
  chromeStyle, scrollY, title, titleAfter, onBack, onShare, onSave, onSaveLongPress,
  onOverflow, isSaved, savePending, isCurrent,
}: ItemDetailHeaderProps) {
  const { t } = useAppTranslation('listing');
  return (
    <Reanimated.View style={chromeStyle}>
      <CommerceDetailHeader
        scrollY={scrollY}
        title={title}
        onBack={onBack}
        pinned={{
          titleAfter,
          onOverflow: isCurrent ? onOverflow : undefined,
          actions: [
            {
              icon: 'share',
              label: t('detail.shareListing'),
              onPress: onShare,
              disabled: !isCurrent,
            },
            {
              icon: 'bookmark',
              label: savePending ? t('detail.media.savePending') : isSaved ? t('detail.media.saved') : t('detail.media.save'),
              onPress: onSave,
              onLongPress: onSaveLongPress,
              accessibilityHint: t('detail.media.saveHint'),
              isActive: isSaved,
              busy: savePending,
              disabled: !isCurrent,
            },
          ],
        }}
      />
    </Reanimated.View>
  );
}
