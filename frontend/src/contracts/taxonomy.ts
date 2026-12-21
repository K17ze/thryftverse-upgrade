export type TaxonomyType =
  | 'category'
  | 'condition'
  | 'size'
  | 'brand'
  | 'colour'
  | 'material';

/**
 * Canonical size families (taxonomy_nodes.size_system, migration 413). The
 * composer routes a listing's category to the family its sizes belong to —
 * shoes pick uk/eu, bottoms pick waist, dresses pick uk/us — instead of
 * offering one flat 38-item list. Mirrors the backend column CHECK and
 * sizeMapping.ts's SizeSystem families.
 */
export type TaxonomySizeSystem = 'alpha' | 'uk' | 'us' | 'eu' | 'waist';

export type ListingCondition = 'New with tags' | 'Very good' | 'Good' | 'Satisfactory';

export interface TaxonomyNode {
  id: string;
  name: string;
  displayKey: string;
  type: TaxonomyType;
  parentId: string | null;
  sortOrder: number;
  synonyms?: string[];
  /** Canonical size family — sizes only, null for every other type. */
  sizeSystem?: TaxonomySizeSystem | null;
}

export interface TaxonomyCollection {
  categories: TaxonomyNode[];
  conditions: TaxonomyNode[];
  sizes: TaxonomyNode[];
  brands: TaxonomyNode[];
  colours: TaxonomyNode[];
  materials: TaxonomyNode[];
}

/**
 * The case-and-punctuation-insensitive token a category row is addressed by.
 *
 * A route carries either a row id (`women-clothing`) or a display name
 * ("Clothing"), and a listing row carries its category in `category` /
 * `subcategory`. The category index, the category listings page and the
 * listing matcher all have to agree on what "the same category" means, so the
 * normalisation lives with the taxonomy contract instead of being rewritten in
 * each screen — a link the index produces is a link the listings page reads.
 */
export function normalizeTaxonomyToken(value?: string): string {
  return (value ?? '').trim().toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-');
}

/** Whether a route token addresses this row — by id or by display name. */
export function matchesTaxonomyRow(row: TaxonomyNode, token: string): boolean {
  return normalizeTaxonomyToken(row.id) === token || normalizeTaxonomyToken(row.name) === token;
}

const categoryNodes: TaxonomyNode[] = [
  {
    id: 'women',
    name: 'Women',
    displayKey: 'women',
    type: 'category',
    parentId: null,
    sortOrder: 0,
  },
  { id: 'women-clothing', name: 'Clothing', displayKey: 'women-clothing', type: 'category', parentId: 'women', sortOrder: 0 },
  { id: 'women-shoes', name: 'Shoes', displayKey: 'women-shoes', type: 'category', parentId: 'women', sortOrder: 1 },
  { id: 'women-bags', name: 'Bags', displayKey: 'women-bags', type: 'category', parentId: 'women', sortOrder: 2 },
  { id: 'women-accessories', name: 'Accessories', displayKey: 'women-accessories', type: 'category', parentId: 'women', sortOrder: 3 },
  { id: 'women-beauty', name: 'Beauty', displayKey: 'women-beauty', type: 'category', parentId: 'women', sortOrder: 4 },

  {
    id: 'men',
    name: 'Men',
    displayKey: 'men',
    type: 'category',
    parentId: null,
    sortOrder: 1,
  },
  { id: 'men-clothing', name: 'Clothing', displayKey: 'men-clothing', type: 'category', parentId: 'men', sortOrder: 0 },
  { id: 'men-shoes', name: 'Shoes', displayKey: 'men-shoes', type: 'category', parentId: 'men', sortOrder: 1 },
  { id: 'men-accessories', name: 'Accessories', displayKey: 'men-accessories', type: 'category', parentId: 'men', sortOrder: 2 },
  { id: 'men-grooming', name: 'Grooming', displayKey: 'men-grooming', type: 'category', parentId: 'men', sortOrder: 3 },

  {
    id: 'designer',
    name: 'Designer',
    displayKey: 'designer',
    type: 'category',
    parentId: null,
    sortOrder: 2,
  },
  { id: 'designer-bags', name: 'Bags & Accessories', displayKey: 'designer-bags', type: 'category', parentId: 'designer', sortOrder: 0 },
  { id: 'designer-clothing', name: 'Clothing', displayKey: 'designer-clothing', type: 'category', parentId: 'designer', sortOrder: 1 },
  { id: 'designer-shoes', name: 'Shoes', displayKey: 'designer-shoes', type: 'category', parentId: 'designer', sortOrder: 2 },
  { id: 'designer-jewellery', name: 'Jewellery & Watches', displayKey: 'designer-jewellery', type: 'category', parentId: 'designer', sortOrder: 3 },

  {
    id: 'kids',
    name: 'Kids',
    displayKey: 'kids',
    type: 'category',
    parentId: null,
    sortOrder: 3,
  },
  { id: 'kids-clothing', name: 'Clothing', displayKey: 'kids-clothing', type: 'category', parentId: 'kids', sortOrder: 0 },
  { id: 'kids-shoes', name: 'Shoes', displayKey: 'kids-shoes', type: 'category', parentId: 'kids', sortOrder: 1 },
  { id: 'kids-toys', name: 'Toys & Games', displayKey: 'kids-toys', type: 'category', parentId: 'kids', sortOrder: 2 },
  { id: 'kids-accessories', name: 'Accessories', displayKey: 'kids-accessories', type: 'category', parentId: 'kids', sortOrder: 3 },

  {
    id: 'home',
    name: 'Home',
    displayKey: 'home',
    type: 'category',
    parentId: null,
    sortOrder: 4,
  },
  { id: 'home-kitchen-small', name: 'Small kitchen appliances', displayKey: 'home-kitchen-small', type: 'category', parentId: 'home', sortOrder: 0 },
  { id: 'home-kitchen-large', name: 'Large appliances', displayKey: 'home-kitchen-large', type: 'category', parentId: 'home', sortOrder: 1 },
  { id: 'home-cookware', name: 'Cookware & bakeware', displayKey: 'home-cookware', type: 'category', parentId: 'home', sortOrder: 2 },
  { id: 'home-tools', name: 'Kitchen tools', displayKey: 'home-tools', type: 'category', parentId: 'home', sortOrder: 3 },
  { id: 'home-tableware', name: 'Tableware', displayKey: 'home-tableware', type: 'category', parentId: 'home', sortOrder: 4 },
  { id: 'home-care', name: 'Household care', displayKey: 'home-care', type: 'category', parentId: 'home', sortOrder: 5 },
  { id: 'home-textiles', name: 'Textiles', displayKey: 'home-textiles', type: 'category', parentId: 'home', sortOrder: 6 },
  { id: 'home-accessories', name: 'Home accessories', displayKey: 'home-accessories', type: 'category', parentId: 'home', sortOrder: 7 },
  { id: 'home-office', name: 'Office supplies', displayKey: 'home-office', type: 'category', parentId: 'home', sortOrder: 8 },
  { id: 'home-celebrations', name: 'Celebrations & holidays', displayKey: 'home-celebrations', type: 'category', parentId: 'home', sortOrder: 9 },
  { id: 'home-diy', name: 'Tools & DIY', displayKey: 'home-diy', type: 'category', parentId: 'home', sortOrder: 10 },

  {
    id: 'electronics',
    name: 'Electronics',
    displayKey: 'electronics',
    type: 'category',
    parentId: null,
    sortOrder: 5,
  },
  { id: 'elec-gaming', name: 'Video games & consoles', displayKey: 'elec-gaming', type: 'category', parentId: 'electronics', sortOrder: 0 },
  { id: 'elec-computers', name: 'Computers & accessories', displayKey: 'elec-computers', type: 'category', parentId: 'electronics', sortOrder: 1 },
  { id: 'elec-phones', name: 'Mobile phones & communication', displayKey: 'elec-phones', type: 'category', parentId: 'electronics', sortOrder: 2 },
  { id: 'elec-audio', name: 'Audio, headphones & hi-fi', displayKey: 'elec-audio', type: 'category', parentId: 'electronics', sortOrder: 3 },
  { id: 'elec-cameras', name: 'Cameras & accessories', displayKey: 'elec-cameras', type: 'category', parentId: 'electronics', sortOrder: 4 },
  { id: 'elec-tablets', name: 'Tablets, e-readers & accessories', displayKey: 'elec-tablets', type: 'category', parentId: 'electronics', sortOrder: 5 },
  { id: 'elec-tv', name: 'TV & home cinema', displayKey: 'elec-tv', type: 'category', parentId: 'electronics', sortOrder: 6 },
  { id: 'elec-beauty', name: 'Beauty & personal care electronics', displayKey: 'elec-beauty', type: 'category', parentId: 'electronics', sortOrder: 7 },
  { id: 'elec-wearables', name: 'Wearables', displayKey: 'elec-wearables', type: 'category', parentId: 'electronics', sortOrder: 8 },
  { id: 'elec-other', name: 'Other devices & accessories', displayKey: 'elec-other', type: 'category', parentId: 'electronics', sortOrder: 9 },

  {
    id: 'entertainment',
    name: 'Entertainment',
    displayKey: 'entertainment',
    type: 'category',
    parentId: null,
    sortOrder: 6,
  },
  { id: 'ent-books', name: 'Books', displayKey: 'ent-books', type: 'category', parentId: 'entertainment', sortOrder: 0 },
  { id: 'ent-magazines', name: 'Magazines', displayKey: 'ent-magazines', type: 'category', parentId: 'entertainment', sortOrder: 1 },
  { id: 'ent-music', name: 'Music', displayKey: 'ent-music', type: 'category', parentId: 'entertainment', sortOrder: 2 },
  { id: 'ent-video', name: 'Video', displayKey: 'ent-video', type: 'category', parentId: 'entertainment', sortOrder: 3 },

  {
    id: 'hobbies',
    name: 'Hobbies & collectables',
    displayKey: 'hobbies',
    type: 'category',
    parentId: null,
    sortOrder: 7,
    synonyms: ['hobbies & collectables'],
  },
  { id: 'hob-trading', name: 'Trading cards', displayKey: 'hob-trading', type: 'category', parentId: 'hobbies', sortOrder: 0 },
  { id: 'hob-board', name: 'Board games', displayKey: 'hob-board', type: 'category', parentId: 'hobbies', sortOrder: 1 },
  { id: 'hob-puzzles', name: 'Puzzles', displayKey: 'hob-puzzles', type: 'category', parentId: 'hobbies', sortOrder: 2 },
  { id: 'hob-tabletop', name: 'Tabletop & miniature gaming', displayKey: 'hob-tabletop', type: 'category', parentId: 'hobbies', sortOrder: 3 },
  { id: 'hob-memorabilia', name: 'Memorabilia', displayKey: 'hob-memorabilia', type: 'category', parentId: 'hobbies', sortOrder: 4 },
  { id: 'hob-coins', name: 'Coins & banknotes', displayKey: 'hob-coins', type: 'category', parentId: 'hobbies', sortOrder: 5 },
  { id: 'hob-stamps', name: 'Stamps', displayKey: 'hob-stamps', type: 'category', parentId: 'hobbies', sortOrder: 6 },
  { id: 'hob-postcards', name: 'Postcards', displayKey: 'hob-postcards', type: 'category', parentId: 'hobbies', sortOrder: 7 },
  { id: 'hob-music', name: 'Musical instruments & gear', displayKey: 'hob-music', type: 'category', parentId: 'hobbies', sortOrder: 8 },
  { id: 'hob-arts', name: 'Arts & crafts', displayKey: 'hob-arts', type: 'category', parentId: 'hobbies', sortOrder: 9 },
  { id: 'hob-storage', name: 'Collectables storage', displayKey: 'hob-storage', type: 'category', parentId: 'hobbies', sortOrder: 10 },

  {
    id: 'sports',
    name: 'Sports',
    displayKey: 'sports',
    type: 'category',
    parentId: null,
    sortOrder: 8,
    synonyms: ['sportswear'],
  },
  { id: 'spt-cycling', name: 'Cycling', displayKey: 'spt-cycling', type: 'category', parentId: 'sports', sortOrder: 0 },
  { id: 'spt-fitness', name: 'Fitness, running & yoga', displayKey: 'spt-fitness', type: 'category', parentId: 'sports', sortOrder: 1 },
  { id: 'spt-outdoor', name: 'Outdoor sports', displayKey: 'spt-outdoor', type: 'category', parentId: 'sports', sortOrder: 2 },
  { id: 'spt-water', name: 'Water sports', displayKey: 'spt-water', type: 'category', parentId: 'sports', sortOrder: 3 },
  { id: 'spt-team', name: 'Team sports', displayKey: 'spt-team', type: 'category', parentId: 'sports', sortOrder: 4 },
  { id: 'spt-racquet', name: 'Racquet sports', displayKey: 'spt-racquet', type: 'category', parentId: 'sports', sortOrder: 5 },
  { id: 'spt-golf', name: 'Golf', displayKey: 'spt-golf', type: 'category', parentId: 'sports', sortOrder: 6 },
  { id: 'spt-equestrian', name: 'Equestrian', displayKey: 'spt-equestrian', type: 'category', parentId: 'sports', sortOrder: 7 },
  { id: 'spt-skate', name: 'Skateboards & scooters', displayKey: 'spt-skate', type: 'category', parentId: 'sports', sortOrder: 8 },
  { id: 'spt-boxing', name: 'Boxing & martial arts', displayKey: 'spt-boxing', type: 'category', parentId: 'sports', sortOrder: 9 },
  { id: 'spt-casual', name: 'Casual sports & games', displayKey: 'spt-casual', type: 'category', parentId: 'sports', sortOrder: 10 },

  {
    id: 'cars',
    name: 'Cars',
    displayKey: 'cars',
    type: 'category',
    parentId: null,
    sortOrder: 9,
  },
  // Subcategory ids match lib/categoryAttributes.ts and taxonomy_nodes
  // (migration 413) exactly — the attribute registry keys its CARS/YACHTS
  // schemas on these.
  { id: 'cars-luxury', name: 'Luxury', displayKey: 'cars-luxury', type: 'category', parentId: 'cars', sortOrder: 0 },
  { id: 'cars-sports', name: 'Sports', displayKey: 'cars-sports', type: 'category', parentId: 'cars', sortOrder: 1 },
  { id: 'cars-classic', name: 'Classic', displayKey: 'cars-classic', type: 'category', parentId: 'cars', sortOrder: 2 },
  { id: 'cars-electric', name: 'Electric', displayKey: 'cars-electric', type: 'category', parentId: 'cars', sortOrder: 3 },
  {
    id: 'yachts',
    name: 'Yachts',
    displayKey: 'yachts',
    type: 'category',
    parentId: null,
    sortOrder: 10,
  },
  { id: 'yachts-motor', name: 'Motor', displayKey: 'yachts-motor', type: 'category', parentId: 'yachts', sortOrder: 0 },
  { id: 'yachts-sailing', name: 'Sailing', displayKey: 'yachts-sailing', type: 'category', parentId: 'yachts', sortOrder: 1 },
  { id: 'yachts-classic', name: 'Classic', displayKey: 'yachts-classic', type: 'category', parentId: 'yachts', sortOrder: 2 },
];

const conditionNodes: TaxonomyNode[] = [
  { id: 'condition-new-with-tags', name: 'New with tags', displayKey: 'New with tags', type: 'condition', parentId: null, sortOrder: 0 },
  { id: 'condition-very-good', name: 'Very good', displayKey: 'Very good', type: 'condition', parentId: null, sortOrder: 1 },
  { id: 'condition-good', name: 'Good', displayKey: 'Good', type: 'condition', parentId: null, sortOrder: 2 },
  { id: 'condition-satisfactory', name: 'Satisfactory', displayKey: 'Satisfactory', type: 'condition', parentId: null, sortOrder: 3 },
];

// Canonical values mirror the backend size grammar
// (backend/api/src/mapping/catalog/sizeMapping.ts TOP/BOTTOM/SHOE/DRESS
// maps) so every value the import mapping emits has a vocabulary row.
// sizeSystem lets the composer route by category family (migration 413).
const sizeNodes: TaxonomyNode[] = [
  { id: 'size-xxs', name: 'XXS', displayKey: 'XXS', type: 'size', parentId: null, sortOrder: 0, sizeSystem: 'alpha' },
  { id: 'size-xs', name: 'XS', displayKey: 'XS', type: 'size', parentId: null, sortOrder: 1, sizeSystem: 'alpha' },
  { id: 'size-s', name: 'S', displayKey: 'S', type: 'size', parentId: null, sortOrder: 2, sizeSystem: 'alpha' },
  { id: 'size-m', name: 'M', displayKey: 'M', type: 'size', parentId: null, sortOrder: 3, sizeSystem: 'alpha' },
  { id: 'size-l', name: 'L', displayKey: 'L', type: 'size', parentId: null, sortOrder: 4, sizeSystem: 'alpha' },
  { id: 'size-xl', name: 'XL', displayKey: 'XL', type: 'size', parentId: null, sortOrder: 5, sizeSystem: 'alpha' },
  { id: 'size-xxl', name: 'XXL', displayKey: 'XXL', type: 'size', parentId: null, sortOrder: 6, synonyms: ['2xl', '2x'], sizeSystem: 'alpha' },
  { id: 'size-uk-6', name: 'UK 6', displayKey: 'UK 6', type: 'size', parentId: null, sortOrder: 7, sizeSystem: 'uk' },
  { id: 'size-uk-8', name: 'UK 8', displayKey: 'UK 8', type: 'size', parentId: null, sortOrder: 8, sizeSystem: 'uk' },
  { id: 'size-uk-10', name: 'UK 10', displayKey: 'UK 10', type: 'size', parentId: null, sortOrder: 9, sizeSystem: 'uk' },
  { id: 'size-uk-12', name: 'UK 12', displayKey: 'UK 12', type: 'size', parentId: null, sortOrder: 10, sizeSystem: 'uk' },
  { id: 'size-one-size', name: 'One size', displayKey: 'One size', type: 'size', parentId: null, sortOrder: 11, synonyms: ['One Size'], sizeSystem: 'alpha' },
  { id: 'size-3xl', name: '3XL', displayKey: '3XL', type: 'size', parentId: null, sortOrder: 12, sizeSystem: 'alpha' },
  { id: 'size-uk-7', name: 'UK 7', displayKey: 'UK 7', type: 'size', parentId: null, sortOrder: 13, sizeSystem: 'uk' },
  { id: 'size-uk-9', name: 'UK 9', displayKey: 'UK 9', type: 'size', parentId: null, sortOrder: 14, sizeSystem: 'uk' },
  { id: 'size-uk-11', name: 'UK 11', displayKey: 'UK 11', type: 'size', parentId: null, sortOrder: 15, sizeSystem: 'uk' },
  { id: 'size-uk-14', name: 'UK 14', displayKey: 'UK 14', type: 'size', parentId: null, sortOrder: 16, sizeSystem: 'uk' },
  { id: 'size-uk-16', name: 'UK 16', displayKey: 'UK 16', type: 'size', parentId: null, sortOrder: 17, sizeSystem: 'uk' },
  { id: 'size-uk-18', name: 'UK 18', displayKey: 'UK 18', type: 'size', parentId: null, sortOrder: 18, sizeSystem: 'uk' },
  { id: 'size-us-2', name: 'US 2', displayKey: 'US 2', type: 'size', parentId: null, sortOrder: 19, sizeSystem: 'us' },
  { id: 'size-us-4', name: 'US 4', displayKey: 'US 4', type: 'size', parentId: null, sortOrder: 20, sizeSystem: 'us' },
  { id: 'size-us-6', name: 'US 6', displayKey: 'US 6', type: 'size', parentId: null, sortOrder: 21, sizeSystem: 'us' },
  { id: 'size-us-8', name: 'US 8', displayKey: 'US 8', type: 'size', parentId: null, sortOrder: 22, sizeSystem: 'us' },
  { id: 'size-us-10', name: 'US 10', displayKey: 'US 10', type: 'size', parentId: null, sortOrder: 23, sizeSystem: 'us' },
  { id: 'size-eu-39', name: 'EU 39', displayKey: 'EU 39', type: 'size', parentId: null, sortOrder: 24, sizeSystem: 'eu' },
  { id: 'size-eu-40', name: 'EU 40', displayKey: 'EU 40', type: 'size', parentId: null, sortOrder: 25, sizeSystem: 'eu' },
  { id: 'size-eu-41', name: 'EU 41', displayKey: 'EU 41', type: 'size', parentId: null, sortOrder: 26, sizeSystem: 'eu' },
  { id: 'size-eu-42', name: 'EU 42', displayKey: 'EU 42', type: 'size', parentId: null, sortOrder: 27, sizeSystem: 'eu' },
  { id: 'size-eu-43', name: 'EU 43', displayKey: 'EU 43', type: 'size', parentId: null, sortOrder: 28, sizeSystem: 'eu' },
  { id: 'size-eu-44', name: 'EU 44', displayKey: 'EU 44', type: 'size', parentId: null, sortOrder: 29, sizeSystem: 'eu' },
  // Waist rows are named as the bare inch measure the import grammar emits;
  // the waist-family filter renders them under their category.
  { id: 'size-waist-28', name: '28', displayKey: '28', type: 'size', parentId: null, sortOrder: 30, synonyms: ['28w', 'w28'], sizeSystem: 'waist' },
  { id: 'size-waist-30', name: '30', displayKey: '30', type: 'size', parentId: null, sortOrder: 31, synonyms: ['30w', 'w30'], sizeSystem: 'waist' },
  { id: 'size-waist-32', name: '32', displayKey: '32', type: 'size', parentId: null, sortOrder: 32, synonyms: ['32w', 'w32'], sizeSystem: 'waist' },
  { id: 'size-waist-34', name: '34', displayKey: '34', type: 'size', parentId: null, sortOrder: 33, synonyms: ['34w', 'w34'], sizeSystem: 'waist' },
  { id: 'size-waist-36', name: '36', displayKey: '36', type: 'size', parentId: null, sortOrder: 34, synonyms: ['36w', 'w36'], sizeSystem: 'waist' },
  { id: 'size-waist-38', name: '38', displayKey: '38', type: 'size', parentId: null, sortOrder: 35, synonyms: ['38w', 'w38'], sizeSystem: 'waist' },
  { id: 'size-waist-40', name: '40', displayKey: '40', type: 'size', parentId: null, sortOrder: 36, synonyms: ['40w', 'w40'], sizeSystem: 'waist' },
  { id: 'size-waist-42', name: '42', displayKey: '42', type: 'size', parentId: null, sortOrder: 37, synonyms: ['42w', 'w42'], sizeSystem: 'waist' },
];

// Canonical display names are the single spelling per brand (recorded in
// migration 413): 'Adidas' not 'adidas', 'Uniqlo' not 'UNIQLO', 'Stussy'
// not 'Stüssy', 'Celine' not 'Céline' (the accented spelling rides as a
// synonym). Case/accent/punctuation variants resolve through the backend
// brand resolver, not through duplicate rows.
const brandNodes: TaxonomyNode[] = [
  { id: 'brand-nike', name: 'Nike', displayKey: 'Nike', type: 'brand', parentId: null, sortOrder: 0 },
  { id: 'brand-adidas', name: 'Adidas', displayKey: 'Adidas', type: 'brand', parentId: null, sortOrder: 1 },
  { id: 'brand-zara', name: 'Zara', displayKey: 'Zara', type: 'brand', parentId: null, sortOrder: 2 },
  { id: 'brand-hm', name: 'H&M', displayKey: 'H&M', type: 'brand', parentId: null, sortOrder: 3, synonyms: ['hm'] },
  { id: 'brand-gucci', name: 'Gucci', displayKey: 'Gucci', type: 'brand', parentId: null, sortOrder: 4 },
  { id: 'brand-prada', name: 'Prada', displayKey: 'Prada', type: 'brand', parentId: null, sortOrder: 5 },
  { id: 'brand-uniqlo', name: 'Uniqlo', displayKey: 'Uniqlo', type: 'brand', parentId: null, sortOrder: 6 },
  { id: 'brand-levis', name: "Levi's", displayKey: "Levi's", type: 'brand', parentId: null, sortOrder: 7, synonyms: ['levi', 'levis', 'levi strauss'] },
  { id: 'brand-asos', name: 'ASOS', displayKey: 'ASOS', type: 'brand', parentId: null, sortOrder: 8 },
  { id: 'brand-puma', name: 'Puma', displayKey: 'Puma', type: 'brand', parentId: null, sortOrder: 9 },
  { id: 'brand-reebok', name: 'Reebok', displayKey: 'Reebok', type: 'brand', parentId: null, sortOrder: 10 },
  { id: 'brand-new-balance', name: 'New Balance', displayKey: 'New Balance', type: 'brand', parentId: null, sortOrder: 11 },
  { id: 'brand-asics', name: 'Asics', displayKey: 'Asics', type: 'brand', parentId: null, sortOrder: 12 },
  { id: 'brand-louis-vuitton', name: 'Louis Vuitton', displayKey: 'Louis Vuitton', type: 'brand', parentId: null, sortOrder: 13, synonyms: ['lv'] },
  { id: 'brand-burberry', name: 'Burberry', displayKey: 'Burberry', type: 'brand', parentId: null, sortOrder: 14 },
  { id: 'brand-balenciaga', name: 'Balenciaga', displayKey: 'Balenciaga', type: 'brand', parentId: null, sortOrder: 15 },
  { id: 'brand-givenchy', name: 'Givenchy', displayKey: 'Givenchy', type: 'brand', parentId: null, sortOrder: 16 },
  { id: 'brand-valentino', name: 'Valentino', displayKey: 'Valentino', type: 'brand', parentId: null, sortOrder: 17 },
  { id: 'brand-saint-laurent', name: 'Saint Laurent', displayKey: 'Saint Laurent', type: 'brand', parentId: null, sortOrder: 18, synonyms: ['ysl'] },
  { id: 'brand-carhartt', name: 'Carhartt', displayKey: 'Carhartt', type: 'brand', parentId: null, sortOrder: 19 },
  { id: 'brand-patagonia', name: 'Patagonia', displayKey: 'Patagonia', type: 'brand', parentId: null, sortOrder: 20 },
  { id: 'brand-the-north-face', name: 'The North Face', displayKey: 'The North Face', type: 'brand', parentId: null, sortOrder: 21, synonyms: ['north face', 'tnf'] },
  { id: 'brand-supreme', name: 'Supreme', displayKey: 'Supreme', type: 'brand', parentId: null, sortOrder: 22 },
  { id: 'brand-stussy', name: 'Stussy', displayKey: 'Stussy', type: 'brand', parentId: null, sortOrder: 23, synonyms: ['stüssy'] },
  { id: 'brand-palace', name: 'Palace', displayKey: 'Palace', type: 'brand', parentId: null, sortOrder: 24 },
  { id: 'brand-mango', name: 'Mango', displayKey: 'Mango', type: 'brand', parentId: null, sortOrder: 25 },
  { id: 'brand-topshop', name: 'Topshop', displayKey: 'Topshop', type: 'brand', parentId: null, sortOrder: 26 },
  { id: 'brand-wrangler', name: 'Wrangler', displayKey: 'Wrangler', type: 'brand', parentId: null, sortOrder: 27 },
  { id: 'brand-ralph-lauren', name: 'Ralph Lauren', displayKey: 'Ralph Lauren', type: 'brand', parentId: null, sortOrder: 28 },
  { id: 'brand-off-white', name: 'Off-White', displayKey: 'Off-White', type: 'brand', parentId: null, sortOrder: 29 },
  { id: 'brand-stone-island', name: 'Stone Island', displayKey: 'Stone Island', type: 'brand', parentId: null, sortOrder: 30 },
  { id: 'brand-converse', name: 'Converse', displayKey: 'Converse', type: 'brand', parentId: null, sortOrder: 31 },
  { id: 'brand-vans', name: 'Vans', displayKey: 'Vans', type: 'brand', parentId: null, sortOrder: 32 },
  { id: 'brand-chanel', name: 'Chanel', displayKey: 'Chanel', type: 'brand', parentId: null, sortOrder: 33 },
  { id: 'brand-hermes', name: 'Hermès', displayKey: 'Hermès', type: 'brand', parentId: null, sortOrder: 34 },
  { id: 'brand-dior', name: 'Dior', displayKey: 'Dior', type: 'brand', parentId: null, sortOrder: 35 },
  { id: 'brand-bottega-veneta', name: 'Bottega Veneta', displayKey: 'Bottega Veneta', type: 'brand', parentId: null, sortOrder: 36 },
  { id: 'brand-versace', name: 'Versace', displayKey: 'Versace', type: 'brand', parentId: null, sortOrder: 37 },
  // UK/US secondhand-market expansion (migration 413) — the names the
  // hardcoded autocomplete/intelligence vocabularies already gestured at.
  { id: 'brand-lacoste', name: 'Lacoste', displayKey: 'Lacoste', type: 'brand', parentId: null, sortOrder: 39 },
  { id: 'brand-tommy-hilfiger', name: 'Tommy Hilfiger', displayKey: 'Tommy Hilfiger', type: 'brand', parentId: null, sortOrder: 40, synonyms: ['tommy'] },
  { id: 'brand-calvin-klein', name: 'Calvin Klein', displayKey: 'Calvin Klein', type: 'brand', parentId: null, sortOrder: 41 },
  { id: 'brand-armani', name: 'Armani', displayKey: 'Armani', type: 'brand', parentId: null, sortOrder: 42, synonyms: ['giorgio armani'] },
  { id: 'brand-superdry', name: 'Superdry', displayKey: 'Superdry', type: 'brand', parentId: null, sortOrder: 43 },
  { id: 'brand-fred-perry', name: 'Fred Perry', displayKey: 'Fred Perry', type: 'brand', parentId: null, sortOrder: 44 },
  { id: 'brand-barbour', name: 'Barbour', displayKey: 'Barbour', type: 'brand', parentId: null, sortOrder: 45 },
  { id: 'brand-dr-martens', name: 'Dr. Martens', displayKey: 'Dr. Martens', type: 'brand', parentId: null, sortOrder: 46, synonyms: ['docs'] },
  { id: 'brand-timberland', name: 'Timberland', displayKey: 'Timberland', type: 'brand', parentId: null, sortOrder: 47 },
  { id: 'brand-champion', name: 'Champion', displayKey: 'Champion', type: 'brand', parentId: null, sortOrder: 48 },
  { id: 'brand-canada-goose', name: 'Canada Goose', displayKey: 'Canada Goose', type: 'brand', parentId: null, sortOrder: 49 },
  { id: 'brand-moncler', name: 'Moncler', displayKey: 'Moncler', type: 'brand', parentId: null, sortOrder: 50 },
  { id: 'brand-michael-kors', name: 'Michael Kors', displayKey: 'Michael Kors', type: 'brand', parentId: null, sortOrder: 51 },
  { id: 'brand-coach', name: 'Coach', displayKey: 'Coach', type: 'brand', parentId: null, sortOrder: 52 },
  { id: 'brand-fendi', name: 'Fendi', displayKey: 'Fendi', type: 'brand', parentId: null, sortOrder: 53 },
  { id: 'brand-celine', name: 'Celine', displayKey: 'Celine', type: 'brand', parentId: null, sortOrder: 54, synonyms: ['céline'] },
  // 'Other' keeps its role as the picker tail.
  { id: 'brand-other', name: 'Other', displayKey: 'Other', type: 'brand', parentId: null, sortOrder: 55 },
];

// Curated luxury classification. Lives in the taxonomy contract so the
// luxury heuristic has a single source of truth alongside the brand nodes
// it classifies — not a parallel array in a screen utility file.
const LUXURY_BRAND_IDS: ReadonlySet<string> = new Set([
  'brand-gucci',
  'brand-prada',
  'brand-louis-vuitton',
  'brand-chanel',
  'brand-hermes',
  'brand-dior',
  'brand-balenciaga',
  'brand-bottega-veneta',
  'brand-saint-laurent',
  'brand-burberry',
  'brand-versace',
  'brand-givenchy',
  'brand-valentino',
]);

export const LUXURY_BRAND_NAMES: readonly string[] = brandNodes
  .filter((node) => LUXURY_BRAND_IDS.has(node.id))
  .map((node) => node.name);

const colourNodes: TaxonomyNode[] = [
  // Synonyms mirror migration 419's DB rows 1:1 — the fold set the
  // write-path normaliser and the suggestion layer converge on.
  { id: 'colour-black', name: 'Black', displayKey: 'black', type: 'colour', parentId: null, sortOrder: 0, synonyms: ['jet black', 'true black'] },
  { id: 'colour-white', name: 'White', displayKey: 'white', type: 'colour', parentId: null, sortOrder: 1, synonyms: ['off-white', 'off white'] },
  { id: 'colour-navy', name: 'Navy', displayKey: 'navy', type: 'colour', parentId: null, sortOrder: 2, synonyms: ['navy blue', 'dark blue'] },
  { id: 'colour-blue', name: 'Blue', displayKey: 'blue', type: 'colour', parentId: null, sortOrder: 3, synonyms: ['royal blue', 'light blue', 'sky blue'] },
  { id: 'colour-red', name: 'Red', displayKey: 'red', type: 'colour', parentId: null, sortOrder: 4, synonyms: ['scarlet', 'fire red'] },
  { id: 'colour-green', name: 'Green', displayKey: 'green', type: 'colour', parentId: null, sortOrder: 5, synonyms: ['bottle green', 'forest green'] },
  { id: 'colour-brown', name: 'Brown', displayKey: 'brown', type: 'colour', parentId: null, sortOrder: 6, synonyms: ['chocolate'] },
  { id: 'colour-beige', name: 'Beige', displayKey: 'beige', type: 'colour', parentId: null, sortOrder: 7, synonyms: ['nude', 'sand'] },
  { id: 'colour-grey', name: 'Grey', displayKey: 'grey', type: 'colour', parentId: null, sortOrder: 8, synonyms: ['gray', 'charcoal', 'heather grey'] },
  { id: 'colour-cream', name: 'Cream', displayKey: 'cream', type: 'colour', parentId: null, sortOrder: 9, synonyms: ['ivory'] },
  { id: 'colour-olive', name: 'Olive', displayKey: 'olive', type: 'colour', parentId: null, sortOrder: 10, synonyms: ['khaki', 'army green'] },
  { id: 'colour-burgundy', name: 'Burgundy', displayKey: 'burgundy', type: 'colour', parentId: null, sortOrder: 11, synonyms: ['maroon', 'wine', 'oxblood'] },
  { id: 'colour-pink', name: 'Pink', displayKey: 'pink', type: 'colour', parentId: null, sortOrder: 12, synonyms: ['blush', 'hot pink'] },
  { id: 'colour-yellow', name: 'Yellow', displayKey: 'yellow', type: 'colour', parentId: null, sortOrder: 13, synonyms: ['mustard'] },
  { id: 'colour-orange', name: 'Orange', displayKey: 'orange', type: 'colour', parentId: null, sortOrder: 14, synonyms: ['rust', 'terracotta'] },
  { id: 'colour-purple', name: 'Purple', displayKey: 'purple', type: 'colour', parentId: null, sortOrder: 15, synonyms: ['lilac', 'lavender', 'violet'] },
  { id: 'colour-khaki', name: 'Khaki', displayKey: 'khaki', type: 'colour', parentId: null, sortOrder: 16 },
  { id: 'colour-tan', name: 'Tan', displayKey: 'tan', type: 'colour', parentId: null, sortOrder: 17, synonyms: ['camel'] },
  // The facet wave's three additions (migration 419 seeds the DB 1:1 with
  // this list): Teal, Gold and the multicolour catch-all.
  { id: 'colour-teal', name: 'Teal', displayKey: 'teal', type: 'colour', parentId: null, sortOrder: 18, synonyms: ['turquoise'] },
  { id: 'colour-gold', name: 'Gold', displayKey: 'gold', type: 'colour', parentId: null, sortOrder: 19, synonyms: ['metallic gold'] },
  { id: 'colour-multicolour', name: 'Multicolour', displayKey: 'multicolour', type: 'colour', parentId: null, sortOrder: 20, synonyms: ['multi', 'multicolor', 'colourful', 'colorful'] },
];

// Modest secondhand-market material vocabulary (migration 413). The
// attribute registry still validates 'material' as free text — these rows
// are the vocabulary a later wave tightens that constraint against.
const materialNodes: TaxonomyNode[] = [
  { id: 'material-leather', name: 'Leather', displayKey: 'leather', type: 'material', parentId: null, sortOrder: 0 },
  { id: 'material-suede', name: 'Suede', displayKey: 'suede', type: 'material', parentId: null, sortOrder: 1 },
  { id: 'material-denim', name: 'Denim', displayKey: 'denim', type: 'material', parentId: null, sortOrder: 2 },
  { id: 'material-cotton', name: 'Cotton', displayKey: 'cotton', type: 'material', parentId: null, sortOrder: 3 },
  { id: 'material-cashmere', name: 'Cashmere', displayKey: 'cashmere', type: 'material', parentId: null, sortOrder: 4 },
  { id: 'material-wool', name: 'Wool', displayKey: 'wool', type: 'material', parentId: null, sortOrder: 5 },
  { id: 'material-silk', name: 'Silk', displayKey: 'silk', type: 'material', parentId: null, sortOrder: 6 },
  { id: 'material-linen', name: 'Linen', displayKey: 'linen', type: 'material', parentId: null, sortOrder: 7 },
  { id: 'material-nylon', name: 'Nylon', displayKey: 'nylon', type: 'material', parentId: null, sortOrder: 8 },
  { id: 'material-polyester', name: 'Polyester', displayKey: 'polyester', type: 'material', parentId: null, sortOrder: 9 },
  { id: 'material-canvas', name: 'Canvas', displayKey: 'canvas', type: 'material', parentId: null, sortOrder: 10 },
  { id: 'material-shearling', name: 'Shearling', displayKey: 'shearling', type: 'material', parentId: null, sortOrder: 11 },
  { id: 'material-silver', name: 'Silver', displayKey: 'silver', type: 'material', parentId: null, sortOrder: 12 },
  { id: 'material-gold', name: 'Gold', displayKey: 'gold', type: 'material', parentId: null, sortOrder: 13 },
  { id: 'material-18k-gold', name: '18k Gold', displayKey: '18k-gold', type: 'material', parentId: null, sortOrder: 14, synonyms: ['18kt gold', '18k gold'] },
  { id: 'material-stainless-steel', name: 'Stainless steel', displayKey: 'stainless-steel', type: 'material', parentId: null, sortOrder: 15 },
];

// ── Category-aware size routing (wave 81) ─────────────────────────────────
//
// migration 413's size_system column exists so a composer can offer the size
// family a listing's category actually uses instead of one flat 38-item list
// (a shoes seller should not scroll past 24 alpha sizes to reach UK 8). The
// routing table lives here — beside the size_system tags it resolves — not in
// each screen, so the composer, the import workbench and the web mirror all
// answer "which sizes does this category offer" the same way. Mirrored 1:1 in
// web/src/lib/contracts/taxonomy.ts; the parity lock is
// web/src/parity-tests/catalogueTaxonomyConvergence.test.ts.

/**
 * The size families a picked category routes to, or null when no family can
 * be resolved.
 *
 * Resolution is leaf-first: the subcategory ('women-shoes') is the honest
 * signal — a root ('Women') proves nothing about which family its sizes
 * belong to. The taxonomy's own id grammar carries the group: every
 * '*-shoes' leaf routes to the UK/EU families (sizeMapping's SHOE group),
 * every '*-clothing' leaf to alpha ('One size' rides in alpha, so it is
 * offered with the rest of the family). A display-name match covers the
 * surfaces that store names ('Shoes', 'Clothing') — every node sharing a
 * routing-relevant name routes the same way, so the cross-parent ambiguity
 * of those names is harmless here.
 *
 * null means "unrouted": no category picked yet, or a category the taxonomy
 * carries no size family for (bags, electronics, home…). Callers keep the
 * full list — honest, because the family genuinely cannot be resolved from
 * what the seller has picked.
 */
export function routeSizeSystemsForCategory(
  categories: readonly TaxonomyNode[],
  categoryId: string | null | undefined,
  subcategoryId?: string | null | undefined,
): TaxonomySizeSystem[] | null {
  const findNode = (value: string | null | undefined): TaxonomyNode | undefined => {
    const v = value?.trim();
    if (!v) return undefined;
    return categories.find((n) => n.id === v || n.name === v);
  };
  const node = findNode(subcategoryId) ?? findNode(categoryId);
  if (!node) return null;
  if (node.id.endsWith('-shoes') || node.name.toLowerCase() === 'shoes') {
    return ['uk', 'eu'];
  }
  if (node.id.endsWith('-clothing') || node.name.toLowerCase() === 'clothing') {
    return ['alpha'];
  }
  return null;
}

/**
 * The size rows a Size picker offers for a draft's category — the routed
 * families' sizes in taxonomy order, or the full list when no family
 * resolves (routeSizeSystemsForCategory). A routed family that yields no
 * rows (a taxonomy missing that family) also falls back to the full list
 * rather than offering an empty picker.
 */
export function sizesForCategoryRoute(
  sizes: readonly TaxonomyNode[],
  categories: readonly TaxonomyNode[],
  categoryId: string | null | undefined,
  subcategoryId?: string | null | undefined,
): TaxonomyNode[] {
  const systems = routeSizeSystemsForCategory(categories, categoryId, subcategoryId);
  if (!systems) return [...sizes];
  const wanted = new Set(systems);
  const routed = sizes.filter((n) => n.sizeSystem != null && wanted.has(n.sizeSystem));
  return routed.length > 0 ? routed : [...sizes];
}

export const CONDITION_NAMES: readonly string[] = conditionNodes.map(n => n.name);

/**
 * Guided-condition copy keys (in the `listing` namespace) for each grade —
 * the per-option definition rows shown inside the condition picker, the
 * pattern eBay uses in `listing_form_condition_definitions` (label +
 * definition per grade). Keyed by node name because the pickers deal in
 * display names; the node's own id stays the stable storage value.
 */
export const CONDITION_DESCRIPTION_I18N_KEYS: Readonly<Record<string, string>> = {
  'New with tags': 'condition.newWithTags',
  'Very good': 'condition.veryGood',
  'Good': 'condition.good',
  'Satisfactory': 'condition.satisfactory',
};

export const TAXONOMY_SEED: TaxonomyCollection = {
  categories: categoryNodes,
  conditions: conditionNodes,
  sizes: sizeNodes,
  brands: brandNodes,
  colours: colourNodes,
  materials: materialNodes,
};
