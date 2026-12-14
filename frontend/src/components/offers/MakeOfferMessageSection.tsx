import React from 'react';
import { TextInput, Text, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { makeOfferScreenStyles as styles } from './makeOfferScreenStyles';

/**
 * The server's own cap on an offer note (`z.string().trim().max(500)` in
 * backend/api/src/routes/listingOffers.ts `createOfferSchema` /
 * `counterOfferSchema`). A note the API would refuse is never composed, so
 * the field stops at the limit the record accepts rather than at a number
 * picked here.
 */
export const OFFER_MESSAGE_MAX_LENGTH = 500;

export interface MakeOfferMessageSectionProps {
  value: string;
  onChange: (value: string) => void;
}

/**
 * The optional note a party attaches to the offer they are authoring —
 * eBay "add a message" parity. The note travels *with* the offer as
 * `metadata.offerMessage` and is read back on every surface that renders
 * that round (OfferRow), so it is part of the offer itself, not a chat
 * message sent beside it.
 *
 * Optional by construction: an empty field attaches no `message`, and the
 * server stores nothing. The counter only appears once there is something
 * to count, so the field stays quiet until it is used. Everything stated
 * here is the record's own: the cap is the server's, and the note is the
 * author's words, shown as theirs.
 */
export function MakeOfferMessageSection({ value, onChange }: MakeOfferMessageSectionProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('offers');

  return (
    <View style={styles.messageSection}>
      <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
        {t('offers:make.message.label', { defaultValue: 'Add a message' })}
      </Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={t('offers:make.message.placeholder', {
          defaultValue: 'Add a note for the seller (optional)',
        })}
        placeholderTextColor={colors.textMuted}
        multiline
        maxLength={OFFER_MESSAGE_MAX_LENGTH}
        textAlignVertical="top"
        accessibilityLabel={t('offers:make.message.a11yLabel', {
          defaultValue: 'Message accompanying your offer, optional',
        })}
        accessibilityHint={t('offers:make.message.a11yHint', {
          defaultValue: 'The other party sees this note alongside your offer',
        })}
        style={[
          styles.messageInput,
          {
            backgroundColor: colors.surfaceAlt,
            borderColor: colors.border,
            color: colors.textPrimary,
          },
        ]}
      />
      {value.length > 0 ? (
        <Text
          style={[styles.messageCounter, { color: colors.textMuted }]}
          accessibilityLiveRegion="polite"
        >
          {`${value.length}/${OFFER_MESSAGE_MAX_LENGTH}`}
        </Text>
      ) : null}
    </View>
  );
}