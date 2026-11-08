import { describe, expect, it } from 'vitest';
import { ICON_SIZE_BANDS, snapIconSize } from '@/components/ui/iconSize';

describe('shared icon size bands', () => {
  it('keeps non-finite derived sizes at the component default', () => {
    expect(snapIconSize(Number.NaN)).toBe(22);
    expect(snapIconSize(Number.POSITIVE_INFINITY)).toBe(22);
    expect(snapIconSize(Number.NEGATIVE_INFINITY)).toBe(22);
  });

  it('snaps finite values to the nearest supported band', () => {
    expect(snapIconSize(19)).toBe(18);
    expect(snapIconSize(21.1)).toBe(22);
    expect(ICON_SIZE_BANDS).toContain(snapIconSize(24));
  });
});
