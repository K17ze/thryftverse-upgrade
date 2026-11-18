/**
 * useBeatGrid — the timeline-facing hook over `beatAnalysis` (GAP-EDT-07).
 *
 * Sits in the capability layer next to the analysis it wraps: a consumer
 * asks for "the beat grid for this audio source, if there is one", and gets
 * a fail-closed answer — `null` while analyzing or when the source can't be
 * analyzed honestly, a `BeatGrid` with an explicit status otherwise. It owns
 * the one consumer-side knob the analysis docs point at: the analysis bar
 * density, which is a property of this consumer's needs, not of the DSP.
 *
 * Behaviour:
 * - Extracts at `BEAT_ANALYSIS_BARS` bars (not the waveform lane's 100):
 *   autocorrelation needs fine bars for usable tempo resolution. The
 *   extractor's cache makes this one decode per URI, shared with any other
 *   analysis; the lane's own 100-bar extraction stays its own cache entry.
 * - `isSynthetic` sources analyze to `unsupported-source` and surface as
 *   `grid` — status present, markers empty. The timeline draws nothing from
 *   it (§11: no fabricated beats on a fabricated envelope).
 * - Cancel-safe: a superseded URI can never land a stale grid (no race,
 *   no leak — §37.8).
 */

import { useEffect, useState } from 'react';

import { extractWaveform } from './WaveformExtractor';
import { analyzeWaveformData, type BeatGrid } from './beatAnalysis';

/** Analysis bar density for beat estimation. ~1000 bars over a typical
 *  10–30 s audio source gives 10–30 ms bars — a 120 BPM period spans 40+
 *  bars, well inside the ≥2.5-bar detectability guard. Cost is linear in
 *  bars for the candidate scan, and cached per URI. */
export const BEAT_ANALYSIS_BARS = 1024;

/**
 * Beat grid for one audio source, or null while it is unavailable.
 *
 * `grid` is never a partial guess: it is either null (no source, analysis in
 * flight, or the extract failed) or a complete `BeatGrid` whose `status`
 * says exactly whether markers exist and why. Consumers key all rendering
 * off `grid.status === 'ok' && grid.markersMs.length > 0`.
 */
export function useBeatGrid(audioUri: string | undefined): {
  grid: BeatGrid | null;
  analyzing: boolean;
} {
  const [grid, setGrid] = useState<BeatGrid | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  useEffect(() => {
    if (!audioUri) {
      setGrid(null);
      setAnalyzing(false);
      return;
    }

    let cancelled = false;
    setAnalyzing(true);
    setGrid(null);

    extractWaveform(audioUri, BEAT_ANALYSIS_BARS)
      .then((data) => {
        if (cancelled) return;
        setGrid(analyzeWaveformData(data));
        setAnalyzing(false);
      })
      .catch(() => {
        // extractWaveform resolves a flat fallback rather than rejecting in
        // normal operation; a rejection means the source is unusable — say
        // nothing, render nothing (fail-closed).
        if (!cancelled) {
          setGrid(null);
          setAnalyzing(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [audioUri]);

  return { grid, analyzing };
}
