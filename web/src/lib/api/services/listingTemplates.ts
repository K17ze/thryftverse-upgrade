/**
 * Web listing-template service — the live side of the W26-H seller-tooling
 * loop. Routes are member-scoped (resolveAuthenticatedUserId); the composer
 * gates template writes behind the signup wall and only reads for a
 * signed-in seller. Fixture mode never calls this — the composer uses the
 * localStorage store (lib/hooks/sell/listingTemplateStore) instead.
 *
 * Wire contract (backend routes/listingTemplates.ts, migration 347):
 *   GET    /listing-templates            → { ok, templates[] }
 *   POST   /listing-templates            → { ok, template }  (201)
 *   PATCH  /listing-templates/:id        → { ok, template }
 *   POST   /listing-templates/:id/apply  → { ok, template }  (usage signal)
 *   DELETE /listing-templates/:id        → { ok }
 *
 * `fields` is the composer draft subset — the backend's strict schema
 * rejects photos/media/title keys with a 400 (ZodError → 400 via the
 * global error handler), so media can never persist server-side.
 */

import { fetchJson } from '../http';
import { parseListingTemplate } from '../../../../../packages/contracts/listingTemplates';
import type { ListingTemplateFields } from '@/components/sell/model/listingTemplate';

export interface ListingTemplateDto {
  id: string;
  name: string;
  /** Server column name is `payload`; the wire exposes it as `fields`. */
  fields: unknown;
  useCount: number;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ListResponse {
  ok: boolean;
  templates?: ListingTemplateDto[];
}

interface TemplateResponse {
  ok: boolean;
  template?: ListingTemplateDto;
}

export async function fetchListingTemplates(
  signal?: AbortSignal,
): Promise<ListingTemplateDto[]> {
  const res = await fetchJson<ListResponse>('/listing-templates', {
    signal,
  });
  if (!res.ok || !Array.isArray(res.templates)) throw new Error('Templates could not be loaded');
  return res.templates.map(parseListingTemplate);
}

export async function createListingTemplate(input: {
  name: string;
  fields: ListingTemplateFields;
}): Promise<ListingTemplateDto> {
  const res = await fetchJson<TemplateResponse>('/listing-templates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: input.name, fields: input.fields }),
  });
  if (!res.ok || !res.template) {
    throw new Error('Template was not created');
  }
  return parseListingTemplate(res.template);
}

export async function deleteListingTemplate(id: string): Promise<void> {
  await fetchJson<{ ok: boolean }>(
    `/listing-templates/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

/**
 * Record an apply — bumps the honest usage signal the list ordering reads.
 * Best-effort by design: callers fire-and-forget so a telemetry miss never
 * blocks the apply itself.
 */
export async function recordListingTemplateApply(
  id: string,
): Promise<ListingTemplateDto | null> {
  const res = await fetchJson<TemplateResponse>(
    `/listing-templates/${encodeURIComponent(id)}/apply`,
    { method: 'POST' },
  );
  return res.ok && res.template ? res.template : null;
}
