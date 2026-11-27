import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const SCREENS = resolve(__dirname, '../screens');
const COMPONENTS = resolve(__dirname, '../components');
const HOOKS = resolve(__dirname, '../hooks');

function readScreen(name: string): string {
  return readFileSync(resolve(SCREENS, name), 'utf-8');
}

function readComponent(relPath: string): string {
  return readFileSync(resolve(COMPONENTS, relPath), 'utf-8');
}

function readHook(relPath: string): string {
  return readFileSync(resolve(HOOKS, relPath), 'utf-8');
}

describe('direct-listing-detail flagship closure (spec 04_DIRECT)', () => {
  const src = readScreen('ItemDetailScreen.tsx');
  // The screen was decomposed — ItemDetailScreen.tsx is now an
  // orchestrator. Positive assertions below check the owner layer where
  // the code actually lives, not the orchestrator:
  //   hooks/itemDetail/itemDetailDerived.ts  — display-string derivation
  //   hooks/itemDetail/useItemDetailOverlays — sheet visibility state
  //   hooks/itemDetail/useItemDetailData     — server comparables query
  //   components/itemdetail/ItemDetailSheets — canonical BottomSheet set
  //   components/commerce/detail/CommerceIdentityBlock — identity wiring
  const derived = readHook('itemDetail/itemDetailDerived.ts');
  const overlays = readHook('itemDetail/useItemDetailOverlays.ts');
  const dataHook = readHook('itemDetail/useItemDetailData.ts');
  const sheets = readComponent('itemdetail/ItemDetailSheets.tsx');
  const identityBlock = readComponent('commerce/detail/CommerceIdentityBlock.tsx');

  // ── §1 Remove fabricated "interested" count ──
  describe('fabricated interested count', () => {
    // The engagement line is `signalLine` in the owner layer
    // (itemDetailDerived). It was `interestSignal` when this gate was written;
    // the name went away with the fabricated count it used to build, so the
    // gate reads the derivation that exists now.
    const signalLineMatch = derived.match(/const signalLine = \(\(\) => \{[\s\S]*?\}\)\(\);/);

    it('does not fabricate "people interested" by adding saved-to-collection to likes', () => {
      expect(signalLineMatch).toBeTruthy();
      const block = signalLineMatch![0];
      expect(block).not.toContain('isItemSavedAnywhere');
      // Nothing about whether the person saved the item may enter a count of
      // other people's behaviour.
      expect(block).not.toContain('saved');
      expect(block).not.toContain('people interested');
    });

    it('only shows truthful likes from the backend', () => {
      const block = signalLineMatch![0];
      // Each clause states what it counts, and reads as one when the number is one.
      expect(block).toContain('item.likes');
      expect(block).toContain("item.likes === 1 ? '1 person likes this'");
      expect(block).toContain('`${item.likes} people like this`');
      expect(block).toContain("Number.isSafeInteger(item.likes)");
    });
  });

  // ── §2 Remove "Demand" label ──
  describe('demand label', () => {
    it('does not label likes as "Demand"', () => {
      expect(src).not.toContain("'Demand'");
      expect(src).not.toContain('label: \'Demand\'');
    });

    it('retains truthful price insight rows', () => {
      // Owner layer: itemDetailDerived builds priceInsightRows. Labels go
      // through the flat catalogue so all locales resolve them.
      expect(derived).toContain("product.priceDrop");
      expect(derived).toContain("product.similarSoldCount");
      expect(derived).toContain("product.timeOnMarket");
    });
  });

  // ── §3 Inline public Q&A (web parity) ──
  describe('Q&A inline parity', () => {
    it('mounts the real ListingQA composer inline, capped with a sheet escape', () => {
      // Parity-v3: the ask composer posts to the PUBLIC Q&A archive
      // (/listings/:id/questions) — the old DM-only disclosure row is
      // gone. The inline block renders the newest threads (maxItems)
      // with "View all" opening the Q&A sheet archive.
      const qaSection = src.match(/<CommerceDetailSection[^>]*>[\s\S]*?<ListingQA[\s\S]*?<\/CommerceDetailSection>/);
      expect(qaSection).toBeTruthy();
      expect(qaSection![0]).toContain('<ListingQA');
      expect(qaSection![0]).toContain('flat');
      expect(qaSection![0]).toContain('maxItems={3}');
      expect(qaSection![0]).toContain('onViewAll');
      expect(qaSection![0]).toContain('overlay.open.qa()');
    });

    it('no longer routes "ask" through a DM disclosure row', () => {
      // The public composer replaced the message-seller shortcut inside
      // the Questions section — DM remains available via the seller card.
      const qaSection = src.match(/<CommerceDetailSection[^>]*>[\s\S]*?<ListingQA[\s\S]*?<\/CommerceDetailSection>/);
      expect(qaSection).toBeTruthy();
      expect(qaSection![0]).not.toContain('CommerceDetailDisclosureRow');
      expect(qaSection![0]).not.toContain('handleMessageSeller');
    });

    it('keeps the honesty gate — section only mounts when askable or questions exist', () => {
      expect(src).toContain("qaSummary?.questionCount ?? listingEngagement?.questionCount");
      expect(src).toContain("seller?.reachState !== 'suspended'");
      expect(src).toContain('isSellerBlocked');
    });

    it('has qaSheetVisible state', () => {
      // Owner layer: overlay visibility lives in useItemDetailOverlays.
      expect(overlays).toContain('qaSheetVisible');
      expect(overlays).toContain('setQaSheetVisible');
    });

    it('keeps the full archive in a canonical BottomSheet', () => {
      // The sheet remains the unbounded archive + seller answer surface;
      // the inline block is the bounded preview.
      expect(sheets).toContain('BottomSheet');
      expect(sheets).toContain('visibility.qa');
      expect(sheets).toContain('ListingQA');
      expect(overlays).toContain('qaSheetVisible');
    });
  });

  // ── §4 Discovery modules — every computed section mounts once ──
  describe('discovery density', () => {
    it('mounts remaining backend sections as honest RecommendationRails', () => {
      // Parity-v3: sections the dedicated surfaces do not own
      // (same_size_condition, better_price, complete_the_look,
      // inspired_by_saves, continue_exploring, …) render via
      // RecommendationRail, which self-omits on empty item lists.
      expect(src).toContain('pdpRecommendationRails');
      expect(src).toContain('<RecommendationRail');
      expect(src).toContain('dedicatedSectionKeys');
    });

    it('dedups sections already owned by richer surfaces', () => {
      // more_from_seller → BundleUpsellRow, seen_in_looks →
      // SeenInLooksRail, similar_style/same_brand → ItemDetailSimilarGrid
      // (only while the grid's >=3-item gate passes, else the section
      // flows into the generic rails).
      expect(src).toContain("'more_from_seller'");
      expect(src).toContain("'seen_in_looks'");
      expect(src).toContain("'similar_style'");
      expect(src).toContain("'same_brand'");
    });

    it('has no hardcoded empty recommendation rail', () => {
      expect(src).not.toContain('railItems={[]}');
    });

    it('does not render DiscoveryGrid', () => {
      // DiscoveryGrid was removed to stay within the module budget.
      // The JSX reference is removed from the screen body.
      const scrollEnd = src.indexOf('</Reanimated.ScrollView>');
      const scrollBody = src.substring(0, scrollEnd);
      expect(scrollBody).not.toContain('<DiscoveryGrid');
    });

    it('retains Bundle upsell module', () => {
      expect(src).toContain('BundleUpsellRow');
    });

    it('retains More like this module', () => {
      expect(src).toContain('More like this');
    });

    it('contains Seen in Looks rail when looks are available', () => {
      expect(src).toContain('SeenInLooksRail');
    });

    it('mounts the recently-viewed continue-browsing rail', () => {
      // Parity-v3: Vinted/eBay "Recently viewed" module fed by the
      // shared visit-history store the PDP records into.
      expect(src).toContain('ItemDetailRecentlyViewed');
      expect(src).toContain('recentlyViewed.entries');
    });
  });

  // ── §5 Family-aware identity ──
  describe('family-aware identity', () => {
    it('identity uses family="direct"', () => {
      // Owner layer: the screen composes CommerceIdentityBlock, which owns
      // the CommerceDetailIdentity wiring.
      const identityMatch = identityBlock.match(/<CommerceDetailIdentity[\s\S]*?\/>/);
      expect(identityMatch).toBeTruthy();
      expect(identityMatch![0]).toContain('family="direct"');
    });

    it('identity shows primaryValue (direct may show price)', () => {
      const identityMatch = identityBlock.match(/<CommerceDetailIdentity[\s\S]*?\/>/);
      expect(identityMatch).toBeTruthy();
      expect(identityMatch![0]).toContain('primaryValue={formattedPrice}');
    });
  });

  // ── §6 Server comparables ──
  describe('server comparables', () => {
    it('derives sold comparables from backend listings', () => {
      // Owner layer: useItemDetailData fetches comparables via the
      // authoritative server endpoint (useListingSoldComparables) and
      // itemDetailDerived consumes them for the price-insight rows.
      expect(dataHook).toContain('soldComps');
      expect(dataHook).toContain('useListingSoldComparables');
      expect(derived).toContain('soldComps');
    });

    it('requires at least 2 sold comparables', () => {
      // Owner layer: the >=2 gate lives in itemDetailDerived.
      expect(derived).toContain('sampleSize >= 2');
    });

    it('surfaces the comps freshness window when the API provides it', () => {
      // R33: the endpoint emits dateFrom/dateTo (first/last sale in the
      // evidence set). The derived row must render them via the shared
      // range formatter and degrade to the plain count label when the
      // window is absent — never a fabricated range.
      expect(derived).toContain('formatDateRange');
      expect(derived).toContain('soldComps.dateFrom');
      expect(derived).toContain('soldComps.dateTo');
      expect(derived).toContain("'comps.similarSoldWindow'");
    });
  });

  // ── §7 Engagement summary ──
  describe('engagement summary', () => {
    it('uses listingEngagement from backend', () => {
      expect(src).toContain('listingEngagement');
      expect(src).toContain('item?.engagement');
    });

    it('uses questionCount from engagement in disclosure summary', () => {
      expect(src).toContain('listingEngagement?.questionCount');
    });
  });
});
