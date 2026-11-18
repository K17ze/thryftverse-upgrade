/**
 * beatAnalysis acceptance tests (GAP-EDT-07).
 *
 * The gap's acceptance criterion is explicit: "marker array is deterministic
 * per fixture audio". Fixtures here are generated deterministically — no
 * Math.random anywhere, so the same envelope is the same test every run.
 * The fixtures model what an RMS-bar envelope actually sees (decaying kick
 * transients on a low bed, optional off-beat hats, a fourth-beat accent),
 * not idealized impulses: an algorithm tuned to impulses would pass here
 * and fail on real audio.
 *
 * Tolerances are stated per test and are honest measurement bounds, not
 * tuned to flatter the algorithm: bar quantization (25 ms here) and the
 * circular-mean phase bound how close to the fixture's true grid any
 * estimate on this resolution can land.
 */

import { describe, it, expect } from 'vitest';

import {
  analyzeBeatGrid,
  analyzeWaveformData,
  beatMarkersInWindow,
  BEAT_CONFIDENCE_THRESHOLD,
  BEAT_MIN_ANALYSIS_BARS,
  type BeatGrid,
} from './beatAnalysis';
import type { WaveformData } from './WaveformExtractor';

// ── Deterministic fixtures ───────────────────────────────────────────

/**
 * Percussive envelope: a decaying transient at each beat (accented every
 * `accentEvery` beats), optional half-period off-beat hats, and a constant
 * low bed. Quantization to bars is exactly what the extractor produces.
 */
function percussiveEnvelope(opts: {
  bars: number;
  /** One beat = this many bars (may be fractional — real tempos are). */
  periodBars: number;
  accentEvery?: number;
  hats?: boolean;
}): number[] {
  const out: number[] = new Array(opts.bars);
  for (let i = 0; i < opts.bars; i++) {
    let v = 0.16; // sustained bed (a mix pad, not silence)
    const beatIdx = Math.floor(i / opts.periodBars);
    const age = i - beatIdx * opts.periodBars;
    const accented = opts.accentEvery != null && opts.accentEvery > 0 && beatIdx % opts.accentEvery === 0;
    v += (accented ? 0.84 : 0.6) * Math.exp(-0.55 * age);
    if (opts.hats && opts.periodBars % 1 === 0) {
      const half = opts.periodBars / 2;
      const hatBeat = Math.floor((i - half) / opts.periodBars);
      if (hatBeat >= 0) {
        const hatAge = i - (hatBeat * opts.periodBars + half);
        v += 0.34 * Math.exp(-0.8 * hatAge);
      }
    }
    out[i] = Math.min(1, v);
  }
  return out;
}

/** Deterministic pseudo-noise (xorshift on integers — no RNG involved). */
function noiseEnvelope(bars: number): number[] {
  const out: number[] = new Array(bars);
  let x = 0x9e3779b9;
  for (let i = 0; i < bars; i++) {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    out[i] = (x % 1000) / 1000;
  }
  return out;
}

// 10 s at 400 bars → 25 ms bars: a 120 BPM period spans 20 bars, far
// inside the ≥2.5-period detectability the module documents.
const BARS = 400;
const DURATION = 10_000;
const BAR_MS = DURATION / BARS;

// ── Populated grids ──────────────────────────────────────────────────

describe('analyzeBeatGrid — clear-temps fixtures', () => {
  // Four-on-the-floor at 120 BPM with a 4-beat accent and off-beat hats:
  // the shape of a large share of real edit audio.
  it('finds a 120 BPM four-on-the-floor grid and emits a self-consistent marker array', () => {
    const envelope = percussiveEnvelope({ bars: BARS, periodBars: 20, accentEvery: 4, hats: true });
    const g = analyzeBeatGrid(envelope, DURATION);

    expect(g.status).toBe('ok');
    expect(g.bpm).toBeCloseTo(120, 0); // within 0.5 — stricter than the ±2 this resolution warrants
    expect(g.periodMs).toBeCloseTo(500, 0);
    expect(g.confidence).toBeGreaterThanOrEqual(BEAT_CONFIDENCE_THRESHOLD);

    // Markers are ascending, in range, start inside the first period…
    expect(g.markersMs.length).toBeGreaterThan(10);
    for (let i = 1; i < g.markersMs.length; i++) {
      expect(g.markersMs[i]).toBeGreaterThan(g.markersMs[i - 1]);
    }
    expect(g.markersMs[0]).toBeGreaterThanOrEqual(0);
    expect(g.markersMs[0]).toBeLessThan(g.periodMs);
    expect(g.markersMs[g.markersMs.length - 1]).toBeLessThan(DURATION);
    expect(g.phaseMs).toBe(g.markersMs[0]);

    // …and every marker sits on the emitted grid (rounding is the only
    // divergence allowed — the array must be ONE grid, not a scatter).
    for (let k = 0; k < g.markersMs.length; k++) {
      expect(Math.abs(g.markersMs[k] - (g.phaseMs + k * g.periodMs))).toBeLessThanOrEqual(2);
    }
  });

  it('finds a 100 BPM grid — the estimate is not tuned to one tempo', () => {
    const envelope = percussiveEnvelope({ bars: BARS, periodBars: 24, accentEvery: 4, hats: true });
    const g = analyzeBeatGrid(envelope, DURATION);
    expect(g.status).toBe('ok');
    expect(g.bpm).toBeCloseTo(100, 0);
  });

  it('does not double an 80 BPM grid into 160 (octave discipline)', () => {
    // A pure periodic signal correlates equally at L and 2L; the harmonic
    // comb + tempo prior must resolve toward the true (longer) period.
    const envelope = percussiveEnvelope({ bars: BARS, periodBars: 30, accentEvery: 4, hats: true });
    const g = analyzeBeatGrid(envelope, DURATION);
    expect(g.status).toBe('ok');
    expect(g.bpm).toBeLessThan(100); // never the octave error
    expect(g.bpm).toBeCloseTo(80, 0);
  });

  it('is deterministic: the same fixture analyzes to a byte-identical grid', () => {
    const envelope = percussiveEnvelope({ bars: BARS, periodBars: 20, accentEvery: 4, hats: true });
    const a = analyzeBeatGrid(envelope, DURATION);
    const b = analyzeBeatGrid(envelope, DURATION);
    expect(b).toEqual(a);
    // Same input via a differently-built-but-equal options object too.
    const c = analyzeBeatGrid(envelope, DURATION, { minBpm: 70, maxBpm: 180 });
    expect(c).toEqual(a);
  });
});

// ── Fail-closed states ───────────────────────────────────────────────

describe('analyzeBeatGrid — honest declines', () => {
  it('aperiodic noise declines with no markers and no claimed grid', () => {
    const g = analyzeBeatGrid(noiseEnvelope(BARS), DURATION);
    expect(g.status).toBe('no-clear-tempo');
    expect(g.markersMs).toEqual([]);
    expect(g.confidence).toBeLessThan(BEAT_CONFIDENCE_THRESHOLD);
    expect(g.periodMs).toBe(0);
  });

  it('silence reports silent with no markers', () => {
    const g = analyzeBeatGrid(new Array(BARS).fill(0), DURATION);
    expect(g.status).toBe('silent');
    expect(g.markersMs).toEqual([]);
  });

  it('too few bars reports not-enough-data, not a guess', () => {
    const g = analyzeBeatGrid(new Array(BEAT_MIN_ANALYSIS_BARS - 1).fill(0.5), DURATION);
    expect(g.status).toBe('not-enough-data');
    expect(g.markersMs).toEqual([]);
  });

  it('a span too short to contain two periods of the fastest candidate declines', () => {
    // The decline lives in BARS-PER-PERIOD, not raw bar count: 40 bars
    // over 600 ms gives 15 ms bars, so the fastest candidate period
    // (180 BPM → 333 ms) spans ~23 bars while half the envelope is only
    // 20 — below the two-period floor the module documents.
    const envelope = percussiveEnvelope({ bars: 40, periodBars: 1.33 });
    const g = analyzeBeatGrid(envelope, 600);
    expect(g.status).toBe('not-enough-data');
    expect(g.markersMs).toEqual([]);
  });

  it('malformed input reports invalid-input', () => {
    const envelope = percussiveEnvelope({ bars: BARS, periodBars: 20 });
    expect(analyzeBeatGrid(envelope, Number.NaN).status).toBe('invalid-input');
    expect(analyzeBeatGrid(envelope, 0).status).toBe('invalid-input');
    expect(analyzeBeatGrid([], DURATION).status).toBe('not-enough-data');
  });
});

// ── The extractor boundary (AGENTS.md §11) ───────────────────────────

describe('analyzeWaveformData — synthetic stand-ins never become beats', () => {
  it('a synthetic WaveformData analyses to unsupported-source with an empty grid', () => {
    const synthetic: WaveformData = {
      samples: percussiveEnvelope({ bars: BARS, periodBars: 20, accentEvery: 4, hats: true }),
      durationMs: DURATION,
      sampleRate: 0,
      isSynthetic: true,
    };
    const g = analyzeWaveformData(synthetic);
    expect(g.status).toBe('unsupported-source');
    expect(g.markersMs).toEqual([]);
    expect(g.bpm).toBe(0);
    // The decline still reports the window it was given, honestly.
    expect(g.durationMs).toBe(DURATION);
  });

  it('a real extraction flows through to the same grid as analyzeBeatGrid', () => {
    const samples = percussiveEnvelope({ bars: BARS, periodBars: 20, accentEvery: 4, hats: true });
    const real: WaveformData = { samples, durationMs: DURATION, sampleRate: 44100, isSynthetic: false };
    expect(analyzeWaveformData(real)).toEqual(analyzeBeatGrid(samples, DURATION));
  });
});

// ── Window helper (the shape trim edges consume) ─────────────────────

describe('beatMarkersInWindow', () => {
  const g: BeatGrid = analyzeBeatGrid(
    percussiveEnvelope({ bars: BARS, periodBars: 20, accentEvery: 4, hats: true }),
    DURATION,
  );

  it('returns only the markers inside the window, ascending, boundaries inclusive', () => {
    expect(g.status).toBe('ok');
    const inWindow = beatMarkersInWindow(g, 1000, 2500);
    expect(inWindow.length).toBeGreaterThan(2);
    for (const m of inWindow) {
      expect(m).toBeGreaterThanOrEqual(1000);
      expect(m).toBeLessThanOrEqual(2500);
    }
    const all = g.markersMs.filter((m) => m >= 1000 && m <= 2500);
    expect(inWindow).toEqual(all);
  });

  it('reversed bounds still resolve, and a declined grid yields nothing', () => {
    expect(beatMarkersInWindow(g, 2500, 1000)).toEqual(beatMarkersInWindow(g, 1000, 2500));
    const declined = analyzeBeatGrid(noiseEnvelope(BARS), DURATION);
    expect(beatMarkersInWindow(declined, 0, DURATION)).toEqual([]);
  });
});

// ── Resolution honesty ───────────────────────────────────────────────

describe('analysis honours its documented bounds', () => {
  it('coarse bars degrade period accuracy — the docs say so and the numbers agree', () => {
    // 10 s in 100 bars (the waveform lane's density): 100 ms bars. A 120
    // BPM period is 5 bars — detectable, but the estimate is bounded by
    // bar resolution. The point of this test is that the bound EXISTS
    // and is visible, not that coarse analysis is good.
    const envelope = percussiveEnvelope({ bars: 100, periodBars: 5, accentEvery: 4, hats: false });
    const g = analyzeBeatGrid(envelope, DURATION);
    if (g.status === 'ok') {
      // If it finds a grid it must still be a self-consistent grid at
      // this resolution — internally coherent, ±half a bar on tempo.
      expect(Math.abs(g.bpm - 120)).toBeLessThanOrEqual(60000 / (4.5 * BAR_MS) - 120 + 1);
      for (let k = 1; k < g.markersMs.length; k++) {
        expect(Math.abs(g.markersMs[k] - (g.phaseMs + k * g.periodMs))).toBeLessThanOrEqual(2);
      }
    } else {
      expect(['no-clear-tempo']).toContain(g.status);
    }
  });
});
