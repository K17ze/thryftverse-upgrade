import {
  matchesTaxonomyRow,
  normalizeTaxonomyToken,
  type TaxonomyNode,
} from '../contracts/taxonomy';

/**
 * The category tree as an addressable structure.
 *
 * Two surfaces walk this tree — the category index (which categories exist,
 * how many rows each has) and the category listings page (which listings
 * belong to a row, which rows a buyer can drill into next) — and they have to
 * agree about what "inside a category" means, or a tile in one becomes a dead
 * end in the other. The traversals live here so both read the same walk.
 *
 * Nothing in this file renders or fetches: it is the taxonomy turned into
 * lookups, and it is deliberately pure so the resolution rules can be checked
 * against plain data.
 */

export interface CategoryIndex {
  rowsById: Map<string, TaxonomyNode>;
  /** Direct children of each row, in the taxonomy's own order. */
  childrenByParent: Map<string, TaxonomyNode[]>;
  /** Roots of the tree, in the taxonomy's own order. */
  topLevel: TaxonomyNode[];
}

export function buildCategoryIndex(categories: TaxonomyNode[]): CategoryIndex {
  const rowsById = new Map<string, TaxonomyNode>();
  const childrenByParent = new Map<string, TaxonomyNode[]>();
  const topLevel: TaxonomyNode[] = [];

  for (const row of categories) {
    rowsById.set(row.id, row);
    if (row.parentId === null) {
      topLevel.push(row);
      continue;
    }
    const siblings = childrenByParent.get(row.parentId);
    if (siblings) siblings.push(row);
    else childrenByParent.set(row.parentId, [row]);
  }

  const byOrder = (a: TaxonomyNode, b: TaxonomyNode) => a.sortOrder - b.sortOrder;
  topLevel.sort(byOrder);
  for (const siblings of childrenByParent.values()) siblings.sort(byOrder);

  return { rowsById, childrenByParent, topLevel };
}

export function childrenOfId(index: CategoryIndex, id: string): TaxonomyNode[] {
  return index.childrenByParent.get(id) ?? [];
}

export function childrenOf(index: CategoryIndex, row: TaxonomyNode): TaxonomyNode[] {
  return childrenOfId(index, row.id);
}

/** The row one step up, or undefined for a root. */
export function parentOf(index: CategoryIndex, row: TaxonomyNode): TaxonomyNode | undefined {
  return row.parentId === null ? undefined : index.rowsById.get(row.parentId);
}

/**
 * The root a row belongs to.
 *
 * Routes carry either a root id or a display name, and — the discovery
 * search's own suggestion test proves it — a route can name a section
 * ("women-shoes") rather than a category. A category page is still owned by
 * its root: the root carries the listings scope, the filter bucket and the
 * "All …" row the section came from. Resolving up is what stops a real
 * category from rendering as "Category unavailable".
 *
 * A row whose parent chain is broken or cyclic has no root and resolves to
 * undefined: the caller then shows its "not found" state instead of inventing
 * a scope for it.
 */
export function rootOf(index: CategoryIndex, row: TaxonomyNode): TaxonomyNode | undefined {
  if (row.parentId === null) return row;
  const seen = new Set([row.id]);
  let cursor: TaxonomyNode = row;
  while (cursor.parentId !== null) {
    const parent = index.rowsById.get(cursor.parentId);
    if (!parent || seen.has(parent.id)) return undefined;
    seen.add(parent.id);
    cursor = parent;
  }
  return cursor;
}

/**
 * Resolve a route token — a row id or a display name — to the row it names.
 *
 * Ids are resolved before names. Display names are not unique in this taxonomy
 * ("Clothing" exists under Women, Men and Kids), so a name is a weakest
 * address and only used when nothing carries that id; the first row in the
 * taxonomy's own order answers, so the same token resolves the same way on
 * every surface.
 */
export function findRowByToken(
  index: CategoryIndex,
  token: string | undefined,
): TaxonomyNode | undefined {
  const normalized = normalizeTaxonomyToken(token ?? '');
  if (!normalized) return undefined;
  const rows = [...index.rowsById.values()];
  for (const row of rows) {
    if (normalizeTaxonomyToken(row.id) === normalized) return row;
  }
  for (const row of rows) {
    if (normalizeTaxonomyToken(row.name) === normalized) return row;
  }
  return undefined;
}

/**
 * Pick a section to narrow a category page to.
 *
 * The token comes from the route, so it may be a direct child, a deeper row,
 * a display name, or something the taxonomy no longer has (a stale deep link,
 * a renamed section). Inside the branch it resolves; outside it, or when no
 * section was asked for, the caller keeps showing the whole branch. A category
 * page that answered an unknown section with an empty grid would look like an
 * empty category rather than a bad link.
 */
export function resolveSectionInBranch(
  index: CategoryIndex,
  branchRoot: TaxonomyNode,
  token: string | undefined,
): TaxonomyNode {
  const normalized = normalizeTaxonomyToken(token ?? '');
  if (!normalized) return branchRoot;
  if (matchesTaxonomyRow(branchRoot, normalized)) return branchRoot;
  const seen = new Set([branchRoot.id]);
  const queue: TaxonomyNode[] = [branchRoot];
  while (queue.length > 0) {
    const row = queue.shift() as TaxonomyNode;
    for (const child of childrenOf(index, row)) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      if (matchesTaxonomyRow(child, normalized)) return child;
      queue.push(child);
    }
  }
  return branchRoot;
}

/**
 * Every token that belongs inside a row: the row and all of its descendants,
 * as both ids and display names.
 *
 * A listing row carries its category in `category` or `subcategory`, and which
 * one depends on how deep it was filed. Matching only direct children silently
 * drops the deeper rows, so a category page would undercount while looking
 * complete.
 */
export function branchTokens(index: CategoryIndex, row: TaxonomyNode): Set<string> {
  const tokens = new Set([normalizeTaxonomyToken(row.id), normalizeTaxonomyToken(row.name)]);
  const seen = new Set([row.id]);
  const queue: string[] = [row.id];
  while (queue.length > 0) {
    const parentId = queue.shift() as string;
    for (const child of childrenOfId(index, parentId)) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      tokens.add(normalizeTaxonomyToken(child.id));
      tokens.add(normalizeTaxonomyToken(child.name));
      queue.push(child.id);
    }
  }
  return tokens;
}

/**
 * Which category a listing row speaks for: the row its own category or
 * subcategory token names. Used to give a category tile real photography from
 * the listings that belong to it.
 */
export function rowForListing(
  index: CategoryIndex,
  categoryToken: string | undefined,
  subcategoryToken: string | undefined,
): TaxonomyNode | undefined {
  const byCategory = findRowByToken(index, categoryToken);
  if (byCategory) return byCategory;
  return findRowByToken(index, subcategoryToken);
}

/**
 * The name a listing's category is read by.
 *
 * A listing stores the row it was filed under — a taxonomy id in `category`, or, for
 * rows written before the taxonomy was addressable, the name itself; which column
 * holds it depends on how deep the item was filed. This answers through
 * `rowForListing`, the same lookup a category tile uses to claim its photography, so
 * a listing is labelled one way in the category index and the same way in the
 * seller's own analytics.
 *
 * Display names are not unique in this taxonomy — "Shoes" and "Clothing" exist under
 * Women, Men and Kids — so a name is shown bare only when it is the only row with
 * that name, and qualified by its parent when it is not. Showing "Shoes" for two
 * different filings is the case where a correct name is still a wrong answer.
 *
 * A token the taxonomy does not carry comes back exactly as it was stored. Showing
 * what a row actually says is honest; inventing a name for a row that does not exist
 * is not.
 */
export function categoryDisplayName(
  index: CategoryIndex,
  categoryToken: unknown,
  subcategoryToken?: unknown,
): string | null {
  const category = typeof categoryToken === 'string' ? categoryToken.trim() : '';
  const subcategory = typeof subcategoryToken === 'string' ? subcategoryToken.trim() : '';
  if (!category && !subcategory) return null;

  const row = rowForListing(index, category || undefined, subcategory || undefined);
  if (!row) return category || subcategory;

  const sharesItsName = [...index.rowsById.values()].some(
    (other) => other.id !== row.id && other.name === row.name,
  );
  if (!sharesItsName) return row.name;

  const parent = parentOf(index, row);
  return parent ? `${parent.name} · ${row.name}` : row.name;
}
