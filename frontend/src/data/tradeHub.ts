/**
 * Trade-hub domain types for the store's local auction / co-own simulation
 * slices (`customAuctions`, `customCoOwns`, `marketLedger`).
 *
 * These shapes back the legacy client-side market simulation only — live
 * market data comes from `services/marketApi` (`MarketCoOwnAsset`,
 * `AuctionDetail`, …). The mock seed arrays and market-math helpers that
 * used to live here were removed once nothing imported them; the one
 * surviving runtime helper, the HH:MM:SS countdown formatter, now lives in
 * `utils/timeFormat` (`formatCountdownHms`).
 */

export interface AuctionMarketItem {
  id: string;
  listingId: string;
  sellerId: string;
  title: string;
  image: string;
  startsAt: string;
  endsAt: string;
  startingBid: number;
  currentBid: number;
  bidCount: number;
  buyNowPrice?: number;
}

export interface CoOwnAsset {
  id: string;
  listingId: string;
  issuerId: string;
  title: string;
  image: string;
  totalUnits: number;
  availableUnits: number;
  unitPriceGBP: number;
  unitPriceStable: number;
  settlementMode: 'ONEZE';
  issuerJurisdiction?: string;
  marketMovePct24h: number;
  holders: number;
  volume24hGBP: number;
  yourUnits: number;
  avgEntryPriceGBP?: number;
  realizedProfitGBP?: number;
  isOpen: boolean;
}
