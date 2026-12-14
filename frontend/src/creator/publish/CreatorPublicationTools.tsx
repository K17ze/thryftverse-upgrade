import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Text, TextInput, View } from 'react-native';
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
import { IconHitTarget, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { CreatorDocument } from '../core/projectStore/composition';
import { searchUsers, type UserSearchResult } from '../../services/profileApi';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { AppIcon } from '../../components/common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { acquirePresenceSession } from './presenceSession';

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

/** The action outcome line — success and failure are different tones,
 *  never one field distinguished by string prefix. */
interface ToolNotice {
  tone: 'success' | 'error';
  text: string;
}

function SectionHeader({ title }: { title: string }) {
  const { colors } = useAppTheme();
  return (
    <Text
      accessibilityRole="header"
      style={{
        color: colors.textPrimary,
        fontSize: TypographyV2.sectionTitle.size,
        lineHeight: TypographyV2.sectionTitle.lineHeight,
        fontWeight: TypographyV2.sectionTitle.weight as '600',
        marginBottom: Space.xsSm,
      }}
    >
      {title}
    </Text>
  );
}

/** The selected/unselected mark for the invite-role radios — a filled
 *  dot when chosen, a muted ring when not, so the state survives
 *  colour alone. */
function RadioDot({ selected, color, idleColor }: { selected: boolean; color: string; idleColor: string }) {
  return (
    <View
      style={{
        width: 14,
        height: 14,
        borderRadius: Radius.full,
        borderWidth: Stroke.emphasis,
        borderColor: selected ? color : idleColor,
        backgroundColor: selected ? color : 'transparent',
      }}
    />
  );
}

/** Native publication provenance and document access tools. These use the
 * same canonical document/collaborator and media credential records as web. */
export function CreatorPublicationTools({ document }: { document: CreatorDocument }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const assetIds = useMemo(() => credentialAssets(document), [document]);
  const [inviteUserId, setInviteUserId] = useState('');
  const [selectedInvitee, setSelectedInvitee] = useState<UserSearchResult | null>(null);
  const [inviteMatches, setInviteMatches] = useState<UserSearchResult[]>([]);
  const [inviteSearching, setInviteSearching] = useState(false);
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
  const [notice, setNotice] = useState<ToolNotice | null>(null);
  const [loading, setLoading] = useState(true);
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
        if (active) setNotice(null);
      })
      .catch(() => {
        if (active) setNotice({ tone: 'error', text: t('publish.tools.loadCredentialsFailed') });
      });
    return () => {
      active = false;
    };
  }, [refreshCredentials, t]);

  // Presence: one shared session per document (see presenceSession.ts) so
  // the publish-sheet mount and the editor-modal mount heartbeat as a
  // single editing presence instead of duplicating the user.
  useEffect(() => {
    const session = acquirePresenceSession(document.id);
    let mounted = true;
    const load = () =>
      refresh()
        .then(() => {
          if (mounted) setLoading(false);
        })
        .catch(() => {
          if (mounted) {
            setLoading(false);
            setNotice({ tone: 'error', text: t('publish.tools.loadFailed') });
          }
        });
    void heartbeatPresence(document.id, session.socketId, 'editing').catch(() => {});
    void load();
    const heartbeat = setInterval(
      () => void heartbeatPresence(document.id, session.socketId, 'editing').catch(() => {}),
      30_000,
    );
    const poll = setInterval(load, 15_000);
    return () => {
      mounted = false;
      clearInterval(heartbeat);
      clearInterval(poll);
      session.release();
    };
  }, [document.id, refresh, t]);

  useEffect(() => {
    const query = inviteUserId.trim();
    if (query.length < 2) {
      setInviteMatches([]);
      setInviteSearching(false);
      return;
    }
    let active = true;
    setInviteSearching(true);
    const timer = setTimeout(() => {
      void searchUsers(query, 10)
        .then((matches) => {
          if (active) setInviteMatches(matches);
        })
        .catch(() => {
          if (active) setInviteMatches([]);
        })
        .finally(() => {
          if (active) setInviteSearching(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [inviteUserId]);

  // The success line must be evidenced by the server receipt, not merely
  // by a 2xx. DELETE /collaborators answers 200 with removed: 0 when there
  // was no active row to remove (already removed elsewhere) — claiming
  // "Removed" there is a fabricated success (charter §11). Any body that
  // says ok: false is likewise not an effect. Fail closed: no-effect
  // results render the failure notice; the refresh below still reconciles
  // the list with the server either way.
  const hasServerEffect = (result: unknown): boolean => {
    if (!result || typeof result !== 'object') return true;
    const { ok, removed } = result as { ok?: unknown; removed?: unknown };
    if (ok === false) return false;
    if (typeof removed === 'number' && removed === 0) return false;
    return true;
  };

  const run = async (work: () => Promise<unknown>, successText: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await work();
      await Promise.all([refresh(), refreshCredentials()]);
      setNotice(hasServerEffect(result)
        ? { tone: 'success', text: successText }
        : { tone: 'error', text: t('publish.tools.actionFailed') });
    } catch {
      setNotice({ tone: 'error', text: t('publish.tools.actionFailed') });
    } finally {
      setBusy(false);
    }
  };

  const memberName = useCallback(
    (member: Pick<Collaborator, 'userId' | 'username' | 'displayName'>) =>
      member.displayName || (member.username ? `@${member.username}` : t('publish.tools.collaboratorFallback')),
    [t],
  );

  // Server enums render through the catalog; an enum the catalog does
  // not know yet falls back to the raw value rather than guessing.
  const roleLabel = (role: Collaborator['role']) =>
    ({ owner: t('publish.tools.roleOwner'), editor: t('publish.tools.roleEditor'), viewer: t('publish.tools.roleViewer') })[role] ?? role;
  const stateLabel = (state: Collaborator['state']) =>
    ({ active: t('publish.tools.stateActive'), invited: t('publish.tools.stateInvited'), suspended: t('publish.tools.stateSuspended'), removed: t('publish.tools.stateRemoved') })[state] ?? state;
  // "Editing now" — dedupe by the composed label so a presence row written
  // under two sockets (before the shared session, or a stale row) still
  // reads as one person, never "Ana, Ana".
  const editingLabels = useMemo(() => {
    const activityText = (activity: PresenceEntry['activity']) =>
      ({ viewing: t('publish.tools.activityViewing'), editing: t('publish.tools.activityEditing'), idle: t('publish.tools.activityIdle') })[activity] ?? activity;
    const labels = presence.map((entry) => {
      const member = collaborators.find((candidate) => candidate.userId === entry.userId);
      const name = member
        ? memberName(member)
        : t('publish.tools.collaboratorFallback');
      return `${name} (${activityText(entry.activity)})`;
    });
    return [...new Set(labels)];
  }, [presence, collaborators, memberName, t]);

  const inviteQuery = inviteUserId.trim();
  const showInviteResults = !selectedInvitee && inviteQuery.length >= 2;

  return (
    <View
      style={{ marginTop: Space.lg, paddingTop: Space.md, borderTopWidth: 1, borderTopColor: colors.border }}
    >
      <SectionHeader title={t('publish.tools.title')} />
      <Text style={{ color: colors.textSecondary, fontSize: TypographyV2.bodyCopy.size, lineHeight: TypographyV2.bodyCopy.lineHeight, marginBottom: Space.sm }}>
        {editingLabels.length > 0
          ? t('publish.tools.editingNow', { names: editingLabels.join(', ') })
          : t('publish.tools.noOneEditing')}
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
          placeholder={t('publish.tools.inviteSearchPlaceholder')}
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          returnKeyType="search"
          accessibilityLabel={t('publish.tools.inviteSearchLabel')}
          accessibilityHint={t('publish.tools.inviteSearchHint')}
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
        <AnimatedPressable
          disabled={busy || !selectedInvitee}
          onPress={() =>
            void run(async () => {
              if (!selectedInvitee) return;
              await inviteCollaborator(document.id, selectedInvitee.id, inviteRole);
              setSelectedInvitee(null);
              setInviteUserId('');
              setInviteMatches([]);
            }, t('publish.tools.inviteSent'))
          }
          accessibilityLabel={t('publish.tools.inviteA11y')}
          accessibilityHint={t('publish.tools.inviteHint')}
          accessibilityState={{ disabled: busy || !selectedInvitee }}
          hapticFeedback="light"
          style={{ minHeight: IconHitTarget.preferred, paddingHorizontal: Space.smPlus, justifyContent: 'center' }}
        >
          <Text style={{ color: colors.brand, fontWeight: '700' }}>{t('publish.tools.invite')}</Text>
        </AnimatedPressable>
      </View>
      <View style={{ flexDirection: 'row', gap: Space.md, marginTop: Space.xs }}>
        {(['editor', 'viewer'] as const).map((role) => {
          const selected = inviteRole === role;
          return (
            <AnimatedPressable
              key={role}
              style={{ minHeight: IconHitTarget.preferred, flexDirection: 'row', alignItems: 'center', gap: Space.xs, justifyContent: 'center', paddingHorizontal: Space.xs }}
              onPress={() => { setInviteRole(role); }}
              accessibilityRole="radio"
              accessibilityLabel={role === 'editor' ? t('publish.tools.roleEditor') : t('publish.tools.roleViewer')}
              accessibilityHint={role === 'editor' ? t('publish.tools.roleEditorHint') : t('publish.tools.roleViewerHint')}
              accessibilityState={{ checked: selected }}
              hapticFeedback="selection"
            >
              <RadioDot selected={selected} color={colors.brand} idleColor={colors.textMuted} />
              <Text style={{ color: selected ? colors.brand : colors.textMuted, fontWeight: selected ? '700' : '400' }}>
                {role === 'editor' ? t('publish.tools.roleEditor') : t('publish.tools.roleViewer')}
              </Text>
            </AnimatedPressable>
          );
        })}
      </View>
      {showInviteResults ? (
        inviteSearching ? (
          <View style={{ minHeight: IconHitTarget.preferred, justifyContent: 'center', flexDirection: 'row', alignItems: 'center', gap: Space.xs }}>
            <ActivityIndicator size="small" color={colors.brand} />
            <Text style={{ color: colors.textMuted, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>
              {t('common:states.searching')}
            </Text>
          </View>
        ) : inviteMatches.length === 0 ? (
          <Text style={{ color: colors.textMuted, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight, paddingHorizontal: Space.sm }}>
            {t('common:states.noResults')}
          </Text>
        ) : (
          inviteMatches.map((candidate) => (
            <AnimatedPressable
              key={candidate.id}
              onPress={() => {
                setSelectedInvitee(candidate);
                setInviteUserId('');
                setInviteMatches([]);
              }}
              accessibilityRole="button"
              accessibilityLabel={t('publish.tools.selectInvitee', { name: candidate.username })}
              accessibilityHint={t('publish.tools.selectInviteeHint')}
              hapticFeedback="selection"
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
            </AnimatedPressable>
          ))
        )
      ) : null}
      {loading ? (
        <View style={{ minHeight: IconHitTarget.preferred, justifyContent: 'center', flexDirection: 'row', alignItems: 'center', gap: Space.xs }}>
          <ActivityIndicator size="small" color={colors.brand} />
          <Text style={{ color: colors.textMuted, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>
            {t('common:states.loading')}
          </Text>
        </View>
      ) : collaborators.length === 0 ? (
        <Text style={{ color: colors.textMuted, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight, paddingHorizontal: Space.xs }}>
          {t('publish.tools.noCollaborators')}
        </Text>
      ) : (
        collaborators.map((member) => {
          const name = memberName(member);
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
                {name} · {roleLabel(member.role)} · {stateLabel(member.state)}
              </Text>
              {isOwner && member.role !== 'owner' && member.state === 'active' ? (
                <>
                  <AnimatedPressable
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
                        t('publish.tools.roleUpdated'),
                      )
                    }
                    accessibilityLabel={member.role === 'editor' ? t('publish.tools.makeViewer') : t('publish.tools.makeEditor')}
                    accessibilityHint={t('publish.tools.memberActionHint')}
                    hapticFeedback="light"
                  >
                    <Text style={{ color: colors.brand, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>
                      {member.role === 'editor' ? t('publish.tools.makeViewer') : t('publish.tools.makeEditor')}
                    </Text>
                  </AnimatedPressable>
                  <AnimatedPressable
                    style={{ minHeight: IconHitTarget.preferred, justifyContent: 'center', paddingHorizontal: Space.xs }}
                    disabled={busy}
                    onPress={() =>
                      void run(
                        () => removeCollaborator(document.id, member.userId),
                        t('publish.tools.collaboratorRemoved'),
                      )
                    }
                    accessibilityLabel={t('publish.tools.removeCollaborator')}
                    accessibilityHint={t('publish.tools.removeCollaboratorHint')}
                    hapticFeedback="light"
                  >
                    <Text style={{ color: colors.dangerText, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>{t('publish.tools.remove')}</Text>
                  </AnimatedPressable>
                </>
              ) : null}
            </View>
          );
        })
      )}
      <View style={{ marginTop: Space.mdLg }}>
        <SectionHeader title={t('publish.tools.credentialsTitle')} />
        <AnimatedPressable
          onPress={() => setDiscloseAi((value) => !value)}
          accessibilityRole="checkbox"
          accessibilityLabel={t('publish.tools.discloseAi')}
          accessibilityHint={t('publish.tools.discloseAiHint')}
          accessibilityState={{ checked: discloseAi }}
          hapticFeedback="selection"
          style={{ minHeight: IconHitTarget.preferred, flexDirection: 'row', alignItems: 'center', gap: Space.xs, justifyContent: 'center' }}
        >
          <AppIcon
            name={discloseAi ? 'checkbox' : 'square-outline'}
            size="sm"
            color={discloseAi ? 'brand' : 'textSecondary'}
            decorative
          />
          <Text style={{ color: colors.textSecondary, fontSize: TypographyV2.bodyCopy.size, lineHeight: TypographyV2.bodyCopy.lineHeight, flex: 1 }}>
            {t('publish.tools.discloseAi')}
          </Text>
        </AnimatedPressable>
        {assetIds.length === 0 ? (
          <Text style={{ color: colors.textMuted, fontSize: TypographyV2.bodyCopy.size, lineHeight: TypographyV2.bodyCopy.lineHeight }}>
            {t('publish.tools.credentialsPending')}
          </Text>
        ) : (
          assetIds.map((assetId, index) => (
            <View key={assetId} style={{ marginTop: Space.sm }}>
              <Text style={{ color: colors.textSecondary, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>
                {t('publish.tools.mediaItem', { index: index + 1 })}
              </Text>
              {(credentials[assetId] ?? []).map((credential) => (
                <View key={credential.id}>
                  <Text style={{ color: colors.textMuted, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>
                    {t('publish.tools.credentialLine', {
                      version: credential.specVersion,
                      // Fail-closed copy: the server records manifests but
                      // verifies nothing (no signer, no verifier), so the
                      // false branch says "recorded, not verified" rather
                      // than a bare "unverified" that implies a check ran.
                      status: credential.verified ? t('publish.tools.verified') : t('publish.tools.recordedUnverified'),
                      ai: credential.hasAiDisclosure ? t('publish.tools.aiDisclosed') : t('publish.tools.noAiDisclosure'),
                    })}
                  </Text>
                  <Text selectable style={{ color: colors.textMuted, fontSize: TypographyV2.metaCopy.size, lineHeight: TypographyV2.metaCopy.lineHeight }}>
                    {t('publish.tools.assertionsLine', {
                      assertions: credential.assertionTypes.join(', ') || t('publish.tools.noAssertions'),
                    })}
                  </Text>
                </View>
              ))}
              <AnimatedPressable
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
                    t('publish.tools.credentialsRecorded'),
                  )
                }
                accessibilityLabel={t('publish.tools.attachCredentials')}
                // Honest hint: the server records the manifest structure and
                // stores it unverified — it attests no C2PA signature, so the
                // copy must not claim it "adds a C2PA content credential".
                accessibilityHint={t('publish.tools.attachCredentialsHintRecorded')}
                hapticFeedback="light"
                style={{ minHeight: IconHitTarget.preferred, justifyContent: 'center' }}
              >
                <Text style={{ color: colors.brand, fontWeight: '600' }}>
                  {t('publish.tools.attachCredentials')}
                </Text>
              </AnimatedPressable>
            </View>
          ))
        )}
      </View>
      <View style={{ marginTop: Space.mdLg }}>
        <SectionHeader title={t('publish.tools.versionHistoryTitle')} />
        {revisions.length === 0 && operations.length === 0 ? (
          <Text style={{ color: colors.textMuted, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>
            {t('publish.tools.noHistory')}
          </Text>
        ) : (
          <>
            {revisions.map((revision) => (
              <Text key={revision.id} style={{ color: colors.textSecondary, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>
                {t('publish.tools.revisionLine', {
                  number: revision.revisionNumber,
                  date: new Date(revision.publishedAt).toLocaleString(),
                })}
              </Text>
            ))}
            {operations.slice(0, 12).map((operation) => (
              <Text key={operation.id} style={{ color: colors.textMuted, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }}>
                {t('publish.tools.operationLine', {
                  operation: operation.operation,
                  date: new Date(operation.createdAt).toLocaleString(),
                })}
              </Text>
            ))}
          </>
        )}
      </View>
      {busy ? (
        <ActivityIndicator
          color={colors.brand}
          accessibilityLabel={t('common:states.loading')}
        />
      ) : null}
      {notice ? (
        <Text
          accessibilityRole={notice.tone === 'error' ? 'alert' : undefined}
          accessibilityLiveRegion="polite"
          style={{
            color: notice.tone === 'error' ? colors.dangerText : colors.successText,
            fontSize: TypographyV2.meta.size,
            lineHeight: TypographyV2.meta.lineHeight,
            marginTop: Space.xsSm,
          }}
        >
          {notice.text}
        </Text>
      ) : null}
    </View>
  );
}
