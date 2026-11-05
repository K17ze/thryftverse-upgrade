import {fetchJson} from '../lib/apiClient';
import {parseListingTemplate, parseTemplateFields, type ListingTemplate, type TemplateFields} from '../../../packages/contracts/listingTemplates';
export type {ListingTemplate, TemplateFields};
export async function listListingTemplates(): Promise<ListingTemplate[]> {
  const res = await fetchJson<{ok:boolean; templates:unknown[]}>('/listing-templates');
  if (!res.ok || !Array.isArray(res.templates)) throw new Error('Templates could not be loaded');
  return res.templates.map(parseListingTemplate);
}
export async function createListingTemplate(name:string, fields:TemplateFields): Promise<ListingTemplate> {
  const res = await fetchJson<{ok:boolean; template:unknown}>('/listing-templates', {method:'POST',body:JSON.stringify({name,fields:parseTemplateFields(fields)})});
  if (!res.ok) throw new Error('Template was not saved');
  return parseListingTemplate(res.template);
}
export async function deleteListingTemplate(id:string): Promise<void> {
  const res = await fetchJson<{ok:boolean}>(`/listing-templates/${encodeURIComponent(id)}`,{method:'DELETE'});
  if (!res.ok) throw new Error('Template was not deleted');
}
export async function applyListingTemplate(id:string): Promise<ListingTemplate> {
  const res = await fetchJson<{ok:boolean; template:unknown}>(`/listing-templates/${encodeURIComponent(id)}/apply`,{method:'POST'});
  if (!res.ok) throw new Error('Template could not be applied');
  return parseListingTemplate(res.template);
}
