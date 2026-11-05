'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchSupportArticle, fetchSupportKnowledge } from '@/lib/api/services/support';

export function SupportKnowledgeSearch() {
  const [query, setQuery] = useState('');
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const search = useQuery({ queryKey: ['support', 'knowledge', query.trim()], enabled: query.trim().length >= 2, queryFn: ({ signal }) => fetchSupportKnowledge(query.trim(), signal), staleTime: 60_000 });
  const article = useQuery({ queryKey: ['support', 'knowledge-article', selectedSlug], enabled: !!selectedSlug, queryFn: ({ signal }) => fetchSupportArticle(selectedSlug!, signal) });
  return <section aria-label="Search help articles" className="mt-8 px-4 sm:px-6">
    <h2 className="text-section-title font-semibold text-text-primary">Search help</h2>
    <label htmlFor="support-knowledge-query" className="sr-only">Search help articles</label>
    <input id="support-knowledge-query" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search payments, returns, account…" className="mt-3 min-h-11 w-full rounded-md border border-border bg-surface px-3 text-body text-text-primary" />
    {search.isFetching ? <p role="status" className="mt-3 text-caption text-text-secondary">Searching help…</p> : null}
    {search.isError ? <p role="status" className="mt-3 text-caption text-text-muted">Help search is unavailable right now.</p> : null}
    {search.data?.length ? <ul className="mt-2 divide-y divide-border-subtle">{search.data.map((article) => <li key={`${article.articleId}:${article.articleVersionId}`} className="py-3">
      <button type="button" className="min-h-11 text-left text-body font-medium text-text-primary underline" onClick={() => setSelectedSlug(article.slug)}>{article.title}</button><p className="mt-1 text-caption text-text-secondary">{article.snippet}</p>
      <p className="mt-1 text-meta text-text-muted">{article.audience}{article.jurisdiction ? ` · ${article.jurisdiction}` : ''} · Updated {article.effectiveDate}</p>
    </li>)}</ul> : query.trim().length >= 2 && !search.isFetching && !search.isError ? <p className="mt-3 text-caption text-text-muted">No matching help articles.</p> : null}
    {selectedSlug ? <section aria-label="Help article" className="mt-4 rounded-lg border border-border-subtle bg-surface p-4">
      {article.isLoading ? <p role="status">Loading article…</p> : article.isError || !article.data?.version ? <p role="alert">This article is unavailable. Try searching again.</p> : <><div className="flex items-start justify-between gap-4"><h3 className="text-body font-semibold text-text-primary">{article.data.article.title}</h3><button type="button" className="min-h-11 underline" onClick={() => setSelectedSlug(null)}>Close</button></div><p className="mt-3 whitespace-pre-wrap text-caption text-text-secondary">{article.data.version.bodyMarkdown}</p></>}
    </section> : null}
  </section>;
}
