import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

/**
 * LiveStreamScheduledScreen — the scheduled show's waiting-room states.
 *
 * The screen used to be terminal: a static "Starts {time}" line and a Done
 * button. It now carries the countdown (the department's one scheduled-time
 * grammar — components/live/sessionTime, ticking) and the notify-me toggle
 * wired to the existing reminder endpoints, with honest states for: no
 * scheduled time, a malformed one, a past-due one, the pending toggle, a
 * failed toggle, and a backend without the remind endpoints (404 → the
 * affordance hides rather than faking state).
 *
 * The i18n boundary returns keys, so a state is observable as the key the
 * screen rendered — the interpolation is i18next's job, not this contract's.
 */

// ── Chrome boundary ──────────────────────────────────────────────────────
const mockColors = {
  background: '#ffffff',
  surface: '#f5f5f5',
  surfaceAlt: '#f0f0f0',
  textPrimary: '#000000',
  textSecondary: '#666666',
  textMuted: '#999999',
  textInverse: '#ffffff',
  brand: '#0066cc',
  dangerText: '#cc0000',
};
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: mockColors, isDark: false }),
}));
vi.mock('../i18n/useAppTranslation', () => {
  const t = (key: string) => key;
  return { useAppTranslation: () => ({ t }) };
});
vi.mock('../components/flagship', () => {
  const React = require('react');
  return {
    FlagshipScreen: (props: { children?: React.ReactNode; header?: React.ReactNode }) =>
      React.createElement('View', null, props.header, props.children),
    FlagshipHeader: () => null,
  };
});
vi.mock('../components/AnimatedPressable', () => {
  const React = require('react');
  return {
    AnimatedPressable: React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement('Pressable', { ref, ...props }, props.children as React.ReactNode)),
  };
});
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: () => {},
    medium: () => {},
    heavy: () => {},
    selection: () => {},
    success: () => {},
    error: () => {},
    warning: () => {},
  }),
}));

// ── Reminder service boundary — the real endpoints' shapes ───────────────
const loadLocalReminderIdsMock = vi.hoisted(() => vi.fn());
const remindMock = vi.hoisted(() => vi.fn());
const unremindMock = vi.hoisted(() => vi.fn());
const persistLocalReminderMock = vi.hoisted(() => vi.fn());
vi.mock('../services/liveBroadcastApi', () => ({
  loadLocalReminderIds: () => loadLocalReminderIdsMock(),
  remindBroadcastSession: (id: string) => remindMock(id),
  unremindBroadcastSession: (id: string) => unremindMock(id),
  persistLocalReminder: (id: string, on: boolean) => persistLocalReminderMock(id, on),
  LiveRemindersUnavailableError: class LiveRemindersUnavailableError extends Error {
    constructor(message = 'Session reminders are not available on this backend') {
      super(message);
      this.name = 'LiveRemindersUnavailableError';
    }
  },
}));
import { LiveRemindersUnavailableError } from '../services/liveBroadcastApi';

import { LiveStreamScheduledScreen } from '../components/livestream/LiveStreamStateScreens';
import { useSessionReminder } from '../hooks/livestream/useSessionReminder';

// The harness mirrors the viewer screen's wiring: the hook owns the reminder
// state, the screen receives it as a prop bag (omitted when unavailable).
function Harness({ scheduledStartAt }: { scheduledStartAt?: string }) {
  const reminder = useSessionReminder('session-1');
  return (
    <LiveStreamScheduledScreen
      scheduledStartAt={scheduledStartAt}
      onBack={() => {}}
      reminder={
        reminder.available
          ? {
              reminded: reminder.reminded,
              pending: reminder.pending,
              error: reminder.error,
              onToggle: reminder.toggle,
            }
          : undefined
      }
    />
  );
}

async function mount(element: React.ReactElement) {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(element);
  });
  return renderer;
}

const mountScreen = (scheduledStartAt?: string) =>
  mount(<Harness scheduledStartAt={scheduledStartAt} />);

/** Collect every rendered string — the i18n boundary returns keys, so the
 *  keys on screen are the states. */
function collectedText(node: unknown): string[] {
  if (node == null) return [];
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(collectedText);
  const entry = node as { children?: unknown };
  return collectedText(entry.children);
}

const findButton = (
  renderer: TestRenderer.ReactTestRenderer,
  label: string,
): TestRenderer.ReactTestInstance => {
  // Filter to the host element — findAll also visits the composite
  // AnimatedPressable node, which carries the same props. The host's type
  // is the string 'Pressable'; a composite's is a function or object.
  const buttons = renderer.root.findAll(
    (node) =>
      String(node.type) === 'Pressable' &&
      node.props.accessibilityLabel === label &&
      typeof node.props.onPress === 'function',
  );
  expect(buttons.length, `exactly one button labelled ${label}`).toBe(1);
  return buttons[0];
};

const press = async (button: TestRenderer.ReactTestInstance) => {
  await act(async () => {
    await button.props.onPress();
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};

const minutesFromNow = (mins: number) => new Date(Date.now() + mins * 60_000).toISOString();

beforeEach(() => {
  loadLocalReminderIdsMock.mockReset().mockResolvedValue(new Set<string>());
  remindMock.mockReset().mockResolvedValue(undefined);
  unremindMock.mockReset().mockResolvedValue(undefined);
  persistLocalReminderMock.mockReset().mockResolvedValue(undefined);
});

describe('LiveStreamScheduledScreen — countdown states', () => {
  it('states the generic line when the session carries no scheduled time', async () => {
    const renderer = await mountScreen(undefined);
    const text = collectedText(renderer.toJSON());
    expect(text).toContain('scheduled.subtitle');
    expect(text).not.toContain('scheduled.inMinutes');
    expect(text).not.toContain('upcoming.startingSoon');
  });

  it('states no time claim for a malformed scheduled timestamp', async () => {
    const renderer = await mountScreen('not-a-timestamp');
    const text = collectedText(renderer.toJSON());
    // An unparseable time states nothing rather than a fabricated date.
    expect(text).toContain('scheduled.subtitle');
    expect(text).not.toContain('scheduled.inMinutes');
    expect(text).not.toContain('scheduled.inHours');
    expect(text).not.toContain('scheduled.inDays');
  });

  it('ticks the relative countdown for a start within the hour', async () => {
    const renderer = await mountScreen(minutesFromNow(30));
    const text = collectedText(renderer.toJSON());
    expect(text).toContain('scheduled.inMinutes');
    expect(text).not.toContain('scheduled.subtitle');
  });

  it('states hours for a start later today and days beyond tomorrow', async () => {
    const hours = await mountScreen(minutesFromNow(3 * 60));
    expect(collectedText(hours.toJSON())).toContain('scheduled.inHours');

    const days = await mountScreen(minutesFromNow(2 * 24 * 60));
    expect(collectedText(days.toJSON())).toContain('scheduled.inDays');
  });

  it('says starting soon once the scheduled time has passed but the host has not gone live', async () => {
    const renderer = await mountScreen(minutesFromNow(-5));
    const text = collectedText(renderer.toJSON());
    expect(text).toContain('upcoming.startingSoon');
    expect(text).not.toContain('scheduled.inMinutes');
  });
});

describe('LiveStreamScheduledScreen — notify-me toggle', () => {
  it('offers the toggle and flips it only after the backend confirms', async () => {
    const renderer = await mountScreen(minutesFromNow(30));
    // Seeded off-device: the offer is showing.
    expect(collectedText(renderer.toJSON())).toContain('upcoming.notifyMe');

    await press(findButton(renderer, 'upcoming.notifyMe'));

    expect(remindMock).toHaveBeenCalledWith('session-1');
    // The confirmed state — and the device-local mirror the directory reads.
    expect(collectedText(renderer.toJSON())).toContain('upcoming.notified');
    expect(persistLocalReminderMock).toHaveBeenCalledWith('session-1', true);
    expect(unremindMock).not.toHaveBeenCalled();
  });

  it('seeds from the on-device set and removes the reminder on toggle-off', async () => {
    loadLocalReminderIdsMock.mockResolvedValue(new Set(['session-1']));
    const renderer = await mountScreen(minutesFromNow(30));
    expect(collectedText(renderer.toJSON())).toContain('upcoming.notified');

    await press(findButton(renderer, 'upcoming.notified'));

    expect(unremindMock).toHaveBeenCalledWith('session-1');
    expect(collectedText(renderer.toJSON())).toContain('upcoming.notifyMe');
    expect(persistLocalReminderMock).toHaveBeenCalledWith('session-1', false);
  });

  it('shows the busy state while the toggle is in flight', async () => {
    let confirm!: () => void;
    remindMock.mockReturnValue(new Promise<void>((resolve) => {
      confirm = resolve;
    }));
    const renderer = await mountScreen(minutesFromNow(30));

    const button = findButton(renderer, 'upcoming.notifyMe');
    await act(async () => {
      await button.props.onPress();
    });

    // Submitting — the control reports busy, never a premature success.
    // (Host elements — findAll also visits the composite node.)
    const busyButtons = renderer.root.findAll(
      (node) => String(node.type) === 'Pressable' && node.props.accessibilityState?.busy === true,
    );
    expect(busyButtons.length).toBe(1);

    await act(async () => {
      confirm();
      await new Promise((r) => setTimeout(r, 0));
    });
    const stillBusy = renderer.root.findAll(
      (node) => String(node.type) === 'Pressable' && node.props.accessibilityState?.busy === true,
    );
    expect(stillBusy.length).toBe(0);
    expect(collectedText(renderer.toJSON())).toContain('upcoming.notified');
  });

  it('hides the affordance entirely when the backend has no remind endpoints', async () => {
    remindMock.mockRejectedValue(new LiveRemindersUnavailableError());
    const renderer = await mountScreen(minutesFromNow(30));

    await press(findButton(renderer, 'upcoming.notifyMe'));

    // 404 → the affordance hides for the rest of the session; Done remains.
    const text = collectedText(renderer.toJSON());
    expect(text).not.toContain('upcoming.notifyMe');
    expect(text).not.toContain('upcoming.notified');
    expect(text).toContain('ended.done');
  });

  it('surfaces a non-404 failure inline and keeps the offer', async () => {
    remindMock.mockRejectedValue(new Error('network'));
    const renderer = await mountScreen(minutesFromNow(30));

    await press(findButton(renderer, 'upcoming.notifyMe'));

    const text = collectedText(renderer.toJSON());
    expect(text).toContain('upcoming.remindFailed');
    expect(text).toContain('upcoming.notifyMe');
    // No local mirror written for a failed toggle.
    expect(persistLocalReminderMock).not.toHaveBeenCalled();
  });

  it('renders Done-only when the reminder is withheld (host, signed-out, or unavailable)', async () => {
    const renderer = await mount(
      <LiveStreamScheduledScreen scheduledStartAt={minutesFromNow(30)} onBack={() => {}} />,
    );
    const text = collectedText(renderer.toJSON());
    expect(text).toContain('ended.done');
    expect(text).not.toContain('upcoming.notifyMe');
    expect(text).not.toContain('upcoming.notified');
  });
});