/**
 * LookEditSheet + saveLookEdit — the owner's edit contract for a published
 * look (wave 83, item 1).
 *
 * Before this surface existed, a published look could not be edited from
 * native at all: PATCH /looks/:lookId was complete backend-side, the client
 * had updateLookOnApi, and neither had a caller. The overflow's "Edit look"
 * row opened the creator studio, which cannot edit a published look (the
 * publication orchestrator inserts a fresh look row; re-saving the published
 * creator document is refused) — a control that could not perform its
 * represented action (§11).
 *
 * What is locked here:
 *   - the draft seeds from the look's SERVER truth each time the sheet opens
 *     — visibility and status reflect the row's real values, never a local
 *     default (a draft look opens on Draft);
 *   - an unchanged look offers no Save;
 *   - Save hands the draft to the action layer, which PATCHes ONLY the
 *     fields the user changed — an unchanged field is not re-asserted;
 *   - the confirmed save propagates: onLookUpdated receives exactly the
 *     committed fields so the screen's held look reflects the new truth;
 *   - honest failure (§37.7): a definitive 4xx states the save failed; a
 *     lost response after send is 'unconfirmed' — never a success claim,
 *     the draft stays, and the retry is safe (the PATCH sets fields to
 *     values);
 *   - owner-only gating: the entry exists for the owner and not for anyone
 *     else — a non-owner sees no edit row in the overflow, and the action
 *     layer refuses a non-owner's save.
 *
 * Media is deliberately absent: replacing a look's media requires the
 * upload finalization pipeline (the backend re-verifies every media field
 * against a finalized receipt scoped to this look) — a composer concern.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  navigate: vi.fn(),
  goBack: vi.fn(),
  haptic: { light: vi.fn(), medium: vi.fn(), selection: vi.fn(), error: vi.fn(), warning: vi.fn() },
  show: vi.fn(),
  analytics: { share: vi.fn(), profileVisit: vi.fn() },
  updateLookOnApi: vi.fn(),
  deleteLookOnApi: vi.fn(),
  repostLookOnApi: vi.fn(),
  captureException: vi.fn(),
  formSheetProps: [] as Array<Record<string, any>>,
  bottomSheetProps: [] as Array<Record<string, any>>,
  device: {
    cacheDirectory: 'file:///cache/' as string | null,
    downloadAsync: vi.fn(),
    requestPermissionsAsync: vi.fn(),
    saveToLibraryAsync: vi.fn(),
  },
}));

vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: hoisted.navigate, goBack: hoisted.goBack }),
}));
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222' }) }),
}));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => hoisted.haptic }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: hoisted.show }) }));
vi.mock('../hooks/useAnalyticsEvent', () => ({ useAnalyticsEvent: () => hoisted.analytics }));
vi.mock('../services/looksApi', () => ({
  updateLookOnApi: (...args: unknown[]) => hoisted.updateLookOnApi(...args),
  deleteLookOnApi: (...args: unknown[]) => hoisted.deleteLookOnApi(...args),
  repostLookOnApi: (...args: unknown[]) => hoisted.repostLookOnApi(...args),
  fetchLooksFromApi: vi.fn(),
}));
vi.mock('../platform/monitoring', () => ({ Sentry: { captureException: hoisted.captureException } }));
vi.mock('expo-file-system/legacy', () => ({
  get cacheDirectory() { return hoisted.device.cacheDirectory; },
  downloadAsync: (...args: unknown[]) => hoisted.device.downloadAsync(...args),
}));
vi.mock('expo-media-library/legacy', () => ({
  requestPermissionsAsync: (...args: unknown[]) => hoisted.device.requestPermissionsAsync(...args),
  saveToLibraryAsync: (...args: unknown[]) => hoisted.device.saveToLibraryAsync(...args),
}));
// The sheet's contract is draft state, Save gating and the outcome copy —
// not the sheet chrome (FormSheet's own family covers that).
vi.mock('../components/sheets/FormSheet', () => ({
  FormSheet: (props: Record<string, any>) => {
    hoisted.formSheetProps.push(props);
    return <>{props.visible ? props.children : null}</>;
  },
}));
// The overflow menu renders through BottomSheet; the stub keeps its rows
// reachable so the owner-gating lock can press what a person would press.
vi.mock('../components/BottomSheet', () => ({
  BottomSheet: (props: Record<string, any>) => {
    hoisted.bottomSheetProps.push(props);
    return <>{props.visible ? props.children : null}</>;
  },
}));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
// This file asserts on the words a person reads, so it reads them out of the
// English bundle the app loads — not out of the component source.
vi.mock('../i18n/useAppTranslation', async () => {
  const { appTranslationWithEnglish } = await import('./helpers/englishCopy');
  return appTranslationWithEnglish();
});

import { LookEditSheet } from '../components/lookdetail/LookEditSheet';
import { LookOverflowMenu } from '../components/lookdetail/LookOverflowMenu';
import { useLookDetailActions, type LookEditDraft } from '../hooks/lookdetail/useLookDetailActions';
import { ApiRequestError } from '../lib/apiClient';
import type { LookApiItem } from '../services/looksApi';

// ── Fixtures ──────────────────────────────────────────────────────────

function lookFixture(overrides: Partial<LookApiItem> = {}): LookApiItem {
  return {
    id: 'look-1',
    creatorId: 'user-1',
    creator: { id: 'user-1', username: 'me', avatar: null },
    title: 'Spring fit',
    caption: 'Linen and denim.',
    mediaUrl: 'https://cdn.example.com/look.jpg',
    mediaType: 'image',
    visibility: 'public',
    status: 'published',
    createdAt: '2026-10-14T00:00:00.000Z',
    tags: [],
    likeCount: 0,
    commentCount: 0,
    saveCount: 0,
    likedByViewer: false,
    savedByViewer: false,
    ...overrides,
  } as LookApiItem;
}

const draftOf = (overrides: Partial<LookEditDraft> = {}): LookEditDraft => ({
  title: 'Spring fit',
  caption: 'Linen and denim.',
  visibility: 'public',
  status: 'published',
  ...overrides,
});

// ── Sheet chrome readers ──────────────────────────────────────────────

const latestFormSheet = () => hoisted.formSheetProps[hoisted.formSheetProps.length - 1];

const isTextHost = (node: TestRenderer.ReactTestInstance) =>
  (node.type as unknown as string) === 'Text';

const isTextInputHost = (node: TestRenderer.ReactTestInstance) =>
  (node.type as unknown as string) === 'TextInput';

const textInputs = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll(isTextInputHost);

/** Every string the rendered tree would show a reader, in order. */
function textOf(tree: TestRenderer.ReactTestRenderer): string[] {
  const out: string[] = [];
  const collect = (value: unknown) => {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) value.forEach(collect);
  };
  for (const node of tree.root.findAll(isTextHost)) {
    collect(node.props.children);
  }
  return out;
}

function pressA11y(tree: TestRenderer.ReactTestRenderer, label: string) {
  const control = tree.root
    .findAll((node) => node.props?.accessibilityLabel === label)
    .find((node) => typeof node.props?.onPress === 'function');
  if (!control) {
    throw new Error(`no control labelled "${label}"`);
  }
  act(() => { control.props.onPress(); });
}

const isSelected = (tree: TestRenderer.ReactTestRenderer, label: string) => {
  const node = tree.root.findAll((n) => n.props?.accessibilityLabel === label)[0];
  return Boolean(node?.props?.accessibilityState?.selected);
};

function renderSheet(
  look: LookApiItem,
  overrides: Partial<React.ComponentProps<typeof LookEditSheet>> = {},
) {
  let tree!: TestRenderer.ReactTestRenderer;
  const props: React.ComponentProps<typeof LookEditSheet> = {
    visible: true,
    onDismiss: vi.fn(),
    look,
    onSave: vi.fn().mockResolvedValue('saved'),
    ...overrides,
  };
  act(() => {
    tree = TestRenderer.create(<LookEditSheet {...props} />);
  });
  return { tree, props };
}

function setTextInput(tree: TestRenderer.ReactTestRenderer, index: number, value: string) {
  const input = textInputs(tree)[index];
  act(() => { input.props.onChangeText(value); });
}

// ── Sheet contract ────────────────────────────────────────────────────

describe('LookEditSheet — server truth, honest Save', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.formSheetProps = [];
    hoisted.bottomSheetProps = [];
  });

  it('seeds the draft from the look’s real state and offers no Save while unchanged', () => {
    const { tree } = renderSheet(lookFixture());
    expect(isSelected(tree, 'Public')).toBe(true);
    expect(isSelected(tree, 'Published')).toBe(true);
    const inputs = textInputs(tree);
    expect(inputs[0].props.value).toBe('Spring fit');
    expect(inputs[1].props.value).toBe('Linen and denim.');
    expect(latestFormSheet().rightAction.disabled).toBe(true);
  });

  it('a draft look opens on Draft; a followers-tier look opens on Followers', () => {
    const { tree } = renderSheet(lookFixture({ status: 'draft', visibility: 'followers' }));
    expect(isSelected(tree, 'Draft')).toBe(true);
    expect(isSelected(tree, 'Followers')).toBe(true);
    expect(latestFormSheet().rightAction.disabled).toBe(true);
  });

  it('editing a field enables Save and hands the draft to onSave; a saved outcome dismisses', async () => {
    const { tree, props } = renderSheet(lookFixture());
    setTextInput(tree, 0, 'Spring fit v2');
    expect(latestFormSheet().rightAction.disabled).toBe(false);
    await act(async () => { await latestFormSheet().rightAction.onPress(); });
    expect(props.onSave).toHaveBeenCalledWith(draftOf({ title: 'Spring fit v2' }));
    expect(props.onDismiss).toHaveBeenCalled();
  });

  it('a definitive rejection keeps the sheet open with the failure stated — no success claim', async () => {
    const { tree, props } = renderSheet(lookFixture(), {
      onSave: vi.fn().mockResolvedValue('rejected'),
    });
    pressA11y(tree, 'Private');
    await act(async () => { await latestFormSheet().rightAction.onPress(); });
    expect(props.onDismiss).not.toHaveBeenCalled();
    expect(hoisted.haptic.error).toHaveBeenCalled();
    expect(textOf(tree).join(' ')).toContain('Changes weren’t saved. Try again.');
    expect(textOf(tree).join(' ')).not.toContain('Couldn’t confirm');
  });

  it('an unconfirmed outcome never claims success OR failure — the draft stays and the retry is offered', async () => {
    const { tree, props } = renderSheet(lookFixture(), {
      onSave: vi.fn().mockResolvedValue('unconfirmed'),
    });
    pressA11y(tree, 'Private');
    await act(async () => { await latestFormSheet().rightAction.onPress(); });
    expect(props.onDismiss).not.toHaveBeenCalled();
    const shown = textOf(tree).join(' ');
    expect(shown).toContain('Couldn’t confirm the save.');
    expect(shown).not.toContain('Changes weren’t saved.');
    // The draft is kept — the user's edit is not lost to an ambiguous write.
    expect(isSelected(tree, 'Private')).toBe(true);
    // And Save remains offered: the PATCH sets fields to values, so the
    // retry is safe (§37.7).
    expect(latestFormSheet().rightAction.disabled).toBe(false);
  });

  it('reopening re-seeds from the look — a stale draft never survives the close', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    const props: React.ComponentProps<typeof LookEditSheet> = {
      visible: false,
      onDismiss: vi.fn(),
      look: lookFixture(),
      onSave: vi.fn().mockResolvedValue('saved'),
    };
    act(() => { tree = TestRenderer.create(<LookEditSheet {...props} />); });
    act(() => { tree.update(<LookEditSheet {...props} visible={true} />); });
    setTextInput(tree, 0, 'Half-typed');
    act(() => { tree.update(<LookEditSheet {...props} visible={false} />); });
    act(() => {
      tree.update(
        <LookEditSheet
          {...props}
          visible={true}
          look={lookFixture({ title: 'Renamed on another device' })}
        />,
      );
    });
    expect(textInputs(tree)[0].props.value).toBe('Renamed on another device');
  });
});

// ── Save handler — the PATCH contract ─────────────────────────────────

type Props = Parameters<typeof useLookDetailActions>[0];

function renderActions(props: Props) {
  const result = { current: undefined as unknown as ReturnType<typeof useLookDetailActions> };
  function TestComponent() {
    result.current = useLookDetailActions(props);
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<TestComponent />); });
  return { result, unmount: () => act(() => { renderer.unmount(); }) };
}

async function saveInAct(
  save: (draft: LookEditDraft) => Promise<unknown>,
  draft: LookEditDraft,
): Promise<unknown> {
  let outcome: unknown;
  await act(async () => { outcome = await save(draft); });
  return outcome;
}

describe('saveLookEdit — PATCH only the changed fields, propagate the truth', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.updateLookOnApi.mockResolvedValue({ ok: true, lookId: 'look-1' });
  });

  it('carries only the fields the user changed', async () => {
    const onLookUpdated = vi.fn();
    const { result, unmount } = renderActions({
      look: lookFixture(), isOwner: true, currentUserId: 'user-1', onLookUpdated,
    });
    const outcome = await saveInAct(result.current.saveLookEdit, draftOf({ title: 'New title' }));
    expect(outcome).toBe('saved');
    expect(hoisted.updateLookOnApi).toHaveBeenCalledTimes(1);
    expect(hoisted.updateLookOnApi.mock.calls[0][0]).toBe('look-1');
    expect(hoisted.updateLookOnApi.mock.calls[0][1]).toEqual({ title: 'New title' });
    // Propagation: the screen's held look receives exactly the committed fields.
    expect(onLookUpdated).toHaveBeenCalledWith({ title: 'New title' });
    unmount();
  });

  it('a status flip alone PATCHes status only — draft↔published is one field', async () => {
    const { result, unmount } = renderActions({
      look: lookFixture(), isOwner: true, currentUserId: 'user-1',
    });
    const outcome = await saveInAct(result.current.saveLookEdit, draftOf({ status: 'draft' }));
    expect(outcome).toBe('saved');
    expect(hoisted.updateLookOnApi.mock.calls[0][1]).toEqual({ status: 'draft' });
    unmount();
  });

  it('an unchanged draft sends nothing — no PATCH, no claim', async () => {
    const { result, unmount } = renderActions({
      look: lookFixture(), isOwner: true, currentUserId: 'user-1',
    });
    const outcome = await saveInAct(result.current.saveLookEdit, draftOf());
    expect(outcome).toBe('saved');
    expect(hoisted.updateLookOnApi).not.toHaveBeenCalled();
    unmount();
  });

  it('a non-owner is refused without touching the API', async () => {
    const { result, unmount } = renderActions({
      look: lookFixture(), isOwner: false, currentUserId: 'user-2',
    });
    const outcome = await saveInAct(result.current.saveLookEdit, draftOf({ title: 'Not mine' }));
    expect(outcome).toBe('rejected');
    expect(hoisted.updateLookOnApi).not.toHaveBeenCalled();
    unmount();
  });

  it('a definitive 403 is a refusal — never propagated as truth', async () => {
    const onLookUpdated = vi.fn();
    hoisted.updateLookOnApi.mockRejectedValue(new ApiRequestError('Not authorised to edit this look', 403));
    const { result, unmount } = renderActions({
      look: lookFixture(), isOwner: true, currentUserId: 'user-1', onLookUpdated,
    });
    const outcome = await saveInAct(result.current.saveLookEdit, draftOf({ title: 'X' }));
    expect(outcome).toBe('rejected');
    expect(onLookUpdated).not.toHaveBeenCalled();
    unmount();
  });

  it('a dropped response after send is unconfirmed — no success claim, Sentry sees it', async () => {
    const onLookUpdated = vi.fn();
    hoisted.updateLookOnApi.mockRejectedValue(new ApiRequestError('Network request failed for /looks/look-1'));
    const { result, unmount } = renderActions({
      look: lookFixture(), isOwner: true, currentUserId: 'user-1', onLookUpdated,
    });
    const outcome = await saveInAct(result.current.saveLookEdit, draftOf({ title: 'X' }));
    expect(outcome).toBe('unconfirmed');
    expect(onLookUpdated).not.toHaveBeenCalled();
    expect(hoisted.captureException).toHaveBeenCalled();
    unmount();
  });

  it('a 5xx is unconfirmed — the write may have committed', async () => {
    hoisted.updateLookOnApi.mockRejectedValue(new ApiRequestError('Request failed (502)', 502));
    const { result, unmount } = renderActions({
      look: lookFixture(), isOwner: true, currentUserId: 'user-1',
    });
    const outcome = await saveInAct(result.current.saveLookEdit, draftOf({ caption: 'X' }));
    expect(outcome).toBe('unconfirmed');
    unmount();
  });
});

// ── Owner-only gating ─────────────────────────────────────────────────

describe('the edit entry is owner-only', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.formSheetProps = [];
    hoisted.bottomSheetProps = [];
  });

  it('the owner’s overflow offers the edit row', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <LookOverflowMenu
          visible
          isOwner
          repostBusy={false}
          canSaveVideo={false}
          saveVideoBusy={false}
          onClose={vi.fn()}
          onSaveVideo={vi.fn()}
          onSaveToBoard={vi.fn()}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onRecreate={vi.fn()}
          onRepost={vi.fn()}
          onReport={vi.fn()}
        />,
      );
    });
    expect(textOf(tree)).toContain('Edit look');
  });

  it('a non-owner sees no edit row — the menu offers only the viewer actions', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <LookOverflowMenu
          visible
          isOwner={false}
          repostBusy={false}
          canSaveVideo={false}
          saveVideoBusy={false}
          onClose={vi.fn()}
          onSaveVideo={vi.fn()}
          onSaveToBoard={vi.fn()}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onRecreate={vi.fn()}
          onRepost={vi.fn()}
          onReport={vi.fn()}
        />,
      );
    });
    expect(textOf(tree)).not.toContain('Edit look');
    expect(textOf(tree)).not.toContain('Delete look');
    expect(textOf(tree)).toContain('Recreate this look');
  });

  it('the action layer refuses to open the sheet for a non-owner', () => {
    const { result, unmount } = renderActions({
      look: lookFixture(), isOwner: false, currentUserId: 'user-2',
    });
    act(() => { result.current.openEditSheet(); });
    expect(result.current.editSheetVisible).toBe(false);
    unmount();
  });

  it('the owner’s edit row opens the sheet', () => {
    const { result, unmount } = renderActions({
      look: lookFixture(), isOwner: true, currentUserId: 'user-1',
    });
    act(() => { result.current.openOverflow(); });
    act(() => { result.current.handleEdit(); });
    expect(result.current.editSheetVisible).toBe(true);
    expect(result.current.overflowVisible).toBe(false);
    unmount();
  });
});
