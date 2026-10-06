# W29-G — @thryft/tokens as a real workspace package

W27-C shipped tokens/tokens.json + scripts/tokens/compile.mjs generating
web globals.css regions + frontend/src/theme/coreTokens.generated.ts.
Promote it to a published-style workspace package WITHOUT breaking builds:

- Create packages/tokens/ with package.json name @thryft/tokens, version,
  exports: ./tokens.json + ./dist compiled outputs + ./bin/compile.mjs.
- Move (not copy) tokens/tokens.json + scripts/tokens/compile.mjs into the
  package; keep generated outputs at their existing paths (consumers must
  not change imports — generated files stay where they are).
- Update package.json workspaces/root scripts: `tokens:compile`,
  `tokens:check` (the --check drift gate), CI job path.
- Update CI workflow + any scripts referencing the old paths.
- Check web/ and frontend/ package managers (npm workspaces? standalone
  package.jsons?) — wire @thryft/tokens as a devDep only if the workspace
  layout supports it; if the repo isn't a single-workspace root, keep the
  package self-contained with relative-path invocation and document why.
- byte-identity check: run the compiler before and after the move — the two
  generated outputs must be byte-identical.

Verify: the compile --check command passes from its new location; CI yaml
valid; tsc clean in all three packages.
