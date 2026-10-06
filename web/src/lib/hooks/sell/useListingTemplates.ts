'use client';

/**
 * useListingTemplates — the composer's template shelf.
 *
 * Two backends, one contract:
 *   - fixture mode → the localStorage store (listingTemplateStore) — the
 *     same mechanism the sell drafts already persist through;
 *   - live mode    → GET/POST/DELETE /listing-templates (migration 347).
 *
 * Graceful degradation: if the live endpoint is absent or unreachable
 * (network failure, 404, 405), the hook degrades to the local store for
 * the rest of the session — the feature keeps working on device-local
 * truth, exactly like a resumed draft, instead of erroring a composer
 * affordance forever. Semantic rejections (a 4xx with a wire body, a 5xx)
 * are never degradation triggers: they surface to the caller so a refused
 * write can't silently land as a local-only copy the next session would
 * never see.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { DATA_MODE } from '@/lib/api/client';
import { ApiRequestError, isRecord } from '@/lib/api/http';
import * as service from '@/lib/api/services/listingTemplates';
import {
  createLocalListingTemplate,
  deleteLocalListingTemplate,
  loadLocalListingTemplates,
  MAX_LISTING_TEMPLATES,
  touchLocalListingTemplate,
} from './listingTemplateStore';
import {
  normaliseTemplateFields,
  type ListingTemplate,
  type ListingTemplateFields,
} from '@/components/sell/model/listingTemplate';

function fromDto(dto: service.ListingTemplateDto): ListingTemplate {
  return {
    id: dto.id,
    name: dto.name,
    fields: normaliseTemplateFields(dto.fields),
    useCount: dto.useCount,
    lastUsedAt: dto.lastUsedAt,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
  };
}

/**
 * True only when the live endpoint is unreachable or absent — the cases
 * where the local store is an honest fallback. fetchJson wraps transport
 * failures as ApiRequestError with no status; 404/405 mean the routes
 * aren't deployed. Any other status is the server answering with a real
 * refusal, which must surface — never degrade.
 */
function isEndpointAbsentError(err: unknown): boolean {
  if (!(err instanceof ApiRequestError)) return false;
  return err.status === undefined || err.status === 404 || err.status === 405;
}

export type SaveTemplateResult =
  | { ok: true; template: ListingTemplate }
  | { ok: false; reason: 'empty' | 'limit' | 'failed' };

export interface UseListingTemplatesResult {
  templates: ListingTemplate[];
  isLoading: boolean;
  /** True when the live read failed semantically — the picker shows its
   *  retry state. A transport miss that fell back to local is not an
   *  error; the local rows still render. */
  isError: boolean;
  saving: boolean;
  reload: () => void;
  saveTemplate: (
    name: string,
    fields: ListingTemplateFields,
  ) => Promise<SaveTemplateResult>;
  deleteTemplate: (id: string) => Promise<boolean>;
  /** Fire-and-forget usage signal — never blocks the apply. */
  recordApply: (id: string) => void;
}

export function useListingTemplates(): UseListingTemplatesResult {
  const [templates, setTemplates] = useState<ListingTemplate[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [saving, setSaving] = useState(false);
  // True once the live endpoint proves unreachable (transport failure,
  // 404, 405) — reads and writes degrade to local for the rest of the
  // session so a created template still lands somewhere truthful. A
  // semantic refusal never sets this: it surfaces to the caller instead.
  const localOnlyRef = useRef(DATA_MODE !== 'live');

  const load = useCallback(async () => {
    setIsLoading(true);
    if (!localOnlyRef.current) {
      try {
        const remote = await service.fetchListingTemplates();
        setTemplates(remote.map(fromDto));
        setIsError(false);
        setIsLoading(false);
        return;
      } catch (err) {
        if (isEndpointAbsentError(err)) {
          // Endpoint absent / network down → degrade to the draft-mechanism
          // store. The feature stays honest: local templates are the user's
          // own scaffolding, not a fabricated fixture set.
          localOnlyRef.current = true;
        } else {
          // The server answered with a real failure (5xx, unexpected 4xx)
          // — surface the picker's retry state rather than masking
          // server-held templates behind a local shelf they aren't on.
          setIsError(true);
          setIsLoading(false);
          return;
        }
      }
    }
    setTemplates(loadLocalListingTemplates());
    setIsError(false);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const saveTemplate = useCallback(
    async (name: string, fields: ListingTemplateFields): Promise<SaveTemplateResult> => {
      if (!name.trim()) return { ok: false, reason: 'empty' };
      if (templates.length >= MAX_LISTING_TEMPLATES) {
        return { ok: false, reason: 'limit' };
      }
      setSaving(true);
      try {
        if (!localOnlyRef.current) {
          try {
            const dto = await service.createListingTemplate({ name, fields });
            const template = fromDto(dto);
            setTemplates((t) => [template, ...t]);
            return { ok: true, template };
          } catch (err) {
            if (!isEndpointAbsentError(err)) {
              // The server refused the write — propagate the real
              // rejection instead of saving locally, where the row would
              // bypass the server cap and vanish next session.
              if (
                err instanceof ApiRequestError &&
                err.status === 409 &&
                isRecord(err.details) &&
                err.details.code === 'TEMPLATE_LIMIT_REACHED'
              ) {
                return { ok: false, reason: 'limit' };
              }
              return { ok: false, reason: 'failed' };
            }
            // Transport failure / endpoint absent — degrade for the
            // session, then fall through to the local write.
            localOnlyRef.current = true;
          }
        }
        const template = createLocalListingTemplate(name, fields);
        if (!template) return { ok: false, reason: 'limit' };
        setTemplates((t) => [template, ...t]);
        return { ok: true, template };
      } catch {
        return { ok: false, reason: 'failed' };
      } finally {
        setSaving(false);
      }
    },
    [templates.length],
  );

  const deleteTemplate = useCallback(
    async (id: string): Promise<boolean> => {
      // Optimistic remove — restore on failure so a flicker never loses a
      // row the server still holds.
      const previous = templates;
      setTemplates((t) => t.filter((x) => x.id !== id));
      if (localOnlyRef.current) {
        deleteLocalListingTemplate(id);
        return true;
      }
      try {
        await service.deleteListingTemplate(id);
        return true;
      } catch {
        setTemplates(previous);
        return false;
      }
    },
    [templates],
  );

  const recordApply = useCallback((id: string) => {
    setTemplates((t) =>
      t.map((x) =>
        x.id === id
          ? { ...x, useCount: x.useCount + 1, lastUsedAt: new Date().toISOString() }
          : x,
      ),
    );
    if (localOnlyRef.current) {
      touchLocalListingTemplate(id);
      return;
    }
    void service.recordListingTemplateApply(id).catch(() => {
      // Telemetry is best-effort — a missed signal never undoes the apply.
    });
  }, []);

  return {
    templates,
    isLoading,
    isError,
    saving,
    reload: load,
    saveTemplate,
    deleteTemplate,
    recordApply,
  };
}
