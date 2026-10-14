import { describe, expect, it } from 'vitest';
import { execSync } from 'child_process';
import { resolve } from 'path';

const SCRIPT_PATH = resolve(__dirname, '../../scripts/check-animated-scroll-usage.mjs');

describe('animated scroll usage check', () => {
  // The stated budget is for the child process, not the assertion: this runs a
  // Node scan over the whole repo synchronously. Measured at 17.9s of test time
  // while a device build shared the machine (it passes in a few seconds when
  // nothing else is running), which the 5,000ms default reports as a violation
  // that never happened.
  it('passes on current repo with no violations', () => {
    const output = execSync(`node "${SCRIPT_PATH}"`, { encoding: 'utf-8', cwd: resolve(__dirname, '../..') });
    expect(output).toContain('passed');
    expect(output).toContain('no violations');
  }, 60_000);
});