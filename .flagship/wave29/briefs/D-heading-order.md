# W29-D — Heading-order moderate findings (IA ruling + fix)
W28-F triage reported heading-order moderates on home/search/auction card
titles. Ruling (apply it): tiles inside result lists and rails are NOT headings
— Pinterest/eBay card grammar uses the tile as a linked object, not a document
heading. Convert card/tile title elements inside list contexts from h3/h4 to
non-heading elements (p/span with the same type classes) ONLY where the axe
triage flagged them — read .flagship/a11y-triage/triage.json + summary.md for
the exact nodes. Keep real page/section headings untouched. Preserve visual
output pixel-identical (same classes); change only semantics. Watch for CSS
selectors that target h3/h4 — grep styled-components/tailwind selectors in the
touched files. Then re-run npm run a11y:triage in web/ and confirm moderate
count drops; paste the before/after counts in the report.
