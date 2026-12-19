/**
 * Wave 81 — catalogue consumer-side convergence, web half.
 *
 * The routing table for category-aware size families lives beside the
 * taxonomy contract on BOTH clients (frontend/src/contracts/taxonomy.ts and
 * web/src/lib/contracts/taxonomy.ts are 1:1 mirrors). This file holds the
 * parity that makes the mirror honest:
 *
 *   1. The two routing implementations answer identically across the whole
 *      category matrix — a divergence would mean the two composers offer
 *      different size vocabularies for the same listing.
 *   2. The web composer's size chips route through the table (shoes pick
 *      UK/EU, clothing picks alpha, sizeless categories offer nothing).
 *   3. The composer's brand quick-picks are canonical taxonomy brand names —
 *      the hand-copied chip list may never drift off the vocabulary the
 *      picker, import and write path converge on.
 *   4. The web import workbench (LiveItemStep — the server-backed analogue
 *      of mobile's CatalogImportItemScreen) edits taxonomy fields through
 *      the vocabulary and never renders a raw category node id.
 *
 * The workbench assertions are source contracts in this suite's grammar
 * (chatReactionsSheetParity, coownComplianceDenialsParity): the step is a
 * client component no parity test mounts.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  routeSizeSystemsForCategory as nativeRoute,
  sizesForCategoryRoute as nativeSizes,
  TAXONOMY_SEED as nativeSeed,
} from "../../../frontend/src/contracts/taxonomy";

import {
  routeSizeSystemsForCategory,
  sizesForCategoryRoute,
  TAXONOMY_SEED,
} from "@/lib/contracts/taxonomy";
import { sizesForCategory } from "@/components/sell/taxonomy";
import { POPULAR_BRANDS } from "@/components/sell/model/sellDraftTypes";

const readSrc = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

// The full category matrix: every leaf that routes, every leaf that must
// not, the roots, and the unrouted departments.
const MATRIX: Array<[string, string | undefined]> = [
  ["women", "women-clothing"],
  ["women", "women-shoes"],
  ["women", "women-bags"],
  ["women", "women-accessories"],
  ["men", "men-clothing"],
  ["men", "men-shoes"],
  ["men", "men-grooming"],
  ["designer", "designer-clothing"],
  ["designer", "designer-shoes"],
  ["designer", "designer-jewellery"],
  ["kids", "kids-clothing"],
  ["kids", "kids-shoes"],
  ["home", "home-cookware"],
  ["electronics", "elec-gaming"],
  ["entertainment", "ent-books"],
  ["hobbies", "hob-trading"],
  ["sports", "spt-cycling"],
  ["cars", "cars-luxury"],
  ["yachts", "yachts-motor"],
  ["women", undefined],
  ["home", undefined],
  ["", undefined],
  ["not-a-node", undefined],
  ["Women", "Shoes"],
  ["Women", "Clothing"],
];

describe("size-family routing parity — native and web answer identically", () => {
  it("routes the same families for every category in the matrix", () => {
    for (const [category, subcategory] of MATRIX) {
      expect(
        routeSizeSystemsForCategory(TAXONOMY_SEED.categories, category, subcategory),
        `route mismatch for ${category}/${subcategory}`,
      ).toEqual(
        nativeRoute(nativeSeed.categories, category, subcategory),
      );
    }
  });

  it("offers the same size rows for every category in the matrix", () => {
    for (const [category, subcategory] of MATRIX) {
      const web = sizesForCategoryRoute(
        TAXONOMY_SEED.sizes,
        TAXONOMY_SEED.categories,
        category,
        subcategory,
      ).map((n) => n.name);
      const native = nativeSizes(
        nativeSeed.sizes,
        nativeSeed.categories,
        category,
        subcategory,
      ).map((n) => n.name);
      expect(web, `size rows mismatch for ${category}/${subcategory}`).toEqual(native);
    }
  });

  it("the two seeds are the same vocabulary", () => {
    // The routing parity is only meaningful over one vocabulary — the seed
    // mirror must not drift (ids, names and size_system tags alike).
    expect(TAXONOMY_SEED.sizes.map((n) => [n.id, n.name, n.sizeSystem ?? null])).toEqual(
      nativeSeed.sizes.map((n) => [n.id, n.name, n.sizeSystem ?? null]),
    );
    expect(TAXONOMY_SEED.brands.map((n) => [n.id, n.name])).toEqual(
      nativeSeed.brands.map((n) => [n.id, n.name]),
    );
    expect(TAXONOMY_SEED.categories.map((n) => [n.id, n.name, n.parentId])).toEqual(
      nativeSeed.categories.map((n) => [n.id, n.name, n.parentId]),
    );
  });
});

describe("web composer size chips route by category family", () => {
  it("shoes pick UK/EU, clothing picks alpha", () => {
    const shoes = sizesForCategory("women", "women-shoes");
    expect(shoes).toHaveLength(16); // 10 UK + 6 EU
    expect(shoes).toContain("UK 8");
    expect(shoes).toContain("EU 42");
    expect(shoes).not.toContain("M");

    const clothing = sizesForCategory("women", "women-clothing");
    expect(clothing).toContain("One size");
    expect(clothing).not.toContain("UK 8");
  });

  it("offers nothing where the category carries no sizing", () => {
    expect(sizesForCategory("electronics", "elec-gaming")).toEqual([]);
    expect(sizesForCategory("cars", "cars-luxury")).toEqual([]);
  });
});

describe("composer brand quick-picks stay on the canonical vocabulary", () => {
  it("every chip is a taxonomy brand display name", () => {
    const canonical = new Set(TAXONOMY_SEED.brands.map((b) => b.name));
    for (const chip of POPULAR_BRANDS) {
      expect(canonical.has(chip), `"${chip}" is not a canonical taxonomy brand`).toBe(true);
    }
  });
});

describe("web import workbench (LiveItemStep) convergence", () => {
  const src = readSrc("../components/catalogimport/LiveItemStep.tsx");

  it("edits the taxonomy fields through the vocabulary, not free text alone", () => {
    // The four taxonomy fields are declared closed/open; category and
    // condition render a vocabulary select, brand and size keep the free
    // text plus a canonical quick-pick.
    expect(src).toContain("category: 'closed'");
    expect(src).toContain("condition: 'closed'");
    expect(src).toContain("brand: 'open'");
    expect(src).toContain("size: 'open'");
    expect(src).toContain("sizesForCategoryRoute(");
  });

  it("never renders a raw category node id", () => {
    // Wave 80's flagged polish, web half: the diff row resolves the stored
    // node id to its display name; the imported side stays verbatim.
    expect(src).toContain("spec.key === 'category' && resolved");
    expect(src).toContain("taxonomy.categories.find((n) => n.id === resolved)?.name ?? resolved");
  });

  it("writes the canonical category form — the node id", () => {
    // Category options carry the node id as the select value; the draft and
    // the patch carry it through unchanged.
    expect(src).toContain("value: node.id");
  });
});