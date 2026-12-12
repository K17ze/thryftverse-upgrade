import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DraftMeta } from '../../core/projectStore/drafts';
import type { CreatorDraftStorageOrigin } from '../../core/projectStore/draftStorage';
import { useDraftLibrary } from './useDraftLibrary';
import { useDuplicateDraft } from './useDuplicateDraft';
import { createEmptyDocument } from '../../core/projectStore/composition';
import { setAccountScope } from '../../../lib/accountScope';

const mocks = vi.hoisted(() => ({
  focus: { effect: undefined as undefined | (() => (() => void) | void) },
  legacy: { listDrafts: vi.fn(), getFolders: vi.fn(), loadDraft: vi.fn(), evaluateDraftEligibility: vi.fn(), saveDraft: vi.fn() },
  scoped: { listDrafts: vi.fn(), getFolders: vi.fn(), loadDraft: vi.fn(), evaluateDraftEligibility: vi.fn(), saveDraft: vi.fn() },
}));
const focus = mocks.focus;
vi.mock('react-native', async () => ({ ...await import('../../../__tests__/reactNativeTestSurface'), Alert: { alert: vi.fn() } }));
vi.mock('@react-navigation/native', () => ({ useFocusEffect: (effect: typeof focus.effect) => { focus.effect = effect; } }));
vi.mock('../../core/projectStore/draftStorage', () => ({
  /* The stub mirrors the real discriminated origin union rather than a loose
     `{ kind: string }`: `legacy-device` and `guest` genuinely have no owner, so
     widening it here would let the test pass against a type production does not
     actually accept. */
  createCreatorDraftStorage: (scope: { ownerId: string | null }, origin?: CreatorDraftStorageOrigin) => ({
    origin: origin ?? (scope.ownerId === null ? { kind: 'guest' } : { kind: 'account', ownerId: scope.ownerId }),
    assertCurrent: vi.fn(),
    ...((origin?.kind === 'legacy-device' ? mocks.legacy : mocks.scoped)),
  }),
}));
let value: ReturnType<typeof useDraftLibrary>;
let tree: TestRenderer.ReactTestRenderer;
function Harness() { value = useDraftLibrary(); return null; }
const meta = (id: string): DraftMeta => ({ id, type: 'look', title: id, updatedAt: '2026-10-25T00:00:00Z' });
const duplicateItem = (id: string) => ({
  ...meta(id),
  origin: { kind: 'legacy-device' as const },
  originKey: 'legacy-device',
  identity: `legacy-device:${id}`,
  storage: { loadDraft: mocks.legacy.loadDraft, saveDraft: mocks.legacy.saveDraft } as never,
});
beforeEach(() => {
  setAccountScope(null);
  vi.mocked(mocks.legacy.listDrafts).mockResolvedValue([]);
  vi.mocked(mocks.legacy.getFolders).mockResolvedValue([]);
  vi.mocked(mocks.legacy.loadDraft).mockResolvedValue(null);
  vi.mocked(mocks.legacy.evaluateDraftEligibility).mockResolvedValue({ status: 'missing', reason: 'not-found', resumable: false });
  vi.mocked(mocks.scoped.listDrafts).mockResolvedValue([]);
  vi.mocked(mocks.scoped.getFolders).mockResolvedValue([]);
  vi.mocked(mocks.scoped.loadDraft).mockResolvedValue(null);
  vi.mocked(mocks.scoped.evaluateDraftEligibility).mockResolvedValue({ status: 'missing', reason: 'not-found', resumable: false });
  act(() => { tree = TestRenderer.create(<Harness />); });
});
afterEach(() => { act(() => tree.unmount()); setAccountScope(null); vi.resetAllMocks(); });

it('refreshes metadata on return and rejects work from the previous focus', async () => {
  let finish!: (items: DraftMeta[]) => void;
  vi.mocked(mocks.legacy.listDrafts).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce([meta('edited')]);
  let blur: (() => void) | void;
  act(() => { blur = focus.effect?.(); });
  act(() => { blur?.(); });
  await act(async () => { focus.effect?.(); });
  await act(async () => { finish([meta('old')]); });
  expect(value.drafts.map(item => item.id)).toEqual(['edited']);
  expect(value.refreshing).toBe(false);
});

it('shows metadata before previews finish and bounds concurrent project reads', async () => {
  vi.mocked(mocks.legacy.listDrafts).mockResolvedValue(Array.from({ length: 9 }, (_, i) => meta(String(i))));
  const pending: Array<() => void> = [];
  vi.mocked(mocks.legacy.loadDraft).mockImplementation(() => new Promise(resolve => { pending.push(() => resolve(null)); }));
  await act(async () => { focus.effect?.(); });
  expect(value.loading).toBe(false);
  expect(value.drafts).toHaveLength(9);
  expect(mocks.legacy.loadDraft).toHaveBeenCalledTimes(4);
  await act(async () => { pending.splice(0).forEach(resolve => resolve()); });
  expect(mocks.legacy.loadDraft).toHaveBeenCalledTimes(8);
  await act(async () => { pending.splice(0).forEach(resolve => resolve()); });
  expect(mocks.legacy.loadDraft).toHaveBeenCalledTimes(9);
  await act(async () => { pending.splice(0).forEach(resolve => resolve()); });
});

it('retains saved rows on read failure and recovers on retry', async () => {
  vi.mocked(mocks.legacy.listDrafts).mockResolvedValueOnce([meta('saved')]).mockRejectedValueOnce(new Error('disk')).mockResolvedValueOnce([meta('updated')]);
  await act(async () => { focus.effect?.(); });
  await act(async () => { await value.loadDrafts(); });
  expect(value.drafts[0].id).toBe('saved');
  expect(value.error).toContain('Could not refresh drafts'); // i18n resolves real English once i18n.ts initializes
  await act(async () => { await value.loadDrafts(); });
  expect(value.error).toBeNull();
  expect(value.drafts[0].id).toBe('updated');
});

it('continues loading other previews when one project read fails', async () => {
  const docs = Array.from({ length: 5 }, () => createEmptyDocument('look'));
  vi.mocked(mocks.legacy.listDrafts).mockResolvedValue(docs.map((_, i) => meta(String(i))));
  vi.mocked(mocks.legacy.loadDraft).mockImplementation(async id => {
    if (id === '1') throw new Error('temporary read failure');
    return docs[Number(id)];
  });
  await act(async () => { await value.loadDrafts(); });
  expect(value.drafts).toHaveLength(5);
  expect(value.draftDocs['legacy-device:0']).toEqual(docs[0]);
  expect(value.draftDocs['legacy-device:1']).toBeUndefined();
  expect(value.draftDocs['legacy-device:4']).toEqual(docs[4]);
  expect(value.error).toContain('Could not refresh drafts');
});

it('badges a listed draft whose stored payload quarantines on the eligibility probe', async () => {
  vi.mocked(mocks.legacy.listDrafts).mockResolvedValue([meta('damaged'), meta('fine')]);
  vi.mocked(mocks.legacy.loadDraft).mockImplementation(async (id) => (id === 'fine' ? createEmptyDocument('look') : null));
  vi.mocked(mocks.legacy.evaluateDraftEligibility).mockImplementation(async (id) => (
    id === 'damaged'
      ? { status: 'quarantined', reason: 'unreadable-payload', resumable: false, quarantinedAt: '2026-10-26T00:00:00Z' }
      : { status: 'missing', reason: 'not-found', resumable: false }));
  // The preview loop runs detached — the eligibility probe and the badge
  // patch must land inside the same act window.
  await act(async () => {
    focus.effect?.();
    await new Promise<void>(resolve => setTimeout(resolve, 0));
  });
  expect(value.drafts.find(d => d.id === 'damaged')?.quarantinedAt).toBe('2026-10-26T00:00:00Z');
  expect(value.drafts.find(d => d.id === 'fine')?.quarantinedAt).toBeUndefined();
});

it('does not resurrect a removed draft from an older refresh', async () => {
  vi.mocked(mocks.legacy.listDrafts).mockResolvedValueOnce([meta('saved')]);
  await act(async () => { focus.effect?.(); });
  let finish!: (items: DraftMeta[]) => void;
  vi.mocked(mocks.legacy.listDrafts).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  act(() => { void value.loadDrafts(); });
  act(() => { value.setDrafts([]); });
  await act(async () => { finish([meta('saved')]); });
  expect(value.drafts).toEqual([]);
  expect(value.refreshing).toBe(false);
});

it('clears old rows on account change and ignores the prior identity metadata response', async () => {
  let finishOld!: (items: DraftMeta[]) => void;
  let finishCurrent!: (items: DraftMeta[]) => void;
  vi.mocked(mocks.legacy.listDrafts)
    .mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { finishCurrent = resolve; }));
  let blur: (() => void) | void;
  act(() => { blur = focus.effect?.(); });
  act(() => { setAccountScope('owner-a'); });
  expect(value.drafts).toEqual([]);
  await act(async () => { finishOld([meta('old-scope')]); });
  expect(value.drafts).toEqual([]);
  await act(async () => { finishCurrent([meta('device-global-legacy')]); });
  expect(value.drafts.map(item => item.id)).toEqual(['device-global-legacy']);
  act(() => { blur?.(); });
});

it('keeps legacy drafts visible while account-scoped drafts use composite identities per owner', async () => {
  vi.mocked(mocks.legacy.listDrafts).mockResolvedValue([meta('shared-id')]);
  vi.mocked(mocks.scoped.listDrafts).mockResolvedValue([meta('shared-id')]);
  await act(async () => { focus.effect?.(); });
  await act(async () => { setAccountScope('owner-a'); });
  expect(value.drafts.map(item => item.identity).sort()).toEqual([
    'account:owner-a:shared-id',
    'legacy-device:shared-id',
  ]);

  await act(async () => { setAccountScope('owner-b'); });
  expect(value.drafts.map(item => item.identity).sort()).toEqual([
    'account:owner-b:shared-id',
    'legacy-device:shared-id',
  ]);
  expect(value.drafts.find(item => item.origin.kind === 'legacy-device')?.origin).toEqual({ kind: 'legacy-device' });
});

let duplication: ReturnType<typeof useDuplicateDraft>;
function DuplicateHarness() { duplication = useDuplicateDraft(); return null; }
it('prevents repeated duplication while saving and only reports durable success', async () => {
  act(() => tree.update(<DuplicateHarness />));
  vi.mocked(mocks.legacy.loadDraft).mockResolvedValue(createEmptyDocument('look'));
  /* `finish` is assigned the resolver of a Promise<boolean>, so it must carry
     that value in its signature — matching how the list/load resolvers are
     declared elsewhere in this file. */
  let finish!: (value: boolean) => void;
  vi.mocked(mocks.legacy.saveDraft).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  let result!: Promise<boolean>;
  await act(async () => { result = duplication.duplicateDraft(duplicateItem('original')); });
  expect(duplication.duplicating).toBe(true);
  await expect(duplication.duplicateDraft(duplicateItem('original'))).resolves.toBe(false);
  expect(mocks.legacy.saveDraft).toHaveBeenCalledOnce();
  await act(async () => { finish(true); await expect(result).resolves.toBe(true); });
  expect(duplication.duplicating).toBe(false);
});
it('keeps duplication recoverable after a failed save', async () => {
  act(() => tree.update(<DuplicateHarness />));
  vi.mocked(mocks.legacy.loadDraft).mockResolvedValue(createEmptyDocument('look'));
  vi.mocked(mocks.legacy.saveDraft).mockRejectedValueOnce(new Error('disk full')).mockResolvedValueOnce(undefined);
  await act(async () => { await expect(duplication.duplicateDraft(duplicateItem('original'))).resolves.toBe(false); });
  expect(duplication.duplicating).toBe(false);
  await act(async () => { await expect(duplication.duplicateDraft(duplicateItem('original'))).resolves.toBe(true); });
});

it('does not continue duplication after the account scope changes during source read', async () => {
  let finish!: (doc: ReturnType<typeof createEmptyDocument>) => void;
  vi.mocked(mocks.legacy.loadDraft).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const save = vi.mocked(mocks.legacy.saveDraft);
  let result!: Promise<boolean>;
  await act(async () => { result = duplication.duplicateDraft(duplicateItem('original')); });
  setAccountScope('owner-a');
  await act(async () => { finish(createEmptyDocument('look')); await expect(result).resolves.toBe(false); });
  expect(save).not.toHaveBeenCalled();
});

it('does not report duplication success after the account scope changes during save', async () => {
  vi.mocked(mocks.legacy.loadDraft).mockResolvedValue(createEmptyDocument('look'));
  /* `finish` is assigned the resolver of a Promise<boolean>, so it must carry
     that value in its signature — matching how the list/load resolvers are
     declared elsewhere in this file. */
  let finish!: (value: boolean) => void;
  vi.mocked(mocks.legacy.saveDraft).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  let result!: Promise<boolean>;
  await act(async () => { result = duplication.duplicateDraft(duplicateItem('original')); });
  setAccountScope('owner-a');
  await act(async () => { finish(false); await expect(result).resolves.toBe(false); });
});
