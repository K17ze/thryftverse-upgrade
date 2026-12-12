/**
 * Whether a surface may state a lot's reserve posture, and under which catalogue entry.
 * See packages/domain/auctionReservePosture.js.
 */

export type AuctionReservePosture = 'not_set' | 'met' | 'not_met';

export declare const AUCTION_RESERVE_POSTURES: Readonly<Record<AuctionReservePosture, AuctionReservePosture>>;

/** Postures a row is allowed to state, keyed by posture. Absence is the answer "state nothing". */
export declare const AUCTION_RESERVE_POSTURE_LABEL_KEYS: Readonly<Partial<Record<AuctionReservePosture, string>>>;

export interface ReservePosturePresentation {
  /** Copy key relative to the auction namespace; the entry the app already resolves for this claim. */
  readonly labelKey: string;
}

/**
 * `reserveStatus` is the wire's posture and `lifecycle` the row's resolved lifecycle: both are taken
 * from the row the surface is already rendering, and an unreadable value on either states nothing.
 */
export declare function resolveReservePosturePresentation(input: {
  reserveStatus: unknown;
  lifecycle: unknown;
}): ReservePosturePresentation | null;
