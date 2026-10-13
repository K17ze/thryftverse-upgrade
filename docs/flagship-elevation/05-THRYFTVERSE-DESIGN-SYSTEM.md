# Design constraints and current application

Retain the repository's authored, media-led native design. Use flat canvas, transparent utility hit targets, one icon grammar, restrained motion and role-based radius/stroke budgets from AGENTS.md. Establish composition before changing tokens.

This slice changes failure/recovery behavior, not a department-wide visual design. Look and Poster share a small `DraftSaveFailure` notice with plain copy, an accessible 44pt retry action and no decorative card radius. Missing-draft feedback uses the existing canvas state treatment. Existing working text, drawing, layers, transforms, timeline and publishing controls remain.

Native first-viewport Y positions, surface counts, icon optical sizes, text scaling, light/dark parity and thumbnail/squint checks remain unverified. Do not assign a visual-quality improvement score without those captures. Future work must compare one rendered surface at a time and correct shared primitives only when evidence shows repeated defects.
