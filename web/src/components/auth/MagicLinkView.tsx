'use client';

/**
 * /auth/magic-link — consumes the sign-in link the email carried
 * (`?token=&email=`). The backend does NOT consume the token when it
 * answers TWO_FACTOR_REQUIRED — the transaction rolls back — so a
 * 2FA-enabled account gets an inline authenticator/recovery-code step and
 * the same token retries with the code attached. Success persists the
 * session and resumes `?next=` (or home); anything else lands on an honest
 * failure state with a way back to sign in.
 */

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { AuthShell } from '@/components/auth/AuthShell';
import { AuthField } from '@/components/auth/AuthField';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useSession } from '@/lib/session/SessionProvider';
import { DATA_MODE } from '@/lib/api/client';
import * as authService from '@/lib/api/services/auth';
import { sanitizeReturnTo, withReturnTo } from './returnTo';

const TOTP_LENGTH = 6;
const isLive = DATA_MODE === 'live';

type Phase = 'consuming' | 'challenge' | 'failed';
type ChallengeMode = 'totp' | 'recovery';

function MagicLinkViewInner() {
  const router = useRouter();
  const { refreshSession } = useSession();
  const params = useSearchParams();
  const token = params.get('token');
  const email = params.get('email') ?? undefined;
  const next = sanitizeReturnTo(params.get('next'));

  const [phase, setPhase] = useState<Phase>('consuming');
  const [challengeMode, setChallengeMode] = useState<ChallengeMode>('totp');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | undefined>(undefined);
  const [failure, setFailure] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  // StrictMode re-runs the mount effect in dev — the token is single-use
  // server-side, so the first consume must be the only consume.
  const consumeStarted = useRef(false);

  const consume = (secondFactor?: { twoFactorCode?: string; recoveryCode?: string }) => {
    if (!token) return;
    setVerifying(true);
    setCodeError(undefined);
    void authService
      .consumeMagicLink({ token, ...(email ? { email } : {}), ...secondFactor })
      .then(() => refreshSession())
      .then(() => router.replace(next ?? '/'))
      .catch((err: unknown) => {
        if (authService.isTwoFactorChallengeError(err)) {
          // Credentials passed — swap to the second-factor step. A wrong
          // code lands here too (TWO_FACTOR_*_INVALID); stay on the step
          // and show the server's reason verbatim.
          setPhase('challenge');
          setCode('');
          setCodeError(err.code === 'TWO_FACTOR_REQUIRED' ? undefined : err.message);
          setVerifying(false);
          return;
        }
        setPhase('failed');
        setFailure(err instanceof Error ? err.message : 'This sign-in link did not work.');
        setVerifying(false);
      });
  };

  useEffect(() => {
    if (!isLive || consumeStarted.current) return;
    consumeStarted.current = true;
    if (!token) {
      setPhase('failed');
      setFailure('This link is missing its sign-in token.');
      return;
    }
    consume();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const submitChallenge = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = code.trim();
    if (challengeMode === 'totp' && trimmed.length < TOTP_LENGTH) {
      setCodeError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    if (challengeMode === 'recovery' && !trimmed) {
      setCodeError('Enter your recovery code.');
      return;
    }
    consume(
      challengeMode === 'recovery'
        ? { recoveryCode: trimmed }
        : { twoFactorCode: trimmed },
    );
  };

  const heading =
    phase === 'challenge'
      ? 'Two-factor authentication'
      : phase === 'failed'
        ? 'This sign-in link didn’t work'
        : 'Signing you in';
  const sub =
    phase === 'challenge'
      ? 'Enter the code from your authenticator app to finish signing in.'
      : phase === 'failed'
        ? (failure ?? 'This sign-in link did not work.')
        : !isLive
          ? 'Sign-in links need the live service — this build is running the demo dataset.'
          : 'Hold on while we check your link.';

  return (
    <AuthShell destination={next ?? '/'}>
      <Link
        href={withReturnTo('/auth', next)}
        className="pressable mb-10 inline-flex w-fit items-center gap-1.5 text-body text-text-secondary transition-colors hover:text-text-primary"
      >
        <Icon name="back" size={16} />
        Back
      </Link>

      <h1 className="text-screen-title text-text-primary">{heading}</h1>
      <p className="mt-1.5 text-body text-text-secondary">{sub}</p>

      {phase === 'consuming' && isLive ? (
        <p role="status" className="mt-8 text-caption text-text-muted">
          {verifying ? 'Verifying' : 'Working'}
        </p>
      ) : null}

      {phase === 'consuming' && !isLive ? (
        <p className="mt-8 text-body text-text-secondary">
          <Link href="/auth/login" className="font-semibold text-text-primary hover:underline">
            Go to log in
          </Link>
        </p>
      ) : null}

      {phase === 'challenge' ? (
        <form onSubmit={submitChallenge} className="mt-8 flex flex-col gap-4" noValidate>
          <AuthField
            key={challengeMode}
            label={challengeMode === 'recovery' ? 'Recovery code' : 'Authenticator code'}
            name={challengeMode === 'recovery' ? 'recovery-code' : 'two-factor-code'}
            type="text"
            inputMode={challengeMode === 'recovery' ? 'text' : 'numeric'}
            autoComplete="one-time-code"
            autoCapitalize={challengeMode === 'recovery' ? 'characters' : 'none'}
            autoCorrect="off"
            spellCheck={false}
            maxLength={challengeMode === 'recovery' ? 32 : 12}
            placeholder={challengeMode === 'recovery' ? 'XXXX-XXXX-XXXX-XXXX' : '000000'}
            autoFocus
            value={code}
            error={codeError}
            onChange={(e) => {
              setCode(e.target.value);
              setCodeError(undefined);
            }}
          />

          <div>
            <button
              type="button"
              onClick={() => {
                setChallengeMode((m) => (m === 'totp' ? 'recovery' : 'totp'));
                setCode('');
                setCodeError(undefined);
              }}
              className="pressable inline-flex min-h-11 items-center text-caption font-medium text-text-secondary transition-colors hover:text-text-primary"
            >
              {challengeMode === 'recovery' ? 'Use an authenticator code' : 'Use a recovery code'}
            </button>
          </div>

          <Button type="submit" variant="primary" size="lg" fullWidth disabled={verifying}>
            {verifying ? 'Verifying' : 'Verify'}
          </Button>
        </form>
      ) : null}

      {phase === 'failed' ? (
        <p className="mt-8 text-body text-text-secondary">
          Links expire after 15 minutes and only work once.{' '}
          <Link
            href={withReturnTo('/auth', next)}
            className="font-semibold text-text-primary hover:underline"
          >
            Request a new one
          </Link>
        </p>
      ) : null}
    </AuthShell>
  );
}

export function MagicLinkView() {
  // useSearchParams requires a Suspense boundary under static rendering.
  return (
    <Suspense fallback={null}>
      <MagicLinkViewInner />
    </Suspense>
  );
}
