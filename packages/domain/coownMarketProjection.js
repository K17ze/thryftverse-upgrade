/**
 * Shared, read-only projection for Co-Own market identity and provenance.
 * The market snapshot owns executions and freshness; ledger ordering does not.
 */

function positivePrice(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function validTimestamp(value) {
  if (typeof value !== 'string' || value.length === 0 || !Number.isFinite(Date.parse(value))) return null;
  return value;
}

function projectCoOwnMarket(input) {
  const snapshot = input.snapshot ?? null;
  const snapshotExecution = positivePrice(snapshot?.lastExecutionPriceGbp);
  const executionPriceGbp = snapshotExecution ?? (snapshot == null ? positivePrice(input.legacyLastTradePriceGbp) : null);
  const executionAt = snapshotExecution == null ? null : validTimestamp(snapshot?.lastExecutionAt);
  const appraisalValueGbp = positivePrice(input.appraisedValueGbp);
  const referencePriceGbp = positivePrice(input.unitPriceGbp);
  const bestBidGbp = positivePrice(snapshot?.bestBidGbp) ?? positivePrice(input.bestBidGbp);
  const bestAskGbp = positivePrice(snapshot?.bestAskGbp) ?? positivePrice(input.bestAskGbp);
  const sourceAsOf = validTimestamp(snapshot?.sourceAsOf);

  return {
    executionPriceGbp,
    executionAt,
    executionSource: executionPriceGbp == null ? null : snapshotExecution != null ? 'snapshot' : 'legacy',
    appraisalValueGbp,
    referencePriceGbp,
    bestBidGbp,
    bestAskGbp,
    sourceAsOf,
    connectionStatus: snapshot?.connectionStatus ?? null,
  };
}

module.exports = { projectCoOwnMarket };
