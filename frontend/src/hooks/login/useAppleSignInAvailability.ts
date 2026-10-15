import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';

/** Show the native Apple flow only after the device confirms support. */
export function useAppleSignInAvailability(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    let mounted = true;
    void AppleAuthentication.isAvailableAsync().then(
      (supported) => { if (mounted) setAvailable(supported); },
      () => { if (mounted) setAvailable(false); },
    );
    return () => { mounted = false; };
  }, []);
  return available;
}
