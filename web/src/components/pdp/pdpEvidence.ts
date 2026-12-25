/**
 * pdpEvidence — 1:1 port of the mobile design authority's category evidence
 * resolver (frontend/src/platform/commerce/categoryEvidence.ts). Turns the
 * Listing payload into ordered, labelled spec-table rows: category-aware
 * groups (Key details → category spec → technical/provenance) whose items
 * the PDP's "About this item" ledger renders as hairline definition rows.
 *
 * Every item is fail-closed — absent or empty payload keys produce no row.
 * Seller-declared fields the typed Listing contract doesn't declare yet
 * (colour, measurements, MOT, provenance…) are read dynamically off the
 * payload upstream and flow through here untouched.
 */

import {
  parseGarmentMeasurements,
} from '../../../../packages/domain/garmentMeasurements';

export type EvidenceImportance = 'primary' | 'secondary' | 'technical';

export interface EvidenceItem {
  key: string;
  label: string;
  value: string;
  importance: EvidenceImportance;
}

export interface EvidenceGroup {
  title: string;
  items: EvidenceItem[];
}

export interface EvidenceInput {
  category?: string | null;
  subcategory?: string | null;
  brand?: string | null;
  size?: string | null;
  condition?: string | null;
  material?: string | null;
  measurements?: string | null;
  flaws?: string | null;
  reference?: string | null;
  movement?: string | null;
  caseSize?: string | null;
  serviceHistory?: string | null;
  boxPapers?: string | null;
  dimensions?: string | null;
  hardware?: string | null;
  exteriorCondition?: string | null;
  interiorCondition?: string | null;
  includedAccessories?: string | null;
  serialImagery?: string | null;
  provenance?: string | null;
  model?: string | null;
  storage?: string | null;
  batteryCondition?: string | null;
  functionalIssues?: string | null;
  warranty?: string | null;
  creator?: string | null;
  year?: string | null;
  medium?: string | null;
  edition?: string | null;
  // ── Cars ──
  make?: string | null;
  mileage?: string | null;
  transmission?: string | null;
  fuelType?: string | null;
  bodyType?: string | null;
  serviceRecords?: string | null;
  motInspection?: string | null;
  mechanicalCondition?: string | null;
  inspectionAvailable?: string | null;
  inspectionReport?: string | null;
  v5Logbook?: string | null;
  numberOfOwners?: string | null;
  financeStatus?: string | null;
  // ── Yachts ──
  length?: string | null;
  beam?: string | null;
  draft?: string | null;
  displacement?: string | null;
  engineType?: string | null;
  engineHours?: string | null;
  surveyAvailable?: string | null;
  surveyDate?: string | null;
  surveyReport?: string | null;
  registration?: string | null;
  flag?: string | null;
  ownershipDocs?: string | null;
  viewingAvailable?: string | null;
  viewingLocation?: string | null;
  seaTrialAvailable?: string | null;
}

type EvidenceCategory =
  | 'fashion'
  | 'bags_accessories'
  | 'watches_jewellery'
  | 'electronics'
  | 'art_collectibles'
  | 'cars'
  | 'yachts'
  | 'fallback';

const CATEGORY_ALIASES: Record<string, EvidenceCategory> = {
  women: 'fashion',
  men: 'fashion',
  clothing: 'fashion',
  shoes: 'fashion',
  footwear: 'fashion',
  sneakers: 'fashion',
  bags: 'bags_accessories',
  bag: 'bags_accessories',
  accessories: 'bags_accessories',
  accessory: 'bags_accessories',
  handbags: 'bags_accessories',
  watches: 'watches_jewellery',
  watch: 'watches_jewellery',
  jewellery: 'watches_jewellery',
  jewelry: 'watches_jewellery',
  rings: 'watches_jewellery',
  necklaces: 'watches_jewellery',
  electronics: 'electronics',
  tech: 'electronics',
  phones: 'electronics',
  laptops: 'electronics',
  audio: 'electronics',
  cameras: 'electronics',
  art: 'art_collectibles',
  collectibles: 'art_collectibles',
  collectible: 'art_collectibles',
  prints: 'art_collectibles',
  vinyl: 'art_collectibles',
  toys: 'art_collectibles',
  cars: 'cars',
  car: 'cars',
  vehicles: 'cars',
  vehicle: 'cars',
  automobile: 'cars',
  yachts: 'yachts',
  yacht: 'yachts',
  boats: 'yachts',
  boat: 'yachts',
  vessel: 'yachts',
};

export function resolveEvidenceCategory(
  category?: string | null,
  subcategory?: string | null,
): EvidenceCategory {
  const candidates = [subcategory, category].filter(Boolean) as string[];
  for (const candidate of candidates) {
    const normalized = candidate.toLowerCase().trim();
    if (CATEGORY_ALIASES[normalized]) {
      return CATEGORY_ALIASES[normalized];
    }
    for (const [alias, resolved] of Object.entries(CATEGORY_ALIASES)) {
      if (normalized.includes(alias)) {
        return resolved;
      }
    }
  }
  return 'fallback';
}

function item(
  key: string,
  label: string,
  value: string | null | undefined,
  importance: EvidenceImportance,
): EvidenceItem | null {
  if (!value || value.trim() === '') return null;
  return { key, label, value: value.trim(), importance };
}

export function resolveEvidenceGroups(input: EvidenceInput): EvidenceGroup[] {
  const categoryType = resolveEvidenceCategory(input.category, input.subcategory);
  const groups: EvidenceGroup[] = [];

  switch (categoryType) {
    case 'fashion': {
      const primary = [
        item('size', 'Size', input.size, 'primary'),
        item('condition', 'Condition', input.condition, 'primary'),
      ].filter((i): i is EvidenceItem => i != null);
      const secondary = [
        item('material', 'Material', input.material, 'secondary'),
      ].filter((i): i is EvidenceItem => i != null);
      // Structured garment measurements — when the seller's free-text
      // measurements parse into ≥2 labelled rows (shared parser, identical on
      // mobile), they get their own labelled panel: the fit-answer depth
      // Vinted lacks and eBay's free-text specifics drift from. A thinner set
      // keeps the honest single line under Seller notes rather than painting a
      // one-row "panel".
      const measurementRows = parseGarmentMeasurements(input.measurements);
      const structuredMeasurements = measurementRows.length >= 2;
      const technical = [
        structuredMeasurements
          ? null
          : item('measurements', 'Measurements', input.measurements, 'technical'),
        item('flaws', 'Declared flaws', input.flaws, 'technical'),
      ].filter((i): i is EvidenceItem => i != null);
      if (primary.length) groups.push({ title: 'Key details', items: primary });
      if (secondary.length) groups.push({ title: 'Material', items: secondary });
      if (structuredMeasurements) {
        groups.push({
          title: 'Garment measurements',
          items: measurementRows.map((m, i) => ({
            key: `measurement_${i}`,
            label: m.label,
            value: m.value,
            importance: 'technical' as const,
          })),
        });
      }
      if (technical.length) groups.push({ title: 'Seller notes', items: technical });
      break;
    }

    case 'bags_accessories': {
      const primary = [
        item('condition', 'Condition', input.condition, 'primary'),
      ].filter((i): i is EvidenceItem => i != null);
      const secondary = [
        item('dimensions', 'Dimensions', input.dimensions, 'secondary'),
        item('material', 'Material', input.material, 'secondary'),
        item('hardware', 'Hardware', input.hardware, 'secondary'),
      ].filter((i): i is EvidenceItem => i != null);
      const technical = [
        item('exteriorCondition', 'Exterior condition', input.exteriorCondition, 'technical'),
        item('interiorCondition', 'Interior condition', input.interiorCondition, 'technical'),
        item('includedAccessories', 'Included accessories', input.includedAccessories, 'technical'),
        item('serialImagery', 'Serial/date code imagery', input.serialImagery, 'technical'),
        item('provenance', 'Seller-declared provenance', input.provenance, 'technical'),
      ].filter((i): i is EvidenceItem => i != null);
      if (primary.length) groups.push({ title: 'Key details', items: primary });
      if (secondary.length) groups.push({ title: 'Construction', items: secondary });
      if (technical.length) groups.push({ title: 'Condition & provenance', items: technical });
      break;
    }

    case 'watches_jewellery': {
      const primary = [
        item('reference', 'Reference', input.reference, 'primary'),
        item('condition', 'Condition', input.condition, 'primary'),
      ].filter((i): i is EvidenceItem => i != null);
      const secondary = [
        item('movement', 'Movement', input.movement, 'secondary'),
        item('caseSize', 'Case size', input.caseSize, 'secondary'),
        item('material', 'Material', input.material, 'secondary'),
      ].filter((i): i is EvidenceItem => i != null);
      const technical = [
        item('serviceHistory', 'Service history', input.serviceHistory, 'technical'),
        item('boxPapers', 'Box & papers', input.boxPapers, 'technical'),
      ].filter((i): i is EvidenceItem => i != null);
      if (primary.length) groups.push({ title: 'Key details', items: primary });
      if (secondary.length) groups.push({ title: 'Specification', items: secondary });
      if (technical.length) groups.push({ title: 'Service & accessories', items: technical });
      break;
    }

    case 'electronics': {
      const primary = [
        item('model', 'Model', input.model ?? input.brand, 'primary'),
        item('condition', 'Condition', input.condition, 'primary'),
      ].filter((i): i is EvidenceItem => i != null);
      const secondary = [
        item('storage', 'Storage / Spec', input.storage, 'secondary'),
        item('batteryCondition', 'Battery condition', input.batteryCondition, 'secondary'),
      ].filter((i): i is EvidenceItem => i != null);
      const technical = [
        item('includedAccessories', 'Included accessories', input.includedAccessories, 'technical'),
        item('functionalIssues', 'Functional issues', input.functionalIssues, 'technical'),
        item('warranty', 'Warranty', input.warranty, 'technical'),
      ].filter((i): i is EvidenceItem => i != null);
      if (primary.length) groups.push({ title: 'Key details', items: primary });
      if (secondary.length) groups.push({ title: 'Specification', items: secondary });
      if (technical.length) groups.push({ title: 'Condition & warranty', items: technical });
      break;
    }

    case 'art_collectibles': {
      const primary = [
        item('creator', 'Creator', input.creator ?? input.brand, 'primary'),
        item('condition', 'Condition', input.condition, 'primary'),
      ].filter((i): i is EvidenceItem => i != null);
      const secondary = [
        item('year', 'Year', input.year, 'secondary'),
        item('medium', 'Medium', input.medium, 'secondary'),
        item('edition', 'Edition', input.edition, 'secondary'),
        item('dimensions', 'Dimensions', input.dimensions, 'secondary'),
      ].filter((i): i is EvidenceItem => i != null);
      const technical = [
        item('provenance', 'Seller-declared provenance', input.provenance, 'technical'),
      ].filter((i): i is EvidenceItem => i != null);
      if (primary.length) groups.push({ title: 'Key details', items: primary });
      if (secondary.length) groups.push({ title: 'Specification', items: secondary });
      if (technical.length) groups.push({ title: 'Provenance', items: technical });
      break;
    }

    case 'cars': {
      const spec = [
        item('make', 'Make', input.make ?? input.brand, 'primary'),
        item('model', 'Model', input.model, 'primary'),
        item('year', 'Year', input.year, 'primary'),
        item('mileage', 'Mileage', input.mileage, 'primary'),
        item('transmission', 'Transmission', input.transmission, 'secondary'),
        item('fuelType', 'Fuel type', input.fuelType, 'secondary'),
        item('bodyType', 'Body type', input.bodyType, 'secondary'),
      ].filter((i): i is EvidenceItem => i != null);
      const service = [
        item('serviceRecords', 'Service records', input.serviceRecords, 'secondary'),
        item('motInspection', 'MOT / Inspection', input.motInspection, 'secondary'),
        item('serviceHistory', 'Service history', input.serviceHistory, 'secondary'),
      ].filter((i): i is EvidenceItem => i != null);
      const condition = [
        item('condition', 'Condition', input.condition, 'primary'),
        item('exteriorCondition', 'Exterior condition', input.exteriorCondition, 'secondary'),
        item('interiorCondition', 'Interior condition', input.interiorCondition, 'secondary'),
        item('mechanicalCondition', 'Mechanical condition', input.mechanicalCondition, 'secondary'),
      ].filter((i): i is EvidenceItem => i != null);
      const inspection = [
        item('inspectionAvailable', 'Inspection available', input.inspectionAvailable, 'technical'),
        item('inspectionReport', 'Inspection report', input.inspectionReport, 'technical'),
      ].filter((i): i is EvidenceItem => i != null);
      const ownership = [
        item('v5Logbook', 'V5 / Logbook', input.v5Logbook, 'technical'),
        item('numberOfOwners', 'Number of owners', input.numberOfOwners, 'technical'),
        item('financeStatus', 'Finance status', input.financeStatus, 'technical'),
      ].filter((i): i is EvidenceItem => i != null);
      if (spec.length) groups.push({ title: 'Vehicle specification', items: spec });
      if (service.length) groups.push({ title: 'Service history', items: service });
      if (condition.length) groups.push({ title: 'Condition', items: condition });
      if (inspection.length) groups.push({ title: 'Inspection', items: inspection });
      if (ownership.length) groups.push({ title: 'Ownership', items: ownership });
      break;
    }

    case 'yachts': {
      const spec = [
        item('make', 'Make', input.make ?? input.brand, 'primary'),
        item('model', 'Model', input.model, 'primary'),
        item('year', 'Year', input.year, 'primary'),
        item('length', 'Length', input.length, 'primary'),
        item('beam', 'Beam', input.beam, 'secondary'),
        item('draft', 'Draft', input.draft, 'secondary'),
        item('displacement', 'Displacement', input.displacement, 'secondary'),
      ].filter((i): i is EvidenceItem => i != null);
      const engine = [
        item('engineType', 'Engine type', input.engineType, 'secondary'),
        item('engineHours', 'Engine hours', input.engineHours, 'secondary'),
        item('serviceHistory', 'Service history', input.serviceHistory, 'secondary'),
      ].filter((i): i is EvidenceItem => i != null);
      const survey = [
        item('surveyAvailable', 'Survey available', input.surveyAvailable, 'technical'),
        item('surveyDate', 'Survey date', input.surveyDate, 'technical'),
        item('surveyReport', 'Survey report', input.surveyReport, 'technical'),
      ].filter((i): i is EvidenceItem => i != null);
      const documentation = [
        item('registration', 'Registration', input.registration, 'technical'),
        item('flag', 'Flag', input.flag, 'technical'),
        item('ownershipDocs', 'Ownership docs', input.ownershipDocs, 'technical'),
      ].filter((i): i is EvidenceItem => i != null);
      const viewing = [
        item('viewingAvailable', 'Viewing available', input.viewingAvailable, 'technical'),
        item('viewingLocation', 'Viewing location', input.viewingLocation, 'technical'),
        item('seaTrialAvailable', 'Sea trial available', input.seaTrialAvailable, 'technical'),
      ].filter((i): i is EvidenceItem => i != null);
      if (spec.length) groups.push({ title: 'Vessel specification', items: spec });
      if (engine.length) groups.push({ title: 'Engine', items: engine });
      if (survey.length) groups.push({ title: 'Survey', items: survey });
      if (documentation.length) groups.push({ title: 'Documentation', items: documentation });
      if (viewing.length) groups.push({ title: 'Viewing', items: viewing });
      break;
    }

    case 'fallback':
    default: {
      const primary = [
        item('condition', 'Condition', input.condition, 'primary'),
        item('category', 'Category', input.category, 'primary'),
      ].filter((i): i is EvidenceItem => i != null);
      if (primary.length) groups.push({ title: 'Key details', items: primary });
      break;
    }
  }

  return groups.filter((g) => g.items.length > 0);
}
