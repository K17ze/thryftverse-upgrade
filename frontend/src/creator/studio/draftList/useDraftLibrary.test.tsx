import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CreatorDraftService, type DraftMeta } from '../../core/projectStore/drafts';
import { useDraftLibrary } from './useDraftLibrary';
import { useDuplicateDraft } from './useDuplicateDraft';
import { createEmptyDocument } from '../../core/projectStore/composition';

const focus = vi.hoisted(() => ({ effect: undefined as undefined | (() => (() => void) | void) }));
vi.mock('react-native', async () => ({ ...await import('../../../__tests__/reactNativeTestSurface'), Alert: { alert: vi.fn() } }));
vi.mock('@react-navigation/native', () => ({ useFocusEffect: (effect: typeof focus.effect) => { focus.effect = effect; } }));
vi.mock('../../core/projectStore/drafts', () => ({ CreatorDraftService: { listDrafts: vi.fn(), getFolders: vi.fn(), loadDraft: vi.fn(), saveDraft: vi.fn(), evaluateDraftEligibility: vi.fn() } }));
let value: ReturnType<typeof useDraftLibrary>;
let tree: TestRenderer.ReactTestRenderer;
function Harness() { value = useDraftLibrary(); return null; }
const meta = (id: string): DraftMeta => ({ id, type: 'look', title: id, updatedAt: '2026-10-25T00:00:00Z' });
beforeEach(() => {
  vi.mocked(CreatorDraftService.getFolders).mockResolvedValue([]);
  vi.mocked(CreatorDraftService.loadDraft).mockResolvedValue(null);
  vi.mocked(CreatorDraftService.evaluateDraftEligibility).mockResolvedValue({ status: 'missing', reason: 'not-found', resumable: false });
  act(() => { tree = TestRenderer.create(<Harness />); });
});
afterEach(() => { act(() => tree.unmount()); vi.resetAllMocks(); });

it('refreshes metadata on return and rejects work from the previous focus', async () => {
  let finish!: (items: DraftMeta[]) => void;
  vi.mocked(CreatorDraftService.listDrafts).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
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
  vi.mocked(CreatorDraftService.listDrafts).mockResolvedValue(Array.from({ length: 9 }, (_, i) => meta(String(i))));
  const pending: Array<() => void> = [];
  vi.mocked(CreatorDraftService.loadDraft).mockImplementation(() => new Promise(resolve => { pending.push(() => resolve(null)); }));
  await act(async () => { focus.effect?.(); });
  expect(value.loading).toBe(false);
  expect(value.drafts).toHaveLength(9);
  expect(CreatorDraftService.loadDraft).toHaveBeenCalledTimes(4);
  await act(async () => { pending.splice(0).forEach(resolve => resolve()); });
  expect(CreatorDraftService.loadDraft).toHaveBeenCalledTimes(8);
  await act(async () => { pending.splice(0).forEach(resolve => resolve()); });
  expect(CreatorDraftService.loadDraft).toHaveBeenCalledTimes(9);
  await act(async () => { pending.splice(0).forEach(resolve => resolve()); });
});

it('retains saved rows on read failure and recovers on retry', async () => {
  vi.mocked(CreatorDraftService.listDrafts).mockResolvedValueOnce([meta('saved')]).mockRejectedValueOnce(new Error('disk')).mockResolvedValueOnce([meta('updated')]);
  await act(async () => { focus.effect?.(); });
  await act(async () => { await value.loadDrafts(); });
  expect(value.drafts[0].id).toBe('saved');
  expect(value.error).toContain('Could not refresh drafts'); // i18n resolves real English once i18n.ts initializes
  await act(async () => { await value.loadDrafts(); });
  expect(value.error).toBeNull();
  expect(value.drafts[0].id).toBe('updated');
});

it('badges a listed draft whose stored payload quarantines on the eligibility probe', async () => {
  vi.mocked(CreatorDraftService.listDrafts).mockResolvedValue([meta('damaged'), meta('fine')]);
  vi.mocked(CreatorDraftService.loadDraft).mockImplementation(async (id) => (id === 'fine' ? createEmptyDocument('look') : null));
  vi.mocked(CreatorDraftService.evaluateDraftEligibility).mockImplementation(async (id) => (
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
  vi.mocked(CreatorDraftService.listDrafts).mockResolvedValueOnce([meta('saved')]);
  await act(async () => { focus.effect?.(); });
  let finish!: (items: DraftMeta[]) => void;
  vi.mocked(CreatorDraftService.listDrafts).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  act(() => { void value.loadDrafts(); });
  act(() => { value.setDrafts([]); });
  await act(async () => { finish([meta('saved')]); });
  expect(value.drafts).toEqual([]);
  expect(value.refreshing).toBe(false);
});

let duplication: ReturnType<typeof useDuplicateDraft>;
function DuplicateHarness() { duplication = useDuplicateDraft(); return null; }
it('prevents repeated duplication while saving and only reports durable success', async () => {
  act(() => tree.update(<DuplicateHarness />));
  vi.mocked(CreatorDraftService.loadDraft).mockResolvedValue(createEmptyDocument('look'));
  let finish!: () => void;
  vi.mocked(CreatorDraftService.saveDraft).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  let result!: Promise<boolean>;
  await act(async () => { result = duplication.duplicateDraft(meta('original')); });
  expect(duplication.duplicating).toBe(true);
  await expect(duplication.duplicateDraft(meta('original'))).resolves.toBe(false);
  expect(CreatorDraftService.saveDraft).toHaveBeenCalledOnce();
  await act(async () => { finish(); await expect(result).resolves.toBe(true); });
  expect(duplication.duplicating).toBe(false);
});
it('keeps duplication recoverable after a failed save', async () => {
  act(() => tree.update(<DuplicateHarness />));
  vi.mocked(CreatorDraftService.loadDraft).mockResolvedValue(createEmptyDocument('look'));
  vi.mocked(CreatorDraftService.saveDraft).mockRejectedValueOnce(new Error('disk full')).mockResolvedValueOnce(undefined);
  await act(async () => { await expect(duplication.duplicateDraft(meta('original'))).resolves.toBe(false); });
  expect(duplication.duplicating).toBe(false);
  await act(async () => { await expect(duplication.duplicateDraft(meta('original'))).resolves.toBe(true); });
});
