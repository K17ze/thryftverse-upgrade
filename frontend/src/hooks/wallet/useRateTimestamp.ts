import React from 'react';

import {
  formatQuoteCountdown,
  resolveQuoteRemainingMs } from '../../components/wallet/convertViewModels';
import { formatDeadlineDateTime } from '../../utils/dateFormat';

/**
 * useRateTimestamp — the "rate as of" label and quote validity countdown
 * for the convert flow.
 *
 * The convert preview/execution payload now carries a real validity
 * contract — `conversion.observedAt`, `expiresAt`, `validForSeconds` — so
 * the countdown renders only from server truth: when `expiresAt` is absent
 * (older payloads) no countdown appears, and when it lapses the caller is
 * told (`isQuoteExpired`) so a fresh quote can be fetched instead of
 * letting the user read a stale rate. The previous implementation invented
 * a 30-minute validity window the payload never supplied.
 */
export function useRateTimestamp(
  rateUpdatedAt: number,
  quote?: { observedAt?: string | null; expiresAt?: string | null } | null
) {
  const hasExpiry = Boolean(quote?.expiresAt);
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  React.useEffect(() => {
    // The countdown only ticks while a server-issued expiry exists —
    // without it the label is a static observation timestamp.
    if (!hasExpiry) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [hasExpiry]);

  const rateTimestampLabel = React.useMemo(() => {
    // Prefer the quote's own observedAt — it is the observation this
    // disclosure is about. The context rate timestamp stays as the
    // fallback for payloads minted before the field existed.
    const observedAtMs = quote?.observedAt
      ? new Date(quote.observedAt).getTime()
      : NaN;
    const source = Number.isFinite(observedAtMs) ? observedAtMs : rateUpdatedAt;
    if (!source) return null;
    const date = new Date(source);
    if (!Number.isFinite(date.getTime())) return null;
    // "21 Oct, 19:04" in the language the reader is reading. This label sat inside a hard-coded en-GB
    // format while the convert flow's own exchange screen (WalletExchangeScreen) rendered the same kind of
    // observation timestamp through the reader's locale — two surfaces of one flow describing the same
    // server-issued `observedAt` in two different ways.
    return formatDeadlineDateTime(date);
  }, [rateUpdatedAt, quote?.observedAt]);

  const remainingMs = hasExpiry
    ? resolveQuoteRemainingMs(quote?.expiresAt, nowMs)
    : null;
  const quoteCountdownLabel =
    remainingMs !== null && remainingMs > 0
      ? formatQuoteCountdown(remainingMs)
      : null;
  const isQuoteExpired = remainingMs !== null && remainingMs <= 0;

  return { rateTimestampLabel, quoteCountdownLabel, isQuoteExpired };
}
