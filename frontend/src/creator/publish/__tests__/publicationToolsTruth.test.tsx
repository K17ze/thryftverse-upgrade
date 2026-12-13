/**
 * CreatorPublicationTools — the action notice must be evidenced by the
 * server receipt, not merely by a 2xx (charter §11 fail-closed).
 *
 * DELETE /collaborators answers 200 with `removed: 0` when there was no
 * active row to remove (already removed elsewhere). The old `run()`
 * helper claimed success on any resolved call — a fabricated success on
 * a zero-effect mutation. A `removed: 1` receipt still earns the
 * success notice; `ok: false` bodies never do.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Stable translator identity: the component's effects depend on `t`, so
// a fresh function per render would re-run them in a loop.
const shared = vi.hoisted(() => ({ t: (key: string) => key }));
vi.mock('../../../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: shared.t }),
}));
vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      textPrimary: '#111', textSecondary: '#555', textMuted: '#999',
      brand: '#00f', dangerText: '#f00', successText: '#0a0',
      border: '#ddd', borderSubtle: '#eee',
    },
  }),
}));
vi.mock('../../../components/common/AppIcon', () => ({ AppIcon: () => null }));

// AnimatedPressable is the press primitive — capture props instead of
// rendering; the assertions are about which actions exist and what the
// resulting notice says.
const pressProps: Array<Record<string, unknown>> = [];
vi.mock('../../../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => {
    pressProps.push(props);
    return null;
  },
}));

const mocks = vi.hoisted(() => ({
  removeCollaborator: vi.fn(),
  fetchCollaborators: vi.fn(),
  fetchPresence: vi.fn(),
  fetchOperationLog: vi.fn(),
  fetchPublishedRevisions: vi.fn(),
  fetchContentCredentials: vi.fn(),
  acquirePresenceSession: vi.fn(),
}));
vi.mock('../../../services/creatorPublicationsApi', () => ({
  fetchCollaborators: mocks.fetchCollaborators,
  fetchPresence: mocks.fetchPresence,
  fetchOperationLog: mocks.fetchOperationLog,
  fetchPublishedRevisions: mocks.fetchPublishedRevisions,
  fetchContentCredentials: mocks.fetchContentCredentials,
  removeCollaborator: mocks.removeCollaborator,
  inviteCollaborator: vi.fn(),
  changeCollaboratorRole: vi.fn(),
  attachContentCredentials: vi.fn(),
  acceptInvitation: vi.fn(),
  heartbeatPresence: vi.fn().mockResolvedValue({ ok: true }),
  clearPresence: vi.fn(),
  fetchPublicationHistory: vi.fn(),
  publishCreatorDocument: vi.fn(),
  publishCreatorDocumentAsync: vi.fn(),
  schedulePublication: vi.fn(),
  lookupPublicationByKey: vi.fn(),
  lookupScheduleByKey: vi.fn(),
  cancelScheduledPublication: vi.fn(),
  fetchScheduleInfo: vi.fn(),
}));
vi.mock('../../../services/profileApi', () => ({ searchUsers: vi.fn().mockResolvedValue([]) }));
vi.mock('../presenceSession', () => ({
  acquirePresenceSession: mocks.acquirePresenceSession,
}));

import { CreatorPublicationTools } from '../CreatorPublicationTools';

function docFixture() {
  return {
    id: 'doc-1',
    type: 'look',
    pages: [{ id: 'page-1', layers: [] }],
    collaboratorRole: 'owner',
  } as never;
}

function renderedTexts(renderer: TestRenderer.ReactTestRenderer): string[] {
  return renderer.root
    .findAll((node) => typeof node.props?.children === 'string')
    .map((node) => node.props.children as string);
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
}

describe('CreatorPublicationTools — notices require a server effect', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pressProps.length = 0;
    mocks.fetchCollaborators.mockResolvedValue({
      ok: true,
      collaborators: [{ userId: 'user-1', username: 'ana', role: 'editor', state: 'active', joinedAt: '2026-01-01T00:00:00.000Z' }],
    });
    mocks.fetchPresence.mockResolvedValue({ ok: true, presence: [] });
    mocks.fetchOperationLog.mockResolvedValue({ ok: true, operations: [] });
    mocks.fetchPublishedRevisions.mockResolvedValue({ ok: true, revisions: [] });
    mocks.fetchContentCredentials.mockResolvedValue({ ok: true, credentials: [] });
    mocks.acquirePresenceSession.mockReturnValue({ socketId: 'socket-1', release: vi.fn() });
  });

  async function mount() {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<CreatorPublicationTools document={docFixture()} />);
    });
    await flush();
    return renderer;
  }

  it('does not claim success when the server removed zero rows', async () => {
    mocks.removeCollaborator.mockResolvedValue({ ok: true, removed: 0 });
    const renderer = await mount();
    const remove = pressProps.find((p) => p.accessibilityLabel === 'publish.tools.removeCollaborator');
    expect(remove).toBeTruthy();
    await act(async () => { await (remove!.onPress as () => Promise<void>)(); });
    await flush();
    const texts = renderedTexts(renderer);
    expect(texts).not.toContain('publish.tools.collaboratorRemoved');
    expect(texts).toContain('publish.tools.actionFailed');
    act(() => renderer.unmount());
  });

  it('claims success only on a receipt that removed a row', async () => {
    mocks.removeCollaborator.mockResolvedValue({ ok: true, removed: 1 });
    const renderer = await mount();
    const remove = pressProps.find((p) => p.accessibilityLabel === 'publish.tools.removeCollaborator');
    await act(async () => { await (remove!.onPress as () => Promise<void>)(); });
    await flush();
    const texts = renderedTexts(renderer);
    expect(texts).toContain('publish.tools.collaboratorRemoved');
    expect(texts).not.toContain('publish.tools.actionFailed');
    act(() => renderer.unmount());
  });

  it('treats an ok:false receipt as a failure, not a success', async () => {
    mocks.removeCollaborator.mockResolvedValue({ ok: false });
    const renderer = await mount();
    const remove = pressProps.find((p) => p.accessibilityLabel === 'publish.tools.removeCollaborator');
    await act(async () => { await (remove!.onPress as () => Promise<void>)(); });
    await flush();
    const texts = renderedTexts(renderer);
    expect(texts).toContain('publish.tools.actionFailed');
    expect(texts).not.toContain('publish.tools.collaboratorRemoved');
    act(() => renderer.unmount());
  });
});