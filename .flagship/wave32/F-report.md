# Wave 32 — F report: mobile a11y measurement floor (O30/O17)

Branch: `feat/product-detail-contract-media-device-closure` · commit `2861aaab`
Generated: `node frontend/scripts/a11y-audit.mjs` — deterministic, no deps, no Metro/simulator.

Scope: open findings **O30/O17** — the RN app has never had axe-class
measurement. This is the measurement wave: contrast math on the real
token tables, plus heuristic hit-area and screen-reader-label scans.
**No fixes were made** — failures are recorded, not repaired.

## Method

- Token sources parsed statically: `frontend/src/theme/coreTokens.generated.ts`
  (compiled mirror, parity-gated by `tokenSourceParity.test.ts`),
  `frontend/src/constants/colors.ts` (extras not in the mirror),
  `frontend/src/theme/ThemeContext.tsx` (`applyHighContrast` overrides),
  accent presets from `CORE_TOKENS.accent`.
- Contrast = WCAG 2.x `(L1+0.05)/(L2+0.05)` on sRGB→linear luminance,
  identical math to `src/utils/accessibility.ts:getContrastRatio`.
- Translucent tokens (`rgba()`, 8-digit hex) are alpha-composited over the
  surface they are declared to sit on before measuring — e.g.
  `dangerSubtle` rows read "`dangerText` on `dangerSubtle`∘surface".
- Scrim rows measure against the *composited* scrim:
  worst = `mediaOverlayScrim`(0.6 black) over pure-white imagery →
  `#666666`; best = same scrim over black → `#000000`. Translucent scrim
  text is composited onto the effective scrim before measuring.
- Thresholds: AA normal 4.5:1 · AA large (≥18pt/24px or 14pt bold) 3:1 ·
  non-text UI 3:1. `LARGE-ONLY` = passes only at the large-text bar.
- Hit-area/label scan is **heuristic, report-only**: JSX opening tags are
  brace/string-aware parsed; named `StyleSheet.create` entries are resolved
  in-file; `AnimatedPressable` gets credit for its built-in 12pt default
  hitSlop; `AppIconButton` is compliant by construction (44pt hitSize +
  required label prop). Dynamic/unresolved sizing is marked unknown.

## 1 · Contrast — declared text-on-surface pairs

Pair set = the documented usage contract in `colors.ts` (text hierarchy ×
every surface token; status `*Text` on plain + subtle-tinted surfaces;
co-own deltas; semantic accents; brand-as-text; CTA `textInverse` on
`brand`/`brandPressed`). Both themes × base + in-app high-contrast variant.

| Theme | Variant | Pair | fg | bg | Ratio | AA 4.5 | AA-large 3.0 |
|---|---|---|---|---|---|---|---|
| dark | base | textPrimary on background | `#FFFFFF` | `#0A0A0A` | 19.80:1 | PASS | PASS |
| dark | base | textPrimary on surface | `#FFFFFF` | `#141414` | 18.42:1 | PASS | PASS |
| dark | base | textPrimary on surfaceAlt | `#FFFFFF` | `#1C1C1C` | 17.04:1 | PASS | PASS |
| dark | base | textPrimary on surfaceRaised | `#FFFFFF` | `#1F1F1F` | 16.48:1 | PASS | PASS |
| dark | base | textPrimary on surfaceElevated | `#FFFFFF` | `#242424` | 15.52:1 | PASS | PASS |
| dark | base | textPrimary on input | `#FFFFFF` | `#1A1A1A` | 17.40:1 | PASS | PASS |
| dark | base | textPrimary on row | `#FFFFFF` | `#141414` | 18.42:1 | PASS | PASS |
| dark | base | textPrimary on rowPressed | `#FFFFFF` | `#1A1A1A` | 17.40:1 | PASS | PASS |
| dark | base | textPrimary on header | `#FFFFFF` | `#0A0A0A` | 19.80:1 | PASS | PASS |
| dark | base | textSecondary on background | `#A3A3A3` | `#0A0A0A` | 7.85:1 | PASS | PASS |
| dark | base | textSecondary on surface | `#A3A3A3` | `#141414` | 7.30:1 | PASS | PASS |
| dark | base | textSecondary on surfaceAlt | `#A3A3A3` | `#1C1C1C` | 6.76:1 | PASS | PASS |
| dark | base | textSecondary on surfaceRaised | `#A3A3A3` | `#1F1F1F` | 6.53:1 | PASS | PASS |
| dark | base | textSecondary on surfaceElevated | `#A3A3A3` | `#242424` | 6.15:1 | PASS | PASS |
| dark | base | textSecondary on input | `#A3A3A3` | `#1A1A1A` | 6.90:1 | PASS | PASS |
| dark | base | textSecondary on row | `#A3A3A3` | `#141414` | 7.30:1 | PASS | PASS |
| dark | base | textSecondary on rowPressed | `#A3A3A3` | `#1A1A1A` | 6.90:1 | PASS | PASS |
| dark | base | textSecondary on header | `#A3A3A3` | `#0A0A0A` | 7.85:1 | PASS | PASS |
| dark | base | textMuted on background | `#888888` | `#0A0A0A` | 5.58:1 | PASS | PASS |
| dark | base | textMuted on surface | `#888888` | `#141414` | 5.20:1 | PASS | PASS |
| dark | base | textMuted on surfaceAlt | `#888888` | `#1C1C1C` | 4.81:1 | PASS | PASS |
| dark | base | textMuted on surfaceRaised | `#888888` | `#1F1F1F` | 4.65:1 | PASS | PASS |
| dark | base | textMuted on surfaceElevated | `#888888` | `#242424` | 4.38:1 | **FAIL** | PASS |
| dark | base | textMuted on input | `#888888` | `#1A1A1A` | 4.91:1 | PASS | PASS |
| dark | base | textMuted on row | `#888888` | `#141414` | 5.20:1 | PASS | PASS |
| dark | base | textMuted on rowPressed | `#888888` | `#1A1A1A` | 4.91:1 | PASS | PASS |
| dark | base | textMuted on header | `#888888` | `#0A0A0A` | 5.58:1 | PASS | PASS |
| dark | base | inputText on input | `#FFFFFF` | `#1A1A1A` | 17.40:1 | PASS | PASS |
| dark | base | textInverse on brand | `#000000` | `#F4F0E8` | 18.48:1 | PASS | PASS |
| dark | base | textInverse on brandPressed | `#000000` | `#D8D0C3` | 13.73:1 | PASS | PASS |
| dark | base | dangerText on surface | `#EF6461` | `#141414` | 5.85:1 | PASS | PASS |
| dark | base | dangerText on dangerSubtle ∘surface | `#EF6461` | `rgba(155,2,2,0.10)` over `#141414` | 5.73:1 | PASS | PASS |
| dark | base | dangerText on dangerSubtle ∘background | `#EF6461` | `rgba(155,2,2,0.10)` over `#0A0A0A` | 6.15:1 | PASS | PASS |
| dark | base | successText on surface | `#4BB377` | `#141414` | 7.03:1 | PASS | PASS |
| dark | base | successText on successSubtle ∘surface | `#4BB377` | `rgba(33,86,52,0.10)` over `#141414` | 6.69:1 | PASS | PASS |
| dark | base | successText on successSubtle ∘background | `#4BB377` | `rgba(33,86,52,0.10)` over `#0A0A0A` | 7.24:1 | PASS | PASS |
| dark | base | warningText on surface | `#D49454` | `#141414` | 7.16:1 | PASS | PASS |
| dark | base | warningText on warningSubtle ∘surface | `#D49454` | `rgba(212,148,84,0.12)` over `#141414` | 5.98:1 | PASS | PASS |
| dark | base | warningText on warningSubtle ∘background | `#D49454` | `rgba(212,148,84,0.12)` over `#0A0A0A` | 6.63:1 | PASS | PASS |
| dark | base | coownUp on surface | `#8ED1A7` | `#141414` | 10.38:1 | PASS | PASS |
| dark | base | coownUp on coownUpSubtle ∘surface | `#8ED1A7` | `rgba(142,209,167,0.16)` over `#141414` | 7.47:1 | PASS | PASS |
| dark | base | coownDown on surface | `#FF9B9B` | `#141414` | 9.14:1 | PASS | PASS |
| dark | base | coownDown on coownDownSubtle ∘surface | `#FF9B9B` | `rgba(255,155,155,0.16)` over `#141414` | 6.78:1 | PASS | PASS |
| dark | base | social on surface | `#9A6B7A` | `#141414` | 4.17:1 | **FAIL** | PASS |
| dark | base | discovery on surface | `#B85566` | `#141414` | 3.97:1 | **FAIL** | PASS |
| dark | base | commerceTrust on surface | `#4A7AC4` | `#141414` | 4.27:1 | **FAIL** | PASS |
| dark | base | antiqueGold on surface | `#C9A46A` | `#141414` | 7.90:1 | PASS | PASS |
| dark | base | ratingStar on surface | `#D49454` | `#141414` | 7.16:1 | PASS | PASS |
| dark | base | commerceTrust on commerceTrustSubtle ∘surface | `#4A7AC4` | `rgba(74,122,196,0.10)` over `#141414` | 3.87:1 | **FAIL** | PASS |
| dark | base | brand on surface | `#F4F0E8` | `#141414` | 16.21:1 | PASS | PASS |
| dark | base | brand on background | `#F4F0E8` | `#0A0A0A` | 17.42:1 | PASS | PASS |
| dark | high-contrast | textPrimary on background | `#FFFFFF` | `#0A0A0A` | 19.80:1 | PASS | PASS |
| dark | high-contrast | textPrimary on surface | `#FFFFFF` | `#181818` | 17.76:1 | PASS | PASS |
| dark | high-contrast | textPrimary on surfaceAlt | `#FFFFFF` | `#222222` | 15.91:1 | PASS | PASS |
| dark | high-contrast | textPrimary on surfaceRaised | `#FFFFFF` | `#1F1F1F` | 16.48:1 | PASS | PASS |
| dark | high-contrast | textPrimary on surfaceElevated | `#FFFFFF` | `#242424` | 15.52:1 | PASS | PASS |
| dark | high-contrast | textPrimary on input | `#FFFFFF` | `#1A1A1A` | 17.40:1 | PASS | PASS |
| dark | high-contrast | textPrimary on row | `#FFFFFF` | `#141414` | 18.42:1 | PASS | PASS |
| dark | high-contrast | textPrimary on rowPressed | `#FFFFFF` | `#1A1A1A` | 17.40:1 | PASS | PASS |
| dark | high-contrast | textPrimary on header | `#FFFFFF` | `#0A0A0A` | 19.80:1 | PASS | PASS |
| dark | high-contrast | textSecondary on background | `#C4C4C4` | `#0A0A0A` | 11.35:1 | PASS | PASS |
| dark | high-contrast | textSecondary on surface | `#C4C4C4` | `#181818` | 10.18:1 | PASS | PASS |
| dark | high-contrast | textSecondary on surfaceAlt | `#C4C4C4` | `#222222` | 9.12:1 | PASS | PASS |
| dark | high-contrast | textSecondary on surfaceRaised | `#C4C4C4` | `#1F1F1F` | 9.45:1 | PASS | PASS |
| dark | high-contrast | textSecondary on surfaceElevated | `#C4C4C4` | `#242424` | 8.90:1 | PASS | PASS |
| dark | high-contrast | textSecondary on input | `#C4C4C4` | `#1A1A1A` | 9.98:1 | PASS | PASS |
| dark | high-contrast | textSecondary on row | `#C4C4C4` | `#141414` | 10.56:1 | PASS | PASS |
| dark | high-contrast | textSecondary on rowPressed | `#C4C4C4` | `#1A1A1A` | 9.98:1 | PASS | PASS |
| dark | high-contrast | textSecondary on header | `#C4C4C4` | `#0A0A0A` | 11.35:1 | PASS | PASS |
| dark | high-contrast | textMuted on background | `#9A9A9A` | `#0A0A0A` | 7.04:1 | PASS | PASS |
| dark | high-contrast | textMuted on surface | `#9A9A9A` | `#181818` | 6.31:1 | PASS | PASS |
| dark | high-contrast | textMuted on surfaceAlt | `#9A9A9A` | `#222222` | 5.65:1 | PASS | PASS |
| dark | high-contrast | textMuted on surfaceRaised | `#9A9A9A` | `#1F1F1F` | 5.86:1 | PASS | PASS |
| dark | high-contrast | textMuted on surfaceElevated | `#9A9A9A` | `#242424` | 5.52:1 | PASS | PASS |
| dark | high-contrast | textMuted on input | `#9A9A9A` | `#1A1A1A` | 6.19:1 | PASS | PASS |
| dark | high-contrast | textMuted on row | `#9A9A9A` | `#141414` | 6.55:1 | PASS | PASS |
| dark | high-contrast | textMuted on rowPressed | `#9A9A9A` | `#1A1A1A` | 6.19:1 | PASS | PASS |
| dark | high-contrast | textMuted on header | `#9A9A9A` | `#0A0A0A` | 7.04:1 | PASS | PASS |
| dark | high-contrast | inputText on input | `#FFFFFF` | `#1A1A1A` | 17.40:1 | PASS | PASS |
| dark | high-contrast | textInverse on brand | `#000000` | `#F4F0E8` | 18.48:1 | PASS | PASS |
| dark | high-contrast | textInverse on brandPressed | `#000000` | `#D8D0C3` | 13.73:1 | PASS | PASS |
| dark | high-contrast | dangerText on surface | `#EF6461` | `#181818` | 5.64:1 | PASS | PASS |
| dark | high-contrast | dangerText on dangerSubtle ∘surface | `#EF6461` | `rgba(155,2,2,0.10)` over `#181818` | 5.54:1 | PASS | PASS |
| dark | high-contrast | dangerText on dangerSubtle ∘background | `#EF6461` | `rgba(155,2,2,0.10)` over `#0A0A0A` | 6.15:1 | PASS | PASS |
| dark | high-contrast | successText on surface | `#4BB377` | `#181818` | 6.78:1 | PASS | PASS |
| dark | high-contrast | successText on successSubtle ∘surface | `#4BB377` | `rgba(33,86,52,0.10)` over `#181818` | 6.44:1 | PASS | PASS |
| dark | high-contrast | successText on successSubtle ∘background | `#4BB377` | `rgba(33,86,52,0.10)` over `#0A0A0A` | 7.24:1 | PASS | PASS |
| dark | high-contrast | warningText on surface | `#D49454` | `#181818` | 6.90:1 | PASS | PASS |
| dark | high-contrast | warningText on warningSubtle ∘surface | `#D49454` | `rgba(212,148,84,0.12)` over `#181818` | 5.72:1 | PASS | PASS |
| dark | high-contrast | warningText on warningSubtle ∘background | `#D49454` | `rgba(212,148,84,0.12)` over `#0A0A0A` | 6.63:1 | PASS | PASS |
| dark | high-contrast | coownUp on surface | `#8ED1A7` | `#181818` | 10.00:1 | PASS | PASS |
| dark | high-contrast | coownUp on coownUpSubtle ∘surface | `#8ED1A7` | `rgba(142,209,167,0.16)` over `#181818` | 7.11:1 | PASS | PASS |
| dark | high-contrast | coownDown on surface | `#FF9B9B` | `#181818` | 8.81:1 | PASS | PASS |
| dark | high-contrast | coownDown on coownDownSubtle ∘surface | `#FF9B9B` | `rgba(255,155,155,0.16)` over `#181818` | 6.47:1 | PASS | PASS |
| dark | high-contrast | social on surface | `#9A6B7A` | `#181818` | 4.02:1 | **FAIL** | PASS |
| dark | high-contrast | discovery on surface | `#B85566` | `#181818` | 3.83:1 | **FAIL** | PASS |
| dark | high-contrast | commerceTrust on surface | `#4A7AC4` | `#181818` | 4.12:1 | **FAIL** | PASS |
| dark | high-contrast | antiqueGold on surface | `#C9A46A` | `#181818` | 7.61:1 | PASS | PASS |
| dark | high-contrast | ratingStar on surface | `#D49454` | `#181818` | 6.90:1 | PASS | PASS |
| dark | high-contrast | commerceTrust on commerceTrustSubtle ∘surface | `#4A7AC4` | `rgba(74,122,196,0.10)` over `#181818` | 3.72:1 | **FAIL** | PASS |
| dark | high-contrast | brand on surface | `#F4F0E8` | `#181818` | 15.62:1 | PASS | PASS |
| dark | high-contrast | brand on background | `#F4F0E8` | `#0A0A0A` | 17.42:1 | PASS | PASS |
| light | base | textPrimary on background | `#000000` | `#FFFFFF` | 21.00:1 | PASS | PASS |
| light | base | textPrimary on surface | `#000000` | `#F5F5F5` | 19.26:1 | PASS | PASS |
| light | base | textPrimary on surfaceAlt | `#000000` | `#EFEFEF` | 18.26:1 | PASS | PASS |
| light | base | textPrimary on surfaceRaised | `#000000` | `#F8F8F8` | 19.77:1 | PASS | PASS |
| light | base | textPrimary on surfaceElevated | `#000000` | `#FFFFFF` | 21.00:1 | PASS | PASS |
| light | base | textPrimary on input | `#000000` | `#FFFFFF` | 21.00:1 | PASS | PASS |
| light | base | textPrimary on row | `#000000` | `#F5F5F5` | 19.26:1 | PASS | PASS |
| light | base | textPrimary on rowPressed | `#000000` | `#EBEBEB` | 17.62:1 | PASS | PASS |
| light | base | textPrimary on header | `#000000` | `#FFFFFF` | 21.00:1 | PASS | PASS |
| light | base | textSecondary on background | `#666666` | `#FFFFFF` | 5.74:1 | PASS | PASS |
| light | base | textSecondary on surface | `#666666` | `#F5F5F5` | 5.27:1 | PASS | PASS |
| light | base | textSecondary on surfaceAlt | `#666666` | `#EFEFEF` | 4.99:1 | PASS | PASS |
| light | base | textSecondary on surfaceRaised | `#666666` | `#F8F8F8` | 5.41:1 | PASS | PASS |
| light | base | textSecondary on surfaceElevated | `#666666` | `#FFFFFF` | 5.74:1 | PASS | PASS |
| light | base | textSecondary on input | `#666666` | `#FFFFFF` | 5.74:1 | PASS | PASS |
| light | base | textSecondary on row | `#666666` | `#F5F5F5` | 5.27:1 | PASS | PASS |
| light | base | textSecondary on rowPressed | `#666666` | `#EBEBEB` | 4.82:1 | PASS | PASS |
| light | base | textSecondary on header | `#666666` | `#FFFFFF` | 5.74:1 | PASS | PASS |
| light | base | textMuted on background | `#6C6C6C` | `#FFFFFF` | 5.25:1 | PASS | PASS |
| light | base | textMuted on surface | `#6C6C6C` | `#F5F5F5` | 4.82:1 | PASS | PASS |
| light | base | textMuted on surfaceAlt | `#6C6C6C` | `#EFEFEF` | 4.57:1 | PASS | PASS |
| light | base | textMuted on surfaceRaised | `#6C6C6C` | `#F8F8F8` | 4.94:1 | PASS | PASS |
| light | base | textMuted on surfaceElevated | `#6C6C6C` | `#FFFFFF` | 5.25:1 | PASS | PASS |
| light | base | textMuted on input | `#6C6C6C` | `#FFFFFF` | 5.25:1 | PASS | PASS |
| light | base | textMuted on row | `#6C6C6C` | `#F5F5F5` | 4.82:1 | PASS | PASS |
| light | base | textMuted on rowPressed | `#6C6C6C` | `#EBEBEB` | 4.40:1 | **FAIL** | PASS |
| light | base | textMuted on header | `#6C6C6C` | `#FFFFFF` | 5.25:1 | PASS | PASS |
| light | base | inputText on input | `#000000` | `#FFFFFF` | 21.00:1 | PASS | PASS |
| light | base | textInverse on brand | `#FFFFFF` | `#111111` | 18.88:1 | PASS | PASS |
| light | base | textInverse on brandPressed | `#FFFFFF` | `#333333` | 12.63:1 | PASS | PASS |
| light | base | dangerText on surface | `#9b0202` | `#F5F5F5` | 8.01:1 | PASS | PASS |
| light | base | dangerText on dangerSubtle ∘surface | `#9b0202` | `rgba(155,2,2,0.08)` over `#F5F5F5` | 6.89:1 | PASS | PASS |
| light | base | dangerText on dangerSubtle ∘background | `#9b0202` | `rgba(155,2,2,0.08)` over `#FFFFFF` | 7.49:1 | PASS | PASS |
| light | base | successText on surface | `#215634` | `#F5F5F5` | 7.88:1 | PASS | PASS |
| light | base | successText on successSubtle ∘surface | `#215634` | `rgba(33,86,52,0.08)` over `#F5F5F5` | 6.96:1 | PASS | PASS |
| light | base | successText on successSubtle ∘background | `#215634` | `rgba(33,86,52,0.08)` over `#FFFFFF` | 7.56:1 | PASS | PASS |
| light | base | warningText on surface | `#8F5A10` | `#F5F5F5` | 5.29:1 | PASS | PASS |
| light | base | warningText on warningSubtle ∘surface | `#8F5A10` | `rgba(196,122,46,0.10)` over `#F5F5F5` | 4.79:1 | PASS | PASS |
| light | base | warningText on warningSubtle ∘background | `#8F5A10` | `rgba(196,122,46,0.10)` over `#FFFFFF` | 5.19:1 | PASS | PASS |
| light | base | coownUp on surface | `#1C5631` | `#F5F5F5` | 7.94:1 | PASS | PASS |
| light | base | coownUp on coownUpSubtle ∘surface | `#1C5631` | `rgba(28,86,49,0.10)` over `#F5F5F5` | 6.79:1 | PASS | PASS |
| light | base | coownDown on surface | `#5F1616` | `#F5F5F5` | 11.94:1 | PASS | PASS |
| light | base | coownDown on coownDownSubtle ∘surface | `#5F1616` | `rgba(95,22,22,0.10)` over `#F5F5F5` | 9.89:1 | PASS | PASS |
| light | base | social on surface | `#6B3245` | `#F5F5F5` | 8.89:1 | PASS | PASS |
| light | base | discovery on surface | `#7B0E1E` | `#F5F5F5` | 10.01:1 | PASS | PASS |
| light | base | commerceTrust on surface | `#06489A` | `#F5F5F5` | 8.02:1 | PASS | PASS |
| light | base | antiqueGold on surface | `#C9A46A` | `#F5F5F5` | 2.14:1 | **FAIL** | **FAIL** |
| light | base | ratingStar on surface | `#C47A2E` | `#F5F5F5` | 3.12:1 | **FAIL** | PASS |
| light | base | commerceTrust on commerceTrustSubtle ∘surface | `#06489A` | `rgba(6,72,154,0.08)` over `#F5F5F5` | 7.04:1 | PASS | PASS |
| light | base | brand on surface | `#111111` | `#F5F5F5` | 17.32:1 | PASS | PASS |
| light | base | brand on background | `#111111` | `#FFFFFF` | 18.88:1 | PASS | PASS |
| light | high-contrast | textPrimary on background | `#000000` | `#FFFFFF` | 21.00:1 | PASS | PASS |
| light | high-contrast | textPrimary on surface | `#000000` | `#F5F5F5` | 19.26:1 | PASS | PASS |
| light | high-contrast | textPrimary on surfaceAlt | `#000000` | `#EFEFEF` | 18.26:1 | PASS | PASS |
| light | high-contrast | textPrimary on surfaceRaised | `#000000` | `#F8F8F8` | 19.77:1 | PASS | PASS |
| light | high-contrast | textPrimary on surfaceElevated | `#000000` | `#FFFFFF` | 21.00:1 | PASS | PASS |
| light | high-contrast | textPrimary on input | `#000000` | `#FFFFFF` | 21.00:1 | PASS | PASS |
| light | high-contrast | textPrimary on row | `#000000` | `#F5F5F5` | 19.26:1 | PASS | PASS |
| light | high-contrast | textPrimary on rowPressed | `#000000` | `#EBEBEB` | 17.62:1 | PASS | PASS |
| light | high-contrast | textPrimary on header | `#000000` | `#FFFFFF` | 21.00:1 | PASS | PASS |
| light | high-contrast | textSecondary on background | `#4A4A4A` | `#FFFFFF` | 8.86:1 | PASS | PASS |
| light | high-contrast | textSecondary on surface | `#4A4A4A` | `#F5F5F5` | 8.13:1 | PASS | PASS |
| light | high-contrast | textSecondary on surfaceAlt | `#4A4A4A` | `#EFEFEF` | 7.71:1 | PASS | PASS |
| light | high-contrast | textSecondary on surfaceRaised | `#4A4A4A` | `#F8F8F8` | 8.34:1 | PASS | PASS |
| light | high-contrast | textSecondary on surfaceElevated | `#4A4A4A` | `#FFFFFF` | 8.86:1 | PASS | PASS |
| light | high-contrast | textSecondary on input | `#4A4A4A` | `#FFFFFF` | 8.86:1 | PASS | PASS |
| light | high-contrast | textSecondary on row | `#4A4A4A` | `#F5F5F5` | 8.13:1 | PASS | PASS |
| light | high-contrast | textSecondary on rowPressed | `#4A4A4A` | `#EBEBEB` | 7.43:1 | PASS | PASS |
| light | high-contrast | textSecondary on header | `#4A4A4A` | `#FFFFFF` | 8.86:1 | PASS | PASS |
| light | high-contrast | textMuted on background | `#5A5A5A` | `#FFFFFF` | 6.90:1 | PASS | PASS |
| light | high-contrast | textMuted on surface | `#5A5A5A` | `#F5F5F5` | 6.33:1 | PASS | PASS |
| light | high-contrast | textMuted on surfaceAlt | `#5A5A5A` | `#EFEFEF` | 6.00:1 | PASS | PASS |
| light | high-contrast | textMuted on surfaceRaised | `#5A5A5A` | `#F8F8F8` | 6.49:1 | PASS | PASS |
| light | high-contrast | textMuted on surfaceElevated | `#5A5A5A` | `#FFFFFF` | 6.90:1 | PASS | PASS |
| light | high-contrast | textMuted on input | `#5A5A5A` | `#FFFFFF` | 6.90:1 | PASS | PASS |
| light | high-contrast | textMuted on row | `#5A5A5A` | `#F5F5F5` | 6.33:1 | PASS | PASS |
| light | high-contrast | textMuted on rowPressed | `#5A5A5A` | `#EBEBEB` | 5.79:1 | PASS | PASS |
| light | high-contrast | textMuted on header | `#5A5A5A` | `#FFFFFF` | 6.90:1 | PASS | PASS |
| light | high-contrast | inputText on input | `#000000` | `#FFFFFF` | 21.00:1 | PASS | PASS |
| light | high-contrast | textInverse on brand | `#FFFFFF` | `#111111` | 18.88:1 | PASS | PASS |
| light | high-contrast | textInverse on brandPressed | `#FFFFFF` | `#333333` | 12.63:1 | PASS | PASS |
| light | high-contrast | dangerText on surface | `#9b0202` | `#F5F5F5` | 8.01:1 | PASS | PASS |
| light | high-contrast | dangerText on dangerSubtle ∘surface | `#9b0202` | `rgba(155,2,2,0.08)` over `#F5F5F5` | 6.89:1 | PASS | PASS |
| light | high-contrast | dangerText on dangerSubtle ∘background | `#9b0202` | `rgba(155,2,2,0.08)` over `#FFFFFF` | 7.49:1 | PASS | PASS |
| light | high-contrast | successText on surface | `#215634` | `#F5F5F5` | 7.88:1 | PASS | PASS |
| light | high-contrast | successText on successSubtle ∘surface | `#215634` | `rgba(33,86,52,0.08)` over `#F5F5F5` | 6.96:1 | PASS | PASS |
| light | high-contrast | successText on successSubtle ∘background | `#215634` | `rgba(33,86,52,0.08)` over `#FFFFFF` | 7.56:1 | PASS | PASS |
| light | high-contrast | warningText on surface | `#8F5A10` | `#F5F5F5` | 5.29:1 | PASS | PASS |
| light | high-contrast | warningText on warningSubtle ∘surface | `#8F5A10` | `rgba(196,122,46,0.10)` over `#F5F5F5` | 4.79:1 | PASS | PASS |
| light | high-contrast | warningText on warningSubtle ∘background | `#8F5A10` | `rgba(196,122,46,0.10)` over `#FFFFFF` | 5.19:1 | PASS | PASS |
| light | high-contrast | coownUp on surface | `#1C5631` | `#F5F5F5` | 7.94:1 | PASS | PASS |
| light | high-contrast | coownUp on coownUpSubtle ∘surface | `#1C5631` | `rgba(28,86,49,0.10)` over `#F5F5F5` | 6.79:1 | PASS | PASS |
| light | high-contrast | coownDown on surface | `#5F1616` | `#F5F5F5` | 11.94:1 | PASS | PASS |
| light | high-contrast | coownDown on coownDownSubtle ∘surface | `#5F1616` | `rgba(95,22,22,0.10)` over `#F5F5F5` | 9.89:1 | PASS | PASS |
| light | high-contrast | social on surface | `#6B3245` | `#F5F5F5` | 8.89:1 | PASS | PASS |
| light | high-contrast | discovery on surface | `#7B0E1E` | `#F5F5F5` | 10.01:1 | PASS | PASS |
| light | high-contrast | commerceTrust on surface | `#06489A` | `#F5F5F5` | 8.02:1 | PASS | PASS |
| light | high-contrast | antiqueGold on surface | `#C9A46A` | `#F5F5F5` | 2.14:1 | **FAIL** | **FAIL** |
| light | high-contrast | ratingStar on surface | `#C47A2E` | `#F5F5F5` | 3.12:1 | **FAIL** | PASS |
| light | high-contrast | commerceTrust on commerceTrustSubtle ∘surface | `#06489A` | `rgba(6,72,154,0.08)` over `#F5F5F5` | 7.04:1 | PASS | PASS |
| light | high-contrast | brand on surface | `#111111` | `#F5F5F5` | 17.32:1 | PASS | PASS |
| light | high-contrast | brand on background | `#111111` | `#FFFFFF` | 18.88:1 | PASS | PASS |

**14 of 204 measured pairs below AA-normal 4.5:1** (2 below the 3:1 large-text floor).

Failing pairs (normal-text bar):

- `dark/base` **textMuted on surfaceElevated** — 4.38:1
- `dark/base` **social on surface** — 4.17:1
- `dark/base` **discovery on surface** — 3.97:1
- `dark/base` **commerceTrust on surface** — 4.27:1
- `dark/base` **commerceTrust on commerceTrustSubtle ∘surface** — 3.87:1
- `dark/high-contrast` **social on surface** — 4.02:1
- `dark/high-contrast` **discovery on surface** — 3.83:1
- `dark/high-contrast` **commerceTrust on surface** — 4.12:1
- `dark/high-contrast` **commerceTrust on commerceTrustSubtle ∘surface** — 3.72:1
- `light/base` **textMuted on rowPressed** — 4.40:1
- `light/base` **antiqueGold on surface** — 2.14:1
- `light/base` **ratingStar on surface** — 3.12:1
- `light/high-contrast` **antiqueGold on surface** — 2.14:1
- `light/high-contrast` **ratingStar on surface** — 3.12:1

### Scrim / on-media text (theme-invariant)

| Theme | Token | fg | Worst bg (scrim∘white) | Ratio | Best bg (scrim∘black) | Ratio | AA-large 3.0 |
|---|---|---|---|---|---|---|---|
| dark | scrimTextPrimary | `#FFFFFF` | `#666666` | 5.74:1 | `#000000` | 21.00:1 | PASS |
| dark | scrimTextSecondary | `rgba(255,255,255,0.88)` | `#666666` | 4.89:1 | `#000000` | 15.97:1 | PASS |
| dark | scrimTextTertiary | `rgba(255,255,255,0.40)` | `#666666` | 2.28:1 | `#000000` | 3.66:1 | **FAIL** |
| dark | scrimWarning | `#FDE3BC` | `#666666` | 4.62:1 | `#000000` | 16.89:1 | PASS |
| dark | scrimDanger | `#FFE4E0` | `#666666` | 4.76:1 | `#000000` | 17.43:1 | PASS |
| dark | mediaOverlayText | `#FFFFFF` | `#666666` | 5.74:1 | `#000000` | 21.00:1 | PASS |
| dark | mediaOverlayTextMuted | `rgba(255,255,255,0.7)` | `#666666` | 3.76:1 | `#000000` | 9.96:1 | PASS |
| dark | scrimDeltaPositive | `#158d41` | `#666666` | 1.34:1 | `#000000` | 4.92:1 | **FAIL** |
| dark | scrimDeltaNegative | `#a22e2e` | `#666666` | 1.23:1 | `#000000` | 2.97:1 | **FAIL** |
| light | scrimTextPrimary | `#FFFFFF` | `#666666` | 5.74:1 | `#000000` | 21.00:1 | PASS |
| light | scrimTextSecondary | `rgba(255,255,255,0.88)` | `#666666` | 4.89:1 | `#000000` | 15.97:1 | PASS |
| light | scrimTextTertiary | `rgba(255,255,255,0.40)` | `#666666` | 2.28:1 | `#000000` | 3.66:1 | **FAIL** |
| light | scrimWarning | `#FDE3BC` | `#666666` | 4.62:1 | `#000000` | 16.89:1 | PASS |
| light | scrimDanger | `#FFE4E0` | `#666666` | 4.76:1 | `#000000` | 17.43:1 | PASS |
| light | mediaOverlayText | `#FFFFFF` | `#666666` | 5.74:1 | `#000000` | 21.00:1 | PASS |
| light | mediaOverlayTextMuted | `rgba(255,255,255,0.7)` | `#666666` | 3.76:1 | `#000000` | 9.96:1 | PASS |
| light | scrimDeltaPositive | `#3a9d5e` | `#666666` | 1.69:1 | `#000000` | 6.16:1 | **FAIL** |
| light | scrimDeltaNegative | `#852a2a` | `#666666` | 1.55:1 | `#000000` | 2.36:1 | **FAIL** |

### Accent presets — user-switchable `brand`

| Preset | Theme | brand | textInverse on brand | brand on surface | brand on background |
|---|---|---|---|---|---|
| default | dark | `#F4F0E8` | 18.48:1 | 16.21:1 | 17.42:1 |
| default | light | `#111111` | 18.88:1 | 17.32:1 | 18.88:1 |
| sage | dark | `#8B9D83` | 7.25:1 | 6.36:1 | 6.83:1 |
| sage | light | `#3D4F37` | 8.85:1 | 8.12:1 | 8.85:1 |
| clay | dark | `#C4956C` | 7.86:1 | 6.90:1 | 7.41:1 |
| clay | light | `#8B5E3C` | 5.58:1 | 5.12:1 | 5.58:1 |
| slate | dark | `#8B9DAE` | 7.53:1 | 6.61:1 | 7.10:1 |
| slate | light | `#3D5566` | 7.81:1 | 7.16:1 | 7.81:1 |
| plum | dark | `#9A7B8E` | 5.60:1 | 4.91:1 | 5.28:1 |
| plum | light | `#5C3D4F` | 9.39:1 | 8.62:1 | 9.39:1 |

### Standalone semantic tables (`colors.ts` — outside the generated mirror)

| Theme | Token | fg | on background | on surface | on its *Fill∘surface |
|---|---|---|---|---|---|
| dark | DIRECTION_COLORS.up | `#1A6B3A` | 3.02:1 *(large-only)* | 2.81:1 **FAIL** | 2.65:1 **FAIL** |
| dark | DIRECTION_COLORS.down | `#8B2020` | 2.19:1 **FAIL** | 2.04:1 **FAIL** | 1.97:1 **FAIL** |
| dark | DIRECTION_COLORS.flat | `#A3A3A3` | 7.85:1 | 7.30:1 | n/a:1 |
| light | DIRECTION_COLORS.up | `#1A6B3A` | 6.55:1 | 6.00:1 | 5.25:1 |
| light | DIRECTION_COLORS.down | `#8B2020` | 9.03:1 | 8.28:1 | 7.05:1 |
| light | DIRECTION_COLORS.flat | `#A3A3A3` | 2.52:1 **FAIL** | 2.31:1 **FAIL** | n/a:1 |

## 2 · Hit-area candidates (<44×44pt) — heuristic, report-only

Scanned 1297 .tsx files, 1933 interactive elements
(Pressable 1034,
 AnimatedPressable 892,
 AppIconButton 7).

| Bucket | Count |
|---|---|
| Compliant by construction (AppIconButton, 44pt built-in) | 7 |
| Est. ≥44pt (dims + hitSlop resolved) | 53 |
| 24–44pt — meets WCAG 2.5.8 floor, below 44pt recommendation | 1 |
| **<24pt or no slop & unresolved size — candidates** | 2 |
| Unresolved (slop present via variable, or AnimatedPressable default on unknown glyph) | 36 |
| Skipped (text-bearing elements — rows carry ≥44pt height in practice) | 1834 |

Candidates (file:line — icon/media-only, no effective hitSlop):

| File:line | Tag | Glyph pt | Detail |
|---|---|---|---|
| src/components/wallet/WalletBalanceHero.tsx:38 | Pressable | ? | icon-only, no hitSlop, size unresolved |
| src/creator/controls/CreatorPrimaryButton.tsx:118 | Pressable | ? | icon-only, no hitSlop, size unresolved |

<details><summary>Borderline 24–44pt (1)</summary>

| File:line | Tag | Glyph pt | Est. hit |
|---|---|---|---|
| src/components/commerce/CommerceMediaStage.tsx:1170 | Pressable | 20 | ≈40pt |

</details>

## 3 · Screen-reader label coverage — icon/media-only interactive elements

| Bucket | Count |
|---|---|
| Icon/media-only with accessibilityLabel | 1838 |
| **Icon/media-only missing accessibilityLabel** | 0 |
| Intentionally hidden (accessible={false}) | 3 |
| Text-bearing or labelled-by-content | 92 |

## Caveats

- Static JSX heuristics cannot see runtime layout: a candidate may be fine
  via parent padding, flex stretch, or a spread `hitSlop`. Conversely a
  "pass" via `styles.*` only proves the *declared* geometry, not clipping.
- Labels can arrive via spread props (`{...a11yProps}`) — counted as
  missing here. `--strict` exists for future gating; this wave is
  report-only and always exits 0 without it.
- Scrim worst-case assumes pure-white imagery under the 0.6 scrim; real
  photography is rarely brighter, so worst-case rows are the honest floor.

## Intended wiring

```json
"a11y:audit": "node scripts/a11y-audit.mjs"
```

in `frontend/package.json` scripts — **not applied** (shared checkout;
package.json is a shared file). Reproduce this report any time with
`node frontend/scripts/a11y-audit.mjs`.
