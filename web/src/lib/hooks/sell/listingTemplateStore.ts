'use client';

/**
 * listingTemplateStore — the fixture/offline home for listing templates.
 *
 * Same mechanism the sell drafts already use (useSellDraftPersistence):
 * a versioned localStorage document, SSR-guarded, silent on storage
 * failure — templates are a convenience, never a hard dependency. This is
 * the store the composer reads in fixture mode and the graceful fallback
 * when the live /listing-templates endpoint is absent.
 *
 * Storage shape (versioned):
 *   { version: 1, templates: ListingTemplate[] }
 */

import {
  normaliseTemplateFields,
  type ListingTemplate,
  type ListingTemplateFields,
} from '@/components/sell/model/listingTemplate';

export const LISTING_TEMPLATES_STORAGE_KEY = 'thryftverse.sell-templates';

/** Local ceiling matching the backend's MAX_TEMPLATES_PER_SELLER so the
 *  picker enforces one rule regardless of backend. */
export const MAX_LISTING_TEMPLATES = 50;

interface StoredTemplateDocument {
  version: 1;
  templates: ListingTemplate[];
}

function toStoredTemplate(value: unknown): ListingTemplate | null {
  if (!value || typeof value !== 'object') return null;
  const src = value as Record<string, unknown>;
  if (typeof src.id !== 'string' || typeof src.name !== 'string') return null;
  return {
    id: src.id,
    name: src.name,
    fields: normaliseTemplateFields(src.fields ?? src.payload),
    useCount: typeof src.useCount === 'number' ? src.useCount : 0,
    lastUsedAt: typeof src.lastUsedAt === 'string' ? src.lastUsedAt : null,
    createdAt:
      typeof src.createdAt === 'string'
        ? src.createdAt
        : new Date().toISOString(),
    updatedAt:
      typeof src.updatedAt === 'string'
        ? src.updatedAt
        : new Date().toISOString(),
  };
}

export function loadLocalListingTemplates(): ListingTemplate[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LISTING_TEMPLATES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredTemplateDocument;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.templates)) {
      return [];
    }
    return parsed.templates
      .map(toStoredTemplate)
      .filter((t): t is ListingTemplate => t !== null);
  } catch {
    return [];
  }
}

function writeLocalListingTemplates(templates: ListingTemplate[]): void {
  if (typeof window === 'undefined') return;
  try {
    const doc: StoredTemplateDocument = { version: 1, templates };
    window.localStorage.setItem(
      LISTING_TEMPLATES_STORAGE_KEY,
      JSON.stringify(doc),
    );
  } catch {
    // Storage full / private mode — templates are a convenience, not a
    // failure. The in-memory copy still works for this session.
  }
}

/**
 * Create a template locally. Returns the row, or null when the seller is
 * already at the ceiling (the caller shows the limit copy instead of
 * silently dropping the write).
 */
export function createLocalListingTemplate(
  name: string,
  fields: ListingTemplateFields,
): ListingTemplate | null {
  const trimmed = name.trim().slice(0, 80);
  if (!trimmed) return null;
  const templates = loadLocalListingTemplates();
  if (templates.length >= MAX_LISTING_TEMPLATES) return null;
  const now = new Date().toISOString();
  const template: ListingTemplate = {
    id: `ltpl-local-${Date.now().toString(36)}-${Math.floor(
      Math.random() * 1_000_000,
    ).toString(36)}`,
    name: trimmed,
    fields: normaliseTemplateFields(fields),
    useCount: 0,
    lastUsedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  writeLocalListingTemplates([template, ...templates]);
  return template;
}

export function deleteLocalListingTemplate(id: string): void {
  writeLocalListingTemplates(
    loadLocalListingTemplates().filter((t) => t.id !== id),
  );
}

/** Local mirror of POST /listing-templates/:id/apply — bumps the usage
 *  signal so the ordering rule stays identical across backends. */
export function touchLocalListingTemplate(id: string): void {
  const templates = loadLocalListingTemplates();
  const index = templates.findIndex((t) => t.id === id);
  if (index < 0) return;
  templates[index] = {
    ...templates[index],
    useCount: templates[index].useCount + 1,
    lastUsedAt: new Date().toISOString(),
  };
  writeLocalListingTemplates(templates);
}
