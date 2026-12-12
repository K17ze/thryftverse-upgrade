/** Remove a repeated leading headline while keeping any following detail. */
export function removeRepeatedHeadline(body: string, headline: string): string | null {
  const cleanHeadline = headline.trim();
  const candidate = body.trimStart();
  if (!cleanHeadline || candidate.slice(0, cleanHeadline.length).toLocaleLowerCase() !== cleanHeadline.toLocaleLowerCase()) {
    return null;
  }

  const boundary = candidate.charAt(cleanHeadline.length);
  if (boundary && !/[\s:;,\.!?—–-]/u.test(boundary)) return null;

  const remainder = candidate.slice(cleanHeadline.length).replace(/^[\s:;,\.!?—–-]+/u, '').trim();
  return remainder || null;
}
