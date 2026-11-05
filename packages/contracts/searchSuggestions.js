'use strict';

/** Shared server-suggestion projection; invalid responses use client fallback. */
function parseSearchSuggestions(value) {
  if (!value || value.ok !== true || !Array.isArray(value.items)) throw new TypeError('Invalid search suggestions response');
  const categories = new Set(['sustainable', 'vintage', 'designer', 'furniture', 'value']);
  const seen = new Set();
  return value.items.map((item) => {
    if (!item || typeof item.id !== 'string' || !item.id.trim() || typeof item.query !== 'string' || !item.query.trim()
      || typeof item.label !== 'string' || !item.label.trim() || !categories.has(item.category)) throw new TypeError('Invalid search suggestion');
    return { id: item.id, label: item.label, query: item.query, category: item.category };
  }).filter((item) => {
    if (seen.has(item.query)) return false;
    seen.add(item.query);
    return true;
  });
}
module.exports = { parseSearchSuggestions };
