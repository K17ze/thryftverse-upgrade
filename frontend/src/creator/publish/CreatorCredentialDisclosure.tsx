import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { fetchContentCredentials, type ContentCredential } from '../../services/creatorPublicationsApi';
import { useAppTheme } from '../../theme/ThemeContext';
import { Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

export function CreatorCredentialDisclosure({ assetIds, overlay = false }: { assetIds: string[]; overlay?: boolean }) {
  const { colors } = useAppTheme();
  const [credentials, setCredentials] = useState<ContentCredential[]>([]);
  useEffect(() => {
    let active = true;
    void Promise.all(assetIds.map((id) => fetchContentCredentials(id).then((result) => result.credentials).catch(() => [])))
      .then((records) => { if (active) setCredentials(records.flat()); });
    return () => { active = false; };
  }, [assetIds]);
  if (!credentials.length) return null;
  return <View accessibilityLabel="Content provenance" accessibilityHint="Shows verification status and AI disclosure for attached media credentials" style={overlay ? { position: 'absolute', bottom: 90, left: Space.md, maxWidth: '85%', borderRadius: Radius.md, backgroundColor: colors.mediaOverlayScrim, paddingHorizontal: Space.smPlus, paddingVertical: Space.sm } : { alignSelf: 'flex-start', margin: Space.smMd, borderRadius: Radius.md, backgroundColor: colors.surface, paddingHorizontal: Space.smPlus, paddingVertical: Space.sm }}>
    <Text style={{ color: overlay ? colors.scrimTextPrimary : colors.textPrimary, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight, fontWeight: '600' }}>Content provenance · C2PA</Text>
    {credentials.map((credential) => <View key={credential.id} style={{ marginTop: Space.xsSm }}><Text style={{ color: overlay ? colors.scrimTextPrimary : colors.textSecondary, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>{credential.verified ? 'Verified' : 'Unverified'} · {credential.hasAiDisclosure ? 'AI-assisted edits disclosed' : 'No AI disclosure'}</Text><Text selectable style={{ color: overlay ? colors.scrimTextSecondary : colors.textSecondary, fontSize: TypographyV2.metaCopy.size, lineHeight: TypographyV2.metaCopy.lineHeight }}>Manifest {JSON.stringify(credential.manifest)} · assertions {credential.assertionTypes.join(', ') || 'none'}</Text></View>)}
  </View>;
}
