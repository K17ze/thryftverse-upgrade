/**
 * Catalogue depth plan — which departments get real stock, what the stock is,
 * and what it is worth. Consumed by scripts/seed-catalogue-depth.ts.
 *
 * Keys are leaf taxonomy_nodes ids (the value listings.subcategory carries and
 * the value /category/[slug]?sub=<node id> resolves). `count` is the number of
 * listings the department carries, weighted toward the departments this product
 * actually sells — fashion, designer goods, watches, collectables — because a
 * marketplace is judged on the density of the surfaces a buyer lands on, not on
 * even coverage of every node in a taxonomy.
 *
 * Materials and colours are spellings from migration 413 / 419's vocabularies
 * (the values listings.material and listings.colour are generated from), so the
 * facet rails have rows to count. `size` names a taxonomy size_system.
 */

import type { AttributeFamily, BrandTier, KindSpec, LeafSpec } from './catalogue-depth-vocabulary.js';

const kind = (
  nouns: string[],
  media: string,
  attrs: AttributeFamily,
  resale: [number, number],
  tiers: BrandTier[],
  extra: Partial<KindSpec> = {},
): KindSpec => ({
  nouns,
  media,
  attrs,
  resale,
  tiers,
  retailMult: [2.2, 3.8],
  ...extra,
});

const WOOL = ['Wool', 'Cashmere'];
const COTTON = ['Cotton', 'Denim'];
const SYNTH = ['Nylon', 'Polyester'];
const LEATHER = ['Leather', 'Suede'];
const NEUTRALS = ['Black', 'White', 'Cream', 'Beige', 'Grey', 'Navy', 'Tan', 'Brown'];
const EARTHWEAR = ['Olive', 'Khaki', 'Brown', 'Tan', 'Beige', 'Navy'];

export const CATALOGUE_SPEC: Record<string, LeafSpec> = {
  'women-clothing': {
    count: 46,
    kinds: [
      kind(['Wool Blend Overcoat', 'Tailored Wool Coat', 'Longline Cardigan'], 'outerwear', 'apparel', [45, 190], ['premium', 'luxury', 'highstreet'], { size: 'alpha', fit: true, materials: WOOL, colours: EARTHWEAR }),
      kind(['Cashmere Knit Sweater', 'Cable Knit Jumper', 'Merino Crew Neck'], 'knitwear', 'apparel', [28, 140], ['premium', 'luxury', 'highstreet'], { size: 'alpha', fit: true, materials: WOOL, colours: NEUTRALS }),
      kind(['Silk Slip Dress', 'Pleated Midi Dress', 'Wrap Dress'], 'dresses', 'apparel', [22, 120], ['highstreet', 'premium', 'luxury'], { size: 'alpha', fit: true, materials: ['Silk', 'Polyester'], colours: ['Black', 'Burgundy', 'Green', 'Cream', 'Pink'] }),
      kind(['Straight-Leg Jeans', 'High-Waist Denim', 'Wide-Leg Trousers'], 'denim', 'apparel', [18, 85], ['highstreet', 'street', 'premium'], { size: 'waist', fit: true, materials: COTTON, colours: ['Blue', 'Black', 'White'] }),
      kind(['Poplin Shirt', 'Oversized Cotton Shirt', 'Silk Blouse'], 'shirts', 'apparel', [15, 70], ['highstreet', 'premium'], { size: 'alpha', fit: true, materials: ['Cotton', 'Silk', 'Linen'], colours: NEUTRALS }),
      kind(['Quilted Liner Jacket', 'Anorak', 'Belted Trench'], 'outerwear', 'apparel', [40, 220], ['premium', 'luxury'], { size: 'alpha', fit: true, materials: SYNTH, colours: EARTHWEAR }),
    ],
  },
  'men-clothing': {
    count: 42,
    kinds: [
      kind(['Harrington Jacket', 'Wax Cotton Jacket', 'Field Jacket'], 'outerwear', 'apparel', [45, 240], ['premium'], { size: 'alpha', fit: true, materials: ['Cotton', 'Nylon'], colours: ['Olive', 'Navy', 'Khaki', 'Black'] }),
      kind(['Chambray Shirt', 'Oxford Shirt', 'Linen Shirt'], 'shirts', 'apparel', [15, 75], ['highstreet', 'premium'], { size: 'alpha', fit: true, materials: ['Cotton', 'Linen'], colours: ['Blue', 'White', 'Grey', 'Navy'] }),
      kind(['Straight Jeans', 'Selvedge Denim', 'Cargo Trousers'], 'denim', 'apparel', [20, 95], ['highstreet', 'street', 'premium'], { size: 'waist', fit: true, materials: COTTON, colours: ['Blue', 'Black', 'Khaki'] }),
      kind(['Crewneck Sweatshirt', 'Logo Hoodie', 'Half-Zip Fleece'], 'streetwear', 'apparel', [18, 90], ['street', 'sport'], { size: 'alpha', fit: true, materials: SYNTH, colours: NEUTRALS }),
      kind(['Lambswool Cardigan', 'Crew Knit', 'Fine-Gauge Polo'], 'knitwear', 'apparel', [25, 130], ['premium', 'highstreet'], { size: 'alpha', fit: true, materials: WOOL, colours: NEUTRALS }),
    ],
  },
  'designer-clothing': {
    count: 30,
    kinds: [
      kind(['Monogram Wool Trouser', 'Silk Twill Shirt', 'Pleated Trouser'], 'shirts', 'apparel', [180, 950], ['luxury'], { size: 'alpha', fit: true, materials: ['Wool', 'Silk'], colours: NEUTRALS, retailMult: [3.2, 6] }),
      kind(['Cashmere Sweater', 'Intarsia Knit', 'Merino Cardigan'], 'knitwear', 'apparel', [150, 700], ['luxury'], { size: 'alpha', fit: true, materials: WOOL, colours: NEUTRALS, retailMult: [3.2, 6] }),
      kind(['Tailored Wool Blazer', 'Double-Breasted Jacket'], 'outerwear', 'apparel', [220, 1200], ['luxury'], { size: 'alpha', fit: true, materials: ['Wool'], colours: ['Black', 'Navy', 'Grey', 'Cream'], retailMult: [3.5, 6.5] }),
    ],
  },
  'women-shoes': {
    count: 24,
    kinds: [
      kind(['Leather Ankle Boot', 'Suede Chelsea Boot', 'Knee-High Boot'], 'sneakers', 'shoes', [40, 260], ['premium', 'luxury', 'highstreet'], { size: 'uk', materials: LEATHER, colours: ['Black', 'Tan', 'Brown', 'Cream'], retailMult: [2.6, 4.5] }),
      kind(['Quilted Leather Flat', 'Leather Loafer', 'Slingback Pump'], 'bags', 'shoes', [60, 420], ['luxury', 'premium'], { size: 'uk', materials: LEATHER, colours: ['Black', 'Beige', 'Gold', 'White'], retailMult: [3, 5] }),
      kind(['Court Sneaker', 'Low-Top Sneaker', 'Canvas Trainer'], 'sneakers', 'shoes', [25, 160], ['street', 'highstreet'], { size: 'eu', materials: ['Canvas', 'Leather'], colours: ['White', 'Black', 'Green'], retailMult: [2.2, 3.6] }),
    ],
  },
  'men-shoes': {
    count: 24,
    kinds: [
      kind(['Retro Runner', 'Low Sneaker', 'High-Top Trainer'], 'sneakers', 'shoes', [35, 220], ['street', 'sport'], { size: 'uk', models: ['90', '550', 'Old Skool'], materials: ['Leather', 'Suede', 'Canvas'], colours: ['White', 'Grey', 'Navy', 'Black'], retailMult: [2.2, 3.8] }),
      kind(['Leather Derby', 'Suede Chukka', 'Brogue Boot'], 'sneakers', 'shoes', [55, 340], ['premium', 'luxury'], { size: 'uk', materials: LEATHER, colours: ['Brown', 'Black', 'Tan'], retailMult: [2.8, 4.6] }),
    ],
  },
  'designer-shoes': {
    count: 18,
    kinds: [
      kind(['Leather Court Shoe', 'Monogram Sneaker', 'Rubber Derby'], 'sneakers', 'shoes', [180, 780], ['luxury'], { size: 'eu', materials: LEATHER, colours: ['White', 'Black', 'Cream', 'Tan'], retailMult: [3.2, 5.5] }),
    ],
  },
  'women-bags': {
    count: 22,
    kinds: [
      kind(['Quilted Shoulder Bag', 'Chain Crossbody', 'Top-Handle Bag'], 'bags', 'bags', [60, 480], ['premium', 'luxury', 'highstreet'], { size: 'one-size', materials: LEATHER, colours: ['Black', 'Burgundy', 'Cream', 'Tan'], retailMult: [2.6, 4.5] }),
      kind(['Leather Tote', 'Canvas Weekender', 'Nylon Backpack'], 'bags', 'bags', [40, 320], ['premium', 'street', 'highstreet'], { size: 'one-size', materials: ['Leather', 'Canvas', 'Nylon'], colours: ['Black', 'Navy', 'Beige'] }),
    ],
  },
  'designer-bags': {
    count: 22,
    kinds: [
      kind(['Structured Leather Bag', 'Intrecciato Briefcase', 'Monogram Holdall'], 'bags', 'bags', [420, 2600], ['luxury'], { size: 'one-size', materials: LEATHER, colours: ['Black', 'Brown', 'Tan', 'Cream'], retailMult: [3.2, 6] }),
    ],
  },
  'designer-jewellery': {
    count: 22,
    kinds: [
      kind(['Steel Chronograph Watch', 'Automatic Dress Watch', 'Quartz Field Watch'], 'watches', 'accessories', [350, 4200], ['luxury', 'premium'], { size: 'one-size', materials: ['Stainless steel', 'Silver', 'Gold'], colours: ['Silver', 'Gold', 'Black'], retailMult: [2.8, 5.5] }),
      kind(['18k Chain Necklace', 'Signet Ring', 'Cuff Bracelet'], 'watches', 'accessories', [180, 1900], ['luxury'], { size: 'one-size', materials: ['18k Gold', 'Silver', 'Gold'], colours: ['Gold', 'Silver'], retailMult: [2.6, 4.5] }),
    ],
  },
  'women-accessories': {
    count: 16,
    kinds: [
      kind(['Silk Scarf', 'Wool Blanket Scarf', 'Leather Belt'], 'bags', 'accessories', [18, 160], ['premium', 'luxury', 'highstreet'], { size: 'one-size', materials: ['Silk', 'Wool', 'Leather'], colours: ['Cream', 'Burgundy', 'Black'] }),
      kind(['Suede Hat', 'Wool Flat Cap'], 'dresses', 'accessories', [20, 120], ['premium'], { size: 'one-size', materials: ['Suede', 'Wool'], colours: ['Brown', 'Grey', 'Black'] }),
    ],
  },
  'men-accessories': {
    count: 14,
    kinds: [
      kind(['Leather Wallet', 'Canvas Weekender', 'Knitted Beanie'], 'bags', 'accessories', [15, 140], ['premium', 'highstreet'], { size: 'one-size', materials: ['Leather', 'Canvas', 'Wool'], colours: ['Brown', 'Black', 'Navy'] }),
    ],
  },
  'women-beauty': {
    count: 12,
    kinds: [
      kind(['Eau de Parfum 100ml', 'Eau de Toilette 50ml', 'Body Oil 200ml'], 'collectables', 'beauty', [22, 180], ['luxury', 'premium'], { size: 'one-size', retailMult: [1.6, 2.8] }),
    ],
  },
  'men-grooming': {
    count: 8,
    kinds: [
      kind(['Safety Razor Set', 'Cologne 100ml', 'Shaving Brush Kit'], 'collectables', 'beauty', [15, 120], ['premium'], { size: 'one-size', retailMult: [1.6, 2.6] }),
    ],
  },
  'kids-clothing': {
    count: 18,
    kinds: [
      kind(['Puffer Jacket', 'Cotton Dungarees', 'Knit Jumper'], 'knitwear', 'apparel', [8, 45], ['highstreet', 'street'], { size: 'alpha', materials: COTTON, colours: ['Blue', 'Green', 'Pink', 'Cream'], retailMult: [2.2, 3.5] }),
    ],
  },
  'kids-shoes': {
    count: 12,
    kinds: [
      kind(['Velcro Trainer', 'High-Top Kids Sneaker', 'Winter Boot'], 'sneakers', 'shoes', [8, 55], ['street'], { size: 'uk', materials: ['Canvas', 'Leather'], colours: ['White', 'Blue', 'Black'], retailMult: [2, 3.2] }),
    ],
  },
  'kids-toys': {
    count: 10,
    kinds: [
      kind(['Wooden Building Set', 'Die-Cast Model Lot', 'Plush Collection'], 'collectables', 'collectable', [8, 70], ['highstreet'], { size: 'one-size', retailMult: [1.8, 3] }),
    ],
  },
  'hob-trading': {
    count: 14,
    kinds: [
      kind(['Trading Card Lot', 'Vintage Sports Card Pack', 'First-Edition Card'], 'collectables', 'collectable', [12, 320], ['street'], { size: 'one-size', retailMult: [1.4, 4] }),
    ],
  },
  'hob-coins': {
    count: 10,
    kinds: [
      kind(['Silver Proof Coin Set', 'Pre-Decimal Coin Pair'], 'watches', 'collectable', [20, 420], [], { size: 'one-size', retailMult: [1.3, 2.6] }),
    ],
  },
  'hob-stamps': {
    count: 8,
    kinds: [
      kind(['Vintage Stamp Album', 'Commemorative Stamp Folder'], 'collectables', 'collectable', [10, 160], [], { size: 'one-size', retailMult: [1.4, 2.4] }),
    ],
  },
  'hob-memorabilia': {
    count: 12,
    kinds: [
      kind(['Match-Worn Programme', 'Framed Tour Poster', 'Signed Print'], 'collectables', 'collectable', [15, 380], [], { size: 'one-size', retailMult: [1.5, 3.4] }),
    ],
  },
  'hob-arts': {
    count: 10,
    kinds: [
      kind(['Studio Pottery Vase', 'Cast Bronze Figure', 'Original Screenprint'], 'home', 'collectable', [30, 520], [], { size: 'one-size', retailMult: [1.6, 3.2] }),
    ],
  },
  'hob-board': {
    count: 8,
    kinds: [
      kind(['First-Print Board Game', 'Strategy Game Set'], 'collectables', 'collectable', [10, 90], [], { size: 'one-size', retailMult: [1.6, 2.6] }),
    ],
  },
  'hob-tabletop': {
    count: 6,
    kinds: [
      kind(['Miniature Starter Army', 'Painted Tabletop Lot'], 'collectables', 'collectable', [15, 140], [], { size: 'one-size', retailMult: [1.5, 2.6] }),
    ],
  },
  'hob-puzzles': {
    count: 4,
    kinds: [kind(['Antique Jigsaw in Tin'], 'collectables', 'collectable', [8, 60], [], { size: 'one-size', retailMult: [1.6, 2.4] })],
  },
  'hob-music': {
    count: 6,
    kinds: [kind(['Acoustic Guitar', 'Belt-Drive Turntable'], 'collectables', 'collectable', [40, 380], [], { size: 'one-size', retailMult: [1.8, 3] })],
  },
  'hob-postcards': {
    count: 4,
    kinds: [kind(['Vintage Postcard Album'], 'collectables', 'collectable', [8, 70], [], { size: 'one-size', retailMult: [1.4, 2.2] })],
  },
  'hob-storage': {
    count: 4,
    kinds: [kind(['Oak Document Chest', 'Brass-Bound Trunk'], 'home', 'home', [30, 220], [], { size: 'one-size', retailMult: [1.8, 2.8] })],
  },
  'elec-cameras': {
    count: 12,
    kinds: [
      kind(['35mm Rangefinder Camera', 'SLR Body with 50mm', 'Medium-Format Folder'], 'optics', 'device', [120, 1400], [], { size: 'one-size', retailMult: [1.6, 2.8] }),
    ],
  },
  'elec-audio': {
    count: 10,
    kinds: [kind(['Over-Ear Studio Headphones', 'Valve Amplifier', 'Record Player'], 'devices', 'device', [40, 380], [], { size: 'one-size', retailMult: [1.7, 2.8] })],
  },
  'elec-phones': {
    count: 10,
    kinds: [kind(['Unlocked Smartphone 128GB', 'Candybar Feature Phone'], 'devices', 'device', [40, 420], [], { size: 'one-size', retailMult: [1.5, 2.6] })],
  },
  'elec-computers': {
    count: 8,
    kinds: [kind(['13-inch Laptop 16GB', 'Mechanical Keyboard'], 'devices', 'device', [60, 520], [], { size: 'one-size', retailMult: [1.6, 2.6] })],
  },
  'elec-gaming': {
    count: 8,
    kinds: [kind(['Console Bundle', 'Handheld Console'], 'devices', 'device', [40, 320], [], { size: 'one-size', retailMult: [1.5, 2.4] })],
  },
  'elec-wearables': {
    count: 8,
    kinds: [kind(['GPS Sports Watch', 'Smartwatch with Steel Link'], 'watches', 'device', [45, 340], [], { size: 'one-size', retailMult: [1.6, 2.6] })],
  },
  'elec-tablets': {
    count: 5,
    kinds: [kind(['10-inch Tablet 64GB'], 'devices', 'device', [50, 300], [], { size: 'one-size', retailMult: [1.5, 2.4] })],
  },
  'elec-tv': {
    count: 4,
    kinds: [kind(['43-inch Television'], 'devices', 'device', [60, 320], [], { size: 'one-size', retailMult: [1.5, 2.4] })],
  },
  'elec-beauty': {
    count: 4,
    kinds: [kind(['Ionic Hair Dryer'], 'devices', 'device', [20, 120], [], { size: 'one-size', retailMult: [1.6, 2.4] })],
  },
  'elec-other': {
    count: 4,
    kinds: [kind(['Digital Radio Dock'], 'devices', 'device', [15, 90], [], { size: 'one-size', retailMult: [1.6, 2.4] })],
  },
  'home-cookware': {
    count: 10,
    kinds: [kind(['Enamel Casserole Dish', 'Cast-Iron Skillet', 'Stainless Saucepans'], 'home', 'home', [15, 140], [], { size: 'one-size', retailMult: [1.8, 3] })],
  },
  'home-tableware': {
    count: 10,
    kinds: [kind(['Bone China Service', 'Hand-Thrown Tableware Set', 'Sterling Flatware Canteen'], 'home', 'home', [25, 260], [], { size: 'one-size', retailMult: [1.8, 3.2] })],
  },
  'home-textiles': {
    count: 8,
    kinds: [kind(['Linen Bed Linen Set', 'Wool Throw', 'Hand-Knotted Runner'], 'home', 'home', [20, 180], [], { size: 'one-size', materials: ['Linen', 'Wool'], colours: ['Cream', 'Beige', 'Grey'], retailMult: [1.8, 3] })],
  },
  'home-accessories': {
    count: 8,
    kinds: [kind(['Rosewood Lounge Chair', 'Studio Ceramic Vase', 'Brass Table Lamp'], 'home', 'home', [40, 480], [], { size: 'one-size', retailMult: [1.8, 3.4] })],
  },
  'home-office': {
    count: 5,
    kinds: [kind(['Oak Desk Organizer', 'Leather Binder Set'], 'home', 'home', [12, 90], [], { size: 'one-size', retailMult: [1.6, 2.6] })],
  },
  'home-diy': {
    count: 5,
    kinds: [kind(['Plane and Chisel Set', 'Brass Hand Tools'], 'home', 'home', [15, 130], [], { size: 'one-size', retailMult: [1.6, 2.6] })],
  },
  'home-kitchen-small': {
    count: 6,
    kinds: [kind(['Refurbished Espresso Machine', 'Toaster Oven'], 'devices', 'device', [25, 190], [], { size: 'one-size', retailMult: [1.6, 2.6] })],
  },
  'home-kitchen-large': {
    count: 4,
    kinds: [kind(['Undercounter Fridge'], 'devices', 'device', [60, 260], [], { size: 'one-size', retailMult: [1.5, 2.4] })],
  },
  'home-care': {
    count: 4,
    kinds: [kind(['Copper Watering Can', 'Wool dryer Set'], 'home', 'home', [8, 60], [], { size: 'one-size', retailMult: [1.6, 2.4] })],
  },
  'home-celebrations': {
    count: 4,
    kinds: [kind(['Hand-Blown Ornament Set'], 'home', 'home', [10, 80], [], { size: 'one-size', retailMult: [1.6, 2.4] })],
  },
  'ent-books': {
    count: 10,
    kinds: [kind(['First Edition, Cloth Bound', 'Signed Poetry Collection', 'Monograph, Ex-Library'], 'collectables', 'media', [8, 140], [], { size: 'one-size', retailMult: [1.4, 2.6] })],
  },
  'ent-music': {
    count: 8,
    kinds: [kind(['Original Press LP', 'Boxed Record Set'], 'collectables', 'media', [10, 180], [], { size: 'one-size', retailMult: [1.4, 2.6] })],
  },
  'ent-magazines': {
    count: 4,
    kinds: [kind(['Bound Magazine Run'], 'collectables', 'media', [6, 60], [], { size: 'one-size', retailMult: [1.3, 2.2] })],
  },
  'ent-video': {
    count: 4,
    kinds: [kind(['Criterion Transfer Set'], 'collectables', 'media', [8, 90], [], { size: 'one-size', retailMult: [1.4, 2.2] })],
  },
  'spt-fitness': {
    count: 10,
    kinds: [kind(['Wool Sports Jersey', 'Reflective Running Jacket', 'Yoga Mat Set'], 'streetwear', 'apparel', [15, 120], ['sport'], { size: 'alpha', materials: SYNTH })],
  },
  'spt-outdoor': {
    count: 10,
    kinds: [kind(['Insulated Mountain Jacket', 'Down Gilet', 'Trekking Boot Pair'], 'sneakers', 'shoes', [35, 240], ['sport', 'premium'], { size: 'uk', materials: ['Nylon', 'Leather'], colours: ['Olive', 'Navy', 'Black'], retailMult: [2, 3.2] })],
  },
  'spt-cycling': {
    count: 6,
    kinds: [kind(['Road Jersey Set', 'Steel Frameset'], 'collectables', 'collectable', [25, 260], [], { size: 'one-size', retailMult: [1.6, 2.8] })],
  },
  'spt-team': {
    count: 6,
    kinds: [kind(['Match Issue Shirt', 'Training Top'], 'streetwear', 'apparel', [15, 140], ['street', 'sport'], { size: 'alpha', materials: SYNTH })],
  },
  'spt-skate': {
    count: 4,
    kinds: [kind(['Complete Skateboard', 'Truck and Wheel Lot'], 'collectables', 'collectable', [20, 160], ['street'], { size: 'one-size', retailMult: [1.6, 2.6] })],
  },
  'spt-racquet': {
    count: 4,
    kinds: [kind(['Wooden Racquet with Cover'], 'collectables', 'collectable', [20, 180], [], { size: 'one-size', retailMult: [1.6, 2.6] })],
  },
  'spt-golf': {
    count: 4,
    kinds: [kind(['Carbon Iron Set', 'Leather Golf Bag'], 'collectables', 'collectable', [40, 320], [], { size: 'one-size', retailMult: [1.6, 2.6] })],
  },
  'spt-water': {
    count: 4,
    kinds: [kind(['Neoprene Wetsuit'], 'streetwear', 'apparel', [30, 180], [], { size: 'alpha', materials: SYNTH, retailMult: [1.8, 2.8] })],
  },
  'spt-casual': {
    count: 4,
    kinds: [kind(['Cricket Whites Set'], 'shirts', 'apparel', [15, 90], [], { size: 'alpha', materials: COTTON, retailMult: [1.8, 2.6] })],
  },
  'cars-classic': {
    count: 3,
    kinds: [kind(['Classic Hatchback, Matching Numbers'], 'collectables', 'collectable', [2500, 9000], [], { size: 'one-size', retailMult: [1.2, 1.8] })],
  },
  'cars-luxury': {
    count: 3,
    kinds: [kind(['Luxury Saloon, Full History'], 'collectables', 'collectable', [6000, 24000], [], { size: 'one-size', retailMult: [1.2, 1.7] })],
  },
  // Yachts — the taxonomy ships an active yachts root with three leaves and the
  // attribute registry maps YACHTS_ATTRIBUTES (year + lengthM required, engineHours
  // + berth optional) to all three, but the catalogue spec never seeded them, so the
  // yachts category rendered empty. Six honest listings across the three leaves give
  // the category real stock; attributesFor already fills the yacht attribute keys.
  'yachts-classic': {
    count: 2,
    kinds: [kind(['Classic Sailing Yacht, Restored', 'Gaff-Ketch, Original Teak'], 'collectables', 'collectable', [45000, 180000], [], { size: 'one-size', retailMult: [1.15, 1.6] })],
  },
  'yachts-motor': {
    count: 2,
    kinds: [kind(['Motor Yacht, Flybridge', 'Day Cruiser, Glazed Cockpit'], 'collectables', 'collectable', [80000, 350000], [], { size: 'one-size', retailMult: [1.15, 1.6] })],
  },
  'yachts-sailing': {
    count: 2,
    kinds: [kind(['Performance Cruising Yacht', 'Cruising Sailing Yacht'], 'collectables', 'collectable', [35000, 140000], [], { size: 'one-size', retailMult: [1.15, 1.6] })],
  },
};
