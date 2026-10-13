'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { IconButton } from '@/components/ui/IconButton';
import { useToast } from '@/components/ui/Toast';
import { useSession } from '@/lib/session/SessionProvider';
import { useHydrated } from '@/lib/store/useStore';
import { useProfileEdit } from '@/lib/store/profileEdit';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import { updateMyProfile, type UpdateMyProfileInput } from '@/lib/api/services/users';
import { GENDER_OPTIONS } from '@/components/profile/edit/GenderPicker';
import { CreatorDisclosureSection } from '@/components/profile/edit/CreatorDisclosureSection';
import { EditProfileSkeleton } from '@/components/profile/edit/EditProfileSkeleton';
import { MediaSection } from '@/components/profile/edit/MediaSection';
import { PrivateDetailsSection } from '@/components/profile/edit/PrivateDetailsSection';
import {
  ProfileFieldsSection,
  websiteUrlError,
  type ProfileFieldValues,
} from '@/components/profile/edit/ProfileFieldsSection';
import { SaveFooter } from '@/components/profile/edit/SaveFooter';
import { ShopSection } from '@/components/profile/edit/ShopSection';
import { UnsavedChangesSheet } from '@/components/profile/edit/UnsavedChangesSheet';
import { useEditProfileMedia } from '@/components/profile/edit/useEditProfileMedia';
import { useStorefrontFields } from '@/components/profile/edit/useStorefrontFields';
import { useUnsavedChangesGuard } from '@/components/profile/edit/useUnsavedChangesGuard';
import { useUsernameAvailability } from '@/components/profile/edit/useUsernameAvailability';

/**
 * /profile/edit — the web port of the native EditProfileScreen. The page
 * is the orchestrator: it owns the field state, the unsaved-changes
 * guard and the save pipeline; rendering lives in the edit/ sections.
 *
 * Save order (mobile parity): media uploads → PATCH /users/me →
 * storefront PUT (only when the shop block is dirty) → session refresh.
 * Live mode writes through the verified-asset path (avatarAssetId /
 * coverAssetId); fixture mode persists an overlay the session merges
 * onto the demo user, so edits land on /profile and the header avatar.
 */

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
  const [fields, setFields] = useState<ProfileFieldValues>({
    name: '',
    username: '',
    pronouns: '',
    location: '',
    bio: '',
    website: '',
  });
  const [genderOption, setGenderOption] = useState<string>('Prefer not to say');
  const [customGender, setCustomGender] = useState('');
  const [isAiCreator, setIsAiCreator] = useState(false);

  const [saving, setSaving] = useState(false);
  const [nameError, setNameError] = useState('');
  const [usernameError, setUsernameError] = useState('');
  const [websiteError, setWebsiteError] = useState('');
  const [saveError, setSaveError] = useState('');

  const nameRef = useRef<HTMLInputElement>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const websiteRef = useRef<HTMLInputElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const { status: availability, forceTaken } = useUsernameAvailability(
    fields.username,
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
    setFields({
      name: user.displayName ?? user.username ?? '',
      username: user.username ?? '',
      pronouns: user.pronouns ?? '',
      location: user.location ?? '',
      bio: user.bio ?? '',
      website: user.website ?? '',
    });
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
    (fields.name !== seed.name ||
      fields.username !== seed.username ||
      fields.pronouns !== seed.pronouns ||
      fields.bio !== seed.bio ||
      fields.location !== seed.location ||
      fields.website !== seed.website ||
      effectiveGender !== seed.gender ||
      isAiCreator !== seed.isAiCreator ||
      shop.dirty ||
      media.hasUnsavedMedia);

  /** Field edit — the sections emit (key, value); typing clears the
   *  field's own error and save() re-runs every check. */
  const setField = (key: keyof ProfileFieldValues, value: string) => {
    setFields((f) => ({ ...f, [key]: value }));
    if (key === 'name') setNameError('');
    if (key === 'username') setUsernameError('');
    if (key === 'website') setWebsiteError('');
  };

  const validateWebsite = useCallback((value: string): boolean => {
    const error = websiteUrlError(value);
    setWebsiteError(error);
    return !error;
  }, []);

  // The unsaved-changes guard — discarding rolls back the staged media.
  const { attemptLeave, sheetProps: discardSheetProps } =
    useUnsavedChangesGuard({
      saving,
      uploading: media.isUploading,
      hasChanges,
      onDiscard: () => {
        media.discard('avatar');
        media.discard('cover');
      },
    });

  /**
   * Save — uploads first, then the profile patch, then the storefront
   * PUT (only when the shop block changed), then the session re-pull so
   * every self-facing surface re-renders from the wire. Fixture mode
   * skips the network writes and persists the overlay instead.
   */
  const save = async () => {
    if (!seed || !hasChanges || saving || media.isUploading) return;
    const nextNameError = !fields.name.trim() ? 'Enter your name.' : '';
    const nextUsernameError =
      fields.username.trim().length < 3
        ? 'Use at least 3 characters.'
        : availability === 'taken'
          ? 'That username is taken.'
          : '';
    setNameError(nextNameError);
    setUsernameError(nextUsernameError);
    const validWebsite = validateWebsite(fields.website);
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
      if (fields.name !== seed.name) patch.displayName = fields.name.trim();
      if (fields.username !== seed.username) patch.username = fields.username.trim();
      if (fields.pronouns !== seed.pronouns) patch.pronouns = fields.pronouns.trim();
      if (fields.bio !== seed.bio) patch.bio = fields.bio;
      if (fields.location !== seed.location) patch.location = fields.location;
      if (fields.website !== seed.website) patch.website = fields.website;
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
          username: fields.username.trim(),
          displayName: fields.name.trim(),
          avatar:
            media.avatar.preview ??
            (media.avatar.removed ? BLANK_MEDIA : seed.avatar || undefined),
          coverPhoto:
            media.cover.preview ??
            (media.cover.removed ? BLANK_MEDIA : seed.coverPhoto || undefined),
          bio: fields.bio || undefined,
          location: fields.location || undefined,
          website: fields.website || undefined,
          pronouns: fields.pronouns.trim() || undefined,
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
        (parsed.status === 409 && fields.username.trim() !== seed.username)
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
  if (!hydrated || !seed) return <EditProfileSkeleton />;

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
          <ProfileFieldsSection
            values={fields}
            errors={{
              name: nameError || undefined,
              username: usernameFieldError,
              website: websiteError || undefined,
            }}
            usernameHint={usernameHint}
            disabled={saving}
            inputRefs={{
              name: nameRef,
              username: usernameRef,
              website: websiteRef,
            }}
            onChange={setField}
            onWebsiteBlur={() => void validateWebsite(fields.website)}
          />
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
          <CreatorDisclosureSection
            checked={isAiCreator}
            disabled={saving}
            onChange={setIsAiCreator}
          />
        </div>

        {/* Private details */}
        <div className="mt-8 border-t border-border-subtle pt-6">
          <PrivateDetailsSection
            genderOption={genderOption}
            customGender={customGender}
            email={email}
            emailVerified={emailVerified}
            disabled={saving}
            onGenderSelect={setGenderOption}
            onCustomGenderChange={setCustomGender}
          />
        </div>

        {/* Commit — hairline footer; Save is the only accent and greys
            until there's something to save (mobile header-save parity). */}
        <div className="mt-8 border-t border-border-subtle pt-6">
          <SaveFooter
            disabled={!hasChanges || saving || media.isUploading}
            saving={saving}
            isLive={isLive}
            onSave={() => void save()}
            onCancel={() => attemptLeave(() => router.back())}
          />
        </div>
      </div>

      <UnsavedChangesSheet {...discardSheetProps} />
    </div>
  );
}

export default function EditProfilePage() {
  return (
    // useSearchParams (?focus=) requires a Suspense boundary under the
    // app router's static rendering.
    <Suspense fallback={<EditProfileSkeleton />}>
      <EditProfileView />
    </Suspense>
  );
}
