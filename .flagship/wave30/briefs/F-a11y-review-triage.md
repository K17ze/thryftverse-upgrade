# W30-F — a11y needs-review triage (code-level pass)

.flagship/a11y-triage/triage.json holds ~28 axe "needs review"/incomplete
findings across the scanned routes. Read triage.json + summary.md first.
For EACH finding: inspect the node in source and classify —
  FIX   — clearly code-fixable (missing contrast token, unlabeled control,
          redundant landmark, etc.) → fix it in web/src/** preserving visuals
  RULE  — genuinely needs human AT judgment → write a one-line ruling
          (why it can't be resolved programmatically) into
          .flagship/a11y-triage/manual-review-queue.md with file:line.
Common axe incomplete categories: color-contrast (needs rendered-pixel
judgment — check the token pair against the palette first; if it fails the
same math axe ran, it's a FIX), aria-prohibited-attr, landmark uniqueness,
scrollable-region-focusable (NOTE: W28-I8 ruled this zero — re-verify).
Fix at most the genuinely-safe set; do not mass-apply tabIndex or labels to
silence the report. After fixes: re-run `cd web && npm run a11y:triage` and
report needs-review before/after counts in the report file.
