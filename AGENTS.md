@# THRYFTVERSE — FLAGSHIP PRODUCT EXECUTION CHARTER

This file defines the working principles for every AI agent operating inside the ThryftVerse repository.

These principles apply to all implementation, UI/UX, debugging, refactoring and validation tasks unless the user explicitly overrides a principle in the current task.

The native mobile application is the product. Every decision must serve the user's experience at the highest possible quality.

### Task-specific scope and validation

Apply the workflows below to the task the user actually requested. Research-only and report-only requests are complete when the requested investigation and report are delivered; they do not require product edits. A UI implementation request still requires implementation. Scale research and verification to the change.

Visual tests, native runs, screenshots and backend startup are **not required for every task**. Use them when they are relevant, permitted and needed to support the claim being made. Follow the user's current restrictions even when a device or service is available. If visual or live verification is unavailable, unnecessary or prohibited, continue the authorized work with appropriate source and nonvisual checks; state any material validation limitations. Do not claim that a visual comparison or live flow was verified without observing it. This scope rule governs the visual and live-sign workflows throughout this charter.

---

## 0. AGENT SCOPE — MAIN AGENT ONLY

This charter is intended for the **main agent** driving the task — the single orchestrator that plans, implements, verifies, and reports.ROLE PLAY AS A SENIOR SWE IN THAT GOT 20 YEAR  EXPIRIENCE IN FULLSTACK DEVELOPMENT WORK AT FAANG TOP LEVEL ENGINEER IN MOBILE APP ARCHITECTURE , FRONT-END (ui/ux engineering), BACK-END DESIGN MAKE SURE WE FOLLOWING ANTI-AI DESIGN POLICY

It is **not** intended to be loaded verbatim into parallel subagents. Subagents are short-lived, stateless workers that should receive a focused, self-contained prompt describing only the slice of work they need to perform — not the entire charter.

### Do not nest parallel subagents

Parallel subagents must not spawn further parallel subagents. Unbounded nesting produces a fan-out explosion:

```
main agent
  └─ N parallel subagents
       └─ each spawns M parallel subagents
            └─ each spawns K parallel subagents
                 └─ ... → OOM loop / context exhaustion
```

This escalates context and memory usage geometrically and terminates in an **out-of-memory loop error** with no useful output.

### Rules

- The main agent owns this charter and the task plan.
- Dispatch parallel subagents only for self-contained, leaf-level work (search, read, isolated edits, single-file fixes).
- Subagent prompts must inline only the specific context they need — do not paste this whole file into a subagent prompt.
- Subagents must not invoke `run_subagent` themselves. No recursive delegation.
- If a subagent's task turns out to require broader orchestration, it should return its findings to the main agent, which decides the next step.
- Keep fan-out shallow: one level of parallelism from the main agent, then stop.
- There is no limit on the number of subagents the main agent may dispatch. Do not refuse to dispatch because "too many agents" — fan-out breadth is fine. The constraint is depth (no nesting), not breadth.
- Both `is_background: true` and `is_background: false` are permitted. Choose the mode that fits the work: background for parallelisable tasks whose output is needed later, foreground when the main agent must block on the result before continuing.

### Skills for the main agent and subagents

- At the start of a task, check the available skills and invoke those explicitly requested by the user, plus any other skills genuinely needed for the work. Read their current `SKILL.md` instructions using the provided location or tool; do not invoke skills merely because of a keyword.
- When delegating a focused task, identify the relevant available skills in the subagent's prompt by name and location, and instruct it to read and apply those skills for its assigned scope. Give the subagent only the relevant context and constraints; do not paste this entire charter or unrelated skills.
- Subagents should use any additional provided skill their assigned work requires, follow its instructions and the user's constraints, and report the skills applied, evidence, results and limitations to the main agent. The main agent remains responsible for integration and verification.
- Follow the host's tool availability, delegation rules, concurrency limits and the user's explicit model or cost preferences. If a required skill cannot be found or used, report the limitation rather than claiming it was applied.

---

## 1. WORKSPACE VERIFICATION

Work inside the repository currently opened by the user.

Before editing, verify:

```bash
pwd
git rev-parse --show-toplevel
git remote -v
git branch --show-current
git rev-parse HEAD
git status --short
```

At the start of every task, report:

```text
Workspace root:
Git root:
Remote:
Branch:
HEAD:
AGENTS.md path:
Execution mode:
```

Begin implementation once the repository is verified.

---

## 2. DEEP SYSTEM RESEARCH — THINK END-TO-END BEFORE ACTING

Every meaningful change requires ultra-deep system understanding before implementation.

### Research methodology

**Top-down (user experience → data):**
```
route → page → container → orchestration → state → hooks → services → API → DB
```

**Bottom-up (data → user experience):**
```
DB → API → serializers → contracts → services → hooks → state → UI → page → route
```

### Diagnostic principles

- Do not fix symptoms before identifying the root cause.
- Fix at the source-of-truth (owner layer), not where the symptom appears.
- Avoid child-layer compensation (fallbacks, patches, duplicated logic, branching).
- When a bug appears in a child, inspect the parent/owner layer first.
- When changing a mechanic, align all directly coupled layers: contracts, handlers, queries, cache, serializers, loading/error states.
- Be skeptical of one-file fixes; justify why other layers are unaffected.
- For frontend issues, inspect the full flow: route → layout → page → hooks → API → backend.
- Prefer systemic fixes, but keep changes proportional.
- If re-architecture is required, define scope, risks, compatibility, and rollout order.

### Layer diagnosis

Diagnose by layers in this order:

```
data/contracts → business logic → async/timing → UI state → integration → architecture
```

When a layer is the root cause, fix it there. When multiple layers are coupled, align all of them in the same pass.

---

## 3. CASE STUDY BEFORE IMPLEMENTATION

Before implementing any UI/UX upgrade, conduct a proper case study of the relevant surface.

### What to study

Study the current implementation deeply:

- What is the screen trying to accomplish for the user?
- What is the first-viewport experience?
- Where does hierarchy fail?
- Where does composition feel assembled rather than authored?
- What interactions feel prototype-level?
- What state transitions are missing or jarring?
- Where does media treatment fall short?
- Where does information density hurt readability?
- Where does the page feel like a generic dashboard instead of a crafted product surface?

### What to study from references

When reference apps or images are provided, study them seriously:

- hierarchy and visual weight
- density and breathing room
- spacing rhythm and grid system
- typography relationships and scale
- media treatment and art direction
- alignment and edge behaviour
- control placement and interaction patterns
- first-viewport usefulness
- state transitions and motion language
- how information architecture guides the eye

References are quality benchmarks to exceed, not surfaces to photocopy. Study the underlying design thinking, then produce something that belongs to ThryftVerse.

### Case study output

The case study informs implementation. It is not the deliverable. Move from study to implementation quickly:

```
study → identify highest-impact improvements → implement → render → criticise → correct → render again
```

Do not spend the task producing documentation instead of product improvement. A case study that doesn't lead to visible implementation is not completion.

---

## 4. PUSH TO MAXIMUM QUALITY

Every UI/UX task must be pushed to the highest quality the codebase and agent capability can produce.

### ANTI-AI-MADE DESIGN — non-negotiable

The single fastest way to ruin a flagship product surface is to ship work that **looks AI-generated**. Every reference app the user benchmarks against (Instagram, Pinterest, eBay, Snapchat, Linear, Things, Arc, Cash App, Stripe) was authored by senior product designers and senior full-stack engineers. ThryftVerse must read as their work, not as an LLM's first pass. This is a core principle, not a polish step.

An AI-made surface is one or more of the following — every one of these is a defect, not a style choice:

- **Generic dashboard silhouette.** Repeated rounded rectangles of equal weight stacked into a vertical list. The thumbnail test fails: at 25% scale the screen is a grid of identical grey cards, not a product.
- **Symmetry-by-default.** Everything centred, every section the same height, every gap identical. Real product surfaces have intentional asymmetry, dominant objects, and breathing room that serves focus.
- **Decorative chrome over composition.** Shadows on every card, pills around every control, gradients on every header, glass effects on every panel. This is the loudest tell that a surface was assembled, not authored.
- **Label-everything disease.** Every row has an eyebrow, a title, a subtitle, a caption, a badge. Real apps show less: the object is the label.
- **Duplicate or restated headings.** A screen header that repeats the section title that repeats the card title. Humans don't write this way; models do.
- **Placeholder-grade media treatment.** Grey rectangles, `#ccc` covers, `contentFit="cover"` on everything with no focal-point logic. Reads as a scaffold, not a product.
- **Over-scaffolded code.** Three layers of abstraction for one button. A `ButtonContainerWrapper` wrapping a `ButtonContainer` wrapping a `ButtonPrimitive`. Senior engineers delete this, not ship it.
- **Inconsistent primitives.** Four different card radii, three different press feedbacks, two different chip styles in the same viewport. Reads as no one owned the system.
- **Stateless UI.** Only the happy path exists. No loading, no empty, no error, no partial, no offline. Real engineers ship the full state machine.
- **Verbose, explanatory copy in the UI.** "Welcome back! Here you can manage your items and discover new ones." Real apps say "Your items" and move on.
- **Excessive motion.** Every mount animates, every press bounces, every transition slides. Flagship apps animate rarely and meaningfully.

The bar is the bar a senior full-stack SWE and senior product designer would ship after a week of iteration on the same surface. Concretely:

- **Composition first.** Decide the dominant object, the reading order, and the breathing room before touching a token. If the silhouette is wrong, no amount of colour or shadow fixes it.
- **Restraint as a skill.** A surface that shows less but means more is the goal. Remove the eyebrow, the subtitle, the duplicate label, the decorative badge — keep the content that does work.
- **One system, not many.** One radius grammar, one stroke grammar, one icon family, one press feedback, one motion language per surface. Inconsistency is the AI tell.
- **Real media is the colour.** On discovery, profile, creator and commerce surfaces, real imagery is the primary visual anchor — not a grey card with a label on top.
- **Full state coverage is not optional.** Loading, empty, error, partial, offline and populated are all part of the deliverable. A surface with only the happy path is unfinished.
- **Code quality matches the design quality.** No over-scaffolding, no duplicate primitives, no dead wrappers, no fabricated types, no `any` to silence the compiler. Type-safe, single-source-of-truth, idiomatic to the codebase. A senior SWE reading the diff should not be able to tell it was agent-written.
- **Full-stack correctness, not just the render.** The upgrade must be correct across the whole stack it touches: contracts, handlers, queries, cache, serializers, hooks, state, UI. A pretty screen backed by a broken or fabricated contract is not a flagship deliverable. Trace the data path end-to-end and make every layer the best version of itself.
- **Self-critique before claiming done.** Run the thumbnail test and the squint test (§4) on the rendered surface. If it reads as a generic dashboard, it is not done — re-author it.

If a reviewer's first reaction to a screen would be "this feels AI-generated", the task is failed. Re-author it until it reads as a product surface owned by a human who cares.

### Quality bar

A production-quality screen must achieve:

- **Authored composition** — the screen feels designed as one product surface, not assembled from reusable parts
- **Clear visual hierarchy** — the user's eye knows where to look first, second, third
- **Useful first viewport** — the most important content and actions are visible without scrolling
- **Deliberate spacing** — every gap communicates relationship; no random padding
- **Consistent alignment** — edges, baselines, and centres are intentional
- **Readable typography** — type scale has clear relationships; no competing weights
- **Strong media treatment** — images are art-directed, not blindly covered; focal points preserved
- **Coherent action placement** — primary actions are obvious; secondary actions are restrained; destructive actions are separated
- **Appropriate information density** — enough to be useful, not so much that it overwhelms
- **Native interaction patterns** — press feedback, haptics, motion, and transitions feel native
- **Complete state coverage** — loading, empty, error, partial, offline, populated states are all designed

### Quality comes from composition, not decoration

Visual elevation must come from:

- **composition** — how elements relate spatially
- **hierarchy** — what dominates and what recedes
- **rhythm** — the cadence of spacing and scale
- **contrast** — the difference between primary and secondary
- **restraint** — the courage to show less

Not from:

- shadows on every surface
- cards around every element
- pills around every control
- gradients everywhere
- glass effects
- excessive animation
- decorative subtitles
- repeated labels
- duplicate titles
- excessive badges

### Exceed references

When reference apps are studied, the goal is to match or exceed their quality, not to match their surface appearance. Study why they feel premium:

- information architecture decisions
- spacing rhythm
- typography relationships
- media art direction
- interaction restraint
- motion language
- state transition quality

Then produce a ThryftVerse surface that embodies those same principles.

### Comparative visual-fidelity protocol

Flagship quality is judged by the rendered silhouette and small geometry, not by the presence of tokens. Before changing a visual surface, compare the current native render with the supplied benchmark at the same approximate viewport width and record the delta in these terms:

```text
dominant object → content density → visible surfaces → radii → strokes → icon chrome → typography → media crop → motion → states
```

The following are hard implementation constraints:

- **Separate hit area from visible shape.** A control may require a 44pt target while showing only a 20–24pt glyph. Do not render a 44pt grey circle or square merely to satisfy accessibility.
- **Visible containment must have meaning.** Use a persistent fill or outline only for selection, primary action, input boundary, status, media contrast, or grouping that is unclear without it. Ordinary Back, search, overflow, camera, notification and chevron controls default to transparent 44pt targets.
- **Surface budget.** Above the fold, use at most one dominant non-media panel. Do not wrap every row, icon, filter and section in separate grey surfaces. Flat canvas, spacing and hairlines are the default utility structure.
- **Radius budget.** Use no more than two non-avatar radius sizes in one viewport unless a modal is present. Radius communicates role: 8–12pt compact utility, 12–16pt media/fields, 20pt+ only for a genuinely dominant panel or dock.
- **Stroke grammar.** Separators are hairline; fields and explicit outlines are 1pt; 2pt is reserved for focus or selection. Never mix arbitrary 0.5, 1, 1.5 and 2pt outlines in the same component family.
- **Icon grammar.** A region uses one icon family, one optical size band and a stable outline/filled-state rule. Standard navigation glyphs are 20–24pt. Small metadata glyphs are 14–18pt. Novelty symbols do not replace clear product language.
- **Density target.** A normal list viewport should expose roughly 4–6 useful rows. A discovery viewport should expose at least two meaningful media objects or the beginning of the next module. Empty space must support focus, not compensate for oversized chrome.
- **Text budget.** The first viewport normally uses no more than three type sizes and one eyebrow. Remove duplicate headings, decorative subtitles and labels that merely name an obvious object.
- **Media storytelling.** On discovery, profile and creator surfaces, real media must be the primary colour and visual anchor. Generic grey placeholder cards never become the dominant first-viewport story.
- **No card-on-card composition.** A nested surface requires a distinct interaction or state boundary. Otherwise flatten it.
- **Light/dark parity.** Geometry, hierarchy and information density remain identical across themes. Dark mode is not permission to add translucent containers or glow.

Before accepting a screen, perform both checks:

1. **Thumbnail test:** at roughly 25% scale, the primary object and reading order remain obvious; repeated rounded rectangles do not dominate the silhouette.
2. **Squint test:** blur or squint at the screen; media/identity/content should dominate, while navigation and utility chrome recede.

If three or more screens exhibit the same visual defect, inspect and correct the shared primitive first. Screen-local compensation is allowed only when that screen has a genuinely different information hierarchy.

### Visual delta evidence

For a meaningful flagship pass, retain local before/after captures and compare at least:

```text
first useful content Y-position
number of useful objects above fold
visible rounded-container count
largest non-media control size
icon optical size and line-weight consistency
content occluded by sticky navigation/docks
loading vs final geometry shift
```

Do not commit captures unless requested. A TypeScript pass cannot override an obviously inferior native render.

---

## 5. REFERENCE HIERARCHY

When visual references are supplied, use this priority:

1. user-supplied reference images
2. user's explicit written requirements
3. current successful product patterns
4. existing design tokens and components
5. general platform conventions

Do not claim reference matching based only on:

- similar colours
- rounded corners
- shadows
- gradients
- glass effects
- token replacements
- animation

Reference matching is about the underlying design quality, not surface similarity.

---

### Reference reverse engineering — REA workflow

When the user requests reverse engineering of reference apps, shipped packages or behavior not established by available source, invoke the `reverse-engineer-anything` skill and read its current `SKILL.md`. Follow its target-specific routing, available tool schemas, provider requirements and evidence workflow. For ordinary analysis of ThryftVerse's available source, use normal repository search and inspection; REA setup or decompilation is not required.

1. Identify the reference, version, platform, target, investigation questions and applicable user constraints. Check existing artifacts and matching evidence before repeating analysis. Use only authorized targets and access; do not bypass authentication or access controls.
2. Route by the actual target: for Android APKs use the skill's Android package and focused class/method workflows; for browser captures, JavaScript/Electron, archives or native binaries, use the corresponding skill workflow. Start summary-first, then make focused follow-ups. Respect restrictions on device use, screenshots, visual tests, backend startup, network and target execution.
3. Record the artifact identity and hash, app version, REA evidence ID, provider, query, dates, coverage, limitations and unresolved questions as applicable. Distinguish **observed** artifact/runtime evidence, **documented** first-party behavior, **inferred** explanations and **unverified** states. An error, partial output, class name, resource count or static screenshot alone does not prove behavior or visual parity.
4. Verify the foreground package and screen identity before attributing captures to a reference. For counts and accessibility measurements, document selection, denominators, units, duplicate library resources, parent/child semantics and sample limits. Redact personal data and credentials before sharing any artifact or log.
5. Compare the relevant reference journey against current ThryftVerse code end-to-end: entry, controls, states, UI hierarchy, media, data ownership, services/contracts, persistence, errors, retries, accessibility and tests as applicable. Cite exact files and lines, distinguish real gaps from deliberate differences, and define impact, root cause, proposed upgrade and measurable acceptance criteria. Use reference patterns to inform quality without copying proprietary assets or trade dress.
6. If a REA provider or tool is unavailable, follow the skill's diagnosis and setup/approval requirements; do not fabricate evidence or install unrelated tools. Continue useful work with available source, retained valid evidence and public documentation, and clearly identify what remains unverified.

## 6. SCOPE AND PROPORTIONALITY

Touch the files required by the current task. Minimal supporting changes are permitted when they make a visible interaction or route work correctly.

When a systemic issue spans multiple layers, fix all coupled layers in the same pass. Proportional means:

- fix the root cause and all directly coupled layers
- do not expand into unrelated screens, navigation, or backend work
- do not begin another product department after completing the requested scope
- do not refuse to fix a coupled layer just because it's "out of scope" — coupled layers are in scope

When re-architecture is required:

1. define the scope clearly
2. identify risks and compatibility concerns
3. plan the rollout order
4. implement proportionally

---

## 7. CANONICAL IMPLEMENTATION

Modify the existing canonical screen or component.

Before creating a new screen or component:

1. search for an existing implementation
2. inspect active imports
3. inspect navigator registration
4. confirm no canonical implementation already exists

Do not create `ScreenV2.tsx`, `ScreenFinal.tsx`, `ScreenRedesign.tsx`, `ScreenFlagship.tsx` as replacements for existing production screens unless the user explicitly requests a parallel implementation.

Creating focused new components (e.g. a purpose-built tile for a specific layout) is encouraged when the information hierarchy genuinely differs and a shared component would be forced to serve too many masters.

---

## 8. PRESERVE AND ELEVATE

When upgrading UI/UX:

- preserve working functionality
- preserve navigation
- preserve existing integrations
- improve the real rendered composition
- work directly in the production TSX files

Preserve working:

- handlers, callbacks, navigation, selectors, mutations, store actions
- API integrations, loading states, error states, empty states
- accessibility properties, list virtualization, keyboard behaviour, media behaviour, route parameters

Before removing a JSX block, determine:

```
State powering it:
Handler powering it:
Route or action:
User capability affected:
```

When a real capability would disappear, do not remove it. When functionality is broken, repair it or honestly disable it — do not hide it.

When a component or pattern is genuinely better replaced by a new purpose-built component, the replacement is justified if:

- the new component serves the layout's information hierarchy better
- all existing functionality is preserved or improved
- the diff is reviewed and committed with explanation

---

## 9. LOC IS NOT A METRIC

LOC reduction is not a success metric. LOC increase is not a failure metric.

For UI/UX upgrade tasks:

- additions should normally equal or exceed deletions when adding product depth
- do not replace feature-rich JSX with a smaller generic wrapper
- do not delete styles without tracing their current usage
- do not remove controls merely because they are difficult to improve
- justify every substantial deletion

Before and after significant edits:

```bash
git diff --numstat -- <file>
git diff -- <file>
```

The correct outcome is a richer, clearer, more coherent product — not merely a smaller codebase.

---

## 10. IMPLEMENTATION OVER AUDITING

Inspect enough to understand the current implementation deeply, then implement.

Use this loop:

```
study current screen → identify highest-impact improvements → implement → render → criticise → correct → render again
```

An audit is not completion. A case study is not completion. Documentation is not completion. Visible product improvement is completion.

---

## 11. TRUTHFUL UI

Every visible control must:

1. perform the represented action
2. navigate to the correct screen
3. show a truthful disabled state
4. or be removed

Never expose controls that only produce "Coming soon", "Backend required", or generic explanation toasts.

Never fabricate:

- success states
- IDs
- data
- persistence
- presence
- activity
- order or tracking state

Do not claim that an operation succeeded when only local temporary state changed.

Use truthful labels:

```
Delete for me     → when deletion is local
Delete message    → when the message is genuinely deleted from the shared system
```

### Fail-closed trust signals

Every trust signal (verified tier, safeguarded status, custody coverage, appraisal value, escrow ETA, rights TBC, response-rate, dispatch time) must be **evidenced by a backend row**, not asserted by the frontend. Fail-closed policy throughout (the `84e289f7` standard):

- null means no render — no badge, no pill, no checkmark
- no badge without a tier
- no TBC without a reason
- no stale without an action
- no failure without a recovery

A badge rendered from a hardcoded value or a frontend default is a lie of the same kind as a fabricated success state. See §37.5 for the binding execution loop.

### Unknown-outcome is not success

When a mutation request is sent and the network drops before the response, the outcome is ambiguous — not an error, not a success. Never show a success state for an ambiguous outcome. Show a distinct unknown-outcome treatment (warning color, "Check result", safe-retry hint via the idempotency key). Fabricating success on uncertainty is the most damaging form of untruthful UI on money surfaces. See §37.7.

---

## 12. NAVIGATION QUALITY

Every route must have:

- correct destination
- correct parameters
- correct presentation style
- correct Back behaviour
- correct return destination
- no fabricated route IDs
- no duplicate screens
- no dead chevrons

Use pushed screens for normal hierarchy. Use modal presentation for creation, selection, or temporary tasks. Use full-screen modal for immersive media.

After destructive actions, navigate to the correct explicit destination.

---

## 13. CONTROL QUALITY

Every interactive control must have:

- a minimum practical touch target (44pt recommended)
- clear enabled state
- clear disabled state
- loading state when asynchronous
- pressed feedback (scale, opacity, or both)
- accessibility role
- accessibility label
- correct haptic level when haptics are used

Primary actions must be visually dominant. Secondary actions must be restrained. Destructive actions must be clearly separated and confirmed.

Do not use icon-only controls without accessible labels. Do not use colour alone to communicate state.

---

## 14. STATE COMPLETENESS

Every screen touched must account for relevant states:

- loading
- populated
- empty
- filtered-empty
- offline
- error
- retry
- disabled
- submitting
- success
- partial data
- missing media
- permission denied

Skeletons should resemble the final layout. Do not use a generic centred spinner for every state. Do not fabricate data to avoid designing an empty state.

---

## 15. MEDIA RULES

A supported media flow:

```
select or capture → local optimistic preview → upload → receive remote URL → send remote URL → progress → failure → retry
```

Do not fabricate upload success. Do not treat temporary local URIs as delivered remote media.

Media viewers must:

- use explicit close or Back controls
- respect safe areas
- handle loading and failure
- avoid exposing internal IDs
- avoid closing from accidental media taps
- use responsive dimensions

### Image art direction

Audit image crops on the physical device:

- fashion objects remain visible
- shoes and bags are not cropped at critical edges
- portrait garments retain silhouette
- square jewellery/watch images remain centred
- low-quality or missing images receive a restrained placeholder
- featured and supporting crops should not look identical

Do not rely on `cover` blindly. Use category-sensitive focal positioning when supported safely. Do not fabricate alternate media.

---

## 16. PERFORMANCE

Preserve or improve:

- FlashList, FlatList, or equivalent virtualization
- stable keys
- memoized expensive derived data
- smooth typing
- limited rerenders
- efficient image rendering
- stable keyboard transitions
- deterministic skeletons
- reduced-motion behaviour

Do not:

- render large data sets inside unvirtualized Views
- use random values during render
- reanimate entire lists for small updates
- remount large screens unnecessarily
- animate every historical item on initial load

---

## 17. MOTION AND INTERACTION

Use restrained native motion to elevate the product:

### Encouraged

- press scale (0.97–0.985)
- slight opacity response on press
- animated segment indicators with spring physics
- content crossfade or directional slide on mode change
- watch icon state transition
- countdown colour interpolation at genuine threshold changes
- haptic selection feedback
- reduced-motion fallbacks for all motion

### Prohibited

- bounce
- continuous pulsing
- floating cards
- decorative shimmer after loading
- large spring movement
- dramatic parallax
- excessive blur dependency
- animating the entire page

Motion duration: 160–240ms for most transitions. Respect reduced motion by changing instantly or using a simple fade.

---

## 18. ACCESSIBILITY

For all edited screens, verify:

- controls have labels
- state is announced
- selected states are exposed
- unread state is exposed
- loading and failure are exposed
- destructive actions are clear
- text has sufficient contrast
- touch targets are practical
- Back and Close are distinguishable
- screen-reader order follows visual order

Accessibility labels must be state-aware. Do not append "left" to states where countdown text already says "Ended", "Starts tomorrow", or "Closed".

Test with large text enabled. Do not rely only on `numberOfLines` — verify that titles remain understandable, header actions remain reachable, and prices do not overlap at large font sizes.

Accessibility is a standing quality checklist, not a completion gate. Apply it to the screens you are already touching; record remaining a11y gaps as maintenance findings instead of expanding the task into an a11y sweep. Product depth and structural/engineering upgrades always outrank accessibility polish: do not defer product or architecture work to run a11y passes, and do not treat `a11y:audit` / `a11y:gate` findings as blocking completion (§22). The eslint `react-native-a11y` and `i18next` rule sets were removed at the product owner's direction (2026-12-23) — automated a11y/i18n enforcement must not override the owner's prioritisation of product work.

---

## 19. NATIVE VALIDATION

When native visual validation is relevant to the requested change, permitted by the user, and a device or emulator is available:

- use the actual development build
- inspect the real screen
- test keyboard behaviour, Back behaviour, touch targets, gestures
- capture before and after screenshots locally
- iterate based on the actual render — the device is the source of truth
- do not commit screenshots unless requested

Web rendering is not proof of native quality.

The required loop for flagship work:

```
render → capture → criticise → correct → capture again
```

When native visual validation is needed but no device or emulator is available, or the user restricts visual testing:

- continue implementation
- use code, references, and existing screenshots
- run static validation
- do not claim native visual verification
- use the status: `IMPLEMENTED — NATIVE DEVICE VALIDATION PENDING`

---

## 20. TEST POLICY

Do not begin UI/UX tasks by writing tests.

Order:

1. inspect implementation
2. implement visible upgrade
3. verify interactions
4. review diff
5. run TypeScript
6. run existing tests
7. add only essential regression tests

Do not add source-string tests, file-existence tests, component-name tests, constant tests, tautological tests, or tests that only increase counts.

Report pre-existing test-environment failures honestly.

---

## 21. GIT SAFETY

Before editing:

```bash
git status --short
```

Before committing:

```bash
git status --short
git diff --stat
git diff --numstat
git diff
```

Do not commit screenshots, temporary scripts, audit files, generated reports, debug logs, unrelated formatting, or unrelated screens.

Use focused commits. Stage only the files relevant to the task.

Do not merge to `main` without explicit user instruction. Do not force-push. Do not execute destructive Git commands without explicit user confirmation.

---

## 22. COMPLETION STANDARD

A task is complete only when:

- requested screens were visibly improved to flagship quality
- working functionality was preserved
- navigation is correct
- every visible control is truthful
- relevant states are complete
- TypeScript passes
- the diff contains no unrelated work
- no fake success or fake data remains
- remaining blockers are explicitly reported

Passing TypeScript alone is not completion. Passing tests alone is not completion. Replacing tokens alone is not visual elevation. Adding shadows and radius alone is not visual elevation.

The improvement must be obvious at thumbnail size.

### Live-signs completion (functional surfaces)

For any task that touches data, endpoints, mutations, or trust signals, completion **also** requires (§37.10):

- the UI renders real data from a live endpoint, not mock/hardcoded data in production mode
- the live endpoint has been hit and returns the expected rows (recorded)
- every mutation propagates to its full surface set (re-fetch on focus / query invalidation / cross-entity transactional update)
- the full state matrix is honest, including unknown-outcome (no fabricated success)
- every trust signal is evidenced by a backend row (fail-closed)
- money/creation mutations are transactional + idempotent
- auth + privacy projections are correct
- no timer/subscription leak

A flagship-looking screen backed by mock data is not complete. A live-wired screen that looks prototype-grade is not complete. Both loops (§31 visual, §37 live-signs) must pass. When the backend cannot be run live, use `IMPLEMENTED — LIVE ENDPOINT VALIDATION PENDING` and list the endpoints awaiting verification — do not claim `COMPLETE — TARGET MET`.

---

## 23. FINAL RESPONSE FORMAT

Every implementation report must include:

```text
Workspace:
Starting branch:
Starting HEAD:
Final branch:
Final HEAD:
Files changed:
Visible improvements:
Interactions preserved:
Interactions fixed:
Controls removed:
Navigation changes:
Loading/empty/error states:
Architecture/structure changes:
Accessibility (non-blocking — maintenance findings only):
TypeScript:
Tests:
Native validation:
Remaining visual weaknesses:
Remaining interaction issues:
Backend blockers:
Commit SHAs:
Final status:
```

Use one honest status:

```text
COMPLETE — TARGET MET
IMPLEMENTED — NATIVE DEVICE VALIDATION PENDING
PARTIAL — VISUAL TARGET NOT MET
PARTIAL — INTERACTION FAILURES REMAIN
PARTIAL — BACKEND CAPABILITY BLOCKER
BLOCKED — INCORRECT REPOSITORY OPEN
BLOCKED — REFERENCE IMAGES UNAVAILABLE
BLOCKED — RUNTIME FAILURE
```

---

## 24. AGENT RUNTIME HYGIENE (WINDOWS / REACT NATIVE)

This repository commonly runs on Windows with PowerShell and ships a React Native / Expo frontend with a large dependency tree. Use task-focused searches and avoid indexing unrelated dependency or build output.

### 24.1 Shell — PowerShell, not bash

The default shell on this machine is **PowerShell**. Do not assume bash, zsh, or Unix coreutils.

- Use `Get-ChildItem` (alias `gci`, `dir`), not `ls -la`. `ls -la` fails in PowerShell.
- Use `Get-Content`, not `cat` (alias works, but prefer native cmdlets for flags).
- Use `Remove-Item`, not `rm`. Use `Copy-Item`/`Move-Item`, not `cp`/`mv`.
- Use `Select-String`, not `grep`, for shell-side text search. (Prefer the dedicated `grep`/`code_search` tools over shell search anyway.)
- Use `;` to chain commands, not `&&`. For conditional chaining use `if ($?) { ... }`.
- Quote paths containing spaces with double quotes: `Get-ChildItem "reference images"`.
- Forward slashes work in most cmdlets, but prefer backslashes for Windows-native paths when passing to native executables.
- `git` works identically; only the surrounding shell syntax differs.

If a Unix-style command fails with a parameter-binding error, stop and rewrite it in PowerShell syntax. Do not retry the same command in a loop.

### 24.2 Indexing scope — do not read dependency/build trees

Exclude the following paths from broad searches unless the task specifically requires inspecting an item inside them:

- `node_modules/**`, `**/node_modules/**`
- `.expo/**`, `**/.expo/**`
- `dist/**`, `**/dist/**`
- `frontend/ios/**`, `frontend/android/**` (generated native output)
- `__pycache__/**`, `.venv/**`
- `thryftverse-payment-wallet-flagship-upgrade-prompts/**` (prompt archive, not source)
- `thryftverse_product_detail_competitive_closure_audit_2026-07-30/**` (audit archive, not source)

If a dependency's behaviour is genuinely needed, read its public docs or inspect the relevant package entry point; do not broadly crawl `node_modules`.

`reference images/` is intentionally NOT blocked: it holds the benchmark images required for UI/UX case studies (see §3, §5). Treat it as a reference, not an index target.

### 24.3 When an agent spins

If you notice yourself looping on research without implementation:

1. Stop. Re-read §10 (implementation over auditing) and §22 (completion standard).
2. Confirm you are not searching inside a blocked path.
3. Confirm you are using PowerShell syntax, not retrying failed bash commands.
4. Move to the implementation loop: study → implement → render → criticise → correct.

---

## 25. RESEARCH-TO-IMPLEMENTATION PROTOCOL

For implementation tasks, research the relevant code, references and current guidance to the depth the task needs, then implement and verify. For research-only or review requests, deliver the requested investigation or review without requiring product edits. Follow the task-specific scope and validation rule at the start of this charter.

### 25.1 The mandatory execution sequence

For a relevant implementation task, use this sequence in order; omit stages that do not apply and respect the user's constraints:

```
1. CODEBASE RESEARCH     → understand the current implementation end-to-end
2. REFERENCE RESEARCH    → study supplied reference images / apps deeply
3. ONLINE RESEARCH       → find the maximum best current practices and patterns
4. FLAGSHIP SYNTHESIS    → combine codebase + references + best practices into a target
5. IMPLEMENT             → write the change in the production TSX/files
6. VERIFY + CRITIQUE     → run appropriate checks; render and iterate when relevant and permitted
```

### 25.2 Stage 1 — Codebase research (always)

Before writing anything, inspect the real implementation. Do not work from assumptions or from the prompt text alone.

- Read the canonical screen/component file(s) named in the prompt.
- Trace the full flow per §2: route → page → container → hooks → services → API → DB (or bottom-up).
- Identify the data contract, state owner, loading/error/empty states, and navigation wiring.
- Note what is genuinely working and must be preserved (§8).
- Note the existing design tokens, component patterns, and conventions in use.

A change made without understanding the codebase is not flagship work — it is a guess.

### 25.3 Stage 2 — Reference research (when references exist)

When the user supplies reference images, apps, or links, study them seriously per §3 and §5. References are quality benchmarks to exceed, not surfaces to photocopy.

Study and record:

- hierarchy and visual weight
- density and breathing room
- spacing rhythm and grid system
- typography relationships and scale
- media treatment and art direction
- alignment and edge behaviour
- control placement and interaction patterns
- first-viewport usefulness
- state transitions and motion language

Then design a ThryftVerse surface that embodies the same underlying thinking, not a copy of the reference's appearance.

### 25.4 Stage 3 — Online research (when relevant)

Research current online sources when the task requires fresh guidance, the user requests it, or a relevant external reference needs verification. Do not force online research on every local task or when the user restricts it.

Research areas (pick what is relevant to the prompt):

- **Platform conventions** — current iOS / Android Human Interface Guidelines and Material 3 patterns for the surface type (list, detail, checkout, settings, media viewer, etc.).
- **Production-grade patterns** — how top-shipping apps solve the same problem (e.g. Stripe, Airbnb, Vinted, Depop, Grailed, Etsy, GOAT, StockX for marketplace surfaces).
- **React Native / Expo best practices** — current recommended patterns for the libraries already in `frontend/package.json` (FlashList, Reanimated, expo-image, expo-router, etc.). Verify against the library's current docs, not memory.
- **Accessibility best practices** — WCAG 2.2, Apple HIG accessibility, current RN Accessibility API patterns.
- **Performance best practices** — current guidance on list virtualization, image loading, reanimation, and render budget for the libraries in use.
- **Design system / token practice** — current thinking on spacing scales, type scales, radius grammar, and colour systems for production mobile apps.

Do not rely on memory for library APIs or platform guidance — they drift. Verify against current online sources. Cite the source when it changes a decision.

The goal of online research is to find the **maximum best** practice, not the first acceptable one. Compare at least two credible sources when the answer is non-obvious.

### 25.5 Stage 4 — Flagship synthesis

Combine the three research streams into a concrete target for this prompt:

```
codebase truth  +  reference quality  +  online best practice  =  flagship target
```

The flagship target is the highest-quality version of the change that the codebase and agent capability can produce, informed by real references and real current best practices — not a generic improvement, not a token swap, not a memory-based guess.

If the three streams conflict, prioritise in this order: user's explicit written requirements → user-supplied references → online best practice → existing codebase pattern.

### 25.6 Stage 5 — Implement (when requested)

For an implementation request, research without implementation is not completion (§10). Implement the agreed scope directly in the production files. A research or review request may be completed with its requested findings and report.

- Modify the canonical screen/component (§7). No `ScreenV2`, `ScreenFinal`, `ScreenFlagship` parallel files.
- Preserve working functionality (§8).
- Push to the quality bar in §4: authored composition, clear hierarchy, useful first viewport, deliberate spacing, readable typography, strong media treatment, coherent action placement, complete state coverage.
- Use truthful UI (§11), correct navigation (§12), control quality (§13), state completeness (§14).

### 25.7 Stage 6 — Verify and critique

After implementing:

- Run TypeScript (§20, §22).
- Run existing tests if present.
- Critique the result against the flagship target and the references. Be honest about gaps.
- Correct and re-render when visual validation is relevant and permitted (§10).
- If native validation is needed and permitted, use an available device (§19). Otherwise report the relevant validation that remains pending.

### 25.8 Anti-patterns (process failures)

- Writing code without reading the current implementation.
- Implementing from memory without verifying current library APIs or platform guidance online.
- Treating references as surfaces to copy instead of quality benchmarks to exceed.
- Stopping at "the first acceptable pattern" instead of researching the maximum best.
- Producing research/audit documentation instead of visible product improvement.
- Claiming completion after TypeScript passes without a real critique against the flagship target.
- Relying on stale assumptions for a freshness-sensitive decision instead of verifying relevant current sources.

### 25.9 Proportionality

This protocol scales with the prompt. A one-line fix requires focused codebase inspection and a current documentation check when the API or decision is freshness-sensitive; it does not require a full reference study. A substantial UI/UX upgrade benefits from deeper study and, when permitted and relevant, visual iteration. Omit inapplicable stages without manufacturing work.

---

## 26. CORE PRINCIPLES

- The product is the native mobile application. Every decision serves the user's experience.
- Product depth and structural/engineering upgrades outrank accessibility polish. a11y applies to the surfaces already being touched and is tracked as maintenance — never as work that defers product or architecture changes (§18, §22).
- Translation and localization copy is produced by routing through the modern LLM / translation-model endpoint pipeline. Do not hand-build static translation tooling and do not treat i18n lint rules as a completion gate — the eslint `i18next` rule sets were removed for this reason.
- Fix at the source-of-truth, not at the symptom layer.
- Ultra-deep system research before acting. Diagnose end-to-end.
- Research the relevant code, references and current guidance to the depth the task needs; implement when requested and verify within the user's constraints (§25).
- When changing a mechanic, align all directly coupled layers.
- Push every UI/UX task to maximum quality. Exceed references, don't photocopy them.
- Composition over decoration. Hierarchy over ornament.
- Motion is restrained and purposeful, not decorative.
- Truthful UI always. No fabricated success, data, or capability.
- The live endpoint is the source of truth, not TypeScript. A screen that renders without a real endpoint is a prototype. Live signs come from end-to-end closure of one functional surface, not from mass visual passes (§37).
- Trust signals are evidenced by backend rows, fail-closed. No badge without a tier, no success on an unknown-outcome.
- A real product is coherent across surfaces — mutations propagate everywhere.
- Preserve working features. Elevate, don't strip.
- The device render is the source of truth. Iterate against it.

---

## Historical reference research

Dated research from former §§33–36 is preserved with the historical ledgers in [docs/reference/agent-charter-historical-2026.md](docs/reference/agent-charter-historical-2026.md). Verify all findings before reuse.

---

## 27. 2026 FLAGSHIP UX PSYCHOLOGY PRINCIPLES

Updated August 2026 with latest industry research (Baymard 2026 benchmark, CHI 2026 Material 3 Expressive study, Don Norman emotional design levels, Depop/Vinted/Pinterest/Instagram reference analysis).

### 27.1 The psychology of premium feel

Premium is less about decoration and more about control. Users form snap judgments about quality within seconds of opening an app. The product should feel "edited, stable, and deliberate."

**Three levels of emotional design (Don Norman):**
1. **Visceral** — Initial sensory reaction (happens without conscious thought). Driven by: visual hierarchy, spacing rhythm, media quality, color restraint.
2. **Behavioral** — How it functions and performs. Driven by: gesture responsiveness (<16ms = 60fps), spring physics, haptic grammar, state predictability.
3. **Reflective** — Meaning and message. Driven by: trust signals, truthful UI, social proof, identity expression.

**Cognitive fluency:** Easy-to-process interfaces feel premium. Reduce visual noise, maintain clear hierarchy, use consistent patterns. Generous whitespace signals confidence. High-quality imagery signals investment. Smooth animations signal technical competence.

### 27.2 Flagship timing rules (2026)

| Duration | Use case | Example |
|----------|----------|---------|
| 50–100ms | Instant feedback | Button press highlight |
| 100–200ms | Simple state change | Toggle, checkbox, icon swap |
| 200–300ms | Standard transition | Page slide, sheet appear, tab switch |
| 300–500ms | Complex transition | Layout rearrangement, shared element |
| 500ms+ | Elaborate animation | Onboarding, celebratory moments |

**Key principle:** Err on the shorter side. Users are more forgiving of fast than sluggish. Feedback must arrive within 100ms of user action.

### 27.3 Flagship spring configs (2026)

These are the canonical spring configs for 2026 flagship feel. They are already defined in `theme/motionTokens.ts` — use them via `useMotionConfig()`.

| Config | Damping | Stiffness | Mass | Use case |
|--------|---------|-----------|------|----------|
| tap | 18 | 280 | 0.8 | Snappy tap feedback |
| press | 15 | 200 | 0.9 | Gentle press |
| entrance | 22 | 180 | 1.0 | Sheet/modal entrance |
| lift | 16 | 160 | 1.0 | Card lift / pop |
| success | 12 | 120 | 1.0 | Bouncy celebration |
| sharedElement | 26 | 200 | 1.0 | No overshoot transition |
| urgency | 14 | 220 | 0.9 | Tight, lively pulse |

**Flagship range:** damping 12–18, stiffness 120–280, mass 0.8–1.0. Lower damping = more bounce. Higher stiffness = snappier.

### 27.4 Flagship vs good (2026 benchmark)

| Aspect | Good | Flagship |
|--------|------|----------|
| Animation timing | 300–500ms | 200–300ms standard, 100–200ms feedback |
| Gesture response | 50–100ms delay | <16ms (60fps) |
| Loading states | Spinner | Skeleton matching final silhouette + shimmer |
| Error handling | Alert dialog | Inline error + recovery action (intensity matched to severity) |
| Empty states | "No items" text | Intentional composition + appropriate next action (illustration optional — see below) |
| Button press | Color change | Scale + color + haptic (only where press is a meaningful action) |
| Toggle | Snap | Spring animation + shadow |
| Success | Checkmark | Feedback matched to significance tier (S0–S4, see §27.9) |
| Error | Red border | Inline message; shake reserved for destructive/blocking errors only |
| Pull to refresh | Spinner | Custom indicator with physics + progress haptic |
| Product images | 2–3 photos | Zoom, video, swipe, pagination |
| Search | Keyword only | Visual, voice, AI-powered, autocomplete |
| Recommendations | Related items | Complete the look, style guide |

**Empty states are not "illustration + CTA + explanation" by default.** A flagship empty state is an *intentional composition* with an *appropriate next action*. A generic SVG illustration slapped onto every empty state is itself an AI-made pattern. Sometimes illustration is justified (onboarding, first-run, emotionally significant absence). Sometimes it is worse than a quiet two-line message. Default to restraint:

```
No saved items yet

Save products you like and they'll appear here.

[ Explore ]
```

Add illustration only when it earns its place — when it does explanatory work the text cannot do alone.

### 27.5 2026 platform design languages

**iOS 26 Liquid Glass:**
- Translucent, lensing, depth-driven material system
- Multi-layer depth, subtle refraction, dynamic lighting
- Use sparingly: navigation bars, floating controls, compact panels
- Never wrap entire app in glass — scoped usage only
- Check `AccessibilityInfo.isReduceTransparencyEnabled()` before rendering glass

**Android 16 Material 3 Expressive:**
- Emotion-first, physics-driven update to Material You
- Bold, springy motion; dynamic color from wallpaper
- Variable corner radius; expressive shape choices
- Grounded in 46 research studies with 18,000 participants

### 27.6 Social commerce patterns (2026)

From Depop ($1B sales 2025, 60% YoY growth), Vinted profile redesign, Pinterest Gestalt system, Instagram UX analysis:

- **Feed cards:** Full-width or masonry, seller profiles prominent, social proof visible (likes, comments), mobile-first social-native
- **Profile:** Clear hierarchy, seller-focused, separate seller wardrobe from buyer entry points. Profile is not a feature dumping ground.
- **Discovery:** Personalized feeds replacing static homepages, AI-powered search (keyword matching is now a liability), thumb-friendly design
- **Commerce:** Apps convert at 3–5x higher rates than mobile web. Guest checkout, 1-click buy, visual search, shoppable posts with product tagging.

### 27.7 Trust architecture (2026)

Trust is a critical necessity, not a nice-to-have:

- **Transparent pricing:** Every fee, status, pending state visible and labeled
- **No false success:** Money movements always resolve to clear state
- **Trust signals:** Verified badges (tiered), ratings with review counts, response time, dispatch time, completed sales count, response rate
- **Seller standards:** Derived badges (fast shipper, responsive, top-rated, trusted seller)
- **Holiday/vacation mode:** Custom away messages, clear visual indicator, navigation to settings

### 27.8 Performance as flagship quality (2026)

Performance is a flagship feature, not a technical concern. Targets must be **measurable and anchored to a defined start/end event**, not vague aspirations.

**Measured performance targets:**

| Metric | Target | Definition |
|--------|--------|------------|
| navigation → immediate shell | <100ms | Route mount renders the static screen frame (header, rails, background) |
| navigation → first meaningful skeleton | <200ms | Skeleton matching final silhouette is visible |
| cached feed → first useful content | <300ms | At least one real content tile decoded and visible from cached payload |
| cold network → first useful content | <800ms | First real content tile from a network response (TTFB + decode) |
| image decode → visible media | <150ms per image | From `onLoad` to painted pixels |
| interaction → visual acknowledgement | <100ms | Press/scroll/tap produces a visible response within one frame budget |
| frame budget | no dropped-frame clusters | No 3+ consecutive dropped frames during scroll or transition |

Measure these in **release mode only** — dev mode is 2–5× slower and is not a valid measurement environment.

**Implementation:**

- **60fps minimum** for all scrolling and animations (120fps on ProMotion)
- **FlashList v2** with masonry prop for Pinterest-style feeds
- **Reanimated 4 worklets** for all animations (off JS thread)
- **Stabilise list-item renders where profiling shows meaningful rerender cost.** Use `React.memo` / `useMemo` / `useCallback` *intentionally and measurably*, not as blanket ceremony. Wrapping every list item in `memo()` by default is itself an AI-made code smell — it adds prop-equality overhead without proven benefit. Add memoization when a profiler run shows a rerender cost worth fixing, and remove it if it does not move the metric.
- **useRecyclingState** for like/favorite buttons in recycled list items
- **Hermes bytecode** for faster startup
- **Image preloading** on onboarding for smooth initial scroll

### 27.9 Micro-interaction grammar (2026)

**Micro-interactions are semantic, not universal.** Feedback intensity must correspond to the significance of the state transition. This overrides any earlier table that suggested adding scale/haptic/shake/celebration to every element by default.

Do **NOT** automatically add:
- scale to every card
- haptic to every tap
- haptic at section boundaries
- shake to every error
- celebration to every success

Haptic feedback on routine scrolling (e.g. "scroll past section → selection haptic") becomes annoying extremely quickly and is prohibited as a default. Reserve haptics for moments where the user's hand is the actor on a meaningful action, not where the user's eye is the observer of a passive transition.

**Success feedback hierarchy (S0–S4):**

| Tier | Feedback | Use when | Examples |
|------|----------|----------|----------|
| S0 — invisible | None. Local state updates silently. | Routine local state change with no user-visible consequence. | Filter chip toggle, sort order, internal flag. |
| S1 — visual state only | Icon/state change, no haptic. | Low-stakes user action with immediate visual confirmation. | Like, save, follow, bookmark. |
| S2 — visual + subtle haptic | State change + light impact haptic. | Meaningful confirmed user action that the user initiated deliberately. | Add to cart, send message, submit search, confirm selection. |
| S3 — dedicated success state | Full success surface/spring + haptic. | Transactional or irreversible confirmed action. | Purchase, sale, payout, onboarding milestone, listing published. |
| S4 — celebratory | Spring celebration + haptic + (optional) sound. | Rare achievement or emotionally significant event. | First sale, milestone reached, level-up, rare badge earned. |

The vast majority of "success" moments in the app are S0 or S1. S3 and S4 are rare by design — if everything celebrates, nothing does.

**Press feedback:** scale + spring back is appropriate for *primary* actions (a card opening, a CTA button). It is not required on every `Pressable`. Transparent 44pt hit targets (back, overflow, search, camera) need only a tint/opacity press state, not a scale animation.

**Error feedback:** inline message is the default. Shake is reserved for destructive or blocking errors (failed purchase, invalid form submission that the user just tried to submit). A network error on a background fetch does not shake the screen.

**Reference table (intensity-matched, not universal):**

| Element | Good | Flagship (when justified) |
|---------|------|----------|
| Primary button press | Color change | Scale 0.95–0.97 + spring back + light haptic |
| Tab switch | Instant | Sliding indicator + content crossfade (haptic optional, not required) |
| Card tap (opens detail) | Background change | Scale 0.97 + spring back (haptic optional) |
| Like / save / follow | Icon swap | Heart burst or fill animation, no haptic (S1) |
| Pull to refresh | Spinner | Custom indicator with physics + progress haptic at release |
| Error (blocking) | Red text | Shake + error haptic + inline recovery |
| Error (background) | Silent | Inline status row, no shake |
| Success (S0–S1) | Text/icon change | State change only |
| Success (S2) | Text change | State change + light haptic |
| Success (S3) | Checkmark | Dedicated success surface + haptic |
| Success (S4) | Checkmark | Spring celebration + haptic + optional sound |
| Scroll past section | None | None — do not add haptics to passive scrolling |

### 27.10 Research protocol for 2026

Before implementing any UI/UX upgrade, research current best practices online. Best practices drift — do not rely on memory:

1. Search for the latest patterns (e.g., "flagship mobile feed design 2026")
2. Verify current library APIs and versions (e.g., "Reanimated 4.5 features")
3. Study reference apps' latest versions (e.g., "Depop UX redesign 2026")
4. Check platform design language updates (e.g., "iOS 26 Liquid Glass guidelines")
5. Implement findings — do not stop at research

---

## 28. RESEARCH PACK ROUTING

The flagship research library is a **reference corpus, not a prompt to load wholesale**. When research documents are supplied with a task, treat them as reference material for the specific surface being changed — do not blindly enforce unrelated findings onto unrelated screens. A finding about feed masonry does not apply to a settings screen; a finding about media focal points does not apply to a text-only confirmation sheet.

When supplied research conflicts, resolve in this priority order:

```
user requirement (explicit, current task)
  → screen-specific research (department report for this surface)
    → component research (primitive-level report)
      → generic research (cross-cutting principles)
```

A higher tier overrides a lower tier. Generic research never overrides a screen-specific finding.

---

## 29. OPTICAL AUTHORITY

Tokens establish consistency. **Rendered geometry establishes quality.** The native render wins over mathematical purity.

Agents may use small, documented optical corrections when token-perfect geometry looks visually incorrect. This is not permission to ignore the token system — it is permission to fix the cases where the token system produces a visibly wrong result.

**Permitted optical corrections:**

- 1px icon baseline correction (icons rarely sit on the true baseline)
- glyph optical-size compensation (same pt size renders different visual weight across families)
- asymmetric visual centering (true geometric centre ≠ perceived centre for shapes with weight at the bottom)
- category-specific media focal positioning (faces vs products vs landscapes need different crop anchors)
- inner/outer corner compensation (stroke corners vs fill corners do not align geometrically)
- typography baseline adjustment (cap height vs x-height vs descender alignment across mixed weights)

**Rules:**

- Every optical correction must be **documented inline** with a comment explaining why the value deviates from the token (e.g. `// optical: icon sits 1px below baseline to align with x-height`).
- Optical corrections are **local to the component that needs them**. Do not propagate a correction into a shared token.
- Never "clean up" an intentional optical exception merely because it does not match the spacing scale. If a value looks wrong after "fixing" it to the nearest token, revert it.
- The test is the **rendered result**, not the token audit. A screen that is token-perfect but visually misaligned is a failure; a screen with one documented optical correction that looks right is a success.

Without this rule, an agent can make the UI mathematically consistent while actually making it visually worse. The native render is the source of truth.

---

## 30. LAST-MILE VISUAL ACCEPTANCE

For a visual change when visual validation is relevant and permitted, review the affected screen against the composition and fidelity criteria in §4. Check silhouette and first viewport, density and alignment, surfaces and icon weight, media crops, typography and large text, interaction states, loading-to-final geometry, light/dark and relevant device sizes. Use thumbnail and squint checks where useful; fix material defects and repeat the relevant check. Do not claim native or reference visual validation without observing the corresponding evidence. When visual testing is restricted or unavailable, follow the task-specific scope rule and report pending visual validation.

---

## 31. VISUAL FLAGSHIP CONVERGENCE LOOP — WHEN VISUAL WORK IS IN SCOPE

Use this workflow for visual work when relevant and permitted, subject to the task-specific scope and validation rule at the start of this charter.

### 31.1 The implementation unit is one surface, not one department

Past a certain point, more research does not produce proportionally better visual design. The repository is research-rich and iteration-poor. The flagship research library (§28) remains a **reference corpus**, not a prompt to load wholesale. The implementation unit is now **one visually coherent surface at a time**.

Do not accept a task framed as "implement this department" and fan out across dozens of screens. Reframe it as a sequence of single-surface convergence loops, beginning where the code proves the largest structural gap:

```
Discover/Explore → Creator media selection → Poster camera/editor → Looks Explore
→ Product Detail → Co-Own → Profile → Inbox/Chat → Settings → remaining utility
```

### 31.2 Active visual context budget

For an implementation task, reduce active visual context to:

```
1 department north-star document      (max ~3–5 pages)
1 current surface contract            (when available)
3–5 benchmark reference screenshots    (per state)
1 current native screenshot            (same viewport as benchmark)
1 explicit before→after visual delta
```

Do not paste the 86-file research pack into an implementation prompt. Do not paste this whole charter into a subagent prompt (§0).

### 31.3 Observable visual outcomes, not quality adjectives

"Flagship", "premium", "modern", "minimal", "Pinterest-quality", "Instagram-style" are judgements, not CSS properties. Agents translate them into familiar patterns (premium → radius + shadows; modern → pills + blur; minimal → remove content; Instagram → underline tabs; Pinterest → 2-column masonry). That translation is how AI-slop appears.

Hygiene rules in §4 (no card-on-card, fewer pills, restrained radii, 44pt targets, flatter surfaces, limited animation) are **floor constraints**, not the objective function. Repeating one recipe (flatten → remove pill → remove shadow → underline → shrink label → reduce radius) across every screen is a different kind of machine-generated sameness. Human-designed flagship products select the treatment that serves the particular object and context; they do not have a universal rule that tabs must always be underlines or buttons always 50pt.

Implementation instructions and surface contracts must define **observable visual outcomes** instead:

```text
- At 25% screenshot scale the media must dominate.
- The user must identify the main action without reading.
- The first viewport must show ≥2 strong media objects.
- Exactly one visual region may use persistent containment.
- The next item must peek 80–140pt into the viewport.
- Navigation must disappear in the squint test.
- The editor must expose no more than four immediately relevant actions before More.
- No catalogue-card silhouette may dominate the first viewport.
```

These are testable. "Make it flagship" is not.

### 31.4 The cold critic

The same agent must not research → spec → implement → test → evaluate its own visual work. That creates confirmation bias. The visual reviewer is a **cold critic** that receives only `reference screenshots + resulting screenshots + user goal` — not commit messages, not implementation explanations, not "all requirements completed."

It answers only: what looks weaker, what feels templated, what visually dominates incorrectly, where density differs, where crop/art direction fails, what a senior designer would reject immediately. Use an independent reviewer when available and permitted, and rework material findings. Report the review actually performed.

### 31.5 Definition of done — visual claims need visual evidence

Engineering-ready is not visually done when the requested outcome includes visual acceptance. For source-led upgrades, the completion target is the implemented mechanics and the evidence actually needed to support the reported claims; do not create screenshot sets, side-by-sides, visual review rounds, or campaign artifacts unless visual work is requested or necessary to substantiate a specific claim.

```text
TypeScript 0 errors + tests pass + tokens compliant + no banned patterns
  = engineering-ready for visual review. NOT completion.

When visual completion is requested or necessary to substantiate a claim, it requires:
  - a native artifact (screenshot). No screenshot = not visually reviewed.
  - a side-by-side at equal scale vs the benchmark. No side-by-side = not reference-validated.
  - an iteration when review identifies a material visual defect.
  - human acceptance only when the user explicitly requests it; do not imply it occurred otherwise.
```

When native visual validation is needed for the requested outcome but unavailable or restricted (§19), report `IMPLEMENTED — NATIVE DEVICE VALIDATION PENDING` and identify the missing evidence. Do not claim a native visual review or reference match without the corresponding observation. Do not require human sign-off unless requested.

### 31.6 Generalize only after one screen proves the pattern

Validate a visual grammar on a representative screen before propagating it broadly. Screen-local compensation remains allowed when a screen has a genuinely different information hierarchy (§4). Do not represent unavailable visual validation or human sign-off as completed.

### 31.7 Enforcement

When visual work is in scope and relevant, run the repository's `frontend` visual release gate (`npm run check:visual-gates`). A TypeScript pass cannot establish visual quality (§4, §29); visual gates are not a default requirement for source-led mechanic changes.

---

## 37. LIVE-SIGNS CONVERGENCE — FUNCTIONAL TRUTH AS THE OBJECTIVE

Use this functional workflow when relevant and permitted. Visual and live checks are scoped to the requested change and user constraints; report pending evidence rather than claiming it was verified.

### 37.1 The implementation unit for functional truth is one surface's full data path

The Visual Flagship Convergence Loop (§31) governs how the app *looks*. It exposed the failure mode of department-wide mass visual commits: large diffs, impressive commit messages, no proportional visual jump.

The same failure mode exists on the **functional** axis and is more dangerous because it is invisible. A 40-screen visual pass can look impressive in a commit log while every screen still renders mock data, every mutation stays local, every trust badge is asserted by the frontend, and every coupled surface desyncs. The app "works" in TypeScript and "looks flagship" in a screenshot, but it is a prototype with flagship makeup — not a product.

The commits that actually moved ThryftVerse from prototype to product were not the mass visual waves. They were focused, end-to-end functional closures: live-endpoint bug fixes (`46a17968`), real-data seeding + honest error (`0afcdf6a`), cross-surface propagation (`0d2fb8b2`), transaction/race/auth/leak hardening (`c113dd1b`), backend-row-evidenced trust (`84e289f7`), idempotent unknown-outcome UI (`211b5f7e`), backend↔frontend integration (`d0697208`, `d993d364`, `e5f60987`, `c88599e2`), and fabrication removal (`5debc0ce`).

**Live signs come from end-to-end closure of one functional surface, not from mass visual passes.** The implementation unit for functional truth is one surface's full data path (DB → API → serializer → hook → state → UI → and back), not one department.

### 37.2 The live-signs test (replace "it works")

"It works" and "TypeScript passes" are not live signs. Translate vague functional claims into observable live-signs outcomes:

```text
- A real GET /endpoint returns real rows that the UI renders (not mock, not hardcoded).
- A mutation POST/PATCH persists to the DB and is reflected on every surface that shows that entity.
- A 401 on a protected route expires the session and redirects to auth — no stale state.
- An unknown-outcome (network drop after send) shows "Check result" + safe retry with the same idempotency key, never a fake success.
- A trust badge renders only when a backend row evidences it. Fail-closed: null = no render.
- A race that could double-sell / double-create / double-charge is closed by a transaction with FOR UPDATE.
- A setTimeout / setInterval / subscription is cleaned up on unmount — no leak.
- A listing paused by an auction/co-own stays paused everywhere; sold by an auction win is sold everywhere.
```

These are testable against the live backend. "It works" is not.

### 37.3 The loop

```
For one functional surface:
  1. TRACE       → map DB → API → serializer → hook → state → UI (and back)
  2. WIRE        → connect UI to the real endpoint; no production mock fallback
  3. SERVE       → ensure the backend returns real data (migration / endpoint / seed)
  4. VERIFY LIVE → hit the live endpoint; confirm real rows render; not just TypeScript
  5. PROPAGATE   → every coupled surface reflects the mutation; re-fetch on focus
  6. STATE-COVER → loading / empty / error / offline / partial / unknown-outcome — all honest
  7. HARDEN      → transactions, idempotency, races, auth, privacy, resource cleanup
  8. CRITIQUE    → cold critic: "does this surface lie? fabricate? desync? leak? race?"
  9. SIGN OFF    → live endpoint verified + no fabrication + propagation confirmed + states honest
```

A functional surface is not done until step 9. See the workflow file for the full per-step detail.

### 37.4 The live endpoint is the source of truth, not TypeScript

TypeScript passing is not sufficient proof of live integration. Exercise the relevant endpoint and confirm real rows render when authorized and available. Do not start services or mutate data when the user restricts them; report missing live evidence.

Record the live verification:
```text
GET /listings        → 12 rich listings with images + dimensions
POST /auctions/:id/buy-now → creates order + returns orderId
GET /co-own/assets/:id     → custodyCoverageGbp=5000
```

When the backend cannot be run live, mark `IMPLEMENTED — LIVE ENDPOINT VALIDATION PENDING` and list the endpoints awaiting verification. Do not claim `COMPLETE — TARGET MET` without a live endpoint check.

### 37.5 Fail-closed trust — no badge without a backend row

Every trust signal (verified tier, safeguarded status, custody coverage, appraisal value, escrow ETA, rights TBC) must be **evidenced by a backend row**, not asserted by the frontend. Fail-closed policy throughout:

- null means no render
- no badge without a tier
- no TBC without a reason
- no stale without an action
- no failure without a recovery

A badge rendered from a hardcoded value or a frontend default is a lie (§11). This is the `84e289f7` standard.

### 37.6 Cross-surface propagation — the app is one system

A real product is coherent. For every mutation on the worked surface:

- identify the **propagation surface set** — every screen that reads the mutated entity
- after a successful mutation, invalidate queries and re-fetch (`refreshListings()`, query invalidation, store update)
- replace `useEffect` data loading with `useFocusEffect` on screens that must re-fetch on focus
- backend mutations that affect other entities must update those entities in the same transaction (auction creation pauses the listing; auction win marks the listing sold; co-own trade closing sets `is_open = FALSE` when units reach 0)

A listing edited on one screen that doesn't update on another until a 55-second polling cycle is a prototype, not a product.

### 37.7 Unknown-outcome is a state, not a success

When a mutation request is sent and the network drops before the response, the outcome is **ambiguous** — not an error, not a success. Never show a success state for an ambiguous outcome (that is a fabricated success, §11). Show a distinct unknown-outcome treatment: warning color, "Check result" action, hint that retry is safe via the idempotency key. The backend must support idempotent replay on every money/creation mutation.

### 37.8 Hardening is part of the deliverable

For the worked surface:

- **Transactions + `FOR UPDATE`** on any read-then-write mutation (ownership check → insert → status change). A race between check and write is a double-sell/double-create bug.
- **Idempotency keys** on every money/creation mutation; replay returns the original result, never a duplicate.
- **Auth:** public routes in `isPublicRoute`; protected routes reject unauthenticated; 401 on refresh failure → logout → redirect.
- **Privacy:** cross-user → 403; unauthenticated → 401; aggregate projections never leak user IDs, entry prices, or P&L. Add a privacy projection test for any new entity exposing holdings/bids.
- **Resource cleanup:** every timer/subscription tracked in a ref and cleared on unmount.
- **Realtime ordering:** every event carries `seq` + `v`; `/realtime/seq` lets reconnects detect gaps.

### 37.9 The cold critic (functional)

The same agent must not wire → verify → approve its own functional work. The functional reviewer receives only `data-path trace + live endpoint responses + state matrix + propagation surface set` — not commit messages, not "TypeScript passes." It asks: does any surface render mock data in production? does any mutation fail to propagate? does any badge lack a backend row? does any money mutation lack idempotency/transaction guard? does any state fabricate success? does any route leak data? does any timer leak? would a live hit expose a 500 that TypeScript hid?

### 37.10 Definition of done — live signs

```text
TypeScript 0 errors + tests pass = engineering-ready. NOT functional completion.

Functional completion requires:
  - UI renders real data from a live endpoint (not mock, not hardcoded).
  - when the task requires live integration proof and the backend is available and authorized, the live endpoint has been hit and returns expected rows (recorded); otherwise identify the evidence still pending without substituting mock data or claiming live verification.
  - every mutation propagates to its full surface set.
  - the full state matrix is honest, including unknown-outcome.
  - every trust signal is evidenced by a backend row (fail-closed).
  - money/creation mutations are transactional + idempotent.
  - auth + privacy projections are correct (with a test for new entities).
  - no timer/subscription leak.
  - live-endpoint cold-critic pass when live verification is in scope and available.
```

### 37.11 Two loops, one completion

Apply the visual (§31) and functional (§37) loops when relevant to the requested surface, necessary to support the claim, and permitted. Source-led work may complete on substantial coherent mechanics, raw APK/reference evidence, production edits, and existing targeted checks without screenshot or campaign artifacts. Preserve live backend truth, fail-closed security and trust rules, honest unknown outcomes, and report any live or visual evidence that remains pending. Do not require either loop for unrelated tasks or claim evidence that was not obtained.

### 37.12 Priority order

Work functional surfaces where the code proves the largest truth gap — surfaces that look done but are not live:

```
1. Money surfaces (checkout, wallet, payouts, buy-now, auction settlement) — fabrication here is most damaging.
2. Trust surfaces (co-own dossier, buyer protection, seller verification, KYC) — badges without backend rows are lies.
3. Discovery / feed surfaces — must render real data, not mock catalogues.
4. Creator surfaces — publish/edit must persist; analytics must be real.
5. Cross-surface propagation hotspots — anywhere a mutation desyncs another surface.
6. Remaining CRUD / utility surfaces.
```

## Historical implementation and research ledgers

The dated §§33–36 and §§38–44 research and implementation ledgers are preserved in [docs/reference/agent-charter-historical-2026.md](docs/reference/agent-charter-historical-2026.md). They are historical context; consult only relevant sections and verify claims against current code and evidence.

---

## 38. BUILD & VERIFICATION COMMANDS

### Backend API (`backend/api/`)

```bash
# Typecheck (PowerShell — npx is blocked by execution policy)
node node_modules/typescript/bin/tsc --noEmit

# Run tests
node node_modules/vitest/vitest.mjs run --dir src
```

### Frontend (`frontend/`)

```bash
# Typecheck
node node_modules/typescript/bin/tsc --noEmit

# Run tests
npm test

# CI gate checks
npm run check:ssl-pins          # SSL pin validation (placeholder hash guard)
npm run check:residue           # Production residue check
npm run check:bundle-size       # Bundle size budget
npm run check:visual-gates      # Visual release gates
npm run check:animated-scroll   # Animated scroll usage
npm run lint:design-tokens      # Design token lint

# Full phase verification
npm run verify:phase
```

### SSL Pin Validation

```bash
# Non-production (warnings only, exit 0)
node scripts/validate-ssl-pins.mjs

# Production mode (fails on placeholder hashes, exit 1)
EXPO_PUBLIC_ENVIRONMENT=production EXPO_PUBLIC_SSL_PINNING_ENABLED=true node scripts/validate-ssl-pins.mjs
```

### Fastify Plugin Decomposition Pattern

Route files in `backend/api/src/routes/` follow this pattern:

```typescript
// routes/example.ts
type ExampleRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  // ... other dependencies
};

export const registerExampleRoutes = ({
  app,
  db,
}: ExampleRouteDependencies) => {
  app.get('/example', async (request, reply) => { ... });
};
```

In `index.ts`, import and register:
```typescript
import { registerExampleRoutes } from './routes/example.js';
// ...
registerExampleRoutes({ app, db });
```
