/**
 * check:eas-workflow — does .eas/workflows/*.yml describe a pipeline EAS can
 * actually run?
 *
 * Why this gate exists. The repository's release pipeline was 379 lines of
 * plausible CI that could not run: jobs sat at the top level of the file with
 * no `jobs:` key, `on.push.branches` mapped a branch name to a list of job
 * names (the documented shape is a list of branch patterns, and per-job `if:`
 * is how a chain is selected), `type: run` with `params.command` was used for
 * four jobs (custom jobs have no `type` and run `steps:`), a top-level
 * `env_vars:` block interpolated `${{ vars.* }}` (there is no `vars` context —
 * the contexts are github, inputs, needs, after, steps, metadata, workflow,
 * env), every job listed `secrets:` (a job has no such key; secrets reach a job
 * through the EAS environment its `environment` resolves to), `timeout:` appeared
 * on every job (not in the job schema), update jobs passed `platform: both`
 * (the documented values are android | ios | all), the OTA update for the
 * staging chain published to a `preview` channel while the `preview` build
 * profile feeds the `staging` channel, submit jobs passed `platform`/`track`
 * instead of the required `build_id`, and a completion hook read invented
 * `$EAS_WORKFLOW_*` shell variables.
 *
 * Each of those is checked here so the file cannot drift back. The rules come
 * from the EAS Workflows syntax and pre-packaged-jobs reference (October 2026):
 *   https://docs.expo.dev/eas/workflows/syntax.md
 *   https://docs.expo.dev/eas/workflows/pre-packaged-jobs.md
 * Nothing here is a style preference: every rule names something the documented
 * schema either requires or does not contain.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Top-level keys the workflow syntax defines. Anything else is not read. */
export const DOCUMENTED_TOP_LEVEL = new Set(['name', 'run_name', 'on', 'jobs', 'defaults', 'concurrency']);

/** Keys a job may carry (`params` belongs to pre-packaged jobs, `steps` to custom and build jobs). */
export const DOCUMENTED_JOB_KEYS = new Set([
  'name', 'id', 'if', 'needs', 'after', 'type', 'params', 'steps', 'env', 'environment',
  'outputs', 'image', 'runs_on', 'hooks', 'defaults', 'timeout-minutes',
]);

/** The pre-packaged job types, from the reference's job list. */
export const PREPACKAGED_JOB_TYPES = new Set([
  'build', 'submit', 'testflight', 'update', 'update-rollout', 'deploy', 'fingerprint',
  'get-build', 'repack', 'branch-delete', 'maestro', 'maestro-cloud', 'slack',
  'github-comment', 'apple-device-registration-request', 'require-approval', 'doc',
]);

/** Parameters per pre-packaged job type. A parameter outside this list is a guess. */
export const JOB_PARAMS = {
  build: ['platform', 'profile', 'message', 'refresh_ad_hoc_provisioning_profile'],
  submit: ['build_id', 'profile', 'groups'],
  testflight: ['build_id', 'asc_build_id', 'target', 'release_notes', 'groups', 'changelog', 'wait_processing_timeout_seconds'],
  update: ['message', 'platform', 'branch', 'channel', 'rollout_percentage', 'private_key_path', 'upload_sentry_sourcemaps'],
  'update-rollout': ['branch', 'channel', 'rollout_percentage'],
  deploy: ['platform', 'channel', 'author'],
  fingerprint: ['platform', 'profile'],
  'get-build': ['build_id', 'fingerprint_hash', 'platform'],
  repack: ['build_id'],
  'branch-delete': ['branch_name'],
  maestro: ['build_id', 'flow_path', 'env'],
  'maestro-cloud': ['build_id', 'maestro_project_id', 'flows', 'maestro_version'],
  slack: ['webhook_url', 'message', 'payload'],
  'github-comment': ['message', 'payload'],
  'apple-device-registration-request': ['device_udids'],
  'require-approval': [],
  doc: ['path'],
};

/** Interpolation contexts the documentation defines. `vars` and `secrets` are GitHub Actions, not EAS. */
export const KNOWN_CONTEXTS = new Set([
  'github', 'app_store_connect', 'inputs', 'needs', 'after', 'steps', 'metadata', 'workflow', 'env', 'app', 'account',
]);

const JOB_ID_PATTERN = /^[A-Za-z0-9_]+$/;
const INTERPOLATION = /\$\{\{\s*([A-Za-z_][A-Za-z0-9_]*)/g;

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * `on.push.branches` / `on.pull_request.branches` are lists of branch patterns.
 * A mapping from a branch name to a list of job names is the shape a GitHub
 * Actions reader would write, and it is not what EAS reads: the chain a run
 * executes is decided by each job's `if:`.
 */
function inspectTriggers(on) {
  const problems = [];
  if (!isPlainObject(on)) {
    return ['on: is missing or not a mapping, so nothing describes when this pipeline runs.'];
  }
  for (const trigger of ['push', 'pull_request', 'ref_delete', 'schedule', 'workflow_dispatch', 'app_store_connect']) {
    const value = on[trigger];
    if (value === undefined) continue;
    if (value === null || value === true) continue;
    if (!isPlainObject(value)) {
      problems.push(`on.${trigger} must be a mapping of filters (branches, tags, paths), not ${JSON.stringify(value)}.`);
      continue;
    }
    for (const filter of ['branches', 'tags', 'paths']) {
      const list = value[filter];
      if (list === undefined) continue;
      if (!Array.isArray(list) || list.some((entry) => typeof entry !== 'string')) {
        problems.push(
          `on.${trigger}.${filter} must be a list of branch/path patterns. A map of branch name to job ids is the ` +
            'GitHub Actions shape; EAS selects which jobs run with jobs.<job_id>.if.',
        );
      }
    }
  }
  if (on.push === undefined && on.pull_request === undefined && on.schedule === undefined &&
      on.workflow_dispatch === undefined && on.ref_delete === undefined && on.app_store_connect === undefined) {
    problems.push('on: defines no trigger. Any workflow can be started with `eas workflow:run`, but a pipeline ' +
      'that is meant to run on a push or a pull request has to say so.');
  }
  return problems;
}

function inspectJob({ id, job, jobIds }) {
  const problems = [];
  if (!isPlainObject(job)) {
    return [`jobs.${id} is not a mapping.`];
  }
  if (!JOB_ID_PATTERN.test(id)) {
    problems.push(`jobs.${id}: a job id may contain letters, numbers and underscores only.`);
  }
  for (const key of Object.keys(job)) {
    if (!DOCUMENTED_JOB_KEYS.has(key)) {
      const why =
        key === 'secrets'
          ? 'a job has no `secrets` list; secrets reach a job through the EAS environment its `environment` resolves to'
          : key === 'env_vars'
            ? 'there is no `env_vars` key; a job sets variables with `env`, and build jobs take them from the eas.json profile'
            : key === 'timeout'
              ? '`timeout` is not part of the job schema'
              : 'not part of the job schema';
      problems.push(`jobs.${id}.${key}: ${why}.`);
    }
  }

  const type = job.type;
  if (type !== undefined && !PREPACKAGED_JOB_TYPES.has(type)) {
    const how =
      type === 'run'
          ? 'a job that runs shell commands is a custom job: no `type`, and a `steps:` list (start it with `uses: eas/checkout`)'
          : `not a pre-packaged job type (${[...PREPACKAGED_JOB_TYPES].join(', ')})`;
    problems.push(`jobs.${id}.type: "${type}" ${how}.`);
  }
  if (type === undefined && !Array.isArray(job.steps)) {
    problems.push(`jobs.${id} has neither a pre-packaged \`type\` nor \`steps\`, so it runs nothing.`);
  }
  if (Array.isArray(job.steps) && job.steps.some((step) => !isPlainObject(step))) {
    problems.push(`jobs.${id}.steps must be a list of steps.`);
  }

  if (isPlainObject(job.params)) {
    const allowed = type !== undefined ? (JOB_PARAMS[type] ?? []) : [];
    for (const key of Object.keys(job.params)) {
      if (!allowed.includes(key)) {
        problems.push(
          `jobs.${id}.params.${key}: ${type ? `"${type}" jobs do not take a ${key} parameter` : 'only pre-packaged jobs take params'}. ` +
            (key === 'command'
              ? 'A command belongs in a custom job step.'
              : key === 'track'
                ? 'The Play track belongs in the submit profile in eas.json.'
                : key === 'platform' && type === 'submit'
                  ? 'A submit job names a build with build_id; the platform follows from that build.'
                  : 'Remove it or express it where the schema reads it.'),
        );
      }
    }
    if (type === 'submit' && !job.params.build_id && !job.params.asc_build_id) {
      problems.push(
        `jobs.${id}.params.build_id: a submit job must name the build it submits (params.build_id, or ` +
          'asc_build_id for an already-uploaded App Store Connect build).',
      );
    }
    if (type === 'update' && job.params.channel && job.params.branch) {
      problems.push(`jobs.${id}.params: provide either a branch or a channel, not both.`);
    }
    if (type === 'update' && job.params.platform && !['android', 'ios', 'all'].includes(job.params.platform)) {
      problems.push(
        `jobs.${id}.params.platform: "${job.params.platform}" is not android, ios or all. ` +
          'Omit it to publish both platforms.',
      );
    }
  }

  for (const key of ['needs', 'after']) {
    const list = job[key];
    if (list === undefined) continue;
    if (!Array.isArray(list)) {
      problems.push(`jobs.${id}.${key} must be a list of job ids.`);
      continue;
    }
    for (const target of list) {
      if (!jobIds.has(target)) {
        problems.push(`jobs.${id}.${key} references "${target}", which is not a job in this file.`);
      }
    }
  }

  // An interpolation naming a job output is only readable if that job is in the
  // current job's `needs` list.
  const jobText = JSON.stringify(job);
  for (const match of jobText.matchAll(/\$\{\{\s*needs\.([A-Za-z0-9_]+)\.outputs/g)) {
    const referenced = match[1];
    if (!Array.isArray(job.needs) || !job.needs.includes(referenced)) {
      problems.push(
        `jobs.${id} interpolates needs.${referenced}.outputs without listing "${referenced}" in its needs.`,
      );
    }
  }

  for (const match of jobText.matchAll(INTERPOLATION)) {
    const context = match[1];
    if (!KNOWN_CONTEXTS.has(context)) {
      const why =
        context === 'vars'
          ? 'EAS has no `vars` context; non-secret values belong in the eas.json profile env, an EAS environment variable read through env., or a literal value in the job env'
          : context === 'secrets'
            ? 'EAS has no `secrets` context; a secret is an EAS environment variable for the job environment, read through env.'
            : `is not a documented context (${[...KNOWN_CONTEXTS].join(', ')})`;
      problems.push(`jobs.${id} interpolates \${{ ${context}... }}: ${why}.`);
    }
  }

  // Shell variables the runner does not set. The documented worker variables are
  // EAS_BUILD_ID, EAS_BUILD_PROJECT_ID and CI; anything named for the workflow
  // itself has to come from an interpolation context instead.
  for (const match of jobText.matchAll(/\$\{?([A-Z][A-Z0-9_]*)\}?/g)) {
    const name = match[1];
    if (/^EAS_WORKFLOW_/.test(name)) {
      problems.push(
        `jobs.${id} reads $${name}, which the EAS worker does not set. Branch and commit come from the github ` +
          'context (github.ref_name, github.commit_message).',
      );
    }
  }

  return problems;
}

/**
 * The OTA channels a pipeline publishes to must be channels a build profile
 * actually points at, or the update reaches no install of the app.
 */
function inspectChannels({ workflow, easConfig }) {
  const problems = [];
  const profileChannels = new Set(
    Object.values(easConfig?.build?.profiles ?? {})
      .map((profile) => profile?.channel)
      .filter((channel) => typeof channel === 'string'),
  );
  if (profileChannels.size === 0) return problems;
  const jobs = workflow?.jobs ?? {};
  for (const [id, job] of Object.entries(jobs)) {
    if (!isPlainObject(job) || job.type !== 'update') continue;
    const channel = job.params?.channel;
    if (typeof channel !== 'string') continue;
    if (!profileChannels.has(channel)) {
      problems.push(
        `jobs.${id} publishes to the "${channel}" channel, which no build profile in eas.json points at ` +
        `(${[...profileChannels].sort().join(', ')}). An update on an unpointed channel reaches no build.`,
      );
    }
  }
  return problems;
}

export function inspectEasWorkflow({ text, easConfig = {} }) {
  let parsed;
  try {
    parsed = load(text);
  } catch (err) {
    return [`the workflow file is not valid YAML: ${err.message}`];
  }
  if (!isPlainObject(parsed)) {
    return ['the workflow file is not a mapping.'];
  }

  const problems = [];
  for (const key of Object.keys(parsed)) {
    if (!DOCUMENTED_TOP_LEVEL.has(key)) {
      problems.push(
        `${key}: not a top-level workflow key. ` +
          (key === 'on_complete'
            ? 'There is no workflow-level completion hook; a job that watches others uses `after`.'
            : 'The documented keys are name, run_name, on, jobs, defaults and concurrency.'),
      );
    }
  }
  if (!isPlainObject(parsed.jobs)) {
    problems.push(
      'jobs: is missing. Every job in this file is at the top level, which is not a workflow EAS can read — ' +
        'jobs live under a `jobs:` mapping, each with its own id.',
    );
    return problems;
  }

  problems.push(...inspectTriggers(parsed.on));

  const jobIds = new Set(Object.keys(parsed.jobs));
  for (const [id, job] of Object.entries(parsed.jobs)) {
    problems.push(...inspectJob({ id, job, jobIds }));
  }
  problems.push(...inspectChannels({ workflow: parsed, easConfig }));

  return problems;
}

function main() {
  const workflowsDir = join(ROOT, '.eas', 'workflows');
  if (!existsSync(workflowsDir)) {
    console.error(`✗ eas-workflow: ${relative(ROOT, workflowsDir)} does not exist.`);
    process.exit(1);
  }
  const files = readdirSync(workflowsDir).filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'));
  if (files.length === 0) {
    console.error('✗ eas-workflow: no workflow files found.');
    process.exit(1);
  }
  let easConfig = {};
  try {
    easConfig = JSON.parse(readFileSync(join(ROOT, 'eas.json'), 'utf8'));
  } catch {
    // eas.json is gated by check:release-config; here it only informs the
    // channel cross-check, and a missing profile list skips that check.
  }

  const problems = [];
  for (const file of files) {
    const text = readFileSync(join(workflowsDir, file), 'utf8');
    for (const problem of inspectEasWorkflow({ text, easConfig })) {
      problems.push(`${file}: ${problem}`);
    }
  }

  if (problems.length > 0) {
    console.error(`✗ eas-workflow: ${problems.length} problem(s) — the pipeline would not run as written.`);
    for (const problem of problems) console.error(`  ${problem}`);
    process.exit(1);
  }
  console.log(`✓ eas-workflow: ${files.length} workflow file(s) describe a pipeline EAS can run.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
