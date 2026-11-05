'use strict';
function orderedMembers(itemIds, items) {
  const byId = new Map(items.map(item => [item.id, item]));
  return [...new Set(itemIds)].flatMap(id => byId.has(id) ? [byId.get(id)] : []);
}
function moveMember(itemIds, itemId, offset) {
  const next = [...itemIds];
  const from = next.indexOf(itemId);
  const to = from + offset;
  if (!Number.isInteger(offset) || from < 0 || to < 0 || to >= next.length) return next;
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}
async function hydrateOrderedMembers(itemIds, resident, load, concurrency = 6, signal) {
  const unique = [...new Set(itemIds)];
  const known = new Map(resident.map(item => [item.id, item]));
  const missing = unique.filter(id => !known.has(id));
  const unavailableIds = [];
  let cursor = 0;
  async function worker() {
    while (cursor < missing.length) {
      if (signal?.aborted) { const error = new Error('Collection hydration was cancelled'); error.name = 'AbortError'; throw error; }
      const id = missing[cursor++];
      try {
        const item = await load(id);
        if (signal?.aborted) { const error = new Error('Collection hydration was cancelled'); error.name = 'AbortError'; throw error; }
        if (item && item.id === id) known.set(id, item);
        else unavailableIds.push(id);
      } catch (error) { if (signal?.aborted) throw error; unavailableIds.push(id); }
    }
  }
  await Promise.all(Array.from({length: Math.max(1, Math.min(missing.length, Math.floor(concurrency) || 1))}, worker));
  return {items: orderedMembers(unique, [...known.values()]), unavailableIds: unique.filter(id => unavailableIds.includes(id))};
}
exports.orderedMembers = orderedMembers;
exports.moveMember = moveMember;
exports.hydrateOrderedMembers = hydrateOrderedMembers;
