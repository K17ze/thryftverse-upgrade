export type AuthenticationTone = 'muted' | 'info' | 'success' | 'danger';

/** Semantic icon ids — each client maps these to its own glyph vocabulary
 *  (the app draws Ionicons names, the web client its AppIconName set). */
export type AuthenticationIconId = 'shield' | 'shieldCheck' | 'alert' | 'help' | 'closeCircle';

export interface AuthenticationBadgeRef {
  type: string;
  method: string;
  certificateId: string;
}

export interface OrderAuthenticationPresentationCore {
  label: string;
  detail: string;
  tone: AuthenticationTone;
  icon: AuthenticationIconId;
}

export declare const BADGE_METHOD_LABEL: Readonly<Record<string, string>>;

export declare function resolveOrderAuthenticationPresentation(args: {
  status?: string | null;
  verificationRequested?: boolean;
  badge?: AuthenticationBadgeRef | null;
}): OrderAuthenticationPresentationCore | null;
