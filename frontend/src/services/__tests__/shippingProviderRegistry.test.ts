import { describe, expect, it } from 'vitest';
import { buildTrackingUrl, getDropOffUrl } from '../shippingProviderRegistry';

describe('carrier lookup across the ids the backend and sellers use', () => {
  it('builds a Royal Mail tracking link from the snake_cased id the fulfilment snapshot carries', () => {
    const fromSnapshot = buildTrackingUrl('royal_mail', 'RM 123/GB');
    expect(fromSnapshot).toBe('https://www.royalmail.com/track-your-item?trackNumber=RM%20123%2FGB');
    expect(buildTrackingUrl('Royal Mail', 'RM 123/GB')).toBe(fromSnapshot);
    expect(buildTrackingUrl('royal-mail', 'RM 123/GB')).toBe(fromSnapshot);
  });

  it('still returns nothing for a carrier it does not know rather than guessing a site', () => {
    expect(buildTrackingUrl('manual', 'X1')).toBeNull();
    expect(getDropOffUrl('seller_assertion')).toBeNull();
    expect(buildTrackingUrl('royal_mail', '')).toBeNull();
  });
});
