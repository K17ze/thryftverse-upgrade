/**
 * beatAnalysis — audio beat detection as a capability, per GAP-EDT-07 (wave 33).
 *
 * The wave-33 REA reading found the reference engines name beats as engine APIs
 * (TikTok `NLEAudioBeatTracking` / `NLEBeatTrackingInfo` / `NLEBeatTrackingParam`
 * inside `com.bytedance.ies.nle.editor_jni`, evidence `ev_92493b5b…`, class naming
 * only), while this tree had no beat analysis at all. Like `speedCurve.ts`,
 * `colorPipeline.ts` and `WaveformExtractor` before it, the capability lands in
 * `creator/core/audio` and the timeline consumes it — it is not a feature helper.
 *
 * What this is: a pure, deterministic estimate of a beat grid (tempo + phase)
 * from an amplitude-bar envelope — the exact shape `WaveformExtractor` already
 * produces. Classic DSP shape: energy-flux onsets, mean-removed autocorrelation
 * with a harmonic comb, a gentle log-Gaussian tempo prior for octave
 * disambiguation, parabolic sub-bar refinement, and a circular-mean phase over
 * onset positions. No random values, no clock, no I/O — the same input always
 * produces the same grid (AGENTS.md §16: no random values during render).
 *
 * What this is NOT (the honesty boundary, AGENTS.md §11 / §37.5):
 * - Not a claim about music. An estimate is a grid that edits may snap to;
 *   below the confidence threshold it is explicitly `no-clear-tempo` with an
 *   empty marker list — absence renders, it is not papered over.
 * - Not usable on synthetic stand-ins. `WaveformExtractor` flags non-decodable
 *   files `isSynthetic: true`; beats derived from a fabricated envelope would be
 *   fabricated beats, so `analyzeWaveformData` returns `unsupported-source`
 *   with an empty grid for them. When the extractor grows a real decoder
 *   (its own header already names that upgrade), this capability works on it
 *   unchanged — that is why the analysis takes the bar envelope, not a file.
 * - Not a document record. Beat grids are derived edit-time data, like
 *   waveforms: nothing is persisted, nothing is exported. If an export ever
 *   needs beats as authored data, that is a separate contract act.
 *
 * Bar resolution: accuracy is limited by the envelope's own resolution. The
 * sub-bar refinement (period) recovers sub-bar precision from quantized
 * candidates; phase is quantized to roughly one bar. Consumers that need finer
 * grids should extract denser bars — `BEAT_ANALYSIS_BARS` in `useBeatGrid` is
 * the consumer-side setting, not a property of this function.
 */

import type { WaveformData } from './WaveformExtractor';

// ── Types ────────────────────────────────────────────────────────────

export type BeatAnalysisStatus =
  /** A grid above the confidence threshold — markers may drive snapping. */
  | 'ok'
  /** Analysis ran; no tempo stood above the confidence threshold. Not a failure —
   *  it is the honest answer for ambient/aperiodic audio. Markers are empty. */
  | 'no-clear-tempo'
  /** The envelope carries no signal (silence). Markers are empty. */
  | 'silent'
  /** Too few bars or too short a span to test the requested BPM range. */
  | 'not-enough-data'
  /** Input flagged synthetic by the extractor — fabricated data cannot yield
   *  beats without fabricating them (AGENTS.md §11). */
  | 'unsupported-source'
  /** Malformed input (non-finite duration, empty/short envelope). */
  | 'invalid-input';

/** A beat grid over one audio source, in that source's own time (ms from the
 *  analyzed window start — for a full-file extraction this is file time). */
export interface BeatGrid {
  status: BeatAnalysisStatus;
  /** Estimated tempo. 0 unless status is 'ok'. */
  bpm: number;
  /** Beat period in ms. 0 unless status is 'ok'. */
  periodMs: number;
  /** First beat instant in ms (`markersMs[0]` when status is 'ok'). */
  phaseMs: number;
  /** Beat instants in ascending ms. Empty unless status is 'ok'. */
  markersMs: number[];
  /** 0..1 strength of the periodicity evidence. 0 unless analysis ran. */
  confidence: number;
  /** Duration of one envelope bar in ms (0 when input invalid). */
  barDurationMs: number;
  /** Duration the grid covers (echoes the input durationMs). */
  durationMs: number;
}

export interface BeatGridOptions {
  /** Lower bound of the tempo search. Default 70 — below this a "beat grid"
   *  is usually an ambient bed, and snapping to it edits at half-beat error. */
  minBpm?: number;
  /** Upper bound of the tempo search. Default 180 — the practical top of
   *  snap-useful pop/club tempos; faster material halves into this range. */
  maxBpm?: number;
  /** Minimum periodicity evidence for status 'ok'. Default 0.32. */
  confidenceThreshold?: number;
}

// ── Defaults (named, so tests and consumers quote the same numbers) ──

export const BEAT_DEFAULT_MIN_BPM = 70;
export const BEAT_DEFAULT_MAX_BPM = 180;
export const BEAT_CONFIDENCE_THRESHOLD = 0.32;
/** Below this many bars the autocorrelation cannot test even two periods of
 *  the fastest candidate tempo; analysis declines honestly. */
export const BEAT_MIN_ANALYSIS_BARS = 24;
/** Sanity cap on emitted markers (maxBpm × longest sane duration). */
export const BEAT_MAX_MARKERS = 4000;

const EMPTY_GRID: BeatGrid = {
  status: 'invalid-input',
  bpm: 0,
  periodMs: 0,
  phaseMs: 0,
  markersMs: [],
  confidence: 0,
  barDurationMs: 0,
  durationMs: 0,
} as const;

function grid(
  status: BeatAnalysisStatus,
  base: Pick<BeatGrid, 'barDurationMs' | 'durationMs'>,
  extra?: Partial<BeatGrid>,
): BeatGrid {
  return {
    ...EMPTY_GRID,
    status,
    barDurationMs: base.barDurationMs,
    durationMs: base.durationMs,
    ...extra,
  };
}

// ── Public API ───────────────────────────────────────────────────────

/**
 * Analyze an amplitude-bar envelope (0..1 values, one bar per equal time slice
 * of `durationMs` — the `WaveformData.samples` shape) and estimate a beat grid.
 *
 * Deterministic: same inputs → same output, byte for byte. Pure: no imports
 * from React/React Native, no I/O, no clock, no random values.
 */
export function analyzeBeatGrid(
  envelope: readonly number[],
  durationMs: number,
  options: BeatGridOptions = {},
): BeatGrid {
  const minBpm = clampFinite(options.minBpm ?? BEAT_DEFAULT_MIN_BPM, 40, 240);
  const maxBpm = Math.max(
    minBpm,
    clampFinite(options.maxBpm ?? BEAT_DEFAULT_MAX_BPM, minBpm, 260),
  );
  const threshold = clampFinite(
    options.confidenceThreshold ?? BEAT_CONFIDENCE_THRESHOLD, 0.05, 0.95,
  );

  const n = envelope.length;
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return grid('invalid-input', { barDurationMs: 0, durationMs: 0 });
  }
  if (n < BEAT_MIN_ANALYSIS_BARS) {
    return grid('not-enough-data', { barDurationMs: durationMs / Math.max(n, 1), durationMs });
  }

  const barMs = durationMs / n;

  // 1) Clean + normalize to peak.
  const cleaned = envelope.map((v) =>
    Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0,
  );
  const peak = Math.max(...cleaned);
  if (peak < 0.02) {
    return grid('silent', { barDurationMs: barMs, durationMs });
  }
  const amps = cleaned.map((v) => v / peak);

  // 2) Light 3-bar smoothing ([0.25, 0.5, 0.25]) — suppresses single-bar noise
  //    without blurring an onset more than half a bar.
  const smooth: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const prev = i > 0 ? amps[i - 1] : amps[i];
    const next = i < n - 1 ? amps[i + 1] : amps[i];
    smooth[i] = 0.25 * prev + 0.5 * amps[i] + 0.25 * next;
  }

  // 3) Onset flux: positive rise only. Tempo evidence lives in *when energy
  //    starts*, not in the level itself.
  const flux: number[] = new Array(n);
  flux[0] = smooth[0];
  for (let i = 1; i < n; i++) {
    flux[i] = Math.max(0, smooth[i] - smooth[i - 1]);
  }

  // 4) Candidate lag range in bars for the requested BPM window, bounded by
  //    half the envelope so every candidate covers at least two periods.
  const lagMin = Math.max(2, Math.ceil(60000 / (maxBpm * barMs)));
  const lagMax = Math.min(
    Math.floor(n / 2),
    Math.floor(60000 / (minBpm * barMs)),
  );
  if (lagMin > lagMax) {
    return grid('not-enough-data', { barDurationMs: barMs, durationMs });
  }

  // 5) Mean-removed, length-normalized autocorrelation (Cauchy–Schwarz keeps
  //    it in [-1, 1]). Mean removal is what makes random noise read as noise:
  //    uncentered autocorrelation of a positive series is high at every lag.
  let meanFlux = 0;
  for (let i = 0; i < n; i++) meanFlux += flux[i];
  meanFlux /= n;
  const d: number[] = new Array(n);
  for (let i = 0; i < n; i++) d[i] = flux[i] - meanFlux;

  const normAutocorr = (lag: number): number => {
    if (lag >= n) return 0;
    let cross = 0;
    let e0 = 0;
    let e1 = 0;
    for (let i = 0; i + lag < n; i++) {
      cross += d[i] * d[i + lag];
      e0 += d[i] * d[i];
      e1 += d[i + lag] * d[i + lag];
    }
    const denom = Math.sqrt(e0 * e1);
    if (denom < 1e-12) return 0;
    return cross / denom;
  };

  const rawScore: number[] = new Array(lagMax + 1).fill(0);
  const combScore: number[] = new Array(lagMax + 1).fill(0);
  const priorWeight: number[] = new Array(lagMax + 1).fill(0);
  // Log-Gaussian tempo prior centered at 120 BPM with σ = 1 octave: resolves
  // the octave ambiguity a pure periodic signal cannot (r(L) ≈ r(2L)) without
  // hard-coding a preferred lag. Gentle (0.6 at two octaves out) so strong
  // evidence still wins over the prior.
  for (let lag = lagMin; lag <= lagMax; lag++) {
    const r = normAutocorr(lag);
    rawScore[lag] = r;
    // Harmonic comb: half of the double-lag, quarter of the triple — the
    // classic stabilizer that rewards lags consistent with their harmonics.
    const h2 = lag * 2 < n ? normAutocorr(lag * 2) : 0;
    const h3 = lag * 3 < n ? normAutocorr(lag * 3) : 0;
    combScore[lag] = r + 0.5 * h2 + 0.25 * h3;
    const bpm = 60000 / (lag * barMs);
    const lnRatio = Math.log(bpm / 120);
    priorWeight[lag] = Math.exp(-0.5 * (lnRatio / 0.6931) * (lnRatio / 0.6931));
  }

  // 6) Pick the best prior-weighted candidate; ties go to the longer period
  //    (lower BPM) — half-tempo mistakes are less damaging in editing than
  //    double-tempo ones. Deterministic scan from the longest lag down.
  let bestLag = -1;
  let bestScore = -Infinity;
  for (let lag = lagMax; lag >= lagMin; lag--) {
    const s = combScore[lag] * priorWeight[lag];
    if (s > bestScore) {
      bestScore = s;
      bestLag = lag;
    }
  }
  if (bestLag < 0) {
    return grid('no-clear-tempo', { barDurationMs: barMs, durationMs });
  }

  const confidence = clampSigned01(rawScore[bestLag]);
  if (confidence < threshold) {
    // The base argument is timing-only by contract; tempo evidence that
    // declined to become an 'ok' grid travels through `extra`.
    return grid('no-clear-tempo', {
      barDurationMs: barMs,
      durationMs,
    }, {
      bpm: round2(60000 / (bestLag * barMs)),
      confidence,
    });
  }

  // 7) Sub-bar period refinement — parabolic interpolation through the three
  //    candidate scores around the peak. The bar grid quantizes candidates;
  //    the curve between them does not have to.
  let refinedLag = bestLag;
  if (bestLag > lagMin && bestLag < lagMax) {
    const sPrev = combScore[bestLag - 1];
    const sAt = combScore[bestLag];
    const sNext = combScore[bestLag + 1];
    const denom = sPrev - 2 * sAt + sNext;
    if (denom < -1e-12) {
      const subBarDelta = (0.5 * (sPrev - sNext)) / denom;
      refinedLag = bestLag + Math.max(-0.5, Math.min(0.5, subBarDelta));
    }
  }
  const periodMs = refinedLag * barMs;
  if (!(periodMs > 0)) {
    return grid('no-clear-tempo', { barDurationMs: barMs, durationMs }, { confidence });
  }
  const bpm = clampFinite(60000 / periodMs, minBpm, maxBpm);

  // 8) Phase: circular mean of onset positions folded into the period, weighted
  //    by onset strength (strong onsets only — weak flux would smear the grid).
  const twoPi = Math.PI * 2;
  let sinSum = 0;
  let cosSum = 0;
  let onsetWeight = 0;
  const onsetFloor = Math.max(1e-9, meanFlux);
  for (let i = 0; i < n; i++) {
    const w = flux[i];
    if (w < onsetFloor) continue;
    const theta = twoPi * ((i % refinedLag) / refinedLag);
    sinSum += w * Math.sin(theta);
    cosSum += w * Math.cos(theta);
    onsetWeight += w;
  }
  if (onsetWeight <= 0) {
    // Strong periodicity but no usable onsets to align to — report the grid's
    // tempo without inventing a phase grid of markers.
    return grid('no-clear-tempo', {
      barDurationMs: barMs,
      durationMs,
    }, {
      bpm: round2(bpm),
      periodMs: round2(periodMs),
      confidence,
    });
  }
  let phaseBars = (Math.atan2(sinSum, cosSum) / twoPi + 1) % 1;
  phaseBars *= refinedLag;
  let phaseMs = phaseBars * barMs;
  // Fold any negative drift caused by sub-lag refinement.
  if (phaseMs < 0) phaseMs += periodMs;
  if (phaseMs >= periodMs) phaseMs -= periodMs;

  // 9) Emit the grid.
  const markers: number[] = [];
  for (let t = phaseMs; t < durationMs && markers.length < BEAT_MAX_MARKERS; t += periodMs) {
    markers.push(Math.round(t));
  }

  return grid('ok', { barDurationMs: barMs, durationMs }, {
    bpm: round2(bpm),
    periodMs: round2(periodMs),
    phaseMs: Math.round(phaseMs),
    markersMs: markers,
    confidence: round3(confidence),
  });
}

/**
 * Analyze a `WaveformData` from the extractor.
 *
 * Fail-closed on synthetic stand-ins (§11): a beat grid from a deterministic
 * fake envelope would be a fabricated beat grid, so the honest result is
 * `unsupported-source` with empty markers. Real extractions flow through.
 */
export function analyzeWaveformData(
  data: WaveformData,
  options: BeatGridOptions = {},
): BeatGrid {
  if (data.isSynthetic) {
    const durationMs = Number.isFinite(data.durationMs) ? Math.max(0, data.durationMs) : 0;
    return grid('unsupported-source', {
      barDurationMs: durationMs > 0 ? durationMs / Math.max(data.samples.length, 1) : 0,
      durationMs,
    });
  }
  return analyzeBeatGrid(data.samples, data.durationMs, options);
}

/**
 * Extract the markers inside a source-time window — the shape trim edges care
 * about (`[clip.trimStartMs, clip.trimEndMs]`). Pure slice, no re-analysis.
 */
export function beatMarkersInWindow(
  grid: BeatGrid,
  fromMs: number,
  toMs: number,
): number[] {
  if (grid.status !== 'ok' || grid.markersMs.length === 0) return [];
  const lo = Math.min(fromMs, toMs);
  const hi = Math.max(fromMs, toMs);
  const out: number[] = [];
  for (const m of grid.markersMs) {
    if (m < lo) continue;
    if (m > hi) break; // markers are ascending
    out.push(m);
  }
  return out;
}

// ── Small pure helpers ───────────────────────────────────────────────

function clampFinite(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.min(hi, Math.max(lo, v));
}

function clampSigned01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}
