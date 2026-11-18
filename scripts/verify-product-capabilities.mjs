#!/usr/bin/env node
/**
 * verify-product-capabilities.mjs — the verifier that docs/product/README.md documents and
 * `npm run product:capabilities:check` names, and that did not exist in this repository until
 * 2026-11-09 (docs/audits/2026-11-09-reference-research-report.md: "the capability register's
 * documented verifier does not exist").
 *
 * What it checks, and what it deliberately refuses to do:
 *   1. The register is structurally sound: schemaVersion, the source-audit pointer, and the
 *      assessment vocabulary it declares.
 *   2. Coverage is complete and unambiguous: every finding in the source audit appears exactly
 *      once, and no capability invents an id the audit never raised.
 *   3. Every reference the register makes resolves to something: named report files, named source
 *      entrypoints, named test files, and named npm commands that the named package actually defines.
 *      A dangling reference is a defect of the register, not of the product.
 *   4. Consistency between an assessment and the evidence the register claims for it.
 *   5. The honesty ledger: any report the register cites but cannot present must be recorded in
 *      registerIntegrity with the capabilities that cited it, and this verifier re-proves the
 *      absence from git history rather than trusting the register's own word.
 *
 * It never upgrades an assessment. File existence is not runtime proof (docs/product/README.md:15-16),
 * so a green run here means "the register is internally honest", not "the product works".
 *
 * Exit codes: 0 register passes, 1 register has hard defects, 2 the register could not be read.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const REGISTER = path.join(ROOT, 'docs/product/capabilities.json');

const HARD = [];
const SOFT = [];
const err = (msg) => HARD.push(msg);
const warn = (msg) => SOFT.push(msg);
const missingReferences = new Map();
const missingReports = new Map();

const readJson = (abs, label) => {
  try {
    return JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch (e) {
    err(`${label} could not be read: ${e.message}`);
    return null;
  }
};

const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

// The label the register uses when it cites evidence this repository does not hold.
const ABSENT_LABEL = 'report_cited_but_absent';

// Independent proof that a path was never added on any ref. If git cannot run here, the
// absence claim stays unchecked and the run says so — it never silently passes.
let gitAvailable = null;
const gitAdds = (rel) => {
  if (gitAvailable === false) return { available: false, added: false };
  try {
    const out = execSync(`git log --all --diff-filter=A --name-only --pretty=format: -- "${rel}"`, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    gitAvailable = true;
    return { available: true, added: out.trim().length > 0 };
  } catch (e) {
    gitAvailable = false;
    warn(`git history proof is unavailable here (${e.message.split('\n')[0]}); "never added at any commit" claims are not independently checked.`);
    return { available: false, added: false };
  }
};

const register = readJson(REGISTER, 'docs/product/capabilities.json');
if (!register) {
  console.error('product-capabilities: register unreadable');
  process.exit(2);
}

// ── 1. Register self-description ────────────────────────────────────────────────────────────────
if (register.schemaVersion !== 1) err(`schemaVersion must be 1, found ${JSON.stringify(register.schemaVersion)}`);

const auditRel = register.sourceAudit?.file;
if (!auditRel) {
  err('sourceAudit.file is missing');
} else if (!exists(auditRel)) {
  err(`sourceAudit.file points at a path that is not in the tree: ${auditRel}`);
}
if (!register.sourceAudit?.commit) warn('sourceAudit.commit is absent — the register cannot be tied to the audit it summarises.');

const semantics = register.assessmentSemantics;
const LABELS = new Set(Object.keys(semantics ?? {}));
if (LABELS.size === 0) {
  err('assessmentSemantics is empty: assessments could not be interpreted.');
}
for (const [label, meaning] of Object.entries(semantics ?? {})) {
  if (typeof meaning !== 'string' || meaning.trim().length < 20) err(`assessmentSemantics["${label}"] does not define its label`);
}

// ── 2. Named commands must exist in the package that is asked to run them ───────────────────────
const packageScripts = new Map();
const scriptsOf = (pkgRel) => {
  if (packageScripts.has(pkgRel)) return packageScripts.get(pkgRel);
  const json = readJson(path.join(ROOT, pkgRel, 'package.json'), `${pkgRel}/package.json`);
  const scripts = new Map(Object.entries(json?.scripts ?? {}));
  packageScripts.set(pkgRel, scripts);
  return scripts;
};
scriptsOf('.');

const commandProblems = [];
const checkKeys = new Set(Object.keys(register.checks ?? {}));
for (const [key, check] of Object.entries(register.checks ?? {})) {
  const cmd = String(check?.command ?? '');
  if (!cmd) {
    err(`checks["${key}"] declares no command`);
    continue;
  }
  const prefix = cmd.match(/npm --prefix (\S+) run ([A-Za-z0-9:._-]+)/);
  const bare = cmd.match(/^npm run ([A-Za-z0-9:._-]+)/);
  const implicitTest = cmd.match(/^npm --prefix (\S+) test\b/);
  if (prefix) {
    if (!scriptsOf(prefix[1]).has(prefix[2])) commandProblems.push(`checks["${key}"] runs "${prefix[2]}" in ${prefix[1]}, which does not define that script`);
  } else if (implicitTest) {
    if (!scriptsOf(implicitTest[1]).has('test')) commandProblems.push(`checks["${key}"] runs the implicit "test" script in ${implicitTest[1]}, which does not define one`);
  } else if (bare) {
    if (!scriptsOf('.').has(bare[1])) commandProblems.push(`checks["${key}"] runs "${bare[1]}", which the root package does not define`);
  } else {
    commandProblems.push(`checks["${key}"] command is not in a form this verifier can resolve: ${cmd}`);
  }
  for (const file of check?.testFiles ?? []) {
    if (!exists(file)) err(`checks["${key}"] names a test file that is not in the tree: ${file}`);
  }
  if (!Array.isArray(check?.testFiles) || check.testFiles.length === 0) err(`checks["${key}"] declares no testFiles`);
}
for (const msg of [...new Set(commandProblems)]) err(msg);

// The register's own governance check must resolve to something this repository can run.
const governanceScriptName =
  String(register.checks?.['capability-governance']?.command ?? '').match(/^npm run ([A-Za-z0-9:._-]+)/)?.[1]
  ?? 'product:capabilities:check';
const governanceScript = scriptsOf('.').get(governanceScriptName);
if (!governanceScript) {
  err(`checks["capability-governance"] runs "${governanceScriptName}", which package.json does not define`);
} else if (!/verify-product-capabilities/.test(governanceScript)) {
  err(`"${governanceScriptName}" does not name this verifier: ${governanceScript}`);
} else if (!exists('scripts/verify-product-capabilities.mjs')) {
  err('this verifier is the register guard and it is not in the tree');
}

// ── 3. Coverage against the source audit ────────────────────────────────────────────────────────
const audit = auditRel && exists(auditRel) ? readJson(path.join(ROOT, auditRel), auditRel) : null;
const auditIds = new Set(
  (audit?.findings ?? audit?.results ?? [])
    .map((f) => f?.id)
    .filter((id) => typeof id === 'string'),
);

const caps = Array.isArray(register.capabilities) ? register.capabilities : null;
if (!caps) {
  err('capabilities[] is missing');
  process.exit(1);
}

const seen = new Map();
for (const cap of caps) {
  const id = String(cap?.id ?? '');
  if (!id) { err('a capability has no id'); continue; }
  if (seen.has(id)) err(`capability id appears more than once: ${id}`);
  seen.set(id, cap);
  if (!/^[A-Z][A-Z0-9]*-\d+$/.test(id)) err(`${id}: id does not follow the REGISTER-N pattern used by the audit`);
  if (auditIds.size > 0 && !auditIds.has(id)) err(`${id}: not a finding in ${auditRel} — the register invents findings`);
}
if (auditIds.size > 0) {
  for (const id of auditIds) if (!seen.has(id)) err(`${id}: present in the source audit but missing from the register`);
}

// ── 4. Per-capability structure and reference resolution ────────────────────────────────────────
const PRIORITIES = new Set(['P0', 'P1', 'P2', 'P3']);
// semanticChecks are references into checks{}, not paths; they are resolved in that section.
const LISTS = ['assessmentReports', 'nativeEntrypoints', 'browserEntrypoints', 'canonicalContracts', 'backendHandlers', 'backendRoutes'];
const referencedFiles = new Map();
const tally = new Map();
const unsupported = [];
let dangling = 0;

for (const cap of caps) {
  const id = String(cap?.id ?? '<no id>');
  if (!cap || typeof cap !== 'object') continue;

  if (!LABELS.has(cap.assessment)) err(`${id}: assessment "${cap.assessment}" is not in assessmentSemantics`);
  tally.set(cap.assessment, (tally.get(cap.assessment) ?? 0) + 1);

  if (!PRIORITIES.has(cap.priority)) err(`${id}: priority "${cap.priority}" is not P0-P3`);
  if (typeof cap.title !== 'string' || cap.title.trim().length < 4) err(`${id}: title missing`);
  if (typeof cap.domain !== 'string' || cap.domain.trim().length < 2) err(`${id}: domain missing`);

  for (const field of LISTS) {
    if (!Array.isArray(cap[field])) { err(`${id}: ${field} is not an array`); continue; }
    for (const entry of cap[field]) {
      const file = typeof entry === 'string' ? entry : entry?.file;
      if (!file) { err(`${id}: ${field} contains an entry with no file`); continue; }
      referencedFiles.set(file, (referencedFiles.get(file) ?? 0) + 1);
      if (!exists(file)) {
        err(`${id}: ${field} names a file that is not in the tree: ${file}`);
        dangling += 1;
        if (field === 'assessmentReports') missingReports.set(file, (missingReports.get(file) ?? 0) + 1);
        else missingReferences.set(file, (missingReferences.get(file) ?? 0) + 1);
      }
    }
  }

  for (const check of cap.semanticChecks ?? []) {
    if (!checkKeys.has(check)) err(`${id}: semanticChecks names "${check}", which checks{} does not define`);
  }

  if (!cap.prerequisites || typeof cap.prerequisites !== 'object' || !Array.isArray(cap.prerequisites.modes) || !Array.isArray(cap.prerequisites.providers)) {
    err(`${id}: prerequisites.modes / prerequisites.providers are required, even when empty`);
  }
  if (typeof cap.runtimeLimit !== 'string' || cap.runtimeLimit.trim().length < 4) err(`${id}: runtimeLimit missing — an unbounded claim`);
  if (!cap.auditSnapshot || typeof cap.auditSnapshot !== 'object') err(`${id}: auditSnapshot missing — the register lost its link to the audit`);

  // An assessment may not claim evidence the register does not carry.
  if (cap.assessment === 'reported_implemented') {
    const reports = cap.assessmentReports ?? [];
    if (reports.length === 0) { err(`${id}: reported_implemented with no assessmentReports`); unsupported.push(id); }
    else if (!reports.some((r) => exists(typeof r === 'string' ? r : r?.file))) { err(`${id}: reported_implemented, yet every report it cites is missing from the tree`); unsupported.push(id); }
    if ((cap.semanticChecks?.length ?? 0) === 0) { err(`${id}: reported_implemented with no semanticChecks`); unsupported.push(id); }
  }
  if (cap.assessment === 'audit_snapshot_unverified' && (cap.assessmentReports?.length ?? 0) > 0) {
    warn(`${id}: labelled audit_snapshot_unverified yet names reports — relabel or remove the evidence`);
  }
  if ((cap.assessment === 'reported_partial' || cap.assessment === 'platform_scoped') && typeof cap.runtimeLimit !== 'string') {
    err(`${id}: ${cap.assessment} requires an explicit runtimeLimit`);
  }
}

// ── 5. The ledger that carries evidence this repository does not contain ───────────────────────
// A register that cites a report it does not hold is not "slightly out of date"; it is making a
// claim no reader here can check. The ledger is the only honest home for such a claim, so this
// gate checks the ledger itself and re-proves every absence from git history.
const REPORT_ASSERTING_LABELS = new Set(['reported_implemented', 'reported_partial', 'audit_corrected']);
const resolvableReports = (cap) =>
  (cap.assessmentReports ?? []).filter((entry) => exists(typeof entry === 'string' ? entry : entry?.file));

let ledger = [];
let ledgerRecords = [];
if (register.registerIntegrity) {
  ledgerRecords = register.registerIntegrity.citedReportsAbsentFromRepository ?? [];
  if (!Array.isArray(ledgerRecords)) {
    err('registerIntegrity.citedReportsAbsentFromRepository must be an array');
    ledgerRecords = [];
  }
  ledger = ledgerRecords;
  if (typeof register.registerIntegrity.absenceMethod !== 'string' || !/git log/.test(register.registerIntegrity.absenceMethod)) {
    err('registerIntegrity.absenceMethod must state how absence was proved (git log --all --diff-filter=A)');
  }
  const recheck = String(register.registerIntegrity.recheckCommand ?? '');
  const recheckPath = recheck.replace(/^node\s+/, '');
  if (!recheckPath || !exists(recheckPath)) err(`registerIntegrity.recheckCommand "${recheck}" does not name a script in the tree`);
}

const ledgerById = new Map();
const ledgerFiles = new Set();
for (const row of ledger) {
  const file = String(row?.file ?? '');
  if (!file) { err('registerIntegrity contains a ledger row with no file'); continue; }
  if (ledgerFiles.has(file)) err(`registerIntegrity records "${file}" more than once`);
  ledgerFiles.add(file);
  const ids = Array.isArray(row?.citedBy) ? row.citedBy : [];
  if (row?.citations !== ids.length) err(`${file}: ledger citations (${row?.citations}) does not match its citedBy list (${ids.length})`);
  if (ids.length === 0) err(`${file}: ledger row claims no capability cited it — it is not a ledger entry, it is noise`);
  for (const id of ids) {
    if (!seen.has(id)) err(`${file}: ledger names capability "${id}" that this register does not contain`);
    if (!ledgerById.has(id)) ledgerById.set(id, []);
    ledgerById.get(id).push(file);
  }
  // Re-prove the claim instead of trusting it.
  const present = exists(file);
  if (present) {
    err(`${file}: ledger records it as absent, but the working tree holds it — the ledger is stale`);
    continue;
  }
  const proof = gitAdds(file);
  if (proof.available && proof.added) {
    err(`${file}: ledger records "never added at any commit", but git history contains a commit that added it`);
  }
}

for (const cap of caps) {
  const id = String(cap?.id ?? '');
  if (REPORT_ASSERTING_LABELS.has(cap.assessment) && resolvableReports(cap).length === 0) {
    err(`${id}: assessment "${cap.assessment}" claims an implementation report exists, and none of its citations resolve`);
  }
  if (cap.assessment === ABSENT_LABEL) {
    if (!ledgerById.has(id)) err(`${id}: labelled ${ABSENT_LABEL} with no ledger entry naming the report it cites`);
    if (resolvableReports(cap).length > 0) err(`${id}: labelled ${ABSENT_LABEL} yet it cites a report that resolves — relabel it`);
  } else if (ledgerById.has(id) && resolvableReports(cap).length === 0) {
    err(`${id}: the ledger names a report this capability cited and cannot present, yet the assessment still claims a report`);
  }
  for (const entry of cap.assessmentReports ?? []) {
    const file = typeof entry === 'string' ? entry : entry?.file;
    if (file && !exists(file) && !ledgerFiles.has(file)) {
      err(`${id}: ${file} is cited, absent, and not recorded in registerIntegrity — the claim is hidden, not managed`);
    }
  }
}

const removedClaimList = Array.isArray(register.registerIntegrity?.removedClaims) ? register.registerIntegrity.removedClaims : [];
if (register.registerIntegrity && !Array.isArray(register.registerIntegrity.removedClaims)) {
  err('registerIntegrity.removedClaims must be an array, even when empty');
}
for (const claim of removedClaimList) {
  const id = String(claim?.capability ?? '');
  const field = String(claim?.field ?? '');
  const file = String(claim?.file ?? '');
  if (!seen.has(id)) err(`registerIntegrity.removedClaims names capability "${id}" that this register does not contain`);
  if (!LISTS.includes(field)) err(`registerIntegrity.removedClaims names field "${field}", which is not a register reference field`);
  if (!file) { err('registerIntegrity.removedClaims contains an entry with no file'); continue; }
  if (exists(file)) warn(`registerIntegrity removed the claim "${id}.${field} -> ${file}", but that file is now present and the claim could be restored honestly`);
}

const absentLabelled = caps.filter((cap) => cap.assessment === ABSENT_LABEL).length;
if (absentLabelled > 0 && ledger.length === 0) err(`${absentLabelled} capabilities are labelled ${ABSENT_LABEL} but registerIntegrity carries no ledger`);

// ── 6. Report ───────────────────────────────────────────────────────────────────────────────────
const counts = [...tally.entries()].sort((a, b) => b[1] - a[1]);
console.log(`product-capabilities: register schemaVersion ${register.schemaVersion}, ${caps.length} capabilities, ${checkKeys.size} named checks`);
if (auditIds.size > 0) console.log(`  source audit: ${auditIds.size} findings, covered by this register: ${[...auditIds].filter((id) => seen.has(id)).length}`);
console.log('  assessments:');
for (const [label, n] of counts) console.log(`    ${label.padEnd(28)} ${n}${LABELS.has(label) ? '' : '   <undeclared label>'}`);
for (const label of LABELS) if (!tally.has(label)) warn(`assessmentSemantics declares "${label}" but no capability uses it`);
console.log(`  distinct files the register points at: ${referencedFiles.size}, dangling: ${dangling}`);
console.log(`  capabilities labelled ${ABSENT_LABEL}: ${absentLabelled} · reports recorded in registerIntegrity: ${ledger.length}${gitAvailable === false ? ' (absence not independently checked: git unavailable)' : ''}`);
if (ledger.length > 0) {
  const covered = new Set(ledger.flatMap((row) => row.citedBy ?? []));
  console.log(`  ledger coverage: ${covered.size} capabilities rest on a report this repository has never held`);
}
if (missingReports.size > 0) {
  console.log(`  evidence reports the register names but the tree does not hold (${missingReports.size} distinct, cited by ${[...missingReports.values()].reduce((a, b) => a + b, 0)} capability references):`);
  for (const [file, n] of [...missingReports.entries()].sort((a, b) => b[1] - a[1])) console.log(`    ${String(n).padStart(3)}× ${file}`);
}
if (missingReferences.size > 0) {
  console.log(`  source references the register names but the tree does not hold (${missingReferences.size} distinct):`);
  for (const [file, n] of [...missingReferences.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`    ${String(n).padStart(3)}× ${file}`);
}

const uniqueHard = [...new Set(HARD)];
for (const msg of uniqueHard) console.log(`  ✗ ${msg}`);
for (const msg of [...new Set(SOFT)]) console.log(`  ⚠ ${msg}`);

if (uniqueHard.length > 0) {
  console.log(`✗ product-capabilities: ${uniqueHard.length} register defect(s), ${[...new Set(SOFT)].length} advisory note(s).`);
  console.log('  No assessment was upgraded or downgraded by this run: file existence is not runtime proof (docs/product/README.md).');
  process.exit(1);
}
console.log(`✓ product-capabilities: register is internally consistent; ${[...new Set(SOFT)].length} advisory note(s).`);
console.log('  This says nothing about runtime, providers, or visual behaviour — see docs/product/README.md "Evidence boundaries".');
