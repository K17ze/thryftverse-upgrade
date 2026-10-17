/**
 * The type floor, and the shape of the ladder, checked against measurement.
 *
 * Why 12: this app used 11pt at 2,226 call sites - 48% of all its type - making the
 * smallest size in its scale the most-used one. The reference packages were measured from
 * their compiled resource tables (see .flagship/w89/reference-dimension-tables.txt and
 * .flagship/w91/sp-ladders.mjs): their declared type ladders put their modal size at 14
 * (Depop, eBay, Pinterest) or 12 (Snapchat), and 11 is a rarity in the two that declare it
 * (3 of 47 entries in Depop, 8 of 119 in Snapchat) and absent in the other two. Pinterest -
 * the most disciplined of the four, with ten sizes and nothing decorative - starts at 12.
 * So 12 is the floor here, and where a surface needs smaller than that the honest reading is
 * that the surface is too dense, not that the scale needs a smaller role.
 *
 * Why 16 and not 17: 16 is declared by all four references (Depop 4, eBay 9, Pinterest 17,
 * Snapchat 14 entries). 17 is declared by one. Our scale had 17 and no 16.
 *
 * The reference ladders below are recorded as data on purpose: if a new role is added at a
 * size no reference app ships, that has to be a deliberate edit to this file, not an accident.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FontSize, Type } from '../theme/designTokens';
import { LEGACY_TO_V2_MAP, TypographyV2 } from '../theme/typography.v2';

/** Measured from the pulled APKs. Counts are declared entries, not runtime usage. */
const REFERENCE_LADDERS: Record<string, number[]> = {
  'com.depop': [11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 34, 45, 56, 112],
  'com.ebay.mobile': [9, 10, 12, 13, 14, 16, 18, 20, 22, 24, 34, 40, 45, 46, 52, 56, 112],
  'com.pinterest': [12, 14, 16, 20, 24, 28, 36, 48, 60, 72],
  'com.snapchat.android': [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 21, 22, 24, 28, 32, 40],
};

const FLOOR = 12;
const SRC = join(__dirname, '..');

/**
 * These checks walk every source file in the app. Alone the walk takes about a second; run
 * alongside the rest of the suite on a loaded machine the same walk measured 15 seconds and the
 * default 5-second test timeout reported two rules as failures that the code does not have. The
 * budget is set here rather than leaving the verdict to whatever the machine is doing.
 */
const WALK_TIMEOUT_MS = 60_000;

const collectSourceFiles = (): string[] => {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const p = join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(entry.name) && !/__tests__|\.test\.|\.spec\./.test(entry.name)) out.push(p);
    }
  };
  walk(SRC);
  return out;
};

describe('type floor and ladder shape', () => {
  const v2Roles = Object.values(TypographyV2);

  it('declares no type role below the measured floor', () => {
    const below = v2Roles.filter((r) => r.size < FLOOR).map((r) => `${r.role}=${r.size}`);
    expect(below, `TypographyV2 roles below ${FLOOR}pt: ${below.join(', ')}`).toEqual([]);
    const legacyBelow = Object.entries(Type)
      .filter(([, style]) => (style as { size: number }).size < FLOOR)
      .map(([name, style]) => `${name}=${(style as { size: number }).size}`);
    expect(legacyBelow, `legacy Type roles below ${FLOOR}pt: ${legacyBelow.join(', ')}`).toEqual([]);
    const bareBelow = Object.entries(FontSize).filter(([, size]) => size < FLOOR).map(([n, s]) => `${n}=${s}`);
    expect(bareBelow, `FontSize values below ${FLOOR}pt: ${bareBelow.join(', ')}`).toEqual([]);
  });

  it('has 16 as a real step and no 17', () => {
    const sizes = v2Roles.map((r) => r.size);
    expect(sizes).toContain(16);
    expect(sizes, '17 was declared by one reference app; 16 by all four').not.toContain(17);
    expect(v2Roles.find((r) => r.role === 'sectionTitle')?.size).toBe(16);
  });

  it('only ships semantic sizes at least one reference package also ships', () => {
    // Scope: the two semantic scales (the canonical one and its documented alias). The
    // raw legacy `FontSize` list is deliberately not held to this rule - its steps are
    // not roles, it ships 30/40/56/72 from a pre-V2 era, and it is still imported by
    // other code. It is held to the floor above. Removing it is the real fix, and that
    // is recorded as debt rather than done by editing numbers nobody reads.
    const shipped = new Set<number>([
      ...Object.values(TypographyV2).map((r) => r.size),
      ...Object.values(Type).map((style) => (style as { size: number }).size),
    ]);
    const referenceSizes = new Set<number>(Object.values(REFERENCE_LADDERS).flat());
    const invented = [...shipped].filter((size) => !referenceSizes.has(size));
    expect(invented, `sizes this app's type system ships that no reference app declares: ${invented.join(', ')}`).toEqual([]);
  });

  it('keeps the legacy alias scale numerically identical to the canonical roles', () => {
    // designTokens.ts states this invariant in a comment ("every role that exists in both
    // maps resolves to identical size/lineHeight/weight/letterSpacing"). It had no test
    // behind it, which is how two of these pairs drifted apart.
    const KNOWN_DRIFT: Record<string, string> = {
      // Both are legacy-only keys listed in FORBIDDEN_LEGACY_TOKENS. Their documented
      // canonical mapping is a larger price role while their shipped value is smaller,
      // so the mapping and the value disagree. Named here rather than silently allowed:
      // the fix is to repoint the remaining call sites, not to widen the alias.
      bodyLarge: 'maps to priceList (20/24) but ships 16/22',
      price: 'maps to priceList (20/24) but ships 14/20 as emphasized button text',
    };
    const mismatches: string[] = [];
    for (const [legacyKey, roleName] of Object.entries(LEGACY_TO_V2_MAP)) {
      const legacy = (Type as Record<string, { size: number; lineHeight: number } | undefined>)[legacyKey];
      const canonical = TypographyV2[roleName];
      if (!legacy) continue;
      if (legacy.size === canonical.size && legacy.lineHeight === canonical.lineHeight) continue;
      if (KNOWN_DRIFT[legacyKey]) continue;
      mismatches.push(`${legacyKey}=${legacy.size}/${legacy.lineHeight} vs ${roleName}=${canonical.size}/${canonical.lineHeight}`);
    }
    expect(mismatches, `legacy roles that no longer mirror their canonical role: ${mismatches.join(', ')}`).toEqual([]);
    // The two named exceptions must stay named: if one is fixed, remove it from the list.
    for (const [key, note] of Object.entries(KNOWN_DRIFT)) {
      const legacy = (Type as Record<string, { size: number } | undefined>)[key];
      if (!legacy) continue;
      const target = TypographyV2[(LEGACY_TO_V2_MAP as Record<string, keyof typeof TypographyV2>)[key]].size;
      expect(legacy.size === target, `${key} now agrees with its mapping (${note}); delete it from KNOWN_DRIFT`).toBe(false);
    }
  });

  it('ships no literal font size below the floor in product code', () => {
    const offenders: string[] = [];
    let literals = 0;
    for (const abs of collectSourceFiles()) {
      if (/theme\/(designTokens|typography\.v2|coreTokens|iconTokens)\.ts$/.test(abs.replace(/\\/g, '/'))) continue;
      const text = readFileSync(abs, 'utf8');
      for (const m of text.matchAll(/fontSize:\s*(\d+(?:\.\d+)?)/g)) {
        literals += 1;
        const size = Number(m[1]);
        if (size < FLOOR) offenders.push(`${relative(SRC, abs).replace(/\\/g, '/')}: ${size}`);
      }
    }
    expect(offenders, `sub-floor literal font sizes: ${offenders.join(', ')}`).toEqual([]);
    // Ratchet, not approval: 17 literals remain and they are content-authored type (poster
    // artwork sizes, canvas/overlay editor sizes, composed page artwork). New UI type must
    // come from a role; if a legitimate content-authored size is added, this number has to
    // be raised deliberately and the reason written down.
    expect(literals, `${literals} literal font sizes in product code; the measured baseline is 17 and all are content-authored`).toBeLessThanOrEqual(20);
  }, WALK_TIMEOUT_MS);
});

/**
 * Vertical rhythm.
 *
 * WCAG 2.2 SC 1.4.12 (Text Spacing, Level AA) requires that content does not lose anything when
 * a reader sets "line height (line spacing) to at least 1.5 times the font size" along with
 * paragraph, letter and word spacing. Its own Note 1 is explicit that "content is not required
 * to use these text spacing values" - the requirement is that authored content *survives* the
 * override - and the guidance adds that the numbers are a baseline authors are encouraged to
 * surpass rather than treat as a ceiling. Source: https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html
 *
 * That wording rules out the blunt fix of making every role 1.5x. A tab label at 12/18 grows
 * its row by six points; the row has a fixed height. What the criterion does rule out is a line
 * box that cannot hold the type it was authored for, and a scale with no role for multi-line
 * copy - which is what produced 172 hand-written `role.lineHeight +/- n` boxes converging on
 * 12/18 and 14/22. The rules below are the parts of this that are decidable from source:
 * a box that holds its type, the 1.5x baseline on the roles whose purpose is reading, and no
 * line box invented from a font size at the point of use. What is not decidable from source -
 * whether 22 points of leading is right on a specific screen - needs a rendered pass, and this
 * project has no device, so that part is left as an open verification, not a claim.
 */
describe('vertical rhythm and line boxes', () => {
  const COPY_ROLES = ['metaCopy', 'bodyCopy'] as const;
  const BASE_OF_COPY: Record<string, string> = { metaCopy: 'meta', bodyCopy: 'body' };

  it('gives every role a line box that can hold its own type', () => {
    const tooTight = Object.values(TypographyV2)
      .filter((r) => r.lineHeight < r.size)
      .map((r) => `${r.role} ${r.size}/${r.lineHeight}`);
    expect(tooTight, `roles whose line box is below their font size clip their own descenders: ${tooTight.join(', ')}`).toEqual([]);

    const legacyTight = Object.entries(Type)
      .filter(([, style]) => {
        const s = style as { size?: number; lineHeight?: number };
        return typeof s.size === 'number' && typeof s.lineHeight === 'number' && s.lineHeight < s.size;
      })
      .map(([name, style]) => `${name} ${(style as { size: number }).size}/${(style as { lineHeight: number }).lineHeight}`);
    expect(legacyTight, `legacy Type entries with a box below their type: ${legacyTight.join(', ')}`).toEqual([]);
  });

  it('holds the 1.5x line-height baseline on the roles whose job is reading copy', () => {
    // Only the copy roles are held to 1.5x, on purpose. The single-line roles are held to
    // holding their type, because their chrome has a height that does not grow with them.
    for (const name of COPY_ROLES) {
      const role = TypographyV2[name];
      expect(role, `${name} is missing from the scale`).toBeTruthy();
      const ratio = role.lineHeight / role.size;
      expect(ratio, `${name} is ${role.size}/${role.lineHeight} = ${ratio.toFixed(2)}x, below the 1.5x line-spacing baseline`).toBeGreaterThanOrEqual(1.5);
    }
  });

  it('writes no line box as arithmetic on a font size anywhere in product code', () => {
    const offenders: string[] = [];
    for (const abs of collectSourceFiles()) {
      if (/theme\/(designTokens|typography\.v2|coreTokens|iconTokens)\.ts$/.test(abs.replace(/\\/g, '/'))) continue;
      const text = readFileSync(abs, 'utf8');
      for (const m of text.matchAll(/lineHeight:\s*(?:TypographyV2|Type|FontSize)\.[A-Za-z]\w*\.size(\s*[+-]\s*\d+)?/g)) {
        offenders.push(`${relative(SRC, abs).replace(/\\/g, '/')}: ${m[0].trim()}`);
      }
    }
    expect(offenders, `line boxes derived from a font size (measured baseline was 32, including one that put 14pt type in a 12pt box): ${offenders.join(', ')}`).toEqual([]);
  }, WALK_TIMEOUT_MS);

  it('uses one role per style block, never a base role beside its copy variant', () => {
    // metaCopy is meta with a taller box; bodyCopy is body with a taller box. A block that
    // references both is half-migrated: the pair resolves to one role's numbers while naming
    // two, which is how a later edit ends up changing only half of a text style.
    const mixed: string[] = [];
    for (const abs of collectSourceFiles()) {
      const rel = relative(SRC, abs).replace(/\\/g, '/');
      if (/^theme\//.test(rel)) continue;
      const text = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
      if (!/TypographyV2\.(metaCopy|bodyCopy)\./.test(text)) continue;
      for (const m of text.matchAll(/^ {1,6}([A-Za-z][\w]*): \{\s*$/gm)) {
        const block = (() => {
          let depth = 1;
          let i = m.index + m[0].length;
          const from = i;
          while (i < text.length && depth > 0) {
            if (text[i] === '{') depth += 1;
            else if (text[i] === '}') depth -= 1;
            i += 1;
          }
          return text.slice(from, i - 1);
        })();
        for (const [copy, base] of Object.entries(BASE_OF_COPY)) {
          const hasCopy = new RegExp(`TypographyV2\\.${copy}\\.`).test(block);
          const hasBase = new RegExp(`TypographyV2\\.${base}\\.(size|lineHeight|fontFamily|letterSpacing|weight)`).test(block);
          if (hasCopy && hasBase) mixed.push(`${rel}: ${m[1]} mixes ${base} with ${copy}`);
        }
      }
    }
    expect(mixed, `style blocks half-migrated between a role and its copy variant: ${mixed.join(', ')}`).toEqual([]);
  }, WALK_TIMEOUT_MS);
});
