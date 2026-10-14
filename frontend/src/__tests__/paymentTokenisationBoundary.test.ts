import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE_ROOT = path.resolve(__dirname, '..');
const SKIPPED_DIRECTORIES = new Set(['__tests__']);
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx']);
// One alternation, not four separate scans of every file. The rule is the same
// set of identifiers; what changes is the cost, because this test walks all
// 2,502 .ts/.tsx files under src. Four patterns meant four full passes over
// each file's text.
const FORBIDDEN_CARD_DATA = /\b(?:cardNumber|cvv|cvc|securityCode)\b/i;

function sourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (SKIPPED_DIRECTORIES.has(entry.name)) return [];
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(absolutePath);
    return SOURCE_EXTENSIONS.has(path.extname(entry.name)) ? [absolutePath] : [];
  });
}

describe('tokenised card-data boundary', () => {
  // The budget is stated instead of inherited. This is a synchronous walk of
  // every source file in src; measured at 2.4s of test time on an idle machine
  // and 15.7s while a device build shared it, against a 5,000ms default that
  // says nothing about the rule and everything about the machine.
  it('does not introduce raw card-number or security-code state outside the Stripe SDK', () => {
    const violations = sourceFiles(SOURCE_ROOT).flatMap((file) => {
      const source = fs.readFileSync(file, 'utf8');
      const matched = FORBIDDEN_CARD_DATA.exec(source);
      return matched ? [`${path.relative(SOURCE_ROOT, file)} matched ${matched[0]}`] : [];
    });

    expect(violations).toEqual([]);
  }, 60_000);

  it('keeps the Thryftverse add-card surface free of owned card fields', () => {
    const addCardSource = fs.readFileSync(
      path.join(SOURCE_ROOT, 'components', 'checkout', 'AddCardSheet.tsx'),
      'utf8'
    );

    expect(addCardSource).not.toContain('TextInput');
    expect(addCardSource).toContain('presentPaymentSheet');
    expect(addCardSource).toContain('setupIntentClientSecret');
  });

  it('sends only setup orchestration metadata to the Thryftverse API', () => {
    const commerceApiSource = fs.readFileSync(
      path.join(SOURCE_ROOT, 'services', 'commerceApi.ts'),
      'utf8'
    );
    const setupFunction = commerceApiSource.slice(
      commerceApiSource.indexOf('export async function createStripeSetupSheet'),
      commerceApiSource.indexOf('export async function createStripeOrderSheet')
    );

    expect(setupFunction).toContain('idempotencyKey');
    expect(FORBIDDEN_CARD_DATA.test(setupFunction)).toBe(false);
  });
});
