# SDD ledger — plan: .flagship/sdd/wave-ab-plan.md

## Pre-flight scan

| Task pair | Shared file | Conflict found | Ruling |
|-----------|-------------|----------------|--------|
| T1 (F12+F13) + T11 (F09) | TradeConfirmScreen vs SellerHubScreen | None — different files | No conflict |
| T2 (F11+F15) + T8 (F14) | PaymentStateBanner/PulsingDot vs creator files | None — different files | No conflict |
| T9 (F10) + T11 (F09) | SellerHubScreen.tsx | Same file — sequential | T9 first, T11 after |
| T6 (F04) + T5 (F01) | designTokens/typography vs Design.md | Design.md documents typography — T5 may reference T6 outcome | T6 first, T5 after |

No plan-internal contradictions found. All findings verified against current worktree.
