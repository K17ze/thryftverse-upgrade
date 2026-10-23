/**
 * Media-department fixtures — live shopping sessions, Galleria editorial
 * surfaces and poster slides. Kept separate from fixtures.ts (owned by
 * another department); same unsplash curation so media stays real.
 */

const img = (id: string, w = 1200) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=80`;

const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

// ============================================================================
// LIVE SHOPPING
// ============================================================================

export type LiveSessionStatus = 'live' | 'upcoming' | 'ended';

export interface LiveSession {
  id: string;
  title: string;
  sellerId: string;
  coverUri: string;
  /** w/h */
  aspectRatio: number;
  /** Natural pixel dims of the thumbnail file — null/absent when the
   *  stream API doesn't project them (today: always absent; the tile
   *  slots stay authored rungs). Same contract as `Look.coverWidth` —
   *  never fabricated. */
  coverWidth?: number | null;
  coverHeight?: number | null;
  status: LiveSessionStatus;
  viewers?: number;
  scheduledAt?: string;
  /** minutes — replays only */
  durationMinutes?: number;
  category?: string;
  // ── Live-mode extras (services/live.ts) — absent on fixture rows ──
  sellerName?: string;
  sellerAvatar?: string;
  sellerVerified?: boolean;
  /** Wave-38-B host trust projection — the published-review aggregate +
   *  seller_trust_evidence tier. null/absent = no visible reviews or no
   *  tier claim; surfaces render the field only when it exists. */
  hostRating?: number | null;
  hostReviewCount?: number | null;
  hostTier?: string | null;
  likeCount?: number;
  startedAt?: string;
  endedAt?: string;
  currentItemTitle?: string;
  currentBid?: number;
  recordingUrl?: string | null;
  recordingEnabled?: boolean;
  isFollowing?: boolean;
  reminderSet?: boolean;
  isDemo?: boolean;
}

export const LIVE_SESSIONS: LiveSession[] = [
  {
    id: 'live-1',
    title: 'Archive designer drop — Margiela, Helmut Lang, early Raf',
    sellerId: 'u5',
    coverUri: img('photo-1441986300917-64674bd600d8'),
    aspectRatio: 16 / 10,
    status: 'live',
    viewers: 1284,
    category: 'Designer',
  },
  {
    id: 'live-2',
    title: 'Sunday sneaker heat — Jordan 1s, Sambas, 550s',
    sellerId: 'u3',
    coverUri: img('photo-1552346154-21d32810aba3'),
    aspectRatio: 16 / 10,
    status: 'live',
    viewers: 862,
    category: 'Sneakers',
  },
  {
    id: 'live-3',
    title: 'Quiet luxury knitwear — cashmere under £130',
    sellerId: 'u1',
    coverUri: img('photo-1434389677669-e08b4cac3105'),
    aspectRatio: 4 / 5,
    status: 'upcoming',
    scheduledAt: inHours(5),
    category: 'Women',
  },
  {
    id: 'live-4',
    title: 'Vintage tees & band merch — single stitch only',
    sellerId: 'u5',
    coverUri: img('photo-1523381210434-271e8be1f52b'),
    aspectRatio: 4 / 5,
    status: 'upcoming',
    scheduledAt: inHours(26),
    category: 'Vintage',
  },
  {
    id: 'live-5',
    title: 'Late-summer dresses — silk, linen, bias cuts',
    sellerId: 'u6',
    coverUri: img('photo-1496747611176-843222e1e57c'),
    aspectRatio: 4 / 5,
    status: 'upcoming',
    scheduledAt: inHours(52),
    category: 'Women',
  },
  {
    id: 'live-6',
    title: 'The coat edit — Max Mara, Toteme, The Row',
    sellerId: 'u6',
    coverUri: img('photo-1544022613-e87ca75a784a'),
    aspectRatio: 4 / 5,
    status: 'ended',
    durationMinutes: 47,
    endedAt: inHours(-6),
    // Recorded replay — a stable public CC0 test clip lets fixture builds
    // exercise the real /live/[id]/replay VOD path end to end (same
    // disclosure rule as mobile's demo recordingUrl). Codec-safe webm/mp4
    // so even headless/codec-free players reach the playing state.
    recordingEnabled: true,
    recordingUrl:
      'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/friday.mp4',
    category: 'Women',
  },
  {
    id: 'live-7',
    title: 'Bag evening — Chanel flap, Park tote, vintage finds',
    sellerId: 'u1',
    coverUri: img('photo-1584917865442-de89df76afd3'),
    aspectRatio: 4 / 5,
    status: 'ended',
    durationMinutes: 63,
    endedAt: inHours(-30),
    recordingEnabled: true,
    recordingUrl:
      'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.webm',
    category: 'Bags',
  },
  {
    id: 'live-8',
    title: 'Workwear & denim — Carhartt, Levi\u2019s, Acne',
    sellerId: 'u2',
    coverUri: img('photo-1520975954732-35dd22299614'),
    aspectRatio: 4 / 5,
    status: 'ended',
    durationMinutes: 38,
    endedAt: inHours(-1),
    // Recording was enabled but egress hasn't persisted a URL yet —
    // exercises the honest "replay is being prepared" state.
    recordingEnabled: true,
    recordingUrl: null,
    category: 'Men',
  },
  {
    id: 'live-9',
    title: 'Accessories hour — watches, scarves, eyewear',
    sellerId: 'u3',
    coverUri: img('photo-1523170335258-f5ed11844a49'),
    aspectRatio: 4 / 5,
    status: 'ended',
    durationMinutes: 52,
    endedAt: inHours(-70),
    // Never recorded — the replay route renders the honest no-recording
    // state rather than a dead player.
    category: 'Accessories',
  },
];

// ============================================================================
// GALLERIA — editorial landing
// ============================================================================

export interface GalleriaHero {
  kicker: string;
  headline: string;
  subline: string;
  mediaUri: string;
  /** Natural pixel dims of the hero file — absent when unmeasured. */
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  focalPoint?: { x: number; y: number };
}

export const GALLERIA_HERO: GalleriaHero = {
  kicker: 'Issue 04 · From the desk',
  headline: 'Two prices,\none blazer',
  subline:
    'Every struck-through price in this issue was typed by a seller into one field of the sell form. What that gap is made of, and what a price means when nobody has to account for it.',
  mediaUri: img('photo-1490481651871-ab68de25d43d', 1800),
  focalPoint: { x: 0.5, y: 0.32 },
};

export interface GalleriaCollection {
  id: string;
  title: string;
  dek: string;
  coverUri: string;
  aspectRatio: number;
  /** Natural pixel dims of the cover file — absent when unmeasured. */
  coverWidth?: number | null;
  coverHeight?: number | null;
  focalPoint?: { x: number; y: number };
  listingIds: string[];
}

export const GALLERIA_COLLECTIONS: GalleriaCollection[] = [
  {
    id: 'gc-1',
    title: 'The Archive Rail',
    dek: 'Six pieces whose listings describe construction before mood — a canvas front, a single-stitch hem, a button fly.',
    coverUri: img('photo-1469334031218-e382a71b716b'),
    aspectRatio: 4 / 5,
    listingIds: ['l15', 'l20', 'l16', 'l5', 'l26', 'l7'],
  },
  {
    id: 'gc-2',
    title: 'Fibre First',
    dek: 'Cashmere, mohair and bias-cut silk: the pieces here that name their cloth, and what naming it does to a price.',
    coverUri: img('photo-1539533018447-63fcce2678e3'),
    aspectRatio: 4 / 5,
    focalPoint: { x: 0.5, y: 0.3 },
    listingIds: ['l14', 'l23', 'l9', 'l21', 'l6', 'l12'],
  },
  {
    id: 'gc-3',
    title: 'The Sneaker Shelf',
    dek: 'Three pairs from one seller, each stating the wear it actually has and what its box is missing.',
    coverUri: img('photo-1552346154-21d32810aba3'),
    aspectRatio: 4 / 5,
    focalPoint: { x: 0.5, y: 0.6 },
    listingIds: ['l4', 'l24', 'l13'],
  },
];

// ============================================================================
// GALLERIA — magazine depth: bylines, editorials, featured assets, archive
// Append-only extension of the landing fixtures above. The cover story reuses
// GALLERIA_HERO so the masthead never forks from the hero artwork.
// ============================================================================

export interface GalleriaByline {
  name: string;
  role: string;
  avatarUri: string;
}

export const GALLERIA_BYLINES: Record<string, GalleriaByline> = {
  style: {
    name: 'Margaux Ellison',
    role: 'Style Director',
    avatarUri: img('photo-1494790108377-be9c29b29330', 200),
  },
  features: {
    name: 'Jonah Reyes',
    role: 'Features Editor',
    avatarUri: img('photo-1535713875002-d1d0cf377fde', 200),
  },
  market: {
    name: 'Priya Nair',
    role: 'Market Editor',
    avatarUri: img('photo-1438761681033-6461ffad8d80', 200),
  },
  sneakers: {
    name: 'Theo Marchetti',
    role: 'Sneaker Desk',
    avatarUri: img('photo-1599566150163-29194dcaad36', 200),
  },
};

/**
 * A story body is a sequence of blocks, not a string[].
 *
 * Subheads, a pull quote and a short list are how a reader actually scans an
 * article; a flat run of three equal paragraphs is how a language model writes
 * one, and it is the shape that makes a page read as generated. The wire
 * contract is untouched — `galleria_editorials.body_content` stays a JSON array
 * of strings, the web mapper wraps each string as a `p` block, and the Expo
 * reader keeps reading the same rows it always has.
 */
export type EditorialBlock =
  | { kind: 'p'; text: string }
  | { kind: 'h2'; text: string }
  | { kind: 'list'; items: string[] }
  /** A quote lifted from the story's own evidence — a listing line, credited. */
  | { kind: 'quote'; text: string; credit: string };

/** Reading time derived from the words that are actually on the page, so the
 *  number shown beside a headline cannot drift from the article under it.
 *  Capped where the API caps it (read_time_minutes 1..120). */
export function readMinutesFor(blocks: EditorialBlock[]): number {
  const words = blocks
    .flatMap((block) => (block.kind === 'list' ? block.items : [block.text]))
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.min(120, Math.round(words / 200)));
}

export interface GalleriaEditorial {
  id: string;
  issueLabel: string;
  kicker: string;
  title: string;
  dek: string;
  heroUri: string;
  focalPoint?: { x: number; y: number };
  author: GalleriaByline;
  /** ISO date */
  publishedAt: string;
  readMinutes: number;
  body: EditorialBlock[];
  /** Shoppable pieces referenced in the story. */
  listingIds: string[];
}

/**
 * Issue 04 — the copy the desk actually wrote, and the rule it was written
 * under. Every claim names a listing that is in this build and linked from the
 * story; every quotation is a seller's own line copied from their listing and
 * credited to them; every number is a figure the seller typed into the sell
 * form or a count the app already keeps. Nothing here is a mood.
 */
const bodyIssueLetter: EditorialBlock[] = [
  {
    kind: 'p',
    text: 'A charcoal half-canvas blazer is on the rail for £140. The person selling it typed £425 into the field beside the price, so the listing reads “was £425”. A camel-and-cashmere coat is £320 with £890 struck through and a lining described as immaculate. Both listings are real, both are in this issue, and the number a buyer reacts to first is the number neither seller had to prove.',
  },
  { kind: 'h2', text: 'What a discount is made of' },
  {
    kind: 'p',
    text: 'A struck-through price is a claim about how a garment was built. Half-canvas means the front of a jacket is layered with canvas and haircloth rather than fused to a sheet of interlining, which is why a lapel rolls instead of lying flat. A coat is priced by its cloth and its lining, not by the label sewn inside it. Where a listing says those things, the distance between two numbers becomes legible: it is the gap between a made object and what its first buyer paid. Where a listing says nothing, that gap is the whole message.',
  },
  {
    kind: 'quote',
    text: 'Charcoal half-canvas blazer. Worn for a handful of meetings.',
    credit: 'From the listing — scott_art, London, 32 reviews at 4.5',
  },
  { kind: 'h2', text: 'The half of the rail that is not performing' },
  {
    kind: 'p',
    text: 'Not everything in this issue carries a second price. A Chicago-colourway Jordan 1 in UK 9 is £145 with 1,100 views and 128 saves. A flap bag in black caviar leather is £2,450 and arrives with its authentication card and its dust bag. A solar chronograph with a sapphire crystal is £260 with the full kit of papers. None of them is pretending to be a bargain. What stands behind those prices instead is a record: the five sellers whose pieces make up this issue hold ratings between 4.5 and 4.9 across 466 reviews between them.',
  },
  { kind: 'h2', text: 'What the form asks for, and what it refuses' },
  {
    kind: 'p',
    text: 'Beside a price this app asks a seller for two things: a condition word, chosen from a fixed list — New with tags, Very good, Good, Satisfactory — and, optionally, the price the item cost new. Before publishing, the form tells the seller what their number will do: “Shows as ‘was £425’ — a 67% saving buyers can see.” The helper that drafts a condition from a seller’s own words moves one way only. “Like new” is offered as Very good and never as New with tags, because an overstated condition is the one error a buyer cannot undo after the parcel arrives.',
  },
  {
    kind: 'quote',
    text: 'Button fly, no repairs needed.',
    credit: 'From the listing — archive.thread, Leeds, 211 reviews at 4.9',
  },
  { kind: 'h2', text: 'How to read the rest of the issue' },
  {
    kind: 'p',
    text: 'The four pieces below come from the same desk and every claim in them is checkable against a listing that is linked, priced and in stock. Where a sentence is quoted it is the seller’s own line, copied from their listing. Where a number appears it was read out of the fields on those pages. The prices under each story are live; if a piece has gone, the story says so rather than quietly swapping the object out.',
  },
];

const bodyLeedsRail: EditorialBlock[] = [
  {
    kind: 'p',
    text: 'Start with the jeans: “90s 501s, perfect wash and fade. Button fly, no repairs needed.” It is a sentence of fourteen words and one of them is the entire argument. The fly is how you tell a 1990s 501 from a later pair made to look like one, and “no repairs” answers the question a photograph cannot answer.',
  },
  { kind: 'h2', text: 'Measurements before adjectives' },
  {
    kind: 'p',
    text: 'The same habit runs the length of this rail. A band tee is identified by its print and its hem, because a single-stitch seam is the marker collectors use to date a tee to the decade it was made in. A denim trucker is £150 against a stated £330, with the fade stated as a fact and the damage stated as none. A leather biker is £110 against a stated £298 and its claim is mechanical — zips and hardware all work — because on a worn jacket the hardware is what fails first and what a repair charges most. A pair of wide-leg jeans is £280 against a stated £790, and the two words doing the work there, “fluid” and “immaculate”, are the only words on this rail that are not a measurement.',
  },
  {
    kind: 'quote',
    text: 'Unknown Pleasures print, single stitch. Faded black, fits boxy.',
    credit: 'From the listing — archive.thread, Leeds',
  },
  { kind: 'h2', text: 'What to take from it' },
  {
    kind: 'list',
    items: [
      'Name the era marker a buyer cannot photograph: a button fly, a single-stitch hem, a stamp under a heel.',
      'Keep the mechanical parts in their own sentence — zips, hardware, soles, movement.',
      'Say whether anything has been repaired. If nothing has, say that instead.',
      'Describe the fit in the buyer’s body. “Fits boxy” is information; “true to size” is not.',
    ],
  },
  {
    kind: 'p',
    text: 'Five pieces from this rail are linked below with their prices, their condition words and, where the seller entered one, the retail they paid. The sixth — the mohair crew — is under the knitwear piece. Every sentence quoted on this page was copied from a listing and credited to the person who wrote it.',
  },
];

const bodyKnitCost: EditorialBlock[] = [
  {
    kind: 'p',
    text: 'A crew neck in oatmeal is £120. Its first line is “Scottish cashmere, no pilling”, and the seller entered £275 as the price it cost new — 56% below it. A ribbed knit in cream is £165 against a stated £390 and says it was worn twice. A brushed mohair-blend crew is £210 against a stated £520. A camel coat is £320 against a stated £890. Four of these five carry two prices, and the gap between them is the least useful thing about all four.',
  },
  { kind: 'h2', text: 'Read the fibre line before the discount' },
  {
    kind: 'p',
    text: 'A knit is priced by what it is made of and by how that fibre behaves once it has been worn. A named mill is the first signal: Johnstons of Elgin spins cashmere in the Scottish borders, and a listing that names a mill is making a claim a buyer can go and check. A fibre named in the title — mohair blend, wool-cashmere — is a claim about hand, and about pilling, because those two things are the same claim. “No pilling” is a statement about a garment that has already been worn enough for its owner to know. A mill and a wear answer together are what a second-hand knit price is describing; the struck-through number is only the shadow they cast.',
  },
  {
    kind: 'quote',
    text: 'Scottish cashmere, no pilling. Soft oatmeal tone.',
    credit: 'From the listing — mariefullery, South Elmsall, 54 reviews at 4.8',
  },
  { kind: 'h2', text: 'Cost per wear is arithmetic, not a slogan' },
  {
    kind: 'p',
    text: 'Divide what you pay by the wears you expect, and let the answer be rude if it is rude. A £120 cashmere crew worn twenty times a year for three years is £2 a wear. A £320 coat worn across forty days of each of five winters is £1.60 a wear, which makes the expensive object the cheap one — a conclusion most buyers resist and the reason coats are the hardest things on this app to have priced correctly. Neither figure is a number this app supplies. Both are estimates a buyer is allowed to make out loud before they buy, and writing them down is the difference between cost-per-wear as an argument and cost-per-wear as an excuse.',
  },
  { kind: 'h2', text: 'What the desk would buy on those numbers' },
  {
    kind: 'list',
    items: [
      'The oatmeal cashmere crew at £120 — the mill is named and the pilling question has been answered.',
      'The ribbed knit at £165 — “worn twice” is a wear count rather than a mood.',
      'The mohair-blend crew at £210 — the listing states the cloth and the fit, not the feeling.',
      'The camel coat at £320 — a coat you reach for forty days a season is the cheapest thing here per wear.',
    ],
  },
  {
    kind: 'p',
    text: 'Treat the struck-through prices below as what their sellers say they paid. This app records the RRP a seller enters and shows it; it does not verify it. The cloth lines are quoted from the listings themselves.',
  },
];

const bodySneakerDesk: EditorialBlock[] = [
  {
    kind: 'p',
    text: 'The most-watched object in this issue is a UK 9 Air Jordan 1 in the Chicago colourway at £145: 1,100 views, 128 saves. About the box, its listing says four words — “Box included, no lid.”',
  },
  { kind: 'h2', text: 'A missing lid is information' },
  {
    kind: 'p',
    text: 'Resale prices move on packaging as much as on the shoe, and a seller who states what their box is missing is pricing the object they actually have rather than the one the photograph implies. The same seller’s low-top at £70 is “Cloud white/gum. Worn indoors mostly.” Indoor wear is the specific kind of wear that never reaches an outsole, and an outsole is what ends a pair’s second life. A third pair, white and orange at £55, says “Light wear, plenty of life left” and files itself under Good — a word this app defines in advance rather than one a seller is allowed to improvise.',
  },
  {
    kind: 'quote',
    text: 'Chicago colourway. Worn a handful of times, minimal creasing. Box included, no lid.',
    credit: 'From the listing — dankdunksuk, Manchester, 128 reviews at 4.9',
  },
  { kind: 'h2', text: 'What is checked here, and what is not' },
  {
    kind: 'p',
    text: 'A verified mark beside a name means the person was verified. This app runs a staged identity flow — identity, then a document, then review — and keeps a seller’s verification inbox where evidence is asked for and answered. It is not a statement about the shoe. Nothing in this build inspects a pair for you, and the mechanism that does exist is the one worth using: under every set of photographs there is a public question-and-answer thread, the seller’s reply stays on the listing, and the next buyer reads both.',
  },
  { kind: 'h2', text: 'The three pairs, read as listings' },
  {
    kind: 'list',
    items: [
      '£145, UK 9 — creasing stated, lid absent, 128 saves against 1,100 views.',
      '£70, UK 7 — the wear is located: indoors, which means the gum sole is unworn.',
      '£55, UK 8 — Good, and the sentence that justifies it.',
    ],
  },
];

const bodyConditionWords: EditorialBlock[] = [
  {
    kind: 'p',
    text: 'Every listing here declares its condition with one of four words chosen from a list rather than typed by hand: New with tags, Very good, Good, Satisfactory. The list is fixed because the words people reach for — “like new”, “gently used”, “pristine” — mean something different in every head they come from.',
  },
  { kind: 'h2', text: 'Where “like new” goes' },
  {
    kind: 'p',
    text: 'The helper that drafts a condition from a seller’s own writing only moves downwards. “Like new” and “very good” are both offered as Very good; nothing is ever promoted to New with tags, because the cost of an overstatement lands on a buyer who has already paid. There is a fifth word, New without tags, that the sell form no longer offers and that still sits on older listings; when a PDP meets it it says what it means rather than pretending it is one of the four. Fixing the words is what turns them into filters: a search can promise a definition where a keyword can only promise a vibe.',
  },
  { kind: 'h2', text: 'The four words, with the pieces that are carrying them' },
  {
    kind: 'list',
    items: [
      'New with tags — nothing in this issue uses it. It is the only condition a photograph can prove: a tag still on the garment.',
      'Very good — the mohair-blend crew at £210, the camel coat at £320, the blazer at £140. Wear is present and is not the point of the object.',
      'Good — the suede boots at £175 and a 1990s pair of 501s at £38. In this issue the word is always chosen by a seller who has already named the worn part out loud.',
      'Satisfactory — unused here, filterable in search, and the honest version of it is a fault stated before the price rather than after the purchase.',
    ],
  },
  {
    kind: 'quote',
    text: 'Some wear on the soles, uppers great.',
    credit: 'From the listing — ellawears, Brighton, 41 reviews at 4.6',
  },
  { kind: 'h2', text: 'The question worth asking' },
  {
    kind: 'p',
    text: 'A condition word is one sentence, and the question a buyer actually has is never that sentence. Under the photographs on every listing there is a public thread where a buyer asks and the seller answers, and both stay up for whoever comes next. Ask the thing your size and your weather require: the inseam, the pilling under an arm, whether a sole has been re-heeled, whether a coat was re-lined. A seller with 211 reviews at 4.9 is a seller who has been asked before.',
  },
];

export const GALLERIA_EDITORIALS: GalleriaEditorial[] = [
  {
    id: 'ed-04-cover',
    issueLabel: 'Issue 04',
    kicker: 'From the desk',
    title: GALLERIA_HERO.headline,
    dek: GALLERIA_HERO.subline,
    heroUri: GALLERIA_HERO.mediaUri,
    focalPoint: GALLERIA_HERO.focalPoint,
    author: GALLERIA_BYLINES.style,
    publishedAt: '2026-10-02T09:00:00Z',
    readMinutes: readMinutesFor(bodyIssueLetter),
    body: bodyIssueLetter,
    listingIds: ['l15', 'l9', 'l8', 'l4', 'l10'],
  },
  {
    id: 'ed-04-archive-rail',
    issueLabel: 'Issue 04',
    kicker: 'Seller profile',
    title: 'Five listings,\none rail in Leeds',
    dek: 'archive.thread carries 211 reviews at 4.9 and six pieces in this build. Five are here. None of them uses a marketing sentence.',
    heroUri: img('photo-1441986300917-64674bd600d8', 1400),
    focalPoint: { x: 0.5, y: 0.4 },
    author: GALLERIA_BYLINES.features,
    publishedAt: '2026-09-28T09:00:00Z',
    readMinutes: readMinutesFor(bodyLeedsRail),
    body: bodyLeedsRail,
    listingIds: ['l5', 'l16', 'l20', 'l7', 'l26'],
  },
  {
    id: 'ed-04-quiet-luxury',
    issueLabel: 'Issue 04',
    kicker: 'The market desk',
    title: 'Cashmere at £120,\nand what that number describes',
    dek: 'Four knits and a camel coat, every one marked against the retail its seller typed into the sell form. The discount is the least useful thing about them.',
    heroUri: img('photo-1539533018447-63fcce2678e3', 1400),
    focalPoint: { x: 0.5, y: 0.3 },
    author: GALLERIA_BYLINES.market,
    publishedAt: '2026-09-24T09:00:00Z',
    readMinutes: readMinutesFor(bodyKnitCost),
    body: bodyKnitCost,
    listingIds: ['l14', 'l21', 'l23', 'l9'],
  },
  {
    id: 'ed-04-legit-check',
    issueLabel: 'Issue 04',
    kicker: 'The sneaker desk',
    title: 'A box with no lid,\nand what a listing gives away',
    dek: 'Three pairs from one seller in Manchester with 128 reviews at 4.9 — and a clear answer to what this app does and does not check for you.',
    heroUri: img('photo-1549298916-b41d501d3772', 1400),
    focalPoint: { x: 0.5, y: 0.55 },
    author: GALLERIA_BYLINES.sneakers,
    publishedAt: '2026-09-19T09:00:00Z',
    readMinutes: readMinutesFor(bodySneakerDesk),
    body: bodySneakerDesk,
    listingIds: ['l4', 'l24', 'l13'],
  },
  {
    id: 'ed-04-care-manual',
    issueLabel: 'Issue 04',
    kicker: 'How to buy here',
    title: 'Four words for wear,\nand what each one promises',
    dek: 'New with tags, Very good, Good, Satisfactory: the only condition scale a seller may choose from, read against the pieces in this issue that are carrying those words.',
    heroUri: img('photo-1523381210434-271e8be1f52b', 1400),
    focalPoint: { x: 0.5, y: 0.4 },
    author: GALLERIA_BYLINES.style,
    publishedAt: '2026-09-12T09:00:00Z',
    readMinutes: readMinutesFor(bodyConditionWords),
    body: bodyConditionWords,
    listingIds: ['l23', 'l9', 'l15', 'l19', 'l5'],
  },
];

export interface GalleriaFeaturedCollection extends GalleriaCollection {
  /** Theme kicker shown over the cover — the editorial lens, not a category. */
  theme: string;
  curator: GalleriaByline;
  /** Server publish date — live rows carry it; fixtures don't need it. */
  publishedAt?: string;
}

export const GALLERIA_FEATURED_COLLECTIONS: GalleriaFeaturedCollection[] = [
  { ...GALLERIA_COLLECTIONS[0], theme: 'Archive', curator: GALLERIA_BYLINES.features },
  { ...GALLERIA_COLLECTIONS[1], theme: 'Fibre', curator: GALLERIA_BYLINES.style },
  { ...GALLERIA_COLLECTIONS[2], theme: 'Sneakers', curator: GALLERIA_BYLINES.sneakers },
  {
    id: 'gc-4',
    title: 'Carry Over',
    dek: 'A flap bag that arrives documented, and two totes whose listings name the exact part they have worn.',
    coverUri: img('photo-1584917865442-de89df76afd3'),
    aspectRatio: 4 / 5,
    focalPoint: { x: 0.5, y: 0.4 },
    listingIds: ['l28', 'l8', 'l22'],
    theme: 'Bags',
    curator: GALLERIA_BYLINES.market,
  },
];

export interface GalleriaFeaturedAsset {
  /** Resolves against fixtures.ts listings; links to /item/[id]. */
  listingId: string;
  /** Provenance — the edit or story this piece was pulled from. */
  fromCollection: string;
  /** One-line editor's note under the title. */
  note: string;
}

/**
 * The notes are the desk's, and each one says something the listing itself
 * establishes — what the seller stated, or a number the app keeps — rather than
 * an impression of the object. "Reads expensive from across the room" is the
 * kind of line a generator writes and a buyer cannot check.
 */
export const GALLERIA_FEATURED_ASSETS: GalleriaFeaturedAsset[] = [
  {
    listingId: 'l8',
    fromCollection: 'Carry Over',
    note: 'Caviar leather and gold hardware, with its card and dust bag. The only piece here whose authentication is documented.',
  },
  {
    listingId: 'l15',
    fromCollection: 'The Archive Rail',
    note: 'Half-canvas front. Its seller paid £425 and entered it, so the £140 reads as a claim about cloth.',
  },
  {
    listingId: 'l4',
    fromCollection: 'The Sneaker Shelf',
    note: '1,100 views, 128 saves, and four honest words about the box.',
  },
  {
    listingId: 'l23',
    fromCollection: 'Fibre First',
    note: 'Brushed mohair blend, oversized cut, stated retail £520. The listing describes the fit rather than the feeling.',
  },
  {
    listingId: 'l10',
    fromCollection: 'Two prices, one blazer',
    note: 'Solar movement, sapphire crystal, papers included. No struck-through price, and none needed.',
  },
  {
    listingId: 'l25',
    fromCollection: 'Fibre First',
    note: 'Carré 90 with hand-rolled edges and its box — a silk the seller can describe in four words.',
  },
];

export interface GalleriaArchiveIssue {
  id: string;
  issueLabel: string;
  title: string;
  coverUri: string;
  /** Natural pixel dims of the cover file — absent when unmeasured. */
  coverWidth?: number | null;
  coverHeight?: number | null;
  focalPoint?: { x: number; y: number };
  /** ISO date */
  publishedAt: string;
}

export const GALLERIA_ARCHIVE: GalleriaArchiveIssue[] = [
  {
    id: 'iss-03',
    issueLabel: 'Issue 03',
    title: 'The winter edit',
    coverUri: img('photo-1544022613-e87ca75a784a', 800),
    focalPoint: { x: 0.5, y: 0.35 },
    publishedAt: '2025-12-05T09:00:00Z',
  },
  {
    id: 'iss-02',
    issueLabel: 'Issue 02',
    title: 'Second skin',
    coverUri: img('photo-1496747611176-843222e1e57c', 800),
    focalPoint: { x: 0.5, y: 0.4 },
    publishedAt: '2025-10-03T09:00:00Z',
  },
  {
    id: 'iss-01',
    issueLabel: 'Issue 01',
    title: 'Begin again',
    coverUri: img('photo-1445205170230-053b83016050', 800),
    focalPoint: { x: 0.5, y: 0.4 },
    publishedAt: '2025-08-08T09:00:00Z',
  },
  {
    id: 'iss-00',
    issueLabel: 'Issue 00',
    title: 'The pilot',
    coverUri: img('photo-1483985988355-763728e1935b', 800),
    focalPoint: { x: 0.5, y: 0.4 },
    publishedAt: '2025-06-06T09:00:00Z',
  },
];

/**
 * Listings a seller pinned during a show — session id → listing ids
 * (resolved through listingById in fixtures.ts). Order is the pin order;
 * the first entry is the lot currently on the table.
 */
export const LIVE_SESSION_PRODUCTS: Record<string, string[]> = {
  'live-1': ['l20', 'l5', 'l16', 'l7', 'l26'],
  'live-2': ['l4', 'l24', 'l13', 'l11', 'l27'],
  'live-6': ['l9', 'l21', 'l19', 'l12'],
  'live-7': ['l8', 'l28', 'l25', 'l17'],
  'live-8': ['l3', 'l18', 'l15', 'l2'],
  'live-9': ['l10', 'l24', 'l13'],
};

/**
 * Live chat fixture lines — the deterministic transcript keyed by session.
 * Live sessions stream these in on a tick; replays render the whole
 * transcript read-only. `seller` renders the SELLER mark (mirrors mobile's
 * isSeller chat treatment); `system` renders an italic meta line.
 */
export interface LiveChatLine {
  id: string;
  user: string;
  text: string;
  kind?: 'chat' | 'system';
  seller?: boolean;
}

export const LIVE_CHAT_LINES: Record<string, LiveChatLine[]> = {
  'live-1': [
    { id: 'l1c1', user: 'mia.k', text: 'the margiela tabs on that jacket are insane' },
    { id: 'l1c2', user: 'jodielouise', text: 'size on the helmut knit?' },
    { id: 'l1c3', user: 'archive.thread', text: 'IT48 — fits like a men’s S/M', seller: true },
    { id: 'l1c4', user: 'thriftgoblin', text: 'just bagged the 501s, gone in seconds' },
    { id: 'l1c5', user: 'felixr', text: 'any raf coming up tonight?' },
    { id: 'l1c6', user: 'archive.thread', text: 'raf bomber is lot 4 — stay close', seller: true },
    { id: 'l1c7', user: 'sandra_m', text: 'do you ship to dublin?' },
    { id: 'l1c8', user: 'archive.thread', text: 'worldwide, tracked and insured', seller: true },
    { id: 'l1c9', user: 'benny.h', text: 'this chat moves fast' },
    { id: 'l1c10', user: 'koko', text: 'pinned the acne trucker — grab it before it goes' },
    { id: 'l1c11', user: 'archive.thread', text: 'two minutes on this lot then we move', seller: true },
    { id: 'l1c12', user: 'nia.v', text: 'condition notes on the row trousers?' },
  ],
  'live-2': [
    { id: 'l2c1', user: 'retro.rick', text: 'are the chicagos legit checked?' },
    { id: 'l2c2', user: 'dankdunksuk', text: 'every pair checked twice before it goes up', seller: true },
    { id: 'l2c3', user: 'laceswap', text: 'size run on the 550s?' },
    { id: 'l2c4', user: 'dankdunksuk', text: 'uk 7 to 11, half sizes are gone', seller: true },
    { id: 'l2c5', user: 'olive.j', text: 'just copped the sambas!!' },
    { id: 'l2c6', user: 'grailsngames', text: 'price on the jordan 1s?' },
    { id: 'l2c7', user: 'dankdunksuk', text: '145 on the card — box, no lid', seller: true },
    { id: 'l2c8', user: 'steph.curry30', text: 'stream quality is crispy today' },
    { id: 'l2c9', user: 'marniboy', text: 'do you ship to the eu?' },
    { id: 'l2c10', user: 'dankdunksuk', text: 'uk only on this drop, sorry', seller: true },
    { id: 'l2c11', user: 'laceswap', text: ' essentials hoodie next pls' },
  ],
  'live-6': [
    { id: 'l6c1', user: 'coatcheck', text: 'the camel max mara is the one' },
    { id: 'l6c2', user: 'ellawears', text: 'immaculate lining, dry cleaned last month', seller: true },
    { id: 'l6c3', user: 'petit.pois', text: 'does the toteme run small?' },
    { id: 'l6c4', user: 'ellawears', text: 'true to size, I’m an 8 and it skims', seller: true },
    { id: 'l6c5', user: 'woolandworn', text: 'sold already?? that was fast' },
    { id: 'l6c6', user: 'ellawears', text: 'marant boots went early — more coats coming', seller: true },
  ],
  'live-7': [
    { id: 'l7c1', user: 'birkinornot', text: 'is the chanel authenticated?' },
    { id: 'l7c2', user: 'mariefullery', text: 'card, dust bag and third-party auth on every bag', seller: true },
    { id: 'l7c3', user: 'toteally', text: 'the park tote corners look clean' },
    { id: 'l7c4', user: 'mariefullery', text: 'pristine inside — saddle leather barely broken in', seller: true },
    { id: 'l7c5', user: 'hermes.hour', text: 'carré 90 with box is rare at that price' },
    { id: 'l7c6', user: 'nadia.m', text: 'can we see the celine on?' },
  ],
  'live-8': [
    { id: 'l8c1', user: 'denim.dan', text: 'any fade shots of the harrington?' },
    { id: 'l8c2', user: 'scott_art', text: 'light fading at the collar only — tartan lining intact', seller: true },
    { id: 'l8c3', user: 'workwear.will', text: 'carhartt cargos my size, bagging' },
    { id: 'l8c4', user: 'mia.k', text: 'the ami shirt is a steal at 48' },
    { id: 'l8c5', user: 'scott_art', text: 'pit to pit 20 on the ami — classic fit', seller: true },
  ],
  'live-9': [
    { id: 'l9c1', user: 'chrono.cross', text: 'does the seiko have papers?' },
    { id: 'l9c2', user: 'dankdunksuk', text: 'full kit — box, papers, spare links', seller: true },
    { id: 'l9c3', user: 'wristcheck', text: 'sapphire crystal on a solar chrono, decent' },
    { id: 'l9c4', user: 'dankdunksuk', text: 'scarves and eyewear after this lot', seller: true },
    { id: 'l9c5', user: 'oclock.oclock', text: 'just bagged it — checkout smooth' },
  ],
};

// ============================================================================
// POSTER SLIDES — optional multi-frame extension keyed by poster id
// ============================================================================

export const POSTER_SLIDES: Record<string, string[]> = {
  p1: [
    img('photo-1445205170230-053b83016050', 1200),
    img('photo-1483985988355-763728e1935b', 1200),
  ],
  p2: [
    img('photo-1469334031218-e382a71b716b', 1200),
    // Archive-sale haul reel — the same CC0 fixture clip the live-replay
    // surface uses, so feed posters exercise the <video> frame path.
    'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/friday.mp4',
  ],
};
