'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const m = require('./orderAuthenticationPresentation.js');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

const badge = { type: 'EXPERT_VERIFIED', method: 'manual', certificateId: 'CERT-9' };
const resolve = (over = {}) => m.resolveOrderAuthenticationPresentation({ ...over });

test('absent record + no request → null; request flag alone → request_pending honesty', () => {
  assert.equal(resolve({}), null);
  assert.equal(resolve({ verificationRequested: false }), null);
  const pending = resolve({ verificationRequested: true });
  assert.equal(pending.label, 'Verification requested');
  assert.equal(pending.tone, 'muted');
  assert.ok(!/in progress/i.test(pending.label), 'request_pending must never read as an in-flight check');
});

test('every pipeline status has an honest rendering', () => {
  const statuses = [
    'request_pending', 'pending_ai_triage', 'ai_triage_complete',
    'pending_expert_review', 'expert_review_complete',
    'pending_lab_analysis', 'lab_analysis_complete',
    'authenticated', 'counterfeit', 'inconclusive', 'cancelled',
  ];
  for (const status of statuses) {
    const r = resolve({ status });
    assert.ok(r, `${status} must render`);
    assert.ok(r.label.length > 3 && r.detail.length > 10, `${status} needs real copy`);
    assert.ok(['muted', 'info', 'success', 'danger'].includes(r.tone));
    assert.ok(['shield', 'shieldCheck', 'alert', 'help', 'closeCircle'].includes(r.icon));
  }
  assert.equal(resolve({ status: 'not_requested' }), null);
  assert.equal(resolve({ status: 'some_future_state' }), null, 'unknown statuses degrade to hidden, not invented copy');
});

test('authenticated carries badge method + certificate; falls back honestly without one', () => {
  const withBadge = resolve({ status: 'authenticated', badge });
  assert.equal(withBadge.tone, 'success');
  assert.equal(withBadge.icon, 'shieldCheck');
  assert.ok(withBadge.detail.includes('Expert inspection passed'), 'known badge type gets its method label');
  assert.ok(withBadge.detail.includes('CERT-9'));

  const unknownType = resolve({ status: 'authenticated', badge: { ...badge, type: 'FUTURE_TIER' } });
  assert.ok(unknownType.detail.includes('manual'), 'unknown badge type falls back to badge.method');

  const noBadge = resolve({ status: 'authenticated' });
  assert.equal(noBadge.detail, 'This item passed verification.');
});

test('terminal-negative states never borrow success copy', () => {
  assert.equal(resolve({ status: 'counterfeit' }).tone, 'danger');
  assert.equal(resolve({ status: 'inconclusive' }).tone, 'muted');
  assert.equal(resolve({ status: 'cancelled' }).tone, 'muted');
});

test('both clients delegate — no private status switches regrow', () => {
  for (const [name, rel] of [
    ['frontend', 'frontend/src/components/orders/orderAuthenticationPresentation.ts'],
    ['web', 'web/src/components/orders/orderAuthenticationPresentation.ts'],
  ]) {
    const src = read(rel);
    assert.ok(src.includes('resolveOrderAuthenticationPresentation'), `${name} must delegate to the domain mapper`);
    assert.ok(!/case 'pending_ai_triage'/.test(src), `${name} must not keep a private status switch`);
  }
});
