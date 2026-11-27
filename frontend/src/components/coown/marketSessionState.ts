/**
 * marketSessionState — one owner for co-own market session classification.
 *
 * The quote strip and the order book both have to answer the same question:
 * what is this venue doing right now, and what does the reader need to know
 * before acting on a number. Until now each surface answered it separately, and
 * the quote strip picked its dot colour by comparing the *rendered* labels
 * against each other (`label === t('market.stateOffline')`), which couples a
 * visual state to a translation string: reword a status in one locale and the
 * dot silently changes tone.
 *
 * Here one fact set resolves to one kind, and the kind carries the label key
 * and the dot tone together. Nothing compares translated text. The precedence
 * is unchanged from the previous inline chain — most specific transport failure
 * first, venue session last.
 */
import type { CoOwnMarketMode } from '../../data/coOwnModels';

export type MarketSessionKind =
  | 'live'
  | 'offline'
  | 'quoteError'
  | 'synchronizing'
  | 'ordersPaused'
  | 'staleQuotes'
  | 'marketClosed';

export interface MarketSessionFacts {
  /** Transport is down: nothing on screen is current. */
  isOffline: boolean;
  /** The order-book request failed. */
  quoteFetchFailed: boolean;
  /** A live book is being assembled and has no levels yet. */
  synchronizing: boolean;
  /** Ledger reconciliation is running; resting orders are not filling. */
  reconciliationActive: boolean;
  /** The source watermark is older than the staleness threshold. */
  dataStale: boolean;
  /** Only a secondary market has a trading session that can be closed. */
  secondaryMarket: boolean;
  /** The asset record says the venue accepts orders. */
  assetOpen: boolean;
  /** The market snapshot itself reports the session as closed. Served as
   *  `CoOwnMarketSnapshot.connectionStatus === 'closed'`; before this module
   *  no surface in the app read it, so a closed market rendered as a live,
   *  tappable book. */
  snapshotClosed: boolean;
}

export interface MarketSession {
  kind: MarketSessionKind;
  /** `coOwn.market.*` key for the status label. Null while trading is live —
   *  an open market has nothing to warn about, so the row is omitted. */
  labelKey: string | null;
  /** `coOwn.market.*` key for the venue row. Where the top-of-book label
   *  describes the data ("Quote error"), this describes the market. Kept on
   *  the same kind so the two rows in one section cannot state opposite
   *  things: previously a failed book request put "Quote error" in one row
   *  and "Market open" in the other. */
  venueLabelKey: string;
  /** Dot tone, always paired with the label text. Colour never carries the
   *  state on its own. */
  dotTone: 'live' | 'attention' | 'quiet';
  /** The venue is accepting no new orders. */
  closed: boolean;
}

const SESSION: Record<
  MarketSessionKind,
  { labelKey: string | null; venueLabelKey: string; dotTone: MarketSession['dotTone'] }
> = {
  live: { labelKey: null, venueLabelKey: 'market.marketOpen', dotTone: 'live' },
  offline: { labelKey: 'market.stateOffline', venueLabelKey: 'market.offlineLastKnown', dotTone: 'quiet' },
  quoteError: { labelKey: 'market.stateQuoteError', venueLabelKey: 'market.stateQuoteError', dotTone: 'attention' },
  synchronizing: { labelKey: 'market.stateSynchronizing', venueLabelKey: 'market.stateSynchronizing', dotTone: 'quiet' },
  ordersPaused: { labelKey: 'market.stateOrdersPaused', venueLabelKey: 'market.stateOrdersPaused', dotTone: 'attention' },
  staleQuotes: { labelKey: 'market.stateStaleQuotes', venueLabelKey: 'market.marketDataStale', dotTone: 'attention' },
  marketClosed: { labelKey: 'market.stateMarketClosed', venueLabelKey: 'market.marketClosed', dotTone: 'quiet' },
};

/**
 * Venue mode labels — the short chip form used by the status strip and the
 * market tile. Distinct from the status labels above: those describe what the
 * reader is looking at right now, these name the venue's trading model.
 */
export const MARKET_MODE_KEYS: Record<CoOwnMarketMode, string> = {
  continuous: 'market.modeContinuous',
  call_auction: 'market.modeCallAuction',
  rfq: 'market.modeRfq',
  halted: 'market.modeHalted',
  closed: 'market.modeClosed',
};

/**
 * Asset market state — the three-way state every co-own asset record carries.
 *
 * The type lived in `CoOwnFeaturedAsset`, and each surface then wrote its own
 * ternary chain to label it, in four different sets of English words: the
 * portfolio action sheet said "Active", the discovery and market tiles said
 * "Available" / "Allocated", the featured hero and featured asset said
 * "Available" / "Fully allocated", and `CoOwnPositionCard` resolved the same
 * state through a second key family. The consequence was visible on one screen:
 * a paused market rendered its label in twelve languages on the ownership panel
 * (`ownership.status.paused`) and as a hardcoded English "Paused" on the cards
 * beside it, because those cards never asked the copy system.
 *
 * Two vocabularies are kept, because the two readers ask different questions —
 * but both now resolve from one map over one type, so no surface can drift from
 * either.
 */
export type CoOwnAssetMarketStatus = 'open' | 'paused' | 'closed';

/** Browser-facing. On a discovery, market-tile or asset surface the reader is
 *  asking "can I take units here?", so the closed state says what happened to
 *  the units instead of calling the market shut. */
export const ASSET_MARKET_STATUS_KEYS: Record<
  CoOwnAssetMarketStatus,
  'ownership.status.open' | 'ownership.status.paused' | 'ownership.status.closed'
> = {
  open: 'ownership.status.open',
  paused: 'ownership.status.paused',
  closed: 'ownership.status.closed',
};

/** Holder-facing. On a position row the reader already owns units, so the state
 *  names their position's market — Active / Paused / Closed. FRESH-05: `paused`
 *  is never collapsed into `closed`; a paused market is not a closed one and a
 *  holder in it is not locked out. The paused label resolves to the same key the
 *  browser vocabulary uses, because it is the same fact about the same market. */
export const POSITION_STATUS_KEYS: Record<
  CoOwnAssetMarketStatus,
  'money.position.statusActive' | 'ownership.status.paused' | 'money.position.statusClosed'
> = {
  open: 'money.position.statusActive',
  paused: 'ownership.status.paused',
  closed: 'money.position.statusClosed',
};

export function resolveMarketSession(facts: MarketSessionFacts): MarketSession {
  const kind: MarketSessionKind =
    facts.isOffline
      ? 'offline'
      : facts.quoteFetchFailed
        ? 'quoteError'
        : facts.synchronizing
          ? 'synchronizing'
          : facts.reconciliationActive
            ? 'ordersPaused'
            : facts.dataStale
              ? 'staleQuotes'
              : facts.secondaryMarket && (!facts.assetOpen || facts.snapshotClosed)
                ? 'marketClosed'
                : 'live';

  const session = SESSION[kind];
  return {
    kind,
    labelKey: session.labelKey,
    venueLabelKey: session.venueLabelKey,
    dotTone: session.dotTone,
    closed: kind === 'marketClosed',
  };
}
