'use client';

import Link from 'next/link';
import { LiveView } from '@/components/live/LiveView';
import { Icon } from '@/components/ui/Icon';
import { useSession } from '@/lib/session/SessionProvider';

export default function LivePage() {
  const { isGuest } = useSession();
  return (
    <div className="mx-auto w-full max-w-shell px-4 pt-5 sm:px-6 md:pt-7">
      <h1 className="sr-only">Live shopping</h1>
      {!isGuest ? (
        <div className="mb-4 flex justify-end">
          {/* A pure destination, so a real link — Button has no anchor
              mode. The classes wear the Button outline grammar (hairline
              stroke, sm rung) rather than a filled chip. */}
          <Link
            href="/live/create"
            className="pressable inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3.5 text-caption font-semibold text-text-primary hover:border-text-muted"
          >
            <Icon name="videocam" size={16} />
            Go live
          </Link>
        </div>
      ) : null}
      <LiveView />
    </div>
  );
}
