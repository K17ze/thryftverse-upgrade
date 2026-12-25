'use client';

/**
 * PersonalisationView — /settings/personalisation.
 *
 * 1:1 with mobile PersonalisationScreen: the "Shop for" audience grid
 * (Women / Men / Kids / All — 'All' is exclusive, emptying the selection
 * falls back to 'All'), then the three discovery pickers (categories &
 * sizes, brands, members) as sheet radios, and a quiet reset. Everything
 * persists through settingsPrefs; the audience selection also feeds the
 * local feed ranking via personalisationRankingSignals.
 *
 * Live + signed-in sessions sync through GET/PATCH /users/me/personalisation:
 * the store is the optimistic mirror hydrated from server truth and a
 * failed write restores the pre-write posture. Guest and fixture sessions
 * keep the device-local path and the copy says so.
 */

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SettingsSection } from './SettingsSection';
import { SettingsRow } from './SettingsRow';
import { PickerSheet } from './PickerSheet';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { ConfirmSheet } from '@/components/orders/ConfirmSheet';
import { useToast } from '@/components/ui/Toast';
import { useHydrated } from '@/lib/store/useStore';
import { useSession } from '@/lib/session/SessionProvider';
import { useSettingsPrefs } from '@/lib/store/settingsPrefs';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import * as usersService from '@/lib/api/services/users';
import type { MySize, FeedMute, FeedMuteKind } from '@/lib/api/services/users';
import {
  AUDIENCE_OPTIONS,
  BRAND_OPTIONS,
  CATEGORY_SIZE_OPTIONS,
  DEFAULT_PERSONALISATION,
  MEMBER_OPTIONS,
  type PersonalisationPreferences,
} from '@/lib/contracts/settings';

const isLive = DATA_MODE === 'live';

const AUDIENCE_META: Record<(typeof AUDIENCE_OPTIONS)[number], { subtitle: string }> = {
  Women: { subtitle: 'Womenswear and accessories' },
  Men: { subtitle: 'Menswear and accessories' },
  Kids: { subtitle: "Children's clothing" },
  All: { subtitle: 'Show every department' },
};

/**
 * Hidden from your feed — the buyer's category/brand mutes (migration 427;
 * eBay FeedPreferencesActivity grammar, OBSERVED via REA). The per-listing
 * "Not interested" loop stays on the tiles; this is the coarser taste
 * statement — muted categories and brands leave the home feed entirely
 * (server-enforced in /feed/home). Account-backed only, like Your sizes.
 */
function FeedMutesSection() {
  const { show } = useToast();
  const qc = useQueryClient();
  const [kind, setKind] = useState<FeedMuteKind>('category');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const mutesQuery = useQuery({
    queryKey: ['me', 'feed-mutes'],
    queryFn: ({ signal }) => usersService.fetchMyFeedMutes(signal),
    staleTime: 30_000,
  });

  const add = async () => {
    const value = draft.trim();
    if (!value || busy) return;
    setBusy(true);
    try {
      await usersService.addMyFeedMute(kind, value);
      setDraft('');
      await qc.invalidateQueries({ queryKey: ['me', 'feed-mutes'] });
      show(`Hidden from your feed: ${value}`, 'success');
    } catch (error) {
      const parsed = parseApiError(error);
      show(parsed.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (mute: FeedMute) => {
    try {
      await usersService.removeMyFeedMute(mute.id);
      await qc.invalidateQueries({ queryKey: ['me', 'feed-mutes'] });
    } catch (error) {
      const parsed = parseApiError(error);
      show(parsed.message, 'error');
    }
  };

  const mutes = mutesQuery.data ?? [];

  return (
    <SettingsSection title="Hidden from your feed">
      <div className="px-4 py-4 sm:px-5">
        <p className="text-caption text-text-muted">
          Categories and brands you never want to see in your home feed.
        </p>
        <div className="mt-3 flex items-center gap-2">
          <div className="inline-flex rounded-md border border-border p-0.5" role="group" aria-label="Mute kind">
            {(['category', 'brand'] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => setKind(k)}
                className={`pressable h-9 rounded px-3 text-caption font-medium ${
                  kind === k
                    ? 'bg-surface-alt text-text-primary'
                    : 'text-text-muted hover:text-text-secondary'
                }`}
              >
                {k === 'category' ? 'Category' : 'Brand'}
              </button>
            ))}
          </div>
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void add();
            }}
            placeholder={kind === 'category' ? 'e.g. Vintage toys' : 'e.g. Fast fashion'}
            aria-label={`Hide a ${kind}`}
            maxLength={60}
            autoComplete="off"
            className="h-11 w-44 rounded-md border border-border bg-surface px-3 text-body text-text-primary placeholder:text-text-muted focus:border-brand focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void add()}
            disabled={draft.trim().length === 0 || busy}
            className="pressable inline-flex h-11 items-center rounded-md px-3 text-caption font-medium text-text-primary hover:bg-surface-alt disabled:opacity-40"
          >
            {busy ? 'Hiding…' : 'Hide'}
          </button>
        </div>
        {mutesQuery.isLoading ? (
          <div role="status" aria-busy aria-label="Loading your feed mutes" className="mt-3 flex flex-wrap gap-1.5">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-8 w-20 rounded-full" />
            ))}
          </div>
        ) : mutes.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {mutes.map((mute) => (
              <span
                key={mute.id}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-border bg-surface pl-3 pr-1 text-caption font-medium text-text-primary"
              >
                <span className="text-text-muted">{mute.kind === 'brand' ? 'Brand' : 'Cat'} ·</span>
                {mute.value}
                <button
                  type="button"
                  onClick={() => void remove(mute)}
                  aria-label={`Show ${mute.value} in your feed again`}
                  className="pressable ml-0.5 flex h-6 w-6 items-center justify-center rounded-full text-text-muted hover:text-text-primary"
                >
                  <Icon name="close" size={12} />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-caption text-text-secondary">Nothing hidden.</p>
        )}
      </div>
    </SettingsSection>
  );
}

type PickerMode = 'categories' | 'brands' | 'members' | null;

/**
 * Your Sizes — the buyer's declared size profile (migration 426; eBay
 * MySizesActivity grammar, OBSERVED via REA). Distinct from the broad
 * "Categories and sizes" preference above: these are the concrete labels
 * ("UK 9", "M") that search and saved searches can act on. Account-backed
 * only — the section renders for authed live sessions and stays away for
 * guests rather than pretending to persist.
 */
function UserSizesSection() {
  const { show } = useToast();
  const qc = useQueryClient();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const sizesQuery = useQuery({
    queryKey: ['me', 'sizes'],
    queryFn: ({ signal }) => usersService.fetchMySizes(signal),
    staleTime: 30_000,
  });

  const add = async () => {
    const label = draft.trim();
    if (!label || busy) return;
    setBusy(true);
    try {
      const added = await usersService.addMySize(label);
      setDraft('');
      await qc.invalidateQueries({ queryKey: ['me', 'sizes'] });
      if (added) show(`“${added.sizeLabel}” added to your sizes`, 'success');
    } catch (error) {
      const parsed = parseApiError(error);
      show(parsed.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (size: MySize) => {
    try {
      await usersService.removeMySize(size.id);
      await qc.invalidateQueries({ queryKey: ['me', 'sizes'] });
    } catch (error) {
      const parsed = parseApiError(error);
      show(parsed.message, 'error');
    }
  };

  const sizes = sizesQuery.data ?? [];

  return (
    <SettingsSection title="Your sizes">
      <div className="px-4 py-4 sm:px-5">
        <p className="text-caption text-text-muted">
          The sizes you wear. Search filters and saved searches can use them.
        </p>
        {sizesQuery.isLoading ? (
          <div role="status" aria-busy aria-label="Loading your sizes" className="mt-3 flex flex-wrap gap-1.5">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-8 w-16 rounded-full" />
            ))}
          </div>
        ) : sizes.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {sizes.map((size) => (
              <span
                key={size.id}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-border bg-surface pl-3 pr-1 text-caption font-medium text-text-primary"
              >
                {size.sizeLabel}
                <button
                  type="button"
                  onClick={() => void remove(size)}
                  aria-label={`Remove ${size.sizeLabel} from your sizes`}
                  className="pressable ml-0.5 flex h-6 w-6 items-center justify-center rounded-full text-text-muted hover:text-text-primary"
                >
                  <Icon name="close" size={12} />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-caption text-text-secondary">No sizes yet.</p>
        )}
        <div className="mt-3 flex items-center gap-2">
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void add();
            }}
            placeholder="e.g. UK 9"
            aria-label="Add a size"
            maxLength={24}
            autoComplete="off"
            className="h-11 w-40 rounded-md border border-border bg-surface px-3 text-body text-text-primary placeholder:text-text-muted focus:border-brand focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void add()}
            disabled={draft.trim().length === 0 || busy}
            className="pressable inline-flex h-11 items-center rounded-md px-3 text-caption font-medium text-text-primary hover:bg-surface-alt disabled:opacity-40"
          >
            {busy ? 'Adding…' : 'Add size'}
          </button>
        </div>
      </div>
    </SettingsSection>
  );
}

const PICKER_CONFIG: Record<
  Exclude<PickerMode, null>,
  { title: string; options: readonly string[] }
> = {
  categories: { title: 'Categories and sizes', options: CATEGORY_SIZE_OPTIONS },
  brands: { title: 'Brands', options: BRAND_OPTIONS },
  members: { title: 'Members', options: MEMBER_OPTIONS },
};

export function PersonalisationView() {
  const { show } = useToast();
  const hydrated = useHydrated();
  const { isGuest, sessionLoading } = useSession();
  const prefs = useSettingsPrefs((s) => s.personalisation);
  const setPersonalisation = useSettingsPrefs((s) => s.setPersonalisation);
  const [pickerMode, setPickerMode] = useState<PickerMode>(null);
  const [resetOpen, setResetOpen] = useState(false);

  // The account wire only exists for an authed live session — guests and
  // fixture mode keep the device-local mirror.
  const syncs = isLive && !isGuest;
  const livePrefs = useQuery({
    queryKey: ['users', 'me', 'personalisation'],
    queryFn: ({ signal }) => usersService.fetchMyPersonalisation(signal),
    enabled: syncs,
    staleTime: 30_000,
  });

  // Reconcile server truth into the mirror whenever the read lands — the
  // service emits only well-typed fields, so a merge lands them verbatim.
  useEffect(() => {
    if (livePrefs.data) setPersonalisation(livePrefs.data);
  }, [livePrefs.data, setPersonalisation]);

  // Network/server failures carry no user-facing detail beyond "it didn't
  // save" — the offline classifier is the only message worth surfacing.
  const syncError = (error: unknown, fallback: string) => {
    const parsed = parseApiError(error);
    show(parsed.isNetworkError ? parsed.message : fallback, 'error');
  };

  /** Optimistic patch → PATCH the touched fields; a failed write restores
   *  the exact pre-write object (a full restore — merge semantics make it
   *  atomic for the keys it touched). */
  const syncPatch = (patch: Partial<PersonalisationPreferences>) => {
    const before = useSettingsPrefs.getState().personalisation;
    setPersonalisation(patch);
    if (!syncs) return;
    void usersService.updateMyPersonalisation(patch).catch((error) => {
      setPersonalisation(before);
      syncError(error, 'Couldn’t save — the preference was restored');
    });
  };

  // The mirror is the optimistic layer — show it only once persisted
  // state, the session, and the account read have all resolved.
  const ready = hydrated && !(isLive && sessionLoading) && !(syncs && livePrefs.isLoading);

  const genderFilter = ready ? prefs.genderFilter : [];

  // Mirror of mobile handleSelectGender: 'All' is exclusive; removing the
  // last specific selection collapses back to 'All'.
  const selectAudience = (gender: string) => {
    if (gender === 'All') {
      syncPatch({ genderFilter: ['All'] });
      return;
    }
    const withoutAll = genderFilter.filter((g) => g !== 'All');
    const next = withoutAll.includes(gender)
      ? withoutAll.filter((g) => g !== gender)
      : [...withoutAll, gender];
    syncPatch({ genderFilter: next.length === 0 ? ['All'] : next });
  };

  const pickerValue =
    pickerMode === 'categories'
      ? prefs.categoriesAndSizesPref
      : pickerMode === 'brands'
        ? prefs.brandsPref
        : pickerMode === 'members'
          ? prefs.membersPref
          : undefined;

  const selectPreference = (value: string) => {
    if (pickerMode === 'categories') {
      syncPatch({ categoriesAndSizesPref: value });
      show('Size preference updated', 'success');
    } else if (pickerMode === 'brands') {
      syncPatch({ brandsPref: value });
      show('Brand preference updated', 'success');
    } else if (pickerMode === 'members') {
      syncPatch({ membersPref: value });
      show('Member preference updated', 'success');
    }
  };

  return (
    <>
      {/* Shop for — visual multi-select, mirrors AudiencePreferenceGrid. */}
      <SettingsSection title="Shop for">
        <div className="px-4 py-4 sm:px-5">
          {ready ? (
            <div className="grid grid-cols-2 gap-2">
              {AUDIENCE_OPTIONS.map((key) => {
                const selected = genderFilter.includes(key);
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => selectAudience(key)}
                    className={`pressable rounded-lg border p-3.5 text-left ${
                      selected
                        ? 'border-text-primary bg-surface-alt'
                        : 'border-border bg-surface'
                    }`}
                  >
                    <span className="flex items-center justify-between">
                      <span
                        className={`text-body ${
                          selected ? 'font-medium text-text-primary' : 'text-text-secondary'
                        }`}
                      >
                        {key}
                      </span>
                      {selected ? (
                        <Icon name="check" size={16} className="text-text-primary" />
                      ) : null}
                    </span>
                    <span className="mt-1 block text-caption text-text-muted">
                      {AUDIENCE_META[key].subtitle}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div role="status" className="grid grid-cols-2 gap-2" aria-busy aria-label="Loading audience preferences">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-19 w-full rounded-lg" />
              ))}
            </div>
          )}
        </div>
      </SettingsSection>

      <SettingsSection title="Discovery preferences">
        {ready ? (
          <>
            <SettingsRow
              icon="options"
              label="Categories and sizes"
              subtitle="Keep a preferred size mix"
              value={prefs.categoriesAndSizesPref}
              onClick={() => setPickerMode('categories')}
            />
            <SettingsRow
              icon="bag"
              label="Brands"
              subtitle="Choose a general brand direction"
              value={prefs.brandsPref}
              onClick={() => setPickerMode('brands')}
            />
            <SettingsRow
              icon="people"
              label="Members"
              subtitle="Choose whose listings you prefer to browse"
              value={prefs.membersPref}
              onClick={() => setPickerMode('members')}
            />
          </>
        ) : (
          <div role="status" aria-busy aria-label="Loading discovery preferences">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12 w-full rounded-none" />
            ))}
          </div>
        )}
      </SettingsSection>

      {/* Account-backed size profile — authed live sessions only; guests
          keep the device-local preferences above and see no dead control. */}
      {syncs ? <UserSizesSection /> : null}

      {/* Account-backed feed tuning — same gate as Your sizes. */}
      {syncs ? <FeedMutesSection /> : null}

      {ready ? (
        <div className="px-4 pt-2 sm:px-5">
          <button
            type="button"
            onClick={() => setResetOpen(true)}
            className="pressable inline-flex min-h-11 items-center gap-2 text-body text-text-muted hover:text-text-secondary"
          >
            <Icon name="refresh" size={16} />
            Reset preferences
          </button>
        </div>
      ) : null}

      <p className="px-4 pt-4 text-caption text-text-muted sm:px-5">
        {syncs
          ? 'Synced to your account and applied to how your feed is ordered.'
          : isLive
            ? 'Stored on this device and applied to how your feed is ordered — sign in to sync these choices to your account.'
            : 'In this preview, choices are stored on this device and applied to how the demo feed is ordered.'}
      </p>

      <PickerSheet
        open={pickerMode !== null}
        onClose={() => setPickerMode(null)}
        title={pickerMode ? PICKER_CONFIG[pickerMode].title : 'Preference'}
        options={(pickerMode ? PICKER_CONFIG[pickerMode].options : []).map((o) => ({
          value: o,
          label: o,
        }))}
        selectedValue={pickerValue}
        onSelect={selectPreference}
      />

      <ConfirmSheet
        sheet={
          resetOpen
            ? {
                title: 'Reset preferences?',
                message: 'Your audience and discovery choices return to their defaults.',
                confirmLabel: 'Reset',
                onConfirm: () => {
                  setResetOpen(false);
                  // Defaults cover every field, so the same syncPatch path
                  // writes the reset through to the account.
                  syncPatch({ ...DEFAULT_PERSONALISATION });
                  show('Preferences reset to defaults', 'success');
                },
              }
            : null
        }
        onDismiss={() => setResetOpen(false)}
      />
    </>
  );
}
