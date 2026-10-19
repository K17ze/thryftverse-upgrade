import type { FootwearChartChoice, SizeGuideCategory } from './sizeGuide';

// Public numeric facts checked against Nike's linked adult charts, 2026-10-17.
// UK ranges are intentionally labelled; the source links include further sizes.
const rows = (values: ReadonlyArray<readonly [string, string, string]>) =>
  values.map(([size, eu, us]) => ({ size, measurements: { eu, us } }));

const measurementTip = 'Measure both feet from heel to longest toe. Use the longer measurement with the brand’s own size chart.';

export const NIKE_FOOTWEAR_CHARTS: Record<FootwearChartChoice, SizeGuideCategory> = {
  men: {
    title: 'Nike — Men’s footwear', sizeSystem: 'UK', columns: ['UK', 'EU', 'US'], measurementTip,
    note: 'Adult sizes UK 3–13. Confirm the size label; fit varies by model.',
    source: { label: 'Nike’s full men’s size chart', url: 'https://www.nike.com/size-fit/mens-footwear' },
    rows: rows([
      ['3', '35.5', '3.5'], ['3.5', '36', '4'], ['4', '36.5', '4.5'], ['4.5', '37.5', '5'],
      ['5', '38', '5.5'], ['5.5', '38.5', '6'], ['6', '39', '6.5'], ['6', '40', '7'],
      ['6.5', '40.5', '7.5'], ['7', '41', '8'], ['7.5', '42', '8.5'], ['8', '42.5', '9'],
      ['8.5', '43', '9.5'], ['9', '44', '10'], ['9.5', '44.5', '10.5'], ['10', '45', '11'],
      ['10.5', '45.5', '11.5'], ['11', '46', '12'], ['11.5', '47', '12.5'], ['12', '47.5', '13'],
      ['12.5', '48', '13.5'], ['13', '48.5', '14'],
    ]),
  },
  women: {
    title: 'Nike — Women’s footwear', sizeSystem: 'UK', columns: ['UK', 'EU', 'US'], measurementTip,
    note: 'Adult sizes UK 2.5–13. Confirm the size label; fit varies by model.',
    source: { label: 'Nike’s full women’s size chart', url: 'https://www.nike.com/size-fit/womens-footwear' },
    rows: rows([
      ['2.5', '35.5', '5'], ['3', '36', '5.5'], ['3.5', '36.5', '6'], ['4', '37.5', '6.5'],
      ['4.5', '38', '7'], ['5', '38.5', '7.5'], ['5.5', '39', '8'], ['6', '40', '8.5'],
      ['6.5', '40.5', '9'], ['7', '41', '9.5'], ['7.5', '42', '10'], ['8', '42.5', '10.5'],
      ['8.5', '43', '11'], ['9', '44', '11.5'], ['9.5', '44.5', '12'], ['10', '45', '12.5'],
      ['10.5', '45.5', '13'], ['11', '46', '13.5'], ['11.5', '47', '14'], ['12', '47.5', '14.5'],
      ['12.5', '48', '15'], ['13', '48.5', '15.5'],
    ]),
  },
};
