import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ alert: vi.fn(), press: null as null | (() => void) }));
vi.mock('react-native', () => ({
  Alert: { alert: mocks.alert }, View: 'View', Text: 'Text', StyleSheet: { create: (styles: unknown) => styles },
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0 }) }));
vi.mock('../../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: { warningSubtle: '#fff', warningText: '#000' } }) }));
vi.mock('../../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: { onPress: () => void }) => { mocks.press = props.onPress; return null; },
}));

import { DraftSaveFailure } from './DraftSaveFailure';

beforeEach(() => { mocks.alert.mockReset(); mocks.press = null; });

it('requires confirmation before saving an unassigned device copy', async () => {
  const saveCopy = vi.fn().mockResolvedValue(undefined);
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<DraftSaveFailure onRetry={vi.fn()} accountChanged onSaveDeviceCopy={saveCopy} />); });
  act(() => mocks.press?.());
  expect(saveCopy).not.toHaveBeenCalled();
  expect(mocks.alert).toHaveBeenCalledWith('shared.deviceRecoveryTitle', 'shared.deviceRecoveryExplanation', expect.any(Array));
  const actions = mocks.alert.mock.calls[0][2] as Array<{ onPress?: () => void }>;
  await act(async () => { actions[1].onPress?.(); await Promise.resolve(); });
  expect(saveCopy).toHaveBeenCalledOnce();
  expect(mocks.alert).toHaveBeenLastCalledWith('shared.deviceRecoverySaved', 'shared.deviceRecoverySavedDetail');
  act(() => renderer.unmount());
});

it('does not claim a device copy was saved when persistence fails', async () => {
  const saveCopy = vi.fn().mockRejectedValue(new Error('disk full'));
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<DraftSaveFailure onRetry={vi.fn()} accountChanged onSaveDeviceCopy={saveCopy} />); });
  act(() => mocks.press?.());
  const actions = mocks.alert.mock.calls[0][2] as Array<{ onPress?: () => void }>;
  await act(async () => { actions[1].onPress?.(); await Promise.resolve(); });
  expect(mocks.alert).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(renderer.toJSON())).toContain('shared.deviceRecoveryFailed');
  act(() => renderer.unmount());
});
