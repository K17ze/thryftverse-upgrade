/**
 * taxonomySeedFixture — parse the taxonomy seed (migrations 171 + 413 + 414)
 * into queryable rows for the wave-80 lock files.
 *
 * The seed is the source of truth the write-path normaliser and the import
 * mapping layer converge onto; locks that assert "every canonical spelling
 * resolves" and "every mapping target exists" must prove it against the
 * SQL that actually seeds the table, not a hand-maintained copy. This
 * fixture re-derives the final seeded state from the migration files with
 * the same INSERT_ROW grammar taxonomySeedParity.test.ts uses — kept
 * independent on purpose (a lock that shares its parser with the code it
 * locks proves less), so the grammar lives here per consumer family.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { TaxonomyVocabularyNode } from '../lib/taxonomyValidation.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '../db/migrations');

export const readMigration = (file: string): string =>
  readFileSync(path.join(migrationsDir, file), 'utf8');

export interface SeedNode {
  id: string;
  name: string;
  displayKey: string;
  type: string;
  parentId: string | null;
  sortOrder: number;
  synonyms: string[];
  sizeSystem: string | null;
}

const unescape = (s: string) => s.replace(/''/g, "'");

const INSERT_ROW =
  /^\s*\(\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*(NULL|'(?:[^']|'')*')\s*,\s*(\d+)\s*,\s*'((?:[^']|'')*)'::jsonb(?:\s*,\s*'((?:[^']|'')*)')?\s*\)\s*,?\s*$/;

function parseInserts(sql: string): SeedNode[] {
  const out: SeedNode[] = [];
  for (const line of sql.split(/\r?\n/)) {
    const m = line.match(INSERT_ROW);
    if (!m) continue;
    const synonymsJson = unescape(m[7] ?? '[]');
    let synonyms: string[] = [];
    try {
      const parsed = JSON.parse(synonymsJson);
      synonyms = Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      synonyms = [];
    }
    out.push({
      id: unescape(m[1]),
      name: unescape(m[2]),
      displayKey: unescape(m[3]),
      type: unescape(m[4]),
      parentId: m[5] === 'NULL' ? null : unescape(m[5].slice(1, -1)),
      sortOrder: Number(m[6]),
      synonyms,
      sizeSystem: m[8] ? unescape(m[8]) : null,
    });
  }
  return out;
}

/** Final seeded state: 171 inserts + 413 (inserts, backfills, rewrites) + 414. */
export function buildSeededTaxonomy(): Map<string, SeedNode> {
  const sql171 = readMigration('171_taxonomy.sql');
  const sql413 = readMigration('413_taxonomy_depth_sizes_brands_materials.sql');
  const sql414 = readMigration('414_condition_synonyms.sql');

  const nodes = new Map<string, SeedNode>();
  for (const row of [...parseInserts(sql171), ...parseInserts(sql413)]) {
    nodes.set(row.id, { ...row });
  }

  // 413: size_system backfill groups.
  const backfill = /UPDATE taxonomy_nodes SET size_system = '([a-z]+)'\s*WHERE id IN \(([^)]*)\)/g;
  let bm: RegExpExecArray | null;
  while ((bm = backfill.exec(sql413))) {
    const system = bm[1];
    for (const quoted of bm[2].match(/'[^']+'/g) ?? []) {
      const node = nodes.get(unescape(quoted.slice(1, -1)));
      if (node) node.sizeSystem = system;
    }
  }

  // 413 + 414: synonym rewrites (same UPDATE shape in both migrations).
  const synonymsUpdate =
    /UPDATE taxonomy_nodes\s+SET synonyms = '((?:[^']|'')*)'::jsonb\s+WHERE id = '((?:[^']|'')*)'/g;
  let sm: RegExpExecArray | null;
  for (const sql of [sql413, sql414]) {
    synonymsUpdate.lastIndex = 0;
    while ((sm = synonymsUpdate.exec(sql))) {
      const node = nodes.get(unescape(sm[2]));
      if (!node) continue;
      node.synonyms = JSON.parse(unescape(sm[1])) as string[];
    }
  }

  // 413: 'Other' moves to the picker tail.
  const sortUpdate = /UPDATE taxonomy_nodes SET sort_order = (\d+) WHERE id = '((?:[^']|'')*)' AND sort_order = \d+/g;
  let om: RegExpExecArray | null;
  while ((om = sortUpdate.exec(sql413))) {
    const node = nodes.get(unescape(om[2]));
    if (node) node.sortOrder = Number(om[1]);
  }

  return nodes;
}

/** The seeded state as the resolver-facing vocabulary shape. */
export function seededVocabulary(): TaxonomyVocabularyNode[] {
  return [...buildSeededTaxonomy().values()]
    .filter((n): n is SeedNode & { type: TaxonomyVocabularyNode['type'] } =>
      ['category', 'condition', 'size', 'brand'].includes(n.type))
    .map((n) => ({
      id: n.id,
      name: n.name,
      displayKey: n.displayKey,
      type: n.type,
      parentId: n.parentId,
      sortOrder: n.sortOrder,
      synonyms: n.synonyms,
    }));
}
