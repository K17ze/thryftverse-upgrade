'use client';

import { useQuery } from '@tanstack/react-query';
import type { CreatorDocument } from '@/lib/api/services/creator';
import { fetchContentCredentials } from '@/lib/api/services/creator';

export function CreatorCredentialDisclosure({ document, assetIds: explicitAssetIds = [] }: { document: unknown; assetIds?: string[] }) {
  const pages = typeof document === 'object' && document !== null && Array.isArray((document as { pages?: unknown }).pages)
    ? (document as Pick<CreatorDocument, 'pages'>).pages : [];
  const assetIds = [...new Set([...explicitAssetIds, ...pages.flatMap((page) => page.layers.flatMap((layer) => {
    const id = layer.type === 'media' ? layer.payload?.mediaAssetId : undefined;
    const maskId = typeof layer.maskMediaAssetId === 'string' ? layer.maskMediaAssetId : undefined;
    return [id, maskId].filter((value): value is string => typeof value === 'string');
  }))])];
  const query = useQuery({ queryKey: ['public-content-credentials', assetIds], enabled: assetIds.length > 0,
    queryFn: async () => (await Promise.all(assetIds.map((id) => fetchContentCredentials(id)))).flat() });
  if (!query.data?.length) return null;
  const verified = query.data.every((record) => record.verified);
  const disclosed = query.data.some((record) => record.hasAiDisclosure);
  return <details className="absolute bottom-24 left-3 z-elevated max-w-[calc(100%-1.5rem)] rounded-md border border-white/20 bg-scrim-ink/75 px-3 py-2 text-scrim-text-primary backdrop-blur-sm">
    <summary className="cursor-pointer list-none text-meta font-medium">C2PA provenance · {verified ? 'verified' : 'unverified'}{disclosed ? ' · AI disclosed' : ''}</summary>
    <ul className="mt-2 space-y-2 text-meta">{query.data.map((record, index) => <li key={String(record.id ?? index)}><span>{String(record.specVersion)} · {record.verified ? 'verified' : 'unverified'} · {record.hasAiDisclosure ? 'AI-assisted edits disclosed' : 'no AI disclosure'}</span><details className="mt-1"><summary className="cursor-pointer underline">Inspect manifest and assertions</summary><pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-scrim-ink/40 p-2">{JSON.stringify(record.manifest ?? {}, null, 2)}{Array.isArray(record.assertionTypes) ? `\nAssertions: ${(record.assertionTypes as unknown[]).map(String).join(', ')}` : ''}</pre></details></li>)}</ul>
  </details>;
}
