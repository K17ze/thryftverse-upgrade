import { vi } from 'vitest';

/**
 * Test harness surface for `posthog-react-native`.
 *
 * Analytics is an observer of application behaviour, not part of it. The real
 * package reaches React Native through its own loader and cannot be imported in
 * Node. Recording what the app asked to be measured is what a test can assert;
 * whether PostHog received, batched or uploaded anything is not knowable here,
 * which is why src/analytics stays mocked for application code (see setup.ts).
 */

export interface HarnessAnalyticsClient {
  capture: ReturnType<typeof vi.fn>;
  identify: ReturnType<typeof vi.fn>;
  captureGroup: ReturnType<typeof vi.fn>;
  groupIdentify: ReturnType<typeof vi.fn>;
  alias: ReturnType<typeof vi.fn>;
  reset: ReturnType<typeof vi.fn>;
  flush: ReturnType<typeof vi.fn>;
  getDistinctId: ReturnType<typeof vi.fn>;
  register: ReturnType<typeof vi.fn>;
  registerForSession: ReturnType<typeof vi.fn>;
  setOptIn: ReturnType<typeof vi.fn>;
}

const client: HarnessAnalyticsClient = {
  capture: vi.fn(),
  identify: vi.fn(),
  captureGroup: vi.fn(),
  groupIdentify: vi.fn(),
  alias: vi.fn(),
  reset: vi.fn(),
  flush: vi.fn(),
  getDistinctId: vi.fn(() => 'harness-distinct-id'),
  register: vi.fn(),
  registerForSession: vi.fn(),
  setOptIn: vi.fn(),
};

class PostHogClass {
  static init(): HarnessAnalyticsClient {
    return client;
  }
}

export const PostHog = Object.assign(PostHogClass, client);

export const PostHogProvider = ({ children }: { children?: unknown }) => children ?? null;

export const usePostHog = () => client;

export default { PostHog, PostHogProvider, usePostHog };
