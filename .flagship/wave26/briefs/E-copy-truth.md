# W26-E — Copy/truth residuals (web, small-batch)

## Requirements

1. Wallet history stale fee: audit flagged `AUCTION_PLATFORM_FEE_RATE` (3%) rendering a fee on winning bids in the wallet history view (backend/api/src/index.ts:~36615 area) while lot settlement charges the buyer-side charge only. INVESTIGATE: find the constant + its render sites; determine the true settlement behaviour (read the settle/ledger code — does the auction buyer or seller get charged a platform fee anywhere?). If the wallet row asserts a seller-side auction fee that never posts to the ledger, fix the projection to show the truth (remove or correct the line). If the fee IS real (ledger writes it), report DONE-by-verification with the ledger evidence. Do not guess.
2. Promotion attribution statement (Depop §5.3): PromoteListingSheet already explains flat £/day + served impressions. Add the missing half: state the attribution rule where the seller buys (check promotionServing.ts/promotions.ts for how conversions/views are recorded — publish the real crediting rule, e.g. "taps/sales attributed within N days" ONLY if such a window exists in code; if impressions are recorded without attribution window, state honestly that reporting covers impressions and taps). Look at web/src/components/**/PromoteComposerSheet.tsx or PromoteListingSheet.tsx.
3. First-photo composer hint (Depop §5.7a): PhotosSection.tsx:~207 says "the first photo is your cover". Extend the same line/component to note the cover photo is also what visual search matches on — only if visual search actually indexes listing photos (it does — visualSearch.ts extracts image features). One sentence, same muted-meta grammar.
4. FeedExplanation 'composed' label (W25-G concern): the confidence label now derives from a composition score on guest feeds. Check web/src/components/**/FeedExplanationSheet.tsx how 'composed' policy/meta renders — if the label says "Strong/Moderate match" for a composition-scored item, adjust the label path so composition-served items read honestly (e.g. "Featured placement" or neutral "Suggested for you" per what reason codes actually say). Keep it honest and terse.
5. Offers chip prominence (W25-D concern): verify the Offers chip in inboxListTypes sits in the funnel-gated secondary row; if the product intent is a first-class tab, leave the current placement but confirm it in the report.

## Constraints
- All copy must state enforced/measured truth — grep the enforcing code before writing any number.
- Do NOT touch other agents' files: help/*, seller tables, auctions, visualSearch, checkout order math.
- Verify: web tsc clean.
- Report: .flagship/wave26/E-report.md; return status, files changed, verification summary, concerns.
