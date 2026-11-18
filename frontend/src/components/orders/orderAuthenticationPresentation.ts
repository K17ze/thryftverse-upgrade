import type { OrderAuthentication } from '../../services/commerceApi';
import { resolveOrderAuthenticationPresentation } from '../../../../packages/domain/orderAuthenticationPresentation';
import type { AuthenticationIconId } from '../../../../packages/domain/orderAuthenticationPresentation';

export type AuthenticationTone = 'muted' | 'info' | 'success' | 'danger';

export interface AuthenticationPresentation {
  /** Short status line, e.g. "Verification in progress". */
  label: string;
  /** One honest sentence about where the check stands — no fabricated SLAs
   *  or review timelines (the backend exposes none). */
  detail: string;
  tone: AuthenticationTone;
  icon:
    | 'protection'
    | 'verified'
    | 'alert-circle-outline'
    | 'help-circle-outline'
    | 'close-circle-outline';
}

/**
 * The domain core emits semantic icon ids; this table is the app's glyph
 * vocabulary for them. The status → copy decision itself lives in
 * packages/domain/orderAuthenticationPresentation, shared with the web
 * client so the two platforms can never describe the same pipeline state
 * differently.
 */
const ICON_MAP: Record<AuthenticationIconId, AuthenticationPresentation['icon']> = {
  shield: 'protection',
  shieldCheck: 'verified',
  alert: 'alert-circle-outline',
  help: 'help-circle-outline',
  closeCircle: 'close-circle-outline',
};

/**
 * Maps the backend pipeline status to display copy. Every state the API can
 * return has an honest rendering — 'request_pending' (durable flag set,
 * pipeline record absent) is never dressed up as an in-flight check.
 */
export function orderAuthenticationPresentation(
  authentication: OrderAuthentication | null | undefined,
  verificationRequested: boolean
): AuthenticationPresentation | null {
  const core = resolveOrderAuthenticationPresentation({
    status: authentication?.status ?? null,
    verificationRequested,
    badge: authentication?.request?.badge ?? null,
  });
  if (core == null) return null;
  return { ...core, icon: ICON_MAP[core.icon] };
}
