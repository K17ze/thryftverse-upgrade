// Shared type vocabulary for the public user-profile surface.

// Tab grammar for the public profile. There is deliberately no 'Likes' tab:
// unlike Depop (where likes are a public per-user collection), Thryftverse
// treats per-user like/save activity as private buyer intent —
// user_saved_listings (wishlist/saved) is strictly self-scoped
// (/users/me/*) and look_likes are never enumerated per user. The
// private_profile preference gates authored social content (Looks), not
// behavioural data, so exposing another user's likes has no privacy-model
// precedent. Do not add a public-likes surface without an opt-in preference.
export type UserProfileTab = 'Listings' | 'Looks' | 'Boards' | 'About' | 'Reviews';
export type UserProfileShopSegment = 'forsale' | 'sold';
export type UserProfileConnectionsSegment = 'followers' | 'following';

export interface UserProfileConnectionsSheetState {
  visible: boolean;
  segment: UserProfileConnectionsSegment;
}

export interface UserProfileResponseComposerState {
  visible: boolean;
  reviewId: string;
  reviewerName?: string;
  rating?: number;
}

export interface UserProfileReviewReportState {
  visible: boolean;
  reviewId: string;
}
