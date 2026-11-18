/**
 * The hit-target rule, tested instead of trusted.
 *
 * `missing-hitslop` exists because an icon-only control whose drawn content is
 * smaller than 44pt is hard to press. It exempts a control that already declares
 * a 44x44 box in its own file, because that is the same decision the design
 * system makes once with Control.hit. Until now the exemption was only believed
 * to work: the rule looked up style names written exactly as `styles.`, while
 * this app names its sheets after what they lay out (tileStyles, posterStyles),
 * so a control that already met the target was reported as a blocker it did not
 * have.
 *
 * The gate now takes --src, which is what makes a rule testable: the case that
 * must stay flagged and the cases that must not be can be shown side by side.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const FRONTEND_ROOT = resolve(__dirname, '../..');
const SCRIPT = join(FRONTEND_ROOT, 'scripts', 'check-visual-release-gates.mjs');

const HEAD = `import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Control } from './designTokens';
`;

const control = (styleName: string, extraProps: string) => `export function C() {
  return (
    <Pressable
      onPress={() => {}}
      accessibilityRole="button"
      accessibilityLabel="Save item"${extraProps}
      style={${styleName}.tap}
    >
      <Ionicons name="bookmark-outline" size={22} />
    </Pressable>
  );
}
`;

const FIXTURES: Record<string, string> = {
  // A 44pt box declared under a style-sheet name the rule did not read. This is
  // the shape that was wrongly reported: the target is met and there is no
  // hitSlop to add.
  'SizedUnderNamedSheet.tsx': `${HEAD}${control('tileStyles', '')}
const tileStyles = StyleSheet.create({
  tap: { width: Control.hit, height: Control.hit, alignItems: 'center' },
});
`,
  // A genuine gap: 30x30, icon-only, nothing lifting it. Must stay reported.
  'SmallerThanTarget.tsx': `${HEAD}${control('posterStyles', '')}
const posterStyles = StyleSheet.create({
  tap: { width: 30, height: 30, alignItems: 'center' },
});
`,
  // A small control that lifts itself with hitSlop. Must not be reported.
  'SmallWithHitSlop.tsx': `${HEAD}${control('styles', '\n      hitSlop={12}')}
const styles = StyleSheet.create({
  tap: { width: 30, height: 30, alignItems: 'center' },
});
`,
};

type Findings = {
  filesScanned: number;
  p0: { file: string; line: number; rule: string; message: string }[];
  p1: { file: string; line: number; rule: string; message: string }[];
};

const dir = mkdtempSync(join(tmpdir(), 'visual-gate-hit-target-'));
for (const [name, source] of Object.entries(FIXTURES)) {
  writeFileSync(join(dir, name), source, 'utf8');
}
const jsonPath = join(dir, 'findings.json');

// A child process: the budget covers starting Node, not running the assertion.
function runGate(): Findings {
  execFileSync(process.execPath, [SCRIPT, '--report', '--src', dir, '--json', jsonPath], {
    cwd: FRONTEND_ROOT,
    encoding: 'utf8',
  });
  return JSON.parse(readFileSync(jsonPath, 'utf8')) as Findings;
}

let findings: Findings;

beforeAll(() => {
  findings = runGate();
}, 30_000);

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('the hit-target rule', () => {
  it('reads the target a control declares, whatever its style sheet is called', () => {
    // The scan really was pointed at the fixtures and not at the app.
    expect(findings.filesScanned).toBe(Object.keys(FIXTURES).length);

    // The rule was promoted P1 → P0 on 2026-11-10, when its measured count in the app reached zero
    // (Design.md §"Gate and instrument rules" 1). This test reads the finding wherever the gate files it
    // and then asserts which band it landed in, so a quiet demotion back to a band the build ignores
    // would be caught here rather than discovered in a month.
    const hitslop = [...findings.p0, ...findings.p1].filter((v) => v.rule === 'missing-hitslop');
    const flagged = hitslop
      .map((v) => v.file.replace(/\\/g, '/').split('/').pop());

    // Only the control that is actually smaller than the target.
    expect(flagged).toEqual(['SmallerThanTarget.tsx']);
    expect(findings.p0.some((v) => v.rule === 'missing-hitslop')).toBe(true);
  });

  it('names the gap it found, so the fix is an instruction and not a guess', () => {
    const [violation] = [...findings.p0, ...findings.p1].filter((v) => v.rule === 'missing-hitslop');
    expect(violation).toBeTruthy();
    expect(violation.line).toBeGreaterThan(0);
    expect(violation.message).toContain('44pt');
  });

  it('refuses to scan when --src is given without a path', () => {
    let status: number | undefined;
    let stderr = '';
    try {
      execFileSync(process.execPath, [SCRIPT, '--report', '--src', '--json', jsonPath], {
        cwd: FRONTEND_ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      status = (error as { status?: number }).status;
      stderr = String((error as { stderr?: string }).stderr ?? '');
    }
    expect(status).toBe(2);
    expect(stderr).toContain('--src needs a directory path');
  }, 30_000);
});
