'use client';

/**
 * useStorefrontFields — the Shop section of /profile/edit, a port of the
 * mobile EditProfileScreen's shop block: seller-authored announcement +
 * policies persisted through GET/PUT /storefronts/me.
 *
 *  - Live only. Fields stay disabled until the owner's storefront loads —
 *    a failed fetch can never overwrite existing copy with blanks.
 *  - commit() sends the WHOLE policies bag under If-Match; a 409
 *    STALE_REVISION reloads the draft and asks the member to re-save
 *    rather than clobbering someone else's edit.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import { fetchMyStorefront, updateMyStorefront } from '@/lib/api/services/storefront';

export interface StorefrontFieldValues {
  announcement: string;
  shipping: string;
  returns: string;
  additional: string;
}

export type StorefrontStatus = 'idle' | 'loading' | 'loaded' | 'error';

const EMPTY_FIELDS: StorefrontFieldValues = {
  announcement: '',
  shipping: '',
  returns: '',
  additional: '',
};

export function useStorefrontFields(enabled: boolean) {
  const isLive = DATA_MODE === 'live';
  const [status, setStatus] = useState<StorefrontStatus>(isLive && enabled ? 'loading' : 'idle');
  const [fields, setFields] = useState<StorefrontFieldValues>(EMPTY_FIELDS);
  const initialRef = useRef<StorefrontFieldValues | null>(null);
  const revisionRef = useRef<number | null>(null);

  const load = useCallback(() => {
    if (!isLive || !enabled) return;
    let cancelled = false;
    setStatus('loading');
    fetchMyStorefront()
      .then((sf) => {
        if (cancelled) return;
        const initial: StorefrontFieldValues = {
          announcement: sf.announcement ?? '',
          shipping: sf.policies?.shipping ?? '',
          returns: sf.policies?.returns ?? '',
          additional: sf.policies?.additional ?? '',
        };
        initialRef.current = initial;
        revisionRef.current = sf.revision;
        setFields(initial);
        setStatus('loaded');
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [isLive, enabled]);

  useEffect(() => load(), [load]);

  const set = useCallback((key: keyof StorefrontFieldValues, value: string) => {
    setFields((prev) => ({ ...prev, [key]: value }));
  }, []);

  const dirty =
    status === 'loaded' &&
    initialRef.current !== null &&
    (fields.announcement !== initialRef.current.announcement ||
      fields.shipping !== initialRef.current.shipping ||
      fields.returns !== initialRef.current.returns ||
      fields.additional !== initialRef.current.additional);

  /**
   * PUT the changed bag. Throws on failure — on STALE_REVISION the hook
   * first reloads the fresh draft so the retry edits real data, then
   * throws an honest "reloaded, save again" error for the caller's save
   * block.
   */
  const commit = useCallback(async (): Promise<void> => {
    try {
      const updated = await updateMyStorefront(
        {
          announcement: fields.announcement.trim() || null,
          policies: {
            shipping: fields.shipping.trim() || null,
            returns: fields.returns.trim() || null,
            additional: fields.additional.trim() || null,
          },
        },
        { ifMatchRevision: revisionRef.current ?? undefined },
      );
      initialRef.current = { ...fields };
      revisionRef.current = updated.revision;
    } catch (err) {
      const parsed = parseApiError(err, 'Your shop details could not be saved');
      if (parsed.status === 409 && parsed.code === 'STALE_REVISION') {
        // Another session wrote first — reload the fresh draft and ask
        // the member to re-save instead of silently clobbering it.
        try {
          const fresh = await fetchMyStorefront();
          const next: StorefrontFieldValues = {
            announcement: fresh.announcement ?? '',
            shipping: fresh.policies?.shipping ?? '',
            returns: fresh.policies?.returns ?? '',
            additional: fresh.policies?.additional ?? '',
          };
          initialRef.current = next;
          revisionRef.current = fresh.revision;
          setFields(next);
        } catch {
          // Reload failed too — the honest save error below still stands.
        }
        throw new Error('Your shop details changed elsewhere — reloaded the latest. Save again to retry.');
      }
      throw err;
    }
  }, [fields]);

  return { status, fields, set, dirty, reload: load, commit };
}
