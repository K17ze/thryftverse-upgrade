import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const apiRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const checker = join(apiRoot, "scripts", "check-env.mjs");

test("production env checker rejects a missing explicit file", () => {
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", checker, "--production-file", "missing.env"],
    { cwd: apiRoot, encoding: "utf8" },
  );

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /missing\.env does not exist/);
});

test("production env checker validates file values without printing them", () => {
  const directory = mkdtempSync(join(tmpdir(), "thryftverse-env-check-"));
  const file = join(directory, ".env.production");
  const sentinel = "secret-value-that-must-not-appear";
  writeFileSync(file, `NODE_ENV=production\nAUTH_ACCESS_TOKEN_SECRET=${sentinel}\n`);

  try {
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", checker, "--production-file", file],
      { cwd: apiRoot, encoding: "utf8" },
    );
    const output = `${result.stdout}\n${result.stderr}`;

    assert.notEqual(result.status, 0);
    assert.match(output, /environment check \(production\)/i);
    assert.match(output, /AUTH_REFRESH_TOKEN_SECRET/);
    assert.doesNotMatch(output, new RegExp(sentinel));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("production env checker accepts a complete production file", () => {
  const directory = mkdtempSync(join(tmpdir(), "thryftverse-env-check-"));
  const file = join(directory, ".env.production");
  const values: Record<string, string> = {
    NODE_ENV: "development", // Explicit production-file mode must override this.
    APP_URL: "https://api.thryftverse.test",
    DATABASE_URL: "postgresql://service:password@db.internal/thryftverse",
    REDIS_URL: "rediss://redis.internal:6379",
    REDIS_QUEUE_URL: "rediss://redis-queue.internal:6379",
    REDIS_CACHE_URL: "rediss://redis-cache.internal:6379",
    KEY_SERVICE_URL: "https://keys.internal",
    KEY_SERVICE_CLIENT_TOKEN: "k".repeat(40),
    KEY_SERVICE_ADMIN_TOKEN: "a".repeat(40),
    S3_ENDPOINT: "https://objects.internal",
    S3_PUBLIC_ENDPOINT: "https://cdn.thryftverse.test",
    S3_ACCESS_KEY: "service-access-key",
    S3_SECRET_KEY: "s".repeat(40),
    S3_BUCKET: "thryftverse-media",
    S3_CDN_BASE_URL: "https://cdn.thryftverse.test",
    AUTH_ACCESS_TOKEN_SECRET: "x".repeat(48),
    AUTH_REFRESH_TOKEN_SECRET: "y".repeat(48),
    API_SECURITY_ADMIN_TOKEN: "z".repeat(48),
    API_INTERNAL_SERVICE_TOKEN: "i".repeat(48),
    DECISION_SERVICE_TOKEN: "d".repeat(48),
    ENCRYPTION_KEY: "e".repeat(48),
    ONEZE_ATTESTATION_SIGNING_SECRET: "o".repeat(48),
    ONEZE_FX_PROVIDER_URL: "https://fx.thryftverse.test/latest",
    ONEZE_FX_PROVIDER_API_KEY: "fx-provider-test-key",
    ONEZE_FX_SYNC_ENABLED: "true",
    KYC_DEFAULT_VENDOR: "stripe_identity",
    KYC_RETURN_URL: "https://thryftverse.test/compliance/kyc-complete",
    KYC_WEBHOOK_SECRET: `whsec_${"k".repeat(32)}`,
    MODERATION_PROVIDER: "sightengine",
    API_ENABLE_MOCK_WEBHOOKS: "false",
    AUTH_EXPOSE_DEVELOPMENT_ARTIFACTS: "false",
    MEDIA_PROCESSING_ENABLED: "true",
    MEDIA_PUBLICATION_GATE_ENABLED: "true",
    API_RATE_LIMIT_MAX: "140",
    API_RATE_LIMIT_WINDOW: "1 minute",
    STRIPE_SECRET_KEY: "sk_live_test",
    STRIPE_PUBLISHABLE_KEY: "pk_live_test",
    STRIPE_WEBHOOK_SECRET: "whsec_test",
    PAYMENT_METADATA_HMAC_SECRET: "m".repeat(48),
    EASYSHIP_API_KEY: "easyship_test",
    EASYSHIP_WEBHOOK_SECRET: "easyship_webhook_test",
    ALERTING_WEBHOOK_URLS: "https://alerts.thryftverse.test/hooks/ops",
    MEILISEARCH_URL: "https://search.internal:7700",
    DSA_DB_API_TOKEN: "dsa-test-token",
    NCMEC_USERNAME: "ncmec-test-user",
    NCMEC_PASSWORD: "ncmec-test-password",
    NCMEC_ORG_ID: "ncmec-test-org",
  };
  writeFileSync(file, `${Object.entries(values).map(([key, value]) => `${key}=${value}`).join("\n")}\n`);

  try {
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", checker, "--production-file", file],
      { cwd: apiRoot, encoding: "utf8" },
    );
    const output = `${result.stdout}\n${result.stderr}`;

    assert.equal(result.status, 0, output);
    assert.match(output, /environment check \(production\)/i);
    assert.match(output, /Environment validation passed/);
    assert.doesNotMatch(output, /service-access-key|fx-provider-test-key|whsec_test/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
