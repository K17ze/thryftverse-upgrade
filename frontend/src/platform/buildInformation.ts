import { requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { NativeModules, Platform } from 'react-native';
import { MOCK_MODE } from '../constants/runtimeFlags';

interface NativeApplicationInfo {
  applicationId?: string;
  nativeApplicationVersion?: string;
  nativeBuildVersion?: string;
}

export function identifyBundle(scriptURL: string | undefined, isEmbedded: boolean, updateId: string | null) {
  if (scriptURL && /^https?:\/\//i.test(scriptURL)) return 'metro';
  if (isEmbedded) return 'embedded';
  if (updateId) return 'downloaded';
  return 'unknown';
}

export function getBuildInformation() {
  const config = Constants.expoConfig;
  const extra = config?.extra;
  const native = requireOptionalNativeModule<NativeApplicationInfo>('ExpoApplication');
  const source = extra?.buildSource;
  const revision = typeof source?.revision === 'string' && /^[0-9a-f]{40}$/i.test(source.revision)
    ? source.revision : null;
  const fingerprint = typeof source?.dirtyFingerprint === 'string' && /^[0-9a-f]{64}$/i.test(source.dirtyFingerprint)
    ? source.dirtyFingerprint : null;
  const scriptURL = NativeModules.SourceCode?.getConstants?.().scriptURL ?? NativeModules.SourceCode?.scriptURL;
  const platformBuild = Platform.OS === 'ios'
    ? Constants.platform?.ios?.buildNumber
    : Platform.OS === 'android' ? Constants.platform?.android?.versionCode : null;

  return {
    revision,
    fingerprint,
    sourceState: source?.state === 'clean' && revision ? 'clean' : fingerprint ? 'dirty' : 'unverified',
    bundle: Platform.OS === 'web' ? 'unknown' : identifyBundle(scriptURL, Updates.isEmbeddedLaunch, Updates.updateId),
    applicationId: native?.applicationId,
    version: native?.nativeApplicationVersion,
    build: native?.nativeBuildVersion ?? platformBuild,
    environment: typeof extra?.environment === 'string' ? extra.environment : null,
    dataMode: MOCK_MODE,
    channel: Updates.channel,
    runtime: Updates.runtimeVersion,
    updateId: Updates.updateId,
  } as const;
}
