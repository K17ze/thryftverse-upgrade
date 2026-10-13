'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ui/Toast';
import { parseApiError } from '@/lib/api/http';
import {
  useFulfilmentCounts,
  useMyStorefront,
  useSaveStorefront,
  useStorefrontFeatured,
  useStorefrontStatusAction,
  StorefrontSaveError,
  isStorefrontOutcomeUnknown,
  type StorefrontStatusAction,
} from '@/lib/hooks/seller-queries';
import { useMyListings } from '@/lib/hooks/queries';
import { MAX_FEATURED } from '@/components/profile/shopRailData';
import { useSession } from '@/lib/session/SessionProvider';
import { getStorefrontStatusCopy } from './StorefrontPrimitives';
import { DATA_MODE } from '@/lib/api/client';

export function useStorefrontWorkflow() {
  const router = useRouter();
  const { user, isGuest, sessionLoading } = useSession();
  const { show } = useToast();
  const counts = useFulfilmentCounts();

  const storefront = useMyStorefront();
  const featured = useStorefrontFeatured(user?.id);
  const listings = useMyListings();
  const save = useSaveStorefront();
  const statusAction = useStorefrontStatusAction();

  const [announcement, setAnnouncement] = useState('');
  const [shipping, setShipping] = useState('');
  const [returnsPolicy, setReturnsPolicy] = useState('');
  const [additional, setAdditional] = useState('');
  const hydrated = useRef<{ ownerId: string; copy: string } | null>(null);
  const [pickedIds, setPickedIds] = useState<string[] | null>(null);
  const [confirmRollback, setConfirmRollback] = useState(false);

  useEffect(() => {
    if (!storefront.data || !user?.id) return;
    const sf = storefront.data;
    const copy = JSON.stringify([sf.announcement ?? '', sf.policies.shipping ?? '', sf.policies.returns ?? '', sf.policies.additional ?? '']);
    const currentCopy = JSON.stringify([announcement, shipping, returnsPolicy, additional]);
    const ownerChanged = hydrated.current?.ownerId !== user.id;
    if (!ownerChanged && hydrated.current?.copy !== currentCopy) return;
    hydrated.current = { ownerId: user.id, copy };
    setAnnouncement(storefront.data.announcement ?? '');
    setShipping(storefront.data.policies.shipping ?? '');
    setReturnsPolicy(storefront.data.policies.returns ?? '');
    setAdditional(storefront.data.policies.additional ?? '');
    if (ownerChanged) setPickedIds(null);
  }, [storefront.data, user?.id, announcement, shipping, returnsPolicy, additional]);

  const savedFeatured = featured.data ?? [];
  const picked = pickedIds ?? savedFeatured;

  const featureable = useMemo(
    () =>
      (listings.data ?? []).filter(
        (l) =>
          !l.isSold &&
          (l.status === 'active' || l.status === undefined),
      ),
    [listings.data],
  );

  const sf = storefront.data ?? null;
  const textDirty =
    sf !== null &&
    (announcement.trim() !== (sf.announcement ?? '') ||
      shipping.trim() !== (sf.policies.shipping ?? '') ||
      returnsPolicy.trim() !== (sf.policies.returns ?? '') ||
      additional.trim() !== (sf.policies.additional ?? ''));
  const featuredDirty =
    pickedIds !== null && pickedIds.join(',') !== savedFeatured.join(',');
  const dirty = textDirty || featuredDirty;
  const [checkingResult, setCheckingResult] = useState(false);
  const busy = save.isPending || statusAction.isPending || checkingResult;
  const saveUnknown = save.error instanceof StorefrontSaveError && save.error.outcomeUnknown;
  const statusUnknown = statusAction.isError && isStorefrontOutcomeUnknown(statusAction.error);
  const outcomeUnknown = saveUnknown || statusUnknown;
  const pinsKnown = featured.isSuccess && featured.data !== null;
  const validSavedPins = savedFeatured.filter((id) => featureable.some((listing) => listing.id === id));
  const canPublish = !dirty && !outcomeUnknown && !storefront.isError &&
    ((pinsKnown && listings.isSuccess && validSavedPins.length > 0) || (sf?.sectionCount ?? 0) > 0);
  const canSave = dirty && !outcomeUnknown && !storefront.isError && (!featuredDirty || pinsKnown);

  const togglePick = (id: string) =>
    setPickedIds((cur) => {
      if (!pinsKnown || busy || outcomeUnknown) return cur;
      const base = cur ?? savedFeatured;
      if (base.includes(id)) return base.filter((x) => x !== id);
      return base.length >= MAX_FEATURED ? base : [...base, id];
    });

  const onSave = () => {
    if (!canSave || busy) return;
    save.mutate(
      {
        announcement: announcement.trim() || null,
        policies: {
          shipping: shipping.trim() || null,
          returns: returnsPolicy.trim() || null,
          additional: additional.trim() || null,
        },
        featuredIds: featuredDirty ? picked : null,
        saveCopy: textDirty,
      },
      {
        onSuccess: (next) => {
          if (!user?.id || hydrated.current?.ownerId !== user.id) return;
          const values = [next.announcement ?? '', next.policies.shipping ?? '', next.policies.returns ?? '', next.policies.additional ?? ''];
          hydrated.current = { ownerId: user.id, copy: JSON.stringify(values) };
          setAnnouncement(values[0]);
          setShipping(values[1]);
          setReturnsPolicy(values[2]);
          setAdditional(values[3]);
          setPickedIds(null);
          show(DATA_MODE === 'live' ? 'Storefront changes saved' : 'Demo changes saved on this device', 'success');
        },
        onError: (err) => {
          const source = err instanceof StorefrontSaveError ? err.originalError : err;
          const parsed = parseApiError(source, 'Could not save your storefront');
          if (parsed.code === 'STALE_REVISION') {
            void storefront.refetch();
            show(
              'Your storefront changed elsewhere. Saved details refreshed; your edits are kept for review.',
              'error',
            );
          } else {
            show(err instanceof StorefrontSaveError ? err.message : parsed.message, 'error');
          }
        },
      },
    );
  };

  const runStatus = (action: StorefrontStatusAction) => {
    if (busy || outcomeUnknown || (action === 'publish' && !canPublish)) return;
    statusAction.mutate(action, {
      onSuccess: () => {
        if (hydrated.current?.ownerId !== user?.id) return;
        show(
          DATA_MODE !== 'live'
            ? `Demo shop ${action === 'publish' ? 'published' : action === 'pause' ? 'paused' : 'reverted to draft'} on this device`
            : action === 'publish'
            ? 'Your shop is live'
            : action === 'pause'
              ? 'Shop paused — hidden from buyers'
              : 'Shop reverted to draft',
          'success',
        );
      },
      onError: (err) => {
        const code =
          parseApiError(err).code ??
          (err instanceof Error ? err.message : null);
        if (code === 'EMPTY_STOREFRONT') {
          show('Pin at least one item to publish — an empty shop can’t go live', 'error');
        } else if (code === 'NOT_PUBLISHED') {
          show('Only a live shop can be paused or reverted', 'error');
        } else if (code === 'STALE_REVISION') {
          void storefront.refetch();
          show('Your storefront changed elsewhere. Refresh and review the saved version.', 'error');
        } else if (isStorefrontOutcomeUnknown(err)) {
          show('Publication result is unconfirmed. Check the result before trying again.', 'error');
        } else {
          show(parseApiError(err, 'Could not update the storefront').message, 'error');
        }
      },
    });
  };

  const checkResult = async () => {
    setCheckingResult(true);
    try {
      const ownerResult = await storefront.refetch();
      if (ownerResult.isError) {
        show('Could not check your saved shop. Reconnect and try again.', 'error');
        return;
      }
      const pinResult = DATA_MODE === 'live'
        ? { isError: ownerResult.isError, data: ownerResult.data?.featuredIds ?? null }
        : await featured.refetch();
      if (save.error instanceof StorefrontSaveError && save.error.stage === 'pins' &&
        (pinResult.isError || pinResult.data === null)) {
        show('Saved copy checked. Featured items remain unconfirmed. Check the saved result again before retrying.', 'error');
        return;
      }
      save.reset();
      statusAction.reset();
      show('Saved result checked. Review your edits before trying again.', 'success');
    } finally {
      setCheckingResult(false);
    }
  };

  const status = sf?.status ?? 'draft';
  const statusCopy = getStorefrontStatusCopy(status);

  return {
    router,
    user,
    isGuest,
    sessionLoading,
    counts,
    storefront,
    featured,
    listings,
    save,
    statusAction,
    sf,
    announcement,
    setAnnouncement,
    shipping,
    setShipping,
    returnsPolicy,
    setReturnsPolicy,
    additional,
    setAdditional,
    picked,
    featureable,
    dirty,
    busy,
    canPublish,
    canSave,
    pinsKnown,
    outcomeUnknown,
    checkingResult,
    checkResult,
    togglePick,
    onSave,
    runStatus,
    status,
    statusCopy,
    confirmRollback,
    setConfirmRollback,
  };
}
