/** The device↔server clock skew, as the latest server stamp measured it.
 *
 *  The skew between this handset's clock and the server's is a device-level
 *  fact: every surface that reads a server-issued `now` computes the same
 *  thing (`serverMs - deviceMs`), and the answer is about the handset, not
 *  the surface. `useServerClock` publishes what it computes here so a
 *  surface with no stamp of its own can still count against the server's
 *  time — the chat offer card's expiry must not be decided by the handset
 *  clock (the rule the Offers screen anchors by), yet the chat pipeline
 *  carries no `serverNow` to anchor on.
 *
 *  Zero until something has observed a skew: a session that has never read
 *  a server timestamp counts on the handset alone, exactly as before —
 *  honest degradation, never a fabricated time. The last measured value is
 *  kept because clock skew drifts slowly; a surface that re-reads a stamp
 *  simply republishes. Same shape as `accountScope` — module state with a
 *  getter and a publisher, no React surface required. */
let offsetMs = 0;

export function getServerClockOffsetMs(): number {
  return offsetMs;
}

/** Publishes the skew a surface just measured against a server stamp.
 *  Non-finite values are ignored — a corrupt stamp must not poison the
 *  last good observation. */
export function setServerClockOffset(nextOffsetMs: number): void {
  if (Number.isFinite(nextOffsetMs)) offsetMs = nextOffsetMs;
}