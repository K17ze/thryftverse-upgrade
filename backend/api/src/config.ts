import 'dotenv/config';
import { assertProductionReadiness } from './lib/productionReadiness.js';
import { CREATOR_AUDIO_CONTENT_TYPES, MAX_CREATOR_AUDIO_UPLOAD_BYTES } from '../../../packages/domain/creatorAudioContract.js';

const nodeEnv = process.env.NODE_ENV ?? 'development';

assertProductionReadiness(process.env);

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function asBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) {
    return fallback;
  }
  return value.toLowerCase() === 'true';
}

function asNumber(value: string | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  return parsed;
}

function asIntegerInRange(
  name: string,
  value: string | undefined,
  fallback: number,
  minimum: number,
  maximum: number
): number {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}`);
  }
  return parsed;
}

function asRateLimitWindow(value: string | undefined): string {
  const resolved = value?.trim() || '1 minute';
  if (!/^\d+\s*(?:ms|millisecond|milliseconds|s|second|seconds|m|minute|minutes|h|hour|hours)$/i.test(resolved)) {
    throw new Error('API_RATE_LIMIT_WINDOW must be a positive duration such as "1 minute" or "30 seconds"');
  }
  return resolved;
}

function asCsvList(value: string | undefined): string[] {
  if (!value) {
    return [];
  }

  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function requiredSecret(name: string, developmentFallback: string): string {
  const raw = process.env[name]?.trim();
  if (raw) {
    return raw;
  }

  if (nodeEnv !== 'production') {
    return developmentFallback;
  }

  throw new Error(`Missing required secret environment variable: ${name}`);
}

export const config = {
  nodeEnv,
  port: asIntegerInRange('PORT', process.env.PORT, 4000, 1, 65_535),
  /**
   * Public HTTPS base URL of the API itself, used to build absolute callback
   * links (Stripe Connect onboarding/return URLs, magic-link emails, etc.).
   * In production this must be the public Koyeb / load-balancer URL.
   */
  appUrl: process.env.APP_URL?.trim() || `http://localhost:${Number(process.env.PORT ?? '4000')}`,
  /** Internal API origin for media worker callbacks. Defaults to APP_URL for
   * older deployments; split this when APP_URL is the public website URL. */
  mediaProcessingCallbackUrl: process.env.MEDIA_PROCESSING_CALLBACK_URL?.trim() || undefined,
  host: process.env.API_HOST?.trim() || '0.0.0.0',
  /** Browser Web Push is disabled until a complete VAPID key pair is configured. */
  webPushVapidPublicKey: process.env.WEB_PUSH_VAPID_PUBLIC_KEY?.trim() || null,
  webPushVapidPrivateKey: process.env.WEB_PUSH_VAPID_PRIVATE_KEY?.trim() || null,
  webPushVapidSubject: process.env.WEB_PUSH_VAPID_SUBJECT?.trim() || null,
  databaseUrl: required('DATABASE_URL'),
  databaseReplicaUrl: process.env.DATABASE_REPLICA_URL?.trim() || undefined,
  databasePoolMax: asIntegerInRange('DATABASE_POOL_MAX', process.env.DATABASE_POOL_MAX, 20, 1, 200),
  databasePoolIdleTimeoutMs: asIntegerInRange(
    'DATABASE_POOL_IDLE_TIMEOUT_MS',
    process.env.DATABASE_POOL_IDLE_TIMEOUT_MS,
    30_000,
    1_000,
    600_000
  ),
  databasePoolConnectionTimeoutMs: asIntegerInRange(
    'DATABASE_POOL_CONNECTION_TIMEOUT_MS',
    process.env.DATABASE_POOL_CONNECTION_TIMEOUT_MS,
    10_000,
    500,
    120_000
  ),
  databaseStatementTimeoutMs: asIntegerInRange(
    'DATABASE_STATEMENT_TIMEOUT_MS',
    process.env.DATABASE_STATEMENT_TIMEOUT_MS,
    30_000,
    1_000,
    300_000
  ),
  databaseQueryTimeoutMs: asIntegerInRange(
    'DATABASE_QUERY_TIMEOUT_MS',
    process.env.DATABASE_QUERY_TIMEOUT_MS,
    35_000,
    1_000,
    360_000
  ),
  redisUrl: required('REDIS_URL', 'redis://localhost:6379'),
  redisQueueUrl: required('REDIS_QUEUE_URL', required('REDIS_URL', 'redis://localhost:6379')),
  redisCacheUrl: required('REDIS_CACHE_URL', required('REDIS_URL', 'redis://localhost:6379')),
  pgbouncerEnabled: asBoolean(process.env.PGBOUNCER_ENABLED, false),
  pgbouncerPort: asIntegerInRange('PGBOUNCER_PORT', process.env.PGBOUNCER_PORT, 6432, 1, 65_535),
  keyServiceUrl: required('KEY_SERVICE_URL', 'http://localhost:4100'),
  keyServiceClientToken: requiredSecret('KEY_SERVICE_CLIENT_TOKEN', 'local-key-client-token'),
  keyServiceAdminToken: requiredSecret('KEY_SERVICE_ADMIN_TOKEN', 'local-key-admin-token'),
  s3Endpoint: required('S3_ENDPOINT', 'http://localhost:9000'),
  s3PublicEndpoint: required('S3_PUBLIC_ENDPOINT', process.env.S3_ENDPOINT ?? 'http://localhost:9000'),
  s3Region: required('S3_REGION', 'us-east-1'),
  s3AccessKey: required('S3_ACCESS_KEY', 'minioadmin'),
  s3SecretKey: required('S3_SECRET_KEY', 'minioadmin'),
  s3Bucket: required('S3_BUCKET', 'thryftverse-media'),
  s3ForcePathStyle: asBoolean(process.env.S3_FORCE_PATH_STYLE, true),
  s3CdnBaseUrl:
    process.env.S3_CDN_BASE_URL?.trim()
    || process.env.S3_PUBLIC_ENDPOINT?.trim()
    || 'http://localhost:9000',
  s3AllowedContentTypes: asCsvList(process.env.S3_ALLOWED_CONTENT_TYPES).length > 0
    ? asCsvList(process.env.S3_ALLOWED_CONTENT_TYPES).map((entry) => entry.toLowerCase())
    : [
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/gif',
        'image/heic',
        'image/heif',
        'video/mp4',
        'video/quicktime',
        'video/x-m4v',
        // Shared creator audio format contract. The backend decodes at
        // finalization to verify container/codec; extension trust is not enough.
        ...CREATOR_AUDIO_CONTENT_TYPES,
        'application/pdf',
        ...(nodeEnv === 'production' ? [] : ['text/plain']),
      ],
  s3MaxImageUploadBytes: asIntegerInRange(
    'S3_MAX_IMAGE_UPLOAD_BYTES',
    process.env.S3_MAX_IMAGE_UPLOAD_BYTES,
    20 * 1024 * 1024,
    1_024,
    100 * 1024 * 1024
  ),
  s3MaxVideoUploadBytes: asIntegerInRange(
    'S3_MAX_VIDEO_UPLOAD_BYTES',
    process.env.S3_MAX_VIDEO_UPLOAD_BYTES,
    100 * 1024 * 1024,
    1_024,
    500 * 1024 * 1024
  ),
  s3MaxDocumentUploadBytes: asIntegerInRange(
    'S3_MAX_DOCUMENT_UPLOAD_BYTES',
    process.env.S3_MAX_DOCUMENT_UPLOAD_BYTES,
    10 * 1024 * 1024,
    1_024,
    50 * 1024 * 1024
  ),
  // Voice messages — separate from documents. A 2-minute voice message at
  // HIGH_QUALITY AAC is ~1–2 MB; 16 MB comfortably covers 2 minutes with
  // headroom for higher bitrates, while bounding decompression/decoding abuse.
  s3MaxAudioUploadBytes: asIntegerInRange(
    'S3_MAX_AUDIO_UPLOAD_BYTES',
    process.env.S3_MAX_AUDIO_UPLOAD_BYTES,
    MAX_CREATOR_AUDIO_UPLOAD_BYTES,
    1_024,
    64 * 1024 * 1024
  ),
  s3PresignTtlSeconds: asIntegerInRange(
    'S3_PRESIGN_TTL_SECONDS',
    process.env.S3_PRESIGN_TTL_SECONDS,
    10 * 60,
    60,
    60 * 60
  ),
  mediaProcessingEnabled: asBoolean(
    process.env.MEDIA_PROCESSING_ENABLED,
    false,
  ),
  mediaPublicationGateEnabled: asBoolean(
    process.env.MEDIA_PUBLICATION_GATE_ENABLED,
    nodeEnv === 'production',
  ),
  decisionServiceUrl:
    process.env.DECISION_SERVICE_URL?.trim()
    || process.env.ML_SERVICE_URL?.trim()
    || 'http://localhost:8000',
  decisionServiceTimeoutMs: asIntegerInRange(
    'DECISION_SERVICE_TIMEOUT_MS',
    process.env.DECISION_SERVICE_TIMEOUT_MS,
    2_500,
    100,
    30_000
  ),
  decisionServiceToken: requiredSecret(
    'DECISION_SERVICE_TOKEN',
    'local-decision-service-token'
  ),
  /**
   * Fraud shadow scoring (Phase 6). When enabled, every fraud check also
   * scores the event with the shadow ML model (via the ml-service) and logs
   * both scores to fraud_scoring_ledger for offline comparison. The shadow
   * score NEVER affects the user-facing fraud decision — the rule engine
   * remains the champion until the shadow model is promoted via the model
   * artifact registry (migration 144).
   */
  fraudShadowEnabled: asBoolean(
    process.env.FRAUD_SHADOW_ENABLED,
    false,
  ),
  fraudShadowTimeoutMs: asIntegerInRange(
    'FRAUD_SHADOW_TIMEOUT_MS',
    process.env.FRAUD_SHADOW_TIMEOUT_MS,
    1_500,
    100,
    10_000,
  ),
  /**
   * FR-09: Governed IP reputation provider selection.
   *
   * - 'noop'      — no provider; returns `unknown` for every IP (default,
   *                  never fabricates a clean verdict).
   * - 'spur'      — Spur context API (requires SPUR_API_KEY).
   * - 'maxmind'   — local MaxMind GeoIP2/GeoLite2 database lookup
   *                  (requires MAXMIND_DB_PATH and the `maxmind` npm pkg).
   * - 'composite' — query both Spur and MaxMind in parallel and merge.
   *
   * When set to 'noop' (the default) the system is honest about not having
   * threat-intel data rather than fabricating reputation. See
   * `src/lib/ipReputationProviders.ts` for the concrete implementations.
   */
  ipReputationProvider:
    (process.env.IP_REPUTATION_PROVIDER?.trim().toLowerCase() || 'noop') as
      | 'spur' | 'maxmind' | 'composite' | 'noop',
  /** Spur API key. Required when ipReputationProvider is 'spur' or 'composite'. */
  spurApiKey: process.env.SPUR_API_KEY?.trim() || null,
  /**
   * Filesystem path to a MaxMind GeoLite2-City / GeoIP2 database file.
   * Required when ipReputationProvider is 'maxmind' or 'composite'.
   * The `maxmind` npm package must be installed separately.
   */
  maxmindDbPath: process.env.MAXMIND_DB_PATH?.trim() || null,
  authAccessTokenSecret: requiredSecret('AUTH_ACCESS_TOKEN_SECRET', 'dev-only-access-secret-change-me'),
  authRefreshTokenSecret: requiredSecret('AUTH_REFRESH_TOKEN_SECRET', 'dev-only-refresh-secret-change-me'),
  /**
   * JWT signing algorithm. Defaults to HS256 for backward compatibility.
   * Set to 'EdDSA' in production to use Ed25519 asymmetric keys.
   * Generate a key pair with:
   *   node -e "const { generateKeyPairSync } = require('crypto'); const { privateKey, publicKey } = generateKeyPairSync('ed25519'); console.log(privateKey.export({ type: 'pkcs8', format: 'pem' })); console.log(publicKey.export({ type: 'spki', format: 'pem' }));"
   */
  jwtAlgorithm: (process.env.JWT_ALGORITHM?.trim() || 'HS256') as 'HS256' | 'EdDSA',
  jwtEd25519PrivateKey: process.env.JWT_ED25519_PRIVATE_KEY?.trim() || '',
  jwtEd25519PublicKey: process.env.JWT_ED25519_PUBLIC_KEY?.trim() || '',
  authAccessTokenTtlSeconds: asNumber(process.env.AUTH_ACCESS_TOKEN_TTL_SECONDS, 15 * 60),
  authRefreshTokenTtlSeconds: asNumber(process.env.AUTH_REFRESH_TOKEN_TTL_SECONDS, 30 * 24 * 60 * 60),
  /**
   * Refresh-rotation leeway (OAuth 2.0 BCP / Auth0 semantics). A just-rotated
   * refresh token may be exchanged once more within this window to absorb
   * benign races — two browser tabs rotating at once, or a client retrying
   * after the rotation response was lost. Beyond the window, presenting a
   * revoked token is a reuse signal and the whole token family + session is
   * revoked.
   */
  authRefreshRotationLeewaySeconds: asNumber(process.env.AUTH_REFRESH_ROTATION_LEEWAY_SECONDS, 60),
  authPasswordHashCost: asNumber(process.env.AUTH_PASSWORD_HASH_COST, 12),
  authPasswordResetTokenTtlSeconds: asNumber(process.env.AUTH_PASSWORD_RESET_TOKEN_TTL_SECONDS, 20 * 60),
  authMagicLinkTtlSeconds: asNumber(process.env.AUTH_MAGIC_LINK_TTL_SECONDS, 15 * 60),
  authMagicLinkBaseUrl:
    process.env.AUTH_MAGIC_LINK_BASE_URL?.trim() || 'thryftverse://auth/magic-link',
  authPasswordResetBaseUrl:
    process.env.AUTH_PASSWORD_RESET_BASE_URL?.trim() || 'thryftverse://auth/reset-password',
  authOtpTtlSeconds: asNumber(process.env.AUTH_OTP_TTL_SECONDS, 5 * 60),
  authOtpMaxAttempts: asNumber(process.env.AUTH_OTP_MAX_ATTEMPTS, 5),
  // ── Email verification (onboarding/auth closure) ──────────────────────
  // Longer TTL than the login-critical tokens (magic link 15m, reset 20m):
  // a verification token never grants access — it only sets
  // users.email_verified_at — so the cost of a longer window is bounded
  // while the user-friendliness cost of a short one (link dead by the time
  // the mailbox is checked) is not. 24h matches the industry norm for
  // account email verification.
  authEmailVerificationTtlSeconds: asNumber(process.env.AUTH_EMAIL_VERIFICATION_TOKEN_TTL_SECONDS, 24 * 60 * 60),
  // Deep link the verification email carries — consumed by the app's
  // VerifyEmail screen (thryftverse://auth/verify-email?token=…), same
  // grammar as the password-reset link.
  authEmailVerificationBaseUrl:
    process.env.AUTH_EMAIL_VERIFICATION_BASE_URL?.trim() || 'thryftverse://auth/verify-email',
  // ── WebAuthn / Passkeys (AUTH-017) ────────────────────────────────────
  // The RP name shown to users in the passkey prompt. The RP ID is derived
  // from the app URL's hostname. In production, set WEBAUTHN_RP_ID to the
  // naked domain (e.g. "thryftverse.com") and WEBAUTHN_ORIGINS to the
  // allowed origins (comma-separated, including the mobile app's origin
  // if using app links).
  webauthnRpName: process.env.WEBAUTHN_RP_NAME?.trim() || 'Thryftverse',
  webauthnRpId:
    process.env.WEBAUTHN_RP_ID?.trim()
    || new URL(process.env.APP_URL?.trim() || 'http://localhost:4000').hostname,
  webauthnOrigins: asCsvList(process.env.WEBAUTHN_ORIGINS).length > 0
    ? asCsvList(process.env.WEBAUTHN_ORIGINS)
    : [process.env.APP_URL?.trim() || 'http://localhost:4000'],
  authEmailProvider:
    process.env.AUTH_EMAIL_PROVIDER?.trim().toLowerCase()
    || (nodeEnv === 'production' ? 'resend' : 'log'),
  authExposeDevelopmentArtifacts: asBoolean(process.env.AUTH_EXPOSE_DEVELOPMENT_ARTIFACTS, false),
  authEmailFrom: process.env.AUTH_EMAIL_FROM?.trim() || null,
  resendApiKey: process.env.RESEND_API_KEY?.trim() || null,
  brevoApiKey: process.env.BREVO_API_KEY?.trim() || null,
  openAiApiKey: process.env.OPENAI_API_KEY?.trim() || null,
  openAiBaseUrl: process.env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1',
  openAiAgentDefaultModel: process.env.OPENAI_AGENT_DEFAULT_MODEL?.trim() || 'gpt-5.6-terra',
  openAiAgentMaxOutputTokens: asNumber(process.env.OPENAI_AGENT_MAX_OUTPUT_TOKENS, 900),
  openAiAgentTimeoutMs: asNumber(process.env.OPENAI_AGENT_TIMEOUT_MS, 30_000),
  /**
   * Creator-document speech-to-text (creator_transcription queue). Uses the
   * OpenAI-compatible /audio/transcriptions endpoint at openAiBaseUrl with
   * openAiApiKey — the same credentials as the agent runtime; deployments
   * without OPENAI_API_KEY honestly report transcription as unavailable.
   */
  creatorTranscriptionModel: process.env.CREATOR_TRANSCRIPTION_MODEL?.trim() || 'whisper-1',
  creatorTranscriptionTimeoutMs: asNumber(process.env.CREATOR_TRANSCRIPTION_TIMEOUT_MS, 180_000),
  /**
   * AES-256-GCM vault key for provider_connections.encrypted_key. This is a
   * dedicated secret — it must never fall back to OPENAI_API_KEY (rotating or
   * leaking the provider key would silently corrupt every stored credential).
   */
  encryptionKey: requiredSecret('ENCRYPTION_KEY', 'dev-only-provider-key-encryption-secret-32b!'),
  aiUsagePricingVersion: process.env.AI_USAGE_PRICING_VERSION?.trim() || 'unconfigured',
  openAiInputCostMicrousdPerMillionTokens: asNumber(
    process.env.OPENAI_INPUT_COST_MICROUSD_PER_MILLION_TOKENS,
    0
  ),
  openAiOutputCostMicrousdPerMillionTokens: asNumber(
    process.env.OPENAI_OUTPUT_COST_MICROUSD_PER_MILLION_TOKENS,
    0
  ),
  /**
   * Platform-wide daily AI spend cap in micro-USD (R113). 0 = disabled
   * — an unconfigured budget is honestly reported as "no cap", never
   * silently treated as infinite.
   */
  aiDailyBudgetMicrousd: asNumber(process.env.AI_DAILY_BUDGET_MICROUSD, 0),
  /**
   * Micro-USD reserved against the daily budget at admission time, per
   * admitted request (audit: concurrent-burst overshoot). The reservation
   * is taken atomically inside the quota Lua script, then reconciled
   * against the real provider cost when the usage event is recorded —
   * overshoot is bounded by (actual − reservation) per in-flight request
   * rather than by the full cost of every concurrent request.
   * 0 = derive from the configured pricing rates (a nominal input-token
   * estimate + OPENAI_AGENT_MAX_OUTPUT_TOKENS). Explicitly set this when
   * real workloads are consistently larger than the derived estimate.
   */
  aiSpendReservationMicrousd: asNumber(process.env.AI_SPEND_RESERVATION_MICROUSD, 0),
  apiSecurityAdminToken: requiredSecret('API_SECURITY_ADMIN_TOKEN', 'local-security-admin-token'),
  apiInternalServiceToken: requiredSecret('API_INTERNAL_SERVICE_TOKEN', 'local-internal-service-token'),
  apiEnableMockWebhooks: asBoolean(process.env.API_ENABLE_MOCK_WEBHOOKS, false),
  apiRateLimitMax: asIntegerInRange(
    'API_RATE_LIMIT_MAX',
    process.env.API_RATE_LIMIT_MAX,
    140,
    1,
    100_000
  ),
  apiRateLimitWindow: asRateLimitWindow(process.env.API_RATE_LIMIT_WINDOW),
  corsAllowedOrigins: asCsvList(process.env.CORS_ALLOWED_ORIGINS),
  authRateLimitMax: asIntegerInRange(
    'AUTH_RATE_LIMIT_MAX',
    process.env.AUTH_RATE_LIMIT_MAX,
    10,
    1,
    10_000
  ),
  authRateLimitWindowMs: asIntegerInRange(
    'AUTH_RATE_LIMIT_WINDOW_MS',
    process.env.AUTH_RATE_LIMIT_WINDOW_MS,
    900_000,
    1_000,
    86_400_000
  ),
  outboxDrainIntervalMs: asIntegerInRange(
    'OUTBOX_DRAIN_INTERVAL_MS',
    process.env.OUTBOX_DRAIN_INTERVAL_MS,
    5_000,
    1_000,
    60_000
  ),
  kycDefaultVendor: required('KYC_DEFAULT_VENDOR', 'stripe_identity'),
  kycVerificationBaseUrl:
    process.env.KYC_VERIFICATION_BASE_URL?.trim()
    || 'https://verify.thryftverse.local/session',
  kycReturnUrl:
    process.env.KYC_RETURN_URL?.trim()
    || (nodeEnv !== 'production' ? 'thryftverse://compliance/kyc-complete' : null),
  kycWebhookSecret: process.env.KYC_WEBHOOK_SECRET?.trim() || null,
  paymentWebhookToleranceSeconds: asNumber(process.env.PAYMENT_WEBHOOK_TOLERANCE_SECONDS, 300),
  googleOAuthClientIds: asCsvList(process.env.GOOGLE_OAUTH_CLIENT_IDS),
  appleOAuthAudience: process.env.APPLE_OAUTH_AUDIENCE?.trim() || null,
  stripeSecretKey: process.env.STRIPE_SECRET_KEY,
  stripePublishableKey: process.env.STRIPE_PUBLISHABLE_KEY?.trim() || null,
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
  stripeApplePayMerchantIdentifier:
    process.env.STRIPE_APPLE_PAY_MERCHANT_IDENTIFIER?.trim() || null,
  stripeGooglePayEnabled: asBoolean(process.env.STRIPE_GOOGLE_PAY_ENABLED, false),
  stripeMerchantCountryCode:
    process.env.STRIPE_MERCHANT_COUNTRY_CODE?.trim().toUpperCase() || 'GB',
  paymentMetadataHmacSecret: requiredSecret(
    'PAYMENT_METADATA_HMAC_SECRET',
    'dev-only-payment-metadata-hmac-secret'
  ),
  razorpayKeyId: process.env.RAZORPAY_KEY_ID,
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET,
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET,
  mollieApiKey: process.env.MOLLIE_API_KEY,
  mollieWebhookSecret: process.env.MOLLIE_WEBHOOK_SECRET,
  flutterwaveSecretKey: process.env.FLUTTERWAVE_SECRET_KEY,
  flutterwaveWebhookSecret: process.env.FLUTTERWAVE_WEBHOOK_SECRET,
  tapSecretKey: process.env.TAP_SECRET_KEY,
  tapWebhookSecret: process.env.TAP_WEBHOOK_SECRET,
  wiseApiKey: process.env.WISE_API_KEY,
  wiseWebhookSecret: process.env.WISE_WEBHOOK_SECRET,
  wiseApiBaseUrl: process.env.WISE_API_BASE_URL?.trim() || 'https://api.wise.com',
  wisePlatformProfileId: process.env.WISE_PLATFORM_PROFILE_ID?.trim() || null,
  wisePlatformRecipientAccountId: process.env.WISE_PLATFORM_RECIPIENT_ACCOUNT_ID?.trim() || null,
  wisePlatformTransferReferencePrefix:
    process.env.WISE_PLATFORM_TRANSFER_REFERENCE_PREFIX?.trim() || 'THRYFTVERSE SWEEP',
  buyerProtectionHoldHours: asIntegerInRange(
    'BUYER_PROTECTION_HOLD_HOURS',
    process.env.BUYER_PROTECTION_HOLD_HOURS,
    48,
    0,
    168
  ),
  payoutDefaultMinimumGbp: asNumber(
    process.env.PAYOUT_DEFAULT_MINIMUM_GBP,
    10
  ),
  payoutNewSellerReservePct: asNumber(
    process.env.PAYOUT_NEW_SELLER_RESERVE_PCT,
    10
  ),
  payoutNewSellerReserveReleaseDays: asIntegerInRange(
    'PAYOUT_NEW_SELLER_RESERVE_RELEASE_DAYS',
    process.env.PAYOUT_NEW_SELLER_RESERVE_RELEASE_DAYS,
    14,
    0,
    90
  ),
  payoutNewSellerThreshold: asIntegerInRange(
    'PAYOUT_NEW_SELLER_THRESHOLD',
    process.env.PAYOUT_NEW_SELLER_THRESHOLD,
    10,
    0,
    1000
  ),
  // Per-seller risk-tier reserve percentages (P3.5). Applied in addition to
  // the new-seller rolling reserve — the escrow release logic uses the higher
  // of the new-seller reserve and the tier reserve.
  sellerRiskTierElevatedReservePct: asNumber(
    process.env.SELLER_RISK_TIER_ELEVATED_RESERVE_PCT,
    5
  ),
  sellerRiskTierHighReservePct: asNumber(
    process.env.SELLER_RISK_TIER_HIGH_RESERVE_PCT,
    15
  ),
  // ── Checkout hold (listing_checkout_reservations, migration 067) ─────────
  /**
   * How long a direct-checkout listing hold stays live. The value is added to
   * the database clock at the instant the reservation row is written, because
   * everything that reads the deadline evaluates it against `NOW()` - the
   * new-checkout reconcile (`status = 'active' AND expires_at <= NOW()`), the
   * reservation sweep (routes/listingOffers.ts), the bundle-evidence
   * predicates (lib/orderPricing.ts:263, :533) and the pay path. It used to be
   * a `Date.now() + 30 * 60_000` literal inside POST /orders, which let an API
   * host whose clock runs ahead of the database create an order whose hold was
   * already expired - the app showing "Item held until 14:32" on an order the
   * first pay attempt answers 410 CHECKOUT_RESERVATION_EXPIRED for.
   */
  checkoutReservationTtlSeconds: asIntegerInRange(
    'CHECKOUT_RESERVATION_TTL_SECONDS',
    process.env.CHECKOUT_RESERVATION_TTL_SECONDS,
    30 * 60,
    60,
    24 * 60 * 60
  ),
  // ── Order verification (O3 — verification_records, migration 355) ──────
  /**
   * Server-owned auto-include threshold for checkout verification —
   * replaces the fixture-only AUTHENTICATION_THRESHOLD_GBP the web client
   * previously owned. `orders.subtotal_gbp >= threshold` creates a
   * remote_check VerificationRecord inside the order transaction even when
   * the buyer left the toggle off.
   */
  verificationAutoIncludeGbp: asNumber(
    process.env.VERIFICATION_AUTO_INCLUDE_GBP,
    150
  ),
  /** A listing-level verified record stays consumable by checkout for this
   *  window — mirrors the 1-year certificate TTL in authenticationPipeline. */
  verificationBadgeValidityDays: asIntegerInRange(
    'VERIFICATION_BADGE_VALIDITY_DAYS',
    process.env.VERIFICATION_BADGE_VALIDITY_DAYS,
    365,
    1,
    3650
  ),
  /** remote_check verdict SLA — "within 2 business days of paid". */
  verificationSlaBusinessDays: asIntegerInRange(
    'VERIFICATION_SLA_BUSINESS_DAYS',
    process.env.VERIFICATION_SLA_BUSINESS_DAYS,
    2,
    1,
    15
  ),
  /** Escalated verdict SLA — "5 business days" after QA escalation. */
  verificationEscalatedSlaBusinessDays: asIntegerInRange(
    'VERIFICATION_ESCALATED_SLA_BUSINESS_DAYS',
    process.env.VERIFICATION_ESCALATED_SLA_BUSINESS_DAYS,
    5,
    1,
    30
  ),
  /** Buyer decision window on differs_* verdicts (Vestiaire 72h). */
  verificationBuyerDecisionWindowHours: asIntegerInRange(
    'VERIFICATION_BUYER_DECISION_WINDOW_HOURS',
    process.env.VERIFICATION_BUYER_DECISION_WINDOW_HOURS,
    72,
    1,
    24 * 30
  ),
  /** Periodic verification SLA sweep cadence (mark breaches, close windows,
   *  heal orphan flags). */
  verificationSlaSweepIntervalMs: asIntegerInRange(
    'VERIFICATION_SLA_SWEEP_INTERVAL_MS',
    process.env.VERIFICATION_SLA_SWEEP_INTERVAL_MS,
    5 * 60 * 1000,
    30_000,
    60 * 60 * 1000
  ),
  paypalClientId: process.env.PAYPAL_CLIENT_ID?.trim() || null,
  paypalClientSecret: process.env.PAYPAL_CLIENT_SECRET?.trim() || null,
  paypalApiBaseUrl:
    process.env.PAYPAL_API_BASE_URL?.trim()
    || (process.env.NODE_ENV === 'production'
      ? 'https://api-m.paypal.com'
      : 'https://api-m.sandbox.paypal.com'),
  personaApiKey: process.env.PERSONA_API_KEY?.trim() || null,
  personaTemplateId: process.env.PERSONA_TEMPLATE_ID?.trim() || null,
  personaWebhookSecret: process.env.PERSONA_WEBHOOK_SECRET?.trim() || null,
  personaApiBaseUrl:
    process.env.PERSONA_API_BASE_URL?.trim() || 'https://withpersona.com/api/v1',
  onfidoApiKey: process.env.ONFIDO_API_KEY?.trim() || null,
  onfidoWebhookToken: process.env.ONFIDO_WEBHOOK_TOKEN?.trim() || null,
  onfidoApiBaseUrl:
    process.env.ONFIDO_API_BASE_URL?.trim() || 'https://api.onfido.com/v3.5',
  webhookIpAllowlistEnabled:
    process.env.WEBHOOK_IP_ALLOWLIST_ENABLED?.trim().toLowerCase() === 'true',
  webhookAllowlistedIpRanges:
    (process.env.WEBHOOK_ALLOWLISTED_IP_RANGES?.trim() ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  evriApiKey: process.env.EVRI_API_KEY?.trim() || process.env.SHIPPING_EVRI_API_KEY?.trim() || null,
  evriApiBaseUrl:
    process.env.EVRI_API_BASE_URL?.trim() || process.env.SHIPPING_EVRI_API_URL?.trim() || null,
  evriWebhookSecret:
    process.env.EVRI_WEBHOOK_SECRET?.trim() || process.env.SHIPPING_EVRI_WEBHOOK_SECRET?.trim() || null,
  delhiveryApiKey:
    process.env.DELHIVERY_API_KEY?.trim() || process.env.SHIPPING_DELHIVERY_API_KEY?.trim() || null,
  delhiveryApiBaseUrl:
    process.env.DELHIVERY_API_BASE_URL?.trim()
    || process.env.SHIPPING_DELHIVERY_API_URL?.trim()
    || null,
  delhiveryWebhookSecret:
    process.env.DELHIVERY_WEBHOOK_SECRET?.trim()
    || process.env.SHIPPING_DELHIVERY_WEBHOOK_SECRET?.trim()
    || null,
  dhlApiKey: process.env.DHL_API_KEY?.trim() || process.env.SHIPPING_DHL_API_KEY?.trim() || null,
  dhlApiBaseUrl:
    process.env.DHL_API_BASE_URL?.trim() || process.env.SHIPPING_DHL_API_URL?.trim() || null,
  dhlWebhookSecret:
    process.env.DHL_WEBHOOK_SECRET?.trim() || process.env.SHIPPING_DHL_WEBHOOK_SECRET?.trim() || null,
  aramexApiKey:
    process.env.ARAMEX_API_KEY?.trim() || process.env.SHIPPING_ARAMEX_API_KEY?.trim() || null,
  aramexApiBaseUrl:
    process.env.ARAMEX_API_BASE_URL?.trim() || process.env.SHIPPING_ARAMEX_API_URL?.trim() || null,
  aramexWebhookSecret:
    process.env.ARAMEX_WEBHOOK_SECRET?.trim() || process.env.SHIPPING_ARAMEX_WEBHOOK_SECRET?.trim() || null,
  easyshipApiKey:
    process.env.EASYSHIP_API_KEY?.trim() || process.env.SHIPPING_EASYSHIP_API_KEY?.trim() || null,
  easyshipApiBaseUrl:
    process.env.EASYSHIP_API_BASE_URL?.trim()
    || process.env.SHIPPING_EASYSHIP_API_URL?.trim()
    || 'https://public-api.easyship.com/2024-09',
  easyshipWebhookSecret:
    process.env.EASYSHIP_WEBHOOK_SECRET?.trim()
    || process.env.SHIPPING_EASYSHIP_WEBHOOK_SECRET?.trim()
    || null,
  shippingFallbackLabelBaseUrl:
    process.env.SHIPPING_FALLBACK_LABEL_BASE_URL?.trim() || 'https://thryftverse.com/mock-shipping',
  dailyPayoutVelocityLimitGbp: asNumber(process.env.DAILY_PAYOUT_VELOCITY_LIMIT_GBP, 2000),
  payoutManualReviewThresholdGbp: asNumber(process.env.PAYOUT_MANUAL_REVIEW_THRESHOLD_GBP, 500),
  reconciliationScheduleUtcHour: asNumber(process.env.RECONCILIATION_SCHEDULE_UTC_HOUR, 2),
  reconciliationMismatchThresholdGbp: asNumber(process.env.RECONCILIATION_MISMATCH_THRESHOLD_GBP, 1),
  reconciliationCriticalMismatchThresholdGbp: asNumber(
    process.env.RECONCILIATION_CRITICAL_MISMATCH_THRESHOLD_GBP,
    10
  ),
  platformRevenueSweepGateway: process.env.PLATFORM_REVENUE_SWEEP_GATEWAY?.trim().toLowerCase() || null,
  platformRevenueSweepRequireExternalTransfer: asBoolean(
    process.env.PLATFORM_REVENUE_SWEEP_REQUIRE_EXTERNAL_TRANSFER,
    false
  ),
  platformRevenueSweepIntervalMs: asNumber(process.env.PLATFORM_REVENUE_SWEEP_INTERVAL_MS, 6 * 60 * 60 * 1000),
  retentionSweepIntervalMs: asNumber(process.env.RETENTION_SWEEP_INTERVAL_MS, 24 * 60 * 60 * 1000),
  // ── Auto-feedback defaults ──────────────────────────────────────────
  // Platform convention: buyer silence resolves to automatic positive
  // feedback after 14 days; seller dispatch SLA defaults to 3 days when an
  // order predates the purchase-time rights snapshot. The sweep runs
  // hourly — the window is day-granularity, so one pass per hour is ample.
  autoFeedbackWindowDays: asNumber(process.env.AUTO_FEEDBACK_WINDOW_DAYS, 14),
  // Fail fast on out-of-range values — an AUTO_FEEDBACK_RATING outside 1-5
  // would violate the order_reviews CHECK constraint and roll back every
  // hourly sweep transaction silently.
  autoFeedbackRating: asIntegerInRange('AUTO_FEEDBACK_RATING', process.env.AUTO_FEEDBACK_RATING, 5, 1, 5),
  dispatchSlaDefaultDays: asNumber(process.env.DISPATCH_SLA_DEFAULT_DAYS, 3),
  autoFeedbackSweepIntervalMs: asNumber(
    process.env.AUTO_FEEDBACK_SWEEP_INTERVAL_MS,
    60 * 60 * 1000
  ),
  analyticsAggregationIntervalMs: asNumber(process.env.ANALYTICS_AGGREGATION_INTERVAL_MS, 15 * 60 * 1000),
  opsAlertIntervalMs: asNumber(process.env.OPS_ALERT_INTERVAL_MS, 60_000),
  alertingWebhookUrls: asCsvList(process.env.ALERTING_WEBHOOK_URLS ?? process.env.ALERTING_WEBHOOK_URL),
  alertingAdminUserIds: asCsvList(process.env.ALERTING_ADMIN_USER_IDS),
  onezeSupplyDriftThresholdIze: asNumber(process.env.ONEZE_SUPPLY_DRIFT_THRESHOLD_IZE, 10),
  onezeOperatorToken: process.env.ONEZE_OPERATOR_TOKEN,
  onezeReservePolicyEnabled: asBoolean(process.env.ONEZE_RESERVE_POLICY_ENABLED, false),
  onezeReserveRatioMin: asNumber(process.env.ONEZE_RESERVE_RATIO_MIN, 0.3),
  onezeReserveRatioMax: asNumber(process.env.ONEZE_RESERVE_RATIO_MAX, 0.6),
  onezeOperationalReserveUnits: asNumber(process.env.ONEZE_OPERATIONAL_RESERVE_UNITS, 0),
  expoPushApiUrl: process.env.EXPO_PUSH_API_URL ?? 'https://exp.host/--/api/v2/push/send',
  pushDefaultChannel: process.env.PUSH_DEFAULT_CHANNEL ?? 'default',
  sentryDsn: process.env.SENTRY_DSN,
  sentryTracesSampleRate: asNumber(process.env.SENTRY_TRACES_SAMPLE_RATE, 0.15),
  otelEnabled: asBoolean(process.env.OTEL_ENABLED, true),
  otelExporterOtlpHttpUrl:
    process.env.OTEL_EXPORTER_OTLP_HTTP_URL ?? 'http://localhost:4318/v1/traces',
  auctionSweepIntervalMs: asNumber(process.env.AUCTION_SWEEP_INTERVAL_MS, 30_000),
  // ── Auction anti-sniping (extended bidding) ─────────────────────────
  // eBay-parity final-window extension: a committed bid landing inside
  // the trigger window pushes ends_at out by the extension step, at most
  // maxExtensions times per lot. These are the platform defaults
  // POST /auctions applies when the seller omits the antiSniping block —
  // per-auction overrides persist on the auctions row so a seller can
  // opt out or retune without a redeploy. Convention: 5-minute trigger
  // window, 5-minute extension step, capped at 10 extensions.
  auctionAntiSnipingEnabledDefault: asBoolean(
    process.env.AUCTION_ANTI_SNIPING_ENABLED,
    true,
  ),
  auctionAntiSnipingWindowSeconds: asIntegerInRange(
    'AUCTION_ANTI_SNIPING_WINDOW_SECONDS',
    process.env.AUCTION_ANTI_SNIPING_WINDOW_SECONDS,
    300,
    5,
    3600,
  ),
  auctionAntiSnipingExtensionSeconds: asIntegerInRange(
    'AUCTION_ANTI_SNIPING_EXTENSION_SECONDS',
    process.env.AUCTION_ANTI_SNIPING_EXTENSION_SECONDS,
    300,
    5,
    3600,
  ),
  auctionAntiSnipingMaxExtensions: asIntegerInRange(
    'AUCTION_ANTI_SNIPING_MAX_EXTENSIONS',
    process.env.AUCTION_ANTI_SNIPING_MAX_EXTENSIONS,
    10,
    0,
    100,
  ),
  // Live-lot auto-close is second-granularity: lots run 30s–30min windows and
  // viewers see a live countdown, so the sweep must tick well under a minute.
  liveLotSweepIntervalMs: asNumber(process.env.LIVE_LOT_SWEEP_INTERVAL_MS, 5_000),
  coOwnOrderExpirySweepIntervalMs: asNumber(process.env.COOWN_ORDER_EXPIRY_SWEEP_INTERVAL_MS, 30_000),
  coOwnAlertEvaluatorIntervalMs: asNumber(process.env.COOWN_ALERT_EVALUATOR_INTERVAL_MS, 60_000),
  coOwnDripExecutionIntervalMs: asNumber(process.env.COOWN_DRIP_EXECUTION_INTERVAL_MS, 300_000),
  onezeReconcileIntervalMs: asNumber(process.env.ONEZE_RECONCILE_INTERVAL_MS, 60 * 60 * 1000),
  onezeFxSyncEnabled: asBoolean(process.env.ONEZE_FX_SYNC_ENABLED, true),
  onezeFxSyncIntervalMs: asNumber(process.env.ONEZE_FX_SYNC_INTERVAL_MS, 300_000),
  onezeFxProviderUrl:
    process.env.ONEZE_FX_PROVIDER_URL?.trim() || 'https://api.exchangerate.host/latest',
  onezeFxProviderApiKey: process.env.ONEZE_FX_PROVIDER_API_KEY?.trim() || null,
  onezeFxProviderBaseCurrency: process.env.ONEZE_FX_PROVIDER_BASE_CURRENCY?.trim().toUpperCase() || 'USD',
  fxQuoteTtlSeconds: asNumber(process.env.FX_QUOTE_TTL_SECONDS, 60),
  fxSpreadBps: asNumber(process.env.FX_SPREAD_BPS, 50),
  /**
   * Escape hatch for quote creation while the provider feed is degraded:
   * when true, createFxQuote persists quotes resolved from stale rates
   * (flagged rate_stale) instead of rejecting them with FX_RATE_STALE/503.
   */
  fxAllowStaleQuotes: asBoolean(process.env.FX_ALLOW_STALE_QUOTES, false),
  onezeAutoAdjustEnabled: asBoolean(process.env.ONEZE_AUTO_ADJUST_ENABLED, false),
  onezeAutoAdjustIntervalMs: asNumber(process.env.ONEZE_AUTO_ADJUST_INTERVAL_MS, 60 * 60 * 1000),
  onezeAutoAdjustStepBps: asNumber(process.env.ONEZE_AUTO_ADJUST_STEP_BPS, 50),
  onezeAutoAdjustLookbackHours: asNumber(process.env.ONEZE_AUTO_ADJUST_LOOKBACK_HOURS, 24),
  onezeAutoAdjustHighStressThreshold: asNumber(process.env.ONEZE_AUTO_ADJUST_HIGH_STRESS_THRESHOLD, 0.85),
  onezeAutoAdjustLowStressThreshold: asNumber(process.env.ONEZE_AUTO_ADJUST_LOW_STRESS_THRESHOLD, 0.35),
  onezeAutoAdjustHighRedemptionRate: asNumber(process.env.ONEZE_AUTO_ADJUST_HIGH_REDEMPTION_RATE, 0.8),
  onezeAutoAdjustLowRedemptionRate: asNumber(process.env.ONEZE_AUTO_ADJUST_LOW_REDEMPTION_RATE, 0.25),
  onezeMintQuoteTtlSeconds: asNumber(process.env.ONEZE_MINT_QUOTE_TTL_SECONDS, 60),
  onezeMintPaymentGraceSeconds: asNumber(process.env.ONEZE_MINT_PAYMENT_GRACE_SECONDS, 5 * 60),
  onezeWithdrawalQuoteTtlSeconds: asNumber(process.env.ONEZE_WITHDRAWAL_QUOTE_TTL_SECONDS, 60),
  onezeWithdrawalInstantLimitUnits: asNumber(process.env.ONEZE_WITHDRAWAL_INSTANT_LIMIT_UNITS, 20_000),
  onezeTravelRuleThresholdUnits: asNumber(process.env.ONEZE_TRAVEL_RULE_THRESHOLD_UNITS, 11_000),
  onezeDailyAttestationIntervalMs: asNumber(
    process.env.ONEZE_DAILY_ATTESTATION_INTERVAL_MS,
    24 * 60 * 60 * 1000
  ),
  onezeAttestationSigningSecret: requiredSecret(
    'ONEZE_ATTESTATION_SIGNING_SECRET',
    'dev-only-oneze-attestation-signing-secret'
  ),
  onezeAttestationSigningKeyId:
    process.env.ONEZE_ATTESTATION_SIGNING_KEY_ID?.trim() || 'v1',
  // ── Meilisearch — full-text search ─────────────────────────────────
  meilisearchUrl: process.env.MEILISEARCH_URL?.trim() || 'http://localhost:7700',
  // Canonical var is MEILISEARCH_KEY (used by searchAdapter/searchSync/
  // vectorSearch/meilisearchConfig); MEILISEARCH_API_KEY kept as a legacy
  // fallback so existing deploys keep working.
  meilisearchApiKey:
    process.env.MEILISEARCH_KEY?.trim() ||
    process.env.MEILISEARCH_API_KEY?.trim() ||
    '',
  meilisearchIndexPrefix: process.env.MEILISEARCH_INDEX_PREFIX?.trim() || 'thryftverse_',
  // ── Content moderation ─────────────────────────────────────────────
  moderationProvider: process.env.MODERATION_PROVIDER?.trim() || 'mock',
  moderationThreshold: parseFloat(process.env.MODERATION_THRESHOLD || '0.8'),
  moderationReviewThreshold: parseFloat(process.env.MODERATION_REVIEW_THRESHOLD || '0.5'),
  // ── SMS (Twilio) ───────────────────────────────────────────────────
  smsProvider: process.env.SMS_PROVIDER?.trim() || 'log',
  twilioAccountSid: process.env.TWILIO_ACCOUNT_SID?.trim() || '',
  twilioAuthToken: process.env.TWILIO_AUTH_TOKEN?.trim() || '',
  twilioFromNumber: process.env.TWILIO_FROM_NUMBER?.trim() || '',
  twilioMessagingServiceSid: process.env.TWILIO_MESSAGING_SERVICE_SID?.trim() || '',
  // ── Live streaming (LiveKit) ───────────────────────────────────────
  liveStreamProvider: process.env.LIVE_STREAM_PROVIDER?.trim() || 'mock',
  livekitUrl: process.env.LIVEKIT_URL?.trim() || '',
  livekitApiKey: process.env.LIVEKIT_API_KEY?.trim() || '',
  livekitApiSecret: process.env.LIVEKIT_API_SECRET?.trim() || '',
  // ── LiveKit per-lot clip egress (W29-F) ─────────────────────────────
  // Per-lot clip capture is OFF unless LIVEKIT_EGRESS_ENABLED=true AND the
  // LiveKit credentials above are set. Unconfigured installs get the
  // disabled no-op provider and receipts report truthful states — no clip
  // URL is ever fabricated.
  livekitEgressEnabled: asBoolean(process.env.LIVEKIT_EGRESS_ENABLED, false),
  // Object-key prefix for the EncodedFileOutput filepath of each lot clip.
  livekitEgressFilePrefix:
    process.env.LIVEKIT_EGRESS_FILE_PREFIX?.trim() || 'live-lot-clips',
  // ── LiveKit egress cloud output (W30-C) ─────────────────────────────
  // A per-lot clip only yields a fetchable URL when the egress writes to
  // object storage. When all four of bucket/region/access-key/secret are
  // set, the EncodedFileOutput carries an S3Upload so the clip lands in
  // the bucket and the egress_ended webhook reports a real location.
  // Unset or partial → the plain local file output is kept and clip_url
  // honestly stays absent (receipts report 'pending'/'no_recording').
  livekitEgressS3Bucket: process.env.LIVEKIT_EGRESS_S3_BUCKET?.trim() || '',
  livekitEgressS3Region: process.env.LIVEKIT_EGRESS_S3_REGION?.trim() || '',
  livekitEgressS3AccessKey: process.env.LIVEKIT_EGRESS_S3_ACCESS_KEY?.trim() || '',
  livekitEgressS3Secret: process.env.LIVEKIT_EGRESS_S3_SECRET?.trim() || '',
  // Optional — set only for S3-compatible stores (Cloudflare R2,
  // Backblaze B2, MinIO); leave empty for AWS S3.
  livekitEgressS3Endpoint: process.env.LIVEKIT_EGRESS_S3_ENDPOINT?.trim() || '',
  // Path-style bucket addressing — required by MinIO and some
  // S3-compatible stores behind a custom endpoint. Default: virtual-hosted.
  livekitEgressS3ForcePathStyle: asBoolean(
    process.env.LIVEKIT_EGRESS_S3_FORCE_PATH_STYLE,
    false
  ),
  presenceHeartbeatIntervalMs: asNumber(process.env.PRESENCE_HEARTBEAT_INTERVAL_MS, 15_000),
  presenceTtlSeconds: asNumber(process.env.PRESENCE_TTL_SECONDS, 30),
  // ── Live sale receipts (W28-A) ─────────────────────────────────────
  // How long an order's sale-moment clip stays retrievable after the lot
  // sold (days). The receipt API withholds the clip URL past this window.
  saleReceiptRetentionDays: asIntegerInRange(
    'SALE_RECEIPT_RETENTION_DAYS',
    process.env.SALE_RECEIPT_RETENTION_DAYS,
    60,
    1,
    365
  ),
  // ── Workforce / Ops Console ─────────────────────────────────────────
  // Separate identity plane for the operations console. Consumer JWTs
  // (audience "thryftverse-app") are cryptographically rejected by ops
  // routes. Workforce tokens use audience "thryftverse-ops".
  opsConsoleEnabled: asBoolean(process.env.OPS_CONSOLE_ENABLED, nodeEnv !== 'production'),
  opsConsoleCorsOrigins: asCsvList(process.env.OPS_CONSOLE_CORS_ORIGINS),
  workforceSessionIdleTtlSeconds: asIntegerInRange(
    'WORKFORCE_SESSION_IDLE_TTL_SECONDS',
    process.env.WORKFORCE_SESSION_IDLE_TTL_SECONDS,
    1800,
    60,
    86_400
  ),
  workforceSessionAbsoluteTtlSeconds: asIntegerInRange(
    'WORKFORCE_SESSION_ABSOLUTE_TTL_SECONDS',
    process.env.WORKFORCE_SESSION_ABSOLUTE_TTL_SECONDS,
    28800,
    900,
    604_800
  ),
  workforceStepUpMaxAgeSeconds: asIntegerInRange(
    'WORKFORCE_STEP_UP_MAX_AGE_SECONDS',
    process.env.WORKFORCE_STEP_UP_MAX_AGE_SECONDS,
    300,
    30,
    3600
  ),
  opsPiiRevealTtlSeconds: asIntegerInRange(
    'OPS_PII_REVEAL_TTL_SECONDS',
    process.env.OPS_PII_REVEAL_TTL_SECONDS,
    300,
    30,
    3600
  ),
};

// ── Startup validation for critical secrets ──────────────
// The `requiredSecret()` helper above already fails fast in production for
// secrets that have development fallbacks. `assertProductionReadiness()` (called
// at the top of this module) covers required-presence, development-default
// detection, minimum-length, and provider-set completeness checks.
//
// The checks below cover conditional requirements that depend on other config
// values and therefore must run after the config object is fully resolved.

if (nodeEnv === 'production') {
  // When email delivery is set to Resend, both the API key and a verified
  // from-address are mandatory — otherwise transactional emails (magic links,
  // password resets, OTPs) silently fail.
  if (config.authEmailProvider === 'resend') {
    if (!config.resendApiKey) {
      throw new Error(
        'RESEND_API_KEY is required in production when AUTH_EMAIL_PROVIDER is "resend"'
      );
    }
    if (!config.authEmailFrom) {
      throw new Error(
        'AUTH_EMAIL_FROM is required in production when AUTH_EMAIL_PROVIDER is "resend"'
      );
    }
  }

  // Sentry DSN is strongly recommended in production for error tracking.
  // This is a warning, not a hard failure, to allow staged rollouts.
  if (!config.sentryDsn) {
    console.warn(
      '[security] SENTRY_DSN is not set — production error tracking is disabled.'
    );
  }
}
