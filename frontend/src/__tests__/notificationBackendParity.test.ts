import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NotificationEventRegistry } from '../services/notificationsApi';
import { NOTIFICATION_BADGE_DISPLAY_CAP } from '../components/notifications/notificationViewModels';

/**
 * Backend↔frontend registry parity — the client keeps a local mirror of
 * the server's NOTIFICATION_EVENT_REGISTRY for cached/offline payloads
 * (live responses carry wire V2 fields, which win). Any drift in
 * semanticRole / attention / requiresAction means stale-cache rows and
 * live rows render the same event differently.
 *
 * The backend registry is a pure TypeScript module, but importing it
 * would drag the backend's dependency graph into the frontend test
 * bundle — so it is source-scanned instead (the same technique the
 * backend's own notificationContract.test.ts uses for index.ts).
 */

type Scalars = { semanticRole: string; attention: string; requiresAction: string };

const BACKEND_REGISTRY_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../backend/api/src/lib/notificationEventRegistry.ts',
);

const BACKEND_ROUTE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../backend/api/src/routes/notifications.ts',
);

/** Extract the top-level `{ ... }` literal that follows `marker`. */
function extractObjectLiteral(src: string, marker: string): string {
  const markerIndex = src.indexOf(marker);
  if (markerIndex < 0) throw new Error(`marker not found: ${marker}`);
  const open = src.indexOf('{', markerIndex);
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < src.length; i += 1) {
    const c = src[i];
    if (quote) {
      if (c === quote && src[i - 1] !== '\\') quote = null;
    } else if (c === '"' || c === "'" || c === '`') {
      quote = c;
    } else if (c === '{') {
      depth += 1;
    } else if (c === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(open + 1, i);
    }
  }
  throw new Error(`unbalanced object literal after: ${marker}`);
}

/** Walk top-level `name: { ... }` entries and read the three scalar fields. */
function parseEntries(body: string): Record<string, Scalars> {
  const out: Record<string, Scalars> = {};
  let i = 0;
  const keyRe = /['"]?([A-Za-z_.,]+)['"]?\s*:\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = keyRe.exec(body)) !== null) {
    const name = m[1];
    let depth = 1;
    let j = keyRe.lastIndex;
    while (j < body.length) {
      if (body[j] === '{') depth += 1;
      else if (body[j] === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
      j += 1;
    }
    const block = body.slice(keyRe.lastIndex, j);
    const role = /semanticRole:\s*['"](\w+)['"]/.exec(block);
    const att = /attention:\s*['"](\w+)['"]/.exec(block);
    const req = /requiresAction:\s*(\w+)/.exec(block);
    out[name] = {
      semanticRole: role?.[1] ?? '?',
      attention: att?.[1] ?? '?',
      requiresAction: req?.[1] ?? '?',
    };
    keyRe.lastIndex = j + 1;
    i = j;
  }
  void i;
  return out;
}

const backendSrcRaw = fs.readFileSync(BACKEND_REGISTRY_PATH, 'utf-8');
// Strip line comments — registry values contain no '//' sequences, and
// apostrophes inside comments would otherwise unbalance the quote scan.
const backendSrc = backendSrcRaw.replace(/\/\/[^\n]*/g, '');
const backendEntries = parseEntries(
  extractObjectLiteral(backendSrc, 'export const NOTIFICATION_EVENT_REGISTRY'),
);

const frontendEntries: Record<string, Scalars> = Object.fromEntries(
  Object.entries(NotificationEventRegistry).map(([k, v]) => [
    k,
    {
      semanticRole: v.semanticRole,
      attention: v.attention,
      requiresAction: String(v.requiresAction),
    },
  ]),
);

// Frontend-only defensive alias for legacy producers that emitted the old
// follow event name; the backend registry has never declared it. If the
// alias is ever retired, remove it from this allowlist AND the union.
const FRONTEND_ONLY_ALLOWLIST = new Set(['follow_received']);

describe('backend ↔ frontend notification registry parity', () => {
  it('locates and parses the backend registry', () => {
    expect(Object.keys(backendEntries).length).toBeGreaterThan(50);
  });

  it('every backend-registered type exists in the frontend mirror', () => {
    const missing = Object.keys(backendEntries).filter((k) => !(k in frontendEntries));
    expect(missing).toEqual([]);
  });

  it('frontend-only entries are limited to the declared compat allowlist', () => {
    const extra = Object.keys(frontendEntries).filter((k) => !(k in backendEntries));
    expect(extra.sort()).toEqual([...FRONTEND_ONLY_ALLOWLIST].sort());
  });

  it.each(Object.keys(backendEntries))(
    '%s mirrors semanticRole, attention and requiresAction',
    (eventType) => {
      expect(frontendEntries[eventType], `missing frontend entry for ${eventType}`).toBeDefined();
      expect(frontendEntries[eventType]).toEqual(backendEntries[eventType]);
    },
  );
});

/**
 * Badge display-cap parity. The unread-count endpoint caps `displayCount`
 * at the backend's NOTIFICATION_BADGE_DISPLAY_CAP; the badge grammar caps
 * its rendered label at the frontend's constant of the same name. The two
 * must be one number or the server-canonical cap and the client-rendered
 * cap disagree — source-scanned for the same reason the registry is.
 */
describe('badge display-cap parity', () => {
  it('the frontend cap equals the backend unread-count display cap', () => {
    const routeSrc = fs.readFileSync(BACKEND_ROUTE_PATH, 'utf-8');
    const match = /export const NOTIFICATION_BADGE_DISPLAY_CAP\s*=\s*(\d+)/.exec(routeSrc);
    expect(match, 'backend route must export NOTIFICATION_BADGE_DISPLAY_CAP').not.toBeNull();
    expect(Number(match?.[1])).toBe(NOTIFICATION_BADGE_DISPLAY_CAP);
    // The cap is the iOS app-badge convention — the value the app's badge
    // family has always rendered past (HomeHeader, AppIconButton,
    // TabNavigator, web notifications page).
    expect(NOTIFICATION_BADGE_DISPLAY_CAP).toBe(99);
  });
});
