#!/usr/bin/env node
/**
 * Release configuration gate (F18).
 *
 * Verifies that store submission and OTA signing are actually configured
 * before a release can proceed — fail-closed rather than discovering
 * placeholder values mid-release.
 *
 * Modes:
 *   node scripts/check-release-config.mjs ota      — OTA update signing only
 *   node scripts/check-release-config.mjs submit   — eas.json submit profile
 *   node scripts/check-release-config.mjs all      — both (default)
 *
 * What "configured" means here is taken from the EAS Submit schema
 * (docs.expo.dev/eas/json, EAS Submit section, 2026-07), not from local
 * convention. The measured rules this checker enforces:
 *
 *   - `ascAppId` has no environment-variable fallback: it is a value in the
 *     profile, and a non-interactive submission (`eas build --auto-submit`, an
 *     EAS Workflow `submit` job) needs it. Absent here means the store listing
 *     id was never wired, which is a release blocker, not a style choice.
 *   - `appleId` may instead come from `EXPO_APPLE_ID`, and the App Store
 *     Connect API key path may come from `$VARS` inside `ascApiKeyPath`,
 *     `ascApiKeyIssuerId`, `ascApiKeyId` and `serviceAccountKeyPath` — EAS
 *     replaces those where it runs. A `$VAR` reference is therefore valid
 *     configuration; it is checked for the variable being present, not for a
 *     file at a path called `$VAR`.
 *   - Omitting `serviceAccountKeyPath` is the documented default: EAS Submit
 *     uses the Google service account key assigned to the app on EAS servers.
 *     A value that is a bare `EAS_*` name is neither a path nor a reference,
 *     so it is a misconfiguration.
 *   - `track` is an enum (production|beta|alpha|internal) and a production
 *     profile must state its release intent rather than inherit a default.
 *
 * OTA    — the code-signing private key is present AND its public key matches
 *          the committed keys/certificate.pem that app.json embeds in the app.
 *          The key is reached here through this project's
 *          EXPO_OTA_CODE_SIGNING_PRIVATE_KEY secret (the release workflows
 *          bridge it from the legacy EXPO_PUBLIC_OTA_CODE_SIGNING_KEY name, so
 *          either satisfies presence). What Expo documents is the publish-side
 *          mechanism: `eas update --private-key-path <file>`, or the `update`
 *          workflow job's `private_key_path`, which takes a file-type EAS
 *          environment variable as "$NAME".
 * SUBMIT — see the rules above.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { X509Certificate, createPrivateKey, createPublicKey } from 'node:crypto';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * A value that is the name of a variable rather than a value: `EAS_APPLE_ID`.
 * Deliberately narrower than "all uppercase": an App Store Connect key id
 * (`AB12CD34EF`) and an Apple Team id (`K7A8B3C2D1`) are single uppercase
 * tokens, and calling them placeholders would reject the real credentials. The
 * shape being detected is the underscore-separated ALL_CAPS identifier a secret
 * gets named after.
 */
export const PLACEHOLDER_PATTERN = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;
/** An EAS-replaced environment reference: `$GOOGLE_SERVICE_ACCOUNT_KEY_PATH`. */
export const ENV_REFERENCE_PATTERN = /^\$[A-Za-z_][A-Za-z0-9_]*$/;

export const PLAY_TRACKS = ['production', 'beta', 'alpha', 'internal'];
export const RELEASE_STATUSES = ['completed', 'draft', 'halted', 'inProgress'];

export function normalizePem(value) {
  // A real PEM carries newline characters. A secret that was serialised twice
  // carries the two-character text `\n` instead, which createPrivateKey then
  // reads as one long line and rejects. Only the flattened form is rewritten,
  // so a key that is already correct is passed through untouched.
  if (value.includes('\n')) return value;
  return value.replace(/\\n/g, '\n');
}

/**
 * Does this private key belong to the committed certificate? Presence of a
 * secret is not evidence: a stale pair signs updates that the client rejects.
 * Returns null when the pair matches, otherwise the reason it does not.
 */
export function describeOtaKeyMismatch({ privateKeyPem, certificatePem }) {
  try {
    const privateKey = createPrivateKey(normalizePem(privateKeyPem));
    const certificate = new X509Certificate(certificatePem);
    const fromKey = createPublicKey(privateKey)
      .export({ format: 'pem', type: 'spki' })
      .toString();
    const fromCert = certificate.publicKey
      .export({ format: 'pem', type: 'spki' })
      .toString();
    if (fromKey !== fromCert) {
      return (
        'the configured private key does NOT match keys/certificate.pem, the certificate app.json ' +
        'embeds in the app. Regenerate the pair (npx expo-updates codesigning:generate ' +
        '--key-output-directory keys --certificate-output-directory keys) and move the new ' +
        'private key into the EXPO_OTA_CODE_SIGNING_PRIVATE_KEY secret in the same step.'
      );
    }
    return null;
  } catch (err) {
    return (
      `could not validate the private key against the certificate — ${err.message}. ` +
      'The secret must contain the PEM private key text itself.'
    );
  }
}

/**
 * One value in a submit profile, classified against the documented forms it
 * may take. `allowEnvReference` is true only for the fields the EAS schema
 * says it replaces `$VARS` in.
 */
function classifySubmitValue({
  field,
  value,
  label,
  allowEnvReference,
  isPathField = false,
  env,
  fileExists,
  root,
}) {
  if (typeof value !== 'string' || value.trim() === '') {
    return `${field} is present but empty — give it the real ${label} or remove the field.`;
  }
  if (PLACEHOLDER_PATTERN.test(value)) {
    const how = allowEnvReference
      ? `a real value, or an environment reference such as "$${value}" that EAS resolves where it runs`
      : 'the real value (this field has no environment-variable form)';
    return (
      `${field} is the literal placeholder "${value}" — supply ${how}. ` +
      `As written, EAS would use the string itself as the ${label}.`
    );
  }
  if (allowEnvReference && ENV_REFERENCE_PATTERN.test(value)) {
    const name = value.slice(1);
    if (!env[name]) {
      return (
        `${field} references ${value}, which is not set in this environment. ` +
        'EAS resolves it where it runs; a profile that points at an unset variable ' +
        'fails at submit time rather than here.'
      );
    }
    return null;
  }
  if (allowEnvReference && value.includes('$')) {
    return (
      `${field} mixes a literal path with "$" — EAS substitutes whole "$NAME" ` +
      'references only. Split it into a plain path or a single reference.'
    );
  }
  if (isPathField && !fileExists(value) && !fileExists(join(root, value))) {
    // Only the two fields whose value is a file get a filesystem check.
    return `${field} points at "${value}", which does not exist (checked relative to the project and as an absolute path).`;
  }
  return null;
}

/**
 * The submit profile, as a pure decision over the config plus the environment
 * it will run in. Everything here is about the repository's own configuration;
 * nothing is asked of a store account.
 */
export function inspectSubmitProfile({
  submit,
  env = process.env,
  fileExists = existsSync,
  root = ROOT,
}) {
  const errors = [];
  const production = submit?.production;
  if (!production) {
    return ['submit: eas.json has no submit.production profile.'];
  }

  const ios = production.ios ?? {};
  const android = production.android ?? {};

  // ascAppId — no env form, and required for a non-interactive submission.
  if (ios.ascAppId === undefined || ios.ascAppId === null || ios.ascAppId === '') {
    errors.push(
      'submit: submit.production.ios.ascAppId is not configured. A production release that ' +
        'submits non-interactively (eas build --auto-submit, an EAS Workflow `submit` job) ' +
        'needs the App Store Connect app id: App Store Connect → your app → App Information → ' +
        'General Information → Apple ID. If the app is not on App Store Connect yet, that is the ' +
        'step missing before a release, not a value to invent here.',
    );
  } else {
    const problem = classifySubmitValue({
      field: 'submit.production.ios.ascAppId',
      value: ios.ascAppId,
      label: 'App Store Connect app id',
      allowEnvReference: false,
      env,
      fileExists,
      root,
    });
    if (problem) {
      errors.push(`submit: ${problem}`);
    } else if (!/^\d+$/.test(String(ios.ascAppId))) {
      errors.push(
        `submit: submit.production.ios.ascAppId "${ios.ascAppId}" is not a number. App Store ` +
          'Connect lists this id as a number under "Apple ID"; a bundle identifier or a team id ' +
          'in this field submits to the wrong app or to none.',
      );
    }
  }

  for (const [key, label] of [
    ['appleId', 'Apple Developer account (an email; EXPO_APPLE_ID is the documented alternative)'],
    ['appleTeamId', 'Apple Developer Team ID'],
  ]) {
    if (ios[key] === undefined || ios[key] === null) continue;
    const problem = classifySubmitValue({
      field: `submit.production.ios.${key}`,
      value: ios[key],
      label,
      allowEnvReference: false,
      env,
      fileExists,
      root,
    });
    if (problem) errors.push(`submit: ${problem}`);
  }

  // Bring-your-own App Store Connect API key: the schema takes all three
  // together, so half a triple is a configuration that cannot work.
  const ascKeyFields = ['ascApiKeyPath', 'ascApiKeyIssuerId', 'ascApiKeyId'];
  const present = ascKeyFields.filter((f) => ios[f] !== undefined && ios[f] !== null && ios[f] !== '');
  if (present.length > 0 && present.length < ascKeyFields.length) {
    const missing = ascKeyFields.filter((f) => !present.includes(f));
    errors.push(
      `submit: submit.production.ios is configured with a partial App Store Connect API key ` +
        `(${present.join(', ')} without ${missing.join(', ')}). These three are read as a set; ` +
        'complete them or remove them and let EAS use the key assigned to the app.',
    );
  }
  for (const field of present) {
    const problem = classifySubmitValue({
      field: `submit.production.ios.${field}`,
      value: ios[field],
      label: `App Store Connect API key ${field}`,
      allowEnvReference: true,
      isPathField: field === 'ascApiKeyPath',
      env,
      fileExists,
      root,
    });
    if (problem) errors.push(`submit: ${problem}`);
  }

  // Android: the key is normally held by EAS; a path is the bring-your-own path.
  if (android.serviceAccountKeyPath !== undefined && android.serviceAccountKeyPath !== null) {
    const problem = classifySubmitValue({
      field: 'submit.production.android.serviceAccountKeyPath',
      value: android.serviceAccountKeyPath,
      label: 'Google Play service account key path',
      allowEnvReference: true,
      isPathField: true,
      env,
      fileExists,
      root,
    });
    if (problem) {
      errors.push(
        `submit: ${problem} Omitting this field is the documented default — EAS Submit then uses ` +
          'the Google service account key assigned to the app on EAS servers ' +
          '(eas credentials --platform android).',
      );
    }
  }

  if (android.track === undefined || android.track === null || android.track === '') {
    errors.push(
      'submit: submit.production.android.track is not set. A profile named "production" should say ' +
        `which release track it means (${PLAY_TRACKS.join(' | ')}); leaving it out lets the tool ` +
        'choose, and a production profile should not be decided by a default.',
    );
  } else if (!PLAY_TRACKS.includes(android.track)) {
    errors.push(
      `submit: submit.production.android.track "${android.track}" is not a Google Play track ` +
      `(${PLAY_TRACKS.join(' | ')}).`,
    );
  }

  if (android.releaseStatus !== undefined && !RELEASE_STATUSES.includes(android.releaseStatus)) {
    errors.push(
      `submit: submit.production.android.releaseStatus "${android.releaseStatus}" is not valid ` +
      `(${RELEASE_STATUSES.join(' | ')}).`,
    );
  }
  if (
    android.rollout !== undefined &&
    (typeof android.rollout !== 'number' || android.rollout < 0 || android.rollout > 1 ||
      android.releaseStatus !== 'inProgress')
  ) {
    errors.push(
      'submit: submit.production.android.rollout must be a number from 0 to 1 and is only honoured ' +
        'with releaseStatus "inProgress".',
    );
  }

  return errors;
}

/**
 * The certificate the app will verify signatures against is the one app.json
 * names (`expo.updates.codeSigningCertificate`), so that is the file this gate
 * looks for. Reading it from the app config rather than from a hardcoded path
 * is the difference between checking a guess and checking the real pairing: if
 * the path changes, the gate follows, and if the app is not configured to
 * verify signatures at all, that is said out loud instead of assumed.
 */
function readCodeSigningConfig({ readFile, root }) {
  let app;
  try {
    app = JSON.parse(readFile(join(root, 'app.json'), 'utf8'));
  } catch {
    return { readable: false, certificatePath: null, metadata: null };
  }
  const updates = app?.expo?.updates;
  return {
    readable: true,
    certificatePath: typeof updates?.codeSigningCertificate === 'string' ? updates.codeSigningCertificate : null,
    metadata: updates?.codeSigningMetadata ?? null,
  };
}

export function inspectOtaSigning({
  env = process.env,
  fileExists = existsSync,
  readFile = readFileSync,
  root = ROOT,
} = {}) {
  const errors = [];
  // Preferred: EXPO_OTA_CODE_SIGNING_PRIVATE_KEY. The legacy
  // EXPO_PUBLIC_OTA_CODE_SIGNING_KEY is still accepted because the release
  // workflows bridge the private key into it for this step — and for local
  // runs that only have the legacy secret configured.
  const key =
    env.EXPO_OTA_CODE_SIGNING_PRIVATE_KEY?.trim() ||
    env.EXPO_PUBLIC_OTA_CODE_SIGNING_KEY?.trim();

  const config = readCodeSigningConfig({ readFile, root });
  if (!config.readable) {
    return ['OTA signing: app.json could not be read, so the gate cannot tell which certificate ' +
      'the app verifies signatures against. The app config is the source of truth here.'];
  }

  const configured = config.certificatePath
    ? `expo.updates.codeSigningCertificate ("${config.certificatePath}")`
    : null;
  const certFile = config.certificatePath
    ? join(root, config.certificatePath.replace(/^\.\//, ''))
    : null;

  if (!key && !configured) {
    // Not a failure: an app that does not claim signatures and a pipeline that
    // does not sign are consistent. It is a gap, stated here so nobody reads
    // "OTA updates ship signed" into this file.
    return [];
  }

  if (key && !configured) {
    errors.push(
      'OTA signing: a private key is configured but app.json has no expo.updates.codeSigningCertificate, ' +
        'so updates would be signed and the app would have no certificate to verify them with. ' +
        'Configure the certificate (npx expo-updates codesigning:configure ' +
        '--certificate-input-directory=keys --key-input-directory=keys) or remove the key.',
    );
  }

  if (!key && configured) {
    errors.push(
      `OTA signing: app.json embeds a code signing certificate (${configured}) but no private key is ` +
        'configured, so this pipeline would publish updates the app rejects. Set ' +
        'EXPO_OTA_CODE_SIGNING_PRIVATE_KEY (eas secret:create --scope project --name ' +
        'EXPO_OTA_CODE_SIGNING_PRIVATE_KEY --value <private-key>), and for an EAS Update job expose the ' +
        'key as a file-type EAS environment variable for private_key_path — or remove ' +
        'codeSigningCertificate and publish unsigned on purpose.',
    );
  }

  if (configured && !fileExists(certFile)) {
    errors.push(
      `OTA signing: app.json points at ${config.certificatePath} and that file does not exist. ` +
        'Generate the pair and certificate once: npx expo-updates codesigning:generate ' +
        '--key-output-directory keys --certificate-output-directory keys ' +
        '--certificate-validity-duration-years 10 --certificate-common-name "Thryftverse", then ' +
        'codesigning:configure. Commit certificate.pem; never commit private-key.pem.',
    );
  }

  if (configured && config.metadata?.keyid == null) {
    errors.push(
      'OTA signing: expo.updates.codeSigningCertificate is configured without codeSigningMetadata ' +
      '(keyid and alg). The client needs both to verify a signature; codesigning:configure writes them.',
    );
  }

  // Presence alone is not proof: verify the private key actually parses and
  // its public key matches the embedded certificate — a stale or mismatched
  // pair fails closed here rather than mid-release.
  if (key && configured && fileExists(certFile)) {
    const problem = describeOtaKeyMismatch({
      privateKeyPem: key,
      certificatePem: readFile(certFile),
    });
    if (problem) errors.push(`OTA signing: ${problem}`);
  }

  return errors;
}

function main() {
  const mode = process.argv[2] ?? 'all';
  if (mode !== 'ota' && mode !== 'submit' && mode !== 'all') {
    console.error(`check-release-config: unknown mode "${mode}" (expected ota|submit|all)`);
    process.exit(2);
  }

  const errors = [];
  if (mode === 'ota' || mode === 'all') {
    errors.push(...inspectOtaSigning({}));
  }
  if (mode === 'submit' || mode === 'all') {
    let eas;
    try {
      eas = JSON.parse(readFileSync(join(ROOT, 'eas.json'), 'utf8'));
    } catch (err) {
      errors.push(`submit: cannot read eas.json — ${err.message}`);
    }
    if (eas) errors.push(...inspectSubmitProfile({ submit: eas.submit }));
  }

  if (errors.length > 0) {
    console.error(`\n✗ release-config: ${errors.length} problem(s) — release is NOT ready\n`);
    for (const e of errors) console.error(`  ${e}`);
    console.error('');
    process.exit(1);
  }

  console.log(`✓ release-config (${mode}): submission and signing configuration verified.`);
  process.exit(0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
