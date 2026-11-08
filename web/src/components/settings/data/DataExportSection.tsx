'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useSession } from '@/lib/session/SessionProvider';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import * as usersService from '@/lib/api/services/users';
import { exportRequestIdForOwner, type OwnerScopedExportRequest } from './exportRequestOwner';

const isLive = DATA_MODE === 'live';

const EXPORT_CATEGORIES = isLive
  ? [
      { label: 'Profile & account', sub: 'Identity, addresses, sessions and security records' },
      { label: 'Marketplace', sub: 'Orders, listings, reviews, bids, saved items and follows' },
      { label: 'Money & compliance', sub: 'Wallet ledger, payouts, verification and consent records' },
    ]
  : [
      { label: 'Profile & preferences', sub: 'Session identity, settings and privacy choices' },
      { label: 'Activity', sub: 'Wishlist, saved items, follows, bags and read cursors' },
      { label: 'Creations', sub: 'Outfits, moodboards, saved searches and listing overlays' },
    ];

function buildLocalExport(user: unknown) {
  const stores: Record<string, unknown> = {};
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    if (!key?.startsWith('thryftverse.')) continue;
    const raw = window.localStorage.getItem(key);
    try {
      stores[key] = raw ? JSON.parse(raw) : null;
    } catch {
      stores[key] = raw;
    }
  }
  return {
    app: 'Thryftverse web',
    exportVersion: 1,
    generatedAt: new Date().toISOString(),
    account: user,
    persistedStores: stores,
  };
}

function downloadJson(payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `thryftverse-data-export-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function DataExportSection() {
  const { user, isGuest } = useSession();
  const { show } = useToast();
  const [exporting, setExporting] = useState(false);
  const [asyncRequest, setAsyncRequest] = useState<OwnerScopedExportRequest | null>(null);
  const asyncKey = user?.id ? `thryftverse.export-request:${user.id}` : null;
  useEffect(() => {
    if (!asyncKey || !user?.id) { setAsyncRequest(null); return; }
    const requestId = window.localStorage.getItem(asyncKey);
    setAsyncRequest(requestId ? { ownerId: user.id, requestId } : null);
  }, [asyncKey, user?.id]);
  const asyncRequestId = exportRequestIdForOwner(asyncRequest, user?.id);
  const asyncStatus = useQuery({
    queryKey: ['data-export', user?.id, asyncRequestId],
    enabled: isLive && !!user?.id && !!asyncRequestId,
    queryFn: ({ signal }) => usersService.fetchAsyncMyDataExportStatus(asyncRequestId!, signal),
    refetchInterval: (query) => ['completed', 'expired', 'failed', 'rejected', 'cancelled'].includes(query.state.data?.status ?? '') ? false : 4000,
  });

  const requestQueuedExport = async () => {
    if (!user?.id || isGuest) return;
    setExporting(true);
    try {
      const result = await usersService.requestAsyncMyDataExport();
      setAsyncRequest({ ownerId: user.id, requestId: result.requestId });
      window.localStorage.setItem(`thryftverse.export-request:${user.id}`, result.requestId);
      show('Export request queued. You can leave this page and return to check it.', 'success');
    } catch (e) { show(parseApiError(e).message || 'Could not queue the export', 'error'); }
    finally { setExporting(false); }
  };

  const downloadExport = async () => {
    if (isLive) {
      if (isGuest) {
        show('Sign in to download your account data', 'info');
        return;
      }
      setExporting(true);
      try {
        const result = await usersService.fetchMyDataExport();
        downloadJson(result.export);
        show('Export downloaded as JSON', 'success');
      } catch (e) {
        show(parseApiError(e).message || 'Could not generate the export', 'error');
      } finally {
        setExporting(false);
      }
      return;
    }
    downloadJson(buildLocalExport(user));
    show('Export downloaded as JSON', 'success');
  };

  return (
    <>
      <ul className="divide-y divide-border-subtle">
        {EXPORT_CATEGORIES.map((c) => (
          <li key={c.label} className="px-4 py-3 sm:px-5">
            <p className="text-body text-text-primary">{c.label}</p>
            <p className="text-caption text-text-muted">{c.sub}</p>
          </li>
        ))}
      </ul>
      <div className="px-4 py-4 sm:px-5">
        {isLive ? <div className="mb-4 rounded-md border border-border-subtle p-3">
          <p className="text-body font-medium text-text-primary">Queued export</p>
          {asyncRequestId ? <><p role="status" className="mt-1 text-caption capitalize text-text-secondary">{asyncStatus.data?.status ?? (asyncStatus.isError ? 'Status check failed' : 'Checking status…')}</p>{asyncStatus.data?.expiresAt ? <p className="text-meta text-text-muted">Download link expires {new Date(asyncStatus.data.expiresAt).toLocaleString('en-GB')}.</p> : null}{asyncStatus.data?.downloadUrl && asyncStatus.data.status === 'completed' ? <a className="mt-2 inline-flex min-h-11 items-center text-body font-medium text-commerce-trust underline" href={asyncStatus.data.downloadUrl} target="_blank" rel="noreferrer">Download secure export</a> : null}<div className="mt-2 flex gap-2"><Button variant="outline" size="sm" disabled={asyncStatus.isFetching} onClick={() => void asyncStatus.refetch()}>Check status</Button>{['expired', 'failed', 'rejected', 'cancelled'].includes(asyncStatus.data?.status ?? '') ? <Button variant="outline" size="sm" disabled={exporting} onClick={() => void requestQueuedExport()}>Request a new export</Button> : null}</div></> : <Button variant="outline" size="md" disabled={exporting || isGuest} onClick={() => void requestQueuedExport()}>{exporting ? 'Requesting…' : 'Request background export'}</Button>}
          {asyncStatus.isError ? <p role="alert" className="mt-2 text-caption text-danger-text">Could not check the export status. Use Check status to retry.</p> : null}
        </div> : null}
        <Button
          variant="outline"
          size="md"
          icon="download"
          fullWidth
          disabled={exporting}
          onClick={() => void downloadExport()}
        >
          {exporting ? 'Preparing export…' : 'Download your data'}
        </Button>
        <p className="mt-3 text-caption text-text-muted">
          {isLive
            ? 'The file contains everything the platform holds on your account — assembled server-side, downloaded as JSON.'
            : 'The file contains everything this preview has persisted on this device — readable, portable, generated instantly.'}
        </p>
      </div>
    </>
  );
}
