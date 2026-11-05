'use client';

import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/components/ui/Toast';
import { SessionProvider } from '@/lib/session/SessionProvider';
import { SignupWallProvider } from '@/components/auth/SignupWall';
import { applyFocusRefetchDefaults } from '@/lib/queryFamilies';
import { StoreQueryBridges } from '@/lib/queryBridges';
import { initWebVitals } from '@/lib/vitals';
import {installFixturePersistence} from '@/lib/fixturePersistence';
import {DATA_MODE} from '@/lib/api/client';
import {FixturePersistenceNotice} from '@/components/layout/FixturePersistenceNotice';

// Theme resolution moved to a pre-paint inline script in layout.tsx —
// a useEffect-based resolve flashes the SSR dark theme on light-OS visits.

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => {
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          staleTime: 30_000,
          retry: 1,
          refetchOnWindowFocus: false,
        },
      },
    });
    // Measured posture: the global default stays off, but the entity
    // families a cross-surface mutation rewrites (listings/feed/search,
    // orders, inbox, co-own, wallet) re-read on window focus — still
    // stale-gated, so a fresh query never refetches.
    applyFocusRefetchDefaults(client);
    if(DATA_MODE==='fixture')installFixturePersistence(client);
    return client;
  });

  // Mount-once platform plumbing: the vitals reporters.
  useEffect(() => {
    initWebVitals();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Store→query propagation for persisted stores (follows) that
          can't reach the client themselves. */}
      <StoreQueryBridges />
      <SessionProvider>
        <ToastProvider>
          {/* The soft signup wall — one sheet, one gate, app-wide. */}
          <SignupWallProvider>{DATA_MODE==='fixture'&&<FixturePersistenceNotice/>}{children}</SignupWallProvider>
        </ToastProvider>
      </SessionProvider>
    </QueryClientProvider>
  );
}
