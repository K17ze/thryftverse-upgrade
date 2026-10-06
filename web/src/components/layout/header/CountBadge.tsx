'use client';

/** Numeric utility badge. `alert` (danger) is reserved for counts that
 *  need action — unread notifications, new messages. A bag count is
 *  inventory, not an alarm, so it wears the neutral brand pill.
 *
 *  Unread grammar (charter §35.6, MobileTabBar parity): a single unread
 *  is a bare dot — no numeral chrome; two or more earns the 18px
 *  full-radius count pill capped at "99+". The bag count always shows
 *  the real number (inventory is the information). The `border-header`
 *  ring cuts the badge free of the glyph it overlaps — same role the
 *  tab bar's `border-surface` ring plays on its media-adjacent icons.
 *  Placement mirrors the tab bar geometry, mapped onto the 44px
 *  IconButton target (22px glyph ⇒ ~11px inset): the pill kisses the
 *  glyph's top-right corner, the dot sits one step deeper. */
export function CountBadge({
  count,
  tone = 'alert',
}: {
  count: number;
  tone?: 'alert' | 'neutral';
}) {
  if (count <= 0) return null;
  if (tone === 'alert' && count === 1) {
    return (
      <span
        className="pointer-events-none absolute right-1.5 top-2 h-2 w-2 rounded-full border border-header bg-danger"
        aria-hidden
      />
    );
  }
  return (
    <span
      className={`tnum pointer-events-none absolute right-0.5 top-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full border border-header px-1 text-micro font-bold leading-none ${
        tone === 'alert'
          ? 'bg-danger text-scrim-text-primary'
          : 'bg-brand text-text-inverse'
      }`}
      aria-hidden
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}
