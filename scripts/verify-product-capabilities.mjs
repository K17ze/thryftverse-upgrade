#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = path.join(root, 'docs/product/capabilities.json');
const auditPath = path.join(root, 'docs/audits/2026-10-29-feature-parity/findings.json');
const errors = [];
const exists = (relative) => fs.existsSync(path.resolve(root, relative));
const readJson = (relative) => JSON.parse(fs.readFileSync(path.resolve(root, relative), 'utf8'));

function safeRepoPath(relative, context) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative)) {
    errors.push(`${context}: expected a repository-relative path`);
    return null;
  }
  const absolute = path.resolve(root, relative);
  if (absolute !== root && !absolute.startsWith(`${root}${path.sep}`)) {
    errors.push(`${context}: path escapes the repository: ${relative}`);
    return null;
  }
  if (!fs.existsSync(absolute)) errors.push(`${context}: referenced path is missing: ${relative}`);
  return absolute;
}

function testDialect(source) {
  if (/\bfrom\s+['"]vitest['"]|\brequire\(['"]vitest['"]\)/.test(source)) return 'vitest';
  if (/\bfrom\s+['"]node:test['"]|\brequire\(['"]node:test['"]\)/.test(source)) return 'node:test';
  return null;
}

function runnerDialect(command, packageScript) {
  const resolved = `${command}\n${packageScript ?? ''}`;
  if (/\bvitest\b/.test(resolved)) return 'vitest';
  if (/--test\b|run-unit-tests\.mjs/.test(resolved)) return 'node:test';
  return null;
}

function verifyCommand(check, capabilityId) {
  const context = `${capabilityId}/${check.id}`;
  if (typeof check.command !== 'string' || !check.command.trim()) {
    errors.push(`${context}: semantic test command is missing`);
    return;
  }

  const workspaceRun = check.command.match(/npm --prefix ([^ ]+) run ([^ ]+)/);
  const workspaceTest = check.command.match(/npm --prefix ([^ ]+) test(?:\s|$)/);
  const rootRun = check.command.match(/^npm run ([^ ]+)/);
  const packageMatch = workspaceRun ?? workspaceTest;
  let packageScript = null;
  if (packageMatch) {
    const workspace = packageMatch[1];
    const packagePath = `${workspace}/package.json`;
    const absolutePackage = safeRepoPath(packagePath, context);
    if (absolutePackage) {
      const pkg = JSON.parse(fs.readFileSync(absolutePackage, 'utf8'));
      const scriptName = workspaceRun ? packageMatch[2] : 'test';
      if (!pkg.scripts?.[scriptName]) errors.push(`${context}: ${packagePath} has no ${scriptName} script`);
      else packageScript = pkg.scripts[scriptName];
    }
  } else if (rootRun) {
    const pkg = readJson('package.json');
    if (!pkg.scripts?.[rootRun[1]]) errors.push(`${context}: root package.json has no ${rootRun[1]} script`);
    else packageScript = pkg.scripts[rootRun[1]];
  } else if (/^node --import tsx --test\b/.test(check.command)) {
    if (!exists('backend/api/node_modules/tsx/package.json')) errors.push(`${context}: backend/api tsx dependency is not installed`);
  } else {
    errors.push(`${context}: command must name an npm workspace script or the Node tsx test runner`);
  }

  if (!Array.isArray(check.testFiles) || check.testFiles.length === 0) {
    errors.push(`${context}: at least one semantic test file must be named`);
  } else {
    const dialect = runnerDialect(check.command, packageScript);
    for (const file of check.testFiles) {
      const absoluteFile = safeRepoPath(file, context);
      const basename = path.basename(file);
      const source = absoluteFile ? fs.readFileSync(absoluteFile, 'utf8') : '';
      const fileDialect = testDialect(source);
      if (dialect && fileDialect && dialect !== fileDialect) {
        errors.push(`${context}: ${dialect} runner cannot execute ${fileDialect} test file ${basename}`);
      }
      const integrationGlobCoversFile = check.command.includes('test:integration')
        && packageScript?.includes('src/integration/**/*.test.ts')
        && file.includes('/src/integration/');
      const sharedDomainGlobCoversFile = check.command.includes('parity:domain')
        && packageScript?.includes('packages/domain/*.test.cjs')
        && file.startsWith('packages/domain/')
        && file.endsWith('.test.cjs');
      const isCapabilityIndexGate = check.command.includes('product:capabilities:check') && file.endsWith('scripts/verify-product-capabilities.mjs');
      if (!check.command.includes(basename) && !packageScript?.includes(basename) && !check.command.includes('test:contracts') && !check.command.includes('test:parity') && !check.command.includes('parity:contracts') && !integrationGlobCoversFile && !sharedDomainGlobCoversFile && !isCapabilityIndexGate) {
        errors.push(`${context}: command does not name test file ${basename}`);
      }
    }
  }
}

let manifest;
let audit;
try {
  manifest = readJson('docs/product/capabilities.json');
  audit = readJson('docs/audits/2026-10-29-feature-parity/findings.json');
} catch (error) {
  console.error(`Capability verification could not read its inputs: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

if (manifest.schemaVersion !== 1) errors.push('schemaVersion must be 1');
if (manifest.sourceAudit?.commit !== audit.commit) errors.push('source audit commit does not match findings.json');
if (!Array.isArray(manifest.capabilities)) errors.push('capabilities must be an array');

const auditIds = new Set(audit.findings.map((finding) => finding.id));
const capabilityIds = new Set((manifest.capabilities ?? []).map((capability) => capability.id));
for (const id of auditIds) if (!capabilityIds.has(id)) errors.push(`audit finding is absent from the capability index: ${id}`);
for (const id of capabilityIds) if (!auditIds.has(id)) errors.push(`capability index contains an unknown audit ID: ${id}`);
if (capabilityIds.size !== (manifest.capabilities ?? []).length) errors.push('capability IDs must be unique');

const allowedAssessments = new Set([
  'reported_implemented', 'reported_partial', 'platform_scoped',
  'audit_corrected', 'documented', 'audit_snapshot_unverified',
]);

/**
 * Capabilities whose parity tier is "required on both" — identity, money,
 * ownership, orders, recovery and saved membership (CONSOLIDATION-PLAN.md §5).
 *
 * Each must name at least one shared module. An empty list is not a neutral
 * fact: it means the two clients are each free to invent the wire shape, which
 * is exactly how CO-01 shipped a typed response with the wrong identifier. The
 * other audit IDs may stay contract-free where the surface is platform
 * specialisation, but these may not.
 */
const REQUIRED_CONTRACT_IDS = new Set([
  'CO-01', 'CO-02', 'CO-03', 'CO-04', 'CO-05', 'CO-06', 'CO-07', 'CO-08',
  'PAY-05', 'SELL-01', 'SELL-02', 'COLL-01', 'COLL-02', 'SEARCH-01', 'CRE-03',
]);

let fileReferences = 0;
let routeReferences = 0;
let testCommands = 0;
for (const capability of manifest.capabilities ?? []) {
  const id = capability.id ?? '<missing-id>';
  if (!allowedAssessments.has(capability.assessment)) errors.push(`${id}: unsupported assessment ${capability.assessment}`);
  if (typeof capability.runtimeLimit !== 'string' || !capability.runtimeLimit.trim()) errors.push(`${id}: runtimeLimit must be explicit`);
  if (!Array.isArray(capability.prerequisites?.modes) || !Array.isArray(capability.prerequisites?.providers)) errors.push(`${id}: mode/provider prerequisites must be explicit arrays`);
  for (const report of capability.assessmentReports ?? []) {
    safeRepoPath(report, id);
    fileReferences += 1;
  }
  for (const field of ['nativeEntrypoints', 'browserEntrypoints', 'canonicalContracts', 'backendHandlers']) {
    if (!Array.isArray(capability[field])) errors.push(`${id}: ${field} must be an array`);
    for (const entry of capability[field] ?? []) {
      const relative = typeof entry === 'string' ? entry : entry.file;
      safeRepoPath(relative, `${id}/${field}`);
      fileReferences += 1;
    }
  }
  for (const route of capability.backendRoutes ?? []) {
    const file = safeRepoPath(route.file, `${id}/backendRoutes`);
    fileReferences += 1;
    if (!file) continue;
    const source = fs.readFileSync(file, 'utf8');
    const escapedPath = route.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const expression = new RegExp(`\\bapp\\.${route.method.toLowerCase()}\\(\\s*['\"\x60]${escapedPath}['\"\x60]`);
    if (!expression.test(source)) errors.push(`${id}: ${route.method} ${route.path} is not registered in ${route.file}`);
    routeReferences += 1;
  }
  for (const check of capability.semanticChecks ?? []) {
    if (!manifest.checks?.[check]) errors.push(`${id}: unknown semantic check ${check}`);
    else {
      verifyCommand(manifest.checks[check], id);
      testCommands += 1;
    }
  }
  if (capability.assessment === 'reported_implemented' && (!capability.assessmentReports?.length || !capability.semanticChecks?.length)) {
    errors.push(`${id}: reported_implemented needs a dated implementation report and executable semantic check`);
  }
  if (REQUIRED_CONTRACT_IDS.has(id) && (!capability.canonicalContracts || capability.canonicalContracts.length === 0)) {
    errors.push(`${id}: a required-on-both capability must declare at least one canonical contract shared by both clients`);
  }
}

for (const [id, check] of Object.entries(manifest.checks ?? {})) {
  for (const file of check.testFiles ?? []) safeRepoPath(file, `checks/${id}`);
}

if (errors.length) {
  console.error(`Product capability verification failed (${errors.length} issue${errors.length === 1 ? '' : 's'}):`);
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log(`Product capability index verified: ${capabilityIds.size} audit IDs, ${fileReferences} implementation references, ${routeReferences} registered routes, ${testCommands} linked semantic check references.`);
