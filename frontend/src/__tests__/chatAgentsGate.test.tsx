/**
 * chatAgentsGate.test.tsx
 *
 * The chatAgents AI-preference gate on the attachment rail: when chat agents
 * are turned off (ChatActionSheet hideAgent), the "Add assistant" entry must
 * not render — the sheet never offers an entry whose picker is suppressed
 * upstream (no dead controls, AGENTS.md §11). Every other rail row is
 * untouched.
 *
 * Same boundary mocks as chatSellerOfferRail (sheet shell, icon, press
 * primitive); ChatActionSheet stays real.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

const CATALOGUE = JSON.parse(
  readFileSync(new URL('../i18n/locales/en.json', import.meta.url), 'utf8'),
) as Record<string, unknown>;

const COLORS = {
  background: '#ffffff', surface: '#ffffff', surfaceAlt: '#f0f0f0',
  textPrimary: '#111111', textSecondary: '#555555', textMuted: '#767676',
  textInverse: '#ffffff', border: '#e0e0e0', borderSubtle: '#eeeeee', brand: '#0066cc',
};

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: COLORS, isDark: false }) }));

vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string) => {
      const node = key.split('.').reduce<unknown>(
        (acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined),
        CATALOGUE.messaging,
      );
      return typeof node === 'string' ? node : key;
    },
  }),
}));

vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));

vi.mock('../components/BottomSheet', async () => {
  const ReactModule = await import('react');
  return {
    BottomSheet: ({ children }: { children?: import('react').ReactNode }) =>
      ReactModule.createElement(ReactModule.Fragment, null, children),
  };
});

vi.mock('../components/AnimatedPressable', async () => {
  const ReactModule = await import('react');
  return {
    AnimatedPressable: (props: Record<string, unknown>) =>
      ReactModule.createElement('AnimatedPressable', props, props.children as React.ReactNode),
  };
});

import { ChatActionSheet } from '../components/chat/ChatActionSheet';

function resolveMessaging(key: string) {
  const node = key.split('.').reduce<unknown>(
    (acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined),
    CATALOGUE.messaging,
  );
  return typeof node === 'string' ? node : key;
}

const AGENT_LABEL = resolveMessaging('agentPicker.addAssistant');
const GALLERY_LABEL = resolveMessaging('attachments.photoAndVideo');

function renderSheet(props: Partial<React.ComponentProps<typeof ChatActionSheet>> = {}) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <ChatActionSheet visible onClose={() => {}} onSelect={() => {}} {...props} />,
    );
  });
  return renderer;
}

const rowLabels = (renderer: TestRenderer.ReactTestRenderer) =>
  renderer.root
    .findAllByType('AnimatedPressable' as never)
    .map((node) => node.props.accessibilityLabel as string);

describe('ChatActionSheet — chatAgents gate', () => {
  it('renders the Add assistant entry by default', () => {
    const renderer = renderSheet();
    expect(rowLabels(renderer)).toContain(AGENT_LABEL);
  });

  it('hides the Add assistant entry when hideAgent is set, leaving other rows', () => {
    const renderer = renderSheet({ hideAgent: true });
    const shown = rowLabels(renderer);
    expect(shown).not.toContain(AGENT_LABEL);
    expect(shown).toContain(GALLERY_LABEL);
  });
});
