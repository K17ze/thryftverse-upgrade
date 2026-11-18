'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {PROTECTION_BAND_RATE,resolveProtectionReference,protectionBound,protectionPriceFor,checkProtectionCap,describeProtectionPrice}=require('./coownProtectedBand.js');

// The case the 2026-11-09 audits measured as a cross-client divergence:
// native promised a £102 buy bound, web promised £96.425 on the same book.
test('a protected buy is measured from the ask it would lift, not from the mid',()=>{
  const priced=protectionPriceFor({side:'buy',bestBidGbp:90,bestAskGbp:100});
  assert.equal(priced.source,'best_ask');
  assert.equal(priced.referenceGbp,100);
  assert.equal(priced.boundGbp,102);
  assert.notEqual(priced.boundGbp,Number((((90+100)/2)*1.015).toFixed(4)),'a mid-based bound is a different rule and fills nothing when the spread is wide');
});

test('a protected sell is measured from the bid it would hit',()=>{
  const priced=protectionPriceFor({side:'sell',bestBidGbp:90,bestAskGbp:100});
  assert.equal(priced.source,'best_bid');
  assert.equal(priced.boundGbp,88.2);
});

test('both sides use one band',()=>{
  assert.equal(PROTECTION_BAND_RATE,0.02);
  const buy=protectionBound({side:'buy',referenceGbp:100});
  const sell=protectionBound({side:'sell',referenceGbp:100});
  assert.equal(buy.boundGbp,102);
  assert.equal(sell.boundGbp,98);
});

test('an empty opposite side prices from the asset reference, and a primary offering still gets a bound',()=>{
  const buy=resolveProtectionReference({side:'buy',bestBidGbp:90,bestAskGbp:null,assetReferenceGbp:50});
  assert.deepEqual(buy,{referenceGbp:50,source:'asset_reference'});
  assert.equal(protectionBound({side:'buy',referenceGbp:buy.referenceGbp}).boundGbp,51);
});

test('nothing to anchor to is never invented into a price',()=>{
  const priced=protectionPriceFor({side:'buy',bestBidGbp:0,bestAskGbp:undefined,assetReferenceGbp:null});
  assert.equal(priced.source,'none');
  assert.equal(priced.referenceGbp,null);
  assert.equal(priced.boundGbp,null);
  const described=describeProtectionPrice({side:'sell'});
  assert.equal(described.canOffer,false);
  assert.equal(described.boundGbp,null);
});

test('the API gate refuses a bound wider than the band over the price the order can trade at',()=>{
  const tooWide=checkProtectionCap({side:'buy',capGbp:102.5,touchGbp:100});
  assert.equal(tooWide.ok,false);
  assert.equal(tooWide.code,'PROTECTION_CAP_OUT_OF_BAND');
  assert.equal(tooWide.allowedBoundGbp,102);
  assert.equal(tooWide.rejectedBoundGbp,102.5);
  const tooNarrow=checkProtectionCap({side:'sell',capGbp:97.9,touchGbp:100});
  assert.equal(tooNarrow.ok,false);
  assert.equal(tooNarrow.allowedBoundGbp,98);
});

test('a tighter bound is always accepted — the user asked for more protection, not less',()=>{
  assert.equal(checkProtectionCap({side:'buy',capGbp:100.5,touchGbp:100}).ok,true);
  assert.equal(checkProtectionCap({side:'sell',capGbp:99,touchGbp:100}).ok,true);
});

test('the rule’s own value always survives the rounding round trip',()=>{
  const priced=protectionPriceFor({side:'buy',bestAskGbp:0.985});
  assert.equal(priced.boundGbp,1.0047);
  const check=checkProtectionCap({side:'buy',capGbp:priced.boundGbp,touchGbp:0.985});
  assert.equal(check.ok,true,'a bound computed by this rule is never rejected by this rule');
});

test('with no book the check does not run, because there is no slippage to guard',()=>{
  const check=checkProtectionCap({side:'buy',capGbp:500,touchGbp:null});
  assert.equal(check.ok,true);
  assert.equal(check.checked,false);
  assert.equal(check.reason,'no_book_touch');
});

test('a wide spread cannot make a buy bound sit below the ask it must lift',()=>{
  const priced=protectionPriceFor({side:'buy',bestBidGbp:40,bestAskGbp:100});
  const midBased=Number((((40+100)/2)*1.015).toFixed(4));
  assert.ok(priced.boundGbp>=priced.referenceGbp,'the bound must cover the first fillable level');
  assert.ok(midBased<priced.referenceGbp,'the previous web rule produced a bound below the best ask: 71.05 < 100');
});

// ── Three-surface parity gate ─────────────────────────────────────────
// CO-OWN-01 (docs/audits/2026-11-09-deep-auctions-trading.md): the same asset,
// direction, and book must yield ONE acceptance bound on native, web, and the
// API. Native and web delegate to this module (delegation is parse-proven
// below, since their TSX/alias imports cannot run in plain node); the backend
// adapter is executed live against every case, so the gate proves the exact
// number each client emits is the exact number the server honours.

const fs=require('node:fs');
const path=require('node:path');
const REPO_ROOT=path.resolve(__dirname,'..','..');
const readSurface=(rel)=>fs.readFileSync(path.join(REPO_ROOT,rel),'utf8');
const {evaluateProtectionCap}=require(path.join(REPO_ROOT,'backend/api/src/lib/coOwnProtection.ts'));

// The audit's acceptance matrix: buy/sell, tight/wide spread, one-sided and
// empty book, exact edge, fractional unit price, issue-pool buy, locked book.
const PARITY_CASES=[
  {name:'tight spread buy',input:{side:'buy',bestBidGbp:99,bestAskGbp:100},touch:100,reference:100,bound:102,source:'best_ask'},
  {name:'tight spread sell',input:{side:'sell',bestBidGbp:99,bestAskGbp:100},touch:99,reference:99,bound:97.02,source:'best_bid'},
  {name:'wide spread buy',input:{side:'buy',bestBidGbp:40,bestAskGbp:100},touch:100,reference:100,bound:102,source:'best_ask'},
  {name:'wide spread sell',input:{side:'sell',bestBidGbp:40,bestAskGbp:100},touch:40,reference:40,bound:39.2,source:'best_bid'},
  {name:'fractional ask buy',input:{side:'buy',bestBidGbp:0.97,bestAskGbp:0.985},touch:0.985,reference:0.985,bound:1.0047,source:'best_ask'},
  {name:'fractional bid sell',input:{side:'sell',bestBidGbp:12.3456,bestAskGbp:12.5},touch:12.3456,reference:12.3456,bound:12.0987,source:'best_bid'},
  {name:'locked book buy',input:{side:'buy',bestBidGbp:100,bestAskGbp:100},touch:100,reference:100,bound:102,source:'best_ask'},
  {name:'locked book sell',input:{side:'sell',bestBidGbp:100,bestAskGbp:100},touch:100,reference:100,bound:98,source:'best_bid'},
  {name:'issue-pool buy (empty ask side)',input:{side:'buy',bestBidGbp:null,bestAskGbp:null,assetReferenceGbp:50},touch:null,reference:50,bound:51,source:'asset_reference'},
  {name:'issue-pool buy with a bid but no ask',input:{side:'buy',bestBidGbp:90,bestAskGbp:null,assetReferenceGbp:50},touch:null,reference:50,bound:51,source:'asset_reference'},
  {name:'one-sided buy, no issue price',input:{side:'buy',bestBidGbp:90,bestAskGbp:null},touch:null,reference:null,bound:null,source:'none'},
  {name:'one-sided sell',input:{side:'sell',bestBidGbp:null,bestAskGbp:100},touch:null,reference:null,bound:null,source:'none'},
  {name:'empty book buy',input:{side:'buy',bestBidGbp:null,bestAskGbp:null},touch:null,reference:null,bound:null,source:'none'},
  {name:'empty book sell',input:{side:'sell',bestBidGbp:null,bestAskGbp:null},touch:null,reference:null,bound:null,source:'none'},
];

for(const c of PARITY_CASES){
  test(`parity: ${c.name} — one bound across native, web, and the live API gate`,()=>{
    // The entry points each surface calls must agree on the same number.
    const described=describeProtectionPrice(c.input);   // native TradeScreen + asset-detail hook
    const priced=protectionPriceFor(c.input);           // web buildTradeQuote
    assert.equal(described.boundGbp,c.bound,`${c.name}: native entry bound`);
    assert.equal(priced.boundGbp,c.bound,`${c.name}: web quote entry bound`);
    assert.equal(described.referenceGbp,c.reference);
    assert.equal(described.source,c.source);
    if(c.touch!=null){
      // web planExecution bounds directly from the touch it would trade with.
      const fromTouch=protectionBound({side:c.input.side,referenceGbp:c.touch});
      assert.equal(fromTouch.boundGbp,c.bound,`${c.name}: web execution entry bound`);
    }
    // The live backend adapter must honour exactly the bound the clients emit.
    // Resting rows arrive as decimal strings, exactly as the endpoint's ::text query returns them.
    const restingRows=c.touch==null?[]:[{unit_price_gbp:c.touch.toFixed(4)}];
    assert.equal(
      evaluateProtectionCap({side:c.input.side,capGbp:c.bound,restingRows}),
      null,
      `${c.name}: the API gate must accept the canonical client bound`,
    );
    if(c.bound!=null&&c.touch!=null){
      const wider=c.input.side==='buy'?c.bound+0.5:c.bound-0.5;
      const violation=evaluateProtectionCap({side:c.input.side,capGbp:wider,restingRows});
      assert.ok(violation,`${c.name}: a wider bound must be refused`);
      assert.equal(violation.code,'PROTECTION_CAP_OUT_OF_BAND');
      assert.equal(violation.allowedBoundGbp,c.bound);
      assert.equal(violation.rejectedBoundGbp,wider);
    }
  });
}

test('parity: the retired web mid±1.5% rule is not the canonical bound on a wide spread',()=>{
  const book={side:'buy',bestBidGbp:40,bestAskGbp:100};
  const canonical=protectionPriceFor(book).boundGbp;
  const retired=Number((((40+100)/2)*1.015).toFixed(4));
  assert.equal(canonical,102);
  assert.notEqual(canonical,retired);
  assert.ok(retired<100,'the retired rule promised a buy bound below the best ask — it filled nothing');
  // The server gate would accept the retired tighter number, but it is not what
  // any client may emit as the protected price: the canonical rule owns the quote.
  assert.equal(evaluateProtectionCap({side:'buy',capGbp:canonical,restingRows:[{unit_price_gbp:'100.0000'}]}),null);
});

// Delegation gate: every surface must import the canonical module and must not
// carry a local copy of the band arithmetic. A surface that re-implements the
// rule locally is the exact drift CO-OWN-01 measured, so the gate fails on any
// reintroduced multiplier literal.
const DELEGATION_SURFACES=[
  ['native TradeScreen','frontend/src/screens/TradeScreen.tsx','describeProtectionPrice'],
  ['native asset-detail trade state','frontend/src/hooks/useAssetDetailTradeState.ts','describeProtectionPrice'],
  ['web order execution','web/src/components/trading/orderExecution.ts','protectionBound'],
  ['web trade quote','web/src/lib/utils/trade.ts','protectionPriceFor'],
  ['backend API gate adapter','backend/api/src/lib/coOwnProtection.ts','checkProtectionCap'],
];

for(const [surface,rel,symbol] of DELEGATION_SURFACES){
  test(`${surface} delegates the protected bound to packages/domain/coownProtectedBand`,()=>{
    const src=readSurface(rel);
    const importRe=new RegExp(`import\\s*\\{[^}]*\\b${symbol}\\b[^}]*\\}\\s*from\\s*['"][^'"]*packages/domain/coownProtectedBand(\\.js)?['"]`);
    assert.match(src,importRe,`${surface} must import ${symbol} from the canonical domain module`);
    assert.doesNotMatch(src,/\*\s*1\.015\b|\*\s*0\.985\b|\*\s*1\.02\b|\*\s*0\.98\b/,
      `${surface} reintroduced local band arithmetic — the rule lives only in packages/domain/coownProtectedBand.js`);
  });
}

test('native maps the canonical bound unchanged into the preview/reservation command',()=>{
  const src=readSurface('frontend/src/screens/TradeScreen.tsx');
  assert.match(src,/protectedLimitPrice\s*=\s*protection\.boundGbp\s*\?\?\s*0/);
  assert.match(src,/maxPriceGbp:\s*effectiveLimitPrice/);
  assert.match(src,/minPriceGbp:\s*effectiveLimitPrice/);
});

test('web maps the plan cap unchanged into maxPriceGbp/minPriceGbp',()=>{
  const src=readSurface('web/src/components/trading/useCoOwnTrading.ts');
  assert.match(src,/plan\.capPriceGbp/);
  assert.match(src,/maxPriceGbp:\s*boundGbp/);
  assert.match(src,/minPriceGbp:\s*boundGbp/);
});

test('the API preview endpoint enforces the adapter against its own resting book before filling',()=>{
  const src=readSurface('backend/api/src/routes/coOwn.ts');
  assert.match(src,/import\s*\{\s*evaluateProtectionCap\s*\}\s*from\s*'\.\.\/lib\/coOwnProtection\.js'/);
  assert.match(src,/evaluateProtectionCap\(\{\s*side:\s*payload\.side,\s*capGbp:\s*protectionCapGbp,\s*restingRows:\s*restingOrders\.rows/);
});
