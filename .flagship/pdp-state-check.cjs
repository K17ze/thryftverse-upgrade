const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../web');
const req = createRequire(path.join(root, 'package.json'));
const ts = req('typescript');
const React = req('react');
const { renderToStaticMarkup } = req('react-dom/server');
function load(relative, mocks) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, relative), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, {})(
    (name) => Object.hasOwn(mocks, name) ? mocks[name] : req(name), module, module.exports,
  );
  return module.exports;
}
const listing = { id: 'test-listing', sellerId: 'seller', price: 80, createdAt: '2026-01-01' };
let history;
let historyOptions;
let retries = 0;
let payload = { ok: true, items: [] };
const hooks = load('src/lib/hooks/pdp-market-queries.ts', {
  '@tanstack/react-query': { useQuery: (options) => {
    if (options.queryKey[0] === 'listing-price-history') {
      historyOptions = options;
      return { ...history, refetch: () => { retries++; } };
    }
    return { data: null, isPending: false };
  } },
  '@/lib/api/client': { DATA_MODE: 'live' },
  '@/lib/api/http': { fetchJson: async () => payload },
  '@/lib/api/services/listings': {},
  '@/lib/data/fixtures': {},
  '@/lib/data/fixtures-commerce': {},
});
const tag = (name) => ({ children, ...props }) => React.createElement(name, props, children);
const { PdpMarket } = load('src/components/pdp/PdpMarket.tsx', {
  '@/lib/hooks/pdp-market-queries': hooks,
  '@/components/ui/AppImage': { AppImage: () => null },
  '@/components/ui/MediaBadge': { MediaBadge: tag('span') },
  '@/components/ui/Skeleton': { Skeleton: tag('div') },
  '@/components/ui/Button': { Button: ({ variant, ...props }) => React.createElement('button', props) },
  '@/lib/utils/format': { formatPrice: (price) => `£${price}` },
  './PdpSectionTitle': { PdpSectionTitle: tag('h2') },
});
const market = () => renderToStaticMarkup(React.createElement(PdpMarket, { listing }));
history = { status: 'error', isPending: false, isFetching: false };
assert.match(market(), /Price history is unavailable/);
assert.doesNotMatch(market(), /No reductions recorded/);
assert.match(market(), /Retry price history/);
history = { ...history, data: [{ previousPrice: 100, newPrice: 80 }] };
assert.match(market(), /Showing the last loaded changes/);
assert.match(market(), /£100/);
history = { status: 'success', data: [], isPending: false, isFetching: false };
assert.match(market(), /No reductions recorded/);
history = { status: 'pending', isPending: true, isFetching: true };
assert.match(market(), /Loading price history/);
assert.doesNotMatch(market(), /No reductions recorded/);
history = { status: 'error', isPending: false, isFetching: true };
assert.match(market(), /disabled=""[^>]*aria-label="Retry price history"/);
let evidence;
function EvidenceProbe() { evidence = hooks.usePdpMarketEvidence(listing); return null; }
renderToStaticMarkup(React.createElement(EvidenceProbe));
evidence.retryPriceHistory();
assert.equal(retries, 1);

let listingResult = { data: listing, isLoading: false, isError: true, isFetching: false, refetch() {} };
const queryClient = { getQueryData: () => null, setQueryData: () => { throw new Error('Resolved null was re-seeded'); } };
const itemMocks = {
  'next/navigation': { useParams: () => ({ id: listing.id }), useRouter: () => ({ back() {} }), notFound: () => { throw new Error('NOT_FOUND'); } },
  '@tanstack/react-query': { useQueryClient: () => queryClient },
  '@/lib/hooks/queries': { useListing: () => listingResult, useSellerListings: () => ({ data: [] }) },
  '@/lib/hooks/pdp-market-queries': { usePdpSimilarListings: () => ({ items: [] }) },
  '@/lib/store/recentlyViewed': { useRecordListingView() {} },
  '@/components/inbox/inboxSafety': { useIsBlockedUser: () => false },
  '@/components/ui/Button': { Button: ({ variant, ...props }) => React.createElement('button', props) },
  '@/components/ui/EmptyState': { EmptyState: ({ title }) => React.createElement('p', null, title) },
  '@/components/ui/IconButton': { IconButton: () => null },
};
for (const name of ['PdpGallery', 'BuyPanel', 'PdpBreadcrumb', 'PdpAbout', 'PdpReviews', 'SustainabilityBadge', 'PdpMarket', 'PdpCoOwn', 'ListingQA', 'PdpRails', 'PdpRecentlyViewed', 'SeenInLooksRail', 'CuratedCollectionsRail', 'PdpSkeleton', 'PdpBuyDock']) {
  itemMocks[`@/components/pdp/${name}`] = { [name]: () => React.createElement('span', null, name) };
}
const { ItemClient } = load('src/app/item/[id]/ItemClient.tsx', itemMocks);
const item = () => renderToStaticMarkup(React.createElement(ItemClient, { initialListing: listing }));
assert.match(item(), /PdpGallery/);
assert.match(item(), /Price and availability may have changed/);
assert.doesNotMatch(item(), /Couldn’t load this item/);
listingResult = { ...listingResult, data: undefined };
assert.match(item(), /Couldn’t load this item/);
listingResult = { ...listingResult, data: null, isError: false };
assert.throws(item, /NOT_FOUND/);
(async () => {
  payload = { ok: false };
  await assert.rejects(historyOptions.queryFn({}), /Price history is unavailable/);
  payload = { ok: true, items: [] };
  assert.equal((await historyOptions.queryFn({})).length, 0);
  console.log('PDP render regression checks passed: unavailable, cached failure, empty, loading, retry, malformed history, cached listing and resolved miss.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
