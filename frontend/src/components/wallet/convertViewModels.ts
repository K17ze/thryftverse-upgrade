export type ConvertStep =
  | 'amount'
  | 'review'
  | 'authenticating'
  | 'executing'
  | 'receipt'
  | 'error';

export interface ConversionResult {
  izeAmount: number;
  fiatAmount: number;
  fiatCurrency: string;
  feeAmount: number;
  feeBps: number;
  principalAmount: number;
  netRedemption: number;
  rateUsed: number;
  /** Server rate-observation time — absent when the stored payload carries
   *  none (recovered receipts); never fabricated client-side. */
  timestamp?: string;
}

// -- Step indicator --
export const CONVERT_STEP_LABELS = ['Amount', 'Review', 'Auth', 'Done'];

export function getConvertActiveStepIndex(step: ConvertStep): number {
  return step === 'amount'
    ? 0
    : step === 'review'
      ? 1
      : step === 'authenticating' || step === 'executing'
        ? 2
        : step === 'receipt' || step === 'error'
          ? 3
          : 0;
}

// -- Quote validity (server contract: conversion.expiresAt) --

/**
 * Milliseconds the quote remains valid from `nowMs`. Parses the ISO
 * `expiresAt` the convert endpoint emits on preview and execution; returns
 * null when the payload carries no usable expiry — surfaces show no
 * countdown rather than an invented validity window.
 */
export function resolveQuoteRemainingMs(
  expiresAt: string | null | undefined,
  nowMs: number,
): number | null {
  if (!expiresAt) return null;
  const expiryMs = new Date(expiresAt).getTime();
  if (!Number.isFinite(expiryMs)) return null;
  return expiryMs - nowMs;
}

/**
 * Format remaining quote validity as a compact countdown. Rounds UP so a
 * quote with 500ms left still reads "0:01" rather than claiming "0:00"
 * while technically alive; past the hour it switches to "H:MM:SS".
 */
export function formatQuoteCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${ss}`;
  }
  return `${minutes}:${ss}`;
}
