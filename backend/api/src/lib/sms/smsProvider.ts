/**
 * SMS provider abstraction for transactional text messages.
 *
 * Supports Twilio as the primary provider with a log-only fallback for
 * development. The provider is selected via the SMS_PROVIDER environment
 * variable ('twilio' | 'log').
 *
 * Used for:
 * - Order status updates (shipped, delivered)
 * - Delivery exception alerts
 * - Security verification codes (2FA backup)
 * - Critical account notifications
 */

import { logger } from '../logger.js';

export interface SmsMessage {
  to: string;
  body: string;
  /** Optional sender ID override (defaults to configured sender) */
  from?: string;
  /** Optional metadata for delivery tracking */
  metadata?: Record<string, string>;
}

export interface SmsResult {
  success: boolean;
  messageId?: string;
  error?: string;
  provider: string;
}

export interface SmsProvider {
  readonly name: string;
  send(message: SmsMessage): Promise<SmsResult>;
}

/**
 * Provider error bodies can echo the recipient number back (e.g. Twilio
 * 21211 "Invalid 'To' Phone Number: +…"). `SmsResult.error` is logged by
 * callers through fields the shared pino redact list does not cover, so
 * strip the recipient — and its digits-only form — before the error
 * propagates (audit: SMS PII in logs).
 */
function redactRecipientFromProviderError(text: string, recipient: string): string {
  let safe = text;
  if (recipient.length >= 8) {
    safe = safe.split(recipient).join('[recipient]');
  }
  const digitsOnly = recipient.replace(/\D/g, '');
  if (digitsOnly.length >= 8) {
    safe = safe.split(digitsOnly).join('[recipient]');
  }
  return safe.slice(0, 500);
}

// ── Log provider (development only) ──────────────────────────────────

export class LogSmsProvider implements SmsProvider {
  readonly name = 'log';

  async send(message: SmsMessage): Promise<SmsResult> {
    // The log provider cannot deliver anything — it exists so local
    // development can complete flows that need an out-of-band code.
    // Outside explicit development/test it would silently drop
    // notifications (including security codes) while reporting success,
    // so report an honest failure and let callers surface the outage
    // (audit: SMS fail-open).
    const nodeEnv = process.env.NODE_ENV ?? 'development';
    if (nodeEnv !== 'development' && nodeEnv !== 'test') {
      logger.error(
        { provider: this.name, nodeEnv, bodyLength: message.body.length },
        'sms.provider.log_provider_outside_development',
      );
      return {
        success: false,
        error: 'SMS log provider cannot deliver messages outside development',
        provider: this.name,
      };
    }

    // Dev/test-only full-content log so developers can read the
    // code/OTP. Logged as the message string because the shared pino
    // redact list censors `*.body` object fields — an object field
    // would render the OTP unreadable. Unreachable in staging/production
    // — the branch above returns first, so recipient numbers and message
    // bodies never reach shared log sinks.
    logger.info(`sms.provider.log_send to=${message.to} body=${message.body}`);
    return {
      success: true,
      messageId: `log_${Date.now()}`,
      provider: 'log',
    };
  }
}

// ── Twilio provider ───────────────────────────────────────────────────

export class TwilioSmsProvider implements SmsProvider {
  readonly name = 'twilio';
  private readonly accountSid: string;
  private readonly authToken: string;
  private readonly fromNumber: string;
  private readonly messagingServiceSid?: string;

  constructor(config: {
    accountSid: string;
    authToken: string;
    fromNumber?: string;
    messagingServiceSid?: string;
  }) {
    this.accountSid = config.accountSid;
    this.authToken = config.authToken;
    this.fromNumber = config.fromNumber ?? '';
    this.messagingServiceSid = config.messagingServiceSid;
  }

  async send(message: SmsMessage): Promise<SmsResult> {
    const from = message.from ?? this.messagingServiceSid ?? this.fromNumber;
    if (!from) {
      return {
        success: false,
        error: 'No sender configured (set TWILIO_FROM_NUMBER or TWILIO_MESSAGING_SERVICE_SID)',
        provider: 'twilio',
      };
    }

    const url = `https://api.twilio.com/2010-04-01/Accounts/${this.accountSid}/Messages.json`;
    const auth = Buffer.from(`${this.accountSid}:${this.authToken}`).toString('base64');

    const body = new URLSearchParams();
    body.append('To', message.to);
    body.append('From', from);
    body.append('Body', message.body);
    if (message.metadata) {
      body.append('StatusCallback', message.metadata.callbackUrl ?? '');
    }

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
        // Bound the call — a hung Twilio connection must not hold the
        // request (and its recovery challenge) open indefinitely.
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        const errorText = await response.text();
        return {
          success: false,
          error: `Twilio API error ${response.status}: ${redactRecipientFromProviderError(errorText, message.to)}`,
          provider: 'twilio',
        };
      }

      const data = await response.json() as { sid?: string; error_code?: number; error_message?: string };
      if (data.error_code) {
        return {
          success: false,
          error: `Twilio error ${data.error_code}: ${redactRecipientFromProviderError(data.error_message ?? '', message.to)}`,
          provider: 'twilio',
        };
      }

      return {
        success: true,
        messageId: data.sid,
        provider: 'twilio',
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown Twilio error',
        provider: 'twilio',
      };
    }
  }
}

// ── Unconfigured provider (misconfiguration) ─────────────────────────

/**
 * Returned when SMS_PROVIDER=twilio is selected but credentials are
 * absent. Every send reports failure so callers surface the outage —
 * previously this silently fell back to the log provider, which
 * reported success while delivering nothing.
 */
export class UnconfiguredSmsProvider implements SmsProvider {
  readonly name = 'unconfigured';

  async send(_message: SmsMessage): Promise<SmsResult> {
    return {
      success: false,
      error: 'SMS provider is not configured',
      provider: this.name,
    };
  }
}

// ── Factory ───────────────────────────────────────────────────────────

let cachedProvider: SmsProvider | null = null;

/**
 * Create or return the cached SMS provider based on environment variables.
 *
 * Environment variables:
 * - SMS_PROVIDER: 'twilio' | 'log' (default: 'log')
 * - TWILIO_ACCOUNT_SID: Twilio account SID
 * - TWILIO_AUTH_TOKEN: Twilio auth token
 * - TWILIO_FROM_NUMBER: Sender phone number
 * - TWILIO_MESSAGING_SERVICE_SID: Optional messaging service SID
 */
export function getSmsProvider(): SmsProvider {
  if (cachedProvider) return cachedProvider;

  const providerType = process.env.SMS_PROVIDER ?? 'log';

  if (providerType === 'twilio') {
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const fromNumber = process.env.TWILIO_FROM_NUMBER;
    const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;

    if (!accountSid || !authToken) {
      // Surface the misconfiguration through the structured logger
      // (metadata only — never the token values) and fail honestly so
      // callers can alert/retry instead of dropping the message.
      logger.error(
        {
          provider: 'twilio',
          missing: [
            ...(!accountSid ? ['TWILIO_ACCOUNT_SID'] : []),
            ...(!authToken ? ['TWILIO_AUTH_TOKEN'] : []),
          ],
        },
        'sms.provider.twilio_credentials_missing',
      );
      cachedProvider = new UnconfiguredSmsProvider();
      return cachedProvider;
    }

    cachedProvider = new TwilioSmsProvider({
      accountSid,
      authToken,
      fromNumber,
      messagingServiceSid,
    });
  } else {
    cachedProvider = new LogSmsProvider();
  }

  return cachedProvider;
}

/**
 * Send an SMS message using the configured provider.
 */
export async function sendSms(message: SmsMessage): Promise<SmsResult> {
  return getSmsProvider().send(message);
}
