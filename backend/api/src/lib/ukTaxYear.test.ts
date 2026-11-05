import test from 'node:test';
import assert from 'node:assert/strict';
import {currentUkTaxYear,ukTaxYearPeriod} from './ukTaxYear.js';

test('UK tax year period uses London midnight and crosses DST with the correct UTC offset',()=>{
  const period=ukTaxYearPeriod(2025);
  assert.equal(period.startInclusive,'2025-04-05T23:00:00.000Z');
  assert.equal(period.endExclusive,'2026-04-05T23:00:00.000Z');
  assert.equal(period.timezone,'Europe/London');
  // 22:59Z on April 5 is April 5 in London; 23:00Z is April 6 at BST.
  assert.equal(currentUkTaxYear(new Date('2025-04-05T22:59:59Z')),2024);
  assert.equal(currentUkTaxYear(new Date('2025-04-05T23:00:00Z')),2025);
});
