# W25-E — Mobile parity gaps (frontend/ Expo app)

## Requirements

1. Live lot extension budget: `frontend/src/components/livestream/LiveLotDock.tsx` — extensionCount is propagated through useLiveStreamSession/useLiveBidActions (~lines 149-158) but never rendered. Render it next to the countdown matching the mobile auction grammar (`frontend/src/utils/auctionDetailLogic.ts:895-901` for existing clock copy; static detail shows "Extended 2× so far"). Format: countdown `· ext 2/5` when the max (5) is known, `· final` when exhausted. Update the accessibility label too. Use the file's existing text/copy conventions.
2. Long-press "Search image": `frontend/src/screens/UnifiedDiscoveryScreen.tsx` (~lines 719-770) long-press sheet currently offers Not-interested/Show-less/Why only, and the ~line 580 callback navigates to search without the image. Add a "Search image" action that navigates to the mobile visual-search surface with the tile's image as the query seed — find the existing visual search screen/params first (grep frontend/src for visual search / image search). If no mobile visual-search surface exists, mark this item BLOCKED and report what would be needed — do not fabricate one in this task.

## Constraints
- Match existing component conventions; no new dependencies; respect reduced-motion/accessibilityLabel patterns.
- Verify: `cd frontend && npx tsc --noEmit` clean; run `npm run lint:design-tokens` if it covers changed files.
- Report file: `.flagship/wave25/E-report.md`; return status, files changed, test summary, concerns.
