import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const readSource = (path: string) => readFileSync(resolve(__dirname, '..', path), 'utf8');

describe('Co-Own trade confirmation route contract', () => {
  it('declares every ticket value consumed by confirmation in the shared route type', () => {
    const navigationTypes = readSource('navigation/types.ts');

    expect(navigationTypes).toContain("ticketDuration?: 'GFD' | 'GTC90'");
    expect(navigationTypes).toContain('feeRate?: number');
    expect(navigationTypes).toContain('publicFloatUnits?: number');
    expect(navigationTypes).toContain('circulatingUnits?: number');
  });

  it('forwards the selected duration into the backend order command', () => {
    const tradeScreen = readSource('screens/TradeScreen.tsx');
    const confirmScreen = readSource('screens/TradeConfirmScreen.tsx');

    expect(tradeScreen).toContain('ticketDuration,');
    expect(tradeScreen).not.toContain("as RootStackParamList['TradeConfirm']");
    expect(confirmScreen).toContain('} = route.params;');
    expect(confirmScreen).toContain('timeInForce: ticketDuration');
    expect(confirmScreen).not.toContain('TradeConfirmRouteParams');
  });
});
