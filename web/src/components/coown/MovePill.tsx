/**
 * MovePill — 24h move as toned ink, the LifecycleTag quiet grammar:
 * direction lives in the tone, no tinted badge around a bare number.
 * Neutral em dash when the market has not moved (or data is missing).
 */
export function MovePill({ pct, className = '' }: { pct: number | null; className?: string }) {
  // null or an exact zero both mean "no move to show" — a −0.0% green
  // would claim a direction the market didn't take.
  if (pct == null || pct === 0) {
    return <span className={`tnum text-meta text-text-muted ${className}`}>—</span>;
  }
  const up = pct > 0;
  return (
    <span
      className={`text-meta font-semibold tnum ${
        up ? 'text-coown-up' : 'text-coown-down'
      } ${className}`}
    >
      {pct > 0 ? '+' : '−'}
      {Math.abs(pct).toFixed(1)}%
    </span>
  );
}
