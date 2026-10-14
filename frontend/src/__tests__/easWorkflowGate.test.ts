/**
 * Regression coverage for the EAS pipeline-shape gate.
 *
 * Every fixture here is a shape the repository's own release pipeline actually
 * had. The file was 379 lines of plausible CI that EAS could not run: jobs at
 * the top level with no `jobs:` key, a branch-to-job-name map under
 * `on.push.branches`, `type: run` for jobs that run commands, a top-level
 * `env_vars:` reading `${{ vars.* }}`, `secrets:` lists on every job,
 * `timeout:` on every job, `platform: both` on update jobs, submit jobs naming
 * a platform instead of a build, an update aimed at a channel no build profile
 * points at, and a completion hook reading `$EAS_WORKFLOW_STATUS`. The gate is
 * written from the EAS Workflows syntax reference (October 2026); these tests
 * are what stop the file drifting back into a shape that only looks correct.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  inspectEasWorkflow,
  PREPACKAGED_JOB_TYPES,
} from '../../scripts/check-eas-workflow.mjs';

type Problems = string[];

function problemsFor(text: string, easConfig: unknown = {}): Problems {
  return (inspectEasWorkflow as (a: { text: string; easConfig?: unknown }) => Problems)({ text, easConfig });
}

/** The shortest file that passes, so a failure below is about the defect named. */
const VALID = `
name: chain
on:
  push:
    branches:
      - main
jobs:
  typecheck:
    name: Typecheck
    steps:
      - uses: eas/checkout
      - run: npx tsc --noEmit
        working_directory: frontend
  build_android:
    needs: [typecheck]
    type: build
    params:
      platform: android
      profile: production
  submit_android:
    needs: [build_android]
    type: submit
    params:
      build_id: \${{ needs.build_android.outputs.build_id }}
      profile: production
  publish:
    needs: [submit_android]
    type: update
    params:
      channel: production
      private_key_path: "$OTA_CODE_SIGNING_PRIVATE_KEY_PATH"
  notify:
    after: [publish]
    type: slack
    params:
      webhook_url: \${{ env.SLACK_WEBHOOK_URL }}
      message: done
`;

const EAS_JSON = { build: { profiles: { production: { channel: 'production' }, preview: { channel: 'staging' } } } };

describe('eas-workflow gate — the shapes EAS does not read', () => {
  it('accepts a chain written the way the reference writes one', () => {
    expect(problemsFor(VALID, EAS_JSON)).toEqual([]);
  });

  it('names the missing jobs map', () => {
    const problems = problemsFor(`
name: chain
on:
  push:
    branches: [main]
typecheck:
  steps:
    - run: npx tsc --noEmit
submit:
  type: submit
`);
    expect(problems.some((p) => p.includes('jobs: is missing'))).toBe(true);
  });

  it('rejects a branch-to-job-name map where a list of branch patterns belongs', () => {
    const problems = problemsFor(`
name: chain
on:
  push:
    branches:
      main:
        - build_android
      develop:
        - build_preview
jobs:
  build_android:
    type: build
    params: { platform: android }
  build_preview:
    type: build
    params: { platform: android }
`);
    expect(problems.some((p) => p.includes('on.push.branches must be a list of branch/path patterns'))).toBe(true);
    expect(problems.some((p) => p.includes('jobs.<job_id>.if'))).toBe(true);
  });

  it('says that a job running commands is a custom job, not `type: run`', () => {
    const problems = problemsFor(`
name: chain
on: { push: { branches: [main] } }
jobs:
  typecheck:
    type: run
    params:
      command: npx tsc --noEmit
`);
    expect(problems.some((p) => p.includes('"run" a job that runs shell commands is a custom job'))).toBe(true);
    expect(problems.some((p) => p.includes('params.command'))).toBe(true);
  });

  it('names a job that has neither a type nor steps', () => {
    const problems = problemsFor(`
name: chain
on: { push: { branches: [main] } }
jobs:
  placeholder:
    name: Something will run here later
`);
    expect(problems.some((p) => p.includes('runs nothing'))).toBe(true);
  });

  it('rejects env_vars and the vars context, and says where those values belong', () => {
    const problems = problemsFor(`
name: chain
on: { push: { branches: [main] } }
jobs:
  build:
    type: build
    params: { platform: android }
    env_vars:
      EXPO_PUBLIC_API_BASE_URL: \${{ vars.EXPO_PUBLIC_API_BASE_URL }}
`);
    expect(problems.some((p) => p.includes('jobs.build.env_vars'))).toBe(true);
    expect(problems.some((p) => p.includes('EAS has no `vars` context'))).toBe(true);
    expect(problems.some((p) => p.includes('eas.json profile env'))).toBe(true);
  });

  it('rejects a secrets list and the secrets context', () => {
    const problems = problemsFor(`
name: chain
on: { push: { branches: [main] } }
jobs:
  build:
    type: build
    params: { platform: android }
    secrets:
      - SENTRY_AUTH_TOKEN
    env:
      TOKEN: \${{ secrets.SENTRY_AUTH_TOKEN }}
`);
    expect(problems.some((p) => p.includes('jobs.build.secrets'))).toBe(true);
    expect(problems.some((p) => p.includes('EAS has no `secrets` context'))).toBe(true);
  });

  it('rejects a timeout key on a job', () => {
    const problems = problemsFor(`
name: chain
on: { push: { branches: [main] } }
jobs:
  build:
    type: build
    params: { platform: android }
    timeout: 3600
`);
    expect(problems.some((p) => p.includes('`timeout` is not part of the job schema'))).toBe(true);
  });

  it('names the platform values an update job accepts', () => {
    const problems = problemsFor(`
name: chain
on: { push: { branches: [main] } }
jobs:
  publish:
    type: update
    params:
      platform: both
      channel: production
`, EAS_JSON);
    expect(problems.some((p) => p.includes('"both" is not android, ios or all'))).toBe(true);
  });

  it('requires a submit job to name the build, and puts the track where eas.json reads it', () => {
    const problems = problemsFor(`
name: chain
on: { push: { branches: [main] } }
jobs:
  submit_android:
    type: submit
    params:
      platform: android
      profile: production
      track: production
`);
    expect(problems.some((p) => p.includes('must name the build it submits'))).toBe(true);
    expect(problems.some((p) => p.includes('params.track'))).toBe(true);
    expect(problems.some((p) => p.includes('platform follows from that build'))).toBe(true);
  });

  it('catches a needs target that is not a job, and an output that was never requested', () => {
    const problems = problemsFor(`
name: chain
on: { push: { branches: [main] } }
jobs:
  build:
    type: build
    params: { platform: android }
  submit:
    needs: [build, approve_store]
    type: submit
    params:
      build_id: \${{ needs.build.outputs.build_id }}
  notify:
    after: [submit]
    type: slack
    params:
      webhook_url: \${{ env.SLACK_WEBHOOK_URL }}
      message: \${{ needs.build.outputs.build_id }}
`);
    expect(problems.some((p) => p.includes('references "approve_store", which is not a job'))).toBe(true);
    expect(problems.some((p) => p.includes('without listing'))).toBe(true);
  });

  it('names the github context instead of invented worker variables', () => {
    const problems = problemsFor(`
name: chain
on: { push: { branches: [main] } }
jobs:
  notify:
    steps:
      - run: echo "$EAS_WORKFLOW_STATUS on $EAS_WORKFLOW_BRANCH"
`);
    expect(problems.some((p) => p.includes('$EAS_WORKFLOW_STATUS'))).toBe(true);
    expect(problems.some((p) => p.includes('github.ref_name'))).toBe(true);
  });

  it('rejects a top-level on_complete hook and points at after', () => {
    const problems = problemsFor(`
name: chain
on: { push: { branches: [main] } }
jobs:
  build:
    type: build
    params: { platform: android }
on_complete:
  type: run
  params:
    command: echo done
`);
    expect(problems.some((p) => p.includes('on_complete: not a top-level workflow key'))).toBe(true);
    expect(problems.some((p) => p.includes('uses `after`'))).toBe(true);
  });

  it('refuses to publish an update to a channel no build profile points at', () => {
    const problems = problemsFor(
      `
name: chain
on: { push: { branches: [develop] } }
jobs:
  publish:
    type: update
    params:
      channel: preview
`,
      EAS_JSON,
    );
    expect(problems.some((p) => p.includes('publishes to the "preview" channel'))).toBe(true);
    expect(problems.some((p) => p.includes('staging'))).toBe(true);
  });

  it('reports one clear problem for a file that is not valid YAML', () => {
    const problems = problemsFor('jobs:\n  a:\n   - [unclosed');
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('not valid YAML');
  });

  it('only accepts the job types the reference defines', () => {
    expect([...PREPACKAGED_JOB_TYPES]).toEqual(
      expect.arrayContaining(['build', 'submit', 'update', 'update-rollout', 'require-approval', 'slack', 'repack']),
    );
  });
});

describe('the repository’s own release pipeline', () => {
  const text = readFileSync(resolve(__dirname, '../../.eas/workflows/build-and-deploy.yml'), 'utf8');
  const easConfig = JSON.parse(readFileSync(resolve(__dirname, '../../eas.json'), 'utf8'));

  it('describes a pipeline EAS can run', () => {
    expect(problemsFor(text, easConfig)).toEqual([]);
  });

  it('selects each chain with if: rather than with a per-branch job list', () => {
    const guarded = text.match(/if: \$\{\{ github\.(event_name|ref_name)/g) ?? [];
    expect(guarded.length).toBeGreaterThanOrEqual(11);
  });

  it('names the build each submit job submits', () => {
    expect(text).toContain('build_id: ${{ needs.build_android_production.outputs.build_id }}');
    expect(text).toContain('build_id: ${{ needs.build_ios_production.outputs.build_id }}');
  });

  it('signs every OTA update it publishes, because the app embeds the certificate', () => {
    const publishes = text.match(/type: update/g) ?? [];
    const signed = text.match(/private_key_path: "\$OTA_CODE_SIGNING_PRIVATE_KEY_PATH"/g) ?? [];
    expect(publishes).toHaveLength(signed.length);
    expect(publishes.length).toBeGreaterThan(0);
  });

  it('publishes the staging chain to the channel the preview profile feeds', () => {
    expect(text).toContain('channel: staging');
    expect(text).not.toContain('channel: preview');
  });
});
