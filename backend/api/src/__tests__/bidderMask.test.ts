import assert from 'node:assert/strict';
import test from 'node:test';

import { maskBidderHandle } from '../lib/bidderMask.js';

test('a public viewer never receives a full handle', () => {
  assert.equal(maskBidderHandle('marie_fullery'), 'm***y');
  assert.equal(maskBidderHandle('collector_92'), 'c***2');
});

test('the viewer sees their own handle so the app can say "You"', () => {
  assert.equal(maskBidderHandle('marie_fullery', { isViewer: true }), 'marie_fullery');
  assert.equal(maskBidderHandle(null, { isViewer: true }), 'You');
  assert.equal(maskBidderHandle('   ', { isViewer: true }), 'You');
});

test('short and missing handles stay stable and never leak', () => {
  assert.equal(maskBidderHandle('ab'), 'a**');
  assert.equal(maskBidderHandle('a'), 'a**');
  assert.equal(maskBidderHandle(null), 'unknown');
  assert.equal(maskBidderHandle(undefined), 'unknown');
  assert.equal(maskBidderHandle('   '), 'unknown');
});

test('masking is idempotent for already-masked handles', () => {
  // A row that somehow already carries a mask must not be mangled into a
  // different-looking length that reveals the original.
  const once = maskBidderHandle('bidder_name');
  assert.equal(maskBidderHandle(once), 'b***e');
});
