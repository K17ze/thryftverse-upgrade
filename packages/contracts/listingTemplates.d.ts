export interface TemplateFields {
  brand?: string; category?: string; subcategory?: string; condition?: string;
  size?: string; description?: string; tags?: string[]; price?: string;
  originalPrice?: string; sustainabilityTags?: string[]; shippingMethod?: string; shippingPayer?: string;
}
export interface ListingTemplate {
  id: string; name: string; fields: TemplateFields; useCount: number;
  lastUsedAt: string | null; createdAt: string; updatedAt: string;
}
export const templateFieldsSchema: Record<string, unknown>;
export function parseTemplateFields(value: unknown): TemplateFields;
export function normaliseTemplateFields(value: unknown): Required<TemplateFields>;
export function parseListingTemplate(value: unknown): ListingTemplate;
