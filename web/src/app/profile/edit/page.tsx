'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { INPUT_CLASS, SellField } from '@/components/sell/SellField';
import { Switch } from '@/components/settings/Switch';
import { useSession } from '@/lib/session/SessionProvider';
import { useHydrated } from '@/lib/store/useStore';
import { useProfileEdit } from '@/lib/store/profileEdit';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import { updateMyProfile, type UpdateMyProfileInput } from '@/lib/api/services/users';
import { GENDER_OPTIONS, GenderPicker } from '@/components/profile/edit/GenderPicker';
import { MediaSection } from '@/components/profile/edit/MediaSection';
import { ShopSection } from '@/components/profile/edit/ShopSection';
import { UnsavedChangesSheet } from '@/components/profile/edit/UnsavedChangesSheet';
import { useEditProfileMedia } from '@/components/profile/edit/useEditProfileMedia';
import { useStorefrontFields } from '@/components/profile/edit/useStorefrontFields';
import { useUsernameAvailability } from '@/components/profile/edit/useUsernameAvailability';

/**
 * /profile/edit — the web port of the native EditProfileScreen.
 *
 * Save order (mobile parity): media uploads → PATCH /users/me →
 * storefront PUT (only when the shop block is dirty) → session refresh.
 * Live mode writes through the verified-asset path (avatarAssetId /
 * coverAssetId); fixture mode persists an overlay the session merges
 * onto the demo user, so edits land on /profile and the header avatar.
 */

/** Field maximums — the backend's PATCH schema is the contract
 *  (users.ts:160-178); the inputs enforce them at the boundary. */
const LIMITS = {
  name: 120,
  username: 32,
  pronouns: 60,
  bio: 500,
  location: 120,
  website: 255,
  customGender: 80,
} as const;

/** Fixture mode has no PATCH-null channel: a removed photo persists as
 *  a 1px transparent image — the honest local equivalent of a cleared
 *  avatar/cover (blank media, not the fixture fallback). */
const BLANK_MEDIA =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

interface ProfileFormSeed {
  name: string;
  username: string;
  pronouns: string;
  bio: string;
  location: string;
  website: string;
  /** The effective stored gender — a preset label or free-text. */
  gender: string;
  isAiCreator: boolean;
  avatar: string;
  coverPhoto: string;
}

/** The demo member's contact record — fixture mode signs in as 'you';
 *  mirrors the settings surface's FIXTURE_CONTACT demo row. */
const FIXTURE_EMAIL = 'member@thryftverse.app';

function EditorSkeleton() {
  return (
    <div role="status" className="mx-auto w-full max-w-compact lg:max-w-narrow" aria-busy aria-label="Loading profile editor">
      <div className="flex items-center justify-between px-2 pt-1 sm:px-4">
        <Skeleton className="size-11 rounded-full" />
      </div>
      <div className="px-4 pb-24 pt-4 sm:px-6">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="mt-5 h-28 w-full rounded-xl" />
        <div className="mt-5 flex items-center gap-4">
          <Skeleton className="size-20 rounded-full" />
          <Skeleton className="h-4 w-28" />
        </div>
        <div className="mt-8 space-y-5 border-t border-border-subtle pt-6">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-md" />
          ))}
        </div>
      </div>
    </div>
  );
}

function EditProfileView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const { user, isGuest, accountIdentity, refreshSession } = useSession();
  const hydrated = useHydrated();
  const saveOverlay = useProfileEdit((s) => s.saveOverlay);
  const isLive = DATA_MODE === 'live';
  const media = useEditProfileMedia();
  const shop = useStorefrontFields(!isGuest);

  const [seed, setSeed] = useState<ProfileFormSeed | null>(null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [pronouns, setPronouns] = useState('');
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [website, setWebsite] = useState('');
  const [genderOption, setGenderOption] = useState<string>('Prefer not to say');
  const [customGender, setCustomGender] = useState('');
  const [isAiCreator, setIsAiCreator] = useState(false);

  const [saving, setSaving] = useState(false);
  const [nameError, setNameError] = useState('');
  const [usernameError, setUsernameError] = useState('');
  const [websiteError, setWebsiteError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [discardOpen, setDiscardOpen] = useState(false);
  const pendingNavRef = useRef<(() => void) | null>(null);

  const nameRef = useRef<HTMLInputElement>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const websiteRef = useRef<HTMLInputElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const { status: availability, forceTaken } = useUsernameAvailability(
    username,
    seed?.username ?? '',
  );

  // Seed once from the session user — live mode's /users/me carries the
  // private fields (displayName, gender, isAiCreator); the fixture build
  // reads the overlay-merged demo user. Re-edits show the current truth.
  useEffect(() => {
    if (!hydrated || !user || seed) return;
    const storedGender = user.gender ?? 'Prefer not to say';
    const isPreset = (GENDER_OPTIONS as readonly string[]).includes(storedGender);
    setSeed({
      name: user.displayName ?? user.username ?? '',
      username: user.username ?? '',
      pronouns: user.pronouns ?? '',
      bio: user.bio ?? '',
      location: user.location ?? '',
      website: user.website ?? '',
      gender: storedGender,
      isAiCreator: user.isAiCreator === true,
      avatar: user.avatar ?? '',
      coverPhoto: user.coverPhoto ?? '',
    });
    setName(user.displayName ?? user.username ?? '');
    setUsername(user.username ?? '');
    setPronouns(user.pronouns ?? '');
    setBio(user.bio ?? '');
    setLocation(user.location ?? '');
    setWebsite(user.website ?? '');
    setGenderOption(isPreset ? storedGender : 'Custom');
    setCustomGender(isPreset ? '' : storedGender);
    setIsAiCreator(user.isAiCreator === true);
  }, [hydrated, user, seed]);

  // Guest guard — navigation belongs in an effect, never during render.
  useEffect(() => {
    if (isGuest) router.replace('/auth');
  }, [isGuest, router]);

  // ?focus=avatar|cover auto-opens the matching picker (mobile P1-6).
  const autoOpenRef = useRef(false);
  const focusParam = searchParams.get('focus');
  useEffect(() => {
    if (autoOpenRef.current || !seed) return;
    autoOpenRef.current = true;
    if (focusParam === 'avatar') avatarInputRef.current?.click();
    else if (focusParam === 'cover') coverInputRef.current?.click();
  }, [seed, focusParam]);

  const effectiveGender = genderOption === 'Custom' ? customGender.trim() : genderOption;
  const hasChanges =
    seed !== null &&
    (name !== seed.name ||
      username !== seed.username ||
      pronouns !== seed.pronouns ||
      bio !== seed.bio ||
      location !== seed.location ||
      website !== seed.website ||
      effectiveGender !== seed.gender ||
      isAiCreator !== seed.isAiCreator ||
      shop.dirty ||
      media.hasUnsavedMedia);
  const dirty = hasChanges || saving;

  const validateWebsite = useCallback((value: string): boolean => {
    if (!value.trim()) {
      setWebsiteError('');
      return true;
    }
    try {
      const parsed = new URL(
        /^https?:\/\//i.test(value.trim()) ? value.trim() : `https://${value.trim()}`,
      );
      if (
        !['https:', 'http:'].includes(parsed.protocol) ||
        !parsed.hostname.includes('.') ||
        /\s/.test(value.trim())
      ) {
        throw new Error('Invalid URL');
      }
    } catch {
      setWebsiteError('Enter a valid URL (e.g. https://example.com)');
      return false;
    }
    setWebsiteError('');
    return true;
  }, []);

  /** The unsaved-changes guard — intercepts every in-page exit. A save
   *  or in-flight upload warns instead of confirming (mobile parity). */
  const attemptLeave = useCallback(
    (go: () => void) => {
      if (saving || media.isUploading) {
        toast.show('Wait for your profile to finish saving.', 'info');
        return;
      }
      if (hasChanges) {
        pendingNavRef.current = go;
        setDiscardOpen(true);
        return;
      }
      go();
    },
    [saving, media.isUploading, hasChanges, toast],
  );

  // Hard navigation (tab close / reload) — the browser's own confirm.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const confirmDiscard = () => {
    setDiscardOpen(false);
    media.discard('avatar');
    media.discard('cover');
    const go = pendingNavRef.current;
    pendingNavRef.current = null;
    go?.();
  };

  /**
   * Save — uploads first, then the profile patch, then the storefront
   * PUT (only when the shop block changed), then the session re-pull so
   * every self-facing surface re-renders from the wire. Fixture mode
   * skips the network writes and persists the overlay instead.
   */
  const save = async () => {
    if (!seed || !hasChanges || saving || media.isUploading) return;
    const nextNameError = !name.trim() ? 'Enter your name.' : '';
    const nextUsernameError =
      username.trim().length < 3
        ? 'Use at least 3 characters.'
        : availability === 'taken'
          ? 'That username is taken.'
          : '';
    setNameError(nextNameError);
    setUsernameError(nextUsernameError);
    const validWebsite = validateWebsite(website);
    if (nextNameError || nextUsernameError || !validWebsite) {
      (nextNameError ? nameRef : nextUsernameError ? usernameRef : websiteRef).current?.focus();
      return;
    }
    if (genderOption === 'Custom' && !customGender.trim()) {
      setSaveError('Enter your gender or choose Prefer not to say.');
      return;
    }
    setSaving(true);
    setSaveError('');
    try {
      // Pending media uploads first — the asset ids join the profile patch.
      const mediaUpdate = await media.commitMedia();

      const patch: UpdateMyProfileInput = {};
      if (name !== seed.name) patch.displayName = name.trim();
      if (username !== seed.username) patch.username = username.trim();
      if (pronouns !== seed.pronouns) patch.pronouns = pronouns.trim();
      if (bio !== seed.bio) patch.bio = bio;
      if (location !== seed.location) patch.location = location;
      if (website !== seed.website) patch.website = website;
      if (effectiveGender !== seed.gender) patch.gender = effectiveGender;
      if (isAiCreator !== seed.isAiCreator) patch.isAiCreator = isAiCreator;
      if (mediaUpdate.avatarAssetId) patch.avatarAssetId = mediaUpdate.avatarAssetId;
      if (mediaUpdate.coverAssetId) patch.coverAssetId = mediaUpdate.coverAssetId;
      // Staged removals write null — the backend's explicit clear.
      if (media.avatar.removed) patch.avatar = null;
      if (media.cover.removed) patch.coverPhoto = null;

      if (isLive && Object.keys(patch).length > 0) {
        await updateMyProfile(patch);
      }

      // Shop writes last — the storefront is a separate aggregate; the
      // hook reloads + throws an honest stale error on STALE_REVISION.
      if (shop.dirty) {
        await shop.commit();
      }

      media.afterSave();
      if (isLive) {
        await refreshSession();
      } else {
        saveOverlay({
          username: username.trim(),
          displayName: name.trim(),
          avatar:
            media.avatar.preview ??
            (media.avatar.removed ? BLANK_MEDIA : seed.avatar || undefined),
          coverPhoto:
            media.cover.preview ??
            (media.cover.removed ? BLANK_MEDIA : seed.coverPhoto || undefined),
          bio: bio || undefined,
          location: location || undefined,
          website: website || undefined,
          pronouns: pronouns.trim() || undefined,
          gender: effectiveGender,
          isAiCreator,
        });
      }
      toast.show('Profile updated', 'success');
      router.push('/profile');
    } catch (err) {
      const parsed = parseApiError(err, 'Could not save your profile. Try again.');
      if (
        parsed.code === 'USERNAME_TAKEN' ||
        (parsed.status === 409 && username.trim() !== seed.username)
      ) {
        forceTaken();
        setUsernameError('That username is taken.');
        usernameRef.current?.focus();
      } else {
        setSaveError(
          parsed.isNetworkError
            ? 'Save could not be confirmed. Your edits are still here. Reconnect and save again to confirm them.'
            : parsed.message,
        );
      }
    } finally {
      setSaving(false);
    }
  };

  if (isGuest) return null;
  if (!hydrated || !seed) return <EditorSkeleton />;

  const email = isLive ? (accountIdentity?.email ?? null) : FIXTURE_EMAIL;
  // Demo email is never verified — the badge only renders a real field.
  const emailVerified = isLive ? accountIdentity?.emailVerified : undefined;

  const usernameFieldError =
    usernameError || (availability === 'taken' ? 'That username is taken.' : undefined);
  const usernameHint =
    availability === 'checking'
      ? 'Checking availability…'
      : availability === 'available'
        ? 'Username is available.'
        : undefined;
  const bioNearLimit = bio.length >= LIMITS.bio * 0.9;

  return (
    // One focused editing column — flat canvas, hairline sections, the
    // SellField grammar. /profile is the published truth the header
    // action links back to.
    <div className="mx-auto w-full max-w-compact lg:max-w-narrow">
      {/* BackBar grammar — the back target runs the dirty guard instead
          of navigating blind. */}
      <div className="flex items-center justify-between px-2 pt-1 sm:px-4">
        <IconButton name="back" aria-label="Back" onClick={() => attemptLeave(() => router.back())} />
        <button
          type="button"
          onClick={() => attemptLeave(() => router.push('/profile'))}
          className="pressable rounded-md px-2 py-1.5 text-caption font-medium text-text-muted transition-colors hover:text-text-primary"
        >
          View profile
        </button>
      </div>

      <div className="px-4 pb-24 pt-4 sm:px-6">
        <h1 className="text-screen-title text-text-primary">Edit profile</h1>

        <div className="mt-5">
          <MediaSection
            avatar={media.avatar}
            cover={media.cover}
            avatarRemote={seed.avatar}
            coverRemote={seed.coverPhoto}
            disabled={saving}
            avatarInputRef={avatarInputRef}
            coverInputRef={coverInputRef}
            onPickFile={(kind, file) => void media.pick(kind, file)}
            onInvalidFile={(message) => toast.show(message, 'error')}
            onRetry={(kind) => void media.retry(kind)}
            onDiscard={media.discard}
            onRemove={media.markRemoved}
            onUndoRemove={media.clearRemoved}
          />
        </div>

        {saveError ? (
          <div className="mt-4 rounded-md bg-surface-alt px-3.5 py-3">
            <p role="alert" className="text-caption text-danger-text">
              {saveError}
            </p>
          </div>
        ) : null}

        {/* Public profile */}
        <div className="mt-8 border-t border-border-subtle pt-6">
          <h2 className="text-label tracking-label text-text-muted">Public profile</h2>
          <div className="mt-4 grid gap-5 sm:grid-cols-2">
            <SellField
              label="Name"
              id="pf-name"
              required
              done={Boolean(name.trim())}
              error={nameError || undefined}
            >
              <input
                id="pf-name"
                ref={nameRef}
                className={INPUT_CLASS}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameError('');
                }}
                maxLength={LIMITS.name}
                disabled={saving}
                placeholder="Your name"
                autoComplete="name"
              />
            </SellField>
            <SellField
              label="Username"
              id="pf-username"
              error={usernameFieldError}
              hint={usernameFieldError ? undefined : usernameHint}
            >
              <input
                id="pf-username"
                ref={usernameRef}
                className={INPUT_CLASS}
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  setUsernameError('');
                }}
                maxLength={LIMITS.username}
                disabled={saving}
                placeholder="username"
                autoComplete="username"
                autoCapitalize="none"
                inputMode="text"
              />
            </SellField>
            <SellField label="Pronouns" id="pf-pronouns">
              <input
                id="pf-pronouns"
                className={INPUT_CLASS}
                value={pronouns}
                onChange={(e) => setPronouns(e.target.value)}
                maxLength={LIMITS.pronouns}
                disabled={saving}
                placeholder="they/them, she/her, he/him"
                autoCapitalize="none"
              />
            </SellField>
            <SellField label="Location" id="pf-location">
              <input
                id="pf-location"
                className={INPUT_CLASS}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                maxLength={LIMITS.location}
                disabled={saving}
                placeholder="City, Country"
              />
            </SellField>
            <div className="sm:col-span-2">
              <SellField label="Bio" id="pf-bio">
                <div className="relative">
                  <textarea
                    id="pf-bio"
                    className={`${INPUT_CLASS} h-auto resize-none py-2.5 pb-7`}
                    rows={4}
                    maxLength={LIMITS.bio}
                    value={bio}
                    disabled={saving}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Tell people about yourself…"
                  />
                  {/* The mobile counter sits inside the field surface —
                      tabular-nums, danger past 90% of the cap. */}
                  <span
                    className={`pointer-events-none absolute bottom-2 right-3.5 text-meta tabular-nums ${
                      bioNearLimit ? 'text-danger-text' : 'text-text-muted'
                    }`}
                  >
                    {bio.length}/{LIMITS.bio}
                  </span>
                </div>
              </SellField>
            </div>
            <div className="sm:col-span-2 sm:grid sm:grid-cols-2 sm:gap-5">
              <SellField label="Website" id="pf-website" error={websiteError || undefined}>
                <input
                  id="pf-website"
                  ref={websiteRef}
                  className={INPUT_CLASS}
                  value={website}
                  onChange={(e) => {
                    setWebsite(e.target.value);
                    setWebsiteError('');
                  }}
                  onBlur={() => void validateWebsite(website)}
                  maxLength={LIMITS.website}
                  disabled={saving}
                  placeholder="https://"
                  inputMode="url"
                  autoCapitalize="none"
                />
              </SellField>
            </div>
          </div>
        </div>

        {/* Shop — live mode only; fixture mode has no storefront
            aggregate to write. */}
        {isLive ? (
          <div className="mt-8 border-t border-border-subtle pt-6">
            <ShopSection
              status={shop.status}
              fields={shop.fields}
              disabled={saving}
              onChange={shop.set}
              onRetry={shop.reload}
            />
          </div>
        ) : null}

        {/* Creator disclosure */}
        <div className="mt-8 border-t border-border-subtle pt-6">
          <h2 className="text-label tracking-label text-text-muted">
            Creator disclosure
          </h2>
          <div className="flex min-h-11 items-center justify-between gap-4 py-2">
            <div className="min-w-0">
              <p className="text-body font-medium text-text-primary">AI-generated content</p>
              <p className="mt-0.5 text-caption text-text-muted">AI-generated content label</p>
            </div>
            <Switch
              checked={isAiCreator}
              onChange={setIsAiCreator}
              disabled={saving}
              aria-label={`AI-generated content, ${isAiCreator ? 'enabled' : 'disabled'}`}
            />
          </div>
        </div>

        {/* Private details */}
        <div className="mt-8 border-t border-border-subtle pt-6">
          <h2 className="text-label tracking-label text-text-muted">Private details</h2>
          <div className="mt-4 grid gap-5 sm:grid-cols-2">
            <GenderPicker
              id="pf-gender"
              displayValue={genderOption === 'Custom' ? customGender || 'Custom' : genderOption}
              selectedOption={
                (GENDER_OPTIONS as readonly string[]).includes(genderOption)
                  ? genderOption
                  : 'Custom'
              }
              disabled={saving}
              onSelect={(option) => setGenderOption(option)}
            />
            {genderOption === 'Custom' ? (
              <SellField label="Your gender" id="pf-gender-custom">
                <input
                  id="pf-gender-custom"
                  className={INPUT_CLASS}
                  value={customGender}
                  onChange={(e) => setCustomGender(e.target.value)}
                  maxLength={LIMITS.customGender}
                  disabled={saving}
                />
              </SellField>
            ) : null}
          </div>
          {/* Account rows — read-only like mobile; contact edits live
              under settings → Personal info. */}
          <dl className="mt-5 space-y-4">
            <div>
              <dt className="text-caption font-medium text-text-secondary">Email</dt>
              <dd className="mt-1 py-1 text-body text-text-muted">{email ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-caption font-medium text-text-secondary">Email verification</dt>
              <dd className="mt-1 py-1 text-body text-text-muted">
                {emailVerified === true
                  ? 'Verified'
                  : emailVerified === false
                    ? 'Not verified'
                    : 'Not available'}
              </dd>
            </div>
          </dl>
        </div>

        {/* Commit — hairline footer; Save is the only accent and greys
            until there's something to save (mobile header-save parity). */}
        <div className="mt-8 border-t border-border-subtle pt-6">
          <div className="flex gap-2 sm:flex-row-reverse sm:justify-end">
            <Button
              variant="primary"
              className="flex-1 sm:flex-none sm:px-8"
              disabled={!hasChanges || saving || media.isUploading}
              onClick={() => void save()}
            >
              {saving ? 'Saving…' : 'Save'}
            </Button>
            <Button variant="secondary" onClick={() => attemptLeave(() => router.back())}>
              Cancel
            </Button>
          </div>
          <p className="mt-3 text-meta text-text-muted sm:text-right">
            {isLive
              ? 'Changes save to your account and update your profile everywhere.'
              : 'Changes save to this device and update your profile everywhere in this build.'}
          </p>
        </div>
      </div>

      <UnsavedChangesSheet
        open={discardOpen}
        onStay={() => {
          setDiscardOpen(false);
          pendingNavRef.current = null;
        }}
        onDiscard={confirmDiscard}
      />
    </div>
  );
}

export default function EditProfilePage() {
  return (
    // useSearchParams (?focus=) requires a Suspense boundary under the
    // app router's static rendering.
    <Suspense fallback={<EditorSkeleton />}>
      <EditProfileView />
    </Suspense>
  );
}
