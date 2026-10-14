/**
 * Regression coverage for the release-configuration gate (F18).
 *
 * The gate exists so that a release stops before it reaches a store with a
 * configuration that only looks complete. Two things were wrong with it before
 * this suite: it checked a fixed list of fields as "optional" and so stayed
 * silent about the one field a non-interactive submission actually needs
 * (`ios.ascAppId`), and it treated every environment reference as a literal
 * path — which is the opposite of what the EAS schema says for
 * `serviceAccountKeyPath`, `ascApiKeyPath`, `ascApiKeyIssuerId` and
 * `ascApiKeyId`, all of which EAS resolves as `$NAME` where it runs.
 *
 * Everything here is a pure decision over a config object plus the environment
 * it will run in; nothing reads the repository's own eas.json except the last
 * suite, which guards the committed profile against the placeholder values that
 * used to sit in it.
 *
 * What is NOT covered: the OTA key/certificate pairing itself. Node can parse a
 * certificate but cannot mint one, and inventing a fixture certificate would put
 * a stand-in credential in a repository whose policy is that
 * `keys/update-certificate.pem` comes from `eas update:configure-code-signing`.
 * The pairing runs in CI, where the real secret exists; what is tested here is
 * the surrounding decision — presence, absence, and a key that will not parse.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import { resolve } from 'node:path';

// The checker is a plain .mjs script; it exports the pure decision functions for
// exactly this suite (typed locally — the assertions cover the contract).
import {
  inspectSubmitProfile,
  inspectOtaSigning,
  describeOtaKeyMismatch,
  normalizePem,
  PLACEHOLDER_PATTERN,
} from '../../scripts/check-release-config.mjs';

type SubmitErrors = string[];

function submitErrors(submit: unknown, env: Record<string, string> = {}): SubmitErrors {
  return (
    inspectSubmitProfile as (
      a: { submit: unknown; env?: Record<string, string>; fileExists?: (p: string) => boolean; root?: string },
    ) => SubmitErrors
  )({ submit, env, fileExists: () => true, root: '/project' });
}

const configured = {
  production: {
    ios: { ascAppId: '6451234789' },
    android: { track: 'production' },
  },
};

describe('release-config gate — the submit profile', () => {
  it('accepts a profile that states the two things EAS reads from the file', () => {
    expect(submitErrors(configured)).toEqual([]);
  });

  it('names the field when there is no production profile at all', () => {
    const errors = submitErrors({ preview: { android: { track: 'internal' } } });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('no submit.production profile');
  });

  /**
   * The state this repository was actually in: each field held the name of a
   * secret instead of a value, and the gate accepted them as configured.
   */
  it.each([
    ['ios', { ascAppId: 'EAS_IOS_ASC_APP_ID', appleId: 'EAS_APPLE_ID' }, 'ascAppId'],
    ['ios', { ascAppId: '6451234789', appleId: 'EAS_APPLE_ID' }, 'appleId'],
    ['ios', { ascAppId: '6451234789', appleTeamId: 'EAS_APPLE_TEAM_ID' }, 'appleTeamId'],
    ['android', { track: 'production', serviceAccountKeyPath: 'EAS_ANDROID_SERVICE_ACCOUNT_KEY_PATH' }, 'serviceAccountKeyPath'],
  ])('rejects a literal placeholder left in %s.%s', (platform, fields, field) => {
    const errors = submitErrors({ production: { [platform]: fields } });
    const hit = errors.find((e) => e.includes(field));
    expect(hit).toBeDefined();
    expect(hit!).toContain('literal placeholder');
    // The reason this matters, in the message itself: the string is used as
    // the value, not resolved to one.
    expect(hit!).toContain('EAS would use the string itself');
  });

  /**
   * The other side of the placeholder rule. An Apple Team id and an App Store
   * Connect key id are single uppercase tokens; a gate that reads "all caps" as
   * "placeholder" rejects the credentials a real release is made of.
   */
  it('does not mistake an uppercase credential for a variable name', () => {
    const errors = submitErrors({
      production: {
        ios: { ascAppId: '6451234789', appleTeamId: 'K7A8B3C2D1', ascApiKeyId: 'AB12CD34EF', ascApiKeyIssuerId: 'issuer-1', ascApiKeyPath: 'keys/asc.p8' },
        android: { track: 'production' },
      },
    });
    expect(errors).toEqual([]);
  });

  it('says where the App Store Connect id comes from when it is absent', () => {
    const errors = submitErrors({ production: { android: { track: 'production' } } });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('ascAppId is not configured');
    expect(errors[0]).toContain('App Information');
    // Not a licence to invent one.
    expect(errors[0]).toContain('not a value to invent here');
  });

  it('rejects an ascAppId that is not the number App Store Connect lists', () => {
    const errors = submitErrors({
      production: { ios: { ascAppId: 'com.thryftverse.app' }, android: { track: 'production' } },
    });
    expect(errors.some((e) => e.includes('is not a number'))).toBe(true);
    expect(errors.some((e) => e.includes('submits to the wrong app'))).toBe(true);
  });

  /**
   * A `$NAME` reference in one of the fields the EAS schema resolves is real
   * configuration — but only if the variable is there where EAS runs. The gate
   * says which half it is checking; a file existence test on a value that is a
   * variable reference would be checking the wrong thing.
   */
  it('accepts an environment reference when the variable is set', () => {
    const errors = submitErrors(
      { production: { ios: { ascAppId: '6451234789' }, android: { track: 'internal', serviceAccountKeyPath: '$GOOGLE_SERVICE_ACCOUNT_KEY_PATH' } } },
      { GOOGLE_SERVICE_ACCOUNT_KEY_PATH: '/run/keys/play.json' },
    );
    expect(errors).toEqual([]);
  });

  it('names the variable when the reference points at nothing', () => {
    const errors = submitErrors({
      production: {
        ios: { ascAppId: '6451234789' },
        android: { track: 'internal', serviceAccountKeyPath: '$GOOGLE_SERVICE_ACCOUNT_KEY_PATH' },
      },
    });
    expect(errors.some((e) => e.includes('references $GOOGLE_SERVICE_ACCOUNT_KEY_PATH, which is not set'))).toBe(true);
  });

  it('rejects a path that is only partly a variable reference', () => {
    const errors = submitErrors(
      {
        production: {
          ios: { ascAppId: '6451234789' },
          android: { track: 'internal', serviceAccountKeyPath: '/run/$PARTIAL/play.json' },
        },
      },
      { PARTIAL: 'x' },
    );
    expect(errors.some((e) => e.includes('whole "$NAME" references only'))).toBe(true);
  });

  it('checks a real path for existence, relative to the project or absolutely', () => {
    const errors = (
      inspectSubmitProfile as (a: unknown) => SubmitErrors
    )({
      submit: {
        production: {
          ios: { ascAppId: '6451234789' },
          android: { track: 'internal', serviceAccountKeyPath: 'keys/play.json' },
        },
      },
      env: {},
      fileExists: () => false,
      root: '/project',
    });
    expect(errors.some((e) => e.includes('keys/play.json" which does not exist') || e.includes('does not exist'))).toBe(true);
  });

  it('flags an App Store Connect API key that is configured as a partial set', () => {
    const errors = submitErrors({
      production: {
        ios: { ascAppId: '6451234789', ascApiKeyPath: '/keys/asc.p8', ascApiKeyId: 'KEYID123' },
        android: { track: 'production' },
      },
    });
    expect(errors.some((e) => e.includes('partial App Store Connect API key'))).toBe(true);
    expect(errors.some((e) => e.includes('ascApiKeyIssuerId'))).toBe(true);
  });

  it('accepts a complete bring-your-own App Store Connect key set', () => {
    const errors = submitErrors(
      {
        production: {
          ios: {
            ascAppId: '6451234789',
            appleTeamId: 'K7A8B3C2D1',
            ascApiKeyPath: '$ASC_API_KEY_PATH',
            ascApiKeyIssuerId: 'a1b2c3d4-0000-0000-0000-000000000000',
            ascApiKeyId: 'AB12CD34EF',
          },
          android: { track: 'production' },
        },
      },
      { ASC_API_KEY_PATH: '/run/keys/asc.p8' },
    );
    expect(errors).toEqual([]);
  });

  it('requires a production profile to name its Play track rather than inherit one', () => {
    const errors = submitErrors({ production: { ios: { ascAppId: '6451234789' }, android: {} } });
    expect(errors.some((e) => e.includes('track is not set'))).toBe(true);
    expect(errors.some((e) => e.includes('decided by a default'))).toBe(true);
  });

  it('rejects a track that is not one Google Play has', () => {
    const errors = submitErrors({
      production: { ios: { ascAppId: '6451234789' }, android: { track: 'canary' } },
    });
    expect(errors.some((e) => e.includes('"canary" is not a Google Play track'))).toBe(true);
  });

  it('rejects a rollout that is not paired with the status that honours it', () => {
    const errors = submitErrors({
      production: { ios: { ascAppId: '6451234789' }, android: { track: 'production', rollout: 0.2 } },
    });
    expect(errors.some((e) => e.includes('only honoured with releaseStatus "inProgress"'))).toBe(true);

    const outOfRange = submitErrors({
      production: {
        ios: { ascAppId: '6451234789' },
        android: { track: 'production', releaseStatus: 'inProgress', rollout: 1.4 },
      },
    });
    expect(outOfRange.some((e) => e.includes('number from 0 to 1'))).toBe(true);
  });
});

describe('release-config gate — OTA signing decisions', () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const privatePem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();

  it('reports a missing private key and a missing certificate as two separate facts', () => {
    const configuredApp = JSON.stringify({ expo: { updates: {
      codeSigningCertificate: './keys/update-certificate.pem',
      codeSigningMetadata: { keyid: 'main', alg: 'rsa-v1_5-sha256' },
    } } });
    const both = (
      inspectOtaSigning as (a: unknown) => SubmitErrors
    )({ env: {}, fileExists: () => false, readFile: () => configuredApp });
    expect(both).toHaveLength(2);
    expect(both[0]).toContain('no private key is configured');
    expect(both[1]).toContain('keys/update-certificate.pem');
    expect(both[1]).toContain('file does not exist');

    // A key with no certificate is a different problem than neither.
    const keyOnly = (
      inspectOtaSigning as (a: unknown) => SubmitErrors
    )({
      env: { EXPO_OTA_CODE_SIGNING_PRIVATE_KEY: privatePem },
      fileExists: () => false,
      readFile: () => configuredApp,
    });
    expect(keyOnly).toHaveLength(1);
    expect(keyOnly[0]).toContain('file does not exist');

    const unreadable = (inspectOtaSigning as (a: unknown) => SubmitErrors)({ env: {}, readFile: () => '' });
    expect(unreadable).toHaveLength(1);
    expect(unreadable[0]).toContain('app.json could not be read');
  });

  it('does not pass on a private key that is not key material', () => {
    const problem = (
      describeOtaKeyMismatch as (a: unknown) => string | null
    )({ privateKeyPem: 'not a key at all', certificatePem: 'not a certificate' });
    expect(problem).toContain('could not validate the private key');
  });

  it('tolerates a secret whose newlines were flattened to literal \\n', () => {
    const flattened = privatePem.replace(/\r?\n/g, '\\n');
    expect(flattened).not.toContain('\n');
    // A value that already carries real newlines is left exactly as it is.
    expect(normalizePem(privatePem)).toBe(privatePem);
    const restored = normalizePem(flattened);
    expect(restored).toContain('-----BEGIN PRIVATE KEY-----');
    expect(restored.split('\n').length).toBeGreaterThan(3);
  });
});

describe('the committed eas.json', () => {
  const eas = JSON.parse(readFileSync(resolve(__dirname, '../../eas.json'), 'utf8'));

  it('holds no field whose value is the name of a secret', () => {
    const offenders: string[] = [];
    const walk = (value: unknown, path: string) => {
      if (typeof value === 'string') {
        if (PLACEHOLDER_PATTERN.test(value)) offenders.push(`${path} = ${value}`);
        return;
      }
      if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
          walk(child, `${path}.${key}`);
        }
      }
    };
    walk(eas.submit ?? {}, 'submit');
    expect(offenders).toEqual([]);
  });

  it('states the Android release track in the profile', () => {
    expect(eas.submit.production.android.track).toBe('production');
  });

  it('documents the store credentials as account-side, not repository-side', () => {
    const doc = JSON.stringify(eas._secrets ?? {});
    expect(doc).toContain('eas credentials --platform ios');
    expect(doc).toContain('eas credentials --platform android');
    expect(doc).toContain('EXPO_OTA_CODE_SIGNING_PRIVATE_KEY');
  });
});
