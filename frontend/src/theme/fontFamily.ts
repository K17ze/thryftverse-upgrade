/**
 * Font Families — Thryftverse Visual System
 * Canonical font family definitions. Extracted to eliminate circular
 * dependencies between designTokens.ts and typography.v2.ts.
 */

/**
 * Font families — the shipped, per-rung-justified weights.
 *
 * EBAY-007 (2026-11-01 eBay pass): eBay ships exactly two MarketSans
 * weights and asks whether each extra rung earns its place. The audit's
 * answer here (2026-11-04): 400/500/600/700 carry the role grammar and the
 * creator text product (its three options are Medium/SemiBold/Bold), 800's
 * single consumer is the CoOwn numeric face (CoOwnNumericText), and the
 * 300 rung — loaded at startup for ten months, named by no role, no
 * surface, and no export style — was removed rather than kept as
 * scaffolding. A new weight enters only with a named consumer.
 */
export const FontFamily = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  extrabold: 'Inter_800ExtraBold',
} as const;

export const FontFamilySerif = {
  regular: 'PlayfairDisplay_400Regular',
  bold: 'PlayfairDisplay_700Bold',
} as const;
