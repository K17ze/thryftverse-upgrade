# Wave 19 — shared brief (polish wave — residual + council-reviewed)

Source audit: `research/uiux-quality-gap-audit-web-2026-10-02.md` — read the sections your task cites.

## Verified-by-orchestrator corrections (do NOT relitigate)

- `coown` **is** on React Query — hooks live in `src/lib/hooks/coown-queries.ts` (37 calls), 32 component files consume them. The audit's "0 useQuery" measured only the component directory.
- `useMasonryColumns` SSR-4 is **not** a CLS bug — `useSyncExternalStore` corrects during the hydration commit before paint. Leave it.
- 58 files already export metadata — do not add boilerplate metadata.
- Do NOT remove fixture-mode branches or `remotePatterns` hosts (unsplash/pravatar/picsum) — the fixture/live dual-mode is sanctioned product architecture, not a defect.
- Do NOT touch `cacheComponents` / Next version upgrades — pinned at next 15.5.26.
- Do NOT edit `web/src/components/profile/edit/ShopSection.tsx` — user-authored, in flight.

## Binding constraints (all tasks)

- Anti-AI design policy: flat canvas + hairlines + type scale are the default. No new cards/pills/shadows/gradients. The object is the label.
- Honesty: no fabricated metrics/states. If contract data doesn't exist, self-omit or say so.
- 44px effective targets; separate hit area from visible shape; aria on every interactive element.
- Reduced-motion: use `useReducedMotion` from `@/lib/motion` where it exists.
- Match existing file conventions — JSDoc header comments naming the component + the reference pattern it implements, token classes, `gbp()`/`tnum` helpers where present.
- `tsc --noEmit` must exit 0 after your changes; run scoped `npx eslint <your-files>` clean. Do NOT run `next build` or `next dev` (`.next` corruption incident is known — dev servers on ports 3010/3241 may be running; leave them alone).
- Ports for any dev verification: your assigned port only.
- No new deps except where your task says so. No Lottie/confetti/decorative animation.
- Do not revert or reformat files outside your ownership list.

## Report contract

Write your full report to the path given in your dispatch. Reply message carries only: status (DONE / DONE_WITH_CONCERNS / BLOCKED), files changed, one-line tsc/eslint result, integration requests for the orchestrator.
