/**
 * auctionTiming — the honest close-policy read for auction surfaces.
 *
 * The detail serve emits a per-auction `antiSniping` config and an
 * `extensionCount` (backend/api/src/index.ts:39114–39122) which the
 * mapper carries onto `AuctionMarketItem`; the board list does not emit
 * them, so board rows fall back to the contract's platform defaults —
 * which are real, not invented: the create route defaults anti-sniping
 * on (index.ts:37414) and the fixture runtime genuinely extends endsAt
 * on a late bid (auction-queries.ts runtimeEnds).
 */

import {
  ANTI_SNIPING_EXTENSION_MS,
  ANTI_SNIPING_MAX_EXTENSIONS,
  ANTI_SNIPING_WINDOW_MS,
  type AuctionMarketItem,
} from '@/lib/contracts/auction';

export interface AuctionClosePolicy {
  /** 'extends' — the server says late bids push the close out;
   *  'fixed' — the server says the close is hard (the sudden-death rule:
   *  no extension, ever); 'default' — the wire carried no config, so the
   *  platform default applies (fixture runtime honours it; the create
   *  route defaults it on). */
  mode: 'extends' | 'fixed' | 'default';
  /** Window before the close inside which a bid extends it. */
  windowMs: number;
  /** The step each extension adds. */
  extensionMs: number;
  /** Extensions already applied — null when the wire didn't report it. */
  extensionsUsed: number | null;
  /** Server cap on extensions — the per-auction wire value when
   *  reported, else the platform default (create-route `default(10)`,
   *  fixture-enforced). 0 under a fixed close. */
  maxExtensions: number | null;
}

export function resolveClosePolicy(auction: AuctionMarketItem): AuctionClosePolicy {
  const wire = auction.antiSniping;
  const usedRaw = auction.extensionCount;
  const extensionsUsed = typeof usedRaw === 'number' ? usedRaw : null;

  if (wire != null && wire.enabled === false) {
    return {
      mode: 'fixed',
      windowMs: 0,
      extensionMs: 0,
      extensionsUsed,
      maxExtensions: 0,
    };
  }

  const windowMs =
    typeof wire?.windowSeconds === 'number' && wire.windowSeconds > 0
      ? wire.windowSeconds * 1000
      : ANTI_SNIPING_WINDOW_MS;
  const extensionMs =
    typeof wire?.extensionSeconds === 'number' && wire.extensionSeconds > 0
      ? wire.extensionSeconds * 1000
      : ANTI_SNIPING_EXTENSION_MS;
  // An unreported cap resolves to the platform default, not "unknown" —
  // the create route writes maxExtensions 10 and the fixture runtime
  // enforces the same number, so an absent field means 10, not "no cap".
  const maxExtensions =
    typeof wire?.maxExtensions === 'number'
      ? wire.maxExtensions
      : ANTI_SNIPING_MAX_EXTENSIONS;

  return {
    mode: wire != null ? 'extends' : 'default',
    windowMs,
    extensionMs,
    extensionsUsed,
    maxExtensions,
  };
}

/** Extensions are spent — the cap is known and reached. False when the
 *  cap or count is unreported (never claim exhaustion on a guess). */
export function extensionsExhausted(policy: AuctionClosePolicy): boolean {
  return (
    policy.mode !== 'fixed' &&
    policy.maxExtensions != null &&
    policy.extensionsUsed != null &&
    policy.extensionsUsed >= policy.maxExtensions
  );
}

/** Would a bid landing `msToEnd` before the close push the end out?
 *  Mirrors the server predicate (index.ts:38115–38131): anti-sniping on,
 *  inside the window, cap not reached. 'fixed' and exhausted runs never
 *  extend — the copy that calls this must never promise what the server
 *  won't do. */
export function bidExtendsClose(auction: AuctionMarketItem, msToEnd: number): boolean {
  const policy = resolveClosePolicy(auction);
  if (policy.mode === 'fixed' || msToEnd <= 0 || msToEnd > policy.windowMs) {
    return false;
  }
  return !extensionsExhausted(policy);
}

/** "2m" / "30s" / "1m 30s" — the step phrasing for close-policy copy. */
export function formatExtensionStep(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
}

/** "2 minutes" / "30 seconds" — the window phrasing for sentence copy. */
export function formatWindowWords(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds % 60 === 0) {
    const m = seconds / 60;
    return m === 1 ? 'minute' : `${m} minutes`;
  }
  if (seconds < 60) return `${seconds} seconds`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}m ${rest}s`;
}

/**
 * The one meta line under the detail clock — per-auction truth when the
 * wire carries the config, the platform default otherwise. A 'fixed'
 * close states the sudden-death rule outright (Whatnot's 💀 grammar as
 * plain copy — the icon set has no marker for it); an exhausted cap says
 * so rather than promising an extension that won't come.
 */
export function closePolicyCopy(auction: AuctionMarketItem): string {
  const policy = resolveClosePolicy(auction);
  if (policy.mode === 'fixed') {
    return 'Ends exactly on time — bids can’t extend the close.';
  }
  if (extensionsExhausted(policy)) {
    return 'The extension limit is reached — this auction ends on time.';
  }
  const base = `Bids in the last ${formatWindowWords(policy.windowMs)} extend the close by ${formatExtensionStep(policy.extensionMs)}.`;
  // Extension budget in used/max form when both are known — the same
  // "ext 2/5" grammar the lot dock publishes.
  if (policy.extensionsUsed != null && policy.extensionsUsed > 0) {
    return policy.maxExtensions != null
      ? `${base} Extended ${policy.extensionsUsed}/${policy.maxExtensions} so far.`
      : `${base} Extended ${policy.extensionsUsed}× so far.`;
  }
  return base;
}
