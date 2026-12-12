import { afterEach, describe, expect, it } from 'vitest';
import {
  getMeasuredMediaRatio,
  measuredMediaRatioKey,
  recordMeasuredMediaRatio,
  resetMeasuredMediaRatios,
  subscribeMeasuredMediaRatio,
} from './measuredMediaRatio';

describe('measured media ratio identity', () => {
  afterEach(() => resetMeasuredMediaRatios());

  it('isolates replacement covers while reusing equivalent Home and Discover identities', () => {
    const oldCover = measuredMediaRatioKey('listing', 'listing-1', 'media-a', 'cover-a.jpg');
    const homeReuse = measuredMediaRatioKey('listing', 'listing-1', 'media-a', 'cover-a.jpg');
    const replacementCover = measuredMediaRatioKey('listing', 'listing-1', 'media-b', 'cover-b.jpg');

    expect(homeReuse).toBe(oldCover);
    expect(replacementCover).not.toBe(oldCover);
    recordMeasuredMediaRatio(oldCover, 600, 800);
    recordMeasuredMediaRatio(replacementCover, 1200, 800);
    expect(getMeasuredMediaRatio(homeReuse)).toBe(0.75);
    expect(getMeasuredMediaRatio(replacementCover)).toBe(1.5);
  });

  it('bounds session geometry without evicting a mounted cover', () => {
    recordMeasuredMediaRatio('mounted-cover', 3, 4);
    const unsubscribe = subscribeMeasuredMediaRatio('mounted-cover', () => undefined);
    for (let index = 0; index < 2050; index += 1) {
      recordMeasuredMediaRatio(`cover-${index}`, 3, 4);
    }
    expect(getMeasuredMediaRatio('mounted-cover')).toBe(0.75);
    expect(getMeasuredMediaRatio('cover-0')).toBeNull();
    expect(getMeasuredMediaRatio('cover-2049')).toBe(0.75);
    unsubscribe();
  });
});
