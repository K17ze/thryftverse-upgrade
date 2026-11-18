'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const m = require('./returnCaseStatus.js');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

test('evidence-accepting window is exactly requested + evidence_review', () => {
  assert.deepEqual([...m.RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES].sort(), ['evidence_review', 'requested']);
  for (const s of ['approved', 'reverse_shipped', 'received', 'inspected', 'remedy_proposed', 'remedy_accepted', 'refund_confirmed', 'appealed', 'closed', 'rejected']) {
    assert.equal(m.RETURN_CASE_EVIDENCE_ACCEPTING_STATUSES.has(s), false, `${s} must not accept evidence`);
  }
});

test('buyer-withdrawable window mirrors the server — reverse_shipped onward refuses', () => {
  assert.deepEqual([...m.RETURN_CASE_BUYER_WITHDRAWABLE_STATUSES].sort(), ['approved', 'evidence_review', 'requested']);
  for (const s of ['reverse_shipped', 'received', 'inspected', 'remedy_proposed', 'remedy_accepted', 'refund_confirmed', 'appealed', 'closed', 'rejected']) {
    assert.equal(m.RETURN_CASE_BUYER_WITHDRAWABLE_STATUSES.has(s), false, `${s} must not be buyer-withdrawable`);
  }
});

test('all three parties delegate — no private membership literals regrow', () => {
  const be = read('backend/api/src/routes/returns.ts');
  const fe = read('frontend/src/utils/returnCase.ts');
  const we = read('web/src/components/orders/return/returnCaseEligibility.ts');
  for (const [name, src] of [['backend', be], ['frontend', fe], ['web', we]]) {
    assert.ok(src.includes('returnCaseStatus'), `${name} must source return-case eligibility from packages/domain/returnCaseStatus`);
  }
  // No party may re-declare the evidence window as a private literal set.
  assert.ok(!/new Set\(\[?'requested',?\s*'evidence_review'/.test(we), 'web eligibility must not keep private status literals');
});
