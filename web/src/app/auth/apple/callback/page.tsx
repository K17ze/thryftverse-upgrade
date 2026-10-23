'use client';

/**
 * /auth/apple/callback — the redirectURI Apple's JS SDK popup posts back to.
 * In popup mode the SDK delivers the authorization response as a
 * web_message: this page just loads the same SDK script, which reads the
 * response, relays it to the opener window's `AppleID.auth.signIn()`
 * promise, and the popup closes itself. Renders nothing — it is never a
 * destination a user reads.
 */

import { useEffect } from 'react';
import { APPLE_SDK_SRC } from '@/components/auth/oauthClients';

export default function AppleAuthCallbackPage() {
  useEffect(() => {
    const script = document.createElement('script');
    script.src = APPLE_SDK_SRC;
    script.async = true;
    document.head.appendChild(script);
  }, []);

  return null;
}
