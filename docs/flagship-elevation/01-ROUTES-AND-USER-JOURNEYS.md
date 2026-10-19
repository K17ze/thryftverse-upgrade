# Route and service audit ledger

13 October 2026: inventoried registrations and module paths. NOT AUDITED means the user journey, live data, accessibility and native render have not yet been verified. Repeated registrations are retained because navigator context can change behavior.

| Route | Registration evidence | Status |
|---|---|---|
| AgeVerification | frontend/src/screens/AgeVerificationScreen | NOT AUDITED |
| Onboarding | frontend/src/screens/OnboardingScreen | NOT AUDITED |
| AuthLanding | frontend/src/navigation/AppNavigator.tsx | NOT AUDITED |
| Login | frontend/src/screens/LoginScreen | NOT AUDITED |
| SignUp | frontend/src/screens/SignUpScreen | NOT AUDITED |
| BiometricLogin | frontend/src/screens/BiometricLoginScreen | NOT AUDITED |
| ForgotPassword | frontend/src/screens/ForgotPasswordScreen | NOT AUDITED |
| ResetPassword | frontend/src/screens/ResetPasswordScreen | NOT AUDITED |
| Personalisation | frontend/src/screens/PersonalisationScreen | NOT AUDITED |
| MainTabs | frontend/src/navigation/AppNavigator.tsx | NOT AUDITED |
| ItemDetail | frontend/src/screens/ItemDetailScreen | AUDITED src w1-3 (PDP trust, anti-sniping); native render unverified |
| CategoryDetail | frontend/src/screens/CategoryDetailScreen | NOT AUDITED |
| Browse | frontend/src/screens/BrowseScreen | AUDITED src w2 (search/filter depth); native render unverified |
| Closet | frontend/src/screens/ClosetScreen | AUDITED src w1-2 (saved signals, blurhash); native render unverified |
| CollectionDetail | frontend/src/screens/CollectionDetailScreen | NOT AUDITED |
| CategoryTree | frontend/src/screens/CategoryTreeScreen | NOT AUDITED |
| Filter | frontend/src/screens/FilterScreen | AUDITED src w2; native render unverified |
| NotificationsList | frontend/src/screens/NotificationsScreen | NOT AUDITED |
| PosterViewer | frontend/src/screens/PosterViewerScreen | NOT AUDITED |
| PosterStoryActivity | frontend/src/screens/PosterStoryActivityScreen | NOT AUDITED |
| PosterArchive | frontend/src/screens/PosterArchiveScreen | NOT AUDITED |
| PosterHighlightViewer | frontend/src/screens/PosterHighlightViewerScreen | NOT AUDITED |
| CreatePosterHighlight | frontend/src/screens/CreatePosterHighlightScreen | NOT AUDITED |
| Sell | frontend/src/screens/SellScreen | NOT AUDITED |
| CatalogImportStart | frontend/src/screens/CatalogImportStartScreen | NOT AUDITED |
| CatalogImportConsent | frontend/src/screens/CatalogImportConsentScreen | NOT AUDITED |
| CatalogImportProgress | frontend/src/screens/CatalogImportProgressScreen | NOT AUDITED |
| CatalogImportReview | frontend/src/screens/CatalogImportReviewScreen | NOT AUDITED |
| CatalogImportItem | frontend/src/screens/CatalogImportItemScreen | NOT AUDITED |
| CatalogImportSummary | frontend/src/screens/CatalogImportSummaryScreen | NOT AUDITED |
| AuctionHome | frontend/src/screens/AuctionHomeScreen | AUDITED src w1; native render unverified |
| SellerAuctionCentre | frontend/src/screens/SellerAuctionCentreScreen | AUDITED src w1; native render unverified |
| CreateAuction | frontend/src/screens/CreateAuctionScreen | NOT AUDITED |
| AuctionDetail | frontend/src/screens/AuctionDetailScreen | AUDITED src w1+3 (anti-sniping echo); native render unverified |
| CreateCoOwn | frontend/src/screens/CreateSyndicateScreen | NOT AUDITED |
| MarketLedger | frontend/src/screens/MarketLedgerScreen | NOT AUDITED |
| CoOwnHub | frontend/src/screens/SyndicateHubScreen | NOT AUDITED |
| AssetDetail | frontend/src/screens/AssetDetailScreen | NOT AUDITED |
| AssetDueDiligence | frontend/src/screens/AssetDueDiligenceScreen | NOT AUDITED |
| Trade | frontend/src/screens/TradeScreen | NOT AUDITED |
| Portfolio | frontend/src/screens/PortfolioScreen | NOT AUDITED |
| MyBids | frontend/src/screens/MyBidsScreen | PARTIAL w1 (status chips); screen not audited |
| MyListings | frontend/src/screens/MyListingsScreen | NOT AUDITED |
| InventoryManagement | frontend/src/screens/InventoryManagementScreen | NOT AUDITED |
| SellerAnalytics | frontend/src/screens/SellerAnalyticsScreen | NOT AUDITED |
| SellerHub | frontend/src/screens/SellerHubScreen | NOT AUDITED |
| CreatorAnalyticsDashboard | frontend/src/screens/CreatorAnalyticsDashboardScreen | NOT AUDITED |
| BundleBag | frontend/src/screens/BundleBagScreen | NOT AUDITED |
| VerificationResponse | frontend/src/screens/VerificationResponseScreen | NOT AUDITED |
| CoOwnOrderHistory | frontend/src/screens/SyndicateOrderHistoryScreen | NOT AUDITED |
| AssetLeaderboard | frontend/src/screens/AssetLeaderboardScreen | NOT AUDITED |
| Buyout | frontend/src/screens/BuyoutScreen | NOT AUDITED |
| CorporateActionDetail | frontend/src/screens/CorporateActionDetailScreen | NOT AUDITED |
| CorporateActionVote | frontend/src/screens/CorporateActionVoteScreen | NOT AUDITED |
| DistributionHistory | frontend/src/screens/DistributionHistoryScreen | NOT AUDITED |
| CoOwnOnboarding | frontend/src/screens/SyndicateOnboardingScreen | NOT AUDITED |
| Chat | frontend/src/screens/ChatScreen | AUDITED src w1; native render unverified |
| Inbox | frontend/src/screens/InboxScreen | NOT AUDITED |
| CreateGroupChat | frontend/src/screens/CreateGroupChatScreen | NOT AUDITED |
| GroupChat | frontend/src/screens/GroupChatScreen | AUDITED src w1; native render unverified |
| GroupChatInfo | frontend/src/screens/GroupChatInfoScreen | NOT AUDITED |
| GroupMembers | frontend/src/screens/GroupMembersScreen | NOT AUDITED |
| GroupPermissions | frontend/src/screens/GroupPermissionsScreen | NOT AUDITED |
| GroupBotManagement | frontend/src/screens/GroupBotManagementScreen | NOT AUDITED |
| BotDirectory | frontend/src/screens/BotDirectoryScreen | NOT AUDITED |
| BotDetail | frontend/src/screens/BotDetailScreen | NOT AUDITED |
| CustomBots | frontend/src/screens/CustomBotsScreen | NOT AUDITED |
| BotBuilder | frontend/src/screens/BotBuilderScreen | NOT AUDITED |
| EditGroup | frontend/src/screens/EditGroupScreen | NOT AUDITED |
| UserProfile | frontend/src/screens/UserProfileScreen | AUDITED src w1+3 (away/rating); native render unverified |
| ConnectionList | frontend/src/screens/ConnectionListScreen | NOT AUDITED |
| LookDetail | frontend/src/screens/LookDetailScreen | NOT AUDITED |
| AccountSecurity | frontend/src/screens/AccountSecurityScreen | NOT AUDITED |
| AccountSecurityRecovery | frontend/src/screens/AccountSecurityRecoveryScreen | NOT AUDITED |
| Settings | frontend/src/screens/SettingsScreen | NOT AUDITED |
| EditProfile | frontend/src/screens/EditProfileScreen | NOT AUDITED |
| AccountSettings | frontend/src/screens/AccountSettingsScreen | NOT AUDITED |
| AccountControl | frontend/src/screens/AccountControlScreen | NOT AUDITED |
| SavedAddresses | frontend/src/screens/SavedAddressesScreen | NOT AUDITED |
| Payments | frontend/src/screens/PaymentsScreen | NOT AUDITED |
| PushNotifications | frontend/src/screens/PushNotificationsScreen | NOT AUDITED |
| HelpSupport | frontend/src/screens/HelpSupportScreen | NOT AUDITED |
| ChangePassword | frontend/src/screens/ChangePasswordScreen | NOT AUDITED |
| TwoFactorSetup | frontend/src/screens/TwoFactorSetupScreen | NOT AUDITED |
| ChatSettings | frontend/src/screens/ChatSettingsScreen | NOT AUDITED |
| ActiveSessions | frontend/src/screens/ActiveSessionsScreen | NOT AUDITED |
| BlockedUsers | frontend/src/screens/BlockedUsersScreen | NOT AUDITED |
| RestrictedAccounts | frontend/src/screens/RestrictedAccountsScreen | NOT AUDITED |
| PrivacySettings | frontend/src/screens/PrivacySettingsScreen | AUDITED src w3 (effective-away); native render unverified |
| About | frontend/src/screens/AboutScreen | NOT AUDITED |
| MutedConversations | frontend/src/screens/MutedConversationsScreen | NOT AUDITED |
| ArchivedConversations | frontend/src/screens/ArchivedConversationsScreen | NOT AUDITED |
| ManageQuickReplies | frontend/src/screens/ManageQuickRepliesScreen | NOT AUDITED |
| ConnectedAccounts | frontend/src/screens/ConnectedAccountsScreen | NOT AUDITED |
| EmailNotifications | frontend/src/screens/EmailNotificationsScreen | NOT AUDITED |
| AccessibilitySettings | frontend/src/screens/AccessibilitySettingsScreen | NOT AUDITED |
| DeleteAccount | frontend/src/screens/DeleteAccountScreen | NOT AUDITED |
| DataExport | frontend/src/screens/DataExportScreen | NOT AUDITED |
| Verification | frontend/src/screens/VerificationScreen | NOT AUDITED |
| VerificationStatus | frontend/src/screens/VerificationStatusScreen | NOT AUDITED |
| SellerVerification | frontend/src/screens/SellerVerificationScreen | NOT AUDITED |
| KYCVerification | frontend/src/screens/KYCVerificationScreen | NOT AUDITED |
| AIPreferences | frontend/src/screens/AIPreferencesScreen | NOT AUDITED |
| SustainabilityPreferences | frontend/src/screens/SustainabilityPreferencesScreen | NOT AUDITED |
| DataPrivacy | frontend/src/screens/DataPrivacyScreen | NOT AUDITED |
| NotificationPreferences | frontend/src/screens/NotificationPreferencesScreen | NOT AUDITED |
| AIAgentIntegration | frontend/src/screens/AIAgentIntegrationScreen | NOT AUDITED |
| AgentLedger | frontend/src/screens/AgentLedgerScreen | NOT AUDITED |
| AgentMemory | frontend/src/screens/AgentMemoryScreen | NOT AUDITED |
| Wallet | frontend/src/screens/WalletScreen | NOT AUDITED |
| SellerEarnings | frontend/src/screens/SellerEarningsScreen | NOT AUDITED |
| WalletConvert | frontend/src/screens/WalletConvertScreen | NOT AUDITED |
| WalletExchange | frontend/src/screens/WalletExchangeScreen | NOT AUDITED |
| WalletHistory | frontend/src/screens/WalletHistoryScreen | NOT AUDITED |
| MyOrders | frontend/src/screens/MyOrdersScreen | NOT AUDITED |
| MakeOffer | frontend/src/screens/MakeOfferScreen | AUDITED src w2+3 (floor reroute); native render unverified |
| Offers | frontend/src/screens/OffersScreen | AUDITED src w2+3 (lifecycle+floor); native render unverified |
| Postage | frontend/src/screens/PostageScreen | NOT AUDITED |
| InviteFriends | frontend/src/screens/InviteFriendsScreen | NOT AUDITED |
| BalanceHistory | frontend/src/screens/BalanceHistoryScreen | NOT AUDITED |
| AddBankAccount | frontend/src/screens/AddBankAccountScreen | NOT AUDITED |
| OrderDetail | frontend/src/screens/OrderDetailScreen | NOT AUDITED |
| SellerFulfilment | frontend/src/screens/SellerFulfilmentScreen | NOT AUDITED |
| OrderReceipt | frontend/src/screens/OrderReceiptScreen | NOT AUDITED |
| Checkout | frontend/src/screens/CheckoutScreen | AUDITED src w2+3 (totals/hold/idempotency); native render unverified |
| AddressForm | frontend/src/screens/AddressFormScreen | NOT AUDITED |
| Success | frontend/src/screens/SuccessScreen | NOT AUDITED |
| ManageListing | frontend/src/screens/ManageListingScreen | NOT AUDITED |
| Withdraw | frontend/src/screens/WithdrawScreen | NOT AUDITED |
| ListingSuccess | frontend/src/screens/ListingSuccessScreen | NOT AUDITED |
| EditListing | frontend/src/screens/EditListingScreen | NOT AUDITED |
| WriteReview | frontend/src/screens/WriteReviewScreen | NOT AUDITED |
| Report | frontend/src/screens/ReportScreen | NOT AUDITED |
| Appeal | frontend/src/screens/AppealScreen | NOT AUDITED |
| VisualSearch | frontend/src/screens/VisualSearchScreen | NOT AUDITED |
| CreatorStudio | frontend/src/creator | PARTIAL — persistence slice; native gate open |
| CreatorDraftList | frontend/src/creator/studio/CreatorDraftListScreen | PARTIAL — persistence slice; native gate open |
| OutfitBuilder | frontend/src/screens/OutfitBuilderScreen | NOT AUDITED |
| CoOwnIssue | frontend/src/screens/CoOwnIssueScreen | NOT AUDITED |
| ConversationInfo | frontend/src/screens/ConversationInfoScreen | NOT AUDITED |
| MessageRequests | frontend/src/screens/MessageRequestsScreen | NOT AUDITED |
| NewMessage | frontend/src/screens/NewMessageScreen | NOT AUDITED |
| SharedConversationMedia | frontend/src/screens/SharedConversationMediaScreen | NOT AUDITED |
| ManageCollectionItems | frontend/src/screens/ManageCollectionItemsScreen | NOT AUDITED |
| CreateCollection | frontend/src/screens/CreateCollectionScreen | NOT AUDITED |
| OrderSupport | frontend/src/screens/OrderSupportScreen | NOT AUDITED |
| BuyerProtection | frontend/src/screens/BuyerProtectionScreen | NOT AUDITED |
| CoOwnPriceAlerts | frontend/src/screens/CoOwnPriceAlertsScreen | NOT AUDITED |
| ChatMediaPreview | frontend/src/screens/ChatMediaPreviewScreen | NOT AUDITED |
| EditCollection | frontend/src/screens/EditCollectionScreen | NOT AUDITED |
| SupportTicketDetail | frontend/src/screens/SupportTicketDetailScreen | NOT AUDITED |
| ResolutionCentre | frontend/src/screens/ResolutionCentreScreen | NOT AUDITED |
| SupportConversation | frontend/src/screens/SupportConversationScreen | NOT AUDITED |
| SupportCaseDetail | frontend/src/screens/SupportCaseDetailScreen | NOT AUDITED |
| ListingPreview | frontend/src/screens/ListingPreviewScreen | NOT AUDITED |
| TradeConfirm | frontend/src/screens/TradeConfirmScreen | NOT AUDITED |
| LiveShopping | frontend/src/screens/LiveShoppingHomeScreen | NOT AUDITED |
| LiveStreamViewer | frontend/src/screens/LiveStreamViewerScreen | NOT AUDITED |
| LiveStreamReplay | frontend/src/screens/LiveStreamReplayScreen | NOT AUDITED |
| LiveStreamSeller | frontend/src/screens/LiveStreamSellerScreen | NOT AUDITED |
| AIPoweredListing | frontend/src/screens/AIPoweredListingScreen | NOT AUDITED |
| BulkListing | frontend/src/screens/BulkListingScreen | NOT AUDITED |
| AIPhotoEnhancement | frontend/src/screens/AIPhotoEnhancementScreen | NOT AUDITED |
| MoodboardEditor | frontend/src/screens/MoodboardEditorScreen | NOT AUDITED |
| GalleriaCollectionDetail | frontend/src/screens/GalleriaCollectionDetailScreen | NOT AUDITED |
| GalleriaEditorial | frontend/src/screens/GalleriaEditorialScreen | NOT AUDITED |
| UnifiedDiscovery | frontend/src/screens/UnifiedDiscoveryScreen | NOT AUDITED |
| Galleria | frontend/src/screens/GalleriaScreen | NOT AUDITED |
| YourAlgorithm | frontend/src/screens/YourAlgorithmScreen | NOT AUDITED |
| ConversationalSearch | frontend/src/screens/ConversationalSearchScreen | NOT AUDITED |
| MoodboardHome | frontend/src/screens/MoodboardHomeScreen | NOT AUDITED |
| PulseFeed | frontend/src/screens/PulseFeedScreen | NOT AUDITED |
| ExploreCollection | frontend/src/screens/ExploreCollectionScreen | NOT AUDITED |
| SavedSearches | frontend/src/screens/SavedSearchesScreen | PARTIAL w2 (match-coverage fix); screen not audited |
| RuntimeSmokeTest | frontend/src/screens/RuntimeSmokeTestScreen | NOT AUDITED |
| ModelRegistry | frontend/src/screens/ModelRegistryScreen | NOT AUDITED |

| Backend module | Status |
|---|---|
| backend/api/src/routes/accountSecurity.ts | NOT AUDITED end to end |
| backend/api/src/routes/adminAudit.ts | NOT AUDITED end to end |
| backend/api/src/routes/aiTruth.ts | NOT AUDITED end to end |
| backend/api/src/routes/analytics.ts | NOT AUDITED end to end |
| backend/api/src/routes/appeals.ts | NOT AUDITED end to end |
| backend/api/src/routes/auctions.ts | NOT AUDITED end to end |
| backend/api/src/routes/auth.ts | NOT AUDITED end to end |
| backend/api/src/routes/authentication.ts | NOT AUDITED end to end |
| backend/api/src/routes/bots.ts | NOT AUDITED end to end |
| backend/api/src/routes/catalogImports.ts | NOT AUDITED end to end |
| backend/api/src/routes/chat.ts | NOT AUDITED end to end |
| backend/api/src/routes/chatComposerState.ts | NOT AUDITED end to end |
| backend/api/src/routes/chatPreferences.ts | NOT AUDITED end to end |
| backend/api/src/routes/chatTranslate.ts | NOT AUDITED end to end |
| backend/api/src/routes/collections.ts | NOT AUDITED end to end |
| backend/api/src/routes/compliance.ts | NOT AUDITED end to end |
| backend/api/src/routes/conversationalSearch.ts | NOT AUDITED end to end |
| backend/api/src/routes/coOwn.ts | NOT AUDITED end to end |
| backend/api/src/routes/coOwnDepth.ts | NOT AUDITED end to end |
| backend/api/src/routes/creatorAnalytics.ts | NOT AUDITED end to end |
| backend/api/src/routes/creatorDocuments.ts | NOT AUDITED end to end |
| backend/api/src/routes/creatorPublications.ts | NOT AUDITED end to end |
| backend/api/src/routes/exceptionQueue.ts | NOT AUDITED end to end |
| backend/api/src/routes/experiments.ts | NOT AUDITED end to end |
| backend/api/src/routes/extractionIntelligence.ts | NOT AUDITED end to end |
| backend/api/src/routes/feed.ts | NOT AUDITED end to end |
| backend/api/src/routes/flags.ts | NOT AUDITED end to end |
| backend/api/src/routes/fraudDetection.ts | NOT AUDITED end to end |
| backend/api/src/routes/fraudShadow.ts | NOT AUDITED end to end |
| backend/api/src/routes/fxWallet.ts | NOT AUDITED end to end |
| backend/api/src/routes/galleria.ts | NOT AUDITED end to end |
| backend/api/src/routes/health.ts | NOT AUDITED end to end |
| backend/api/src/routes/impact.ts | NOT AUDITED end to end |
| backend/api/src/routes/importerExtraction.ts | NOT AUDITED end to end |
| backend/api/src/routes/listingIntelligence.ts | NOT AUDITED end to end |
| backend/api/src/routes/listingMarket.ts | NOT AUDITED end to end |
| backend/api/src/routes/listingOffers.ts | NOT AUDITED end to end |
| backend/api/src/routes/listings.ts | NOT AUDITED end to end |
| backend/api/src/routes/listingTemplates.ts | NOT AUDITED end to end |
| backend/api/src/routes/liveLotEngine.ts | NOT AUDITED end to end |
| backend/api/src/routes/looks.ts | NOT AUDITED end to end |
| backend/api/src/routes/mediaAssets.ts | NOT AUDITED end to end |
| backend/api/src/routes/mediaEmbeddings.ts | NOT AUDITED end to end |
| backend/api/src/routes/mediaEnhancement.ts | NOT AUDITED end to end |
| backend/api/src/routes/modelArtifacts.ts | NOT AUDITED end to end |
| backend/api/src/routes/moderation.ts | NOT AUDITED end to end |
| backend/api/src/routes/moderationTriage.ts | NOT AUDITED end to end |
| backend/api/src/routes/moodboards.ts | NOT AUDITED end to end |
| backend/api/src/routes/notifications.ts | NOT AUDITED end to end |
| backend/api/src/routes/operatorSupport.ts | NOT AUDITED end to end |
| backend/api/src/routes/opsConsole.ts | NOT AUDITED end to end |
| backend/api/src/routes/oracle.ts | NOT AUDITED end to end |
| backend/api/src/routes/orderDropoff.ts | NOT AUDITED end to end |
| backend/api/src/routes/orderFulfilment.ts | NOT AUDITED end to end |
| backend/api/src/routes/orderSaleReceipt.ts | NOT AUDITED end to end |
| backend/api/src/routes/policies.ts | NOT AUDITED end to end |
| backend/api/src/routes/posters.ts | NOT AUDITED end to end |
| backend/api/src/routes/price.ts | NOT AUDITED end to end |
| backend/api/src/routes/priceAlerts.ts | NOT AUDITED end to end |
| backend/api/src/routes/promotions.ts | NOT AUDITED end to end |
| backend/api/src/routes/realtime.ts | NOT AUDITED end to end |
| backend/api/src/routes/recommendationIntent.ts | NOT AUDITED end to end |
| backend/api/src/routes/recommendations.ts | NOT AUDITED end to end |
| backend/api/src/routes/refunds.ts | NOT AUDITED end to end |
| backend/api/src/routes/retention.ts | NOT AUDITED end to end |
| backend/api/src/routes/returns.ts | NOT AUDITED end to end |
| backend/api/src/routes/savedSearches.ts | NOT AUDITED end to end |
| backend/api/src/routes/search.ts | NOT AUDITED end to end |
| backend/api/src/routes/searchExtended.ts | NOT AUDITED end to end |
| backend/api/src/routes/secureMessages.ts | NOT AUDITED end to end |
| backend/api/src/routes/secureProfiles.ts | NOT AUDITED end to end |
| backend/api/src/routes/security.ts | NOT AUDITED end to end |
| backend/api/src/routes/sellerHub.ts | NOT AUDITED end to end |
| backend/api/src/routes/sellers.ts | NOT AUDITED end to end |
| backend/api/src/routes/smartSellPolicy.ts | NOT AUDITED end to end |
| backend/api/src/routes/sms.ts | NOT AUDITED end to end |
| backend/api/src/routes/storefronts.ts | NOT AUDITED end to end |
| backend/api/src/routes/streaming.ts | NOT AUDITED end to end |
| backend/api/src/routes/support.ts | NOT AUDITED end to end |
| backend/api/src/routes/supportReviews.ts | NOT AUDITED end to end |
| backend/api/src/routes/sync.ts | NOT AUDITED end to end |
| backend/api/src/routes/taxonomy.ts | NOT AUDITED end to end |
| backend/api/src/routes/ugcReports.ts | NOT AUDITED end to end |
| backend/api/src/routes/uploads.ts | NOT AUDITED end to end |
| backend/api/src/routes/users.ts | NOT AUDITED end to end |
| backend/api/src/routes/v2.ts | NOT AUDITED end to end |
| backend/api/src/routes/vendorWebhooks.ts | NOT AUDITED end to end |
| backend/api/src/routes/verificationRecords.ts | NOT AUDITED end to end |
| backend/api/src/routes/visualSearch.ts | NOT AUDITED end to end |
| backend/api/src/routes/voiceMessages.ts | NOT AUDITED end to end |
