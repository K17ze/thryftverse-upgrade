# Wave 21 — A: Iconography (icon size grammar)

Date: 2026-10-02. Surface: `web/src/components/ui/Icon.tsx` + every `<Icon size={N}>`
/ `<IconButton size={N}>` call site in `web/src` (IconButton forwards `size` to the
glyph — same grammar surface). Icon names, families, and `filled` semantics untouched.

## Band table adopted

| Band      | Values                       | Region |
|-----------|------------------------------|--------|
| UI        | 12, 14, 16, 18, 20, 22, 24   | Inline glyphs — meta/text-level 12–16, controls & nav 18–24 |
| Display   | 32, 40, 48, 64               | EmptyState / error / hero / picker moments only |

`Icon.tsx` exports `ICON_SIZE_BANDS`, `IconSizeBand`, and `snapIconSize(n)`
(nearest band, ties keep the smaller value). `size` stays `number` so derived
inputs (e.g. `Avatar`'s `size * 0.5`) keep type-checking, but every value is
normalized at render — a guardrail, not a licence; sources now pass band values
directly.

## Snap map applied

| From | To | Sites | Rationale |
|------|----|-------|-----------|
| 10 | 12 | 7 | meta floor |
| 11 | 12 | 31 | meta floor |
| 13 | 14 | 117 | meta band |
| 15 | 16 | 52 | meta band |
| 17 | 18 | 23 | meta/standard boundary |
| 19 | 20 | 10 | standard band |
| 21 | 22 | 2 | standard band (AgentIcon default + BotBuilder picker) |
| 26 | 24 | 3 | standard band (PulseCard action rail; VisualSearchCamera aligned to its three 24px sibling states; BotDetail identity glyph) |
| 26 | 32 | 4 | display contexts: moodboards create-tile, CameraSheet empty state, MediaField dropzone, SettingsSheets guest gate |
| 28 | 32 | 19 | all were display/iconic moments (empty states, success circles, dropzones, media-state overlays) — snapped up to display band, not collapsed to 24 |
| 30 | 32 | 6 | state/success glyphs incl. h-16 circle slots |
| 34 | 32 | 2 | star rating pickers |
| 36 | 40 | 10 | route-level heroes (not-found ×6, ErrorFallback, guest gate, terminal/sent states) — one tier above section-level empty states (32) |
| 56 | 48 | 2 | full-page success receipts — largest icon moment in-app |

Two ternary literals also snapped: `compact ? 22 : 28 → 22 : 32`
(UnknownOutcomeState) and `hero ? 16 : 13 → 16 : 14` (LiveNowCard).

## Counts

- Audited `<Icon>`/`<IconButton>` elements: ~1277 across 1542 files.
- Literal `size` props before: 1152, of which **285 off-band → all snapped**,
  across 211 files.
- Wrapper passthrough literals also snapped (forward to `Icon.size`):
  `RatingStars size={13}` ×3 → 14 (ReviewList ×2, ProfileStatsStrip);
  `AgentIcon` default 21→22, `size={21}` → 22 (BotBuilder), `size={26}` → 24
  (BotDetail).
- Total snapped: **292 sites**.
- After: 1164 literal size props scanned — **0 off-band remaining**.
- Final distribution: 12:119 · 14:335 · 16:290 · 18:179 · 20:126 · 22:32 ·
  24:25 · 32:40 · 40:13 · 48:4 · 64:1.

## Exceptions kept

- None. Every literal is on-band; no comment-justified escapes were needed.
- Non-literal sizes left as-is and covered by the runtime guardrail:
  `Avatar size*0.5`, `RatingStars`/`IconButton`/`AgentIcon` passthroughs,
  `Button` `sm?16:18` (already band).

## Coherence check

- `Avatar`: derived `size * 0.5` — runtime snap lands 22→12, 40→20, 64→32, 72→32; coherent.
- `Badge`: icon 12, `SustainabilityChip` leaf 11→12. ✓
- `IconButton`: default 22, doc still honest ("20–24px visible glyph"). ✓
- `Chip` 16, `RatingStars` default 14, `Button` 16/18, `CheckMark` 12 — all on band.
- `EmptyState`/`StateGate` 28→32 now anchor the section-level display tier;
  route heroes anchor 40. Clean ladder: 24 standard → 32 section state →
  40 route state → 48+ hero.

## Flags — `size` compensating for icon choice (behavior unchanged)

- `AgentIcon` lived at odd defaults (21) because the glyph alone carries bot
  identity inside fixed h-10/h-12 tiles (BotBuilder, BotDetail) — size was doing
  layout work. Now band-legal; the container/glyph coupling is worth a follow-up.
- `ConversationRow` renders read-receipts as two overlapping `check` icons —
  composition approximates a double-check glyph; works, but a dedicated semantic
  name would be more honest.
- `deltaUp`/`deltaDown` (caret glyphs) used as tape tick marks at the old 10px —
  now 12; semantics fine, just noting the smallest-band usage.
- `verified` = checkmark-circle everywhere at 12–14 — consistent; a true
  verified-badge silhouette would be a family-level follow-up, not this wave.

## Integration requests

- `Spinner size={N}` and `Avatar size={N}` literals are separate component
  surfaces (not Icon props) — left untouched; worth the same banding pass by
  their owner (Spinner uses 24/28-ish, Avatar uses 22/32/40/56/64/72).
- Parallel `CheckMark` rollout briefly raced tsc (imports landing after usages);
  final `npx tsc --noEmit` after their sweep should be re-run by the integrator.

## Verification

- `npx tsc --noEmit`: clean (mid-run `CheckMark` TS2304s were a parallel agent's
  in-flight edits — resolved on re-run; one post-report re-run recommended once
  the checkbox sweep lands).
- `npx eslint src/`: 0 errors; 1 warning (`BidComposer.tsx` unused `CheckMark`
  import — parallel agent's file, not in this surface).
- Prod server on :3010 untouched.
