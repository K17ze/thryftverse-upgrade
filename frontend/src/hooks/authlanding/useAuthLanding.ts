import { useCallback, useEffect, useState, useRef } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../navigation/types';
import { namespaceT } from '../../i18n/i18n';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Linking from 'expo-linking';
import { useStore } from '../../store/useStore';
import { consumeMagicLink, loginWithAppleIdentityToken, loginWithGoogleIdToken, type MagicLinkConsumeError } from '../../services/authApi';
import { getLatestUnresolvedBidIntent, type BidIntent } from '../../services/bidIntentStore';
import { generateAuthNonce } from '../../lib/authNonce';
import { authFailureMessage, isAuthTransportError } from '../../components/login/loginViewModels';
import { isPasskeySupported, loginWithPasskey } from '../../services/passkeyApi';
import { useAppleSignInAvailability } from '../login/useAppleSignInAvailability';

WebBrowser.maybeCompleteAuthSession();

function firstQueryParam(value: string | string[] | undefined): string | undefined {
  if (typeof value === 'string') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.find((entry) => typeof entry === 'string');
  }

  return undefined;
}

export function useAuthLanding() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const hasAppleSignIn = useAppleSignInAvailability();
  const hasPasskey = isPasskeySupported();
  const login = useStore((state) => state.login);
  const setTwoFactorEnabled = useStore((state) => state.setTwoFactorEnabled);
  const fetchMyProfile = useStore((state) => state.fetchMyProfile);
  const [socialLoading, setSocialLoading] = useState<'google' | 'apple' | 'passkey' | null>(null);
  const [isMagicLinkLoading, setIsMagicLinkLoading] = useState(false);
  const [isDevBypassLoading, setIsDevBypassLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const sessionExpiredNotice = useStore((state) => state.sessionExpiredNotice);
  const clearSessionExpiredNotice = useStore((state) => state.clearSessionExpiredNotice);
  const [magicLinkTwoFactorRequired, setMagicLinkTwoFactorRequired] = useState(false);
  // Retain the magic-link token + email for inline 2FA retry. The backend
  // does NOT consume the token when TWO_FACTOR_REQUIRED is returned (the
  // transaction rolls back), so the same token can be retried with a 2FA code.
  const magicLinkTokenRef = useRef<string | null>(null);
  const magicLinkEmailRef = useRef<string | undefined>(undefined);
  const [magicLinkTwoFactorCode, setMagicLinkTwoFactorCode] = useState('');
  const [magicLinkRecoveryCode, setMagicLinkRecoveryCode] = useState('');
  const [magicLinkUseRecovery, setMagicLinkUseRecovery] = useState(false);
  const [isMagicLinkTwoFactorVerifying, setIsMagicLinkTwoFactorVerifying] = useState(false);
  const [magicLinkTwoFactorError, setMagicLinkTwoFactorError] = useState<string | null>(null);

  // Forced sign-out (refresh-token failure) lands here after the navigator
  // remount — surface the reason once via the existing error banner, then
  // clear the flag so a manual visit doesn't re-announce it.
  useEffect(() => {
    if (sessionExpiredNotice) {
      const t = namespaceT('auth');
      setAuthError(t('signIn.sessionExpired'));
      clearSessionExpiredNotice();
    }
  }, [sessionExpiredNotice, clearSessionExpiredNotice]);

  // The session-death resume line: a bid whose POST was lost to a dead
  // session left an unresolved record (services/bidIntentStore) — the
  // navigator remount destroyed the sheet that would have reconciled it.
  // Read once on mount: the line states the interruption truthfully and
  // points at checking after sign-in, where the lookup-by-key path
  // resolves the actual outcome.
  const [bidIntentResume, setBidIntentResume] = useState<BidIntent | null>(null);
  useEffect(() => {
    setBidIntentResume(getLatestUnresolvedBidIntent());
  }, []);

  // Prevent crash when OAuth client IDs are not configured in dev builds
  const hasGoogleOAuth = Boolean(
    process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID ||
    process.env.EXPO_PUBLIC_GOOGLE_OAUTH_ANDROID_CLIENT_ID ||
    process.env.EXPO_PUBLIC_GOOGLE_OAUTH_IOS_CLIENT_ID ||
    process.env.EXPO_PUBLIC_GOOGLE_OAUTH_WEB_CLIENT_ID
  );

  const [googleRequest, googleResponse, promptGoogleAuth] = Google.useIdTokenAuthRequest({
    clientId: process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID || 'dev-client-id-placeholder',
    iosClientId: process.env.EXPO_PUBLIC_GOOGLE_OAUTH_IOS_CLIENT_ID,
    androidClientId: process.env.EXPO_PUBLIC_GOOGLE_OAUTH_ANDROID_CLIENT_ID || 'dev-android-client-id-placeholder',
    webClientId: process.env.EXPO_PUBLIC_GOOGLE_OAUTH_WEB_CLIENT_ID });

  const handleMagicLink = useCallback(
    async (url: string | null) => {
      if (!url) {
        return;
      }

      const parsed = Linking.parse(url);
      const normalizedPath = (parsed.path ?? '').replace(/^\/+/, '').toLowerCase();
      const isExpectedMagicPath = normalizedPath === 'auth/magic-link' || normalizedPath === 'magic-link';
      if (!isExpectedMagicPath) {
        return;
      }

      const token = firstQueryParam(parsed.queryParams?.token as string | string[] | undefined);
      const email = firstQueryParam(parsed.queryParams?.email as string | string[] | undefined);

      if (!token) {
        return;
      }

      // Persist token + email for the inline 2FA retry path.
      magicLinkTokenRef.current = token;
      magicLinkEmailRef.current = email;

      setIsMagicLinkLoading(true);
      try {
        const result = await consumeMagicLink({
          token,
          email });
        login(result.storeUser);
        setTwoFactorEnabled(result.user.twoFactorEnabled);
        navigation.replace('MainTabs');
      } catch (error) {
        // The backend does NOT consume the magic-link token when
        // TWO_FACTOR_REQUIRED is returned (the transaction rolls back), so
        // the same token can be retried with a 2FA code. Show an inline
        // 2FA challenge instead of redirecting to password login.
        const t = namespaceT('auth');
        const magicLinkError = error as MagicLinkConsumeError;
        if (magicLinkError.code === 'TWO_FACTOR_REQUIRED') {
          setMagicLinkTwoFactorRequired(true);
          setMagicLinkTwoFactorError(null);
          setMagicLinkTwoFactorCode('');
          setMagicLinkRecoveryCode('');
          setMagicLinkUseRecovery(false);
        } else if (isAuthTransportError(magicLinkError)) {
          // Offline / rate-limited — name the real failure instead of
          // blaming the link.
          setAuthError(authFailureMessage(magicLinkError, magicLinkError.message));
        } else {
          setAuthError(t('errors.magicLinkFailed', { message: (error as Error).message }));
        }
      } finally {
        setIsMagicLinkLoading(false);
      }
    },
    [login, navigation, setTwoFactorEnabled]
  );

  const handleVerifyMagicLinkTwoFactor = useCallback(async () => {
    const token = magicLinkTokenRef.current;
    if (!token || isMagicLinkTwoFactorVerifying) {
      return;
    }

    const t = namespaceT('auth');
    const twoFactorCode = magicLinkTwoFactorCode.trim();
    const recoveryCode = magicLinkRecoveryCode.trim();

    if (magicLinkUseRecovery) {
      if (!recoveryCode) {
        setMagicLinkTwoFactorError(t('twoFactor.recoveryRequired'));
        return;
      }
    } else {
      if (twoFactorCode.length < 6) {
        setMagicLinkTwoFactorError(t('twoFactor.authenticatorRequired'));
        return;
      }
    }

    setMagicLinkTwoFactorError(null);
    setIsMagicLinkTwoFactorVerifying(true);

    try {
      const result = await consumeMagicLink({
        token,
        email: magicLinkEmailRef.current,
        twoFactorCode: magicLinkUseRecovery ? undefined : twoFactorCode,
        recoveryCode: magicLinkUseRecovery ? recoveryCode : undefined });
      login(result.storeUser);
      setTwoFactorEnabled(result.user.twoFactorEnabled);
      navigation.replace('MainTabs');
    } catch (error) {
      // Token is not consumed on TWO_FACTOR_REQUIRED — keep it so the
      // user can retry with a corrected code.
      setMagicLinkTwoFactorError(authFailureMessage(error, t('twoFactor.verifyFailed')));
    } finally {
      setIsMagicLinkTwoFactorVerifying(false);
    }
  }, [
    isMagicLinkTwoFactorVerifying,
    login,
    magicLinkRecoveryCode,
    magicLinkTwoFactorCode,
    magicLinkUseRecovery,
    navigation,
    setTwoFactorEnabled,
  ]);

  const cancelMagicLinkTwoFactor = useCallback(() => {
    setMagicLinkTwoFactorRequired(false);
    setMagicLinkTwoFactorCode('');
    setMagicLinkRecoveryCode('');
    setMagicLinkUseRecovery(false);
    setMagicLinkTwoFactorError(null);
    magicLinkTokenRef.current = null;
    magicLinkEmailRef.current = undefined;
  }, []);

  useEffect(() => {
    void (async () => {
      const initialUrl = await Linking.getInitialURL();
      await handleMagicLink(initialUrl);
    })();

    const subscription = Linking.addEventListener('url', ({ url }) => {
      void handleMagicLink(url);
    });

    return () => {
      subscription.remove();
    };
  }, [handleMagicLink]);

  useEffect(() => {
    if (!googleResponse) {
      return;
    }

    if (googleResponse.type !== 'success') {
      setSocialLoading(null);
      return;
    }

    const tokenFromAuth = googleResponse.authentication?.idToken;
    const tokenFromParams = typeof googleResponse.params?.id_token === 'string'
      ? googleResponse.params.id_token
      : null;
    const idToken = tokenFromAuth ?? tokenFromParams;

    const t = namespaceT('auth');
    if (!idToken) {
      setSocialLoading(null);
      setAuthError(t('errors.googleFailed', { message: t('errors.googleTokenUnavailable') }));
      return;
    }

    void (async () => {
      try {
        const result = await loginWithGoogleIdToken(idToken);
        login(result.storeUser);
        setTwoFactorEnabled(result.user.twoFactorEnabled);
        navigation.replace('MainTabs');
      } catch (error) {
        // Offline / rate-limited failures name themselves rather than
        // blaming the Google hand-off.
        setAuthError(
          isAuthTransportError(error)
            ? authFailureMessage(error, (error as Error).message)
            : t('errors.googleFailed', { message: (error as Error).message }),
        );
      } finally {
        setSocialLoading(null);
      }
    })();
  }, [googleResponse, login, navigation, setTwoFactorEnabled]);

  const handleGoogleSignIn = async () => {
    if (socialLoading || isMagicLinkLoading) {
      return;
    }

    const t = namespaceT('auth');
    if (!googleRequest) {
      setAuthError(t('errors.googleNotConfigured'));
      return;
    }

    setSocialLoading('google');

    try {
      const response = await promptGoogleAuth();
      if (response.type !== 'success') {
        setSocialLoading(null);
      }
    } catch (error) {
      setSocialLoading(null);
      setAuthError(t('errors.googleFailed', { message: (error as Error).message }));
    }
  };

  const handlePasskeySignIn = async () => {
    if (socialLoading || isMagicLinkLoading) return;
    setSocialLoading('passkey');
    setAuthError(null);
    try {
      const result = await loginWithPasskey();
      login({
        id: result.user.id,
        username: result.user.username,
        avatar: null });
      setTwoFactorEnabled(result.user.twoFactorEnabled);
      navigation.replace('MainTabs');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Passkey sign-in failed';
      setAuthError(msg);
    } finally {
      setSocialLoading(null);
    }
  };

  const handleAppleSignIn = async () => {
    if (socialLoading || isMagicLinkLoading) {
      return;
    }

    const t = namespaceT('auth');
    const available = await AppleAuthentication.isAvailableAsync();
    if (!available) {
      setAuthError(t('errors.appleUnavailable'));
      return;
    }

    setSocialLoading('apple');

    try {
      // Per-attempt nonce (convention knowledge, marked in lib/authNonce.ts:
      // Apple's native Sign In guidance requires a client nonce echoed as a
      // SHA-256 hash in the identity token's nonce claim; the backend
      // validates it — assertAppleNonceClaim). Generated fresh per attempt,
      // never stored, so existing sessions are untouched; expo-auth-session
      // is NOT the Apple path here — the installed expo-apple-authentication
      // (~57.0.1) supports `nonce` on signInAsync directly.
      const nonce = generateAuthNonce();
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
        nonce });

      if (!credential.identityToken) {
        throw new Error(t('errors.appleTokenMissing'));
      }

      // credential.fullName arrives on FIRST Apple authorization only —
      // later sign-ins forward nothing (the identity token carries no name
      // claim). It is a name-parts object; the SDK's formatFullName
      // composes it (locale-aware) into the display name the backend
      // seeds the profile with and reports back on the creation response.
      // Absent stays honestly absent.
      const appleFullName = credential.fullName
        ? AppleAuthentication.formatFullName(credential.fullName)
        : null;
      const result = await loginWithAppleIdentityToken(
        credential.identityToken,
        nonce,
        appleFullName && appleFullName.trim().length > 0 ? appleFullName : null
      );
      login(result.storeUser);
      setTwoFactorEnabled(result.user.twoFactorEnabled);
      navigation.replace('MainTabs');
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== 'ERR_REQUEST_CANCELED') {
        setAuthError(
          isAuthTransportError(error)
            ? authFailureMessage(error, (error as Error).message)
            : t('errors.appleFailed', { message: (error as Error).message }),
        );
      }
    } finally {
      setSocialLoading(null);
    }
  };
  return {
    navigation,
    hasAppleSignIn,
    hasPasskey,
    hasGoogleOAuth,
    login,
    setTwoFactorEnabled,
    fetchMyProfile,
    socialLoading,
    isMagicLinkLoading,
    isDevBypassLoading,
    setIsDevBypassLoading,
    authError,
    setAuthError,
    bidIntentResume,
    magicLinkTwoFactorRequired,
    magicLinkTwoFactorCode,
    setMagicLinkTwoFactorCode,
    magicLinkRecoveryCode,
    setMagicLinkRecoveryCode,
    magicLinkUseRecovery,
    setMagicLinkUseRecovery,
    isMagicLinkTwoFactorVerifying,
    magicLinkTwoFactorError,
    setMagicLinkTwoFactorError,
    handleVerifyMagicLinkTwoFactor,
    cancelMagicLinkTwoFactor,
    handleGoogleSignIn,
    handlePasskeySignIn,
    handleAppleSignIn,
  };
}
