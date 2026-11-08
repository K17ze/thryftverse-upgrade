import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { blockDisabledLinkActivation } from '@/components/ui/disabledLinkActivation';

const iconButtonSource = readFileSync(
  fileURLToPath(new URL('../components/ui/IconButton.tsx', import.meta.url)),
  'utf8',
);

describe('web IconButton disabled link behavior', () => {
  it('keeps a disabled link announced but out of the tab order and without a destination', () => {
    expect(iconButtonSource).toContain('role="link"');
    expect(iconButtonSource).toContain('aria-disabled="true"');
    expect(iconButtonSource).toContain('tabIndex={-1}');
    expect(iconButtonSource).toContain('className={`${classNames} opacity-40`}');
    expect(iconButtonSource).not.toContain('className={`${classNames} pointer-events-none opacity-40`}');
    expect(iconButtonSource).toContain('onClickCapture={blockDisabledLinkActivation}');
    expect(iconButtonSource).toContain('onClick={blockDisabledLinkActivation}');
    expect(iconButtonSource).toContain('onAuxClickCapture={blockDisabledLinkActivation}');
    expect(iconButtonSource).toContain('onAuxClick={blockDisabledLinkActivation}');
    expect(iconButtonSource).toContain('onKeyDownCapture={blockDisabledLinkActivation}');
    expect(iconButtonSource).toContain('onKeyDown={blockDisabledLinkActivation}');
    expect(iconButtonSource).toContain('onKeyUpCapture={blockDisabledLinkActivation}');
    expect(iconButtonSource).toContain('onKeyUp={blockDisabledLinkActivation}');
    expect(iconButtonSource).toContain('if (disabled)');
  });

  it('cancels activation and prevents it bubbling into an enclosing control', () => {
    const event = {
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    };

    blockDisabledLinkActivation(event);

    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(event.stopPropagation).toHaveBeenCalledOnce();
  });
});
