/** General reference charts; seller measurements determine the actual fit. */
import { NIKE_FOOTWEAR_CHARTS } from './footwearSizeCharts';

export type FootwearChartChoice = 'men' | 'women';
interface SizeGuideRow {
  size: string;
  measurements: Record<string, string>;
}

export interface SizeGuideCategory {
  title: string;
  columns: string[];
  rows: SizeGuideRow[];
  measurementTip: string;
  sizeSystem?: 'UK';
  note?: string;
  source?: { label: string; url: string };
  chartChoices?: { key: FootwearChartChoice; label: string }[];
}

const SIZE_GUIDES: Record<string, SizeGuideCategory> = {
  tops: {
    measurementTip: 'Lay the garment flat. Measure across the chest and from shoulder to hem; compare with a similar item that fits.',
    title: 'Tops — Chest & Length',
    columns: ['Size', 'Chest (cm)', 'Length (cm)'],
    rows: [
      { size: 'XS', measurements: { chest: '81–86', length: '66' } },
      { size: 'S', measurements: { chest: '86–91', length: '68' } },
      { size: 'M', measurements: { chest: '91–96', length: '70' } },
      { size: 'L', measurements: { chest: '96–101', length: '72' } },
      { size: 'XL', measurements: { chest: '101–106', length: '74' } },
      { size: 'XXL', measurements: { chest: '106–111', length: '76' } },
    ] },
  bottoms: {
    measurementTip: 'Measure the waistband flat and double it. Measure the inseam from crotch to hem; compare with trousers that fit.',
    title: 'Bottoms — Waist & Inseam',
    columns: ['Size', 'Waist (cm)', 'Inseam (cm)'],
    rows: [
      { size: 'XS', measurements: { waist: '64–69', inseam: '76' } },
      { size: 'S', measurements: { waist: '69–74', inseam: '78' } },
      { size: 'M', measurements: { waist: '74–79', inseam: '80' } },
      { size: 'L', measurements: { waist: '79–84', inseam: '82' } },
      { size: 'XL', measurements: { waist: '84–89', inseam: '84' } },
      { size: 'XXL', measurements: { waist: '89–94', inseam: '86' } },
    ] },
  dresses: {
    measurementTip: 'Ask for the bust, waist and length measurements. Compare them with a similar dress that fits.',
    title: 'Dresses — Bust & Waist',
    columns: ['Size', 'Bust (cm)', 'Waist (cm)'],
    rows: [
      { size: 'XS', measurements: { bust: '78–82', waist: '60–64' } },
      { size: 'S', measurements: { bust: '82–86', waist: '64–68' } },
      { size: 'M', measurements: { bust: '86–90', waist: '68–72' } },
      { size: 'L', measurements: { bust: '90–94', waist: '72–76' } },
      { size: 'XL', measurements: { bust: '94–98', waist: '76–80' } },
      { size: 'XXL', measurements: { bust: '98–102', waist: '80–84' } },
    ] },
  shoes: {
    measurementTip: 'Measure both feet from heel to longest toe. Use the longer measurement with the brand’s own size chart.',
    title: 'Footwear measurements',
    columns: ['Check', 'Notes'],
    rows: [
      { size: 'Foot length', measurements: { notes: 'Measure heel to longest toe on both feet.' } },
      { size: 'Size label', measurements: { notes: 'Confirm UK, EU or US and the manufacturer’s chart.' } },
      { size: 'Fit', measurements: { notes: 'Ask about width, wear and the original size label.' } },
    ] },
  outerwear: {
    measurementTip: 'Compare chest width, shoulder width and sleeve length with a jacket that fits, allowing for layers underneath.',
    title: 'Outerwear — Chest & Shoulder',
    columns: ['Size', 'Chest (cm)', 'Shoulder (cm)'],
    rows: [
      { size: 'XS', measurements: { chest: '84–89', shoulder: '42' } },
      { size: 'S', measurements: { chest: '89–94', shoulder: '44' } },
      { size: 'M', measurements: { chest: '94–99', shoulder: '46' } },
      { size: 'L', measurements: { chest: '99–104', shoulder: '48' } },
      { size: 'XL', measurements: { chest: '104–109', shoulder: '50' } },
      { size: 'XXL', measurements: { chest: '109–114', shoulder: '52' } },
    ] },
  accessories: {
    measurementTip: 'Ask for the relevant measurements: hat circumference, belt length or scarf dimensions. One size does not guarantee fit.',
    title: 'Accessories — One Size',
    columns: ['Size', 'Notes'],
    rows: [
      { size: 'One Size', measurements: { notes: 'Hats, belts, scarves — check item description for specifics' } },
    ] },
  bags: {
    measurementTip: 'Ask for width, height, depth and strap drop. Compare them with a bag you use and the items you carry.',
    title: 'Bags — Dimensions',
    columns: ['Size', 'Width (cm)', 'Height (cm)', 'Depth (cm)'],
    rows: [
      { size: 'Mini', measurements: { width: '<20', height: '<15', depth: '<8' } },
      { size: 'Small', measurements: { width: '20–25', height: '15–20', depth: '8–12' } },
      { size: 'Medium', measurements: { width: '25–30', height: '20–25', depth: '12–16' } },
      { size: 'Large', measurements: { width: '30–35', height: '25–30', depth: '16–20' } },
      { size: 'XL', measurements: { width: '>35', height: '>30', depth: '>20' } },
    ] },
  jewellery: {
    measurementTip: 'Measure wrist or finger circumference for fit. For necklaces, use string to check how the stated length hangs.',
    title: 'Jewellery — Ring & Necklace',
    columns: ['Type', 'Size Guide'],
    rows: [
      { size: 'Ring', measurements: { guide: 'UK letters A–Z; EU 37–70; US 0.5–13' } },
      { size: 'Necklace', measurements: { guide: 'Choker 35–40cm · Princess 45–50cm · Matinee 55–60cm · Opera 70–85cm' } },
      { size: 'Bracelet', measurements: { guide: 'Small 15cm · Medium 17cm · Large 19cm · XL 21cm' } },
    ] } };

export function resolveSizeGuide(category: string | null | undefined, brand?: string | null, chart?: FootwearChartChoice | null): SizeGuideCategory | null {
  if (!category) return null;
  const normalized = category.toLowerCase().trim();
  const alias: Record<string, string> = {
    sneakers: 'shoes', trainers: 'shoes', boots: 'shoes',
    jackets: 'outerwear', coats: 'outerwear',
    jeans: 'bottoms', denim: 'bottoms',
  };
  const key = alias[normalized] ?? normalized;
  if (key === 'shoes' && brand?.trim().toLowerCase() === 'nike') {
    const chartChoices: SizeGuideCategory['chartChoices'] = [{ key: 'men', label: 'Men’s chart' }, { key: 'women', label: 'Women’s chart' }];
    return chart ? { ...NIKE_FOOTWEAR_CHARTS[chart], chartChoices }
      : { ...SIZE_GUIDES.shoes, title: 'Nike footwear — choose a chart', chartChoices };
  }
  return SIZE_GUIDES[key] ?? null;
}

/** Bare shoe numbers do not identify UK/EU/US sizing. Never guess a match. */
export function resolveListedGuideSize(guide: SizeGuideCategory | null, listedSize: string | null | undefined): string | null {
  if (!guide || !listedSize?.trim()) return null;
  if (guide.sizeSystem === 'UK') {
    return /^UK\s*(\d+(?:\.5)?)$/i.exec(listedSize.trim())?.[1] ?? null;
  }
  return listedSize.trim().toLowerCase();
}
