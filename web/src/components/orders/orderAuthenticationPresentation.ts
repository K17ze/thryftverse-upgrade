/**
 * orderAuthenticationPresentation — maps the backend pipeline status to
 * display copy. The status → {label, detail, tone, icon} decision lives in
 * packages/domain/orderAuthenticationPresentation, shared with the native
 * app so both platforms describe the same verification state identically;
 * this file only maps the semantic icon id to the web glyph vocabulary.
 */

import type { OrderAuthentication } from '@/lib/contracts/domain';
import type { AppIconName } from '@/components/ui/Icon';
import { resolveOrderAuthenticationPresentation } from '../../../../../packages/domain/orderAuthenticationPresentation';
import type { AuthenticationIconId } from '../../../../../packages/domain/orderAuthenticationPresentation';

export type AuthenticationTone = 'muted' | 'info' | 'success' | 'danger';

export interface AuthenticationPresentation {
  /** Short status line, e.g. "Verification in progress". */
  label: string;
  /** One honest sentence about where the check stands. */
  detail: string;
  tone: AuthenticationTone;
  icon: AppIconName;
}

/** The semantic icon ids are already this client's glyph names. */
const ICON_MAP: Record<AuthenticationIconId, AppIconName> = {
  shield: 'shield',
  shieldCheck: 'shieldCheck',
  alert: 'alert',
  help: 'help',
  closeCircle: 'closeCircle',
};

export function orderAuthenticationPresentation(
  authentication: OrderAuthentication | null | undefined,
  verificationRequested: boolean,
): AuthenticationPresentation | null {
  const core = resolveOrderAuthenticationPresentation({
    status: authentication?.status ?? null,
    verificationRequested,
    badge: authentication?.badge ?? null,
  });
  if (core == null) return null;
  return { ...core, icon: ICON_MAP[core.icon] };
}
