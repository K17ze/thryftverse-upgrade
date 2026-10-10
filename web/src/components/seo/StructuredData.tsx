/**
 * StructuredData — renders schema.org nodes as a JSON-LD script.
 *
 * Server-side by construction: every node this project emits is projected
 * from a row the server resolved (see lib/seo/structuredData), so a node
 * can only exist where the data exists. A client-side variant would mean
 * markup describing a page state the crawler never fetched.
 *
 * The script sits in the document body, which is where the major search
 * engines read it from; `<head>` placement buys nothing and would force
 * every route to thread nodes through `generateMetadata`, where they would
 * be a string instead of a projection of the resolved row.
 */

import { jsonLdScriptBody, type JsonLdNode } from '@/lib/seo/structuredData';

interface StructuredDataProps {
  /** Nulls are expected — a builder returns null when a row cannot support
   *  the node. They are dropped here so no call site has to branch. */
  nodes: (JsonLdNode | null | undefined)[];
}

export function StructuredData({ nodes }: StructuredDataProps) {
  const present = nodes.filter((node): node is JsonLdNode => node != null);
  if (present.length === 0) return null;
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: jsonLdScriptBody(present) }}
    />
  );
}
