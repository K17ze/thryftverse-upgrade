export type ProtectionSide = 'buy' | 'sell';
export type ProtectionReferenceSource = 'best_ask' | 'best_bid' | 'asset_reference' | 'none';
export type ProtectionReferenceInput = {
  side: ProtectionSide;
  bestBidGbp?: number | null;
  bestAskGbp?: number | null;
  assetReferenceGbp?: number | null;
};
export type ProtectionReference = { referenceGbp: number | null; source: ProtectionReferenceSource };
export type ProtectionBound = { boundGbp: number | null; referenceGbp: number | null; bandRate: number };
export type ProtectionPrice = ProtectionBound & { source: ProtectionReferenceSource };
export type ProtectionCapCheck = {
  ok: boolean;
  checked: boolean;
  code?: string;
  reason?: string;
  allowedBoundGbp?: number | null;
  rejectedBoundGbp?: number | null;
  bandRate: number;
};
export type ProtectionDescription = {
  referenceGbp: number | null;
  boundGbp: number | null;
  source: ProtectionReferenceSource;
  bandPercent: number;
  canOffer: boolean;
};

export const PROTECTION_BAND_RATE: number;
export const PROTECTION_PRICE_DECIMALS: number;
export const BOUND_TOLERANCE_GBP: number;

export function resolveProtectionReference(input: ProtectionReferenceInput): ProtectionReference;
export function protectionBound(input: { side: ProtectionSide; referenceGbp: number | null | undefined }): ProtectionBound;
export function protectionPriceFor(input: ProtectionReferenceInput): ProtectionPrice;
export function checkProtectionCap(input: {
  side: ProtectionSide;
  capGbp?: number | null;
  touchGbp?: number | null;
}): ProtectionCapCheck;
export function describeProtectionPrice(input: ProtectionReferenceInput): ProtectionDescription;
