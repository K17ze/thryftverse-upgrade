'use strict';
const schema = require('./listingTemplates.schema.json');
const fields = schema.properties;
const {parseSellerSustainabilityTags}=require('./sustainabilityTags');

function parseTemplateFields(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Template fields must be an object');
  const result = {};
  for (const [key, entry] of Object.entries(value)) {
    const rule = fields[key];
    if (!rule) throw new TypeError(`Unsupported template field: ${key}`);
    if (entry === undefined) continue;
    if (rule.type === 'string') {
      if (typeof entry !== 'string' || entry.length > rule.maxLength) throw new TypeError(`Invalid template field: ${key}`);
      result[key] = entry;
    } else {
      if(key==='sustainabilityTags') { result[key]=parseSellerSustainabilityTags(entry); continue; }
      if (!Array.isArray(entry) || entry.length > rule.maxItems || entry.some(v => typeof v !== 'string' || v.length > rule.items.maxLength)) throw new TypeError(`Invalid template field: ${key}`);
      result[key] = [...entry];
    }
  }
  return result;
}

// Legacy local drafts may contain extra item-specific keys. Project these
// through the vocabulary, never carry photos/title into another listing.
function normaliseTemplateFields(value) {
  const source = value && typeof value === 'object' ? value : {};
  const result = {};
  for (const [key, rule] of Object.entries(fields)) {
    const entry = source[key];
    if(key==='sustainabilityTags') {
      try { result[key]=parseSellerSustainabilityTags(entry??[]); }
      catch { result[key]=[]; }
      continue;
    }
    result[key] = rule.type === 'string'
      ? (typeof entry === 'string' ? entry.slice(0, rule.maxLength) : '')
      : (Array.isArray(entry) ? entry.filter(v => typeof v === 'string').slice(0, rule.maxItems).map(v => v.slice(0, rule.items.maxLength)) : []);
  }
  return result;
}

function parseListingTemplate(value) {
  if (!value || typeof value !== 'object' || typeof value.id !== 'string' || !value.id || typeof value.name !== 'string' || !value.name.trim()) throw new TypeError('Invalid listing template response');
  if (!Number.isSafeInteger(value.useCount) || value.useCount < 0) throw new TypeError('Invalid template use count');
  if (typeof value.createdAt !== 'string' || typeof value.updatedAt !== 'string' || (value.lastUsedAt !== null && typeof value.lastUsedAt !== 'string')) throw new TypeError('Invalid template timestamps');
  return {...value, fields: parseTemplateFields(value.fields)};
}
exports.templateFieldsSchema = schema;
exports.parseTemplateFields = parseTemplateFields;
exports.normaliseTemplateFields = normaliseTemplateFields;
exports.parseListingTemplate = parseListingTemplate;
