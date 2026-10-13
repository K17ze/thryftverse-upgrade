export type SentryLike = {
  init?: (...args: unknown[]) => unknown;
  captureException?: (...args: unknown[]) => unknown;
  captureMessage?: (...args: unknown[]) => unknown;
  addBreadcrumb?: (...args: unknown[]) => unknown;
  setTag?: (...args: unknown[]) => unknown;
  setUser?: (...args: unknown[]) => unknown;
  setContext?: (...args: unknown[]) => unknown;
  withScope?: (...args: unknown[]) => unknown;
  [key: string]: unknown;
};

/** Keep native SDK loading deferred and outside the app's initialization
 * policy, so isolated policy tests never bootstrap a native runtime. */
export function loadNativeSentry(): SentryLike {
  return require('@sentry/react-native') as SentryLike;
}
