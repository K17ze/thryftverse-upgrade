/**
 * /live/[id] — session deep link. Mobile's deep-link table maps
 * `live/:sessionId` to LiveStreamViewer and push/notification links carry
 * the same `thryftverse.com/live/<id>` shape, but web's viewer is the
 * ?watch=<id> overlay on the /live hub (LiveView.tsx) — there is no
 * standalone session route. Redirect there so shared/pushed session URLs
 * land on the show surface instead of not-found.tsx.
 *
 * Temporary redirect, not permanent: a session id is ephemeral state —
 * the same URL must keep resolving to whatever /live?watch= renders.
 * Static siblings (/live/create) and /live/[id]/replay are unaffected:
 * Next prefers static segments over this dynamic one, and this page only
 * claims the bare /live/<id> path.
 */

import { redirect } from 'next/navigation';

interface LiveSessionRedirectProps {
  params: Promise<{ id: string }>;
}

export default async function LiveSessionRedirectPage({
  params,
}: LiveSessionRedirectProps) {
  const { id } = await params;
  redirect(`/live?watch=${encodeURIComponent(id)}`);
}
