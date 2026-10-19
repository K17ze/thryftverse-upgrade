/**
 * Share — renderable share cards and canonical share-link builders.
 *
 * `ShareCard` is the external-surface identity card (shop passport /
 * listing hero+price) consumed by ShareSheet and SharePassportModal.
 * `shareLinks` owns the canonical `thryftverse.com` URL formats.
 */

export { ShareCard } from './ShareCard';
export type { ShareCardProps, ShopShareCardProps, ListingShareCardProps } from './ShareCard';
export {
  SHARE_WEB_BASE,
  SHARE_WEB_HOST,
  buildListingShareUrl,
  buildShopShareUrl,
  displayShareUrl,
} from './shareLinks';
