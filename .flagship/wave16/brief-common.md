# Wave 16 — shared implementation brief (READ FIRST)

Repo root: `C:\Users\User\Desktop\thryftverse-upgrade` · Web app: `web/` (Next.js 15.5, React 19, TS, Tailwind v4, Turbopack). Mobile app `frontend/` is the product source of truth. Data runs through `DATA_MODE` (fixture/live) via `@/lib/...` hooks and mappers — never fabricate fields the contract lacks.

## Hard rules (violating any of these fails the task)

1. **Do NOT spawn subagents.** You are a leaf worker.
2. **Do NOT run a dev server, do NOT run `next build`, do NOT touch or delete `.next`.** The orchestrator owns integration builds. Verify with `npx tsc --noEmit` (run from `web/`) and `npx eslint <touched files>` only.
3. **Stay inside your assigned file ownership.** You may READ anything. You may NOT edit: `web/src/components/ui/**` (shared primitives), `web/src/app/globals.css`, `web/src/app/layout.tsx`, `web/src/lib/i18n/**`, `web/src/lib/session/**`, `web/src/lib/density*`, `web/src/lib/accent*`, or any file outside your scope. If a shared file genuinely needs a change, DO NOT edit it — describe the exact change needed in your report under "Integration requests".
4. **Preserve in-flight user work.** Other work is uncommitted in this tree. Never revert, reformat, or restyle code outside your scope. If a file in your scope was recently user-edited, keep their logic and build around it.
5. **No new dependencies.** Use what's in `web/package.json` (React Query, existing `Icon`, `AppImage`, `Sheet`, `Toast`, `StateGate`, `ScreenShell`, etc.). Search `web/src/components/` for existing primitives before writing one.
6. **No decorative animation** — no Lottie, confetti, particle/celebration effects. Motion only where it communicates state (follow existing `motion` tokens / `prefersReducedMotion` usage).
7. **Honest data.** No invented counts, watchers, ratings, AI output, or functionality. Fixture data must be clearly fixture-grade; live mode must use real endpoints in `backend/api/src/routes/` where they exist, fail closed otherwise.
8. **Follow existing conventions.** Match the file's existing imports, patterns, typography roles (`text-label`, `text-numeric-meta`, `text-price-*`, `text-editorial-*` etc. — see `web/DESIGN-SYSTEM.md`), and the `i18n` `t()` usage where chrome copy is involved.

## Anti-AI design policy (from AGENTS.md — apply on every surface you touch)

- Composition over decoration: flat canvas, hairline separators, spacing and type do the hierarchy. No card-in-card, no pills on every control, no shadows/gradients/glass as makeup.
- Surface budget: ≤1 dominant non-media panel above the fold; ≤2 non-avatar radius sizes per viewport; hairline separators, 1px field strokes, 2px only for focus/selection.
- One icon family (`Icon` from `@/components/ui`), one optical size per region; 44px hit areas may wrap a 20–24px glyph — never render a visible 44px grey blob.
- Text budget: ≤3 type sizes per first viewport; the object is the label — kill eyebrows/subtitles/duplicate headings.
- Full state coverage: loading, empty, error, partial, offline, populated — via `StateGate`/`state-copy` registry where the screen is gated.
- Keyboard parity: every pointer-only interaction gets a keyboard path; visible focus; `aria-pressed`/`aria-selected` on toggle/selection controls; `aria-live` for async feedback.
- Real media is the color. If a surface needs imagery, use the real contract fields (AppImage with focal hints where available), never grey boxes.

## Report contract

Write your full report to `.flagship/wave16/<your-agent-id>-report.md`: what changed (files), why, what research it maps to, what you verified (`tsc`/`eslint` output), honest limitations, and an "Integration requests" section (shared-file needs). Return only: status line, file list, verification summary.
