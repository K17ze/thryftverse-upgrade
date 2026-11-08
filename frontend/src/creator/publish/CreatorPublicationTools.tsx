import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import {
  attachContentCredentials,
  changeCollaboratorRole,
  fetchCollaborators,
  fetchContentCredentials,
  fetchOperationLog,
  fetchPublishedRevisions,
  fetchPresence,
  heartbeatPresence,
  inviteCollaborator,
  removeCollaborator,
  type Collaborator,
  type ContentCredential,
  type PresenceEntry,
  type CreatorOperation,
} from '../../services/creatorPublicationsApi';
import { useAppTheme } from '../../theme/ThemeContext';
import { IconHitTarget, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { CreatorDocument } from '../core/projectStore/composition';
import { searchUsers, type UserSearchResult } from '../../services/profileApi';

function credentialAssets(document: CreatorDocument): string[] {
  const ids = new Set<string>();
  for (const page of document.pages)
    for (const layer of page.layers) {
      if (layer.type !== 'media') continue;
      const assetId = (layer.payload as Record<string, unknown>).mediaAssetId;
      if (typeof assetId === 'string' && assetId) ids.add(assetId);
      const maskAssetId = (layer as unknown as Record<string, unknown>).maskMediaAssetId;
      if (typeof maskAssetId === 'string' && maskAssetId) ids.add(maskAssetId);
    }
  return [...ids];
}

/** Native publication provenance and document access tools. These use the
 * same canonical document/collaborator and media credential records as web. */
export function CreatorPublicationTools({ document }: { document: CreatorDocument }) {
  const { colors } = useAppTheme();
  const assetIds = useMemo(() => credentialAssets(document), [document]);
  const [inviteUserId, setInviteUserId] = useState('');
  const [selectedInvitee, setSelectedInvitee] = useState<UserSearchResult | null>(null);
  const [inviteMatches, setInviteMatches] = useState<UserSearchResult[]>([]);
  const [inviteRole, setInviteRole] = useState<'editor' | 'viewer'>('editor');
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
  const [presence, setPresence] = useState<PresenceEntry[]>([]);
  const [credentials, setCredentials] = useState<Record<string, ContentCredential[]>>({});
  const [operations, setOperations] = useState<CreatorOperation[]>([]);
  const [revisions, setRevisions] = useState<
    Array<{ id: string; revisionNumber: number; publishedAt: string }>
  >([]);
  const [busy, setBusy] = useState(false);
  const [discloseAi, setDiscloseAi] = useState(false);
  const [error, setError] = useState('');
  const socketId = useMemo(() => `native_${Math.random().toString(36).slice(2)}`, []);
  const isOwner =
    (document as CreatorDocument & { collaboratorRole?: string }).collaboratorRole === 'owner';

  const refresh = useCallback(async () => {
    const [members, online, history, published] = await Promise.all([
      fetchCollaborators(document.id),
      fetchPresence(document.id),
      fetchOperationLog(document.id),
      fetchPublishedRevisions(document.id),
    ]);
    setCollaborators(members.collaborators ?? []);
    setPresence(online.presence ?? []);
    setOperations(history.operations ?? []);
    setRevisions(published.revisions ?? []);
  }, [document.id]);

  const refreshCredentials = useCallback(async () => {
    const rows = await Promise.all(
      assetIds.map(
        async (assetId) => [assetId, (await fetchContentCredentials(assetId)).credentials] as const,
      ),
    );
    const next = Object.fromEntries(rows);
    setCredentials(next);
    setDiscloseAi(
      Object.values(next)
        .flat()
        .some((credential) => credential.hasAiDisclosure),
    );
  }, [assetIds]);

  useEffect(() => {
    let active = true;
    void refreshCredentials()
      .then(() => {
        if (active) setError('');
      })
      .catch(() => {
        if (active) setError('Could not load media credentials.');
      });
    return () => {
      active = false;
    };
  }, [refreshCredentials]);

  useEffect(() => {
    let mounted = true;
    const load = () =>
      refresh().catch(() => {
        if (mounted) setError('Could not load collaborators or content credentials.');
      });
    void heartbeatPresence(document.id, socketId, 'editing').catch(() => {});
    void load();
    const heartbeat = setInterval(
      () => void heartbeatPresence(document.id, socketId, 'editing').catch(() => {}),
      30_000,
    );
    const poll = setInterval(load, 15_000);
    return () => {
      mounted = false;
      clearInterval(heartbeat);
      clearInterval(poll);
      void import('../../services/creatorPublicationsApi')
        .then(({ clearPresence }) => clearPresence(document.id, socketId))
        .catch(() => {});
    };
  }, [document.id, socketId, refresh]);

  useEffect(() => {
    const query = inviteUserId.trim();
    if (query.length < 2) {
      setInviteMatches([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      void searchUsers(query, 10)
        .then((matches) => {
          if (active) setInviteMatches(matches);
        })
        .catch(() => {
          if (active) setInviteMatches([]);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [inviteUserId]);

  const run = async (work: () => Promise<unknown>, success: string) => {
    setBusy(true);
    setError('');
    try {
      await work();
      await Promise.all([refresh(), refreshCredentials()]);
      setError(success);
    } catch {
      setError('The server could not complete this creator action. Check access and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View
      style={{ marginTop: Space.lg, paddingTop: Space.md, borderTopWidth: 1, borderTopColor: colors.border }}
    >
      <Text style={{ color: colors.textPrimary, fontSize: TypographyV2.sectionTitle.size, lineHeight: TypographyV2.sectionTitle.lineHeight, fontWeight: '700', marginBottom: Space.xsSm }}>
        Collaboration
      </Text>
      <Text style={{ color: colors.textSecondary, fontSize: TypographyV2.bodyCopy.size, lineHeight: TypographyV2.bodyCopy.lineHeight, marginBottom: Space.sm }}>
        Search accounts by username or name, then invite with a specific permission. Editing now:{' '}
        {presence
          .map((entry) => {
            const member = collaborators.find((candidate) => candidate.userId === entry.userId);
            return `${member?.displayName || (member?.username ? `@${member.username}` : 'Collaborator')} (${entry.activity})`;
          })
          .join(', ') || 'no collaborators active'}
        .
      </Text>
      <View style={{ flexDirection: 'row', gap: Space.sm, alignItems: 'center' }}>
        <TextInput
          value={
            selectedInvitee
              ? `${selectedInvitee.displayName || selectedInvitee.username} (@${selectedInvitee.username})`
              : inviteUserId
          }
          onChangeText={(value) => {
            setSelectedInvitee(null);
            setInviteUserId(value);
          }}
          placeholder="Search username or name"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          style={{
            flex: 1,
            minHeight: IconHitTarget.preferred,
            borderWidth: 1,
            borderColor: colors.border,
            /* Outline action chip: plate is the named 10-radius plate rung
               these bordered control plates round at. */
            borderRadius: Radius.plate,
            paddingHorizontal: Space.smMd,
            color: colors.textPrimary,
          }}
        />
        <Pressable
          disabled={busy || !selectedInvitee}
          onPress={() =>
            void run(async () => {
              if (!selectedInvitee) return;
              await inviteCollaborator(document.id, selectedInvitee.id, inviteRole);
              setSelectedInvitee(null);
              setInviteUserId('');
              setInviteMatches([]);
            }, 'Invitation sent.')
          }
          style={{ minHeight: IconHitTarget.preferred, paddingHorizontal: Space.smPlus, justifyContent: 'center', opacity: busy || !selectedInvitee ? 0.45 : 1 }}
        >
          <Text style={{ color: colors.brand, fontWeight: '700' }}>Invite</Text>
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', gap: Space.md, marginTop: Space.xs }}>
        <Pressable
          style={{ minHeight: IconHitTarget.preferred, justifyContent: 'center', paddingHorizontal: Space.xs }}
          onPress={() => setInviteRole('editor')}
          accessibilityRole="radio"
          accessibilityState={{ selected: inviteRole === 'editor' }}
        >
          <Text style={{ color: inviteRole === 'editor' ? colors.brand : colors.textMuted }}>
            ◉ Editor
          </Text>
        </Pressable>
        <Pressable
          style={{ minHeight: IconHitTarget.preferred, justifyContent: 'center', paddingHorizontal: Space.xs }}
          onPress={() => setInviteRole('viewer')}
          accessibilityRole="radio"
          accessibilityState={{ selected: inviteRole === 'viewer' }}
        >
          <Text style={{ color: inviteRole === 'viewer' ? colors.brand : colors.textMuted }}>
            ◉ Viewer
          </Text>
        </Pressable>
      </View>
      {!selectedInvitee
        ? inviteMatches.map((candidate) => (
            <Pressable
              key={candidate.id}
              onPress={() => {
                setSelectedInvitee(candidate);
                setInviteUserId('');
                setInviteMatches([]);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Select @${candidate.username} for invitation`}
              accessibilityHint="Selects this person for the chosen access level"
              style={{
                minHeight: IconHitTarget.preferred,
                justifyContent: 'center',
                paddingHorizontal: Space.sm,
                borderBottomWidth: 1,
                borderBottomColor: colors.borderSubtle,
              }}
            >
              <Text style={{ color: colors.textPrimary }}>
                @{candidate.username} · {candidate.displayName ?? candidate.username}
              </Text>
            </Pressable>
          ))
        : null}
      {collaborators.map((member) => {
        const name = member.displayName || (member.username ? `@${member.username}` : 'Creator');
        return (
          <View
            key={member.userId}
            style={{
              minHeight: IconHitTarget.preferred,
              flexDirection: 'row',
              alignItems: 'center',
              gap: Space.sm,
              borderBottomWidth: 1,
              borderBottomColor: colors.borderSubtle,
            }}
          >
            <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight, flex: 1 }}>
              {name} · {member.role} · {member.state}
            </Text>
            {isOwner && member.role !== 'owner' && member.state === 'active' ? (
              <>
                <Pressable
                  style={{ minHeight: IconHitTarget.preferred, justifyContent: 'center', paddingHorizontal: Space.xs }}
                  disabled={busy}
                  onPress={() =>
                    void run(
                      () =>
                        changeCollaboratorRole(
                          document.id,
                          member.userId,
                          member.role === 'editor' ? 'viewer' : 'editor',
                        ),
                      'Collaborator role updated.',
                    )
                  }
                >
                  <Text style={{ color: colors.brand, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>
                    {member.role === 'editor' ? 'Make viewer' : 'Make editor'}
                  </Text>
                </Pressable>
                <Pressable
                  style={{ minHeight: IconHitTarget.preferred, justifyContent: 'center', paddingHorizontal: Space.xs }}
                  disabled={busy}
                  onPress={() =>
                    void run(
                      () => removeCollaborator(document.id, member.userId),
                      'Collaborator removed.',
                    )
                  }
                >
                  <Text style={{ color: colors.dangerText, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>Remove</Text>
                </Pressable>
              </>
            ) : null}
          </View>
        );
      })}
      <Text
        style={{
          color: colors.textPrimary,
          fontSize: TypographyV2.sectionTitle.size,
          lineHeight: TypographyV2.sectionTitle.lineHeight,
          fontWeight: '700',
          marginTop: Space.mdLg,
          marginBottom: Space.xsSm,
        }}
      >
        Content credentials
      </Text>
      <Pressable
        onPress={() => setDiscloseAi((value) => !value)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: discloseAi }}
        style={{ minHeight: IconHitTarget.preferred, justifyContent: 'center' }}
      >
        <Text style={{ color: colors.textSecondary, fontSize: TypographyV2.bodyCopy.size, lineHeight: TypographyV2.bodyCopy.lineHeight }}>
          {discloseAi ? '☑' : '☐'} Disclose AI-assisted or generated edits
        </Text>
      </Pressable>
      {assetIds.length === 0 ? (
        <Text style={{ color: colors.textMuted, fontSize: TypographyV2.bodyCopy.size, lineHeight: TypographyV2.bodyCopy.lineHeight }}>
          Credential attachment becomes available after media is uploaded and finalized.
        </Text>
      ) : (
        assetIds.map((assetId, index) => (
          <View key={assetId} style={{ marginTop: Space.sm }}>
            <Text style={{ color: colors.textSecondary, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>
              Media item {index + 1}
            </Text>
            {(credentials[assetId] ?? []).map((credential) => (
              <View key={credential.id}>
                <Text style={{ color: colors.textMuted, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>
                  C2PA {credential.specVersion} · {credential.verified ? 'verified' : 'unverified'}{' '}
                  · {credential.hasAiDisclosure ? 'AI disclosed' : 'no AI disclosure'}
                </Text>
                <Text selectable style={{ color: colors.textMuted, fontSize: TypographyV2.metaCopy.size, lineHeight: TypographyV2.metaCopy.lineHeight }}>
                  Manifest: {JSON.stringify(credential.manifest)} · assertions:{' '}
                  {credential.assertionTypes.join(', ') || 'none'}
                </Text>
              </View>
            ))}
            <Pressable
              disabled={busy}
              onPress={() =>
                void run(
                  () =>
                    attachContentCredentials(assetId, {
                      manifest: {
                        title: 'Creator media provenance',
                        actions: [
                          { action: 'c2pa.created', softwareAgent: 'Thryftverse Creator Studio' },
                        ],
                      },
                      assertionTypes: ['c2pa.actions'],
                      hasAiDisclosure: discloseAi,
                    }),
                  'Credentials attached.',
                )
              }
              style={{ minHeight: IconHitTarget.preferred, justifyContent: 'center', opacity: busy ? 0.5 : 1 }}
            >
              <Text style={{ color: colors.brand, fontWeight: '600' }}>
                Attach / update credentials
              </Text>
            </Pressable>
          </View>
        ))
      )}
      {busy ? <ActivityIndicator color={colors.brand} /> : null}
      <Text
        style={{
          color: colors.textPrimary,
          fontSize: TypographyV2.sectionTitle.size,
          lineHeight: TypographyV2.sectionTitle.lineHeight,
          fontWeight: '700',
          marginTop: Space.mdLg,
          marginBottom: Space.xsSm,
        }}
      >
        Version and operation history
      </Text>
      {revisions.map((revision) => (
        <Text key={revision.id} style={{ color: colors.textSecondary, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>
          Revision {revision.revisionNumber} · {new Date(revision.publishedAt).toLocaleString()}
        </Text>
      ))}
      {operations.slice(0, 12).map((operation) => (
        <Text key={operation.id} style={{ color: colors.textMuted, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>
          {operation.operation} · {new Date(operation.createdAt).toLocaleString()}
        </Text>
      ))}
      {error ? (
        <Text
          accessibilityRole="alert"
          style={{
            color:
              error.startsWith('The server') || error.startsWith('Could not')
                ? colors.danger
                : colors.textSecondary,
            fontSize: TypographyV2.meta.size,
            lineHeight: TypographyV2.meta.lineHeight,
            marginTop: Space.xsSm,
          }}
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
}
