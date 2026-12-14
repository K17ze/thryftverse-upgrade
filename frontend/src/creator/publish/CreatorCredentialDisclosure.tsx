import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { fetchContentCredentials, type ContentCredential } from '../../services/creatorPublicationsApi';
import { useAppTheme } from '../../theme/ThemeContext';
import { Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/** Compact C2PA provenance badge for a media surface. The manifest itself
 *  is diagnostic payload, not user copy — the badge reports the curated
 *  facts (spec version, verification, AI disclosure, assertion kinds)
 *  instead of printing raw JSON over the artwork. */
export function CreatorCredentialDisclosure({ assetIds, overlay = false }: { assetIds: string[]; overlay?: boolean }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const [credentials, setCredentials] = useState<ContentCredential[]>([]);
  useEffect(() => {
    let active = true;
    void Promise.all(assetIds.map((id) => fetchContentCredentials(id).then((result) => result.credentials).catch(() => [])))
      .then((records) => { if (active) setCredentials(records.flat()); });
    return () => { active = false; };
  }, [assetIds]);
  if (!credentials.length) return null;
  return <View accessibilityLabel={t('credentials.a11yLabel')} accessibilityHint={t('credentials.a11yHint')} accessibilityLiveRegion="polite" style={overlay ? { position: 'absolute', bottom: 90, left: Space.md, maxWidth: '85%', borderRadius: Radius.md, backgroundColor: colors.mediaOverlayScrim, paddingHorizontal: Space.smPlus, paddingVertical: Space.sm } : { alignSelf: 'flex-start', margin: Space.smMd, borderRadius: Radius.md, backgroundColor: colors.surface, paddingHorizontal: Space.smPlus, paddingVertical: Space.sm }}>
    <Text style={{ color: overlay ? colors.scrimTextPrimary : colors.textPrimary, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight, fontWeight: '600' }}>{t('credentials.title')}</Text>
    {credentials.map((credential) => <View key={credential.id} style={{ marginTop: Space.xsSm }}><Text style={{ color: overlay ? colors.scrimTextPrimary : colors.textSecondary, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>{credential.verified ? t('credentials.verified') : t('credentials.recordedUnverified')} · {credential.hasAiDisclosure ? t('credentials.aiDisclosed') : t('credentials.noAiDisclosure')}</Text><Text selectable style={{ color: overlay ? colors.scrimTextSecondary : colors.textSecondary, fontSize: TypographyV2.metaCopy.size, lineHeight: TypographyV2.metaCopy.lineHeight }}>{t('credentials.assertionLine', { version: credential.specVersion, list: credential.assertionTypes.join(', ') || t('credentials.noAssertions') })}</Text></View>)}
  </View>;
}
