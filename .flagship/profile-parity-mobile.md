# Mobile Profile Surface — Capability Inventory (frontend/ React Native)

Authority surfaces: `src/screens/MyProfileScreen.tsx` (owner), `src/screens/UserProfileScreen.tsx` (public/member), `src/screens/EditProfileScreen.tsx` (edit), `src/screens/ConnectionListScreen.tsx` (followers/following lists).

## A. OWN PROFILE — MyProfileScreen.tsx

| Capability | file:line | Affordance | Endpoint / destination |
|---|---|---|---|
| Cover media display (image + video, parallax, gradient fades) | components/myprofile/ProfileHeaderHero.tsx:97-122 (FlagshipProfileMedia) | edge-to-edge cover | `GET /users/me` (store.fetchMyProfile → services/profileApi.ts:146) |
| Settings entry | MyProfileScreen.tsx:267 → ProfileHeaderHero.tsx:127-137 | gear icon over cover | nav → `Settings` |
| Share profile (passport) | MyProfileScreen.tsx:165-169 → SharePassportModal.tsx | share icon → modal w/ card, "Copy link", "Share" (RN Share) | copies `https://thryftverse.com/@{username}` (SharePassportModal.tsx:50); no backend; **no QR** |
| Collapsed scroll header (username title) | ProfileHeaderHero.tsx:156-160 | animated header | — |
| Avatar seam display | components/profile/MyProfileIdentityHero.tsx:183-195 | 96pt avatar/monogram | — |
| Display name + verification tier badge | MyProfileIdentityHero.tsx:205-222 | text + tier icon (VERIFICATION_TIERS) | `GET /sellers/:id` (useSellerTrust, useListingQueries.ts:149) |
| Edit profile entry | MyProfileIdentityHero.tsx:225-235; MyProfileScreen.tsx:296 | pencil glyph on name row | nav → `EditProfile` |
| Followers stat → list | MyProfileScreen.tsx:298 | tappable count | nav → `ConnectionList {mode:'followers'}`; count from `GET /users/:id/follow-counts` (profileApi.ts:412) |
| Following stat → list | MyProfileScreen.tsx:299 | tappable count | nav → `ConnectionList {mode:'following'}` |
| Bio — linkified URLs + see-more truncation | MyProfileIdentityHero.tsx:20-83, 265 | inline tappable links | `Linking.openURL` |
| Meta line: response time · location · joined | MyProfileIdentityHero.tsx:171-177 | muted text | `GET /sellers/:id` |
| Website link | MyProfileIdentityHero.tsx:276-289 | tappable text | `Linking.openURL` |
| DEAD PROPS: For-sale stat, rating seam, sold stat | MyProfileScreen.tsx:294-301 passes onPressListings/onPressRating/onPressSold/rating/reviewCount/listingCount — all unused in MyProfileIdentityHero.tsx:140-155 destructure | none rendered | — |
| Holiday/vacation-mode banner | MyProfileScreen.tsx:305-310 → myprofile/AwayModeBanner.tsx | banner → `PrivacySettings` | state via `GET /users/me/preferences`; toggle writes `PATCH /users/me/preferences` (accountApi.ts:208; PrivacySettingsScreen.tsx:203) |
| Story highlights rail (owner, "New" tile) | MyProfileScreen.tsx:316-333 → poster/PosterHighlightsRail.tsx:234-242 | circular tiles, +New, long-press | `GET /users/:id/poster-highlights` (postersApi.ts:876); open → `PosterHighlightViewer`; create → `CreatePosterHighlight` (`POST /poster-highlights` postersApi.ts:894) |
| Marketplace utility rail | MyProfileScreen.tsx:171-193 → ProfileUtilityRail.tsx | tiles: Seller Hub, Auctions, Co-Own (w/ asset count) | nav → `SellerHub`, `AuctionHome`, `CoOwnHub`; holdings from `GET /co-own/assets` + `GET /users/:id/co-own/holdings` (marketApi.ts:1706, 2483) |
| Curated shop rail (featured listings) | MyProfileScreen.tsx:343-346 → profile/ShopRail.tsx | horizontal cards, pin badge, sold overlay | tap → `ManageListing {itemId}` |
| Tab rail: Shop / Looks / About / (Reviews conditional) | MyProfileScreen.tsx:227-235 → profile/MyProfileTabRail.tsx | animated-underline tabs | — |
| Listings tab: 3-col closet grid (12-item preview) | myprofile/ClosetGrid.tsx:63-182 | grid | tap tile → `ManageListing` (MyProfileScreen.tsx:215) |
| Listings reorder mode ("Edit order"/"Done") | ClosetGrid.tsx:79-163; hooks/myprofile/useMyProfileReorder.ts | full-screen modal; pin/unpin, shift L/R, rank badges (ClosetGridItem.tsx:92-152) | `PUT /storefronts/me/featured-listings` (storefrontApi.ts:148-155) |
| "View all" listings | ClosetGrid.tsx:165-173, 187-198; MyProfileScreen.tsx:366 | header link + capped footer | nav → `MyListings` |
| Empty closet CTAs: "Start selling", import listings | ClosetGrid.tsx:114-142; MyProfileScreen.tsx:367-368 | CTA + text link | nav → `Sell`, `CatalogImportStart` |
| Looks tab: grid, create, retry | StorefrontTabs.tsx:163-203 → profile/ProfileLooksGrid.tsx | grid + "Create Look" CTA | `GET /looks?creatorId=&status=published` (looksApi.ts:139-147); tile → `LookDetail`; create → `CreatorStudio {type:'look'}` |
| About tab: co-own portfolio preview | myprofile/StorefrontAboutTab.tsx:61-100 | card row → `CoOwnHub` | `GET /users/:id/co-own/holdings` |
| About tab: announcement, website, policies (payments/shipping/returns/additional/response rate/response time) | StorefrontAboutTab.tsx:102-165 | editorial rows | `GET /storefronts/me` (focus-refetched, useMyProfileData.ts:135) + `GET /sellers/:id` |
| About tab: "Edit shop details" | StorefrontAboutTab.tsx:173-181 | row link → `EditProfile` | — |
| Reviews tab (only if count>0): summary block + rows | StorefrontTabs.tsx:226-267 → profile/ProfileReviews.tsx | rating avg, 5→1 dist bars, reviewer/listing taps, photo thumbs, seller-response display | `GET /sellers/:id/reviews` (sellerReviewsApi.ts:66); reviewer → `openProfile`; listing → `openProductDetail` |
| Respond-to-review NOT wired on own profile | StorefrontTabs.tsx:258-263 renders ProfileReviewRow **without** onRespond — despite comment "Owner can respond" | n/a | (respond path exists: `POST /reviews/:id/response`) |
| Profile-completion panel + growth tasks | MyProfileScreen.tsx:393-408 → myprofile/CompletionGrowthPanel.tsx | progress bar, CTA, dismiss; "List first item", "Grow audience" | CTAs → `EditProfile {focus:'avatar'|'cover'}`, `Sell`, `CreatorAnalyticsDashboard` |
| Signed-out empty state | MyProfileScreen.tsx:237-249 | EmptyState → `Login` | — |

## B. OTHER MEMBER'S PROFILE — UserProfileScreen.tsx

| Capability | file:line | Affordance | Endpoint / destination |
|---|---|---|---|
| Profile aggregate (user+stats+viewer+away+trader+storefront) | hooks/userprofile/useUserProfileData.ts:47 → platform/server/usePublicProfileQuery.ts:16 | page data | `GET /users/:id/profile` (profileApi.ts:195) |
| Analytics: profile_viewed | UserProfileScreen.tsx:76 | auto | `track('profile_viewed')` |
| Self-ID redirect to owner tab | UserProfileScreen.tsx:68-72; navigation/openProfile.ts:34-45 | auto replace | nav → `MainTabs/Profile` |
| Top utility row: back, share, more | userprofile/UserProfileTopUtilityRow.tsx:54-86 | scrim icon buttons | share → SharePassportModal; more → ProfileMoreSheet |
| Collapsed header: back, avatar+name, Follow button, share | UserProfileCollapsedHeader.tsx:87-139 | sticky top bar | same follow/share mutations |
| Sticky tab rail + For sale/Sold segment | UserProfileStickyRail.tsx:57-78 | overlay rail | — |
| Hero: cover parallax, seam avatar, stats | profile/ProfileHero.tsx:145-236 | "For sale"→Listings+forsale; "Followers"→connections sheet; "Sold"→Listings+sold | counts from aggregate.stats |
| Verification badge next to name | ProfileHero.tsx:243-251 | tier icon | `GET /sellers/:id` |
| Bio (truncate/see-more), joined+response time, location, website | ProfileHero.tsx:258-291 | text/links | `Linking.openURL` |
| Message button (canMessage-gated) | ProfileHero.tsx:304-316; useUserProfileActions.ts:96-102 | filled button → `NewMessage {preselectedUserId}` | auth wall `requireAuth('message_seller')` |
| Follow / Unfollow (confirm alert) | ProfileHero.tsx:317-334; useUserProfileActions.ts:104-131 | text action | `POST /users/:id/follow`, `DELETE /users/:id/follow` (profileApi.ts:211-225); optimistic RQ update (useProfileSocialQueries.ts:90) |
| More sheet | ProfileSheets.tsx:66-101 | bottom sheet rows | — |
| · Share | ProfileSheets.tsx:76 | row | SharePassportModal |
| · Copy link | ProfileSheets.tsx:77; useUserProfileActions.ts:86-94 | row | clipboard `https://thryftverse.com/u/{userId}` (different URL form than passport's /@username) |
| · Report user | ProfileSheets.tsx:80,120-247 | report sheet: 6 radio reasons + details + submit | `POST /users/:id/report` (profileApi.ts:383) |
| · Mute / Unmute | ProfileSheets.tsx:81-85; actions:154-161 | row (silent toggle) | `POST/DELETE /users/:id/mute` (profileApi.ts:265-279) |
| · Restrict / Unrestrict (confirm sheet) | ProfileSheets.tsx:86-90, 312-354; actions:135,162-169 | row + confirm sheet | `POST/DELETE /users/:id/restrict` (profileApi.ts:300-314) |
| · Block / Unblock (confirm sheet) | ProfileSheets.tsx:91-95, 259-301; actions:145-152 | destructive row + confirm | `POST /users/:id/block`, `POST /users/:id/unblock` (profileApi.ts:229-243) |
| Away/holiday banner on target | UserProfileHeader.tsx:138-157 | banner w/ awayMessage + "Back {date}" | aggregate `away` field |
| Storefront announcement | UserProfileHeader.tsx:162-168 | text block | aggregate `storefront.announcement` |
| DSA Art.30 trader disclosure | UserProfileHeader.tsx:175-208 | Business/Private seller + legalName/address/reg/VAT/email | aggregate `trader` |
| Highlights rail (viewer — no New tile) | UserProfileHeader.tsx:212-219 | circular tiles | `GET /users/:id/poster-highlights` → `PosterHighlightViewer` |
| Shop rail (featured listings) | UserProfileHeader.tsx:224-227 | horizontal cards | featured order from `storefront.featuredListingIds`; tap → `openProductDetail` |
| Tabs: Listings / Looks / About / Reviews(conditional) | UserProfileScreen.tsx:264-269 → ProfileTabRail.tsx | underline tabs + For sale/Sold segmented control | — |
| Listings tab (active & sold segments, infinite) | useUserProfileData.ts:48-49 | 3-col grid, pagination, pull-refresh | `GET /users/:id/listings?status=active|sold` (listingsApi.ts:815); featured-first ordering client-side (useUserProfileData.ts:133-148) |
| Looks tab (infinite) | useUserProfileData.ts:50 | 3-col grid | `GET /looks?creatorId=&status=published` |
| About tab | userprofile/UserProfileAboutTab.tsx | announcement, bio, website, shop policies, response rate/time | aggregate + `GET /sellers/:id` |
| Reviews tab | UserProfileScreen.tsx:210-224 | summary + rows; reviewer/listing taps; **Report** link on rows | `GET /sellers/:id/reviews`; report → ReviewReportSheet → `POST /reviews/:id/report` (reviewApi.ts:106) |
| Seller respond composer | userprofile sheets → SellerResponseComposer.tsx | modal composer (only when targetUserId===currentUserId — unreachable since self redirects to MyProfile) | `POST /reviews/:id/response` (reviewApi.ts:78) |
| Connections sheet (followers/following) | PublicProfileConnectionsSheet.tsx | segmented sheet, infinite list, row → openProfile (no row-level follow buttons) | `GET /users/:id/followers`, `GET /users/:id/following` (profileApi.ts:419-437) |
| States: skeleton, error+retry, unavailable, blocked-by-target | ProfileStates.tsx; UserProfileScreen.tsx:243-256 | full-screen states; blocked keeps back+share | — |

## C. EDIT PROFILE — EditProfileScreen.tsx

| Capability | file:line | Affordance | Endpoint |
|---|---|---|---|
| Live preview header (cover+avatar+name+bio) | EditProfileScreen.tsx:410-426 → profile/EditProfilePreview.tsx | preview w/ camera buttons + progress rings | — |
| Avatar pick (1:1 crop, images only, ≤20MB) | useProfileMediaUpload.ts:231-309 (expo-image-picker, allowsEditing, aspect [1,1]) | camera badge on avatar | `POST /uploads/presign` → storage PUT → `POST /uploads/finalize` (mediaUpload.ts:122,230); asset committed via `PATCH /users/me {avatarAssetId}` |
| Cover pick (3:1 crop, images only) | useProfileMediaUpload.ts:239-243 | camera button on cover | same pipeline → `{coverAssetId}`; coverVideo field exists on API but picker is images-only |
| Upload failure: retry / discard | EditProfileScreen.tsx:428-478 | inline error rows | retry → same pipeline |
| Name (≤120, required) | EditProfileScreen.tsx:489-501 | text field | `PATCH /users/me` (profileApi.ts:171) |
| Username (≥3, ≤32, live debounced availability) | EditProfileScreen.tsx:188-209, 503-520 | field + checking/available/taken states | `GET /users/me/username-availability?username=` (profileApi.ts:180); 409→taken on PATCH |
| Pronouns (≤60) | EditProfileScreen.tsx:522-533 | field | `PATCH /users/me` |
| Bio (≤500 multiline, counter) | EditProfileScreen.tsx:537-547 | field | `PATCH /users/me` |
| Location (≤120) | EditProfileScreen.tsx:549-560 | field | `PATCH /users/me` |
| Website (≤255, URL validated) | EditProfileScreen.tsx:169-183, 562-575 | field w/ error | `PATCH /users/me` |
| Shop: announcement / shipping / returns / additional policies | EditProfileScreen.tsx:97-135, 579-643 | guarded fields (disabled until storefront loads, error retry) | `GET /storefronts/me`; `PUT /storefronts/me` (storefrontApi.ts:79,100) |
| AI-generated-content toggle (isAiCreator) | EditProfileScreen.tsx:645-661 | PremiumToggle | `PATCH /users/me` |
| Gender picker (+custom) | EditProfileScreen.tsx:666-680, 756-763 | BottomSheetPicker: Prefer not to say/Female/Male/Non-binary/Custom | `PATCH /users/me` |
| Email + email-verification (read-only) | EditProfileScreen.tsx:682-695 | read-only fields | — |
| Phone: API supports `phone` in UpdateProfileInput (profileApi.ts:159) but NO UI field | — | absent | — |
| Nav rows: Verification, Password, 2FA, Account control | EditProfileScreen.tsx:698-743 | FlagshipNavigationRows | nav → `Verification`, `ChangePassword`, `TwoFactorSetup`, `AccountControl` |
| Save (dirty-check, uploads-first, unsaved-changes guard) | EditProfileScreen.tsx:211-334, 314-330 | header Save button + discard ConfirmationSheet | `PATCH /users/me`; then `GET /users/me` refresh + RQ invalidation |
| focus param auto-opens media picker | EditProfileScreen.tsx:336-348; types.ts:242 | route param `focus:'avatar'|'cover'` | — |

## D. CONNECTION LIST (followers/following, both directions) — ConnectionListScreen.tsx

| Capability | file:line | Affordance | Endpoint |
|---|---|---|---|
| List w/ local search, pull-refresh, infinite scroll | ConnectionListScreen.tsx:71-221 | search bar + FlashList | `GET /users/:id/followers` / `/following` |
| Row tap → profile | ConnectionListScreen.tsx:99-104 | row | openProfile resolver |
| Per-row Follow/Following toggle | ConnectionListScreen.tsx:139, 275-315 | compact button (not on self rows) | `POST/DELETE /users/:id/follow` |

## E. Profile-adjacent capabilities NOT on profile surface
- Referral/invite: `InviteFriendsScreen.tsx` (server code, share link, stats, history; `services/referralsApi`) — reached outside profile (linking.ts:192 `invite` deep link). Signup referral code: SignUpScreen.tsx:45,531.
- Blocked/muted/restricted management lists: `GET /users/me/blocked-users` / `/muted-users` / `/restricted-users` (profileApi.ts:254,289,324) — surfaced via Settings/PrivacySettings, not profile.
- SellerStandardsBadges / ProfileTrustSignals exist (components/profile/) but are only used in `SellerInfoCard` (listing detail), not on profile screens.
- Appeals: `GET /appeals/:id`, `POST /appeals` (profileApi.ts:344-363) — moderation, not profile UI.
- User search: `GET /users/search?q=` (profileApi.ts:448).

## Endpoint summary (unique)
- `GET/PATCH /users/me` · `GET /users/me/username-availability` · `GET/PATCH /users/me/preferences` · `GET /users/me/blocked-users|muted-users|restricted-users` · `GET /users/search`
- `GET /users/:id/profile` (aggregate: user+stats+viewer+away+trader+storefront) · `GET /users/:id/listings?status` · `GET /users/:id/follow-counts` · `GET /users/:id/followers` · `GET /users/:id/following` · `POST/DELETE /users/:id/follow` · `POST /users/:id/block` · `POST /users/:id/unblock` · `POST/DELETE /users/:id/mute` · `POST/DELETE /users/:id/restrict` · `POST /users/:id/report` · `GET /users/:id/poster-highlights` · `GET /users/:id/co-own/holdings`
- `GET /sellers/:id` (trust) · `GET /sellers/:id/reviews` · `POST/DELETE /sellers/:id/follow` (alt follow path, unused on profile screen)
- `GET/PUT /storefronts/me` · `POST /storefronts/me/publish|pause|rollback` · `PUT /storefronts/me/featured-listings` · `GET /storefronts/:sellerId` (defined; profile uses aggregate instead)
- `POST /reviews/:id/response` · `POST /reviews/:id/report` · `GET/POST /orders/:id/review`
- `GET /looks?creatorId&status` (+ full look social verbs) · `GET /co-own/assets`
- `POST /uploads/presign` · `POST /uploads/finalize` · `GET /media/assets/:id` · `POST /media/assets/:id/publish`
- `POST /poster-highlights` (+ frames CRUD, viewer endpoints)
