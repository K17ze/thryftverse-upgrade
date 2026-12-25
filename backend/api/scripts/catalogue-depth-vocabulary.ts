/**
 * Catalogue depth vocabulary — brands, media pools and the type contract
 * used by scripts/seed-catalogue-depth.ts and scripts/catalogue-depth-catalogue.ts.
 *
 * Brand names mirror taxonomy_nodes (type='brand'); the generator intersects
 * them against the live vocabulary, so a name that does not exist here is
 * dropped rather than invented on a listing.
 *
 * MEDIA_POOLS hold Unsplash photo ids that this repository already curates
 * (dev seed, fixture and services data), grouped by the subject the
 * photograph actually depicts: a garment listing never receives a watch
 * photograph as a detail frame.
 */

export type BrandTier = 'luxury' | 'premium' | 'street' | 'highstreet' | 'sport';
export type SizeSystem = 'alpha' | 'waist' | 'uk' | 'us' | 'eu' | 'one-size';
export type AttributeFamily =
  | 'apparel'
  | 'shoes'
  | 'bags'
  | 'accessories'
  | 'beauty'
  | 'device'
  | 'collectable'
  | 'media'
  | 'home';

export interface KindSpec {
  nouns: string[];
  /** Model lines are applied only when the sampled brand is in MODEL_BRANDS. */
  models?: string[];
  size?: SizeSystem;
  materials?: string[];
  colours?: string[];
  /** Apparel only: lib/categoryAttributes.ts declares 'fit' as an enum. */
  fit?: boolean;
  resale: [number, number];
  retailMult: [number, number];
  tiers: BrandTier[];
  media: string;
  attrs: AttributeFamily;
}

export interface LeafSpec {
  count: number;
  kinds: KindSpec[];
}

export const BRAND_TIERS: Record<BrandTier, string[]> = {
  luxury: [
    'Hermès', 'Chanel', 'Gucci', 'Prada', 'Dior', 'Celine', 'Fendi',
    'Valentino', 'Saint Laurent', 'Bottega Veneta', 'Balenciaga',
    'Louis Vuitton', 'Armani', 'Versace', 'Burberry',
  ],
  premium: [
    'Ralph Lauren', 'Tommy Hilfiger', 'Lacoste', 'Barbour', 'Stone Island',
    'Canada Goose', 'Moncler', 'Patagonia', 'The North Face', 'Calvin Klein',
    'Michael Kors', 'Coach', 'Fred Perry',
  ],
  street: [
    'Nike', 'Adidas', 'Puma', 'Reebok', 'New Balance', 'Vans', 'Converse',
    'Champion', 'Stussy', 'Supreme', 'Palace', 'Carhartt', 'Off-White',
  ],
  highstreet: [
    'Zara', 'H&M', 'ASOS', 'Mango', 'Uniqlo', 'Topshop', "Levi's",
    'Wrangler', 'Superdry',
  ],
  sport: [
    'Nike', 'Adidas', 'Asics', 'Puma', 'New Balance', 'The North Face',
    'Patagonia',
  ],
};

export const MODEL_BRANDS = new Set([
  'Nike', 'Adidas', 'New Balance', 'Converse', 'Vans', 'Puma', "Levi's",
  'Dr. Martens', 'Barbour', 'Ralph Lauren', 'The North Face', 'Champion',
]);

export const MEDIA_POOLS: Record<string, string[]> = {
  knitwear: [
    'photo-1576871337622-98d48d1cf531', 'photo-1621198059871-0d5f9b449233',
    'photo-1496747611176-843222e1e57c', 'photo-1551028719-00167b16eac5',
  ],
  outerwear: [
    'photo-1591047139829-d91aecb6caea', 'photo-1539109136881-3be0616acf4b',
    'photo-1539533018447-63fcce2678e3', 'photo-1551028719-00167b16eac5',
    'photo-1552374196-1ab2a1c593e8',
  ],
  shirts: [
    'photo-1521572163474-6864f9cf17ab', 'photo-1596755094514-f87e34085b2c',
    'photo-1552374196-c4e7ffc6e126', 'photo-1618354691373-d851c5c3a990',
    'photo-1576566588028-4147f3842f27',
  ],
  streetwear: [
    'photo-1556821840-3a63f95609a7', 'photo-1583743814966-8936f5b7be1a',
    'photo-1512436991641-6745cdb1723f', 'photo-1556906781-9a412961c28c',
    'photo-1483985988355-763728e1935b',
  ],
  denim: [
    'photo-1542272604-787c3835535d', 'photo-1541099649105-f69ad21f3246',
    'photo-1542272604-780c96856592', 'photo-1445205170230-053b83016050',
  ],
  dresses: [
    'photo-1595777457583-95e059d581b8', 'photo-1515886657613-9f3515b0c78f',
    'photo-1509631179647-0177331693ae', 'photo-1490481651871-ab68de25d43d',
    'photo-1508296695146-257a814070b4', 'photo-1489987707025-afc232f7ea0f',
  ],
  sneakers: [
    'photo-1542291026-7eec264c27ff', 'photo-1606107557195-0e29a4b5b4aa',
    'photo-1608231387042-66d1773070a5', 'photo-1549298916-b41d501d3772',
    'photo-1595950653106-6c9ebd614d3a', 'photo-1600269452121-4f241c7e958d',
  ],
  bags: [
    'photo-1584917865442-de89df76afd3', 'photo-1553062407-98eeb64c6a62',
    'photo-1591561954557-26941169b49e', 'photo-1622560490174-8f949e6e2f1b',
    'photo-1547996160-81dfa63595aa',
  ],
  watches: [
    'photo-1524805444758-089113d48a6d', 'photo-1523275335684-37898b6baf30',
    'photo-1523170335258-f5ed11844a49', 'photo-1524592094714-0f0654e20314',
    'photo-1587836374822-6eec36e1b636', 'photo-1611591437281-460bfbe1220a',
    'photo-1509048191080-d2984bad6ae5',
  ],
  home: [
    'photo-1592078615290-033ee584e267', 'photo-1578749556568-bc2c40e68b61',
    'photo-1578500494198-246f628d5622', 'photo-1567427013949-0fb03cffa5f9',
    'photo-1567096535036-5497076b854f', 'photo-1564399579883-456a5c9e6f9d',
    'photo-1591348278863-a8fb3887e2aa', 'photo-1555041469-a586c61ea9bc',
    'photo-1586023492125-27b2c045efd7', 'photo-1547949003-9792a18a2601',
  ],
  optics: ['photo-1516035069371-29a1b244cc32', 'photo-1509048191080-d2984bad6ae5'],
  collectables: [
    'photo-1513519245088-0e12902e5a38', 'photo-1441986300917-64674bd600d8',
    'photo-1551232864-3f32cf812878', 'photo-1567427013949-0fb03cffa5f9',
  ],
  devices: ['photo-1602810318383-e386cc2a3ccf', 'photo-1516035069371-29a1b244cc32'],
};

export const AVATAR_POOL = [
  'photo-1494790108377-be9c29b29330', 'photo-1535713875002-d1d0cf377fde',
  'photo-1472099645785-5658abf4ff4e', 'photo-1438761681033-6461ffad8d80',
];
