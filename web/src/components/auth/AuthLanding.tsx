'use client';

/**
 * /auth — auth landing. Tabs to the sub-flows, email continue (→ signup
 * with the address prefilled), quiet social paths, passkey + magic-link
 * sign-in in live mode, terms line. Mirrors the native AuthLandingScreen
 * affordances: one email path, real OAuth when provisioned, a passkey
 * link, and a sign-in-by-email-link entry.
 */

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { AuthShell } from '@/components/auth/AuthShell';
import { AuthField } from '@/components/auth/AuthField';
import { SocialButtons } from '@/components/auth/SocialButtons';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useSession } from '@/lib/session/SessionProvider';
import { DATA_MODE } from '@/lib/api/client';
import * as authService from '@/lib/api/services/auth';
import * as securityService from '@/lib/api/services/security';
import {
  isAppleOAuthConfigured,
  isGoogleOAuthConfigured,
  requestAppleIdentityToken,
  requestGoogleIdToken,
} from './oauthClients';
import { sanitizeReturnTo, withReturnTo } from './returnTo';

const EMAIL_RE = /^\S+@\S+\.\S+$/;

function AuthLandingInner() {
  const router = useRouter();
  const { signIn, refreshSession } = useSession();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [socialLoading, setSocialLoading] = useState<'google' | 'apple' | null>(null);
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [magicLink, setMagicLink] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [authError, setAuthError] = useState<string | null>(null);
  const isLive = DATA_MODE === 'live';
  // `?next=` carries the gated destination through the whole auth flow.
  const next = sanitizeReturnTo(useSearchParams().get('next'));

  // WebAuthn support reads `window` — probing during render would disagree
  // with the SSR pass, so the affordance waits for mount before it renders.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Capability gates — a path that can't run honestly doesn't render.
  const passkeySupported = mounted && isLive && securityService.isPasskeySupported();
  const googleConfigured = isLive && isGoogleOAuthConfigured();
  const appleConfigured = isLive && isAppleOAuthConfigured();
  const showSocialButtons = !isLive || googleConfigured || appleConfigured;

  const continueWithEmail = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = email.trim();
    // Empty continues to the signup form (it validates); invalid input
    // is caught here so the prefill never carries a bad address.
    if (normalized && !EMAIL_RE.test(normalized)) {
      setEmailError('Enter a valid email address');
      return;
    }
    router.push(
      withReturnTo(
        `/auth/signup${normalized ? `?email=${encodeURIComponent(normalized)}` : ''}`,
        next,
      ),
    );
  };

  // Fixture mode signs into the bundled demo member — the caption below
  // discloses exactly that. Live mode runs the real provider SDK for the
  // ID token, then the backend verifies it; either leg can fail honestly.
  const socialSignIn = (provider: 'google' | 'apple') => {
    if (!isLive) {
      setSocialLoading(provider);
      window.setTimeout(() => {
        signIn();
        router.push(next ?? '/');
      }, 700);
      return;
    }
    setSocialLoading(provider);
    setAuthError(null);
    const acquire = provider === 'google' ? requestGoogleIdToken : requestAppleIdentityToken;
    const exchange =
      provider === 'google'
        ? authService.loginWithGoogleIdToken
        : authService.loginWithAppleIdentityToken;
    void acquire()
      .then((token) => exchange(token))
      .then(() => refreshSession())
      .then(() => router.push(next ?? '/'))
      .catch((err: unknown) => {
        setAuthError(
          err instanceof Error ? err.message : 'Social sign-in failed. Try again.',
        );
      })
      .finally(() => setSocialLoading(null));
  };

  // Discoverable-credential (usernameless) passkey sign-in — same ceremony
  // as native: server options → authenticator → server verify → session.
  const passkeySignIn = () => {
    if (passkeyLoading) return;
    setPasskeyLoading(true);
    setAuthError(null);
    void securityService
      .loginWithPasskey()
      .then(() => refreshSession())
      .then(() => router.push(next ?? '/'))
      .catch((err: unknown) => {
        setAuthError(
          err instanceof Error ? err.message : 'Passkey sign-in failed. Try again.',
        );
      })
      .finally(() => setPasskeyLoading(false));
  };

  // Passwordless entry — reuses the email field; the link lands back on
  // /auth/magic-link which consumes it (and answers a 2FA challenge there
  // when the account demands one).
  const sendMagicLink = () => {
    const normalized = email.trim();
    if (!EMAIL_RE.test(normalized)) {
      setEmailError('Enter your email address to get a sign-in link');
      return;
    }
    setMagicLink('sending');
    setAuthError(null);
    void authService
      .requestMagicLink(normalized)
      .then(() => setMagicLink('sent'))
      .catch((err: unknown) => {
        setMagicLink('idle');
        setAuthError(
          err instanceof Error ? err.message : 'Could not send a sign-in link. Try again.',
        );
      });
  };

  const busy = socialLoading !== null || passkeyLoading || magicLink === 'sending';

  return (
    <AuthShell destination={next ?? '/'}>
      <nav aria-label="Account" className="flex gap-8 border-b border-border-subtle">
        <span
          aria-current="page"
          className="-mb-px border-b-2 border-text-primary pb-3 text-body font-semibold text-text-primary"
        >
          {/* Mobile canonical: the sign-up entry action reads "Create
              account" (signIn.createAccount), not "Sign up". */}
          Create account
        </span>
        <Link
          href={withReturnTo('/auth/login', next)}
          className="pressable -mb-px border-b-2 border-transparent pb-3 text-body text-text-secondary transition-colors hover:text-text-primary"
        >
          Log in
        </Link>
      </nav>

      {authError ? (
        <p role="alert" className="mt-6 text-caption text-danger-text">
          {authError}
        </p>
      ) : null}

      <form onSubmit={continueWithEmail} className="mt-8" noValidate>
        <AuthField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          error={emailError ?? undefined}
          onChange={(e) => {
            setEmail(e.target.value);
            setEmailError(null);
            setMagicLink('idle');
          }}
        />
        <Button type="submit" variant="primary" size="lg" fullWidth className="mt-4" disabled={busy}>
          Continue
        </Button>
        {isLive ? (
          magicLink === 'sent' ? (
            <p role="status" className="mt-3 text-caption text-text-muted">
              Check your inbox — a sign-in link is on its way to {email.trim()}.
            </p>
          ) : (
            <button
              type="button"
              onClick={sendMagicLink}
              disabled={busy}
              className="pressable mt-3 inline-flex min-h-11 items-center text-caption font-medium text-text-secondary transition-colors hover:text-text-primary disabled:opacity-50"
            >
              {magicLink === 'sending' ? 'Sending' : 'Email me a sign-in link instead'}
            </button>
          )
        ) : null}
      </form>

      {showSocialButtons ? (
        <>
          <div className="my-6 flex items-center gap-4" aria-hidden>
            <span className="h-px flex-1 bg-border-subtle" />
            <span className="text-caption text-text-muted">or</span>
            <span className="h-px flex-1 bg-border-subtle" />
          </div>

          <SocialButtons
            loading={socialLoading}
            providers={{
              google: !isLive || googleConfigured,
              apple: !isLive || appleConfigured,
            }}
            onGoogle={() => socialSignIn('google')}
            onApple={() => socialSignIn('apple')}
          />
          {!isLive ? (
            <p className="mt-3 text-caption text-text-muted">
              Demo preview — no real Google/Apple sign-in runs; continuing
              signs you into the bundled demo member.
            </p>
          ) : null}
        </>
      ) : (
        <p className="mt-6 text-caption text-text-muted">
          Google and Apple sign-in aren&rsquo;t set up on this deployment —
          continue with email, a sign-in link, or a passkey.
        </p>
      )}

      {passkeySupported ? (
        <button
          type="button"
          onClick={passkeySignIn}
          disabled={busy}
          className="pressable mt-6 inline-flex min-h-11 items-center gap-2 text-body font-medium text-text-secondary transition-colors hover:text-text-primary disabled:opacity-50"
        >
          <Icon name="fingerprint" size={18} />
          {passkeyLoading ? 'Waiting for your device' : 'Sign in with a passkey'}
        </button>
      ) : null}

      <p className="mt-8 text-caption text-text-muted">
        By continuing, you agree to our{' '}
        <a
          href="/terms"
          target="_blank"
          rel="noreferrer"
          className="font-medium text-text-secondary underline-offset-2 hover:text-text-primary hover:underline"
        >
          Terms
        </a>{' '}
        and{' '}
        <a
          href="/privacy"
          target="_blank"
          rel="noreferrer"
          className="font-medium text-text-secondary underline-offset-2 hover:text-text-primary hover:underline"
        >
          Privacy Policy
        </a>
        .
      </p>

      <p className="mt-6 text-body text-text-secondary">
        Already a member?{' '}
        <Link
          href={withReturnTo('/auth/login', next)}
          className="font-semibold text-text-primary hover:underline"
        >
          Log in
        </Link>
      </p>
    </AuthShell>
  );
}

export function AuthLanding() {
  // useSearchParams requires a Suspense boundary under static rendering.
  return (
    <Suspense fallback={null}>
      <AuthLandingInner />
    </Suspense>
  );
}
