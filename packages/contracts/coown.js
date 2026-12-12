'use strict';

const COOWN_ORDER_PRICE_SCALE = 4;
const COOWN_DEFAULT_TIME_IN_FORCE = 'GTC90';
const SYNDICATE_STATUSES = new Set(['open', 'executed', 'dissolved']);
const SYNDICATE_MEMBER_ROLES = new Set(['organizer', 'member']);
const SYNDICATE_EXECUTION_KINDS = new Set(['contribution', 'purchase', 'refund', 'note']);

function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`${label} must be an object`);
  return value;
}

function parseCoOwnIssuanceResponse(value) {
  const response = object(value, 'Co-Own issuance response');
  const asset = object(response.asset, 'Co-Own issuance asset');
  if (response.ok !== true || typeof asset.id !== 'string' || !asset.id.trim()) {
    throw new TypeError('Invalid Co-Own issuance response');
  }
  for (const key of ['listingId', 'issuerId', 'title']) {
    if (typeof asset[key] !== 'string' || !asset[key].trim()) throw new TypeError(`Invalid Co-Own issuance asset ${key}`);
  }
  if (typeof asset.createdAt !== 'string' || !asset.createdAt.trim()) throw new TypeError('Invalid Co-Own issuance asset createdAt');
  if (asset.imageUrl !== null && typeof asset.imageUrl !== 'string') throw new TypeError('Invalid Co-Own issuance asset imageUrl');
  if (asset.holders === undefined) asset.holders = 0;
  for (const key of ['totalUnits', 'availableUnits', 'unitPriceGbp', 'holders']) {
    if (typeof asset[key] !== 'number' || !Number.isFinite(asset[key])) throw new TypeError(`Invalid Co-Own issuance asset ${key}`);
  }
  return { ok: true, asset };
}

function parseCoOwnPolicyResponse(value) {
  const response = object(value, 'Co-Own policy response');
  const policy = object(response.policy, 'Co-Own policy');
  if (response.ok !== true || typeof policy.version !== 'string' || !policy.version.trim()) throw new TypeError('Invalid Co-Own policy response');
  for (const key of ['maxIssuanceUnits', 'maxOrderUnits', 'maxBuyoutUnits']) {
    if (!Number.isSafeInteger(policy[key]) || policy[key] < 1) throw new TypeError(`Invalid Co-Own policy ${key}`);
  }
  return { version: policy.version, maxIssuanceUnits: policy.maxIssuanceUnits, maxOrderUnits: policy.maxOrderUnits, maxBuyoutUnits: policy.maxBuyoutUnits };
}

function formatCoOwnOrderPrice(value) {
  if (!Number.isFinite(value) || value <= 0) throw new TypeError('Co-Own order price must be positive');
  return value.toFixed(COOWN_ORDER_PRICE_SCALE).replace(/\.?0+$/, '');
}

function limitCoOwnOrderPricePrecision(value) {
  const parts = String(value).split('.');
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts[0]}.${parts.slice(1).join('').slice(0, COOWN_ORDER_PRICE_SCALE)}`;
}

function record(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`${label} must be an object`);
  return value;
}

function requiredText(value, key, label) {
  if (typeof value[key] !== 'string' || !value[key].trim()) throw new TypeError(`Invalid ${label} ${key}`);
}

function requiredNumber(value, key, label, { positive = false, nonNegative = false, integer = false } = {}) {
  const number = value[key];
  if (typeof number !== 'number' || !Number.isFinite(number) || (positive && number <= 0) || (nonNegative && number < 0) || (integer && !Number.isSafeInteger(number))) {
    throw new TypeError(`Invalid ${label} ${key}`);
  }
}

function optionalNumber(value, key, label, { nonNegative = false, integer = false } = {}) {
  if (value[key] === undefined || value[key] === null) return;
  const number = value[key];
  if (typeof number !== 'number' || !Number.isFinite(number) || (nonNegative && number < 0) || (integer && !Number.isSafeInteger(number))) {
    throw new TypeError(`Invalid ${label} ${key}`);
  }
}

function optionalText(value, key, label, { nullable = true } = {}) {
  if (value[key] === undefined || (nullable && value[key] === null)) return;
  if (typeof value[key] !== 'string') throw new TypeError(`Invalid ${label} ${key}`);
}

function assertCoOwnAssetRead(value, label = 'Co-Own asset') {
  const asset = record(value, label);
  for (const key of ['id', 'listingId', 'issuerId', 'title', 'createdAt', 'updatedAt']) requiredText(asset, key, label);
  if (asset.imageUrl === undefined || (asset.imageUrl !== null && typeof asset.imageUrl !== 'string')) {
    throw new TypeError(`Invalid ${label} imageUrl`);
  }
  if (asset.issuerJurisdiction === undefined || (asset.issuerJurisdiction !== null && typeof asset.issuerJurisdiction !== 'string')) throw new TypeError(`Invalid ${label} issuerJurisdiction`);
  requiredNumber(asset, 'totalUnits', label, { nonNegative: true, integer: true });
  requiredNumber(asset, 'availableUnits', label, { nonNegative: true, integer: true });
  if (asset.availableUnits > asset.totalUnits) throw new TypeError(`Invalid ${label} availableUnits`);
  requiredNumber(asset, 'unitPriceGbp', label, { positive: true });
  requiredNumber(asset, 'unitPriceStable', label, { positive: true });
  if (!['GBP', 'TVUSD', 'HYBRID', 'ONEZE'].includes(asset.settlementMode)) throw new TypeError(`Invalid ${label} settlementMode`);
  if (asset.marketMovePct24h === undefined) throw new TypeError(`Invalid ${label} marketMovePct24h`);
  if (asset.marketMovePct24h === null) { /* nullable market metric */ }
  else requiredNumber(asset, 'marketMovePct24h', label);
  requiredNumber(asset, 'holders', label, { nonNegative: true, integer: true });
  if (asset.volume24hGbp === undefined) throw new TypeError(`Invalid ${label} volume24hGbp`);
  if (asset.volume24hGbp === null) { /* nullable market metric */ }
  else requiredNumber(asset, 'volume24hGbp', label, { nonNegative: true });
  if (typeof asset.isOpen !== 'boolean') throw new TypeError(`Invalid ${label} isOpen`);

  // Optional fields remain optional for older serializers, but when present
  // their wire types are strict. GBP amounts are major-unit decimal numbers;
  // this boundary validates without converting them to pence or strings.
  for (const key of [
    'unitPriceStable', 'marketMovePct24h', 'volume24hGbp', 'bestBidGbp',
    'bestAskGbp', 'lastTradePriceGbp', 'custodyCoverageGbp', 'appraisalValueGbp',
    'totalTradedValueGbp', 'settlementEtaHours', 'tradingFeeRate',
  ]) optionalNumber(asset, key, label);
  for (const key of ['bidDepthUnits', 'askDepthUnits', 'activeVerificationDemands', 'lockupMonths', 'appraisalStaleDays', 'staleMarkDays']) {
    optionalNumber(asset, key, label, { nonNegative: true, integer: true });
  }
  for (const key of ['isOpen', 'safeguarded', 'custodyInsured', 'buyerProtection', 'recourseAgreementSigned']) {
    if (asset[key] !== undefined && asset[key] !== null && typeof asset[key] !== 'boolean') throw new TypeError(`Invalid ${label} ${key}`);
  }
  for (const key of [
    'subtitle', 'category', 'custodyNote', 'issuerJurisdiction', 'legalVehicleName',
    'legalVehicleJurisdiction', 'custodianName', 'custodianLocation', 'custodyInsurer',
    'custodyPolicyRef', 'authenticityMethod', 'authenticityVerifiedAt', 'provenance',
    'conditionGrade', 'appraisalValuedAt', 'appraisalValuer', 'buyerProtectionTermsUrl',
    'escrowPartner', 'escrowTermsUrl', 'safeguardingPartner', 'safeguardingEvidenceUrl',
    'safeguardingTermsUrl', 'recourseStatus', 'lockupEndDate',
  ]) optionalText(asset, key, label);
  if (asset.capabilities !== undefined && asset.capabilities !== null) {
    const capabilities = record(asset.capabilities, `${label} capabilities`);
    for (const key of ['buy', 'sell', 'cancel', 'buyoutAccept', 'vote']) {
      if (typeof capabilities[key] !== 'boolean') throw new TypeError(`Invalid ${label} capabilities ${key}`);
    }
  }
  if (asset.issuer !== undefined && asset.issuer !== null) {
    const issuer = record(asset.issuer, `${label} issuer`);
    requiredText(issuer, 'username', `${label} issuer`);
    for (const key of ['displayName', 'avatar', 'location']) optionalText(issuer, key, `${label} issuer`);
  }
  if (asset.issuerVerification !== undefined && asset.issuerVerification !== null) {
    const verification = record(asset.issuerVerification, `${label} issuerVerification`);
    if (!['email', 'id', 'seller'].includes(verification.tier)) throw new TypeError(`Invalid ${label} issuerVerification tier`);
    optionalText(verification, 'tierSetAt', `${label} issuerVerification`);
    for (const key of ['kycVerified', 'sellerStandardsMet']) {
      if (verification[key] !== undefined && typeof verification[key] !== 'boolean') throw new TypeError(`Invalid ${label} issuerVerification ${key}`);
    }
  }
  if (asset.rights !== undefined && asset.rights !== null) {
    const rights = record(asset.rights, `${label} rights`);
    requiredText(rights, 'jurisdiction', `${label} rights`);
    requiredText(rights, 'summaryTerms', `${label} rights`);
    requiredNumber(rights, 'version', `${label} rights`, { nonNegative: true, integer: true });
    requiredNumber(rights, 'minHoldingUnits', `${label} rights`, { nonNegative: true, integer: true });
    if (typeof rights.transferable !== 'boolean') throw new TypeError(`Invalid ${label} rights transferable`);
  }
  if (asset.riskDisclosures !== undefined && asset.riskDisclosures !== null) {
    const risks = record(asset.riskDisclosures, `${label} riskDisclosures`);
    requiredText(risks, 'publishedAt', `${label} riskDisclosures`);
    for (const key of ['marketRisk', 'liquidityRisk', 'custodyRisk', 'regulatoryRisk', 'counterpartyRisk', 'otherRisks']) optionalText(risks, key, `${label} riskDisclosures`);
  }
  for (const [key, values] of [
    ['settlementMode', ['GBP', 'TVUSD', 'HYBRID', 'ONEZE']],
    ['listingTier', ['preview', 'listed', 'badged', 'delisted']],
    ['offeringStatus', ['offering', 'allocated', 'failed', 'closed']],
    ['marketStatus', ['pre_market', 'trading', 'paused', 'closed']],
    ['authenticityStatus', ['unverified', 'pending', 'verified']],
  ]) {
    if (asset[key] !== undefined && asset[key] !== null && !values.includes(asset[key])) throw new TypeError(`Invalid ${label} ${key}`);
  }
  if (asset.marketSnapshot !== undefined && asset.marketSnapshot !== null) {
    const snapshot = record(asset.marketSnapshot, `${label} marketSnapshot`);
    requiredText(snapshot, 'asOf', `${label} marketSnapshot`);
    requiredText(snapshot, 'sourceAsOf', `${label} marketSnapshot`);
    if (!['live', 'stale', 'closed', 'degraded'].includes(snapshot.connectionStatus)) throw new TypeError(`Invalid ${label} marketSnapshot connectionStatus`);
    for (const key of ['lastExecutionPriceGbp', 'volume24hGbp', 'marketMovePct24h', 'bestBidGbp', 'bestAskGbp']) optionalNumber(snapshot, key, `${label} marketSnapshot`);
  }
  if (asset.feeSchedule !== undefined && asset.feeSchedule !== null) {
    const schedule = record(asset.feeSchedule, `${label} feeSchedule`);
    for (const key of ['managementFeePct', 'performanceFeePct', 'platformFeePct', 'sourcingFeeGbp']) {
      optionalNumber(schedule, key, `${label} feeSchedule`, { nonNegative: true });
    }
  }
  if (asset.activeBuyoutOffer !== undefined && asset.activeBuyoutOffer !== null) {
    const offer = record(asset.activeBuyoutOffer, `${label} activeBuyoutOffer`);
    requiredNumber(offer, 'priceGbp', `${label} activeBuyoutOffer`, { positive: true });
    optionalNumber(offer, 'premiumPct', `${label} activeBuyoutOffer`);
    optionalText(offer, 'expiry', `${label} activeBuyoutOffer`);
  }
  return asset;
}

/** Validate an asset read projection while preserving optional and legacy fields. */
function parseCoOwnAssetRead(value) {
  return assertCoOwnAssetRead(value);
}

/** Validate either current `items` or legacy `assets` catalogue payloads. */
function parseCoOwnAssetPageResponse(value) {
  const response = record(value, 'Co-Own asset page response');
  if (response.ok !== true) throw new TypeError('Invalid Co-Own asset page response ok');
  const items = response.items ?? response.assets;
  if (!Array.isArray(items)) throw new TypeError('Invalid Co-Own asset page response items');
  for (const item of items) assertCoOwnAssetRead(item);
  if (response.nextCursor !== undefined && response.nextCursor !== null && typeof response.nextCursor !== 'string') {
    throw new TypeError('Invalid Co-Own asset page response nextCursor');
  }
  return { ...response, items, nextCursor: response.nextCursor ?? null };
}

/** Validate the canonical `item` response and the supported legacy `asset` alias. */
function parseCoOwnAssetDetailResponse(value) {
  const response = record(value, 'Co-Own asset detail response');
  if (response.ok !== true) throw new TypeError('Invalid Co-Own asset detail response ok');
  const item = response.item ?? response.asset;
  if (!item) throw new TypeError('Invalid Co-Own asset detail response item');
  assertCoOwnAssetRead(item);
  return { ...response, item };
}

function assertSyndicateMember(value) {
  const member = record(value, 'Co-Own syndicate member');
  for (const key of ['id', 'userId', 'username', 'joinedAt']) requiredText(member, key, 'Co-Own syndicate member');
  if (member.displayName !== undefined && member.displayName !== null && typeof member.displayName !== 'string') throw new TypeError('Invalid Co-Own syndicate member displayName');
  if (member.avatar !== undefined && member.avatar !== null && typeof member.avatar !== 'string') throw new TypeError('Invalid Co-Own syndicate member avatar');
  if (!SYNDICATE_MEMBER_ROLES.has(member.role)) throw new TypeError('Invalid Co-Own syndicate member role');
  requiredNumber(member, 'contributionGbp', 'Co-Own syndicate member', { nonNegative: true });
  if (member.displayName === undefined) member.displayName = null;
  if (member.avatar === undefined) member.avatar = null;
  return member;
}

function assertSyndicateExecution(value) {
  const execution = record(value, 'Co-Own syndicate execution');
  for (const key of ['id', 'at']) requiredText(execution, key, 'Co-Own syndicate execution');
  if (!SYNDICATE_EXECUTION_KINDS.has(execution.kind)) throw new TypeError('Invalid Co-Own syndicate execution kind');
  if (execution.actorUsername !== undefined && execution.actorUsername !== null && typeof execution.actorUsername !== 'string') throw new TypeError('Invalid Co-Own syndicate execution actorUsername');
  optionalNumber(execution, 'amountGbp', 'Co-Own syndicate execution', { nonNegative: true });
  optionalNumber(execution, 'units', 'Co-Own syndicate execution', { nonNegative: true, integer: true });
  if (execution.note !== undefined && execution.note !== null && typeof execution.note !== 'string') throw new TypeError('Invalid Co-Own syndicate execution note');
  if (execution.actorUsername === undefined) execution.actorUsername = null;
  if (execution.amountGbp === undefined) execution.amountGbp = null;
  if (execution.units === undefined) execution.units = null;
  if (execution.note === undefined) execution.note = null;
  return execution;
}

function assertCoOwnSyndicate(value) {
  const syndicate = record(value, 'Co-Own syndicate');
  for (const key of ['id', 'name', 'assetId', 'organizerId', 'organizerUsername', 'createdAt']) requiredText(syndicate, key, 'Co-Own syndicate');
  requiredNumber(syndicate, 'memberCap', 'Co-Own syndicate', { positive: true, integer: true });
  requiredNumber(syndicate, 'unitsTarget', 'Co-Own syndicate', { positive: true, integer: true });
  // GBP monetary values cross the wire as major-unit decimal numbers. Do not
  // coerce strings or apply a minor-unit scale in either client adapter.
  requiredNumber(syndicate, 'minContributionGbp', 'Co-Own syndicate', { positive: true });
  requiredNumber(syndicate, 'maxContributionGbp', 'Co-Own syndicate', { positive: true });
  if (syndicate.maxContributionGbp < syndicate.minContributionGbp) throw new TypeError('Invalid Co-Own syndicate contribution band');
  if (syndicate.termsNote !== undefined && syndicate.termsNote !== null && typeof syndicate.termsNote !== 'string') throw new TypeError('Invalid Co-Own syndicate termsNote');
  if (syndicate.termsNote === undefined) syndicate.termsNote = null;
  if (!SYNDICATE_STATUSES.has(syndicate.status)) throw new TypeError('Invalid Co-Own syndicate status');
  if (syndicate.members !== undefined) {
    if (!Array.isArray(syndicate.members)) throw new TypeError('Invalid Co-Own syndicate members');
    syndicate.members.forEach(assertSyndicateMember);
  } else syndicate.members = [];
  if (syndicate.executions !== undefined) {
    if (!Array.isArray(syndicate.executions)) throw new TypeError('Invalid Co-Own syndicate executions');
    syndicate.executions.forEach(assertSyndicateExecution);
  } else syndicate.executions = [];
  return syndicate;
}

function parseCoOwnSyndicateResponse(value) {
  const response = record(value, 'Co-Own syndicate response');
  if (response.ok !== true || response.syndicate === undefined) throw new TypeError('Invalid Co-Own syndicate response');
  assertCoOwnSyndicate(response.syndicate);
  return response;
}

function parseCoOwnSyndicatePageResponse(value) {
  const response = record(value, 'Co-Own syndicate page response');
  if (response.ok !== true || !Array.isArray(response.items)) throw new TypeError('Invalid Co-Own syndicate page response');
  response.items.forEach(assertCoOwnSyndicate);
  if (response.nextCursor !== undefined && response.nextCursor !== null && typeof response.nextCursor !== 'string') throw new TypeError('Invalid Co-Own syndicate page nextCursor');
  return { ...response, nextCursor: response.nextCursor ?? null };
}

function parseCoOwnSyndicateExecutionsResponse(value) {
  const response = record(value, 'Co-Own syndicate executions response');
  if (response.ok !== true || !Array.isArray(response.items)) throw new TypeError('Invalid Co-Own syndicate executions response');
  response.items.forEach(assertSyndicateExecution);
  if (response.serverTimestamp !== undefined && response.serverTimestamp !== null && typeof response.serverTimestamp !== 'string') throw new TypeError('Invalid Co-Own syndicate executions serverTimestamp');
  return response;
}

function parseCoOwnCancelResponse(value, orderId) {
  const response = record(value, 'Co-Own cancel response');
  const order = record(response.order, 'Co-Own cancelled order');
  if (response.ok !== true || !Number.isSafeInteger(orderId) || orderId < 1 ||
    order.id !== orderId || order.status !== 'cancelled' || order.remainingUnits !== 0 ||
    !Number.isSafeInteger(order.filledUnits) || order.filledUnits < 0) {
    throw new TypeError('Invalid Co-Own cancellation receipt');
  }
  return response;
}

exports.COOWN_ORDER_PRICE_SCALE = COOWN_ORDER_PRICE_SCALE;
exports.COOWN_DEFAULT_TIME_IN_FORCE = COOWN_DEFAULT_TIME_IN_FORCE;
exports.parseCoOwnIssuanceResponse = parseCoOwnIssuanceResponse;
exports.parseCoOwnPolicyResponse = parseCoOwnPolicyResponse;
exports.formatCoOwnOrderPrice = formatCoOwnOrderPrice;
exports.limitCoOwnOrderPricePrecision = limitCoOwnOrderPricePrecision;
exports.parseCoOwnAssetRead = parseCoOwnAssetRead;
exports.parseCoOwnAssetPageResponse = parseCoOwnAssetPageResponse;
exports.parseCoOwnAssetDetailResponse = parseCoOwnAssetDetailResponse;
exports.parseCoOwnCancelResponse = parseCoOwnCancelResponse;
exports.parseCoOwnSyndicateResponse = parseCoOwnSyndicateResponse;
exports.parseCoOwnSyndicatePageResponse = parseCoOwnSyndicatePageResponse;
exports.parseCoOwnSyndicateExecutionsResponse = parseCoOwnSyndicateExecutionsResponse;
