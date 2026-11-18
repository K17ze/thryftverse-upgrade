/** Per-listing membership for the authenticated owner. Revision is a canonical
 * nonnegative decimal string in the PostgreSQL bigint range. Legacy membership
 * starts at revision "0", including an existing saved listing. */
export interface WishlistMembership {
  listingId: string;
  present: boolean;
  revision: string;
}

/** GET and successful PUT /users/me/wishlist/items/:listingId. */
export interface WishlistMembershipResponse extends WishlistMembership {
  ok: true;
}

/** Successful PUT advances revision even when membership is already as asked. */
export interface SetWishlistMembershipRequest {
  present: boolean;
  expectedRevision: string;
}

/** HTTP 409. The stale PUT has made no changes. */
export interface WishlistMembershipConflict {
  ok: false;
  code: 'WISHLIST_CONFLICT';
  item: WishlistMembership;
  error: string;
}

/** After the first versioned write, legacy POST cannot overwrite this item. */
export interface WishlistVersionRequired {
  ok: false;
  code: 'WISHLIST_VERSION_REQUIRED';
  error: string;
}
