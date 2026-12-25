/**
 * Garment measurements — the one parser both PDP evidence resolvers read.
 *
 * Sellers write measurements as free text ("Chest 39 in · Length 30 in ·
 * Shoulder 18 in"). Vinted carries no structured measurement field at all and
 * eBay's item specifics drift free-text; parsing the labelled segments into a
 * proper panel is the garment-measurement depth the references lack, and the
 * reason a ThryftVerse PDP can answer "will it fit me" without a chat message.
 *
 * Fail-closed and honest (AGENTS.md §11): a segment only becomes a row when it
 * carries a KNOWN measurement label AND a value that starts with a digit — an
 * unparseable string never masquerades as a measurement. The value is kept
 * verbatim (units, quotes, ranges) so the panel repeats the seller's own claim
 * rather than a re-typed guess. Callers render the structured panel only when
 * the parse yields at least two labelled rows; a thinner set falls back to the
 * raw single line they already render.
 *
 * Shared across clients on purpose — mobile (platform/commerce/categoryEvidence)
 * and web (components/pdp/pdpEvidence) both import this so the two PDPs can
 * never disagree about what counts as a measurement.
 */

export interface GarmentMeasurement {
  /** Canonical label, title-cased — "Pit to pit", "Chest", "Inseam". */
  label: string;
  /** The seller's value verbatim, trimmed — "39 in", '82 cm', '39 - 41 in'. */
  value: string;
}

/**
 * Known measurement labels. Each entry is [canonical, ...aliases]; the most
 * specific phrasings are listed first so "pit to pit" is never read as a bare
 * "pit". Aliases are matched lower-cased against the segment's leading word
 * run, with punctuation and whitespace normalised away.
 */
const LABEL_VOCABULARY: ReadonlyArray<readonly [string, ...string[]]> = [
  ['Pit to pit', 'pit to pit', 'pit-to-pit', 'pit2pit', 'ptp', 'armpit to armpit', 'armpit-to-armpit'],
  ['Chest', 'chest', 'bust'],
  ['Waist', 'waist', 'natural waist'],
  ['Hip', 'hip', 'hips'],
  ['Inseam', 'inseam', 'inside leg'],
  ['Length', 'length', 'body length', 'total length', 'front length', 'back length'],
  ['Shoulder', 'shoulder', 'shoulders'],
  ['Sleeve', 'sleeve'],
  ['Rise', 'rise'],
  ['Thigh', 'thigh'],
  ['Ankle', 'ankle'],
  ['Neck', 'neck'],
  ['Collar', 'collar'],
  ['Strap', 'strap'],
  ['Outseam', 'outseam'],
  ['Wrist', 'wrist'],
  ['Cuff', 'cuff'],
];

/**
 * A segment is "label value": a leading word-run (letters, spaces, dashes,
 * colons — the label) followed by whitespace and a value that begins with a
 * digit. The value is captured to the end of the segment so units, quotes and
 * ranges survive verbatim. The digit requirement is what keeps prose from ever
 * being read as a measurement.
 */
const SEGMENT = /^([A-Za-z][A-Za-z\s\-:]*?)\s+(\d[\s\S]*)$/;

function normaliseLabel(raw: string): string {
  return raw.toLowerCase().replace(/[:.]/g, '').replace(/\s+/g, ' ').trim();
}

function parseSegment(segment: string): GarmentMeasurement | null {
  const match = SEGMENT.exec(segment.trim());
  if (!match) return null;
  const normalised = normaliseLabel(match[1]);
  const value = match[2].trim();
  if (!value) return null;
  for (const [canonical, ...aliases] of LABEL_VOCABULARY) {
    const canonicalNormalised = normaliseLabel(canonical);
    if (
      normalised === canonicalNormalised ||
      aliases.some((alias) => normaliseLabel(alias) === normalised)
    ) {
      return { label: canonical, value };
    }
  }
  return null;
}

/**
 * Parse a seller-written measurements string into labelled rows. Returns an
 * empty array when nothing parses — the caller's fallback path. Repeated
 * labels collapse to the first occurrence (a seller who wrote "Chest" twice
 * gets one row, not a contradictory pair).
 */
export function parseGarmentMeasurements(raw: string | null | undefined): GarmentMeasurement[] {
  if (!raw || typeof raw !== 'string') return [];
  const segments = raw
    .split(/[·,;\n|]+/)
    .map((segment) => segment.trim())
    .filter(Boolean);
  const rows: GarmentMeasurement[] = [];
  const seen = new Set<string>();
  for (const segment of segments) {
    const parsed = parseSegment(segment);
    if (!parsed) continue;
    if (seen.has(parsed.label)) continue;
    seen.add(parsed.label);
    rows.push(parsed);
  }
  return rows;
}

/**
 * The structured panel is only honest with at least two labelled rows — a
 * single measurement is not a panel, it is the raw line the caller already
 * renders. Returns false for null/empty/unparseable input so the caller keeps
 * its fallback instead of painting a one-row "panel".
 */
export function hasStructuredGarmentMeasurements(raw: string | null | undefined): boolean {
  return parseGarmentMeasurements(raw).length >= 2;
}