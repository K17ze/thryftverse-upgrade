import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { expect, it, vi } from 'vitest';
import { buildI18nResources } from '../../../i18n/locales';
import { DrawingWorkspaceHeader } from './DrawingWorkspaceHeader';
import { CreatorIconButton } from '../../controls';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

vi.mock('../../../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: {
  brand: '#9b0202', danger: '#b00020', textInverse: '#ffffff', textMuted: '#666666' } }) }));
vi.mock('../../controls', () => ({ CreatorIconButton: (props: object) => React.createElement('iconButton', props) }));
vi.mock('../../../components/AnimatedPressable', () => ({ AnimatedPressable: (props: { children?: React.ReactNode }) =>
  React.createElement('animatedPressable', props, props.children) }));

it('announces saving/disabled controls and exposes a localized actionable discard failure', async () => {
  const instance = createInstance();
  await instance.init({ resources: buildI18nResources(), lng: 'de', fallbackLng: 'en', keySeparator: false });
  const retry = vi.fn(); const close = vi.fn(); const done = vi.fn();
  let view: TestRenderer.ReactTestRenderer;
  const render = (busy: boolean) => <I18nextProvider i18n={instance}><DrawingWorkspaceHeader topInset={0}
    ready={!busy} hiddenPreview={false} onClose={close} onDone={done} onLayout={vi.fn()}
    persistence={{ busy, status: busy ? 'saving' : 'failed', failedAction: 'discard', retry }} /></I18nextProvider>;
  act(() => { view = TestRenderer.create(render(true)); });
  expect(view!.root.findByType(CreatorIconButton).props.disabled).toBe(true);
  expect(view!.root.findByType(AnimatedPressable).props.accessibilityState).toMatchObject({ disabled: true, busy: true });
  act(() => view!.update(render(false)));
  const recovery = view!.root.findAllByType(AnimatedPressable).find(button => button.props.onPress === retry);
  expect(recovery?.props.accessibilityLabel).toContain(instance.t('drawing.discardFailed', { ns: 'creator' }));
  expect(recovery?.props.accessibilityLabel).toContain(instance.t('drawing.retrySave', { ns: 'creator' }));
  act(() => recovery!.props.onPress());
  expect(retry).toHaveBeenCalledTimes(1); expect(close).not.toHaveBeenCalled(); expect(done).not.toHaveBeenCalled();
  act(() => view!.unmount());
});

it('announces a pending stroke snapshot and exposes recovery without falsely reporting a save', async () => {
  const instance = createInstance();
  await instance.init({ resources: buildI18nResources(), lng: 'en', keySeparator: false });
  const retry = vi.fn();
  let view: TestRenderer.ReactTestRenderer;
  const render = (pending: boolean) => (
    <I18nextProvider i18n={instance}>
      <DrawingWorkspaceHeader topInset={0} ready={!pending} hiddenPreview={false}
        onClose={vi.fn()} onDone={vi.fn()} onLayout={vi.fn()}
        snapshotPending={pending} snapshotError={pending ? null : 'unavailable'} onRetrySnapshot={retry}
        persistence={{ busy: false, status: 'saved', failedAction: 'finish', retry: vi.fn() }} />
    </I18nextProvider>
  );
  act(() => { view = TestRenderer.create(render(true)); });
  expect(view!.root.findByType(CreatorIconButton).props.disabled).toBe(true);
  expect(view!.root.findByType(AnimatedPressable).props.accessibilityState).toMatchObject({ disabled: true, busy: true });
  expect(JSON.stringify(view!.toJSON())).toContain('Finishing drawing');
  expect(JSON.stringify(view!.toJSON())).not.toContain(instance.t('drawing.saved', { ns: 'creator' }));
  act(() => view!.update(render(false)));
  const recovery = view!.root.findAllByType(AnimatedPressable).find(button => button.props.onPress === retry);
  expect(recovery?.props.accessibilityLabel).toBe(instance.t('drawing.snapshotFailed', { ns: 'creator' }));
  act(() => recovery!.props.onPress());
  expect(retry).toHaveBeenCalledTimes(1);
  act(() => view!.unmount());
});
