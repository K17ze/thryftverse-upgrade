/** URI schemes that refer to media held by the publishing client. */
const LOCAL_MEDIA_URI_PREFIXES = [
  'file://',
  'ph://',
  'asset://',
  'data:',
  'blob:',
  'content://',
  'assets-library://',
];

/** Browser object URLs are upload sources, never publishable server URLs. */
export function isLocalCreatorMediaUri(uri: string): boolean {
  return LOCAL_MEDIA_URI_PREFIXES.some((prefix) => uri.slice(0, prefix.length).toLowerCase() === prefix);
}
