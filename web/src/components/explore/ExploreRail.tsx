'use client';

/**
 * ExploreRail — the desktop (lg+) left discovery rail: the eBay-SRP /
 * Pinterest-browse idiom adapted to Explore. Everything the mobile
 * header-and-shelf stack carried is recomposed as one slim sticky
 * column beside the masonry canvas:
 *
 *   Departments — the category directory with resolved covers,
 *                 filtering the Explore canvas
 *   Trending    — the same query vocabulary the mobile header surfaces,
 *                 as a vertical list of links rather than a chip row
 *   Themes      — the authored TRENDING_TOPICS as compact media rows; a
 *                 theme only renders while a real cover resolves (never
 *                 a gradient slab)
 *
 * Row and group grammar mirrors SettingsRail (label-cased heads,
 * min-h-11 rows, flat canvas); stickiness mirrors the search
 * RefinementRail (top-18 under the 72px masthead, self-scrolling once
 * the column outgrows the viewport).
 */

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { useCategoryDirectory } from '@/components/search/useCategoryDirectory';
import { TRENDING_SEARCHES } from '@/components/search/taxonomy';
import { DATA_MODE } from '@/lib/api/client';
import { useTrendingSearches } from '@/lib/hooks/search-queries';
import { TRENDING_TOPICS, type ExploreTopic } from './topics';
import { useTopicCover } from './useTopicCover';

const LIVE = DATA_MODE === 'live';

const groupHead = 'px-3 pb-1.5 text-label text-text-muted';
const rowClass =
  'pressable flex min-h-11 items-center gap-2.5 rounded-md px-3 text-body text-text-secondary hover:bg-row hover:text-text-primary';

/** Same compaction TrendingShortcuts uses for measured demand counts. */
function formatFrequency(n: number): string {
  if (n < 1000) return `${n}`;
  const k = n / 1000;
  return `${k >= 10 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`;
}

interface ExploreRailProps {
  active: string;
  onChange: (slug: string) => void;
}

function Departments({ active, onChange }: ExploreRailProps) {
  const { categories, isResolved } = useCategoryDirectory();
  return (
    <section aria-label="Departments">
      <p className={groupHead}>Departments</p>
      <ul className="space-y-px">
        <li>
          <button
            type="button"
            aria-pressed={active === 'all'}
            onClick={() => onChange('all')}
            className={`${rowClass} w-full text-left aria-pressed:bg-row aria-pressed:font-semibold aria-pressed:text-text-primary`}
          >
            All discoveries
          </button>
        </li>
        {categories.map((cat) => (
          <li key={cat.slug}>
            <button
              type="button"
              onClick={() => onChange(cat.slug)}
              aria-pressed={active === cat.slug}
              aria-label={cat.name}
              className={`${rowClass} w-full text-left aria-pressed:bg-row aria-pressed:font-semibold aria-pressed:text-text-primary`}
            >
              {/* A department with no resolved cover keeps the plain text
                  row — the directory never fabricates media. */}
              {isResolved && cat.image ? (
                <AppImage
                  src={cat.image}
                  alt=""
                  fill
                  sizes="28px"
                  className="h-7 w-7 shrink-0 rounded-md"
                />
              ) : null}
              <span className="min-w-0 flex-1 clamp-1">{cat.name}</span>
              {active === cat.slug ? <Icon name="check" size={16} className="shrink-0" /> : null}
            </button>
          </li>
        ))}
        <li>
          <Link
            href="/categories"
            className={`${rowClass} font-medium text-text-primary`}
          >
            <span className="min-w-0 flex-1 clamp-1">All departments</span>
            <Icon name="forward" size={14} className="shrink-0 text-text-muted" />
          </Link>
        </li>
      </ul>
    </section>
  );
}

function TrendingLinks() {
  const searches = useTrendingSearches();
  const entries: { query: string; frequency?: number }[] = LIVE
    ? searches.entries
    : TRENDING_SEARCHES.map((query) => ({ query }));
  if (entries.length === 0) return null;
  return (
    <nav aria-label="Trending searches" className="mt-6">
      <p className={groupHead}>Trending</p>
      <ul className="space-y-px">
        {entries.map((entry) => (
          <li key={entry.query}>
            <Link
              href={`/search?q=${encodeURIComponent(entry.query)}`}
              className={rowClass}
            >
              <span className="min-w-0 flex-1 clamp-1">{entry.query}</span>
              {/* Demand evidence only when the tracker measured it —
                  absent counts stay omitted, never zeroed. */}
              {entry.frequency !== undefined && entry.frequency > 0 ? (
                <span className="tnum shrink-0 text-meta text-text-muted">
                  +{formatFrequency(entry.frequency)}
                </span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function ThemeRow({ topic }: { topic: ExploreTopic }) {
  const { cover, loading } = useTopicCover(topic);
  // Real media or nothing — a theme without a resolved cover omits
  // itself rather than render a placeholder slab.
  if (loading || !cover) return null;
  return (
    <li>
      <Link
        href={topic.href}
        aria-label={`${topic.label} — explore the theme`}
        className={rowClass}
      >
        <AppImage
          src={cover}
          alt=""
          fill
          sizes="36px"
          className="h-9 w-9 shrink-0 rounded-md"
        />
        <span className="min-w-0 flex-1 clamp-1">{topic.label}</span>
      </Link>
    </li>
  );
}

function ThemeList() {
  if (TRENDING_TOPICS.length === 0) return null;
  return (
    <nav aria-label="Explore themes" className="mt-6">
      <p className={groupHead}>Themes</p>
      <ul className="space-y-px">
        {TRENDING_TOPICS.map((topic) => (
          <ThemeRow key={topic.label} topic={topic} />
        ))}
      </ul>
    </nav>
  );
}

export function ExploreRail({ active, onChange }: ExploreRailProps) {
  return (
    <aside
      aria-label="Departments and discovery"
      className="border-r border-border-subtle pl-6 pr-5"
    >
      <div className="no-scrollbar sticky top-18 max-h-[calc(100dvh-4.5rem)] overflow-y-auto pb-8 pr-1 pt-1">
        <Departments active={active} onChange={onChange} />
        <TrendingLinks />
        <ThemeList />
      </div>
    </aside>
  );
}
