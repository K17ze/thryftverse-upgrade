import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RECOMMENDATION_PERSONALISATION_CONSENT_DEFAULT,
  resolveEffectiveServeMode,
} from '../routes/recommendations.js';

/**
 * Recommendation personalisation consent (migration 232,
 * `PATCH /users/me/consent`) is a privacy control. It previously wrote a
 * column that the serve path never read, so toggling it off changed nothing.
 * `resolveEffectiveServeMode` is the single decision point the serve path now
 * uses, and these tests pin the table:
 *
 *   consent  | profile_mode | effective
 *   false    | any          | non_profiled
 *   true     | non_profiled | non_profiled
 *   true     | personalized | personalized
 *   absent   | any          | documented default (TRUE → profile_mode decides)
 */

test('consent false forces non_profiled even when profile_mode says personalized', () => {
  assert.equal(
    resolveEffectiveServeMode({
      profileMode: 'personalized',
      personalisedConsent: false,
    }),
    'non_profiled',
  );
});

test('consent false keeps a non_profiled profile non_profiled', () => {
  assert.equal(
    resolveEffectiveServeMode({
      profileMode: 'non_profiled',
      personalisedConsent: false,
    }),
    'non_profiled',
  );
});

test('consent true lets profile_mode win in both directions', () => {
  assert.equal(
    resolveEffectiveServeMode({
      profileMode: 'personalized',
      personalisedConsent: true,
    }),
    'personalized',
  );
  assert.equal(
    resolveEffectiveServeMode({
      profileMode: 'non_profiled',
      personalisedConsent: true,
    }),
    'non_profiled',
  );
});

test('a missing consent row follows the documented opt-in default', () => {
  // Migration 232 declares `recommendation_personalisation BOOLEAN NOT NULL
  // DEFAULT TRUE`, and GET /users/me/consent reports TRUE when no row exists.
  // A user who never touched the toggle is therefore opted in, not out.
  assert.equal(RECOMMENDATION_PERSONALISATION_CONSENT_DEFAULT, true);
  assert.equal(
    resolveEffectiveServeMode({
      profileMode: 'personalized',
      personalisedConsent: null,
    }),
    'personalized',
  );
  assert.equal(
    resolveEffectiveServeMode({
      profileMode: 'non_profiled',
      personalisedConsent: null,
    }),
    'non_profiled',
  );
});
