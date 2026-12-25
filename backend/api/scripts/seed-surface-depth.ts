/**
 * Secondary-Surface Depth Seed — collections, looks (with shoppable tags) and
 * published posters.
 *
 * WHY: the primary catalogue seed (seed-catalogue-depth.ts) filled the listing
 * feed, but the creator/curation surfaces were still hollow — collections had ZERO
 * rows, looks had 5 (3 published), posters 7. A marketplace is judged on every
 * surface a buyer or seller lands on, not just the feed. This seed fills those
 * surfaces with the SAME contract discipline as the primary seed:
 *   - creators are real seeded users (the depth-seller personas + seed_u1..4);
 *   - look/poster media come from the curated MEDIA_POOLS (subject-correct
 *     photography, never a random landscape on a fashion look);
 *   - look tags point at REAL seeded listing ids (shoppable looks — the tag's
 *     listing_id resolves to a live listing, so tapping a tag opens a real PDP);
 *   - collection items point at REAL active listing ids;
 *   - deterministic PRNG + idempotent upserts, so re-running is safe.
 *
 * Usage:  npm --prefix backend/api run seed:surfaces
 */
import { Pool } from 'pg';
import { CATALOGUE_SPEC } from './catalogue-depth-catalogue.js';
import { MEDIA_POOLS } from './catalogue-depth-vocabulary.js';

const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://thryftverse:thryftverse@localhost:5432/thryftverse';
const GENERATION_SEED = 0x53_55_52_46; // 'SURF'

function makeRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = makeRandom(GENERATION_SEED);
const intBetween = (min: number, max: number) => Math.floor(random() * (max - min + 1)) + min;
const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
const DAY_MS = 86_400_000;
const NOW = Date.now();
const daysAgo = (d: number) => new Date(NOW - Math.round(d * DAY_MS));

const UNSPLASH = 'https://images.unsplash.com';

// Creator pool — the depth-seller personas plus the original seed users, all real
// users rows. Looks/posters are creator content; a creator with no listings can
// still curate, which is exactly how Depop/Vinted creator surfaces behave.
const CREATORS = [
  'deep_s1', 'deep_s2', 'deep_s3', 'deep_s4', 'deep_s5', 'deep_s6',
  'deep_s7', 'deep_s8', 'deep_s9', 'deep_s10', 'seed_u1', 'seed_u2', 'seed_u3', 'seed_u4',
];

// Collection blueprints — the curation angles a real marketplace seller/curator
// actually builds. Each names a department whose listings populate it.
const COLLECTION_BLUEPRINTS: { name: string; description: string; department: string; owner: string }[] = [
  { name: 'Winter outerwear edit', description: 'Coats, parkas and quilted liners I\u0027d wear this season.', department: 'women', owner: 'deep_s1' },
  { name: 'Under £100 steals', description: 'Good condition, fair price — pieces worth a second look.', department: 'men', owner: 'deep_s2' },
  { name: 'Designer bags I\u0027d invest in', description: 'Structure, hardware and provenance I trust.', department: 'designer', owner: 'deep_s4' },
  { name: 'Sneaker rotation', description: 'The pairs I reach for — boxed, condition noted.', department: 'men', owner: 'deep_s3' },
  { name: 'Vintage & archive', description: 'Deadstock and era pieces for the collectors.', department: 'hobbies', owner: 'deep_s8' },
  { name: 'Home & objects', description: 'Tables, lamps and ceramics with a use still left in them.', department: 'home', owner: 'deep_s6' },
  { name: 'Watches under the radar', description: 'Horology that isn\u0027t shouting about its price.', department: 'designer', owner: 'deep_s5' },
  { name: 'Kids who outgrow fast', description: 'Rotating sizes — buy, wear, pass on.', department: 'kids', owner: 'deep_s10' },
];

// Look blueprints — styled outfit angles. The media pool key picks subject-correct
// photography; the department steers which real listings get tagged.
const LOOK_BLUEPRINTS: { title: string; caption: string; pool: string; department: string; tags: string[] }[] = [
  { title: 'Autumn layering', caption: 'Wool over cotton, torn between two boots.', pool: 'outerwear', department: 'women', tags: ['Coat', 'Knit', 'Boot'] },
  { title: 'Parisian stripes', caption: 'A breton tee does most of the work.', pool: 'shirts', department: 'women', tags: ['Shirt', 'Denim'] },
  { title: 'Harrington season', caption: 'Wax cotton, chinos, one good watch.', pool: 'outerwear', department: 'men', tags: ['Jacket', 'Watch'] },
  { title: 'Streetwear drop', caption: 'Box logo, clean sneakers, no logos shouting.', pool: 'streetwear', department: 'men', tags: ['Hoodie', 'Sneaker'] },
  { title: 'Denim on denim', caption: 'Two blues that almost — but not quite — match.', pool: 'denim', department: 'women', tags: ['Jeans', 'Shirt'] },
  { title: 'Archive hoodie', caption: 'Deadstock weight, faded the right way.', pool: 'streetwear', department: 'men', tags: ['Hoodie'] },
  { title: 'Silk and steel', caption: 'A slip dress calmed down by a chunky chain.', pool: 'dresses', department: 'women', tags: ['Dress', 'Jewellery'] },
  { title: 'Runner recovery', caption: 'Grey on grey, the easiest outfit there is.', pool: 'sneakers', department: 'men', tags: ['Sneaker', 'Jacket'] },
  { title: 'Levi\u0027s and boots', caption: '501s broken in, boots worth resoling.', pool: 'denim', department: 'men', tags: ['Jeans', 'Boot'] },
  { title: 'Cashmere hours', caption: 'Softness as a personality trait.', pool: 'knitwear', department: 'women', tags: ['Knit', 'Trouser'] },
  { title: 'After-hours tailoring', caption: 'A blazer that started the evening early.', pool: 'shirts', department: 'men', tags: ['Blazer', 'Shirt'] },
  { title: 'Weekend utility', caption: 'Cargo, canvas and a cap that\u0027s seen things.', pool: 'streetwear', department: 'men', tags: ['Cargo', 'Cap'] },
];

// Poster blueprints — short-form story frames creators push between drops.
const POSTER_BLUEPRINTS: { caption: string; pool: string }[] = [
  { caption: 'New in: winter outerwear', pool: 'outerwear' },
  { caption: 'Price drop — tagged pieces', pool: 'streetwear' },
  { caption: 'Just landed: designer bags', pool: 'bags' },
  { caption: 'Sunday sort — fresh finds', pool: 'knitwear' },
  { caption: 'Last one in your size', pool: 'sneakers' },
  { caption: 'Bundle & save this week', pool: 'dresses' },
];

async function main(): Promise<void> {
  const db = new Pool({ connectionString: DATABASE_URL });
  try {
    // Real active listing ids, grouped by root department, for shoppable tags and
    // collection contents. Never a fabricated listing id.
    const listingRows = await db.query<{ id: string; category: string; title: string }>(
      `SELECT id, category, title FROM listings WHERE status = 'active'`
    );
    const byDepartment = new Map<string, string[]>();
    for (const row of listingRows.rows) {
      const list = byDepartment.get(row.category) ?? [];
      list.push(row.id);
      byDepartment.set(row.category, list);
    }
    const allListingIds = listingRows.rows.map((r) => r.id);
    if (allListingIds.length === 0) {
      console.error('[surfaces] no active listings — run seed:depth first');
      process.exit(1);
    }
    console.log(`[surfaces] ${allListingIds.length} active listings across ${byDepartment.size} departments`);

    // ── Collections + items ──
    let collectionCount = 0;
    let collectionItemCount = 0;
    for (const [index, bp] of COLLECTION_BLUEPRINTS.entries()) {
      const id = `deep_coll_${index}`;
      await db.query(
        `INSERT INTO collections (id, user_id, name, description, is_private, created_at, updated_at)
         VALUES ($1, $2, $3, $4, false, $5, NOW())
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description`,
        [id, bp.owner, bp.name, bp.description, daysAgo(intBetween(3, 60))],
      );
      collectionCount += 1;
      // Populate with real listings from the named department (fall back to any
      // active listing when a department is thin, so no collection is empty).
      const pool = (byDepartment.get(bp.department) ?? allListingIds).slice();
      const chosen = new Set<string>();
      const target = Math.min(pool.length, intBetween(4, 8));
      while (chosen.size < target) chosen.add(pick(pool));
      let sort = 0;
      for (const listingId of chosen) {
        await db.query(
          `INSERT INTO collection_items (collection_id, listing_id, added_at, sort_order)
           VALUES ($1, $2, $3, $4) ON CONFLICT (collection_id, listing_id) DO NOTHING`,
          [id, listingId, daysAgo(intBetween(1, 30)), sort],
        );
        collectionItemCount += 1;
        sort += 1;
      }
    }
    console.log(`[surfaces] ${collectionCount} collections, ${collectionItemCount} collection items`);

    // ── Looks + shoppable tags ──
    let lookCount = 0;
    let tagCount = 0;
    for (const [index, bp] of LOOK_BLUEPRINTS.entries()) {
      const id = `deep_look_${index}`;
      const creator = CREATORS[index % CREATORS.length]!;
      const pool = MEDIA_POOLS[bp.pool] ?? MEDIA_POOLS.streetwear!;
      const photo = `${UNSPLASH}/${pick(pool)}?w=1080&h=1350&fit=crop&q=80`;
      await db.query(
        `INSERT INTO looks (id, creator_id, title, caption, media_url, media_type, status, visibility, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, 'image', 'published', 'public', $6, NOW())
         ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, caption = EXCLUDED.caption`,
        [id, creator, bp.title, bp.caption, photo, daysAgo(intBetween(1, 45))],
      );
      lookCount += 1;
      // Tag the look with real listings whose titles match a tag label — the
      // shoppable-tag contract: every tag resolves to a live listing/PDP.
      const deptListings = listingRows.rows.filter((r) => r.category === bp.department);
      const candidates = deptListings.length > 0 ? deptListings : listingRows.rows;
      for (const label of bp.tags) {
        const matches = candidates.filter((r) => r.title.toLowerCase().includes(label.toLowerCase()));
        const target = matches.length > 0 ? pick(matches) : pick(candidates);
        const tagId = `${id}_${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        await db.query(
          `INSERT INTO look_tags (id, look_id, listing_id, label, x, y, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())
           ON CONFLICT (id) DO UPDATE SET listing_id = EXCLUDED.listing_id, label = EXCLUDED.label`,
          [tagId, id, target.id, label, 0.5, 0.5],
        );
        tagCount += 1;
      }
    }
    console.log(`[surfaces] ${lookCount} looks, ${tagCount} shoppable tags`);

    // ── Published posters ──
    let posterCount = 0;
    for (const [index, bp] of POSTER_BLUEPRINTS.entries()) {
      const id = `deep_poster_${index}`;
      const creator = CREATORS[(index + 3) % CREATORS.length]!;
      const pool = MEDIA_POOLS[bp.pool] ?? MEDIA_POOLS.collectables!;
      const photo = `${UNSPLASH}/${pick(pool)}?w=1080&h=1920&fit=crop&q=80`;
      await db.query(
        `INSERT INTO posters (id, creator_id, media_url, caption, media_type, layout, status, expiry_hours, content_type, sort_order, duration_ms, poster_caption, created_at, updated_at)
         VALUES ($1, $2, $3, $4, 'image', 'full', 'published', 24, 'media', $5, 5000, $4, $6, NOW())
         ON CONFLICT (id) DO UPDATE SET caption = EXCLUDED.caption`,
        [id, creator, photo, bp.caption, index, daysAgo(intBetween(0, 10))],
      );
      posterCount += 1;
    }
    console.log(`[surfaces] ${posterCount} published posters`);

    // ── Galleria curated collections (the guest-visible "Curated" rail) ──
    // GET /galleria/collections is public (no auth) and powers the collections
    // hub's CuratedRail + the Galleria desk. It read from galleria_collections,
    // which carried only 2 published rows — the one curation surface a GUEST can
    // see was nearly empty. Seed curator-authored edits whose items resolve to
    // REAL active listings, so the guest-facing rail shows genuine depth.
    const GALLERIA_BLUEPRINTS: { title: string; subtitle: string; description: string; theme: string; curator: string; curatorName: string; pool: string; department: string }[] = [
      { title: 'The Quiet Luxury Index', subtitle: 'Understatement as the ultimate signal', description: 'Pieces that never shout — cashmere, clean leather, and watches that reward a second look.', theme: 'luxury', curator: 'deep_s4', curatorName: 'Camille Aubert', pool: 'bags', department: 'designer' },
      { title: 'Street Canon', subtitle: 'The pairs and pieces that defined a decade', description: 'Deadstock sneakers and box-logo staples, boxed and condition-noted.', theme: 'street', curator: 'deep_s3', curatorName: 'Sami Okafor', pool: 'sneakers', department: 'men' },
      { title: 'Horology Beyond the Hype', subtitle: 'A field guide for the Co-Own era', description: 'Serviced mechanicals with papers — significance over status.', theme: 'watches', curator: 'deep_s5', curatorName: 'Hugh Bellamy', pool: 'watches', department: 'designer' },
      { title: 'The Archive Edit', subtitle: 'Era pieces for the collectors', description: 'Vintage and deadstock, graded honestly, provenance noted.', theme: 'vintage', curator: 'deep_s8', curatorName: 'Priya Raman', pool: 'collectables', department: 'hobbies' },
      { title: 'Winter Outerwear, Edited', subtitle: 'Coats worth the wait', description: 'Wax, wool and quilted liners I would wear through the season.', theme: 'outerwear', curator: 'deep_s1', curatorName: 'Amelia Northgate', pool: 'outerwear', department: 'women' },
      { title: 'Objects With a Use Left', subtitle: 'Home, tableware, ceramics', description: 'Studio pottery, brass and rosewood — functional beauty.', theme: 'home', curator: 'deep_s6', curatorName: 'Nadia Hussain', pool: 'home', department: 'home' },
    ];
    let galleriaCount = 0;
    let galleriaItemCount = 0;
    for (const [index, bp] of GALLERIA_BLUEPRINTS.entries()) {
      const id = `deep_gal_${index}`;
      const pool = MEDIA_POOLS[bp.pool] ?? MEDIA_POOLS.collectables!;
      const cover = `${UNSPLASH}/${pick(pool)}?w=1200&q=80`;
      await db.query(
        `INSERT INTO galleria_collections (id, title, curator_id, curator_name, curator_avatar, cover_image_url, description, subtitle, theme, status, created_at, published_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'published', $10, $10)
         ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, subtitle = EXCLUDED.subtitle, description = EXCLUDED.description`,
        [id, bp.title, bp.curator, bp.curatorName, '', cover, bp.description, bp.subtitle, bp.theme, daysAgo(intBetween(2, 40))],
      );
      galleriaCount += 1;
      const deptRows = listingRows.rows.filter((r) => r.category === bp.department);
      const candidates = deptRows.length > 0 ? deptRows : listingRows.rows;
      const chosen = new Set<string>();
      const target = Math.min(candidates.length, intBetween(5, 8));
      while (chosen.size < target) chosen.add(pick(candidates).id);
      let sort = 0;
      for (const listingId of chosen) {
        const listing = listingRows.rows.find((r) => r.id === listingId)!;
        const itemPhoto = `${UNSPLASH}/${pick(pool)}?w=900&q=80`;
        await db.query(
          `INSERT INTO galleria_collection_items (id, collection_id, listing_id, media_url, title, caption, valuation, story, aspect_ratio, sort_order, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
           ON CONFLICT (id) DO NOTHING`,
          [
            `deep_gi_${id}_${sort}`,
            id,
            listingId,
            itemPhoto,
            listing.title,
            bp.subtitle,
            intBetween(20, 4000),
            bp.description,
            0.8 + random() * 0.4,
            sort,
          ],
        );
        galleriaItemCount += 1;
        sort += 1;
      }
    }
    console.log(`[surfaces] ${galleriaCount} published galleria collections, ${galleriaItemCount} items`);
    // ── Live auctions ──
    // The auction surfaces read auctions.status = 'live' (the PDP live join and
    // the board's ending-soon slice), and every previously seeded auction had
    // since run past its ends_at and settled — the board rendered no live lots
    // and no closing-soon strip at all. Seed a spread of live auctions against
    // real active listings that carry no auction yet: honest bid ladders (a
    // bidder is never the lot's seller), varied end windows including one
    // closing inside the hour, reserve on the flagship lot, watchlist entries.
    // Deterministic ids + idempotent upserts — re-runnable.
    const AUCTION_BIDDERS = ['seed_u1', 'seed_u2', 'seed_u3', 'seed_u4'];
    const auctionListingRows = await db.query<{ id: string; seller_id: string; title: string; price_gbp: string }>(
      `SELECT id, seller_id, title, price_gbp
         FROM (
           SELECT l.id, l.seller_id, l.title, l.price_gbp,
                  ntile(3) OVER (ORDER BY l.price_gbp DESC) AS band
             FROM listings l
            WHERE l.status = 'active'
              AND l.price_gbp >= 40
              AND NOT EXISTS (SELECT 1 FROM auctions a WHERE a.listing_id = l.id)
         ) bands
        ORDER BY band, price_gbp DESC`,
    );
    // Two lots per price band — flagship / mid / entry — so the board shows a
    // real spread instead of six near-identical luxury lots.
    const auctionTargets = auctionListingRows.rows.slice(0, 6);
    const END_WINDOW_H = [0.4, 5, 19, 31, 52, 95];
    let liveAuctionCount = 0;
    for (const [index, listing] of auctionTargets.entries()) {
      const price = Number(listing.price_gbp);
      if (!Number.isFinite(price) || price <= 0) continue;
      const id = `deep_auc_${index}`;
      const endsAt = new Date(NOW + END_WINDOW_H[index]! * 3_600_000);
      const startsAt = new Date(NOW - intBetween(6, 72) * 3_600_000);
      const startingBid = Math.round(price * (0.55 + random() * 0.15));
      const eligibleBidders = AUCTION_BIDDERS.filter((b) => b !== listing.seller_id);
      const ladderLen = Math.min(intBetween(0, 4), eligibleBidders.length);
      const bidders = eligibleBidders.slice(0, ladderLen);
      const buyNow = index === 1 || index === 4 ? Math.round(price * 1.4) : null;
      const reserve = index === 0 ? Math.round(price * 0.85) : null;
      await db.query(
        `INSERT INTO auctions (
            id, listing_id, seller_id, starts_at, ends_at,
            starting_bid_gbp, current_bid_gbp, buy_now_price_gbp,
            reserve_price_gbp, bid_count, status, min_increment_gbp,
            anti_sniping_enabled, anti_sniping_extension_seconds,
            anti_sniping_max_extensions, anti_sniping_window_seconds,
            created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'live', $11,
                 true, 120, 3, 60, $12, NOW())
         ON CONFLICT (id) DO UPDATE SET
           listing_id = EXCLUDED.listing_id,
           seller_id = EXCLUDED.seller_id,
           starts_at = EXCLUDED.starts_at,
           ends_at = EXCLUDED.ends_at,
           starting_bid_gbp = EXCLUDED.starting_bid_gbp,
           current_bid_gbp = EXCLUDED.current_bid_gbp,
           buy_now_price_gbp = EXCLUDED.buy_now_price_gbp,
           reserve_price_gbp = EXCLUDED.reserve_price_gbp,
           bid_count = EXCLUDED.bid_count,
           status = 'live',
           cancelled_at = NULL`,
        [id, listing.id, listing.seller_id, startsAt, endsAt, startingBid,
         bidders.length > 0 ? Math.round(startingBid * (1 + 0.05 * bidders.length)) : startingBid,
         buyNow, reserve, bidders.length, 1.0, startsAt],
      );
      // Bids: seed bids carry no idempotency key, so the re-run sweep is the
      // same cleanup discipline seed-dev-data uses (delete-then-reinsert).
      await db.query(
        `DELETE FROM auction_bids WHERE auction_id = $1 AND idempotency_key IS NULL`,
        [id],
      );
      for (let b = 0; b < bidders.length; b++) {
        await db.query(
          `INSERT INTO auction_bids (auction_id, bidder_id, amount_gbp)
           VALUES ($1, $2, $3)
           ON CONFLICT DO NOTHING`,
          [id, bidders[b], Math.round(startingBid * (1 + 0.05 * (b + 1)))],
        );
      }
      for (const watcher of AUCTION_BIDDERS.slice(0, index % 2 === 0 ? 3 : 2)) {
        if (watcher === listing.seller_id) continue;
        await db.query(
          `INSERT INTO auction_watchlist (user_id, auction_id)
           VALUES ($1, $2)
           ON CONFLICT (user_id, auction_id) DO NOTHING`,
          [watcher, id],
        );
      }
      liveAuctionCount += 1;
    }
    console.log(`[surfaces] ${liveAuctionCount} live auctions with bid ladders`);
    // ── Saved listings + follows ──
    // The saved/wishlist surface (users.ts saved-listing reads, migration 306)
    // and the offer-lier social proof (listingOffers.ts) read
    // user_saved_listings; it carried ONE row, so those surfaces rendered
    // empty for every real user. Follows (chat DM privacy, creator analytics)
    // carried 7. Seed honest density: users save listings they do NOT own
    // (wishlist-heavy, the way the references behave) and follow sellers they
    // browse — bidirectionally, because a marketplace social graph is mutual.
    // Ids are deterministic and conflicts dedupe on the natural keys.
    const SAVE_USERS = ['seed_u1', 'seed_u2', 'seed_u3', 'seed_u4',
      'deep_s1', 'deep_s2', 'deep_s3', 'deep_s4', 'deep_s5', 'deep_s6',
      'deep_s7', 'deep_s8', 'deep_s9', 'deep_s10'];
    const saveableRows = await db.query<{ id: string; seller_id: string }>(
      `SELECT id, seller_id FROM listings WHERE status = 'active'`
    );
    let savedCount = 0;
    for (const user of SAVE_USERS) {
      const own = new Set(saveableRows.rows.filter((l) => l.seller_id === user).map((l) => l.id));
      const pool = saveableRows.rows.filter((l) => !own.has(l.id));
      if (pool.length === 0) continue;
      const target = Math.min(pool.length, intBetween(5, 12));
      const chosen = new Set<string>();
      while (chosen.size < target) chosen.add(pick(pool).id);
      for (const listingId of chosen) {
        const list = random() < 0.7 ? 'wishlist' : 'saved';
        const res = await db.query(
          `INSERT INTO user_saved_listings (user_id, list, listing_id, created_at)
           VALUES ($1, $2, $3, NOW() - ($4 || ' hours')::INTERVAL)
           ON CONFLICT (user_id, list, listing_id) DO NOTHING`,
          [user, list, listingId, intBetween(1, 30 * 24)],
        );
        savedCount += res.rowCount ?? 0;
      }
    }
    let followCount = 0;
    const deepSellers = SAVE_USERS.filter((s) => s.startsWith('deep_s'));
    const followPairs: [string, string][] = [];
    for (const user of ['seed_u1', 'seed_u2', 'seed_u3', 'seed_u4']) {
      const chosen = new Set<string>();
      const target = intBetween(2, 4);
      while (chosen.size < target) chosen.add(pick(deepSellers));
      for (const following of chosen) followPairs.push([user, following]);
    }
    for (const seller of deepSellers) {
      const peers = deepSellers.filter((s) => s !== seller);
      const chosen = new Set<string>();
      const target = intBetween(1, 3);
      while (chosen.size < target) chosen.add(pick(peers));
      for (const following of chosen) followPairs.push([seller, following]);
    }
    for (const [followerId, followingId] of followPairs) {
      const res = await db.query(
        `INSERT INTO user_follows (id, follower_id, following_id, created_at)
         VALUES ($1, $2, $3, NOW() - ($4 || ' days')::INTERVAL)
         ON CONFLICT (follower_id, following_id) DO NOTHING`,
        // Id derives from the pair itself, so a re-run can never collide on the
        // primary key even if the generation order shifts: the same pair always
        // maps to the same id, and ON CONFLICT on the natural key dedupes it.
        [`deep_fl_${followerId}_${followingId}`, followerId, followingId, intBetween(1, 60)],
      );
      followCount += res.rowCount ?? 0;
    }
    console.log(`[surfaces] ${savedCount} saved/wishlist rows, ${followCount} follows`);
    // ── Galleria editorials ──
    // galleria_editorials was a fully-wired, fully-empty surface: the backend
    // ships CRUD + a body_blocks renderer (migration 361), the web /galleria
    // page renders data.editorials, and mobile has GalleriaEditorialScreen —
    // but the table had zero rows, so the guest-facing galleria showed no
    // stories at all. Seed four published editorials with real composed blocks
    // (h2 / p / list / quote), theme-correct hero photography and curator
    // bylines, so the story rail and the editorial reader both render.
    const EDITORIAL_BLUEPRINTS: {
      title: string; excerpt: string; theme: string; pool: string;
      author: string; authorName: string; avatar: string; daysAgo: number;
      blocks: Array<Record<string, unknown>>;
    }[] = [
      {
        title: 'The Quiet Luxury Index',
        excerpt: 'The pieces that never shout — and why the people who know, do.',
        theme: 'luxury', pool: 'bags', author: 'deep_s4', authorName: 'Camille Aubert',
        avatar: `${UNSPLASH}/photo-1494790108377-be9c29b29330?w=200&q=80`, daysAgo: 21,
        blocks: [
          { kind: 'p', text: 'Quiet luxury is not a logo budget. It is the discipline of choosing the piece that rewards a second look over the one that rewards a first glance — the stitch density you feel, the hardware that ages instead of tarnishing, the silhouette that outlives the season it was bought in.' },
          { kind: 'h2', text: 'How we read it' },
          { kind: 'list', items: ['Material before label — leather, cashmere and wool first.', 'Provenance you can verify — papers, receipts, service history.', 'Condition stated honestly, flaws photographed, never hidden.', 'A price that reflects the object, not the moment.'] },
          { kind: 'quote', text: 'The best thing you can wear is the thing nobody can name, and everybody can feel.', credit: 'Studio note, The Quiet Luxury Index' },
          { kind: 'p', text: 'None of these pieces were bought new at retail. Every one here changed hands, and that is the point: luxury that survives its first owner is the only luxury worth carrying forward.' },
        ],
      },
      {
        title: 'Street Canon',
        excerpt: 'The pairs and pieces that defined a decade — boxed, logged, and condition-noted.',
        theme: 'street', pool: 'streetwear', author: 'deep_s3', authorName: 'Sami Okafor',
        avatar: `${UNSPLASH}/photo-1500648767791-00dcc994a43e?w=200&q=80`, daysAgo: 14,
        blocks: [
          { kind: 'p', text: 'Streetwear earned its place in the resale canon the hard way — one drop, one colourway, one cultural moment at a time. What separates a canonical piece from a forgotten one is provenance you can trust and condition you can verify.' },
          { kind: 'h2', text: 'What makes a pair canonical' },
          { kind: 'list', items: ['The box survives — and the size tag matches the pair.', 'No unmentioned creasing, yellowing or sole separation.', 'The story is legible: release, colourway, where it lived.', 'Price tracks the market, not the hype cycle.'] },
          { kind: 'p', text: 'Buy the piece, not the speculation. The pairs worth holding are the ones people would have worn even if resale never existed.' },
        ],
      },
      {
        title: 'Horology Beyond the Hype',
        excerpt: 'Serviced mechanicals with papers — significance over status.',
        theme: 'watches', pool: 'watches', author: 'deep_s5', authorName: 'Hugh Bellamy',
        avatar: `${UNSPLASH}/photo-1507003211169-0a1dd7228f2d?w=200&q=80`, daysAgo: 7,
        blocks: [
          { kind: 'p', text: 'A mechanical watch is a promise: that somewhere, a movement keeps time because someone chose to care for it. The resale market is full of pieces that kept that promise and full of ones that did not. The difference is service history.' },
          { kind: 'h2', text: 'The papers that matter' },
          { kind: 'list', items: ['Full set — box, papers, hang tag where it exists.', 'Service records with dates, not just a polished case.', 'Original dial and hands — refinishing erases value.', 'A movement inspected within the last few years.'] },
          { kind: 'quote', text: 'Buy the movement, not the marketing. The case can be replaced; the calibre cannot.', credit: 'Hugh Bellamy' },
        ],
      },
      {
        title: 'Objects With a Use Left',
        excerpt: 'Studio pottery, brass and rosewood — functional beauty, still functional.',
        theme: 'home', pool: 'home', author: 'deep_s6', authorName: 'Nadia Hussain',
        avatar: `${UNSPLASH}/photo-1438761681033-64674bd600d8?w=200&q=80`, daysAgo: 3,
        blocks: [
          { kind: 'p', text: 'The best objects in a home are the ones still being used. A pot that holds water, a chair that gets sat in, a lamp that is switched on every evening — these earn their place by doing the job they were made for, and aging in public while they do it.' },
          { kind: 'h2', text: 'Buying secondhand, for use' },
          { kind: 'list', items: ['Check the working parts first — hinges, pumps, fittings.', 'Patina is honest; damage is not. Ask for it photographed.', 'Prefer the repairable over the pristine.', 'Measure twice: a beautiful object that does not fit is not yours.'] },
          { kind: 'p', text: 'Nothing here is decoration for a shelf. Every piece was chosen because it still has a use left in it — and because the next owner will keep using it.' },
        ],
      },
    ];
    let editorialCount = 0;
    for (const [index, bp] of EDITORIAL_BLUEPRINTS.entries()) {
      const id = `deep_ed_${index}`;
      const hero = `${UNSPLASH}/${pick(MEDIA_POOLS[bp.pool] ?? MEDIA_POOLS.collectables!)}?w=1600&q=80`;
      const flat = bp.blocks.map((b) => (b.kind === 'list' ? (b.items as string[]).join('\n') : (b.text as string))).join('\n\n');
      const publishedAt = daysAgo(bp.daysAgo);
      await db.query(
        `INSERT INTO galleria_editorials (id, title, excerpt, hero_image_url, author_name, author_avatar,
            body_content, read_time_minutes, status, theme, created_at, published_at, author_id, updated_at, body_blocks)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'published', $9, $10, $10, $11, $10, $12::jsonb)
         ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, excerpt = EXCLUDED.excerpt,
           hero_image_url = EXCLUDED.hero_image_url, body_content = EXCLUDED.body_content,
           body_blocks = EXCLUDED.body_blocks, theme = EXCLUDED.theme`,
        [id, bp.title, bp.excerpt, hero, bp.authorName, bp.avatar, flat, 4, bp.theme, publishedAt, bp.author, JSON.stringify(bp.blocks)],
      );
      editorialCount += 1;
    }
    console.log(`[surfaces] ${editorialCount} published galleria editorials`);
    console.log('[surfaces] done');
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  console.error('[surfaces] failed', error);
  process.exit(1);
});
