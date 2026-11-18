import { describe, expect, it } from 'vitest';
import { formatVoiceoverElapsed, voiceoverTakeFromStatus } from './voiceoverRecordingUtils';

describe('voiceoverTakeFromStatus', () => {
  it('returns a take for a valid uri, duration and size', () => {
    expect(voiceoverTakeFromStatus('file:///rec.m4a', 12.4, 48_000)).toEqual({
      uri: 'file:///rec.m4a',
      durationMs: 12_400,
      sizeBytes: 48_000,
    });
  });

  it('rejects missing uri, zero/negative duration and unreadable size', () => {
    expect(voiceoverTakeFromStatus(null, 5, 100)).toBeNull();
    expect(voiceoverTakeFromStatus(undefined, 5, 100)).toBeNull();
    expect(voiceoverTakeFromStatus('file:///r.m4a', 0, 100)).toBeNull();
    expect(voiceoverTakeFromStatus('file:///r.m4a', -1, 100)).toBeNull();
    expect(voiceoverTakeFromStatus('file:///r.m4a', Number.NaN, 100)).toBeNull();
    expect(voiceoverTakeFromStatus('file:///r.m4a', 5, 0)).toBeNull();
    expect(voiceoverTakeFromStatus('file:///r.m4a', 5, -10)).toBeNull();
    expect(voiceoverTakeFromStatus('file:///r.m4a', 5, Number.NaN)).toBeNull();
  });
});

describe('formatVoiceoverElapsed', () => {
  it('formats m:ss with zero-padded seconds', () => {
    expect(formatVoiceoverElapsed(0)).toBe('0:00');
    expect(formatVoiceoverElapsed(9.9)).toBe('0:09');
    expect(formatVoiceoverElapsed(60)).toBe('1:00');
    expect(formatVoiceoverElapsed(75.7)).toBe('1:15');
    expect(formatVoiceoverElapsed(600)).toBe('10:00');
  });

  it('clamps negatives and floors fractions', () => {
    expect(formatVoiceoverElapsed(-5)).toBe('0:00');
    expect(formatVoiceoverElapsed(59.99)).toBe('0:59');
  });
});
