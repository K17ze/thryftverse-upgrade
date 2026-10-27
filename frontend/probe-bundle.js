var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/i18n/locales/en.json
var en_default;
var init_en = __esm({
  "src/i18n/locales/en.json"() {
    en_default = {
      common: {
        awayMode: {
          shopOnHoliday: "This shop is on holiday",
          awayDefaultMessage: "The seller is away right now. Listings are paused and will return when they are back.",
          backOn: "Back {{date}}",
          dockBadge: "Seller away",
          dockPausedWithDate: "Listings are paused \u2014 back {{date}}",
          dockPausedNoDate: "Listings are paused until the seller returns",
          dossierPausedWithDate: "Seller away \u2014 back {{date}}",
          dossierPausedNoDate: "Seller away \u2014 shop paused"
        },
        buttons: {
          save: "Save",
          cancel: "Cancel",
          delete: "Delete",
          edit: "Edit",
          share: "Share",
          retry: "Retry",
          close: "Close",
          done: "Done",
          continue: "Continue",
          clearAll: "Clear all",
          clearFilters: "Clear filters",
          browseAll: "Browse all",
          refresh: "Refresh",
          follow: "Follow",
          unfollow: "Unfollow",
          message: "Message",
          buy: "Buy",
          bid: "Bid",
          sell: "Sell",
          ok: "OK",
          confirm: "Confirm",
          verify: "Verify"
        },
        states: {
          loading: "Loading...",
          loadingMore: "Loading more...",
          noResults: "No results",
          somethingWentWrong: "Something went wrong",
          youAreOffline: "You're offline",
          retry: "Retry",
          searching: "Searching..."
        },
        navigation: {
          back: "Back",
          home: "Home",
          search: "Search",
          profile: "Profile",
          settings: "Settings"
        },
        actions: {
          follow: "Follow",
          unfollow: "Unfollow",
          message: "Message",
          buy: "Buy",
          bid: "Bid",
          sell: "Sell"
        },
        trust: {
          verified: "Verified",
          responseTime: "Response time",
          reviews: "Reviews",
          followers: "Followers",
          following: "Following"
        },
        misc: {
          items: "items",
          on: "On",
          off: "Off",
          none: "None",
          notSignedIn: "Not signed in"
        },
        on: "On",
        off: "Off",
        none: "None",
        searchPlaceholder: "Search...",
        noResults: "No results found",
        mediaUpload: {
          preparing: "Preparing file",
          processing: "Processing",
          queued: "Queued for upload",
          waitingForConnection: "Waiting for a connection",
          uploading: "Uploading",
          uploadComplete: "Upload complete",
          photo: "photo",
          video: "video",
          retryItem: "Retry uploading {{kind}} {{position}}",
          retryCoverItem: "Retry uploading cover {{kind}}"
        },
        listingMedia: {
          photoCount: "{{count}} of {{max}}",
          photoCountA11y: "{{count}} of {{max}} photos added",
          coverTag: "Cover",
          limitReached: "Photo limit reached \u2014 remove one to add more"
        },
        accessibility: {
          closePicker: "Close picker",
          closePickerHint: "Close the picker sheet",
          goBack: "Go back",
          backHint: "Returns to the previous screen"
        },
        filters: {
          removeQuery: "Remove the query {{value}}",
          priceRange: "{{min}} \u2013 {{max}}",
          priceOver: "Over {{price}}",
          priceUnder: "Under {{price}}",
          removePrice: "Remove the price filter",
          removeBrand: "Remove brand {{value}}",
          removeSize: "Remove size {{value}}",
          removeCondition: "Remove the condition filter",
          openToOffers: "Open to offers",
          removeOffers: "Remove the offers filter",
          clearAllA11y: "Clear all filters"
        }
      },
      home: {
        context: {
          priceDrop: "Price dropped",
          sizeMatch: "Size {{size}}",
          following: "Following"
        },
        brandTitle: "Thryftverse",
        tabs: {
          foryou: "For you",
          following: "Following"
        },
        looks: {
          shopLabel: "Looks to shop",
          itemsCount: "{{count}} items"
        },
        poster: {
          fallback: "Poster"
        },
        newListings: {
          bannerSingular: "{{count}} new drop ready",
          bannerPlural: "{{count}} new drops ready",
          badgeNew: "{{count}} new"
        },
        sync: {
          unavailableCached: "Sync is unavailable. Showing cached items."
        },
        empty: {
          followingNoNewTitle: "No new drops yet",
          followingNoNewSubtitle: "Pull to refresh.",
          followingNoSellersTitle: "Follow sellers to see their drops",
          followingNoSellersSubtitle: "Tap follow on seller profiles to build your feed.",
          followingDiscoverSellers: "Discover sellers",
          followingBrowseAll: "Browse all",
          forYouNoDropsTitle: "No drops live yet",
          forYouNoDropsSubtitle: "Pull to refresh or browse categories."
        },
        footer: {
          reachedEnd: "You've reached the end"
        },
        peek: {
          closeButton: "Close",
          viewListing: "View Listing"
        }
      },
      feed: {
        hide: {
          affordance: "Hide this item",
          affordanceHint: "Opens options to hide this item from your feed",
          sheetTitle: "Hide this item?",
          sheetSubtitle: "Tell us why. Your feed learns from this.",
          reasonNotForMe: "Not for me",
          reasonSeenTooOften: "Seen too often",
          reasonLowQuality: "Low quality",
          reasonOffensive: "Offensive",
          affirmation: "Hidden. We'll show fewer items like this.",
          affirmationGuest: "Hidden on this device. We'll show fewer items like this.",
          undo: "Undo",
          undoHint: "Restores the item to your feed",
          tune: "Tune feed",
          tuneHint: "Refines why this item was hidden"
        },
        pills: {
          refresh: "Refresh",
          refreshHint: "Loads the newest items",
          tune: "Tune",
          tuneHint: "Opens your feed tuning controls"
        },
        grid: {
          endOfList: "You've reached the end",
          emptyTitle: "Nothing here yet",
          emptySubtitle: "Check back soon for new finds."
        }
      },
      share: {
        card: {
          soldCount: "{{count}} sold",
          shopA11y: "Share card for @{{username}}'s shop",
          listingA11y: "Share card for {{title}}"
        }
      },
      browse: {
        results: {
          filterUnavailable: "Couldn't load filters",
          tryAgain: "Try again",
          browseUnavailable: "Browse is unavailable",
          browseUnavailableBody: "We couldn't load items right now. Check your connection and try again.",
          noMatchTitle: "No matches",
          noMatchHint: "Try widening your filters or search.",
          emptyTitle: "Nothing here yet",
          emptyHint: "New items land here as they're listed.",
          emptyHintExplore: "Check back soon, or explore everything else.",
          exploreAll: "Explore all",
          retryMore: "Retry loading more items"
        },
        filterBar: {
          openFiltersA11y: "Open filters",
          filtersAppliedHint: "Filters are applied",
          openFilterHint: "Opens the filter sheet",
          filter: "Filter",
          filterOn: "Filtered",
          sortBy: "Sort by {{sort}}",
          brandA11y: "Filter by brand",
          brandSelectedHint: "{{count}} selected",
          openBrandHint: "Opens brand options",
          brandCount: "Brands ({{count}})",
          brand: "Brand",
          sizeA11y: "Filter by size",
          sizesSelectedHint: "{{count}} selected",
          openSizeHint: "Opens size options",
          sizeCount: "Sizes ({{count}})",
          size: "Size",
          conditionA11y: "Filter by condition",
          conditionSelectedHint: "Selected: {{condition}}",
          openConditionHint: "Opens condition options",
          condition: "Condition",
          savedA11y: "Saved search",
          saveA11y: "Save this search",
          savedHint: "This search is saved",
          saveHint: "Saves these filters for later",
          saved: "Saved",
          saveSearch: "Save search",
          savedToast: "Search saved"
        },
        sortMenu: {
          dismissA11y: "Dismiss sort menu",
          sortByA11y: "Sort by {{label}}"
        },
        badges: {
          queryLabel: '"{{query}}"'
        },
        sync: {
          delayed: "Still syncing. Results may lag behind."
        }
      },
      filters: {
        title: "Filters",
        closeA11y: "Close filters",
        reset: "Reset",
        resetA11y: "Reset all filters",
        liveData: "Live",
        loadingOptions: "Loading options\u2026",
        apply: "Apply",
        showItems: "Show {{count}} items",
        appliesToSearch: "Applies to your search results",
        matchesCurrent: "Matches now: {{count}}",
        dismissA11y: "Dismiss filters",
        dismissHint: "Closes without applying",
        openCategoryTree: "Change category",
        categoryTreeHint: "Opens the category browser",
        syncDelayed: "Still syncing. Counts may lag behind.",
        fixPriceRange: "Fix price range",
        sections: {
          sortBy: "Sort by",
          brand: "Brand",
          size: "Size",
          condition: "Condition",
          priceRange: "Price",
          advanced: "Advanced",
          expand: "Expand {{section}}",
          collapse: "Collapse {{section}}"
        },
        sort: {
          recommendedA11y: "Sort by recommended",
          newestA11y: "Sort by newest",
          priceLowToHighA11y: "Sort by price, low to high",
          priceHighToLowA11y: "Sort by price, high to low",
          mostLikedA11y: "Sort by most liked",
          endingSoonA11y: "Sort by ending soon"
        },
        brands: {
          searchPlaceholder: "Search brands",
          clear: "Clear",
          clearA11y: "Clear brand search",
          toggleA11y: "Toggle brand {{brand}}",
          noMatch: 'No brands match "{{query}}"',
          empty: "No brands listed",
          seeAll: "See all ({{count}})",
          showLess: "Show less",
          showAllA11y: "Show all brands",
          showLessA11y: "Show fewer brands"
        },
        sizes: {
          empty: "No sizes match",
          cellA11y: "{{action}} size {{size}}",
          actionSave: "Save",
          actionRemove: "Remove",
          savedToast: "Saved size {{size}}",
          removedToast: "Removed size {{size}}",
          savedToYours: "Saved to your sizes",
          saveAsMine: "Save as my sizes",
          saveA11y: "Save the selected sizes as yours",
          savedCountToast_one: "{{count}} size saved to yours.",
          savedCountToast_other: "{{count}} sizes saved to yours."
        },
        condition: {
          anyA11y: "Any condition"
        },
        price: {
          min: "Min",
          max: "Max",
          noLimit: "No limit",
          minA11y: "Minimum price",
          maxA11y: "Maximum price",
          applyPreset: "Set the price range to {{label}}",
          invalidRange: "Min must be lower than max",
          clear: "Clear",
          clearA11y: "Clear the price range"
        },
        presets: {
          title: "Saved filters",
          saveCurrent: "Save current",
          saveA11y: "Save the current filters as a preset",
          namePlaceholder: "Preset name",
          save: "Save",
          cancel: "Cancel",
          applyA11y: "Apply preset {{name}}",
          removeA11y: "Remove preset {{name}}",
          appliedToast: "Applied {{name}}",
          savedToast: "Saved {{name}}",
          emptyCta: "Save current filters"
        },
        clearAll: "Clear all",
        clearAllA11y: "Clear all filters",
        openToOffers: "Open to offers",
        applied: {
          sort: "Sort: {{value}}",
          removeSortA11y: "Remove the {{value}} sort",
          removeA11y: "Remove the {{value}} filter",
          priceRange: "{{min}} \u2013 {{max}}",
          priceUnder: "Under {{max}}",
          priceOver: "Over {{min}}",
          clearAll: "Clear all",
          clearAllA11y: "Clear all filters"
        }
      },
      search: {
        placeholder: "Search items, sellers, styles",
        scope: {
          items: "Items",
          people: "People"
        },
        resultCount: {
          singular: "{{count}} result",
          plural: "{{count}} results"
        },
        sort: {
          title: "Sort by",
          recommended: "Recommended",
          newest: "Newest",
          priceLowToHigh: "Price: Low to High",
          priceHighToLow: "Price: High to Low",
          mostLiked: "Most liked"
        },
        sections: {
          discover: "Discover",
          recent: "Recent",
          recentSearches: "Recent searches",
          savedSearches: "Saved searches",
          browseCategories: "Browse categories",
          categories: "Categories",
          trending: "Trending searches"
        },
        suggestion: {
          brand: "Brand",
          category: "Category",
          item: "Item",
          search: "Search"
        },
        autocomplete: {
          searchForHint: "Runs a search for this exact term",
          recentA11y: "Recent search: {{term}}",
          trendingA11y: "Trending search: {{term}}",
          categoryA11y: "Browse the {{term}} category",
          fillAndSearchHint: "Fills the search box and runs the search",
          clearRecent: "Clear recent searches",
          clearRecentA11y: "Clears the recent searches shown above",
          dismissA11y: "Close search suggestions",
          demo: "Showing built-in suggestions, not live marketplace suggestions",
          loading: "Finding suggestions"
        },
        typeahead: {
          searchFor: "Search for \u201C{{query}}\u201D",
          viewAllResults: "View all results for {{query}}",
          suggestionsUnavailable: "Suggestions are unavailable. Press Search to continue.",
          noCloseSuggestions: "No close suggestions. Press Search to see all matches.",
          showingLocalMatches: "Showing matches available on this device"
        },
        savedSearch: {
          alertsOn: "New-match flags on",
          alertsOff: "New-match flags off",
          newMatches: "\xB7 {{count}} new"
        },
        status: {
          refreshingIndex: "Refreshing index",
          liveIndex: "Live index",
          offlineIndex: "Offline index",
          cachedIndex: "Cached index"
        },
        errors: {
          searchUnavailable: "Search unavailable",
          retrySearch: "Retry search",
          peopleSearchUnavailable: "People search unavailable",
          searchIndexDelayed: "Search index is delayed. Showing cached results.",
          noPeopleFound: "No people found for \u201C{{query}}\u201D",
          tryDifferentName: "Try a different name or username.",
          noMatches: "No matches for \u201C{{query}}\u201D",
          noMatchesWithFilters: "No matches for \u201C{{query}}\u201D with these filters",
          searchingIndex: "Searching the index\u2026",
          tryClearingFilters: "Try clearing your filters or broadening your search.",
          tryBroadened: "Try {{suggestions}} \u2014 or browse all categories.",
          noPicksWithFilters: "No picks match your current filters. Adjust or clear them.",
          noPicksNoResults: "No ranked results yet. Try a shorter keyword.",
          searchUnavailableBody: "Search is unavailable right now. Check your connection and try again.",
          loadMoreFailed: "Couldn't load more results",
          syncUnavailable: "Listings couldn\u2019t be refreshed. What\u2019s shown may be out of date.",
          peopleUnavailableBody: "People search is unavailable right now. Check your connection and try again."
        },
        noResults: {
          browseByCategory: "Browse by category"
        },
        follow: {
          following: "Following",
          follow: "Follow"
        },
        navigation: {
          backHint: "Returns to the previous screen"
        },
        placeholderEverything: "Search items, looks, people",
        results: {
          fallbackNote: "Search is unreachable \u2014 showing the best matches from this device",
          countMore: "{{count}} shown \u2014 more available",
          retryMore: "Retry loading more results"
        },
        saveSearch: {
          save: "Save this search",
          saved: "Search saved",
          hint: "Saves the current search so you can rerun it"
        },
        filters: {
          trigger: "Filters",
          triggerWithCount: "Filters ({{count}})",
          a11yTrigger: "Open filters",
          a11yTriggerWithCount: "Open filters, {{count}} applied",
          openSheetHint: "Opens the filter sheet"
        },
        empty: {
          filteredTitle: "Nothing matches those filters",
          filteredHint: "Try removing a filter or widening your search",
          noItemsTitle: "No items found",
          noItemsHint: "Try a different term or check the spelling",
          backToDiscovery: "Back to discovery",
          noPeopleTitle: "No people found",
          noPeopleHint: "Try a different name or username"
        }
      },
      settings: {
        dataPrivacy: {
          title: "Data & privacy",
          syncBanner: "These choices are saved to your Thryftverse account, so they hold on every device you sign in on.",
          yourDataTitle: "Your data",
          yourDataDescription: "The groups of your data Thryftverse holds. Everything in them is included when you download a copy.",
          rightsTitle: "Your data rights",
          downloadTitle: "Download your data",
          downloadDetail: "A copy of everything listed above, prepared as a file you can keep.",
          controlsTitle: "Privacy controls",
          controlsDescription: "Each one is stored with your account. Changing it here changes it everywhere.",
          adsTitle: "Personalised advertising",
          adsDetail: "Lets Thryftverse use what you view and what you buy to decide what it shows you.",
          analyticsTitle: "Usage analytics",
          analyticsDetail: "Records of which parts of the app you used, attributed to your account. Kept for the period listed under Data retention.",
          recommendationsTitle: "Recommendation personalisation",
          recommendationsDetail: "Lets Thryftverse order what you see using what you view, save and buy.",
          sharingTitle: "Sharing with partners",
          sharingDetail: "Anonymised, aggregate records shared with partners. Turning this off does not affect an order.",
          sharingNote: "A carrier is given what it needs to deliver an item. A payout provider is given what it needs to pay you. Thryftverse does not sell your personal data.",
          cookiePreferencesTitle: "Cookie preferences",
          cookiePolicyTitle: "Cookie policy",
          cookiePolicyDetail: "How Thryftverse uses cookies and storage on this device.",
          accountTitle: "Account",
          accountDescription: "Deletion is permanent. Open orders, disputes or payouts may need to be resolved first.",
          deleteDetail: "See exactly what would be removed, then confirm.",
          legalTitle: "Legal"
        },
        dataRetention: {
          title: "Data retention",
          intro: "Every period here is a rule the app enforces on a schedule, read from the server as it is configured.",
          keptThenAnonymised_one: "Kept for {{count}} day, then anonymised.",
          keptThenAnonymised_other: "Kept for {{count}} days, then anonymised.",
          keptThenDeleted_one: "Kept for {{count}} day, then deleted.",
          keptThenDeleted_other: "Kept for {{count}} days, then deleted.",
          noLegalBasis: "No legal basis recorded for this rule.",
          classes: {
            chat_messages: {
              title: "Messages",
              detail: "Message text and metadata from your conversations."
            },
            support_transcripts: {
              title: "Support conversations",
              detail: "What you told Thryftverse support and what they replied."
            },
            support_agent_runs: {
              title: "Automated support runs",
              detail: "Working records from automated support assistance."
            },
            ai_usage_events: {
              title: "AI features used",
              detail: "Which AI features you used, and when."
            },
            analytics_events: {
              title: "Usage analytics",
              detail: "Which parts of the app you used."
            },
            notification_events: {
              title: "Notifications sent",
              detail: "Records of notifications Thryftverse sent you."
            },
            user_sessions: {
              title: "Sign-in sessions",
              detail: "Devices signed in to your account."
            },
            password_reset_tokens: {
              title: "Password reset links",
              detail: "One-time links used to change a password."
            },
            catalog_import_raw: {
              title: "Catalogue import working data",
              detail: "Source material Thryftverse imported while building listings. Not data you entered."
            }
          },
          backupTitle: "Backups",
          backupDetail_one: "Encrypted copies of the whole database are kept for {{count}} day. Erasing your account is not applied to a backup until that copy expires.",
          backupDetail_other: "Encrypted copies of the whole database are kept for {{count}} days. Erasing your account is not applied to a backup until that copy expires.",
          unnamedTitle: "A rule this app has not named",
          unnamedDetail: "The schedule includes a rule for {{name}} that this app has no plain-language label for yet.",
          invalidTitle: "A retention rule is not usable",
          invalidDetail: "The rule for {{name}} has a period the app cannot act on, so nothing is being enforced for it.",
          loadingTitle: "Loading your retention schedule",
          errorTitle: "Could not load the retention schedule",
          errorBody: "These periods are the ones the app enforces, so they are read from the server rather than written into it.",
          emptyTitle: "No automatic expiry is configured",
          emptyDetail: "Nothing is currently set to be deleted or anonymised on a schedule.",
          rowHint: "Reads out how long this data is kept and what happens to it when that period ends.",
          backupHint: "Explains when a backup that still contains your data is itself discarded.",
          retryHint: "Loads the retention rules the app enforces."
        },
        dataExport: {
          title: "Download my data",
          includedTitle: "What's included",
          includedDescription: "A copy of the data attached to your account. It is generated for your account only.",
          requestExport: "Request my data",
          requestExportA11y: "Requests a copy of all data attached to your account",
          requesting: "Requesting\u2026",
          processingTitle: "Preparing your data",
          processingSubtitle: "This usually takes a few moments. This screen updates itself when the file is ready.",
          processingStaleSubtitle: "Still preparing. Your file will appear here when it is ready.",
          stillProcessingTitle: "Still working on it",
          stillProcessingBody: "Your request is queued and has not finished. You can check its status or come back later \u2014 nothing you do here cancels it.",
          checkStatus: "Check status",
          requestSummaryTitle: "Request",
          requestIdLabel: "Request ID",
          readyTitle: "Your data is ready",
          readyBody: "The link is valid for a limited time.",
          readyExpires: "The link stops working at {{time}}.",
          expiredTitle: "This link has expired",
          expiredBody: "Download links are temporary. Request a fresh copy \u2014 your data has not been deleted.",
          failedTitle: "We could not prepare your data",
          failedBody: "The request did not complete. Nothing was deleted, and you can try again.",
          requestFailed: "We could not start the request.",
          statusCheckFailed: "We could not check the status of your request.",
          linkUnavailable: "The download link is no longer available. Request a fresh copy.",
          saveFailed: "We could not save that file.",
          signInRequired: "Sign in to download your data.",
          shareTitle: "My Thryftverse data export",
          openLink: "Open download link",
          openingLink: "Opening\u2026",
          openLinkA11y: "Opens the download link for your data export",
          requestNew: "Request a new export",
          downloadJson: "Download as JSON",
          instantExport: "Download a quick copy",
          instantExportA11y: "Generates a quick copy of your data and downloads it as JSON",
          instantGenerating: "Generating\u2026",
          instantSummaryTitle: "What we found",
          emptyTitle: "Nothing was found for your account",
          emptyBody: "The export completed and reported no records in any category. Request it again if you expected data here.",
          instantSummaryRecords_one: "{{count}} record across the categories listed below",
          instantSummaryRecords_other: "{{count}} records across the categories listed below",
          groups: {
            account: {
              title: "Your account",
              detail: "The profile on your account, saved addresses and payment methods, and the sessions signed in on your devices."
            },
            trade: {
              title: "What you bought and sold",
              detail: "Listings you created, orders, auction bids you placed, and reviews you wrote or received."
            },
            coown: {
              title: "Co-Own holdings",
              detail: "Shares you hold through Co-Own and the orders attached to them."
            },
            money: {
              title: "Wallet and payouts",
              detail: "Wallet ledger entries, 1ZE operations and payout requests, with the amounts attached to each."
            },
            activity: {
              title: "Your activity",
              detail: "Interactions recorded on listings and results, saved listings and searches, and AI-assisted actions you asked for."
            },
            network: {
              title: "Your network",
              detail: "Conversations you sent, accounts you follow and accounts you blocked."
            },
            identity: {
              title: "Identity, safety and compliance",
              detail: "Identity verification cases, anti-money-laundering checks and the compliance profile held for your account."
            },
            choices: {
              title: "Your choices and requests",
              detail: "Consents you recorded, notification and email preferences, and the data requests you have made before."
            }
          },
          categories: {
            addresses: "Addresses",
            paymentMethods: "Payment methods",
            sessions: "Sessions",
            interactions: "Interactions",
            orders: "Orders",
            auctionBids: "Auction bids",
            coOwnOrders: "Co-own orders",
            coOwnHoldings: "Co-own holdings",
            consents: "Consents",
            kycCases: "KYC cases",
            amlAlerts: "AML alerts",
            aiUsageEvents: "AI usage events",
            gdprHistory: "GDPR requests",
            user: "Account profile",
            listings: "Listings",
            chatMessages: "Messages",
            walletLedger: "Wallet ledger",
            walletOperations: "1ZE operations",
            payoutRequests: "Payout requests",
            orderReviews: "Reviews",
            savedListings: "Saved listings",
            savedSearches: "Saved searches",
            follows: "Follows",
            blocks: "Blocks",
            complianceProfile: "Compliance profile",
            notificationPreferences: "Notification preferences",
            emailPreferences: "Email preferences"
          }
        },
        privacySettings: {
          sections: {
            visibility: "Visibility",
            shopAvailability: "Shop availability",
            messagesAndBlocks: "Messages and blocked accounts",
            tradingSafely: "Trading safely",
            dataAndLegal: "Data and legal"
          },
          rows: {
            privateProfile: "Private profile",
            privateProfileEnabled: "Only approved followers can see your full profile and listings.",
            privateProfileDisabled: "Your full profile and listings are visible to everyone.",
            activityStatus: "Activity status",
            activityStatusEnabled: "Other people can see when you're online and active.",
            activityStatusDisabled: "Your online and active times are hidden from other people.",
            searchVisibility: "Search visibility",
            searchVisibilityEnabled: "Other people can find you in search.",
            searchVisibilityDisabled: "You don't appear in search results.",
            holidayModeDisabled: "Turn this on to pause your listings and hide your shop while you're away.",
            noneBlocked: "No accounts are blocked.",
            unavailableTitle: "Couldn't load these settings",
            unavailableDetail: "Activity status and search visibility are stored with your account, so they can't be shown until they load. Your other settings are unchanged."
          },
          safety: {
            paymentsInApp: "Keep payments and messages on Thryftverse \u2014 buyer protection applies to trades made in the app.",
            checkTheSeller: "Check a seller's rating and verification badge before you buy.",
            reportSuspicious: "Report a listing or account that looks wrong so it can be reviewed."
          },
          toast: {
            privateProfileFailed: "Couldn't save that change. Your profile visibility is unchanged.",
            activityStatusOn: "Activity status visible to others",
            activityStatusOff: "Activity status hidden from others",
            activityStatusFailed: "Couldn't change your activity status. It's unchanged.",
            searchVisibilityOn: "Your profile now appears in search",
            searchVisibilityOff: "Your profile no longer appears in search",
            searchVisibilityFailed: "Couldn't change your search visibility. It's unchanged."
          },
          a11y: {
            retryVisibilityHint: "Reloads the two settings stored with your account"
          }
        },
        artwork: {
          credits: "Artwork credits",
          license: "Creative Commons Attribution 4.0",
          sourceHint: "Opens the original artwork and contributor credits",
          licenseHint: "Opens the emoji artwork license"
        },
        header: {
          title: "Settings"
        },
        search: {
          placeholder: "Search settings",
          results: "Results",
          allSettings: "All settings",
          noMatching: "No matching settings"
        },
        verification: {
          promptTitle: "Verify your identity",
          promptSubtitle: "Get the verified badge and unlock selling",
          verified: "Verified",
          getBadge: "Get the verified badge",
          trustedSeller: "Trusted Seller",
          idVerified: "ID Verified"
        },
        health: {
          verified: "Verified",
          twoFA: "2FA",
          biometric: "Biometric",
          payment: "Payment",
          address: "Address",
          emailConfirmed: "Email confirmed"
        },
        sections: {
          yourAccount: "Your account",
          buyingSelling: "Buying & selling",
          notifications: "Notifications",
          experience: "Experience",
          connectedServices: "Connected services",
          helpLegal: "Help & legal",
          advanced: "Advanced",
          account: "Account",
          profile: "Profile",
          accountSecurity: "Account & security",
          privacy: "Privacy",
          selling: "Selling",
          appearance: "Appearance",
          dataStorage: "Data & storage",
          support: "Support",
          about: "About",
          developer: "Developer",
          profileLogin: "Profile & login",
          privacyData: "Privacy & data",
          paymentsPayouts: "Payments & payouts",
          sellerTools: "Seller tools",
          aboutSupport: "About & support",
          sync: "Sync"
        },
        sync: {
          title: "Sync issues",
          pendingOnlyBody: "Actions you took while offline will sync when you're back online.",
          failedBody: "{{count}} action(s) couldn't be synced after several attempts. Retry them or discard them \u2014 discarding permanently drops the change.",
          retry: "Retry failed",
          discard: "Discard failed",
          discardConfirmTitle: "Discard failed actions?",
          discardConfirmBody: "{{count}} action(s) will be permanently dropped. This can't be undone.",
          discardConfirm: "Discard",
          dismiss: "Not now",
          deadLetterToast: "{{count}} offline action(s) couldn't be synced",
          review: "Review"
        },
        rows: {
          verification: "Verification",
          changePassword: "Change password",
          twoFAEnabled: "2FA enabled",
          twoFADisabled: "2FA disabled",
          passwordOnly: "Password only",
          biometricLock: "Biometric lock",
          biometricNotAvailable: "Not available on this device",
          biometricEnabled: "Face ID, Touch ID & fingerprint for sensitive actions",
          biometricDisabled: "Disabled \u2014 sensitive screens use password only",
          connectedAccounts: "Connected accounts",
          connectedAccountsSubtitle: "Google, Apple sign-in",
          devicesSessions: "Devices & sessions",
          accountControl: "Account control",
          accountControlSubtitle: "Security, sessions, password",
          downloadData: "Download my data",
          downloadDataSubtitle: "Download a copy of your data",
          privacySafety: "Privacy & safety",
          privacySafetySubtitle: "Visibility, blocked users and shop availability",
          chatPrivacy: "Message privacy",
          chatPrivacySubtitle: "Who can message you",
          dataPrivacy: "Data & privacy",
          dataPrivacySubtitle: "Privacy controls and retention",
          blockedUsers: "Blocked users",
          blockedUsersSubtitle: "Manage blocked accounts",
          blockedCount: "{{count}} blocked",
          savedAddresses: "Saved addresses",
          oneSaved: "1 saved",
          noneSaved: "None saved",
          paymentMethods: "Payment methods",
          savedCollections: "Saved & closets",
          payoutAccount: "Payout account",
          payoutAccountSubtitle: "Balance and wallet",
          payoutHistory: "Payout history",
          shippingPreferences: "Shipping preferences",
          priceAlerts: "Price alerts",
          priceAlertsSubtitle: "Notify on price thresholds",
          resolutionCentre: "Resolution Centre",
          resolutionCentreSubtitle: "Disputes and resolutions",
          enableNotifications: "Enable notifications",
          permissionUnknown: "Permission unknown",
          permissionAllowed: "Allowed",
          permissionNotAllowed: "Not allowed",
          notificationPreferences: "Notification preferences",
          emailPreferences: "Email preferences",
          theme: "Theme",
          currencyDisplay: "Currency display",
          localCurrency: "Local currency",
          language: "Language",
          contentPreferences: "Content preferences",
          contentPreferencesSubtitle: "Feed and recommendations",
          recommendations: "Recommendations",
          recommendationsSubtitle: "Photo enhancement, title and price suggestions",
          yourFeed: "Your feed",
          yourFeedSubtitle: "Recommendations and transparency",
          sustainability: "Sustainability",
          sustainabilitySubtitle: "Goals, shipping, impact",
          accessibility: "Accessibility",
          accessibilitySubtitle: "Text size, motion, contrast",
          searchHistory: "Search history",
          searchHistorySubtitle: "Clear recent searches",
          dataSharing: "Data sharing",
          dataSharingSubtitle: "Analytics and personalization",
          agents: "Agents",
          agentsSubtitle: "Browse and manage agent permissions",
          connections: "Connections",
          connectionsSubtitle: "Provider keys and endpoints",
          yourAgents: "Your agents",
          yourAgentsSubtitle: "Agents you have created",
          helpCentre: "Help Centre",
          termsOfService: "Terms of Service",
          privacyPolicy: "Privacy Policy",
          aboutThryftverse: "About Thryftverse",
          runtimeSmokeTest: "Runtime smoke test",
          runtimeSmokeTestSubtitle: "Diagnostic checks for local runtime",
          syncTitle: "Offline actions",
          syncPending: "{{count}} waiting to sync",
          syncFailed: "{{count}} failed",
          deleteAccount: "Delete account",
          deleteAccountSubtitle: "Permanently remove your account and data",
          editProfileAccount: "Edit profile & account",
          biometricLogin: "Biometric login",
          biometricLoginEnabled: "Require Face ID, Touch ID or fingerprint on app launch",
          biometricLoginDisabled: "Disabled \u2014 app opens directly to your account",
          notificationCategories: "Notification categories",
          notificationPreferencesSubtitle: "Quiet hours, preview",
          pushThisDevice: "Push on this device",
          pushThisDeviceSubtitle: "Delivery and registration",
          featureFlags: "Feature flags",
          featureFlagsSubtitle: "Current flag values for QA",
          autoTranslate: "Auto-translate messages",
          autoTranslateEnabled: "Foreign messages translated automatically",
          autoTranslateDisabled: "Tap to translate foreign messages manually",
          accentColour: "Accent colour",
          devicesSessionsSubtitle: "Signed-in devices and passkeys",
          emailOn: "On",
          emailOff: "Off"
        },
        toast: {
          themeApplying: "Applying {{theme}} theme\u2026",
          accentChanged: "Accent changed to {{accent}}",
          pushEnabled: "Push notifications enabled",
          pushDenied: "Push notifications were denied. Enable them in device settings.",
          pushUpdateFailed: "Unable to update push notification permission.",
          pushManageDeviceSettings: "Manage push notifications in your device settings.",
          searchHistoryCleared: "Search history cleared",
          searchHistoryClearFailed: "Unable to clear search history",
          unableOpenLink: "Unable to open link. Try again in a moment."
        },
        notificationSummary: "{{enabled}}/{{total}} categories",
        accessibility: {
          editProfileAccount: "Edit profile and account",
          editProfileAccountHint: "Opens profile, private details, security and account editor",
          verifyIdentity: "Verify identity",
          verifyIdentityHint: "Opens identity verification",
          deleteAccountHint: "Opens the account deletion flow"
        },
        picker: {
          currencyTitle: "Choose Local Currency",
          themeTitle: "Theme Mode",
          themeSystem: "System",
          themeLight: "Light",
          themeDark: "Dark",
          accentTitle: "Accent colour"
        },
        identity: {
          notSignedIn: "Not signed in"
        },
        balance: {
          title: "Thryft Balance",
          wallet: "Wallet",
          unavailable: "Unavailable",
          loading: "loading",
          a11y: "Thryft Balance: {{status}}. Tap to open wallet."
        },
        signOut: {
          label: "Sign out",
          signingOut: "Signing out\u2026",
          confirmTitle: "Sign out",
          confirmBodyUser: "You'll be signed out of @{{username}} on this device.",
          confirmBody: "You'll be signed out of your account on this device.",
          a11yLabel: "Sign out",
          a11yHint: "Opens a confirmation dialog to sign out of your account"
        },
        connectedAccounts: {
          title: "Connected Accounts",
          sectionTitle: "Sign-in methods",
          sectionDescription: "Manage the third-party accounts you use to sign in. Unlink an account as long as you have another way to access your Thryftverse account.",
          countConnected_one: "{{count}} connected account",
          countConnected_other: "{{count}} connected accounts",
          emailAndPassword: "Email and password",
          emailPasswordActive: "Active",
          emailPasswordNotSet: "Not set \u2014 add one",
          noneConnected: "No connected accounts",
          noneConnectedHint: "Connect Google, Apple, or Facebook from the sign-in screen",
          linkedAt: "Linked {{date}}",
          unlink: "Unlink",
          unlinking: "Unlinking\u2026",
          unlinkConfirmTitle: "Unlink {{provider}}?",
          unlinkConfirmBody: "You'll no longer be able to sign in with {{provider}}. Ensure you have another way to access your account.",
          unlinkedToast: "{{provider}} account unlinked",
          unlinkFailed: "Failed to unlink account",
          loadFailed: "Failed to load connected accounts",
          loadErrorTitle: "Couldn't load accounts",
          retry: "Retry",
          safetyTitle: "Account safety",
          safetyBody: "For your security, you must keep at least one way to sign in. You cannot unlink your last connected account without a password."
        },
        accountControl: {
          title: "Account control",
          exportTitle: "Download your data",
          exportDescription: "We'll generate a data export covering your addresses, payment methods, orders, bids, co-own holdings and consent records. A request ID is issued for tracking.",
          requestExport: "Request export",
          requestExportA11y: "Download your data",
          signInRequired: "Sign in before requesting a data export.",
          exportSuccess: "Data export generated{{records}}. Request ID: {{requestId}}",
          exportFailed: "Unable to export account data right now."
        },
        accessibilitySettings: {
          title: "Accessibility",
          textSizeTitle: "Text size",
          textSizeDescription: "Adjust the size of text in areas of the app that use Thryftverse text styles. Works alongside your device's text size setting, which applies everywhere.",
          sizeSmall: "Small",
          sizeMedium: "Medium",
          sizeLarge: "Large",
          sizeXlarge: "XL",
          sizeOptionA11y: "Text size {{label}}",
          preview: "Preview",
          previewText: "Browse curated fashion from independent sellers. Every piece is hand-listed \u2014 no mass-market noise, just the good stuff.",
          motionSection: "Motion",
          reduceMotion: "Reduce motion",
          reduceMotionDesc: "Minimise animations and transitions",
          displaySection: "Display",
          highContrast: "High contrast",
          highContrastDesc: "Increase contrast between text and backgrounds",
          deviceSection: "Device settings",
          deviceNote: "Works with your device",
          deviceNoteDesc: "These settings work alongside your device's built-in accessibility features."
        },
        aiPreferences: {
          title: "Recommendations",
          deviceNotice: "Preferences are saved on this device. Some features are in preview and may not respond to these settings yet.",
          deviceNoticeA11y: "Preferences saved on this device",
          summaryOn: "{{count}} of 6 features on",
          summaryAllOff: "All features off",
          summaryAll: "All features enabled",
          summaryNone: "No features active",
          summarySome: "Some features paused",
          masterSection: "Master control",
          masterTitle: "Enable suggestions",
          masterSubtitle: "Turn all assisted features on or off",
          featuresSection: "Features",
          listingSuggestions: "Listing suggestions",
          listingSuggestionsSub: "Get suggested titles, descriptions and price estimates",
          photoEnhancement: "Photo enhancement",
          photoEnhancementSub: "Receive photo editing suggestions for your listings",
          searchAutocomplete: "Search autocomplete",
          searchAutocompleteSub: "Show autocomplete suggestions while you search",
          chatAgents: "Chat agents",
          chatAgentsSub: "Enable agents to assist in your conversations",
          smartSell: "Offer auto-accept rules",
          smartSellSub: "Preview \u2014 saved on this device only; offer rules are not applied to live offers",
          confidenceDisplay: "Confidence indicators",
          confidenceDisplaySub: "Show confidence indicators on suggestions",
          transparencySection: "Transparency",
          algorithmTransparency: "Algorithm Transparency",
          algorithmTransparencySub: "See the signals that shape your feed",
          agentMemory: "Agent memory",
          agentMemorySub: "See and forget what agents remember about you",
          dataUsageTitle: "Data usage",
          dataUsageBody: "Assisted features can use your listing content, search queries and chat messages to generate suggestions. Where a server assistant is configured, the relevant content is sent to that provider to produce a response; otherwise suggestions are produced on-device from local signals such as photo file names. Turning a feature off records your preference on this device."
        },
        sustainability: {
          title: "Sustainability",
          impactTitle: "Your impact",
          impactLoading: "Loading your impact\u2026",
          impactStat: "{{kg}} kg CO\u2082e avoided",
          impactItems_one: "{{count}} item kept in circulation",
          impactItems_other: "{{count}} items kept in circulation",
          impactEmpty: "No completed purchases yet. Your impact will appear here once you buy your first pre-owned item.",
          goalsSection: "Sustainability goals",
          carbonTarget: "Carbon saving target",
          carbonTargetHint: "kg CO\u2082 per year",
          ratioTarget: "Secondhand ratio goal",
          ratioTargetHint: "share of purchases that are secondhand",
          targetNone: "None",
          carbonTargetA11y: "Set carbon saving target to {{target}} kilograms",
          carbonTargetClearA11y: "Clear carbon saving target",
          ratioTargetA11y: "Set secondhand ratio goal to {{target}} percent",
          ratioTargetClearA11y: "Clear secondhand ratio goal",
          shippingSection: "Shipping & packaging",
          plasticFree: "Plastic-free packaging",
          plasticFreeSub: "Prefer sellers using plastic-free packaging",
          displaySection: "Display & tracking",
          badges: "Sustainability badges",
          badgesSub: "Show sustainability badges on listings",
          tracking: "Impact tracking",
          trackingSub: "Track your personal sustainability impact",
          localFirst: "Local first",
          localFirstSub: "Prioritise local listings in search and feed",
          methodology: "How we calculate impact",
          methodologyBody: "Thryftverse calculates net avoided emissions using verified emissions factors (DEFRA 2024, Higg MSI v3.7). We subtract resale shipping and packaging emissions from the avoided production and end-of-life emissions, applying a displacement rate and rebound effect based on WRAP/Vestiaire methodology."
        },
        resolutionCentre: {
          filterAll: "All",
          filterOpen: "Open",
          filterResolved: "Resolved",
          filterClosed: "Closed",
          statusOpen: "Open",
          statusResolved: "Resolved",
          statusClosed: "Closed",
          a11yShowAll: "Show all requests",
          a11yShowOpen: "Show open requests",
          a11yShowResolved: "Show resolved requests",
          a11yShowClosed: "Show closed requests",
          a11yTicket: "Support request: {{topic}}, {{status}}",
          openCount_one: "{{count}} open request",
          openCount_other: "{{count}} open requests",
          noneOpen: "No open requests",
          totalCount_one: "{{count}} total ticket",
          totalCount_other: "{{count}} total tickets",
          updated: "Updated {{when}}",
          dateToday: "Today",
          dateYesterday: "Yesterday",
          dateDaysAgo: "{{days}} days ago",
          dateWeeksAgo: "{{weeks}}w ago",
          dateMonthsAgo: "{{months}}mo ago",
          emptyOpenTitle: "No open requests",
          emptyTitle: "No support requests",
          emptyOpenSubtitle: "You have no open support requests right now.",
          emptySubtitle: 'If you have an issue with an order, open the order and tap "Report an issue".',
          errorTitle: "Couldn't load your requests",
          errorSubtitle: "Check your connection and try again.",
          retry: "Try again"
        }
      },
      profile: {
        shop: {
          searchPlaceholder: "Search this shop",
          searchHint: "Find items by title, brand, category or description",
          clearHint: "Show all items in this tab",
          sortHint: "Choose newest or price order",
          applySortHint: "Apply this order to the whole shop",
          clear: "Clear search",
          sort: "Sort items",
          sortA11y: "Sort items: {{sort}}",
          newest: "Newest",
          price_asc: "Price: low to high",
          price_desc: "Price: high to low",
          loading: "Loading shop items",
          retryMore: "Couldn\u2019t load more. Retry",
          retryMoreHint: "Keep these items and try loading the next page again",
          noMatches: "No matching items",
          noMatchesFor: "No items match \u201C{{query}}\u201D in this part of the shop."
        },
        hero: {
          ratedA11y: "Rated {{rating}}",
          ratedWithCountA11y_one: "Rated {{rating}} from {{count}} review \u2014 view reviews",
          ratedWithCountA11y_other: "Rated {{rating}} from {{count}} reviews \u2014 view reviews",
          replies: "Replies {{label}}",
          joined: "Joined {{date}}",
          statForSale: "for sale",
          statFollowers: "followers",
          statFollowing: "following",
          statSold: "sold",
          forSaleA11y: "{{count}} for sale \u2014 view shop",
          followersA11y: "{{count}} followers \u2014 view followers",
          followingA11y: "{{count}} following \u2014 view following",
          soldA11y: "{{count}} sold \u2014 view sold items",
          messageSellerA11y: "Message seller",
          messagingUnavailableA11y: "Messaging unavailable",
          followSellerA11y: "Follow seller",
          unfollowSellerA11y: "Unfollow seller",
          moreOptionsA11y: "More options",
          showMoreBioA11y: "Show more bio",
          showLessBioA11y: "Show less bio",
          openWebsiteA11y: "Open website {{url}}",
          follow: "Follow",
          following: "Following",
          message: "Message",
          more: " more",
          less: " less"
        },
        userProfile: "{{name}}'s profile",
        tabs: {
          listings: "Shop",
          looks: "Looks",
          about: "About",
          reviews: "Reviews"
        },
        segments: {
          forSale: "For sale",
          sold: "Sold"
        },
        shopRail: {
          title: "Shop",
          featured: "Featured"
        },
        tile: {
          sold: "Sold",
          hasVideo: "video",
          openListingA11y: "Open listing {{title}}",
          openListingPinnedA11y: "Open listing {{title}}, pinned",
          opensListingHint: "Opens listing details",
          openLookA11y: "Open Look {{title}}",
          opensLookHint: "Opens Look details"
        },
        states: {
          errorTitle: "Unable to load profile",
          tapToRetry: "Tap to retry",
          unavailableTitle: "Profile unavailable",
          unavailableBody: "This account may no longer be active.",
          blockedTitle: "You've been blocked",
          blockedBody: "This user blocked you from viewing their profile.",
          goBackA11y: "Go back",
          shareProfileA11y: "Share profile",
          backHint: "Returns to previous screen",
          retryProfileA11y: "Retry loading profile",
          retryContentA11y: "Retry loading content",
          loadErrorListings: "Couldn't load listings",
          loadErrorLooks: "Couldn't load Looks",
          loadErrorReviews: "Couldn't load reviews",
          emptyForSaleTitle: "{{username}} hasn't listed any items\u2026 yet",
          emptyForSaleBody: "",
          emptySoldTitle: "{{username}} hasn't sold anything\u2026 yet",
          emptySoldBody: "Check back later.",
          emptyLooksTitle: "{{username}} hasn't published any Looks\u2026 yet",
          emptyLooksBody: "",
          emptyReviewsTitle: "{{username}} has no reviews yet",
          emptyReviewsBody: ""
        },
        about: {
          shopPolicies: "Shop policies",
          website: "Website",
          payments: "Payments",
          paymentsValue: "Secure checkout with buyer protection",
          shipping: "Shipping",
          shippingDispatch: "Seller {{label}}. Tracking provided on dispatch.",
          shippingFallback: "Tracking provided on dispatch.",
          returns: "Returns",
          returnsFallback: "Returns accepted for items not as described.",
          policies: "Policies",
          responseRate: "Response rate",
          response: "Response",
          responseTime: "Seller typically replies {{label}}.",
          responseFallback: "Seller aims to respond promptly.",
          emptyTitle: "No additional details",
          emptyBody: "This seller hasn't added an about section yet."
        },
        trader: {
          business: "Business seller",
          private: "Private seller",
          reg: "Reg: {{value}}",
          vat: "VAT: {{value}}"
        }
      },
      listing: {
        sellerPolicies: {
          title: "Seller\u2019s shop policies",
          checkoutReview: "Review costs and policies before checkout",
          shipping: "Shipping",
          returns: "Returns",
          additional: "Other shop information",
          show: "Show the seller\u2019s published shop policies",
          hide: "Hide the seller\u2019s shop policies"
        },
        manage: {
          sellSimilar: "Sell similar",
          endListing: "End listing"
        },
        edit: {
          couldNotLoad: "Couldn't load this listing",
          retryLoad: "Retry",
          discardTitle: "Discard changes?",
          discardMessage: "Your changes haven't been saved.",
          discard: "Discard",
          keepEditing: "Keep editing",
          unsaved: "Unsaved changes",
          updated: "Listing updated",
          updateFailed: "Couldn't update the listing. Try again.",
          titlePlaceholder: "e.g. Vintage Levi's 501 Denim Jacket",
          descriptionPlaceholder: "Describe the item's condition, size, and details",
          selectCategory: "Select category",
          selectCondition: "Select condition",
          selectSize: "Select size",
          selectBrand: "Select brand",
          select: "Select",
          remove: "Remove",
          pricing: "Pricing",
          format: "Format",
          formatFixedPrice: "Fixed price",
          formatHelper: "Choose how buyers can purchase this item",
          restricted: "Some categories can't be listed yet",
          shipping: "Shipping",
          shippingMethod: "Shipping method",
          shippingStandard: "Standard",
          shippingExpress: "Express",
          selectMethod: "Select method",
          whoPays: "Who pays shipping?",
          selectPayer: "Select payer",
          payerSeller: "You pay",
          payerBuyer: "Buyer pays",
          toggleShippingMethod: "Change shipping method",
          toggleShippingPayer: "Change who pays shipping",
          expandPhotoTips: "Photo tips",
          collapsePhotoTips: "Hide photo tips",
          showTips: "Show tips",
          hideTips: "Hide tips",
          tipsToImprove: "Tips to improve your listing",
          listingQuality: "Listing quality",
          allowCamera: "Allow camera access",
          allowGallery: "Allow photo library access",
          noPermission: "Camera access is off. Enable it in Settings.",
          couldNotOpenCamera: "Couldn't open the camera",
          couldNotOpenLibrary: "Couldn't open your photo library",
          mediaFailedRetry: "A photo failed to load. Retry.",
          retry: "Retry",
          lockedPhotos: "Photos locked while editing",
          statusDraft: "Draft",
          statusActive: "Active",
          statusPaused: "Paused",
          statusSold: "Sold"
        },
        create: {
          title: "Sell",
          createListing: "Create listing",
          editTitle: "Edit listing",
          listingTitle: "Title",
          description: "Description",
          price: "Price",
          category: "Category",
          subcategory: "Type",
          selectSubcategory: "Select type",
          condition: "Condition",
          size: "Size",
          brand: "Brand",
          photos: "Photos",
          publish: "Publish",
          saveDraft: "Save draft",
          saved: "Saved",
          details: "Details",
          priceAndCondition: "Price & condition",
          required: "Required",
          optional: "Optional",
          addPhotosTitle: "Add photos to get started",
          addPhotosSubtitle: "Well-lit photos from multiple angles sell faster.",
          photoTips: "Photo tips",
          photoTipsMin: "Min 3 photos recommended",
          photoTipLighting: "Good lighting",
          photoTipAngles: "Show all angles",
          photoTipBackground: "Natural background",
          titlePlaceholder: "e.g. Vintage Levi's 501 Denim Jacket",
          descriptionHelper: "Add more detail to help buyers find this item",
          suggestedDetails: "Suggested details",
          applyToEmptyFields: "Apply to empty fields",
          startingBid: "Starting bid",
          reservePriceOptional: "Reserve price (optional)",
          duration: "Duration",
          totalValuation: "Total valuation",
          originalPriceHelper: "Add original price to show value",
          readyToPublish: "Ready to publish",
          bulkList: "Bulk list",
          inventory: "Inventory",
          hub: "Hub",
          tapToSet: "Tap to set"
        },
        condition: {
          pickerTitle: "Select the condition of your item",
          newWithTags: "Brand new and unused, with the original tags attached.",
          veryGood: "Lightly used, with no obvious flaws.",
          good: "Used, with minor signs of wear \u2014 mention any flaws in the description.",
          satisfactory: "Noticeable wear or flaws \u2014 describe them honestly and price accordingly."
        },
        detail: {
          addToCart: "Add to cart",
          buyNow: "Buy now",
          makeOffer: "Make offer",
          seller: "Seller",
          itemCondition: "Condition",
          itemSize: "Size",
          itemBrand: "Brand",
          postedOn: "Posted on {{date}}",
          addedToWishlist: "Saved",
          priceDropAlertsEnabled: "Price drop alerts enabled for this item",
          priceDropAlertsDisabled: "Price drop alerts disabled",
          couldNotUpdatePriceAlert: "Could not update price alert. Try again.",
          browseSimilar: "Browse similar",
          sellerAway: "Seller away",
          sellerAwayBack: "Seller away \u2014 back {{date}}",
          follow: "Follow",
          following: "Following",
          followPending: "Following\u2026",
          followSellerA11y: "Follow {{name}}",
          unfollowSellerA11y: "Unfollow {{name}}",
          followStateHintOn: "Stops following this seller",
          followStateHintOff: "Follows this seller",
          messageSeller: "Message",
          messageSellerPending: "Starting\u2026",
          messageSellerA11y: "Message {{name}}",
          messageSellerHint: "Starts a chat with the seller",
          viewShopA11y: "View {{name}}'s shop",
          viewShopHint: "Opens the seller's profile and shop",
          soldCount: "{{count}} sold",
          offerResponseRate: "{{percent}}% of offers answered",
          unnamedSellerProfile: "Seller profile",
          unnamedIssuerProfile: "Issuer profile",
          blockedSeller: "You blocked this seller",
          moreFromSeller: "More from {{name}}",
          thisSeller: "this seller",
          trust: {
            buyerProtection: "Buyer Protection",
            buyerProtectionHint: "Opens what this trade is covered by",
            secureCheckout: "Secure checkout",
            secureCheckoutDetail: "Paid in the app \u2014 off-platform payments aren\u2019t covered",
            memberSince: "Member since {{date}}",
            seeAllReviews: "See all reviews",
            seeAllReviewsHint: "Opens this seller\u2019s reviews"
          },
          manageListing: "Manage listing"
        },
        shipping: {
          title: "Delivery",
          standard: "Standard",
          express: "Express",
          whoPays: "Who pays",
          buyerPays: "Buyer pays",
          sellerPays: "I pay (free)",
          freeShippingHint: "Free shipping can help your item sell faster",
          sellerPaysHint: "The postage cost is deducted from your sale",
          close: "Close delivery options",
          closeOptions: "Close delivery options"
        }
      },
      messaging: {
        compose: {
          placeholder: "Message...",
          send: "Send",
          attach: "Attach",
          attachPhoto: "Photo",
          attachCamera: "Camera",
          inputAccessibility: "Message input",
          dismissSafetyWarning: "Dismiss safety warning",
          dismissCautionWarning: "Dismiss caution warning",
          removeAttachment: "Remove attachment",
          addAttachment: "Add attachment",
          openCamera: "Open camera",
          quickReply: "Quick reply: {{label}}"
        },
        conversation: {
          title: "Messages",
          empty: "No messages yet",
          startChatting: "Send a message to get started.",
          startConversation: "Start the conversation",
          typing: "{{name}} is typing...",
          onlineNow: "Online now",
          lastActive: "Last active: {{time}}",
          newMessages: "New messages",
          undo: "Undo",
          message: "Message",
          mediaPress: "Media Press",
          messageSent: "Message sent",
          messageDelivered: "Message delivered",
          messageRead: "Message read",
          confirmingDelivery: "Confirming delivery",
          heldForReview: "Only you can see this",
          heldForReviewA11y: "Held for review \u2014 only you can see this message",
          sending: "Sending\u2026",
          draft: "Draft",
          ai: "AI",
          retryDraft: "Tap to retry",
          sendDraft: "Send",
          memberCount: "{{count}} members",
          loadError: "Couldn't load messages. Check your connection and try again.",
          offlineMessage: "You are offline. Messages will be sent when you reconnect.",
          copied: "Copied",
          reportSubmitted: "Report submitted. Thank you.",
          reportFailed: "Failed to submit report. Please try again.",
          exitSelectionMode: "Exit selection mode",
          exitSelectionModeHint: "Closes the message selection toolbar",
          deleteSelected: "Delete selected messages",
          deleteSelectedHint: "Permanently removes the selected messages from this conversation",
          undoMessageDeletion: "Undo message deletion",
          reactWith: "React with {{emoji}}",
          openLink: "Open link to {{domain}}",
          typingIndicator: "Typing...",
          edited: "Edited",
          savedInChat: "Saved",
          editMessage: "Edit message",
          messageDeleted: "This message was deleted",
          youDeletedMessage: "You deleted this message"
        },
        inbox: {
          primary: "Primary",
          buying: "Buying",
          selling: "Selling",
          tabBadge: "{{label}} tab{{plural}}",
          newBadge: ", {{count}} new",
          openConversation: "Open {{title}}",
          performAction: "{{action}} {{title}}",
          performSecondaryAction: "{{action}} {{title}}",
          linkedListing: "Linked listing: {{title}}, {{price}}, {{availability}}",
          listingHint: "Opens the listing detail page",
          scrollToBottom: "Scroll to bottom{{unread}}",
          scrollToBottomHint: "Scrolls to the latest message",
          unread: ", {{count}} unread",
          all: "All",
          requests: "Requests",
          unreadLabel: "Unread",
          archived: "Archived",
          groups: "Groups",
          searchPlaceholder: "Search messages",
          searchA11y: "Search conversations",
          badgePending: ", {{count}} pending",
          badgeUnread: ", {{count}} unread",
          tabA11y: "{{label}} tab{{badge}}",
          filterA11y: "{{label}} filter",
          moreFilters: "More filters",
          moreFiltersHint: "Shows additional filters: requests, unread, archived, groups",
          offers: "Offers",
          offersHint: "Opens offers you have sent and received",
          settings: "Message settings",
          settingsHint: "Opens privacy, automation, and quick reply settings",
          newMessageHint: "Opens message composer to start a new chat",
          accountA11y: "Account {{name}}",
          syncError: "Couldn't refresh messages",
          syncErrorSub: "Check your connection and try again.",
          retryLoad: "Retry loading conversations",
          listingFilterSub: "Conversations about this listing",
          showAllConversations: "Show all conversations",
          showAllConversationsHint: "Clear the listing filter and show all conversations",
          loadError: "Couldn't load messages",
          loadErrorOffline: "You are offline. Reconnect and retry.",
          loadErrorSub: "Check your connection or retry.",
          noListingConversations: "No conversations about this listing",
          noListingConversationsSub: "When buyers message you about this item, their conversations will appear here.",
          showAll: "Show all",
          noMatches: "No matching conversations",
          noMatchesSub: "Try another keyword or filter.",
          clearSearch: "Clear search",
          noUnread: "No unread messages",
          noUnreadSub: "You're all caught up.",
          viewAll: "View all",
          noGroups: "No groups yet",
          noGroupsSub: "Create a group to chat with multiple people.",
          createGroup: "Create group",
          noBuying: "No buying conversations",
          noBuyingSub: "When you message a seller about a listing, it'll appear here.",
          noSelling: "No selling conversations",
          noSellingSub: "When buyers message you about your listings, they'll appear here.",
          noConversations: "No conversations yet",
          noConversationsSub: "Start chatting with a seller to see your messages here.",
          rowHint: "Opens the conversation thread. Swipe right to mark read or unread, swipe left to archive, long press for quick actions",
          markRead: "Mark read",
          markUnread: "Mark unread",
          archive: "Archive",
          mute: "Mute",
          unmute: "Unmute",
          muteConversation: "Mute conversation",
          unmuteConversation: "Unmute conversation",
          pin: "Pin",
          unpin: "Unpin",
          pinConversation: "Pin conversation",
          unpinConversation: "Unpin conversation",
          deleteConversation: "Delete conversation",
          conversationSheetTitle: "Conversation",
          offlineBanner: "You are offline",
          listingFallback: "Listing",
          actionFailed: "Action failed",
          muted: "Conversation muted",
          unmuted: "Conversation unmuted",
          muteError: "Could not update mute status. Check your connection and try again.",
          archivedDone: "Conversation archived",
          unarchived: "Conversation unarchived",
          archiveError: "Could not update archive status. Check your connection and try again.",
          removeTitle: "Remove from inbox?",
          removeTitleRow: "Remove from inbox",
          removeMessage: "This removes the conversation from your inbox on this device. The other participant keeps their copy.",
          removed: "Conversation removed from your inbox",
          removedSub: "The other participant keeps their copy.",
          removeError: "Delete failed",
          removeErrorSub: "Failed to delete on server. Restoring conversation.",
          pinned: "Pinned",
          pinnedSub: "Conversation pinned.",
          unpinned: "Unpinned",
          unpinnedSub: "Conversation unpinned.",
          pinError: "Could not update pin status. Check your connection and try again.",
          markedRead: "Marked read",
          markedReadSub: "Conversation marked as read",
          markedUnread: "Marked unread",
          markedUnreadSub: "Conversation marked as unread",
          readError: "Could not update read status. Check your connection and try again."
        },
        requests: {
          title: "Message requests",
          noRequests: "No message requests",
          noRequestsSubtitle: "Messages from people you don't follow appear here.",
          acceptMessageRequest: "Accept message request",
          deleteMessageRequest: "Delete message request",
          deleteConfirmationTitle: "Delete request?",
          deleteConfirmationMessage: "This removes the request. They can still send another message later.",
          blockConfirmationTitle: "Block {{name}}?",
          blockConfirmationMessage: "They will not be able to message you or see your profile. The request will be removed.",
          accepted: "Request accepted",
          acceptError: "Could not accept this request. Check your connection and try again.",
          deleted: "Request deleted",
          deleteError: "Could not delete this request. Check your connection and try again.",
          blockError: "Could not block this account. Check your connection and try again.",
          reportError: "This account cannot be reported here.",
          blocked: "{{name}} blocked",
          bannerA11y: "{{count}} message requests",
          pendingCount: "{{count}} pending request{{plural}}",
          aboutListing: "About a listing",
          declineMessageRequest: "Decline message request",
          acceptedSub: "Message request accepted.",
          declined: "Request declined",
          declinedSub: "Message request declined.",
          declineError: "Could not decline this request. Check your connection and try again.",
          wantsToMessage: "Wants to message you",
          offlineNotice: "You're offline. Requests can't be answered until you reconnect."
        },
        archived: {
          title: "Archived conversations",
          subtitle: "Restored conversations return to your messages",
          noArchived: "No archived conversations",
          noArchivedSubtitle: "Conversations you archive stay out of your messages without being deleted.",
          clearAllConversations: "Clear all archived conversations",
          removeConfirmationTitle: "Remove from messages?",
          removeConfirmationMessage: '"{{title}}" will be removed from your archived conversations.',
          clearAllConfirmationTitle: "Clear all archived?",
          clearAllConfirmationMessage: "All archived conversations will be permanently deleted.",
          restored: "Conversation restored to messages",
          restoreError: "Could not restore this conversation. Check your connection and try again.",
          removed: "Conversation removed",
          removeError: "Could not delete this conversation. Check your connection and try again.",
          cleared: "Archive cleared",
          clearError: "{{deleted}} deleted \xB7 {{failed}} failed",
          loadError: "Couldn't load archived conversations",
          loadErrorSubtitle: "Check your connection and try again.",
          browseCta: "Browse conversations"
        },
        muted: {
          title: "Muted conversations",
          subtitle: "Notifications are paused for these chats",
          noMuted: "No muted conversations",
          noMutedSubtitle: "You haven't muted any chats. Muted conversations will appear here.",
          unmute: "Unmute",
          unmuteError: "Could not unmute this conversation. Check your connection and try again.",
          loadError: "Couldn't load muted conversations",
          loadErrorSubtitle: "Check your connection and try again."
        },
        chatSettings: {
          title: "Chat settings",
          none: "None",
          saveError: "Could not save this setting. Check your connection and try again.",
          sections: {
            messaging: "Messaging",
            agents: "Agents & automation",
            marketplace: "Marketplace",
            requests: "Message requests",
            quickReplies: "Quick replies",
            notifications: "Notifications"
          },
          rows: {
            whoCanMessage: "Who can message me",
            readReceipts: "Read receipts",
            readReceiptsSub: "Let others know when you've seen their messages",
            muted: "Muted",
            archived: "Archived",
            restricted: "Restricted accounts",
            blocked: "Blocked",
            yourAgents: "Your agents",
            yourAgentsSub: "Create and tune a private AI agent",
            yourAgentsPublished: "{{count}} published",
            agentLibrary: "Agent library",
            agentLibrarySub: "Explore specialists for group conversations",
            offersInChat: "Offers in chat",
            offersInChatSub: "Show offer cards inside transaction conversations",
            orderUpdates: "Order updates in chat",
            orderUpdatesSub: "Display shipping and delivery status cards",
            safetyNotes: "Transaction safety notes",
            safetyNotesSub: "Tips on staying safe during marketplace deals",
            pendingRequests: "Pending requests",
            pendingRequestsNone: "None pending",
            pendingRequestsCount: "{{count}} pending",
            noPendingRequestsToast: "No pending message requests",
            manageQuickReplies: "Manage quick replies",
            manageQuickRepliesSub: "Save time with reusable message templates",
            chatNotifications: "Chat notifications",
            chatNotificationsSub: "Customise push and in-app alerts for messages"
          },
          allow: {
            everyone: "Everyone",
            following: "People I follow",
            nobody: "No one"
          }
        },
        restricted: {
          title: "Restricted accounts",
          subtitle: "Their messages go to your requests",
          count: "{{count}} restricted",
          unrestrict: "Unrestrict",
          unrestrictA11y: "Unrestrict {{name}}",
          unrestricted: "Account unrestricted",
          unrestrictError: "Could not unrestrict this account. Try again.",
          unavailableName: "Account unavailable",
          profileUnavailable: "Profile details could not be loaded",
          emptyTitle: "You haven't restricted anyone",
          emptySubtitle: "Restricted accounts appear here.",
          searchPlaceholder: "Search restricted accounts",
          clearSearch: "Clear search",
          noMatches: "No matches",
          noMatchesSubtitle: "No restricted accounts match your search.",
          loadError: "Couldn't load restricted accounts",
          loadErrorSubtitle: "Check your connection and try again.",
          refreshError: "Couldn't refresh the list",
          retryRefreshA11y: "Retry loading restricted accounts"
        },
        quickReplies: {
          titleSeller: "Seller quick replies",
          titleBuyer: "Buyer quick replies",
          subtitleSeller: "Reusable replies for buyer questions",
          subtitleBuyer: "Reusable messages for sellers",
          newTitle: "New quick reply",
          editTitle: "Edit reply",
          add: "Add",
          save: "Save",
          addA11y: "Add quick reply",
          addReplyA11y: "Add reply",
          saveA11y: "Save changes",
          closeEditorA11y: "Close editor",
          editA11y: "Edit reply {{index}}: {{title}}",
          editIconA11y: "Edit reply {{index}}",
          deleteIconA11y: "Delete reply {{index}}",
          fieldTitle: "SHORTCUT TITLE",
          fieldTitlePlaceholder: "e.g. Still available",
          fieldTitleHint: "Shown as the chip label in chat.",
          fieldTitleA11y: "Quick reply shortcut title",
          fieldMessage: "MESSAGE",
          fieldMessagePlaceholder: "Type a reusable reply...",
          fieldMessageHint: "Inserted into the composer when tapped.",
          fieldMessageA11y: "Quick reply message",
          deleteTitle: "Delete quick reply?",
          deleteMessage: "This reply will be removed from your list.",
          added: "Quick reply added",
          updated: "Quick reply updated",
          deleted: "Quick reply deleted",
          saveError: "Could not save this reply. Check your connection and try again.",
          deleteError: "Could not delete this reply. Check your connection and try again.",
          loadError: "Couldn't load quick replies",
          loadErrorSubtitle: "Check your connection and try again.",
          emptyTitle: "No quick replies yet",
          emptySubtitle: "Save reusable replies for common questions and reply faster in chat.",
          emptyCta: "Add your first reply",
          offlineNotice: "You're offline. Replies can't be changed until you reconnect.",
          validation: {
            titleRequired: "Add a shortcut title.",
            titleTooLong: "Keep the title under {{max}} characters.",
            messageRequired: "Reply message cannot be empty.",
            messageTooLong: "Keep the message under {{max}} characters."
          }
        },
        mediaPreview: {
          unavailable: "Media unavailable",
          unavailableSubtitle: "This media could not be loaded.",
          retryA11y: "Retry loading media",
          closeA11y: "Close preview",
          mediaA11y: "Media preview",
          saveA11y: "Save to camera roll",
          shareA11y: "Share media",
          saved: "Saved to camera roll",
          savePermission: "Allow photo access to save",
          saveUnavailable: "Save unavailable for this media",
          saveError: "Could not save this media"
        },
        sharedMedia: {
          title: "Shared media",
          noMedia: "No shared media yet",
          noMediaSubtitle: "Photos and videos shared in this conversation will appear here.",
          videoThumbnail: "Video thumbnail",
          deleteSelected: "Delete selected media",
          summary: "{{photoCount}} photo{{photoPlural}} \xB7 {{videoCount}} video{{videoPlural}}",
          selectItem: "{{action}} {{type}}",
          select: "Select",
          deselect: "Deselect",
          photo: "photo",
          video: "video",
          viewSharedVideo: "View shared video",
          viewSharedPhoto: "View shared photo",
          selectHint: "Double tap to toggle selection",
          selectedCount: "{{count}} selected",
          removeSelectedHint: "Removes {{count}} selected item{{plural}}",
          filter: "{{label}} filter",
          you: "You",
          filterAll: "All",
          filterPhotos: "Photos",
          filterVideos: "Videos",
          loadError: "Couldn't load media",
          loadErrorSubtitle: "Check your connection and try again.",
          deleteSuccess: "Media removed",
          deleteError: "Could not remove {{count}} item{{plural}}. Check your connection and try again.",
          deleteConfirmTitle: "Remove {{count}} item{{plural}}?",
          deleteConfirmMessage: "This removes the media for you only \u2014 the conversation keeps its copy for everyone else."
        },
        attachments: {
          reviewTitle: "Review attachment",
          cancelAttachment: "Cancel attachment",
          captionPlaceholder: "Add a caption...",
          captionAccessibility: "Attachment caption",
          sendAttachment: "Send attachment",
          actionSheetTitle: "Attach",
          actionSheetSubtitle: "Share photos and videos",
          photoAndVideo: "Photo & Video",
          chooseFromLibrary: "Choose from your library",
          camera: "Camera",
          takePhotoOrVideo: "Take a new photo or video",
          file: "File",
          fileDescription: "Send PDF, ZIP, or other file",
          makeOffer: "Make an offer",
          offerDescription: "Propose a price to the seller",
          product: "Listing",
          priceQuote: "Price Quote",
          shareListing: "Share listing",
          shareListingDescription: "Send product card into conversation",
          orderStatus: "Order Status",
          payment: "Payment",
          agent: "Agent"
        },
        offers: {
          declineOffer: "Decline offer",
          counterOffer: "Counter offer",
          acceptOffer: "Accept offer",
          declined: "Declined",
          accepted: "Accepted",
          expired: "Expired",
          waitingForResponse: "Waiting for response",
          pass: "Pass",
          counter: "Counter",
          accept: "Accept",
          verified: "Verified",
          verifiedSystemUpdate: "Verified system update",
          counterRound: "Counter #{{round}}",
          expiresIn: "Expires in {{time}}"
        },
        agentPicker: {
          title: "Add AI Agent",
          sheet: "Add AI Agent sheet",
          connect: "Connect an assistant to help in this chat",
          demoNotice: "Demo assistants suggest mock replies",
          noAgents: "No agents available",
          noAgentsBody: "Create an agent from the Agents screen to get started.",
          loading: "Loading deployed agents\u2026",
          loadError: "Couldn't load agents",
          loadErrorBody: "We couldn't reach the server. Pull to try again.",
          noAgentsDeployed: "No agents deployed",
          noAgentsDeployedBody: "Install an agent into this conversation from the Agents screen.",
          addAssistant: "Add assistant",
          addAssistantDescription: "Deploy an AI assistant into this chat",
          addAgent: "Add {{name}} agent",
          alreadyAdded: "{{name}} already added",
          activeAgents_one: "{{name}} is active. Tap to manage agents.",
          activeAgents_other: "{{count}} agents are active. Tap to manage agents.",
          openManagement: "Open agent management",
          activeOne: "{{name}} is active. Tap to manage agents.",
          activeMany: "{{count}} agents are active. Tap to manage agents.",
          activeShortOne: "{{name}} active",
          activeShortMany: "{{count}} agents active",
          retryDraft: "Retry sending agent draft",
          sendDraft: "Send agent draft"
        },
        suggestedReplies: {
          title: "Suggested replies",
          titleFrom: "Suggested replies from {{agentName}}",
          use: "Use suggested reply: {{reply}}",
          fill: "Fills the message input with this reply",
          dismiss: "Dismiss suggested replies",
          dismissHint: "Hides suggested replies for this conversation",
          manage: "Manage replies"
        },
        voice: {
          notAvailable: "Voice messages are not available",
          notSupportedHint: "Audio recording is not supported in this build",
          micPermission: "Microphone permission denied. Tap to request permission.",
          deleteRecording: "Delete recording and start over",
          readyToSend: "Ready to send",
          sendVoice: "Send voice message",
          sendVoiceHint: "Sends the recording. Cannot be undone.",
          stopRecording: "Stop recording and review",
          stopRecordingHint: "Tap to finish recording. Review before sending.",
          cancelRecording: "Cancel recording and delete it",
          recordVoice: "Record voice message",
          recordVoiceHint: "Tap to start recording. Tap stop to review before sending.",
          voiceMessage: "Voice message, {{duration}} long{{state}}",
          playbackSpeed: "Playback speed {{rate}} times",
          playHint: "Double tap to play or pause. Use actions to seek, change speed, or request transcript.",
          loadError: "Could not load voice"
        },
        transcription: {
          show: "Show transcript for this voice message",
          showHint: "Requests an automatic transcription. The text is derived, not the sender's own words.",
          title: "Transcript",
          notAvailable: "Transcription not available for this audio format",
          close: "Close transcript",
          failed: "Transcription failed",
          temporarilyUnavailable: "Temporarily unavailable",
          retryTranscription: "Retry transcription",
          requesting: "Requesting transcript\u2026",
          transcribing: "Transcribing audio\u2026",
          empty: "(empty transcript)",
          derivedLabel: "Automatically transcribed",
          accurate: "Mark transcription as accurate",
          inaccurate: "Mark transcription as inaccurate",
          loadError: "Could not load transcript"
        },
        orders: {
          placed: "Order placed",
          placedBody: "The seller has been notified.",
          paymentConfirmed: "Payment confirmed",
          paymentConfirmedBody: "Your payment has been processed.",
          shipped: "Order shipped",
          shippedBody: "The parcel has been dispatched.",
          inTransit: "In transit",
          inTransitBody: "Your parcel is on the way.",
          delivered: "Delivered",
          deliveredBody: "Delivery has been confirmed.",
          cancelled: "Order cancelled",
          cancelledBody: "This order has been cancelled.",
          refunded: "Refunded",
          refundedBody: "Your payment has been refunded.",
          partiallyRefunded: "Partial refund issued",
          partiallyRefundedBody: "{{amount}} was refunded to you.",
          partiallyRefundedBodyGeneric: "Part of your payment was refunded.",
          labelCreated: "Shipping label ready",
          labelCreatedBody: "A shipping label and tracking number were issued.",
          confirmReceipt: "Confirm receipt",
          confirmReceiptBody: "Your parcel was marked delivered \u2014 confirm it arrived.",
          confirmReceiptCta: "Confirm receipt",
          leaveFeedback: "How was your order?",
          leaveFeedbackBody: "Your order is complete \u2014 tell others how it went.",
          leaveFeedbackCta: "Leave feedback",
          extensionRequested: "More time requested",
          extensionRequestedBody_one: "The seller asked for {{count}} more day to dispatch.",
          extensionRequestedBody_other: "The seller asked for {{count}} more days to dispatch.",
          extensionRequestedBodyGeneric: "The seller asked for more time to dispatch.",
          extensionNewDeadline: "Proposed dispatch by {{date}}",
          repeatBuyer_one: "You've sold to this buyer before.",
          repeatBuyer_other: "You've sold to this buyer {{count}} times.",
          reviewRequestCta: "Review request",
          orderPreview: "{{title}}. {{subtitle}}. {{orderId}}. {{timestamp}}. Tap to view order details.",
          viewDetails: "View details",
          dispatchItem: "Dispatch item",
          trackParcel: "Track parcel",
          checkItem: "Check item",
          viewOrder: "View order",
          shipBy: "Ship by {{date}}",
          eta: "ETA {{window}}",
          etaWindow: "{{min}}\u2013{{max}} days",
          etaDay: "{{count}} day",
          orderStatusAccessibility: "Order {{status}}{{deadline}}{{cta}}",
          reportIssue: "Report an issue"
        },
        safety: {
          title: "Keep payments on Thryftverse",
          body: "Off-platform payments aren't covered by Buyer Protection. If this is a legitimate transaction, complete it in the app to stay protected.",
          dismiss: "Dismiss warning",
          reportConversation: "Report this conversation",
          scamWarningBody: "This message may contain off-platform contact details. Keep payments and communication on Thryftverse for your protection.",
          scamBlockToast: "This message was blocked to protect you from potential scams. Keep payments on the platform."
        },
        search: {
          placeholder: "Search messages",
          inConversation: "Search in conversation",
          previousResult: "Previous result",
          nextResult: "Next result",
          closeSearch: "Close search",
          browseResults: "View results in browse",
          retry: "Retry search",
          retryHint: "Re-sends your last search query"
        },
        common: {
          cancel: "Cancel",
          goBack: "Go back",
          verifiedUser: "Verified user",
          retry: "Retry",
          delete: "Delete",
          block: "Block",
          report: "Report",
          remove: "Remove",
          clearAll: "Clear all",
          restore: "Restore",
          blockWithName: "Block {{name}}",
          reportWithName: "Report {{name}}",
          accept: "Accept",
          decline: "Decline",
          confirm: "Confirm",
          thryftUser: "Thryft user",
          you: "You",
          systemSender: "System",
          untitledGroup: "Untitled Group",
          conversationFallback: "Conversation",
          noMessages: "No messages yet"
        },
        messageActions: {
          dismissReply: "Dismiss reply",
          scrollToOriginal: "Scrolls to the original message",
          quotedReply: "Quoted reply from {{sender}}",
          reply: "Reply",
          showMessageActions: "Show message actions",
          openPhoto: "Open photo",
          openVideo: "Open video",
          openDocument: "Open document",
          goToRepliedMessage: "Go to replied message",
          replyHint: "Replies to this message",
          openPhotoHint: "Opens the photo",
          openVideoHint: "Opens the video",
          openDocumentHint: "Opens the document",
          showMessageActionsHint: "Opens message actions",
          menu: "Message actions",
          copyText: "Copy text",
          react: "React",
          forward: "Forward",
          pin: "Pin message",
          unpin: "Unpin message",
          save: "Save in chat",
          unsave: "Unsave",
          edit: "Edit",
          askAgent: "Ask agent about this",
          deleteMessage: "Delete message"
        },
        translation: {
          translate: "Translate",
          showOriginal: "Show original",
          translating: "Translating...",
          translationFailed: "Translation unavailable",
          translatedFrom: "Translated from {{language}}"
        },
        newMessage: {
          title: "New message",
          browseListings: "Browse listings",
          searchPlaceholder: "Search by name or username",
          searchA11y: "Search users by name or username",
          searching: "Searching users\u2026",
          recentContacts: "RECENT CONTACTS",
          existingConversation: "Existing conversation",
          noConversationYetSub: "No conversation yet \u2014 message from a listing",
          openConversationWith: "Open conversation with {{name}}",
          noConversationWith: "{{name}} \u2014 no conversation yet",
          searchError: "Couldn't search users",
          searchErrorSubtitle: "Check your connection and try again.",
          noUsers: "No users found",
          noUsersSubtitle: "Try a different name or username.",
          noRecent: "No recent contacts yet",
          noRecentSubtitle: "Start a chat or message a seller.",
          startGroup: "Start group chat",
          startGroupHint: "Create a new group conversation with multiple people",
          startGroupSub: "Create a group with multiple people",
          joinByLink: "Join group by link",
          joinByLinkHint: "Paste an invite link to join an existing group",
          joinByLinkSub: "Have an invite link? Paste it here",
          aiAssistant: "Chat with AI assistant",
          aiAssistantHint: "Start a conversation with an AI shopping, styling, or negotiation assistant",
          aiAssistantSub: "Shopping, style and offer guidance",
          requests: "Message requests",
          requestsA11y: "{{count}} message requests",
          requestsPending: "{{count}} pending",
          joinedGroup: "Joined group",
          joinError: "Could not join group. Check the link and try again.",
          agentError: "Could not start the assistant. Try again.",
          preselectError: "Could not start a conversation with {{name}}. Try again.",
          startError: "Could not start conversation. Try again.",
          joinGroupTitle: "Join group",
          joinGroupSubtitle: "Paste the invite link you received.",
          inviteLinkPlaceholder: "Paste invite link",
          inviteLinkA11y: "Invite link input",
          join: "Join"
        },
        blockedUsers: {
          title: "Blocked accounts",
          subtitleCount: "{{count}} blocked",
          subtitleEmpty: "Accounts that cannot contact you",
          emptyTitle: "You haven't blocked anyone",
          emptySub: "Blocked accounts appear here.",
          searchPlaceholder: "Search blocked accounts",
          noMatches: "No matches",
          noMatchesSub: "No blocked accounts match your search.",
          unblock: "Unblock",
          unblockA11y: "Unblock {{name}}",
          unblocked: "Account unblocked",
          unblockError: "Could not unblock this account. Try again.",
          loadError: "Couldn't load blocked accounts",
          loadErrorSub: "Check your connection and try again.",
          accountUnavailable: "Account unavailable"
        },
        conversationInfo: {
          title: "Chat details",
          notFound: "Conversation not found",
          member: "Member",
          directMessage: "Direct message",
          viewProfile: "View {{name}}'s profile",
          profile: "Profile",
          media: "Media",
          sharedSection: "SHARED IN THIS CHAT",
          photosAndVideos: "Photos and videos",
          linksShared: "Links shared",
          offersExchanged: "Offers exchanged",
          marketplaceSection: "MARKETPLACE",
          linkedListing: "Linked listing",
          linkedListingSub: "Open the product linked to this conversation",
          conversationSection: "CONVERSATION",
          archive: "Archive conversation",
          archiveSub: "Move this chat out of your active inbox",
          privacySection: "PRIVACY AND SAFETY",
          restrictUser: "Restrict user",
          unrestrictUser: "Unrestrict user",
          restrictSub: "Messages go to requests \u2014 they won't know",
          unrestrictSub: "Their messages go to your requests",
          restrictTitle: "Restrict {{name}}?",
          restrictMessage: "Their messages move to your requests and they won't see read receipts or typing from you. They won't know they're restricted.",
          restrictConfirm: "Restrict",
          restricted: "User restricted",
          unrestricted: "User unrestricted",
          restrictError: "Could not update restrict status. Check your connection and try again.",
          blockUser: "Block user",
          unblockUser: "Unblock user",
          blocked: "User blocked",
          unblocked: "User unblocked",
          blockError: "Could not update block status. Check your connection and try again.",
          reportUser: "Report user"
        }
      },
      offers: {
        header: {
          title: "Offers",
          scopedSub: "On this item"
        },
        segment: {
          received: "Received",
          sent: "Sent",
          receivedA11y: "Offers you received",
          sentA11y: "Offers you sent"
        },
        role: {
          you: "you",
          seller: "Seller",
          buyer: "Buyer"
        },
        status: {
          pending: "Pending",
          accepted: "Accepted",
          declined: "Declined",
          expired: "Expired",
          cancelled: "Cancelled",
          countered: "Countered"
        },
        row: {
          round: "Round {{round}}",
          awaitingReply: "Awaiting reply",
          orderPlaced: "Order placed",
          privateOffer: "Private offer",
          listingFallback: "Listing",
          from: "from",
          to: "to",
          openHint: "Opens the negotiation",
          historyLabel: "Earlier:",
          minutesLeft: "{{count}}m left",
          hoursMinutesLeft: "{{hours}}h {{minutes}}m left",
          daysHoursLeft: "{{days}}d {{hours}}h left"
        },
        action: {
          accept: "Accept",
          counter: "Counter",
          decline: "Decline",
          withdraw: "Withdraw",
          cancel: "Cancel offer"
        },
        confirm: {
          acceptTitle: "Accept this offer?",
          acceptBody: "The buyer is charged and you dispatch the item.",
          declineTitle: "Decline this offer?",
          declineBody: "The buyer is told their offer was declined.",
          declineSentBody: "The seller is told you declined their offer.",
          cancelTitle: "Cancel this offer?",
          cancelBody: "Your offer is withdrawn.",
          withdrawTitle: "Withdraw this counter?",
          withdrawBody: "Your counter-offer is retracted.",
          fallback: "This can't be undone."
        },
        empty: {
          receivedTitle: "No offers yet",
          receivedBody: "Offers from buyers land here.",
          sentTitle: "No offers sent",
          sentBody: "Offers you make on listings land here."
        },
        error: {
          title: "Couldn't load offers",
          subtitle: "Check your connection and try again.",
          retry: "Try again",
          offlineTitle: "You're offline",
          offlineBody: "Reconnect to manage your offers.",
          offlineBanner: "You're offline. Changes resume when you reconnect."
        },
        toast: {
          acceptedTitle: "Offer accepted",
          acceptedBody: "The order is being created.",
          declinedTitle: "Offer declined",
          cancelledTitle: "Offer cancelled",
          actionFailedTitle: "Couldn't update the offer",
          actionFailedBody: "Nothing changed. Try again."
        },
        make: {
          header: {
            makeOffer: "Make an offer",
            counterOffer: "Counter offer"
          },
          label: {
            yourOffer: "Your offer",
            yourCounterOffer: "Your counter"
          },
          discount: {
            belowAsking: "{{percent}}% below asking"
          },
          counter: {
            previousOffer: "Their offer",
            yourCounter: "Your counter"
          },
          item: {
            listedAt: "Listed at {{amount}}"
          },
          floor: {
            belowMinimum: "The seller isn't accepting offers below {{amount}}.",
            a11yMessageSeller: "Message the seller to negotiate"
          },
          expiry: {
            validFor: "Valid for",
            hint: "The seller has {{hours}} hours to respond."
          },
          summary: {
            title: "Summary",
            yourOffer: "Your offer",
            platformCharge: "Buyer protection fee",
            total: "Total"
          },
          counterparty: {
            handle: "@{{handle}}"
          },
          review: {
            title: "Review your offer",
            counterTitle: "Review your counter",
            toSeller: "Offer to @{{handle}}",
            toSellerCounter: "Counter to @{{handle}}",
            offerAmount: "Your offer",
            counterAmount: "Your counter",
            previous: "Previous",
            newOffer: "New offer",
            validFor: "Valid for {{hours}} hours",
            commitment: "If they accept, you're charged and the sale is final."
          },
          footer: {
            loading: "Loading\u2026",
            reviewOffer: "Review offer",
            reviewCounter: "Review counter"
          },
          action: {
            messageSeller: "Message seller",
            back: "Back",
            sending: "Sending\u2026",
            confirmAndSend: "Confirm and send",
            retry: "Try again"
          },
          chat: {
            offerText: "Offer: {{amount}} for {{title}} \u2014 valid for {{hours}}h.",
            counterOfferText: "Counter-offer: {{amount}} (was {{previousAmount}}) \u2014 valid for {{hours}}h."
          },
          error: {
            invalidAmount: "Enter a valid amount.",
            tooHigh: "Your offer can't be higher than the asking price.",
            counterDepthExceeded: "This negotiation has run out of rounds. Message the seller instead.",
            couldNotLoadSeller: "Couldn't load the seller's details.",
            couldNotOpenChat: "Couldn't open the chat.",
            originalOfferUnavailable: "The original offer is no longer available.",
            belowFloor: "This seller isn't accepting offers below their minimum.",
            checking: "Couldn't check your offer. Try again.",
            noOfferCreated: "No offer was created. Check the negotiation history.",
            checkHistory: "Couldn't verify the offer. Check your offers list.",
            offline: "You're offline. Reconnect and try again.",
            couldNotSubmit: "Couldn't send your offer. Try again."
          },
          toast: {
            openingChat: "Opening chat\u2026",
            openingSellerChat: "Opening chat with the seller\u2026",
            couldNotLoadListing: "Couldn't load this listing."
          },
          a11y: {
            offerAmount: "Offer amount",
            quickOffer: "Offer {{percent}}% of asking, {{amount}}",
            reviewOffer: "Review your {{type}}",
            offerType: "offer",
            counterType: "counter-offer",
            cancelReview: "Cancel review",
            backToEdit: "Back to edit",
            confirmOffer: "Confirm and send {{type}}",
            retrySubmitting: "Retry sending the offer",
            messageSeller: "Message the seller",
            messageSellerNamed: "Message {{handle}}",
            messageSellerPaused: "Message the seller \u2014 their listings are paused until they return",
            opensChatSeller: "Opens a chat with the seller",
            offerValidFor: "Offer valid for {{hours}} hours"
          },
          trust: {
            buyerProtection: "Covered by buyer protection"
          }
        },
        likers: {
          title: "Offer to likers",
          subtitle_one: "1 person liked this item",
          subtitle_other: "{{count}} people liked this item",
          close: "Close",
          closeA11y: "Close offer to likers",
          listedAt: "Listed at {{amount}}",
          discountLabel: "Discount",
          discountChip: "{{percent}}% off \xB7 {{amount}}",
          discountChipA11y: "Offer {{percent}}% off, {{amount}}",
          customPrice: "Custom price",
          customPriceA11y: "Set a custom price",
          customPriceInputA11y: "Custom offer price",
          freeShipping: "Free shipping",
          freeShippingSub: "You'll cover postage",
          freeShippingA11y: "Toggle free shipping",
          validFor: "Valid for",
          validForA11y: "Offer valid for {{hours}} hours",
          expiryHint: "Each liker has {{hours}} hours to accept.",
          summaryOfferPrice: "Offer price",
          summaryBuyerSaves: "Buyer saves",
          summaryShipping: "Shipping",
          summaryShippingFree: "Free",
          infoNote: "Only likers see this price. The first to accept gets the item.",
          sendCta_one: "Send offer to 1 liker",
          sendCta_other: "Send offer to {{count}} likers",
          sendA11y: "Send {{amount}} offer to all likers ({{count}})"
        }
      },
      commerce: {
        deliverySelector: {
          title: "Delivery options",
          close: "Close delivery options",
          choose: "Choose this delivery option",
          updatesTotal: "Your delivery choice updates the order total",
          updating: "Updating delivery\u2026",
          empty: "No delivery options are available. Refresh to check again.",
          retry: "Retry delivery options",
          tracked: "Tracked",
          live: "Live quote",
          estimated: "Estimated"
        },
        sellerPolicies: {
          quoteSource: "Shop policies saved with this quote",
          orderSource: "Shop policies saved with this order"
        },
        auction: {
          create: {
            emptyTitle: "No listings available",
            emptySubtitle: "Create a listing first to launch an auction.",
            emptyCta: "Create Listing",
            selectListingError: "Select a listing to launch",
            invalidStartingBid: "Enter a valid starting bid",
            invalidReserve: "Enter a valid reserve price",
            reserveBelowBid: "Reserve price must be at least the starting bid",
            buyNowBelowBid: "Buy now must be greater than starting bid",
            reserveAboveBuyNow: "Reserve must be at or below the Buy Now price",
            live: "Auction is now live",
            scheduled: "Auction scheduled successfully",
            launchFailed: "Failed to launch auction. Try again.",
            scheduledStart: "Starts {{date}} at {{time}}",
            launchCta: "Launch live auction",
            scheduleCta: "Schedule auction",
            launchingCta: "Launching\u2026",
            schedulingCta: "Scheduling\u2026",
            resultLiveTitle: "Auction is live",
            resultScheduledTitle: "Your auction's scheduled",
            enterLiveRoom: "Enter live auction room",
            viewAuction: "View auction",
            instantDropInsight: "Instant drop \u2014 your piece appears on the live runway now.",
            scheduledDropInsight: "Scheduled drops notify watching collectors before the countdown begins.",
            headerTitle: "LAUNCH AUCTION DROP",
            headerSubtitle: "Archival Live Studio",
            phaseTiming: "DROP & TIMING",
            phaseEconomics: "ECONOMICS & LADDER",
            selectionEyebrow: "ARCHIVAL SELECTION",
            selectionHeading: "Piece Scheduled for Drop",
            noPieceSelected: "No piece selected",
            catalogValuation: "Catalog Valuation",
            switchPiece: "Switch Piece ({{count}} available)",
            scheduleEyebrow: "DROP SCHEDULE",
            scheduleHeading: "Launch Timing Window",
            durationEyebrow: "TIME LIMIT",
            durationHeading: "Drop Duration",
            window: {
              m0: "Live Drop Now",
              m30: "In 30 Minutes",
              m60: "In 1 Hour",
              m180: "In 3 Hours"
            },
            windowBadge: {
              m0: "Instant",
              m30: "Teaser",
              m60: "Primetime",
              m180: "Peak Traffic"
            },
            duration: {
              h3: "3h Blitz",
              h6: "6h Prime",
              h12: "12h Evening",
              h24: "24h Full Day",
              h72: "3d Archive"
            },
            durationSub: {
              h3: "High intensity",
              h6: "Standard window",
              h12: "Cross-timezone",
              h24: "Maximum reach",
              h72: "Collector piece"
            },
            liveNow: "Live now",
            liveImmediately: "Live immediately",
            editTiming: "Edit Timing",
            startsInMinutes: "Starts in {{minutes}}m",
            durationFallback: "{{hours}}h",
            floorEyebrow: "STARTING FLOOR",
            floorHeading: "Opening Hammer Bid",
            startingBidA11y: "Starting bid",
            equivalentTo: "Equivalent to {{amount}}",
            quickPresets: "Quick Presets:",
            presetFloor50: "50% Floor",
            presetValue70: "70% Value",
            presetRetail90: "90% Near Retail",
            minBidStep: "Minimum bid step",
            minBidStepHint: "Each new bid must beat the last by at least this amount.",
            minBidStepA11y: "Minimum bid step",
            invalidIncrement: "Enter a valid bid step",
            incrementTooLarge: "Bid step is too large",
            reserveEyebrow: "SAFEGUARD PROTECTION",
            confidentialPill: "CONFIDENTIAL",
            reserveHeading: "Reserve Price (Optional)",
            reserveDesc: "Hidden from bidders. If bidding fails to reach your reserve, you are under no obligation to sell.",
            reserveA11y: "Reserve price",
            reservePlaceholder: "0.00 (Leave empty for no reserve)",
            protectedAt: "Protected at {{amount}}",
            setReserve: "Set Reserve:",
            presetReserve20: "+20% Over Start",
            presetReserveRetail: "Catalog Price",
            clearReserve: "Clear",
            buyNowEyebrow: "INSTANT UNLOCK",
            buyNowHeading: "Buy Now Option",
            buyNowTitle: "Enable Instant Checkout",
            buyNowDesc: "Allows a decisive buyer to terminate the auction and purchase instantly.",
            buyNowA11y: "Buy now price",
            instantBuyoutAt: "Instant buyout at {{amount}}",
            invalidBuyNow: "Enter a valid buy now price",
            settlementHeading: "AUCTION PROTOCOL GUARANTEE",
            protocolFeeLabel: "Protocol Fee",
            protocolFeeValue: "3% on successful sale",
            escrowLabel: "Escrow Release",
            escrowValue: "Released when delivery is confirmed",
            antiSnipingLabel: "Anti-Sniping Protection",
            antiSnipingValue: "+5 min on bids in the final 5 minutes",
            continueCta: "Configure Drop Economics \u2192",
            continueA11y: "Continue to economics",
            backToTiming: "Timing",
            launchA11y: "Launch auction drop",
            resultOpeningBid: "OPENING BID",
            resultReserve: "RESERVE (CONFIDENTIAL)",
            resultBuyNow: "BUY NOW CEILING",
            returnToStudio: "Return to Seller Studio",
            picker: {
              title: "Choose a piece",
              search: "Search your listings",
              noMatches: "No listings match your search",
              empty: "No listings available",
              rowA11y: "Select {{title}}"
            }
          },
          mayExtend: "May extend",
          extended: "Bidding extended",
          extendedBidding: "Extended bidding",
          finalWindowNotice: "Bidding now will extend this auction's close.",
          biddingExtendedWithTime: "Bidding extended \u2014 this auction now closes at {{time}}",
          timeRemainingA11y: "Time left {{remaining}}",
          timeRemainingExtendedA11y: "Time left {{remaining}}. {{state}}",
          startsInA11y: "Starts in {{remaining}}",
          activity: {
            bidsLabel: "Bids",
            bids_one: "{{count}} bid",
            bids_other: "{{count}} bids",
            emptyActiveTitle: "No active bids",
            emptyActiveBody: "Start bidding on auctions and they'll show up here.",
            emptyWonTitle: "No wins yet",
            emptyWonBody: "Auctions you win appear here.",
            emptyLostTitle: "No lost bids",
            emptyLostBody: "Bids you didn't win appear here.",
            emptyWatchingTitle: "Not watching anything",
            emptyWatchingBody: "Keep an eye on auctions by tapping Watch on any listing.",
            browseAuctions: "Browse auctions"
          },
          bidHistory: {
            retractionClosed: "Bids older than {{minutes}} minutes can't be retracted inside the final {{hours}} hours \u2014 the window has closed for your bids."
          },
          retract: {
            title: "Retract your bid",
            bodyPrefix: "Retracting withdraws",
            bodyEmphasis: "all your bids",
            bodySuffix: "on this auction \u2014 including this {{amount}} bid. Bids are binding; retract only for a genuine reason.",
            reasonLegend: "Reason",
            reason: {
              wrongAmount: "I entered the wrong amount",
              descriptionChanged: "The description changed significantly",
              sellerUnreachable: "I can\u2019t reach the seller"
            },
            policy: "You can retract while more than {{hours}} hours remain, or within {{minutes}} minutes of placing a bid.",
            confirmCta: "Retract bids",
            confirmHint: "Withdraws all of your bids on this auction",
            keepCta: "Keep bid",
            keepHint: "Cancels this action and keeps your bid"
          },
          rules: {
            termsHeading: "This auction",
            reserveMet: "Reserve met \u2014 the standing bid has reached the seller's reserve.",
            reserveNotMet: "Reserve not met \u2014 the seller's reserve hasn't been reached yet.",
            reservePrice: "Reserve price: {{price}}",
            antiSniping: "Extended bidding is on \u2014 a bid in the last {{window}} adds {{extension}} to the close.",
            antiSnipingCapped: "Extended bidding is on \u2014 a bid in the last {{window}} adds {{extension}} to the close, up to {{max}} times ({{used}} used).",
            antiSnipingOff: "Extended bidding is off \u2014 the close time doesn't move.",
            retractionPolicy: "Bid retraction: allowed with more than {{hours}}h to go, or within {{minutes}} min of placing a bid."
          },
          home: {
            endingSoon: "Ending soon",
            yourBidsOffers: "Your bids & offers",
            notWatchingTitle: "Not watching anything",
            notWatchingBody: "Tap Watch on any auction to track it here.",
            browseLive: "Browse live auctions"
          },
          sellerCentre: {
            relist: "Relist",
            relistA11y: "Relist this auction"
          }
        },
        checkout: {
          title: "Checkout",
          subtotal: "Subtotal",
          shipping: "Shipping",
          tax: "Tax",
          total: "Total",
          payNow: "Pay now",
          paymentMethod: "Payment method",
          deliveryAddress: "Delivery address",
          orderPlaced: "Order placed",
          orderFailed: "Order failed",
          signInToCheckout: "Sign in to checkout",
          signIn: "Sign in",
          cannotPurchaseOwnListing: "Cannot buy your own listing",
          cannotBuyOwnItem: "You cannot buy an item you listed for sale.",
          itemUnavailable: "Item unavailable",
          listingNoLongerPurchasable: "This listing can no longer be purchased.",
          goBack: "Go back",
          delivery: "Delivery",
          noAddress: "No address",
          change: "Change",
          add: "Add",
          noPaymentMethod: "No payment method",
          requiredForDelivery: "Required for delivery",
          needsSavingBeforePayment: "Needs saving before payment",
          shippingNotAvailable: "Shipping not available for your region",
          cardsUnavailableRegion: "Cards unavailable in your region",
          securePayment: "Secure payment \xB7 card details encrypted",
          useWalletBalance: "Use wallet balance",
          available: "available",
          retryPayment: "Retry payment",
          tryAgain: "Try again",
          addAddress: "Add address",
          addPayment: "Add payment",
          item: "Item",
          buyerProtection: "Buyer protection",
          walletApplied: "Wallet applied",
          viewFullBreakdown: "View full breakdown",
          fullBreakdown: "Full breakdown",
          payWithApplePay: "Pay with Apple Pay",
          payWithGooglePay: "Pay with Google Pay",
          payWithCard: "Pay with card",
          processing: "Processing",
          waitingForConfirmation: "Waiting for confirmation",
          savingWithWallet: "Saving {{amount}} with wallet balance",
          shippingQuoteUnavailable: "Shipping quote unavailable \u2014 proceeding with standard shipping.",
          addDeliveryAddressToContinue: "Add a delivery address to continue.",
          addPaymentMethodToContinue: "Add a payment method to continue.",
          estimated: "Estimated",
          tracking: "Tracking",
          closeCheckout: "Close checkout",
          paymentInProgress: "Payment in progress",
          paymentInProgressBody: "Payment confirmation may still complete after you leave. Check your Orders before trying again.",
          stay: "Stay",
          leave: "Leave",
          reservationHeldUntil: "Item held until {{time}} \u2014 pay before then to keep this order",
          reservationLapsed: "Your hold on this item may be released \u2014 complete checkout soon",
          sellerRatingOnly: "{{rating}} seller rating",
          sellerRating_one: "{{rating}} \xB7 {{count}} review",
          sellerRating_other: "{{rating}} \xB7 {{count}} reviews",
          sellerRatingA11y_one: "Rated {{rating}} out of 5 from {{count}} review",
          sellerRatingA11y_other: "Rated {{rating}} out of 5 from {{count}} reviews",
          sellerRatingOnlyA11y: "Seller rating {{rating}} out of 5, no published review count",
          sellerReviewCount_one: "{{count}} review",
          sellerReviewCount_other: "{{count}} reviews"
        },
        offer: {
          makeOffer: "Make an offer",
          offerAmount: "Offer amount",
          submitOffer: "Submit offer",
          offerAccepted: "Offer accepted",
          offerDeclined: "Offer declined",
          offerExpired: "Offer expired"
        },
        bid: {
          placeBid: "Place bid",
          currentBid: "Current bid",
          yourBid: "Your bid",
          bidPlaced: "Bid placed",
          outbid: "You've been outbid",
          winning: "Winning"
        },
        wallet: {
          proceedsUnsettled: "{{amount}} 1ZE proceeds unsettled",
          depositPending: "{{amount}} 1ZE deposit pending",
          a11y: {
            activateEyeToReveal: "Activate the eye control to reveal your spendable balance",
            addMoneyToWallet: "Add money to your wallet",
            convert1zeToFiat: "Convert 1ZE to fiat",
            opensAddMoneyFlow: "Opens the add money flow",
            opensConvertScreen: "Opens the convert screen",
            opensExternalBrowser: "Opens in external browser",
            opensWithdrawFlow: "Opens the withdraw flow",
            pendingAttention: "Pending attention: {{deposit}} 1ZE deposit, {{unsettled}} 1ZE unsettled proceeds",
            sellerEarnings: "Seller earnings, {{available}} available, {{pending}} pending",
            togglesPrivacy: "Toggles privacy for your wallet balance",
            viewAllActivity: "View all activity",
            viewAllWalletActivity: "View all wallet activity",
            viewSafeguardingEvidence: "View safeguarding evidence",
            viewSafeguardingTerms: "View safeguarding terms",
            viewSellerEarnings: "View seller earnings and release schedule",
            withdrawFromWallet: "Withdraw from your wallet"
          },
          title: "Wallet",
          balance: "Balance",
          spendableNow: "Spendable now",
          withdraw: "Withdraw",
          withdrawAmount: "Withdrawal amount",
          withdrawSuccess: "Withdrawal requested",
          withdrawFailed: "Withdrawal failed",
          addMoney: "Add money",
          transactionHistory: "Order history",
          convert: "Convert",
          recentActivity: "Recent activity",
          seeAll: "See all",
          noBalanceYet: "No 1ZE yet",
          addMoneyToStart: "Add money to start trading Co-Own units.",
          authenticateToView: "Authenticate to view your wallet",
          showBalance: "Show balance",
          hideBalance: "Hide balance",
          balanceHidden: "Balance hidden",
          reservedForOrders: "Reserved for orders",
          redemptionPending: "Redemption pending",
          otherHolds: "Other holds",
          pendingDeposit: "Pending deposit",
          unsettledSaleProceeds: "Unsettled sale proceeds",
          withdrawable: "Withdrawable",
          sellerEarnings: "Seller earnings",
          earnings: {
            awaitingDelivery: "Awaiting delivery",
            heldUntil: "Held until {{date}}",
            releaseDue: "Release window ended \u2014 the release is being applied",
            releaseNotScheduled: "Delivery confirmed \u2014 release not yet scheduled",
            deliveryException: "Exception \u2014 funds on hold pending resolution",
            onHold: "On hold",
            exceptionHeld: "On hold \u2014 delivery exception",
            showingOfTotal: "Showing {{shown}} of {{total}}"
          },
          safeguarded: "Safeguarded",
          safeguardingPending: "Safeguarding pending",
          evidence: "Evidence",
          terms: "Terms",
          activity: "Activity",
          convertQuoteHeldFor: "quote held for {{countdown}}",
          convertQuoteExpired: "quote expired \u2014 getting a fresh rate",
          convertHeldHint: "This rate is held for {{countdown}}; the final amount is confirmed at execution and shown on your receipt.",
          convertExpiredHint: "This quote has expired \u2014 the conversion is re-quoted at the live rate on confirm.",
          convertIndicativeHint: "This quote is indicative: final amounts are confirmed at execution and shown on your receipt.",
          history: {
            errorTitle: "Couldn't load history",
            errorSubtitle: "Check your connection and try again.",
            retry: "Try Again",
            emptyTitle: "No transactions yet",
            emptySubtitle: "Your 1ZE and fiat transactions will appear here once you start trading.",
            loadMoreRetry: "Couldn't load more \xB7 Retry",
            loadMoreRetryA11y: "Retry loading more activity",
            loadingMore: "Loading more\u2026",
            rowA11y: "{{label}}, {{direction}} {{amount}}, {{time}}",
            title: "Activity",
            subtitle: "Wallet money movement",
            filterAll: "All",
            filter1ze: "1ZE",
            filterFiat: "Fiat",
            filterAllA11y: "Show all activity",
            filter1zeA11y: "Show 1ZE activity",
            filterFiatA11y: "Show fiat activity"
          },
          direction: {
            credit: "credit",
            debit: "debit"
          },
          txDetail: {
            status: {
              posted: "Posted"
            },
            date: "Date",
            type: "Type",
            asset: "Asset",
            amount: "Amount",
            balanceAfter: "Balance after",
            reference: "Reference",
            related: "Related",
            fee: "Fee",
            anchor: "Anchor value (INR)",
            rate: "Gold rate (INR/g)",
            copy: "Copy {{value}}"
          }
        },
        order: {
          title: "Order",
          orderNumber: "Order #{{number}}",
          statusPending: "Pending",
          statusProcessing: "Processing",
          statusShipped: "Shipped",
          statusDelivered: "Delivered",
          statusCancelled: "Cancelled",
          statusRefunded: "Refunded",
          payBy: "Pay by {{time}}",
          holdBuyerUntil: "Item held until {{time}} \u2014 pay before then to keep this order",
          holdBuyerLapsed: "Your hold on this item lapsed \u2014 it may open to other buyers",
          escrowTitle: "Funds held in escrow",
          escrowAwaitingDelivery: "Payment confirmed. The seller is paid once delivery is confirmed.",
          escrowSellerHoldsUntilDelivery: "You are paid after delivery is confirmed.",
          escrowConfirmToRelease: "Delivery confirmed. Confirm receipt to release the funds to the seller.",
          escrowWindowUntil: "You have until {{date}} to report a problem. After that the funds go to the seller.",
          escrowWindowClosed: "The reporting window has ended. The payment to the seller is being processed.",
          escrowHeldUnspecified: "Your payment is held until this order is resolved.",
          escrowReleasedToSeller: "The funds for this order have been released to the seller.",
          holdSellerUntil: "Held for the buyer until {{time}}",
          holdSellerLapsed: "The buyer's hold lapsed \u2014 this order may be cancelled",
          receipt: {
            nextTitle: "What happens next",
            payBy: "Pay by",
            next: {
              pay: "Complete payment to keep this order",
              dispatch: "The seller prepares and dispatches your item",
              deliver: "The carrier delivers it to your address",
              confirm_review: "You confirm receipt and can leave a review"
            }
          }
        }
      },
      orders: {
        confirmation: {
          title: "Thanks for your order!",
          orderNumber: "Order #{{id}}",
          getIt: "Get it in {{eta}}"
        }
      },
      myProfile: {
        cover: {
          uploadFailed: "Cover upload failed",
          retry: "Retry",
          cancel: "Cancel",
          revert: "Revert"
        },
        utility: {
          orders: "Orders",
          analytics: "Analytics",
          closet: "Closet",
          wallet: "Wallet",
          auctions: "Auctions",
          coOwn: "Co-own",
          sellerHub: "Seller Hub",
          itemsCount: "{{count}} items",
          assetsCount: "{{count}} assets",
          storyArchive: "Story archive"
        },
        notSignedIn: {
          subtitle: "Sign in to view your profile, listings, and wallet.",
          signIn: "Sign In"
        },
        holiday: {
          title: "Holiday mode is on",
          subtitle: "Your seller account is paused. Tap to manage.",
          back: "Back {{date}}",
          endedTitle: "Holiday mode ended",
          endedSubtitle: "Your return date passed \u2014 your shop is live and buyers can purchase as usual.",
          saveFailed: "Couldn't save that change. Your shop is unchanged.",
          sheet: {
            title: "Holiday mode",
            statusPausedUntil: "Paused until {{date}}",
            statusPaused: "Paused \u2014 no return date set",
            statusEnded: "Your return date passed \u2014 your shop is live again and buyers can purchase as usual.",
            statusLive: "Your shop is open",
            toggleLabel: "Pause my shop",
            toggleSubtitle: "Your listings are paused and your shop is hidden. Buyers can't place new orders or send offers until you resume \u2014 orders already sold are still due.",
            returnDate: "Return date",
            returnDateHint: "Your shop resumes on {{date}}.",
            returnDateEmpty: "Optional. Your shop stays paused until you turn holiday mode off.",
            messageLabel: "Message buyers see",
            messageHint: "Shown on your profile and in the purchase dock, exactly as you write it.",
            messagePlaceholder: "Back next week \u2014 orders will ship when I'm back.",
            buyersSee: "What buyers see",
            buyersLive: "This shop is open and taking orders",
            manageSettings: "All privacy settings"
          }
        },
        tabs: {
          shop: "Shop",
          looks: "Looks",
          about: "About",
          reviews: "Reviews"
        },
        listings: {
          emptyTitle: "You haven't listed any items\u2026 yet",
          emptyBody: "",
          startSelling: "Start selling",
          bringOverListings: "Bring over your existing listings",
          viewAll: "View All",
          sold: "Sold",
          manageA11y: "Manage {{title}}, {{price}}",
          tilePinned: "Pinned",
          listingsCount: "{{count}} listings",
          editOrder: "Edit",
          reorderTitle: "Arrange your shop",
          done: "Done",
          pin: "Pin to profile",
          unpin: "Unpin from profile",
          shiftLeft: "Move left",
          shiftRight: "Move right",
          featuredRank: "Pinned {{rank}}",
          featuredMaxReached: "You can pin up to 8 listings",
          pinned: "Pinned to profile",
          unpinned: "Removed from profile",
          orderSaved: "Pinned order saved",
          orderSaveFailed: "Couldn't save pinned order"
        },
        looks: {
          errorTitle: "Couldn't load your Looks",
          errorSubtitle: "Check your connection and try again.",
          tryAgain: "Try again",
          emptyTitle: "No Looks yet",
          emptySubtitle: "Create your first Look to showcase your style.",
          createLook: "Create Look"
        },
        reviews: {
          errorTitle: "Couldn't load reviews",
          errorSubtitle: "Check your connection and try again.",
          tryAgain: "Try again",
          emptyTitle: "You haven't had any reviews yet",
          emptySubtitle: "Reviews from completed orders will appear here."
        },
        about: {
          coOwnPortfolio: "CO-OWN PORTFOLIO",
          viewAll: "View all",
          unit: "unit",
          units: "units",
          website: "Website",
          shopPolicies: "Seller policies",
          payments: "Payments",
          paymentsValue: "Secure checkout with buyer protection",
          shipping: "Shipping",
          shippingSeller: "Seller {{label}}. Tracking provided on dispatch.",
          shippingDefault: "Tracking provided on dispatch.",
          returns: "Returns",
          returnsValue: "Returns accepted for items not as described.",
          additionalPolicies: "Additional policies",
          editShopDetails: "Edit shop details",
          responseRate: "Response rate",
          response: "Response",
          responseSeller: "Seller typically replies {{label}}.",
          responseDefault: "Seller aims to respond promptly.",
          noDetails: "No additional details available."
        },
        completion: {
          title: "Complete your profile",
          progress: "{{percent}}% \xB7 {{done}}/{{total}}"
        },
        growth: {
          title: "Grow on Thryftverse",
          listFirstItemTitle: "List your first item",
          listFirstItemSub: "Photograph and publish an item to start selling.",
          growAudienceTitle: "Grow your audience",
          growAudienceSub: "Share your profile and create content to attract followers."
        },
        toast: {
          coverUpdated: "Cover updated",
          coverUploadFailed: "Cover upload failed",
          avatarUpdated: "Avatar updated",
          avatarUploadFailed: "Avatar upload failed",
          portfolioLoadFailed: "Unable to load portfolio"
        },
        accessibility: {
          orders: "Orders",
          creatorAnalytics: "Creator analytics",
          closet: "Closet",
          wallet: "Wallet",
          browseAuctions: "Browse auctions",
          browseCoOwnMarket: "Browse co-own market",
          sellerHub: "Seller Hub",
          openSettings: "Open settings",
          openSettingsHint: "Opens settings",
          shareProfile: "Share profile",
          shareProfileHint: "Opens the system share sheet to share your profile",
          retryCoverUpload: "Retry cover upload",
          cancelCoverChange: "Cancel cover change",
          uploadingCover: "Uploading profile cover",
          changeCover: "Change profile cover",
          holidayMode: "Holiday mode is on \u2014 tap to manage",
          holidayEnded: "Holiday mode ended \u2014 your shop is open",
          holidayModeHint: "Opens the away-mode controls so you can resume your shop or set a return date",
          importListingsHint: "Start a catalogue import from eBay or a file",
          loadingLooks: "Loading your Looks",
          viewCoOwnPortfolio: "View Co-Own portfolio",
          viewCoOwnPortfolioHint: "Opens your Co-Own holdings hub",
          dismissCompletion: "Dismiss profile completion prompt",
          dismissGrowth: "Dismiss growth prompts",
          listFirstItemHint: "Opens the sell flow to create your first listing",
          growAudienceHint: "Opens creator analytics with audience growth tools",
          profileCoverPhoto: "Profile cover photo",
          profileCoverVideo: "Profile cover video",
          changeCoverHint: "Opens your photo library to choose a new profile cover",
          revertCover: "Revert to the previous profile cover",
          profileAvatar: "Profile photo",
          changeAvatar: "Change profile photo",
          changeAvatarHint: "Opens your photo library to choose a new profile photo",
          uploadingAvatar: "Uploading profile photo",
          storyArchive: "Story archive",
          storyArchiveHint: "Opens your saved story frames and highlights"
        },
        completionCta: {
          addName: "Add name",
          addBio: "Add bio",
          addPhoto: "Add photo",
          addCover: "Add cover",
          editProfile: "Edit profile"
        },
        share: {
          message: "Check out @{{username}} on Thryftverse! https://thryftverse.com/@{{username}}",
          title: "{{name}} on Thryftverse"
        }
      },
      galleria: {
        editorial: {
          eyebrow: "EDITORIAL"
        },
        collections: {
          eyebrow: "CURATED COLLECTIONS",
          curatedBy: "Curated by {{curator}}"
        },
        assets: {
          eyebrow: "FEATURED ASSETS",
          title: "Co-Own highlights"
        },
        editorialList: {
          eyebrow: "EDITORIAL",
          title: "Stories from the Galleria"
        },
        creativeTools: {
          eyebrow: "CREATIVE TOOLS",
          title: "Make it yours",
          posterStudio: "Poster Studio",
          posterStudioSub: "Create posters, looks & moodboard collages"
        },
        demo: {
          content: "Demo content"
        },
        offline: {
          banner: "Offline \u2014 showing cached Galleria content"
        },
        error: {
          title: "Galleria unavailable",
          retry: "Retry",
          loadFailed: "We couldn't load the Galleria. Try again."
        },
        empty: {
          title: "The Galleria is being curated",
          subtitle: "Our curators are preparing new collections and editorial pieces. Check back soon.",
          refresh: "Refresh"
        },
        accessibility: {
          loadingCollections: "Loading curated collections",
          collectionsRail: "Curated collections rail",
          openPosterStudio: "Open Poster Studio",
          posterStudioHint: "Create posters, looks, and moodboard collages",
          editorial: "Editorial: {{title}}",
          editorialHint: "Read the full story",
          collection: "Collection: {{title}}",
          collectionHint: "Opens the collection detail",
          featuredCollection: "Featured collection: {{title}}",
          asset: "{{title}}, valued at {{value}}",
          assetHint: "Opens the asset detail"
        },
        detail: {
          title: "Galleria"
        },
        editorialDetail: {
          unavailableTitle: "Story unavailable",
          unavailableSubtitle: "We couldn't load this editorial. Check your connection and try again.",
          missingTitle: "This story is no longer available",
          missingSubtitle: "It may have been removed or unpublished by our editors.",
          exploreCta: "Explore the Galleria"
        },
        collectionDetail: {
          openItemHint: "Opens the item detail",
          loadError: "We couldn't load this collection. Try again.",
          unavailableTitle: "Collection unavailable",
          notFoundTitle: "Collection not found",
          notFoundSubtitle: "This collection may have been removed.",
          backCta: "Back to Galleria",
          offlineBanner: "Offline \u2014 showing cached content",
          emptyTitle: "No pieces in this collection yet",
          emptySubtitle: "The curator hasn't added any items to this collection.",
          backHint: "Returns to the Galleria",
          itemCount_one: "{{count}} piece",
          itemCount_other: "{{count}} pieces"
        }
      },
      agentLedger: {
        header: {
          title: "Agent runs",
          subtitle: "Server-backed execution records"
        },
        status: {
          succeeded: "Succeeded",
          failed: "Failed",
          running: "Running",
          queued: "Queued",
          cancelled: "Cancelled",
          timedOut: "Timed out",
          unknown: "Unknown",
          awaitingApproval: "Awaiting approval",
          awaitingInput: "Awaiting input"
        },
        error: {
          title: "Couldn't load runs",
          retry: "Retry",
          loadFailed: "Failed to load runs"
        },
        empty: {
          title: "No agent runs yet",
          body: "When agents execute \u2014 via mentions, commands, or schedules \u2014 their runs appear here with status, token usage, and timing."
        },
        footer: {
          note: "Previously shown local activity log has been replaced with server-backed run records."
        },
        approvals: {
          title: "Pending approvals",
          approving: "Approving\u2026",
          approve: "Approve",
          approveAction: "Approve request from {{botName}}",
          rejecting: "Rejecting\u2026",
          reject: "Reject",
          rejectAction: "Reject request from {{botName}}",
          errorApproveTitle: "Could not approve",
          errorApproveMessage: "The request could not be approved.",
          errorRejectTitle: "Could not reject",
          errorRejectMessage: "The request could not be rejected.",
          status: {
            pending: "Pending",
            approved: "Approved",
            rejected: "Rejected",
            expired: "Expired",
            superseded: "Superseded"
          }
        },
        cancel: {
          cancelling: "Cancelling\u2026",
          cancel: "Cancel",
          cancelAction: "Cancel run for {{botName}}",
          confirmTitle: "Cancel agent run",
          confirmMessage: "Cancel the run for {{botName}}?",
          confirmLabel: "Cancel run",
          errorTitle: "Could not cancel",
          errorMessage: "The run could not be cancelled."
        },
        tools: {
          search: "Search: {{searchQuery}}",
          listing: "Listing: {{listingId}}",
          priceHistory: "Price history: {{searchQuery}}",
          readMessages: "Read {{count}} messages"
        },
        time: {
          justNow: "Just now",
          minutesAgo: "{{count}}m ago",
          hoursAgo: "{{count}}h ago",
          daysAgo: "{{count}}d ago"
        },
        tokens: {
          usage: "{{input}} in \xB7 {{output}} out"
        },
        trace: {
          toggle: "View run details for {{botName}}",
          loadError: "Couldn't load the run trace",
          retry: "Retry",
          empty: "No steps recorded for this run",
          approvalLine: "{{tool}} \xB7 {{status}}",
          status: {
            pending: "Pending",
            running: "Running",
            succeeded: "Succeeded",
            failed: "Failed",
            skipped: "Skipped"
          },
          step: {
            modelCall: "Model call",
            toolCall: "Tool call",
            retrieval: "Memory recall",
            guardrail: "Guardrail",
            approval: "Approval",
            retry: "Retry",
            handoff: "Handoff"
          }
        }
      },
      liveStreamViewer: {
        lotStatus: {
          comingUp: "Coming up",
          openForBidding: "Open for bidding",
          closingSoon: "Closing soon!",
          sold: "Sold for \xA3{{price}}",
          passed: "Passed (reserve not met)",
          cancelled: "Cancelled"
        },
        toast: {
          couldNotSend: "Could not send message",
          bidFailed: "Bid failed",
          bidNotAccepted: "Bid was not accepted",
          stillChecking: "Still checking \u2014 your bid may have been placed",
          purchaseComplete: "Order complete \u2014 check your messages",
          couldNotPurchase: "Could not complete order",
          followDemoUnavailable: "Follow unavailable in demo mode",
          followUnavailable: "Follow unavailable",
          unfollowed: "Unfollowed",
          following: "Following",
          followError: "Could not update follow status",
          checkoutError: "Could not start checkout. Please try again."
        },
        share: {
          message: "Watch {{sellerName}}'s live stream on Thryftverse",
          defaultSeller: "this seller"
        },
        connecting: {
          title: "Connecting\u2026",
          subtitle: ""
        },
        error: {
          title: "Couldn't connect to stream",
          subtitle: "Connection dropped.",
          reconnect: "Reconnect",
          goBack: "Go back"
        },
        removed: {
          title: "Removed from this stream",
          subtitle: "The host removed you from this live session."
        },
        ended: {
          title: "Stream Ended",
          subtitle: "Thanks for watching",
          viewers: "Viewers",
          lotsSold: "Lots Sold",
          totalSales: "Total Sales",
          done: "Done",
          watchReplay: "Watch replay"
        },
        scheduled: {
          title: "Not live yet",
          subtitle: "This show hasn't started \u2014 check back later",
          subtitleAt: "Starts {{time}}"
        },
        demo: {
          label: "DEMO",
          stream: "Demo stream"
        },
        video: {
          connecting: "Connecting to stream...",
          a11yLabel: "Live video",
          unavailable: "Video unavailable",
          waitingForHost: "Waiting for host video\u2026"
        },
        session: {
          reconnecting: "Reconnecting\u2026"
        },
        seller: {
          following: "Following",
          follow: "Follow"
        },
        live: {
          label: "LIVE"
        },
        chat: {
          seller: "Seller",
          pinned: "Pinned",
          held: "Only you can see this",
          placeholder: "Send a message\u2026",
          mutedPlaceholder: "The host muted you in this chat",
          reportHint: "Long-press to report this message",
          reportSuccess: "Report submitted. Thank you.",
          reportFailed: "Failed to submit report. Please try again."
        },
        product: {
          bids: "bids"
        },
        bid: {
          placeBid: "Bid",
          buyNow: "Buy",
          buyNowFull: "Buy Now",
          completeCheckout: "Complete checkout"
        },
        bidSheet: {
          title: "Place a bid",
          currentBid: "Current bid",
          minNextBid: "Minimum next bid",
          cancel: "Cancel",
          close: "Close",
          riskDisclosure: "Bids are binding. If you win, you must complete payment within 48 hours. Retraction is only allowed for a genuine reason.",
          paymentDeadline: "Payment due within 48 hours of auction close."
        },
        unknown: {
          title: "Bid status unknown",
          subtitle: "We couldn't confirm your bid.",
          checkResult: "Check result",
          dismiss: "Dismiss"
        },
        extension: {
          remaining: "ext {{count}}/{{max}}",
          final: "final",
          a11yRemaining: "extended {{count}} of {{max}} times",
          a11yFinal: "extension budget exhausted"
        },
        a11y: {
          leaveStream: "Leave stream",
          followSeller: "Follow seller",
          unfollowSeller: "Unfollow seller",
          shareStream: "Share stream",
          chatInput: "Chat message input",
          sendMessage: "Send message",
          likeStream: "Like this stream",
          likeStreamCount: "Like this stream \u2014 {{count}} likes",
          closeItemDetails: "Close item details",
          searchImage: "Search image for {{title}}",
          searchImageFallback: "Search image for this lot",
          searchImageHint: "Long-press to open visual search seeded with this lot's photo",
          buyNowFor: "Buy now for {{price}}",
          bidAmount: "Bid {{amount}}",
          closeBidSheet: "Close bid sheet",
          checkBidStatus: "Check bid status",
          dismissBidStatus: "Dismiss bid status notice",
          completeCheckout: "Complete checkout for your won lot",
          viewLotDetails: "View {{title}} details",
          viewLotDetailsFallback: "View lot details",
          viewLotDetailsExtended: "View {{title}} details \u2014 {{extension}}",
          closesIn: "Closes in {{time}}",
          closesInExtended: "Closes in {{time}} \u2014 {{extension}}",
          chatMessage: "{{name}}: {{message}}",
          chatMessageHeld: "{{name}}: {{message}} \u2014 held for review, only you can see it",
          pinnedMessage: "Pinned message from {{name}}: {{message}}"
        }
      },
      liveShopping: {
        live: {
          label: "LIVE",
          demo: "DEMO"
        },
        header: {
          title: "Live",
          goLive: "Go live",
          goLiveA11y: "Go live \u2014 start a live shopping stream"
        },
        sections: {
          liveNow: "Live now",
          comingUp: "Coming up",
          pastEvents: "Past Events",
          streaming: "{{count}} streaming",
          scheduled: "{{count}} scheduled",
          replay_one: "{{count}} replay",
          replay_other: "{{count}} replays"
        },
        featured: {
          currentBid: "Current bid"
        },
        card: {
          currentBid: "Current bid",
          a11yBy: "by {{name}}",
          a11yViewers: "{{count}} watching",
          a11yBid: "current bid {{price}}",
          a11yTap: "Tap to watch",
          a11yReplay: "Replay: {{summary}}"
        },
        replay: {
          justEnded: "Just ended",
          hoursAgo: "{{count}}h ago",
          daysAgo: "{{count}}d ago",
          processing: "Recording processing",
          railA11y: "Past event replays"
        },
        upcoming: {
          waiting: "waiting",
          notified: "Notified",
          notifyMe: "Notify me",
          startingSoon: "Starting soon",
          remindFailed: "Couldn't update the reminder \u2014 try again."
        },
        scheduled: {
          inMinutes: "In {{minutes}} min \xB7 {{time}}",
          inHours: "In {{hours}}h {{minutes}}m \xB7 {{time}}",
          inDays: "{{day}} \xB7 {{time}}"
        },
        noLive: {
          text: "No one is live right now"
        },
        error: {
          title: "Couldn't load live sessions",
          retry: "Retry",
          subtitle: "Check your connection and try again.",
          loadFailed: "Failed to load live sessions"
        },
        refreshFailed: {
          title: "Couldn't refresh",
          body: "Showing the latest sessions we have."
        },
        empty: {
          title: "No live sessions right now",
          subtitle: "Check back soon.",
          goToSellerHub: "Go to Seller Hub"
        }
      },
      liveReplay: {
        header: {
          title: "Replay"
        },
        error: {
          title: "Couldn't load this replay",
          subtitle: "Check your connection and try again.",
          retry: "Retry",
          goBack: "Go back"
        },
        notFound: {
          title: "Replay not found",
          subtitle: "This stream may have been removed."
        },
        notEnded: {
          title: "Not ended yet",
          subtitle: "This show hasn't started \u2014 there's no replay to watch."
        },
        stillLive: {
          title: "Still live",
          subtitle: "This stream is live right now \u2014 the replay is available after it ends.",
          watchLive: "Watch live"
        },
        processing: {
          title: "Recording is processing",
          subtitle: "Replays are usually ready shortly after a stream ends.",
          checkAgain: "Check again"
        },
        noRecording: {
          title: "No replay available",
          subtitle: "This stream wasn't recorded."
        },
        playbackError: {
          title: "Couldn't play this replay",
          subtitle: "The recording failed to load.",
          retry: "Retry"
        },
        meta: {
          justEnded: "Just ended",
          hoursAgo: "Ended {{count}}h ago",
          daysAgo: "Ended {{count}}d ago"
        },
        moreReplays: {
          title: "More replays",
          a11y: "More past streams"
        }
      },
      conversationalSearch: {
        assistant: {
          noMatch: `I couldn't pick out specific keywords from that. Try describing the item, brand, size, or price range \u2014 for example "vintage Levi's denim under \xA350".`,
          matched: 'I matched these keywords:\n{{summary}}\n\nTap "{{action}}" to see matches, or refine below.'
        },
        summary: {
          none: "No specific keywords matched"
        },
        header: {
          title: "Ask Thryftverse"
        },
        demo: {
          banner: "Keyword matching \u2014 we extract filters from your description."
        },
        offline: {
          banner: "You are offline. Reconnect to search."
        },
        empty: {
          greetingTitle: "What are you looking for today?",
          greetingSubtitle: "Describe it in your own words.",
          suggestionsLabel: "Try one of these"
        },
        matched: {
          label: "Matched keywords"
        },
        actions: {
          viewResults: "View results",
          refine: "Refine"
        },
        error: {
          retry: "Retry",
          offline: "You are offline. Reconnect to search.",
          generic: "Something went wrong. Try again."
        },
        input: {
          placeholder: "Describe what you are looking for\u2026"
        },
        browseTitle: "Search results",
        filters: {
          brand: "Brand: {{value}}",
          category: "Category: {{value}}",
          size: "Size: {{value}}",
          condition: "Condition: {{value}}",
          colour: "Colour: {{value}}",
          style: "Style: {{value}}",
          priceLabel: "Price: ",
          priceUnder: "under {{value}}",
          priceOver: "over {{value}}",
          sustainableOnly: "Sustainable only"
        },
        trust: {
          matchedKeywords: "Matched keywords: {{keywords}}",
          noMatch: "No keywords matched \u2014 showing a general response"
        },
        search: {
          browseResultsHint: "Opens the browse screen with the matched filters applied",
          refine: "Refine search: {{suggestion}}",
          refineHint: "Adds this refinement to your search",
          searchFor: "Search for {{suggestion}}",
          startQueryHint: "Starts a conversational search with this query",
          queryInput: "Search query input",
          queryInputHint: "Type a natural-language description of what you want to find",
          sendQuery: "Send search query",
          sendQueryHint: "Sends your query and starts the conversational search"
        }
      },
      aiAgent: {
        header: {
          title: "Agent Studio",
          subtitle: "Manage agents, connections, and keys"
        },
        demo: {
          banner: "Keys are validated by format only \u2014 no live request is sent to any provider."
        },
        sections: {
          yourAgents: "YOUR AGENTS",
          serverConnections: "SERVER CONNECTIONS",
          deviceLocalKeys: "DEVICE-LOCAL KEYS"
        },
        status: {
          agents: " agent(s)",
          connections: "connections",
          pendingApprovals: "{{count}} pending approval(s)",
          viewPending: "View {{count}} pending approval(s)",
          subtitleNone: "Create an agent and connect a provider to get started",
          subtitleNoAgents: "Connect a provider, then create your first agent",
          subtitleNoConnections: "Connect a provider server-side to power agent execution",
          subtitleNoHealthy: "No healthy connections \u2014 review your provider keys",
          subtitleDegraded: "{{healthy}} of {{total}} connections healthy \u2014 some providers need attention",
          subtitleReady: "Agents run on your connected server-side keys",
          resources: {
            agents: "Agents",
            connections: "Connections",
            approvals: "Approvals"
          },
          resourceFailed: "{{resource}} couldn't load.",
          resourceStale: "{{resource}} may be out of date \u2014 last refresh failed.",
          resourceRefreshing: "Refreshing {{resource}}\u2026",
          retryResource: "Retry {{resource}}"
        },
        agentStatus: {
          draft: "Draft",
          disabled: "Disabled",
          setupNeeded: "Setup needed",
          published: "Published"
        },
        serverConnections: {
          hint: "Keys verified and stored encrypted on the server. These power agent execution.",
          connectServerSide: "Connect server-side",
          connectServerSideSub: "Keys are verified and stored encrypted on the server.",
          empty: "No server connections yet. Connect a provider to power your agents.",
          loadFailed: "Connections couldn't load."
        },
        deviceLocal: {
          note: "Discovery only \u2014 not used for execution",
          expandedNote: "Device-local keys are used for model discovery only. Server connections power agent execution."
        },
        agents: {
          empty: "No agents yet. Create one to give it a specialty, boundaries, and context.",
          loadFailed: "Your agents couldn't load.",
          retry: "Retry",
          viewLabel: "View {{name}} \u2014 {{status}}",
          create: "Create agent",
          pauseAll: "Pause all agents",
          noSessionsRunning: "No agent sessions running",
          sessionsRunning: "{{count}} agent session(s) running",
          activity: "Agent activity",
          activitySub: "Server record of agent runs and approvals"
        },
        connect: {
          cancel: "Cancel",
          verifySave: "Verify & save",
          verifying: "Verifying\u2026",
          apiKey: "API key",
          labelOptional: "Label (optional)",
          baseUrl: "Base URL (optional, custom providers)"
        },
        confirm: {
          title: "Remove this connection?",
          body: "Agents using this connection will no longer be able to run until you connect a replacement.",
          cancel: "Cancel",
          remove: "Remove",
          removing: "Removing\u2026"
        },
        connection: {
          reverify: "Reverify",
          verifying: "Verifying\u2026",
          remove: "Remove",
          removing: "Removing\u2026",
          retry: "Retry",
          verified: "Verified {{time}}",
          notVerified: "Not yet verified",
          modelsCount: "{{count}} model(s)",
          more: "more"
        },
        health: {
          healthy: "Healthy",
          failed: "Failed",
          revoked: "Revoked",
          expired: "Expired",
          degraded: "Degraded",
          unverified: "Unverified"
        },
        providerStatus: {
          comingSoon: "Coming soon",
          connected: "Connected",
          invalid: "Invalid",
          notConnected: "Not connected"
        },
        provider: {
          soon: "Soon",
          comingSoon: "Coming soon \u2014 not yet available on this deployment.",
          modelsAvailable: "{{count}} model(s) available",
          discoveringModels: "Discovering models\u2026",
          storedLocally: "Stored locally \xB7 {{storage}}",
          secureStorage: "Secure storage",
          deviceStorage: "Device storage",
          disconnect: "Disconnect",
          replaceKey: "Replace key",
          noKeySaved: "No key saved. Connect to use {{name}} models.",
          connect: "Connect",
          availableModels: "Available models",
          discoveringFrom: "Discovering models from {{name}}\u2026",
          noModelsReturned: "No models returned by {{name}}.",
          modelsAfterConnect: "Models are discovered from {{name}} after you connect.",
          testing: "Testing\u2026",
          testSave: "Test & save"
        },
        toast: {
          connectionSaved: "Connection verified and saved.",
          verifyFailed: "Could not verify the key. Check the key and try again.",
          reverified: "Connection re-verified.",
          reverifyFailed: "Re-verification failed.",
          removedWithAgents: "Removed. {{count}} agent(s) updated.",
          connectionRemoved: "Connection removed.",
          removeFailed: "Could not remove connection."
        },
        help: {
          title: "What agents can and cannot do",
          body: "Agents draft replies and summarise conversations using the provider keys you connect. They cannot access your wallet, make payments, or act outside the permissions you grant. Server-side keys are stored encrypted on the server; device-local keys never leave this device. Each agent action is logged in the activity ledger for transparency."
        }
      },
      algorithm: {
        header: {
          title: "Your topics",
          subtitle: "Shape what you see"
        },
        demo: {
          banner: "Demo mode \u2014 data is illustrative."
        },
        offline: {
          banner: "You are offline. Showing the last saved profile."
        },
        empty: {
          title: "No topics yet",
          subtitle: "Your feed is based on general popularity. Add a topic to start shaping it."
        },
        topics: {
          title: "Your topics",
          locked: "From your history",
          moreOfThis: "More of this",
          lessOfThis: "Less of this",
          weightUsual: "Usual",
          removeTopic: "Remove topic",
          dismissSheet: "Dismiss topic controls",
          lockHint: "Kept for trust. You can pause its influence on your feed."
        },
        addTopic: {
          placeholder: "Add a topic",
          addBtn: "Add",
          hint: "Adds a topic that shapes what you discover"
        },
        error: {
          title: "Couldn't load your topics",
          subtitle: "Check your connection and try again.",
          retry: "Retry",
          mutationFailed: "Couldn't save that change. Try again.",
          dismiss: "Dismiss"
        },
        suggested: {
          vintageDenim: "Vintage denim",
          sneakers: "Sneakers",
          streetwear: "Streetwear",
          minimalist: "Minimalist style",
          tailoring: "Tailored outerwear",
          watches: "Vintage watches",
          workwear: "Workwear",
          leather: "Leather goods",
          knitwear: "Knitwear",
          archive: "Archive fashion",
          knitVests: "Knit vests",
          sustainability: "Sustainability"
        },
        explanation: {
          demo: "Demo mode \u2014 illustrative data",
          loading: "Loading explanation\u2026",
          errorTitle: "Couldn't load this explanation",
          errorSubtitle: "We couldn't determine why this item appeared. Try again.",
          appeared: "Appeared in your feed",
          reasons: "REASONS",
          seeMore: "See more like this",
          seeMoreHint: "Signals that you want to see more items like this",
          showLess: "Show less like this",
          showLessHint: "Signals that you want to see fewer items like this",
          removeTopic: "Remove this topic",
          removeTopicA11y: "Remove {{topic}}",
          removeTopicHint: "Removes the top matching topic from your algorithm profile",
          confidenceStrong: "Strong match",
          confidenceModerate: "Moderate match",
          confidenceExploratory: "Exploratory",
          sourceExplicit: "Explicit source",
          sourceImplicit: "Implicit source",
          sourceInferred: "Inferred source",
          reasonA11y: "{{topic}}, {{source}}",
          title: "Why you're seeing this",
          topicFallback: "this topic"
        }
      },
      aiListing: {
        header: {
          title: "Quick list",
          subtitle: "Snap photos \xB7 review \xB7 publish"
        },
        fields: {
          title: "Title",
          description: "Description",
          category: "Category",
          brand: "Brand",
          condition: "Condition",
          size: "Size",
          price: "Price (GBP)",
          tags: "Tags",
          materialComposition: "Material composition",
          weight: "Weight (kg)"
        },
        placeholders: {
          title: "e.g. Vintage Levi's 501 Denim Jacket",
          description: "Describe your item\u2026",
          selectCategory: "Select category",
          brand: "Brand",
          selectCondition: "Select condition",
          size: "e.g. M, UK 8",
          price: "0.00",
          addTag: "Add tag",
          material: "e.g. cotton, polyester, wool...",
          weight: "e.g. 0.45"
        },
        impact: {
          helper: "Used to calculate real environmental impact. Optional but recommended."
        },
        preview: {
          label: "Preview",
          completeness: "Completeness"
        },
        photo: {
          cover: "Cover",
          enhance: "Enhance",
          camera: "Camera",
          library: "Library"
        },
        suggestion: {
          use: "Use",
          suggested: "Suggested"
        },
        picker: {
          selectCategory: "Select category",
          selectCondition: "Select condition"
        },
        empty: {
          title: "Snap to list",
          body: "Add photos above and we'll suggest a title, description, category and price range. Review and edit everything before publishing."
        },
        error: {
          retry: "Retry"
        },
        toast: {
          photoEnhanced: "Photo enhanced",
          photoAccessTitle: "Photo access needed",
          photoAccessBody: "Photo access is required to add listing photos.",
          pickFailedTitle: "Pick failed",
          pickFailedBody: "Could not pick photos. Try again.",
          cameraAccessTitle: "Camera access needed",
          cameraAccessBody: "Camera access is required to take listing photos.",
          captureFailedTitle: "Capture failed",
          captureFailedBody: "Could not take a photo. Try again.",
          smartSellSavedPreviewTitle: "Smart Sell saved (preview)",
          smartSellSavedPreviewBody: "Your settings will be activated when Smart Sell is fully available."
        },
        publish: {
          publishing: "Publishing\u2026",
          reviewPublish: "Review & publish",
          signInToPublish: "Sign in to publish a listing.",
          offline: "You appear to be offline. Check your connection and try again.",
          missingFields: "Add at least one photo, a title and a price before publishing.",
          missingCover: "A verified cover image is required before publishing.",
          failed: "Failed to publish. Try again."
        },
        accessibility: {
          selectCategory: "Select category",
          opensCategoryPicker: "Opens category picker",
          selectCondition: "Select condition",
          opensConditionPicker: "Opens condition picker",
          removeTag: "Remove tag {{tag}}",
          removeTagHint: "Remove the tag {{tag}} from this listing",
          addTag: "Add tag",
          addTagHint: "Add this tag to the listing",
          publishListing: "Publish listing",
          publishListingHint: "Submit your listing for publishing",
          acceptSuggestion: "Accept suggestion: {{text}}",
          acceptSuggestionHint: "Apply this suggestion to the field",
          dismissSuggestion: "Dismiss suggestion",
          dismissSuggestionHint: "Hide this suggestion without applying it",
          removePhoto: "Remove photo",
          removePhotoHint: "Remove this photo from the listing",
          enhancePhoto: "Enhance photo",
          enhancePhotoHint: "Opens photo enhancement to improve this listing image",
          takePhotoWithCamera: "Take a photo with the camera",
          takePhotoWithCameraHint: "Open camera to capture a photo",
          pickPhotosFromGallery: "Pick photos from gallery",
          pickPhotosFromGalleryHint: "Open gallery to select photos",
          loadingSuggestions: "Loading suggestions",
          loadingSuggestionsHint: "Suggestions are being generated",
          dismissError: "Dismiss error",
          dismissErrorHint: "Dismiss this error message",
          retryHint: "Retry the failed action",
          selectOption: "Select {{option}}",
          chooseOption: "Choose {{option}} as the selected option"
        }
      },
      report: {
        header: {
          title: "Report",
          reportAccount: "Report account",
          reportContent: "Report content",
          reportGroup: "Report group",
          reportListing: "Report listing",
          reportMessage: "Report message",
          subtitle: "Reports are confidential"
        },
        received: {
          title: "Report received",
          body: "We'll review and let you know the outcome.",
          reportId: "Report #{{reportId}}",
          receivedAt: "Received at {{time}}",
          referenceNote: "Reference this number in future support contact.",
          blockUser: "Block this user",
          blockedNote: "This account is blocked and cannot contact you.",
          done: "Done"
        },
        unavailable: {
          title: "Report target unavailable",
          body: "This report was opened without a valid reference. Nothing has been submitted.",
          goBack: "Go back"
        },
        submit: {
          label: "Send report"
        },
        intro: {
          title: "What happened?",
          body: "Choose the reason that best describes the issue. Do not include passwords, payment details or other sensitive information."
        },
        details: {
          label: "Additional details (optional)",
          placeholder: "Describe what happened",
          characterCount: "{{current}}/{{max}}"
        },
        evidence: {
          label: "Evidence photos (optional)",
          camera: "Camera",
          gallery: "Gallery",
          count: "{{count}}/3 photos"
        },
        accessibility: {
          blockUser: "Block this user",
          detailsInput: "Additional report details",
          evidencePhoto: "Evidence photo {{index}}",
          removeEvidencePhoto: "Remove evidence photo {{index}}",
          takeEvidenceCamera: "Take evidence photo with camera",
          chooseEvidenceGallery: "Choose evidence photos from gallery"
        },
        reasons: {
          spam: "Spam",
          spamDesc: "Unwanted promotion, scams or repetitive messages",
          harassment: "Harassment",
          harassmentDesc: "Threatening, abusive or targeted unwanted contact",
          hateSpeech: "Hate speech",
          hateSpeechDesc: "Slurs, dehumanizing language, or attacks on protected groups",
          counterfeit: "Fake item",
          counterfeitDesc: "Counterfeit goods or misleading authenticity claims",
          prohibited: "Prohibited item",
          prohibitedDesc: "Weapons, drugs, wildlife, or other prohibited categories",
          offPlatform: "Off-platform request",
          offPlatformDesc: "Asked to transact outside Thryftverse, against policy",
          scam: "Scam or fraud",
          scamDesc: "Attempted financial fraud, phishing, or impersonation",
          misinformation: "Misleading content",
          misinformationDesc: "False or misleading claims about an item",
          privacy: "Privacy violation",
          privacyDesc: "Shared private information without consent",
          impersonation: "Impersonation",
          impersonationDesc: "Pretending to be someone else",
          minorSafety: "Minor safety",
          minorSafetyDesc: "Content or behavior endangering minors",
          other: "Something else",
          otherDesc: "Tell the moderation team what happened"
        },
        toast: {
          attachUpTo3: "Attach up to 3 photos.",
          offline: "You appear to be offline. Check your connection and try again.",
          allowPhotoAccess: "Allow photo access to upload evidence.",
          allowCameraAccess: "Allow camera access to take evidence photos.",
          photosAttached: "{{count}} photo(s) attached.",
          uploadFailed: "Unable to upload photo(s). Try again.",
          singleUploadFailed: "Unable to upload photo. Try again.",
          photoAttached: "Photo attached.",
          reportFailed: "The report could not be sent. Check your connection and try again.",
          accountBlocked: "Account blocked",
          blockFailed: "Could not block this account. Try again."
        }
      },
      appeal: {
        header: {
          title: "Appeal decision"
        },
        loading: {
          title: "Loading decision",
          subtitle: "One moment while we retrieve the details."
        },
        error: {
          title: "Couldn't load decision",
          subtitle: "We could not retrieve the decision details. Tap below to try again.",
          tryAgain: "Try again",
          goBack: "Go back"
        },
        windowClosed: {
          title: "Appeal window closed",
          body: "Decisions can be appealed within 6 months. This decision was communicated on {{date}}.",
          goBack: "Go back"
        },
        offline: {
          title: "You are offline",
          subtitle: "Check your connection and try again.",
          tryAgain: "Try again",
          goBack: "Go back"
        },
        submitted: {
          title: "Appeal submitted",
          body: "We'll review and let you know the outcome.",
          appealId: "Appeal #{{appealId}}",
          submittedAt: "Submitted at {{time}}",
          referenceNote: "Reference this number in future support contact.",
          done: "Done"
        },
        duration: {
          permanent: "Permanent",
          until: "Until {{date}}"
        },
        decision: {
          noViolation: "No violation",
          restrict: "Content restricted",
          escalate: "Escalated",
          emergencyHold: "Emergency hold"
        },
        grounds: {
          label: "Why do you think this decision was wrong?",
          placeholder: "Explain why the decision should be reconsidered",
          characterCount: "{{current}}/{{max}}"
        },
        evidence: {
          label: "Evidence photos (optional)",
          camera: "Camera",
          gallery: "Gallery",
          count: "{{count}}/3 photos"
        },
        accessibility: {
          groundsInput: "Grounds for appeal",
          evidencePhoto: "Evidence photo {{index}}",
          removeEvidencePhoto: "Remove evidence photo {{index}}",
          takeEvidenceCamera: "Take evidence photo with camera",
          chooseEvidenceGallery: "Choose evidence photos from gallery"
        },
        submit: {
          label: "Submit appeal"
        },
        toast: {
          attachUpTo3: "Attach up to 3 photos.",
          offline: "You appear to be offline. Check your connection and try again.",
          allowPhotoAccess: "Allow photo access to upload evidence.",
          allowCameraAccess: "Allow camera access to take evidence photos.",
          photosAttached: "{{count}} photo(s) attached.",
          uploadFailed: "Unable to upload photo(s). Try again.",
          singleUploadFailed: "Unable to upload photo. Try again.",
          photoAttached: "Photo attached.",
          appealFailed: "The appeal could not be submitted. Check your connection and try again."
        }
      },
      coOwn: {
        tradeComposer: {
          riskDisclosure: "Fractional ownership is irrevocable. Shares are subject to corporate actions and market volatility. Past performance does not guarantee future returns. You may lose some or all of your investment.",
          noGuarantee: "No guaranteed returns",
          irrevocable: "Irrevocable commitment"
        },
        detail: {
          issuerTrust: "Issuer",
          issuerProfileHint: "Opens this issuer's profile",
          sharePrice: "Share price",
          totalValue: "Total asset value",
          ownershipPercent: "Your ownership",
          distributions: "Distributions"
        },
        hub: {
          sortMovers: "24h move",
          buyoutAttention: "Buyout offer \u2014 review",
          dayMoveA11y: "{{move}} in 24 hours"
        },
        orderBook: {
          yourLevelA11y: "includes your resting order"
        },
        ownership: {
          voteWeight: "Voting power: {{units}}"
        }
      },
      stateCopy: {
        variants: {
          loading: {
            headline: "Loading",
            body: "One moment while this loads."
          },
          empty: {
            headline: "Nothing here yet",
            body: "Content will appear here once it is available."
          },
          error: {
            headline: "Could not load this",
            body: "Check your connection and try again."
          },
          offline: {
            headline: "You are offline",
            body: "Reconnect to load the latest content."
          },
          unavailable: {
            headline: "Not available",
            body: "This is not available right now."
          },
          partial: {
            headline: "Some items did not load",
            body: "You can still browse what loaded."
          },
          conflict: {
            headline: "This changed",
            body: "This was updated elsewhere."
          },
          stale: {
            headline: "Data stale",
            body: "Showing the last reliable data. Reconnecting\u2026",
            bodyWithData: "Last reliable data: {{timestamp}}. Reconnecting\u2026"
          },
          halted: {
            headline: "Trading halted",
            body: "Trading is temporarily suspended.",
            bodyWithReason: "Trading halted: {{reason}}"
          },
          restricted: {
            headline: "Not eligible in your region",
            body: "This instrument is not available for trading in your jurisdiction."
          },
          thin: {
            headline: "Thin market",
            body: "No active orders on one side. Use limit orders or request a quote."
          }
        },
        conversations: {
          loading: "Loading your conversations",
          empty: "No conversations yet. Start chatting from a listing or profile.",
          emptyFiltered: "No conversations match your search. Try a different name.",
          error: "Couldn't load your conversations. Check your connection and try again.",
          errorRecovery: "Check your connection and try again.",
          offline: "You're offline. Your conversations will sync when you reconnect.",
          stale: "Showing older conversations. Refresh to see the latest.",
          permissionDenied: "Allow notification access to see new message alerts."
        },
        messages: {
          loading: "Loading messages",
          empty: "No messages yet. Say hello to get the conversation started.",
          error: "Couldn't load messages. Pull down to refresh.",
          errorRecovery: "Pull down to refresh.",
          offline: "You're offline. Your messages will send when you reconnect.",
          stale: "Some messages may be missing. Pull down to refresh."
        },
        listings: {
          loading: "Finding listings",
          empty: "No listings found. Try adjusting your filters or search.",
          emptyFiltered: "No listings match your filters. Try widening your search.",
          error: "Couldn't load listings. Check your connection and try again.",
          errorRecovery: "Check your connection and try again.",
          offline: "You're offline. Showing cached listings from your last visit.",
          stale: "These listings may be outdated. Refresh to see the latest."
        },
        inventory: {
          loading: "Loading your inventory",
          empty: "No listings in your store yet. Tap the camera button to add your first item.",
          emptyFiltered: "No listings match this filter. Try a different status.",
          error: "Couldn't load your inventory. Check your connection and try again.",
          errorRecovery: "Check your connection and try again.",
          offline: "You're offline. Your inventory will sync when you reconnect.",
          stale: "Your inventory may be outdated. Refresh to see the latest."
        },
        orders: {
          loading: "Loading your orders",
          empty: "No orders yet. When you buy or sell, orders appear here with tracking.",
          emptyFiltered: "No orders match this filter. Try a different status.",
          error: "Couldn't load your orders. Check your connection and try again.",
          errorRecovery: "Check your connection and try again.",
          offline: "You're offline. Your orders will sync when you reconnect.",
          stale: "Order statuses may be outdated. Refresh to see the latest."
        },
        analytics: {
          loading: "Loading your analytics",
          empty: "No data yet. Your analytics will appear here once you have sales activity.",
          emptyFiltered: "No data for this period. Try a different date range.",
          error: "Analytics are temporarily unavailable. Your data is safe.",
          errorRecovery: "Try again to see your performance.",
          offline: "You're offline. Analytics need a connection to load.",
          stale: "These metrics may be outdated. Refresh to see the latest."
        },
        wallet: {
          loading: "Loading your wallet",
          empty: "No transactions yet. Your earnings and payouts will appear here.",
          emptyFiltered: "No transactions match this filter. Try a different type.",
          error: "Couldn't load your wallet. Check your connection and try again.",
          errorRecovery: "Check your connection and try again.",
          offline: "You're offline. Your balance will sync when you reconnect.",
          stale: "Your balance may be outdated. Refresh to see the latest."
        },
        search: {
          loading: "Searching",
          empty: "No results found. Try different keywords or browse categories.",
          emptyFiltered: "No results match your filters. Try clearing them.",
          error: "Search isn't working right now. Try again or browse categories.",
          errorRecovery: "Try again or browse categories.",
          offline: "You're offline. Search needs a connection to find listings.",
          stale: "These results may be outdated. Search again to refresh."
        },
        sellerHub: {
          loading: "Loading your dashboard",
          empty: "No listings yet. List your first item to see your dashboard.",
          emptyFiltered: "No data for this view. Try a different time range.",
          error: "Couldn't load your dashboard. Check your connection and try again.",
          errorRecovery: "Check your connection and try again.",
          offline: "You're offline. Your dashboard will sync when you reconnect.",
          stale: "Your dashboard may be outdated. Refresh to see the latest."
        },
        profile: {
          loading: "Loading profile",
          empty: "No listings yet. This user hasn't listed any items.",
          emptyFiltered: "No listings match this filter. Try a different category.",
          error: "Couldn't load this profile. Check your connection and try again.",
          errorRecovery: "Check your connection and try again.",
          offline: "You're offline. This profile will load when you reconnect.",
          stale: "This profile may be outdated. Refresh to see the latest."
        },
        actions: {
          goBack: "Go back",
          tryAgain: "Try again",
          refresh: "Refresh",
          browseListings: "Browse listings",
          addListing: "Add a listing",
          clearFilters: "Clear filters"
        }
      },
      creator: {
        effects: {
          title: "Effects",
          closeHint: "Closes the effects panel",
          done: "Done",
          doneHint: "Close effects panel",
          styleEntry: "Style effects",
          styleEntryHint: "Browse photo effects",
          rail: "Filter presets",
          railHint: "Swipe horizontally to browse filters. Press and hold to compare with original.",
          intensity: "Filter intensity",
          intensityHint: "Adjusts the filter strength",
          none: "No filter",
          noneHint: "Removes any applied filter",
          thumbLabel: "{{name}} filter preview",
          thumbHint: "Applies the {{name}} filter to your photo",
          auto: "Auto",
          applied: "Applied",
          autoLabel: "Auto color correction",
          autoRemoveHint: "Remove auto color correction",
          autoApplyHint: "Apply one-tap color correction",
          empty: "Select a photo"
        },
        adjust: {
          exposure: "Exposure",
          contrast: "Contrast",
          saturation: "Saturation",
          temperature: "Temperature",
          tint: "Tint",
          fade: "Fade",
          vignette: "Vignette",
          reset: "Reset",
          resetControl: "Reset adjustments",
          resetControlHint: "Restores every adjustment to its default value",
          sliderHint: "Adjusts {{label}}"
        },
        background: {
          none: "None",
          ink: "Ink",
          graphite: "Graphite",
          slate: "Slate",
          stone: "Stone",
          bone: "Bone",
          paper: "Paper",
          forest: "Forest",
          moss: "Moss",
          wine: "Wine",
          plum: "Plum",
          inkWash: "Ink wash",
          boneWash: "Bone wash",
          forestWash: "Forest wash",
          wineWash: "Wine wash"
        },
        composer: {
          closeEditor: "Close editor",
          closeEditorHint: "Close and save draft",
          next: "Next",
          nextHint: "Review and publish",
          undo: "Undo",
          undoNamed: "Undo {{label}}",
          undoHint: "Undo last edit",
          redo: "Redo",
          redoNamed: "Redo {{label}}",
          redoHint: "Redo last edit",
          saveDraft: "Save draft",
          saveDraftHint: "Saves a draft of this composition on this device",
          autosaved: "Autosaved",
          autosavedHint: "Your changes were just saved on this device",
          muteAudio: "Mute audio",
          unmuteAudio: "Unmute audio",
          audioMuteHint: "Toggles sound on this composition",
          moreOptions: "More options",
          moreOptionsHint: "Open more options",
          deselectHint: "Deselect object",
          selectAll: "Select all",
          selectAllHint: "Select all objects",
          selectedCount: "{{count}} selected",
          exitMultiSelectHint: "Exit multi-select",
          instantCut: "Instant Cut",
          instantCutHint: "Auto-compose and publish instantly",
          frameLabel: "Frame {{index}}",
          frameHint: "Switches to this frame. Long press for frame options.",
          addFrame: "Add frame",
          addFrameHint: "Adds a new frame to the story",
          shareStory: "Share story",
          shareStoryHint: "Opens publish sheet to share your story",
          previewPost: "Preview",
          previewPostHint: "Full-screen preview of this post",
          previewPreparing: "Preparing preview\u2026",
          previewError: "Couldn't render preview",
          closePreview: "Close preview",
          goBack: "Go back",
          goBackHint: "Returns to the editor",
          emptyPreview: "Add content to see a preview.",
          publish: "Publish",
          publishHint: "Opens the publish flow",
          sendTo: "Send",
          sendToHint: "Opens the share sheet",
          offlinePreview: "Offline \u2014 preview only, publish when connected.",
          timelineToolbar: "Timeline tools",
          toolRail: "Editing tools",
          toolRailHint: "Editing tools on the right edge of the canvas",
          timelinePlay: "Play",
          timelinePause: "Pause",
          playbackHint: "Plays or pauses the timeline",
          collapseTimelineHint: "Collapses the timeline and returns to canvas tools",
          trimClip: "Trim clip",
          splitClip: "Split",
          duplicateClip: "Duplicate",
          replaceClip: "Replace",
          lockClip: "Lock",
          unlockClip: "Unlock",
          deleteClip: "Delete",
          speed: "Speed",
          volume: "Volume",
          speedCurve: "Variable speed curve",
          speedCurveHint: "Opens the speed ramp editor for this clip",
          toolHint: "Activates this timeline tool",
          sliderHint: "Drag to adjust the value",
          addFirstClip: "Add your first clip",
          add: "Add",
          addMedia: "Add media",
          addMediaHint: "Opens the library to add your first clip",
          addMediaSubtitle: "Add clips or capture video to start editing",
          loading: "Loading\u2026",
          draftErrorTitle: "Couldn't load draft",
          draftRetry: "Retry loading draft",
          draftRetryHint: "Reloads the draft",
          closeTools: "Close tools",
          closeToolsHint: "Closes the tools overflow",
          overflowAdvanced: "Advanced editing",
          overflowAccessibility: "Accessibility",
          overflowProject: "Project",
          movePrecisely: "Move precisely",
          arrangePrecisely: "Arrange precisely",
          resizeRotate: "Resize & rotate",
          helpShortcuts: "Help & shortcuts",
          clipLabel: "Clip, {{time}}",
          selectClipHint: "Selects this clip",
          clipLocked: "Clip locked",
          clipLockedHint: "Indicates the clip cannot be edited",
          speedLabel: "Speed {{speed}}x",
          speedHint: "Shows the clip's playback speed",
          reversedLabel: "Reversed playback",
          reversedHint: "Indicates the clip plays in reverse",
          freezeLabel: "Freeze frame",
          freezeHint: "Indicates the clip has a freeze frame",
          mutedLabel: "Audio muted",
          mutedHint: "Indicates the clip's audio is muted",
          volumeLabel: "Volume {{pct}} percent",
          volumeHint: "Shows the clip's audio volume",
          slipLabel: "Slip clip source window",
          slipHint: "Drag left or right to change which part of the source media plays",
          trimStartLabel: "Trim start",
          trimStartHint: "Drag to change the clip start",
          trimEndLabel: "Trim end",
          trimEndHint: "Drag to change the clip end",
          playhead: "Playhead",
          playheadHint: "Drag to scrub the timeline",
          timelineRuler: "Timeline ruler \u2014 drag to scrub",
          timelineRulerHint: "Drag to move the playhead",
          timelineRulerValue: "Drag horizontally to move the playhead",
          timelineClipTrack: "Timeline clip track",
          timelineClipTrackHint: "Contains the video clips",
          transitionSet: "Transition {{preset}}, tap to change",
          addTransition: "Add transition between clips",
          transitionHint: "Opens the transition picker for this clip boundary",
          overlayTrack: "Overlay track",
          overlayTrackHint: "Timeline row for overlay items",
          overlayBarLabel: "{{type}} overlay: {{label}}",
          overlayBarHint: "Tap to select; drag to reposition",
          waveformTrack: "Audio waveform track",
          waveformExtracting: "Audio waveform track, extracting waveform",
          waveformError: "Audio waveform track, couldn't load waveform",
          waveformEmpty: "Audio waveform track, no audio waveform",
          waveformHint: "Displays the audio waveform for the clip",
          waveformErrorText: "Couldn't load waveform",
          waveformRetry: "Retry waveform extraction",
          waveformRetryHint: "Retries loading the waveform"
        },
        drawing: {
          finishingStroke: "Finishing drawing\u2026",
          finishStrokeFirst: "Finish your stroke first",
          snapshotFailed: "Couldn\u2019t finish drawing. Try again",
          retrySnapshotHint: "Tries the drawing action again after the stroke finishes",
          saving: "Saving drawing\u2026",
          saved: "Saved on this device",
          saveFailed: "Last drawing save failed",
          discardFailed: "Last discard save failed",
          retrySave: "Retry save",
          retrySaveHint: "Retries saving the drawing on this device",
          changed: "This frame changed. Close and reopen drawing to continue.",
          done: "Done",
          doneHint: "Keeps the drawing in your composition and exits",
          canvasUnavailable: "Your canvas is unavailable. Close and reopen drawing.",
          close: "Close drawing",
          closeHint: "Returns to the composition",
          unavailable: "Drawing unavailable",
          retry: "Try again",
          retryHint: "Loads the drawing engine again",
          preparing: "Preparing canvas",
          hiddenPreview: "Hidden preview",
          hiddenPreviewHint: "This layer is shown for editing but is not visible in the composition at this frame.",
          discardTitle: "Discard drawing changes?",
          discardMessage: "Changes since opening drawing will be lost.",
          discard: "Discard"
        },
        crop: {
          done: "Done",
          reset: "Reset",
          close: "Close",
          straighten: "Straighten",
          rotate: "Rotate",
          flipHorizontal: "Flip horizontally",
          flipVertical: "Flip vertically",
          focalPoint: "Focal point",
          processing: "Processing",
          loadError: "Couldn't load this image.",
          retry: "Try again"
        },
        publish: {
          closeShare: "Close share",
          closeShareHint: "Returns to the editor without publishing",
          savingDraft: "Saving draft\u2026",
          sharing: "Publishing\u2026",
          waitingForConnection: "Waiting for a connection",
          takingLonger: "This is taking longer than expected",
          confirming: "Confirming your post\u2026",
          uploadingPct: "Uploading {{pct}}%",
          etaFewSeconds: "Almost done",
          etaSeconds: "About {{seconds}} seconds left",
          etaMinutes: "About {{minutes}} minutes left",
          cancelUpload: "Cancel upload",
          cancelUploadHint: "Stops the upload and returns to review",
          errorTitle: "Couldn't publish",
          genericError: "Something went wrong.",
          retryPublish: "Retry publishing",
          retryPublishHint: "Sends this post to the server again",
          saveAsDraft: "Save as draft",
          saveAsDraftHint: "Keeps your work in the studio so you can publish it later",
          sharedTitle: "Published",
          doneHint: "Closes this sheet and returns to the studio",
          viewPost: "View your post",
          viewPostHint: "Opens the post you just published",
          view: "View",
          sharePost: "Share this post",
          sharePostHint: "Opens the system share options",
          resultUnknown: "We can't confirm this post yet",
          unknownBody: "The upload finished, but the server hasn't confirmed this post yet. Check before you publish again.",
          checkPublication: "Check publication",
          checkSchedule: "Check schedule",
          checking: "Checking\u2026",
          checkServerHint: "Asks the server what happened to this post",
          conflictTitle: "This post changed on another device",
          conflictFallback: "A newer version of this post was saved somewhere else.",
          reloadFromServer: "Reload the saved version",
          reloadFromServerHint: "Discards this copy and loads the version the server has",
          reload: "Reload",
          duplicateAsDraft: "Keep this version as a new draft",
          duplicateAsDraftHint: "Publishes nothing and saves this version as a separate draft",
          duplicate: "Keep as new",
          scheduleFailedTitle: "Couldn't schedule this post",
          scheduleFailedBody: "Nothing was published. The schedule couldn't be created, so this post is still a draft.",
          retryScheduling: "Retry scheduling",
          retrySchedulingHint: "Tries to create the schedule again",
          retrySchedule: "Retry schedule",
          publishNowInstead: "Publish now instead of scheduling",
          publishNowInsteadHint: "Publishes immediately rather than creating a schedule",
          publishNow: "Publish now",
          backToPublish: "Back to the publish step",
          backToPublishHint: "Returns to review without scheduling",
          scheduledTitle: "Scheduled",
          lookWillGoLive: "Your Look is scheduled for",
          storyWillGoLive: "Your story is scheduled for",
          lookIsScheduled: "Your Look is scheduled and will go live at the time you chose.",
          storyIsScheduled: "Your story is scheduled and will go live at the time you chose.",
          newPost: "New post",
          createNewPost: "Start a new post",
          createNewPostHint: "Closes this sheet and opens the studio for a new post",
          backToStudio: "Back to the studio",
          backToStudioHint: "Closes this sheet and returns to the studio",
          lookIdLabel: "Look ID:",
          lookShareFallback: "I published a new Look on Thryftverse",
          lookShareTitle: "A Look from Thryftverse",
          veto: {
            uploadsInFlight: "An upload is still in progress. Wait for it to finish, then try again.",
            uploadsUnresolved: "An earlier upload needs attention. Resume or remove it, then try again.",
            toolBusy: "Finish the current edit, then try again.",
            invalidDuration: "A clip is outside the allowed length. Adjust the timeline, then try again."
          },
          review: {
            captionErrorRequired: "Add a caption before publishing this Look.",
            captionOptional: "Caption",
            captionRequired: "Caption required",
            captionPlaceholder: "Add a caption\u2026",
            captionA11yOptional: "Caption, optional",
            captionA11yRequired: "Caption, required",
            captionLimitHint: "Up to 2,200 characters",
            captionCountHint: "Captions can be up to 2,200 characters",
            captionCountLabel: "{{count}} of 2,200 characters used",
            previewPage: "Page {{index}} of {{count}}",
            previewComposition: "Look preview",
            previewOpenHint: "Opens the full preview of this Look",
            coverPage: "Page {{index}} of {{count}} is the cover",
            usePageAsCover: "Use page {{index}} as the cover",
            setAsCoverHint: "Opens this Look on this page",
            audienceLabel: "Who can see this Look",
            audienceHint: "Choose whether this Look is public or private",
            audiencePublic: "Public",
            audiencePrivate: "Private",
            audienceOptionHint: "Changes who can see this Look",
            audiencePublicHint: "Anyone can see this Look once it\u2019s published.",
            audiencePrivateHint: "Only you can see this Look.",
            allowReplies: "Allow replies",
            allowRepliesHint: "People can reply to this Look.",
            allowReactions: "Allow reactions",
            allowReactionsHint: "People can react to this Look.",
            publishTime: "When to publish",
            publishTimeHint: "Choose whether to publish now or schedule it",
            shareNow: "Publish now",
            scheduleForLater: "Schedule for later",
            timingHint: "Changes when this Look goes live",
            now: "Now",
            later: "Later",
            publishAt: "Publish at",
            goesLive: "This Look goes live at {{time}}",
            offlineBanner: "You\u2019re offline. Publishing needs a connection.",
            schedulePost: "Schedule this Look",
            schedulePostHint: "Schedules this Look for {{time}}",
            schedule: "Schedule",
            sharePublicHint: "Publishes this Look so anyone can see it",
            sharePrivateHint: "Publishes this Look so only you can see it",
            saveDraft: "Save as draft",
            saveDraftHint: "Keeps your work in the studio so you can publish it later",
            pickFutureTime: "Choose a time at least five minutes from now."
          }
        },
        capture: {
          reviewRetake: "Retake",
          reviewRetakeLabel: "Retake photo",
          reviewRetakeHint: "Discards the capture and returns to the camera",
          reviewUse: "Use",
          reviewUseHint: "Opens the editor with this capture",
          reviewSearch: "Search",
          reviewSearchHint: "Starts a visual search with the captured photo",
          reviewSave: "Save",
          reviewSaveHint: "Saves this capture to your camera roll",
          reviewSaved: "Saved",
          reviewSaveDone: "Saved to camera roll",
          reviewSavePermission: "Allow photo access to save",
          reviewSaveError: "Couldn't save this capture",
          reviewSend: "Send",
          reviewSendHint: "Opens the publish sheet with this capture",
          reviewCaptionHint: "Tap to add a caption",
          reviewCaptionHintA11y: "Opens the editor with the caption tool ready",
          railFlip: "Flip camera",
          railFlipHint: "Switches between front and back camera",
          railFlash: "Flash {{state}}",
          railFlashHint: "Cycles flash between off, on, and auto",
          flashOff: "off",
          flashOn: "on",
          flashAuto: "auto",
          railMore: "More",
          railMoreHint: "Opens timer, grid, hands-free, speed, green screen, and multi-capture tools",
          countdownPhoto: "Photo",
          countdownVideo: "Video",
          countdownA11y: "{{action}} in {{seconds}}",
          stagingFrame: "Frame {{index}} of {{count}}",
          stagingSelectHint: "Selects this frame",
          stagingDeselectHint: "Deselects this frame",
          stagingRemove: "Remove frame {{index}}",
          stagingRemoveHint: "Removes this capture from the batch",
          stagingDone: "Done ({{count}})",
          stagingDoneA11y: "Done, {{count}} captures selected",
          stagingDoneHint: "Finishes multi-capture and opens the editor with all captures"
        },
        camera: {
          toolsTitle: "Tools",
          toolsClose: "Close tools",
          toolsCloseHint: "Closes the camera tools sheet",
          toolsTimer: "Timer",
          toolsTimerHint: "Sets the countdown timer",
          toolsTimerOff: "Off",
          toolsGrid: "Grid",
          toolsFramingGuide: "Framing guide",
          toolsEffects: "Effects",
          toolsHandsFree: "Hands-free",
          toolsSpeed: "Speed",
          toolsGreenScreen: "Green Screen",
          toolsOpenHint: "Opens {{label}} settings",
          toolsMultiCapture: "Multi-capture",
          toolsPhotosSelected_one: "{{count}} photo selected",
          toolsPhotosSelected_other: "{{count}} photos selected",
          toolsOn: "On",
          toolsOff: "Off",
          effectsNone: "None",
          effectsVintage: "Vintage",
          effectsNoir: "Noir",
          effectsVivid: "Vivid",
          effectsWarm: "Warm",
          effectsCool: "Cool",
          effectsFade: "Fade",
          effectA11y: "Camera effect: {{name}}",
          effectActiveHint: "Currently active effect",
          effectHint: "Apply {{name}} effect to camera preview",
          galleryA11y: "Choose photos from gallery",
          galleryHint: "Opens the photo gallery",
          recentPhotoA11y: "Recent photo {{index}}",
          recentVideoA11y: "Recent video {{index}}",
          recentItemHint: "Opens this recent item"
        },
        text: {
          emphasis: "Emphasis",
          spacing: "Spacing",
          tracking: "Tracking",
          trackingSlider: "Tracking slider",
          lineHeight: "Line height",
          lineHeightSlider: "Line height slider",
          bold: "Bold text",
          italic: "Italic text",
          underline: "Underline text",
          emphasisHint: "Toggles {{name}} emphasis",
          emphasisUnavailable: "{{name}} is not available in this typeface",
          colorTargetText: "Text",
          colorTargetBox: "Box",
          colorTargetHint: "Paints the {{target}} with the chosen color",
          colorTargetA11y: "Color {{target}}",
          colorScopeCaptionBox: "Caption box"
        },
        upload: {
          phase: {
            preparing: "Preparing media\u2026",
            transferring: "Uploading\u2026",
            finalizing: "Finishing up\u2026",
            done: "Upload complete"
          },
          failedAtPhase: {
            preparing: "Failed while preparing media",
            transferring: "Failed while uploading",
            finalizing: "Failed while finishing up"
          },
          normalization: {
            applied: "Media optimized for upload",
            skipped: "Uploaded as captured"
          }
        },
        drafts: {
          quarantinedBadge: "Needs recovery",
          quarantinedHint: "This draft may be damaged; it can be recovered in a future update",
          resumeError: {
            quarantined: "This draft can't be opened. It may be recoverable in a future update.",
            pendingDeletion: "This draft is being deleted and can't be opened right now."
          },
          resumeRepaired: "Draft opened with some content removed"
        },
        stickers: {
          link: {
            addTitle: "Add Link",
            editTitle: "Edit Link",
            defaultCta: "Link",
            urlLabel: "URL",
            urlPlaceholder: "depop.com or https://...",
            urlA11y: "Link URL",
            urlA11yHint: "Type the link URL",
            errorUnsupportedScheme: "Only http and https links can be added.",
            errorTooLong: "That link is too long.",
            errorInvalid: "Enter a valid link.",
            ctaLabel: "Button Text",
            ctaA11y: "Link button text",
            ctaA11yHint: "Type the button label",
            colorLabel: "Color",
            colorA11yHint: "Sets the link color",
            update: "Update",
            saveA11yAdd: "Add link",
            saveA11yEdit: "Update link",
            saveA11yHint: "Saves the link sticker",
            colors: {
              warmGold: "Warm gold",
              deepRed: "Deep red",
              forestGreen: "Forest green",
              royalBlue: "Royal blue",
              black: "Black",
              white: "White"
            }
          }
        }
      },
      cutout: {
        title: "Cutout",
        close: "Close cutout",
        closeHint: "Closes the preview",
        checking: "Checking capabilities\u2026",
        unavailableTitle: "Cutout unavailable",
        unavailableBody: "Brush cutout requires Skia, which isn\u2019t linked in this build.",
        initFailedTitle: "Couldn\u2019t set up the cutout",
        initFailedFallback: "Couldn\u2019t initialise the brush mask.",
        retry: "Try again",
        retryHint: "Attempts to create the brush mask again",
        modes: {
          keepPerson: "Keep Person",
          keepObject: "Keep Object",
          erase: "Erase",
          restore: "Restore"
        },
        controls: {
          reset: "Reset",
          resetHint: "Clears all brush strokes and starts over",
          compare: "Compare",
          compareHint: "Hold to show the original image",
          invert: "Invert",
          invertHint: "Inverts the cutout mask",
          refine: "Refine",
          refining: "Refining\u2026",
          refineHint: "Snaps the mask boundary to the image edges",
          modeHint: "Switches to this mode",
          edgeSoftness: "Edge Softness",
          edgeSoftnessHint: "Adjusts the edge softness",
          drawToErase: "Draw to erase.",
          drawToKeep: "Draw to keep.",
          selectMode: "Select a brush mode, then draw."
        },
        candidates: {
          auto: "Auto subject",
          autoHint: "Cuts out the subject for you \u2014 runs on our servers",
          finding: "Finding cutout\u2026 this can take a moment",
          ready: "Applied \u2014 refine with the brush below",
          failed: "Couldn\u2019t create the cutout. Try again",
          unavailable: "Auto cutout isn\u2019t available right now",
          retryHint: "Requests the cutout again"
        },
        onboarding: {
          title: "Cut out a subject",
          brush: "Brush over what to keep or erase",
          refine: "Refine snaps the edge to your photo",
          original: "Your original photo never changes",
          start: "Start",
          startHint: "Opens the cutout editor"
        },
        footer: {
          cancel: "Cancel",
          cancelHint: "Closes without applying",
          apply: "Apply",
          applyHint: "Applies the cutout to the canvas"
        }
      },
      visualSearch: {
        title: "Visual Search",
        frame: {
          action: "Frame",
          actionLabel: "Frame the object",
          actionHint: "Opens a crop view to frame the item you want to match",
          title: "Frame the object",
          hint: "Drag the frame or its corners around the item you want to match",
          cancelHint: "Closes without changing the search",
          reset: "Reset",
          resetHint: "Expands the frame back to the whole image",
          confirm: "Search this area",
          areaLabel: "Crop area",
          areaHint: "Drag to move the crop area",
          cornerHint: "Drag to resize the crop area",
          cornerTopLeft: "Crop handle, top left",
          cornerTopRight: "Crop handle, top right",
          cornerBottomLeft: "Crop handle, bottom left",
          cornerBottomRight: "Crop handle, bottom right",
          value: "Crop area {{x}} percent from the left, {{y}} percent from the top, {{width}} percent wide, {{height}} percent tall"
        },
        query: {
          imageA11y: "Search photo",
          retake: "Retake",
          retakeLabel: "Retake photo",
          retakeHint: "Opens the camera to capture a new photo",
          swap: "Library",
          swapLabel: "Choose a different photo",
          swapHint: "Opens the photo library to pick a different photo",
          removePhoto: "Remove photo",
          removePhotoHint: "Clears the photo and returns to the camera"
        },
        results: {
          title: "Similar items",
          loadingA11y: "Loading similar items",
          matchingColours: "Matched on colour, not AI",
          noMatches: "No close matches",
          errorKicker: "Search unavailable",
          emptyTitle: "No similar items found",
          emptySubtitle: "Try a different photo or widen the filters",
          clearFilters: "Clear filters",
          errorTitle: "Couldn't run visual search",
          errorSubtitle: "Check your connection and try again.",
          retry: "Try again",
          offlineBanner: "You are offline. Showing the last results stored on this device.",
          partialBanner: "Some results are hidden by your filters",
          items: "{{count}} items",
          itemsOf: "{{shown}} of {{total}} items",
          saveSearch: "Save search",
          saved: "Saved",
          fallbackLabel: "Visual search",
          saveToast: "Search saved \u2014 new matches won't be flagged",
          noteOfflineCache: "Showing matches from your filters (offline).",
          noteFilterCache: "Showing matches from your category, brand, and description filters.",
          coverage_one: "{{scored}} of {{total}} item scored by visual match",
          coverage_other: "{{scored}} of {{total}} items scored by visual match",
          provenanceHeuristic_one: "{{count}} item by colour-match estimate",
          provenanceHeuristic_other: "{{count}} items by colour-match estimate",
          provenanceFilterOnly_one: "{{count}} item matched on filters only",
          provenanceFilterOnly_other: "{{count}} items matched on filters only",
          provenanceSecondary_one: "{{count}} item matched a secondary framed object",
          provenanceSecondary_other: "{{count}} items matched a secondary framed object",
          noteHeuristicRegion: "Results matched by colour similarity within the framed area (heuristic, not AI).",
          noteHeuristic: "Results matched by colour similarity (heuristic, not AI).",
          noteEmbeddingBlend: "Results matched by image embeddings blended with colour similarity.",
          noteEmbedding: "Results matched by image embeddings.",
          noteFilterOnly: "Results matched by category, brand & description."
        },
        camera: {
          permissionTitle: "Camera access needed",
          permissionBody: "Enable camera permission in Settings to search with a photo.",
          permissionToast: "Camera permission is required for visual search",
          captureFailed: "Failed to capture photo",
          libraryRequired: "Photo library access required",
          libraryOpenFailed: "Could not open photo library",
          openSettings: "Open Settings",
          openSettingsA11y: "Open device settings",
          openSettingsHint: "Opens settings so you can allow camera access",
          useGallery: "Use Gallery",
          useGalleryA11y: "Use gallery instead",
          galleryHint: "Choose a photo from your gallery to search with",
          noCameraTitle: "No camera available",
          noCameraBody: "A camera could not be found on this device.",
          chooseGallery: "Choose from Gallery",
          chooseGalleryA11y: "Choose from gallery",
          tapFocus: "Tap to focus",
          close: "Close visual search",
          closeHint: "Closes the camera and returns to the previous screen",
          savedSearches: "Saved visual searches",
          savedSearchesHint: "View your saved visual searches",
          flashOn: "Flash on",
          flashOff: "Flash off",
          flashHint: "Toggles the camera flash on or off",
          choosePhoto: "Choose a photo from gallery",
          gallery: "Gallery",
          takePhoto: "Take photo",
          takePhotoHint: "Captures a photo to search with",
          switchCamera: "Switch camera",
          flip: "Flip",
          modeImage: "Image"
        },
        refine: {
          describeLabel: "Describe your photo",
          describePlaceholder: "e.g. black leather jacket",
          describeA11y: "Describe the item in your photo",
          clearDescription: "Clear description",
          clearDescriptionHint: "Clears the description text",
          allCategories: "All categories",
          allCategoriesHint: "Clears the category filter to show all categories",
          all: "All",
          categoryA11y: "Filter by {{category}}, {{count}} items",
          categoryHint: "Filters results to {{category}} category",
          allColoursText: "All colours",
          allColoursA11y: "All colors",
          allStylesText: "All styles",
          styleSuffix: " style",
          facetA11y: "Filter by {{value}}{{suffix}}",
          facetA11yCount_one: "Filter by {{value}}{{suffix}}, {{count}} item",
          facetA11yCount_other: "Filter by {{value}}{{suffix}}, {{count}} items",
          brandLabel: "Brand",
          brandPlaceholder: "Any brand",
          brandA11y: "Filter by brand",
          minPriceA11y: "Minimum price",
          maxPriceA11y: "Maximum price",
          minLabel: "Min {{symbol}}",
          maxLabel: "Max {{symbol}}",
          minPlaceholder: "0",
          maxPlaceholder: "Any",
          popularLabel: "Popular:",
          brandSetA11y: "Set brand to {{brand}}",
          brandSetHint: "Filters results to {{brand}} brand",
          apply: "Apply filters",
          clearAll: "Clear all filters",
          clearAllHint: "Resets all filter fields and re-runs the search",
          clear: "Clear"
        }
      },
      walletFx: {
        title: "Exchange",
        balancesTitle: "Currency balances",
        balancesExchange: "Exchange",
        balancesError: "Couldn't load currency balances.",
        retry: "Retry",
        youSend: "You send",
        youReceive: "You receive",
        availableBalance: "Available {{currency}} balance",
        available: "Available: {{amount}}",
        insufficient: "This amount exceeds your {{currency}} balance.",
        amountPlaceholder: "0.00",
        fetchingQuote: "Fetching live quote\u2026",
        quoteFailed: "Couldn't fetch quote.",
        fee: "Fee ({{bps}} bps)",
        rateLabel: "Rate",
        rateAsOf: "Rate as of",
        referenceRateAsOf: "Reference rate as of",
        valid: "Valid {{time}}",
        expired: "Expired",
        refresh: "Refresh",
        swap: "Swap currencies",
        swapHint: "Swaps the send and receive currencies",
        reviewTitle: "Exchange summary",
        reviewHint: "Your {{source}} pocket is debited and your {{target}} pocket credited instantly at the locked rate.",
        ctaReview: "Review exchange",
        ctaConfirm: "Confirm",
        ctaBack: "Back to edit",
        ctaDone: "Done",
        authTitle: "Authenticate to continue",
        authWaiting: "Waiting for biometric verification\u2026",
        authBody: "Verify with Face ID, Touch ID, or fingerprint to authorise this exchange.",
        authReason: "Authenticate to exchange currency",
        authRetry: "Authenticate",
        authCancel: "Cancel",
        executingTitle: "Exchanging\u2026",
        executingBody: "Debiting {{source}} and crediting your {{target}} balance.",
        receiptTitle: "Exchange complete",
        receiptBody: "Exchanged {{sent}} to {{received}}",
        receiptSent: "You sent",
        receiptReceived: "You received",
        receiptRate: "Rate",
        receiptFee: "Fee",
        receiptTx: "Transaction",
        receiptTimestamp: "Timestamp",
        errorTitle: "Exchange failed",
        errorTryAgain: "Try again",
        errorCancel: "Cancel",
        errorGeneric: "Unable to exchange right now.",
        errorDropped: "The connection dropped while exchanging. Try again \u2014 the same request will resume safely, or check your wallet history.",
        errorBalanceLoad: "We could not load your currency balances.",
        quoteExpiredInline: "Quote expired \u2014 fetching a fresh rate.",
        signInRequired: "Sign in to exchange currencies.",
        stepAmount: "Amount",
        stepReview: "Review",
        stepAuth: "Auth",
        stepDone: "Done",
        a11y: {
          exchangeHint: "Opens the currency exchange screen",
          currencyFrom: "Send currency",
          currencyTo: "Receive currency",
          selectCurrency: "Select {{currency}}",
          amountInput: "Amount in {{currency}}",
          retryQuote: "Retry quote fetch",
          refreshRate: "Refresh exchange rate",
          retryAuth: "Retry biometric authentication",
          cancelAuth: "Cancel authentication"
        }
      },
      closet: {
        title: "Closet",
        errors: {
          loadFailedTitle: "Couldn't load your closet",
          loadFailedBody: "Check your connection and try again.",
          savedRefreshFailed: "Couldn't refresh saved items",
          collectionsUnavailable: "Collections unavailable",
          listingsUnavailable: "Listings unavailable"
        },
        empty: {
          savedTitle: "Nothing saved yet",
          savedBody: "Tap the heart on anything you like and it lands here.",
          savedBodyV2: "Tap the bookmark on a listing to save it here.",
          savedPrivacy: "Only you can see your saved items.",
          wishlistTitle: "Your wishlist is empty",
          wishlistBody: "Keep the pieces you want to come back to."
        },
        signals: {
          endsIn: "Ends in {{time}}",
          reserved: "Reserved",
          paused: "Paused",
          sold: "Sold"
        },
        toasts: {
          removedSaved: "Removed from saved.",
          addedSaved: "Saved.",
          addedWishlist: "Added to your wishlist."
        },
        a11y: {
          tileHint: "Opens this item",
          tileHintLongPress: "Opens this item. Long-press for more actions.",
          addWishlist: "Add to wishlist",
          removeWishlist: "Remove from wishlist",
          addSaved: "Add to saved",
          removeSaved: "Remove from saved"
        },
        filters: {
          priceDrops: "Price drops \xB7 {{count}}",
          priceDropsA11y: "Price drops, {{count}} in your closet",
          endingSoon: "Ending soon \xB7 {{count}}",
          endingSoonA11y: "Ending soon, {{count}} in your closet"
        },
        searches: {
          deleteTitle: "Delete saved search?",
          deleteBody: "Are you sure you want to delete this saved search?",
          deleted: "Saved search deleted"
        }
      },
      exploreCollection: {
        items: "{{count}} items",
        empty: {
          title: "Nothing here yet",
          subtitle: "This collection has no items right now.",
          browseAll: "Browse all"
        }
      },
      looks: {
        tabs: {
          forYou: "For you",
          following: "Following"
        },
        tile: {
          fallbackTitle: "Look",
          a11yLabel: "Look by {{handle}}{{verified}}",
          a11yWithCaption: "{{caption}} by @{{handle}}",
          verifiedSuffix: ", verified",
          a11yHint: "Opens the look",
          verified: "Verified",
          openHint: "Opens this look"
        },
        error: {
          loadFailed: "Couldn't load looks",
          refreshFailed: "Couldn't refresh looks",
          title: "Couldn't load looks",
          subtitle: "Check your connection and try again."
        },
        actions: {
          retry: "Retry",
          retryRefresh: "Retry refresh",
          retryLoad: "Retry loading looks"
        },
        endOfList: "You're all caught up",
        endOfListSub: "Fresh looks drop daily \u2014 come back tomorrow",
        empty: {
          title: "No looks yet",
          subtitle: "Looks from sellers and creators land here.",
          cta: "Explore items"
        },
        detail: {
          signInEngagement: "Sign in to like, save, and comment",
          signInComment: "Sign in to comment",
          confirm: "Confirm",
          imagePage: "Look image {{page}} of {{total}}",
          videoPage: "Look video {{page}} of {{total}}",
          videoPageUnavailable: "Look video {{page}} of {{total}}, unavailable",
          photoUnavailable: "Photo unavailable",
          videoUnavailable: "Video unavailable",
          retryImage: "Retry loading image",
          retryVideo: "Retry loading video",
          noPhotos: "No photos yet",
          playVideo: "Play video",
          pauseVideo: "Pause video",
          videoPlaying: "Video playing",
          videoPaused: "Video paused",
          muteVideo: "Mute video",
          unmuteVideo: "Unmute video",
          audioUnmuted: "Audio unmuted",
          audioMuted: "Audio muted",
          videoProgress: "Video progress",
          openFullscreen: "Open video fullscreen",
          carousel: "Look media carousel",
          pageOf: "Page {{page}} of {{total}}",
          swipe: "Swipe",
          unavailableTitle: "This content is no longer available",
          unavailableSubtitle: "This look may have been removed or is unavailable.",
          tryAgain: "Try again",
          composition: "Authored Look composition",
          repostedFrom: "Reposted from @{{handle}}",
          profileA11y: "{{name}}'s profile",
          unfollowCreator: "Unfollow creator",
          followCreator: "Follow creator",
          follow: "Follow",
          following: "Following",
          verified: "Verified",
          unknownCreator: "creator",
          piecesTagged_one: "{{count}} piece tagged",
          piecesTagged_other: "{{count}} pieces tagged",
          followers_one: "{{count}} follower",
          followers_other: "{{count}} followers",
          expandCaption: "Expand caption",
          collapseCaption: "Collapse caption",
          more: "More",
          less: "Less",
          mediaA11y_one: "Look media, {{count}} image",
          mediaA11y_other: "Look media, {{count}} images",
          offlineTitle: "You're offline",
          loadFailedTitle: "Couldn't load this look",
          backToExplore: "Back to Explore"
        },
        nav: {
          back: "Go back",
          options: "More options",
          optionsHint: "Open the look options menu"
        },
        explore: {
          retryMore: "Retry loading more looks",
          retry: "Retry loading looks",
          seam: "More looks you might like",
          retryMoreText: "Couldn't load more. Tap to retry.",
          loadFailedTitle: "Couldn't load more looks",
          emptyTitle: "No more looks to explore",
          emptySub: "Fresh looks drop daily \u2014 check back soon."
        },
        overflow: {
          closeMenu: "Close menu",
          menu: "Look options menu",
          saveVideo: "Save to camera roll",
          savingVideo: "Saving\u2026",
          savingVideoA11y: "Saving this video",
          saveVideoHint: "Saves the published video file of this Look to your device",
          edit: "Edit look",
          editHint: "Opens this Look in the creator studio so you can change it",
          delete: "Delete look",
          deleteHint: "Permanently removes this Look and is asked for first",
          recreate: "Recreate this look",
          recreateHint: "Open the creator studio seeded from this look to build your own version",
          repost: "Repost",
          repostA11y: "Repost this look",
          reposting: "Reposting\u2026",
          repostHint: "Re-publishes this look to your profile with attribution to the original creator",
          report: "Report",
          reportA11y: "Report this look",
          reportHint: "Reports the creator of this look"
        },
        inspect: {
          closePreview: "Close product preview",
          title: "Product preview",
          taggedItem: "Tagged item",
          viewDetails: "View details",
          viewDetailsHint: "View product details",
          sold: "sold",
          soldBadge: "Sold",
          unavailable: "Unavailable"
        },
        comments: {
          close: "Close comments",
          sortTop: "Sort by top",
          sortLatest: "Sort by latest",
          retryPost: "Retry posting comment",
          tapRetry: "Tap to retry",
          reply: "Reply to comment",
          replyHint: "Opens reply composer",
          copy: "Copy comment text",
          copyHint: "Copies text to clipboard",
          report: "Report comment",
          reportHint: "Reports this comment for review",
          delete: "Delete comment",
          deleteHint: "Removes this comment permanently",
          hideReplies: "Hide replies",
          empty: "No comments yet",
          emptySub: "Start the conversation",
          addPlaceholder: "Add a comment\u2026",
          replyInput: "Reply input",
          sendReply: "Send reply",
          cancelReply: "Cancel reply",
          signIn: "Sign in to comment",
          closeMenu: "Close menu",
          cancelMenu: "Cancel",
          cancelMenuHint: "Closes the menu",
          actions: "Show comment actions",
          likeFailed: "Failed to update like",
          deleteFailed: "Failed to delete comment",
          verified: "Verified",
          title: "Comments",
          deleted: "Comment deleted",
          authorBadge: "Author",
          unknownUser: "unknown",
          authorA11y: "Comment by {{username}}",
          likeA11y: "Like comment, {{count}} likes",
          unlikeA11y: "Unlike comment, {{count}} likes",
          moreReplies_one: "View {{count}} more reply",
          moreReplies_other: "View {{count}} more replies",
          moreRepliesA11y_one: "Show {{count}} more reply",
          moreRepliesA11y_other: "Show {{count}} more replies",
          loadFailed: "Couldn't load comments",
          replyingTo: "Replying to {{username}}",
          replyPlaceholder: "Reply to {{username}}\u2026",
          input: "Comment input",
          send: "Send comment",
          copied: "Copied",
          replyAction: "Reply",
          copyText: "Copy text",
          reportAction: "Report",
          top: "Top",
          latest: "Latest",
          menuFallback: "Comment"
        },
        social: {
          viewComments: "View comments",
          removeSaved: "Remove from saved",
          like: "Like",
          unlike: "Unlike",
          save: "Save",
          share: "Share",
          likeFailed: "Failed to update like",
          saveFailed: "Failed to update save"
        },
        hotspot: {
          previewHint: "Opens a product preview before viewing details",
          a11y: "Tagged item: {{title}}",
          soldSuffix: " \u2014 sold",
          product: "product",
          sold: "Sold"
        },
        composer: {
          allowLibrary: "Allow photo library access",
          allowCamera: "Allow camera access",
          pickFailed: "Failed to pick image",
          choosePhoto: "Choose photo from gallery",
          choosePhotoHint: "Tap to choose from gallery or camera",
          pickGallery: "Pick from gallery",
          takePhoto: "Take a photo",
          removeTag: "Remove tag",
          changePhoto: "Change photo",
          addPhotos: "Add more photos",
          setActive: "Set as active photo",
          removePhoto: "Remove photo",
          moveEarlier: "Move photo earlier",
          moveLater: "Move photo later",
          maxPhotos: "You can add up to {{count}} photos",
          placeholderTitle: "Add your outfit photo",
          placeholderSubtitleMulti: "Add up to {{count}} photos",
          gallery: "Gallery",
          camera: "Camera",
          label: "Label",
          toggleHint: "Tap to toggle",
          change: "Change",
          tagHint: "Tap on the photo to tag a piece",
          photoOf: "Photo {{index}} of {{total}}",
          removePhotoAt: "Remove photo {{index}}"
        },
        hooks: {
          shareTitle: "Thryftverse Look",
          shareMessage: "View this Look on Thryftverse.\n\nLook ID: {{id}}",
          shareMessageCaption: "{{caption}}\n\nLook ID: {{id}}",
          savedCameraRoll: "Saved to camera roll",
          allowPhotoAccess: "Allow photo access to save",
          saveUnavailable: "Save unavailable for this video",
          saveFailed: "Could not save this video",
          signInRecreate: "Sign in to recreate looks",
          signInRepost: "Sign in to repost looks",
          cantRepostOwn: "You can't repost your own look",
          reposted: "Reposted to your profile",
          repostFailed: "Unable to repost this look",
          deleteTitle: "Delete look",
          deleteMessage: "This look will be permanently removed. This action cannot be undone.",
          deleted: "Look deleted",
          deleteFailed: "Unable to delete look",
          signInFollow: "Sign in to follow creators",
          followFailed: "Unable to update follow status",
          tagNoProduct: "This tag has no product attached",
          itemUnavailable: "This item is no longer available",
          loadUnavailable: "This look may have been removed or is unavailable.",
          loadRemoved: "This content is no longer available.",
          loadConnection: "Check your connection and try again.",
          loadOffline: "You're offline. Check your connection and try again."
        }
      },
      pulseFeed: {
        title: "Pulse",
        sections: {
          popularThisWeek: "Popular this week",
          liveNow: "Live now",
          liveFeed: "Live feed"
        },
        event: {
          currentBid: "Current bid \xB7 {{bid}}",
          endsIn: "Ends in {{time}}",
          newListing: "New listing",
          item: "Item",
          priceDropMeta: "{{pct}}% off \xB7 now {{price}}"
        },
        actions: {
          bid: "Bid",
          view: "View",
          seeAll: "See all",
          viewAll: "View all"
        },
        empty: {
          title: "Nothing moving yet",
          subtitle: "New drops, auctions and price cuts land here.",
          browseAll: "Browse all"
        },
        caughtUp: "You're all caught up",
        windows: {
          "24h": "24h",
          "7d": "7d",
          "30d": "30d"
        },
        filter: {
          all: "All",
          auction_live: "Live auctions",
          fresh_drop: "Fresh drops",
          price_drop: "Markdowns",
          emptyTitle: "Nothing here yet",
          emptySubtitle: "No items of this type right now."
        },
        type: {
          auction_live: "LIVE AUCTION",
          fresh_drop: "FRESH DROP",
          price_drop: "MARKDOWN",
          sold: "SOLD"
        }
      },
      auth: {
        signIn: {
          continueWithApple: "Continue with Apple",
          continueWithGoogle: "Continue with Google",
          appleHint: "Authenticate using your Apple ID",
          googleHint: "Authenticate using your Google account",
          orContinueWith: "or continue with",
          passkeyAction: "Use passkey",
          passkeyLabel: "Sign in with passkey",
          passkeyHint: "Use Face ID, Touch ID, or a security key to sign in",
          signUpWithEmail: "Sign up with email",
          signUpHint: "Opens the sign-up screen",
          loginExisting: "Already have an account? Log in",
          loginExistingLabel: "Log in to existing account",
          loginHint: "Opens the login screen",
          createAccount: "Create account",
          newToApp: "New to Thryftverse?",
          magicLinkLoading: "Signing you in from your email link...",
          sessionExpired: "You were signed out \u2014 your session expired. Sign in again to continue.",
          dismissError: "Dismiss error",
          dismissErrorHint: "Clears the sign-in error so you can try again.",
          continueWithEmail: "Continue with email",
          continueWithEmailHint: "Opens email sign-up",
          orSeparator: "or"
        },
        landing: {
          headline: "Resale meets investment.",
          support: "Independent sellers, live auctions, shared ownership.",
          devBypass: "Developer sign-in (seed_u1)",
          devBypassHint: "Signs in as the seeded developer account for UI testing"
        },
        legal: {
          terms: "terms",
          privacy: "privacy policy",
          line: "by continuing, you agree to our {{terms}} and {{privacy}}."
        },
        twoFactor: {
          title: "Two-factor authentication required",
          body: "Enter the code from your authenticator app to continue signing in.",
          recoveryLabel: "Recovery code",
          authenticatorLabel: "Authenticator code",
          useRecovery: "Use recovery code",
          useRecoveryHint: "Use recovery code instead",
          useAuthenticator: "Use authenticator code",
          useAuthenticatorHint: "Use authenticator code instead",
          verifyLabel: "Verify two-factor code",
          verifyHint: "Submits your two-factor code and continues signing in",
          cancelHint: "Dismisses the two-factor prompt and returns to the sign-in screen",
          recoveryRequired: "Enter your recovery code.",
          authenticatorRequired: "Enter the 6-digit code from your authenticator app.",
          verifyFailed: "Unable to verify two-factor code.",
          panelTitle: "Two-factor authentication",
          recoveryLabelOptional: "Recovery code (optional)",
          lostAccessHint: "Lost access? Use a recovery code below instead.",
          cancelLabel: "Cancel two-factor",
          cancelToOtpHint: "Returns to the OTP input"
        },
        errors: {
          googleTokenUnavailable: "Unable to get Google identity token.",
          googleNotConfigured: "Google sign-in unavailable. Configure Google OAuth client IDs in your Expo environment.",
          appleUnavailable: "Apple sign-in is only available on supported iOS devices.",
          appleTokenMissing: "Missing Apple identity token",
          appleFailed: "Apple sign-in failed: {{message}}",
          googleFailed: "Google sign-in failed: {{message}}",
          magicLinkFailed: "Magic link failed: {{message}}",
          rateLimited: "Too many attempts. Wait a moment and try again.",
          offline: "You're offline. Connect to the internet and try again."
        },
        login: {
          title: "Sign in",
          emailLabel: "Email",
          emailPlaceholder: "Enter your email",
          passwordLabel: "Password",
          passwordPlaceholder: "Enter your password",
          forgotPassword: "Forgot password?",
          forgotPasswordHint: "Opens password recovery flow",
          action: "Log In",
          actionInProgress: "Signing in...",
          moreOptions: "more options",
          otpAction: "Send OTP to Email",
          otpActionInProgress: "Sending OTP...",
          otpActionHint: "Sends a one-time code to your email so you can sign in without a password",
          magicAction: "Send Magic Link Instead",
          magicActionInProgress: "Sending magic link...",
          magicActionHint: "Sends a sign-in link to your email instead of a code",
          otpFieldLabel: "One-time code",
          otpPlaceholder: "Enter OTP",
          verifyOtpAction: "Verify OTP & Log In",
          verifying: "Verifying...",
          otpRequired: "Enter the OTP code from your email.",
          otpSent: "OTP sent to your email. Enter the code below.",
          otpVerifyFailed: "Unable to verify OTP right now.",
          failedWithAttempts: "{{message}} Attempts left: {{count}}.",
          sendOtpFailed: "Unable to send OTP right now.",
          sendMagicFailed: "Unable to send magic link right now.",
          loginFailed: "Unable to log in right now.",
          twoFactorContinue: "Enter your authenticator code (or a recovery code) to continue.",
          twoFactorRequired: "Two-factor authentication is required. Enter the code from your authenticator app to continue.",
          welcomeTitle: "Welcome back",
          showPassword: "Show password",
          hidePassword: "Hide password"
        },
        signUp: {
          passwordReqLength: "At least 8 characters",
          passwordReqNumber: "A number",
          passwordReqSymbol: "A symbol",
          showPassword: "Show password",
          hidePassword: "Hide password",
          loginLink: "Log in",
          loginLinkHint: "Sign in to the existing account instead"
        },
        validation: {
          fillBoth: "Fill in both email and password.",
          emailRequired: "Email is required.",
          passwordRequired: "Password is required.",
          emailInvalid: "Enter a valid email address.",
          passwordMin_one: "Password must be at least {{count}} character.",
          passwordMin_other: "Password must be at least {{count}} characters.",
          emailFirstForOtp: "Enter your email first to receive an OTP code.",
          emailInvalidForOtp: "Enter a valid email address before requesting OTP.",
          emailFirstForMagic: "Enter your email first to request a magic link.",
          emailInvalidForMagic: "Enter a valid email address before requesting a magic link."
        },
        reset: {
          title: "Reset Password",
          subtitle: "Enter your email address and we'll send you a link to reset your password.",
          sentTo: "We have sent a password reset link to {{email}}.",
          spamHint: "Didn't receive it? Check your spam folder, then try resending.",
          action: "Send Reset Link",
          actionInProgress: "Sending...",
          resendAction: "Resend reset link",
          resendActionInProgress: "Resending...",
          resendActionHint: "Sends another password reset link to your email",
          returnAction: "Return to Login",
          sendFailed: "Unable to send reset link right now.",
          resentConfirm: "Reset link resent. Check your inbox and spam folder.",
          resendFailed: "Unable to resend right now. Try again in a moment."
        }
      },
      notifications: {
        screen: {
          title: "Notifications"
        },
        filters: {
          all: "All",
          unread: "Unread",
          order: "Orders",
          orderPrimary: "Purchases",
          new_item: "Items",
          review: "Reviews",
          price: "Prices",
          auction: "Auctions",
          sheetTitle: "Filter notifications",
          closeSheetA11y: "Close filter sheet",
          rowA11y: "Filter: {{label}}",
          rowA11yWithCount: "Filter: {{label}}, {{count}} items",
          tabA11y: "{{label}} filter",
          tabA11yWithCount: "{{label}} filter, {{count}} items",
          tabListA11y: "Notification filters"
        },
        header: {
          filterA11y: "Filter notifications",
          preferencesA11y: "Manage notification preferences",
          markAllReadA11y: "Mark all {{count}} notifications as read"
        },
        sections: {
          attention: "Needs attention",
          attentionHint_one: "{{count}} item needs your response",
          attentionHint_other: "{{count}} items need your response",
          today: "Today",
          yesterday: "Yesterday",
          earlier: "Earlier"
        },
        states: {
          loading: "Loading notifications",
          loadingMore: "Loading more notifications",
          loadMoreFailed: "Couldn't load more notifications",
          loadErrorTitle: "Couldn't load notifications",
          loadErrorSubtitle: "Pull down to refresh and try again.",
          retry: "Retry",
          filteredEmptyTitle: "No {{filter}} yet",
          filteredEmptySubtitle: "Switch to 'All' to see everything.",
          caughtUpTitle: "You're all caught up",
          caughtUpSubtitle: "Nothing needs your attention right now.",
          caughtUpHint: "Explore new arrivals while you're here.",
          discoverCta: "Discover listings"
        },
        syncError: {
          message: "Couldn't refresh notifications. Showing cached items."
        },
        quietHours: {
          badge: "Quiet hours on",
          badgeA11y: "Quiet hours active. Tap to manage."
        },
        swipe: {
          read: "Read",
          clear: "Clear"
        },
        actions: {
          dispatchNow: "Dispatch now",
          respond: "Respond",
          reviewReport: "Review report",
          bidAgain: "Bid again",
          reviewOffer: "Review offer",
          completeCheckout: "Complete checkout",
          reply: "Reply",
          review: "Review",
          view: "View",
          completePurchase: "Complete purchase",
          placeBid: "Place bid",
          viewAuction: "View auction"
        },
        toasts: {
          markedRead: "Marked as read",
          markReadFailed: "Failed to mark as read",
          deleteFailed: "Could not delete this notification",
          allCaughtUp: "You are all caught up",
          markedAllRead: "Marked all notifications as read",
          markAllFailed: "Failed to mark all as read",
          noDestination: "No linked destination for this notification yet."
        },
        a11y: {
          unread: "Unread. ",
          actionRequired: "Action required. ",
          button: "Button: {{label}}",
          aggregated: "{{count}} similar notifications",
          time: "Time: {{time}}",
          viewProfile: "View {{name}}'s profile",
          tapToOpen: "Tap to open",
          progress: "Progress: {{label}}",
          someone: "Someone",
          banner: "{{type}} notification: {{title}}",
          bannerWithBody: "{{type}} notification: {{title}}, {{body}}",
          bannerDemo: ". Demo notification",
          dismissBanner: "Dismiss notification",
          dismissBannerHint: "Closes this notification",
          opensAction: "Opens {{label}}",
          markAsRead: "Mark as read",
          orderProgress: "Order progress: {{label}}",
          notification: "notification",
          demoNotification: "Demo notification",
          dismissNotification: "Dismiss notification",
          dismissNotificationHint: "Closes this notification"
        },
        rows: {
          commerce: {
            newOrder: "New order",
            paid: "Paid",
            dispatched: "Dispatched",
            inTransit: "In transit",
            outForDelivery: "Out for delivery",
            delivered: "Delivered",
            cancelled: "Cancelled",
            refunded: "Refunded",
            dispatchOverdue: "Dispatch overdue",
            priceDrop: "Price drop",
            savedSearchMatch: "Saved search match",
            newOffer: "New offer",
            counterOffer: "Counter-offer",
            offerAccepted: "Offer accepted",
            offerDeclined: "Offer declined",
            offerExpired: "Offer expired",
            offerCancelled: "Offer cancelled",
            extensionRequested: "Extension requested",
            extensionUpdate: "Extension update",
            verificationResult: "Verification result",
            reviewVerification: "Review verification",
            verificationDelayed: "Verification delayed",
            deliveryFailed: "Delivery failed",
            parcelLost: "Parcel lost",
            parcelDamaged: "Parcel damaged",
            smartSell: "Smart Sell update",
            caseOpened: "Case opened",
            orderUpdate: "Order update",
            orderNumber: "Order {{id}}",
            yourOrder: "your order",
            lifecycle: {
              placed: "Placed",
              paid: "Paid",
              shipped: "Shipped",
              delivered: "Delivered"
            }
          },
          auction: {
            outbid: "Outbid",
            won: "Auction won",
            secondChance: "Second chance",
            endingSoon: "Ending soon",
            newBid: "New bid",
            prebid: "Pre-bid placed",
            bidRetracted: "Bid retracted",
            cancelled: "Auction cancelled",
            reserveNotMet: "Reserve not met",
            awaitingPayment: "Awaiting payment",
            paymentExpired: "Payment expired",
            sold: "Sold",
            update: "Auction update",
            yourBid: "Your bid",
            currentBid: "Current bid",
            theAuction: "this auction",
            nextBid: "Next bid"
          },
          financial: {
            payout: "Payout",
            refund: "Refund",
            refundInitiated: "Refund started",
            paymentFailed: "Payment failed",
            verification: "Verification",
            buyoutAccepted: "Buyout accepted",
            verificationResponded: "Verification response",
            priceAlert: "Price alert",
            dripReceipt: "Distribution receipt",
            transaction: "Transaction",
            statusProcessed: "processed"
          },
          system: {
            update: "Update",
            systemUpdate: "System update",
            thryft: "Thryft",
            disputeOpened: "Dispute opened",
            statusUpdated: "Status updated",
            reviewModerated: "Review moderated",
            publicationSuccess: "Scheduled post published",
            publicationBlocked: "Scheduled post blocked",
            publicationFailed: "Scheduled post failed",
            operatorReply: "Support replied",
            infoRequested: "Support needs information",
            caseResolved: "Case resolved",
            opsAlert: "Service alert",
            safetyOutcome: "Safety review completed"
          },
          social: {
            someone: "Someone",
            andOther: "{{actor}} and {{count}} other",
            andOthers: "{{actor}} and {{count}} others",
            reviewed: "{{actor}} reviewed {{object}}",
            yourItem: "your item",
            reviewResponse: "{{actor}} responded to your review",
            messagedAbout: "{{actor}} messaged you about {{object}}",
            sentMessage: "{{actor}} sent you a message",
            startedFollowing: "{{actor}} started following you",
            listed: "{{actor}} listed {{object}}",
            newItem: "a new item",
            isLiveAbout: "{{actor}} is live \u2014 {{object}}",
            isLive: "{{actor}} is live",
            interactedWith: "{{actor}} interacted with {{object}}",
            interactedWithYou: "{{actor}} interacted with you"
          }
        },
        time: {
          now: "now",
          yesterday: "Yesterday"
        },
        aggregation: {
          text_one: "{{actor}} and 1 other {{action}} {{object}}",
          text_other: "{{actor}} and {{count}} others {{action}} {{object}}",
          verb: {
            like: "liked",
            price: "dropped the price on",
            new_item: "listed",
            fallback: "interacted with"
          }
        },
        prefs: {
          delivery: "Delivery",
          pushNotifications: "Push notifications",
          alertsReachDevice: "Alerts reach this device",
          pausedCategoriesKept: "Paused \u2014 your categories are kept",
          categories: "Categories",
          loading: "Loading preferences\u2026",
          quietHours: "Quiet hours",
          doNotDisturb: "Do Not Disturb",
          from: "From",
          to: "To",
          quietStart: "Quiet hours start",
          quietEnd: "Quiet hours end",
          quietStartA11y: "Quiet hours start: {{time}}. Tap to change.",
          quietEndA11y: "Quiet hours end: {{time}}. Tap to change.",
          quietInfo: "Urgent alerts still arrive. Non-urgent push is silenced between {{start}} and {{end}}.",
          lockScreen: "Lock screen",
          preview: "Notification preview",
          previewOptions: {
            full: "Show content",
            sender_only: "Sender only",
            hidden: "Hidden"
          },
          sendTest: "Send test notification",
          sendTestA11y: "Send a test push notification",
          blocked: "Push is blocked by device settings.",
          blockedA11y: "Push notifications blocked by device settings",
          openSettings: "Open settings",
          openSettingsA11y: "Open device settings",
          groups: {
            orders: "Orders & Shopping",
            social: "Social",
            news: "News"
          },
          category: {
            orderUpdates: {
              label: "Order updates",
              subtitle: "Shipping and delivery status changes"
            },
            auctionAlerts: {
              label: "Auction alerts",
              subtitle: "Outbid, auction ending, and auction won alerts"
            },
            offers: {
              label: "Offers received",
              subtitle: "When buyers make an offer on your item"
            },
            priceDrops: {
              label: "Price drops",
              subtitle: "For items on your wishlist"
            },
            messages: {
              label: "New messages",
              subtitle: "When someone sends you a message"
            },
            followers: {
              label: "New followers",
              subtitle: "When someone starts following you"
            },
            wishlist: {
              label: "Wishlist activity",
              subtitle: "When someone likes your item"
            },
            news: {
              label: "Thryftverse news",
              subtitle: "Promotions, features and announcements"
            }
          },
          toasts: {
            previewFailed: "Failed to update preview setting. Try again.",
            quietFailed: "Failed to update quiet hours. Try again.",
            pushFailed: "Failed to update push preferences. Try again.",
            prefFailed: "Failed to update preference. Try again.",
            enableToTest: "Enable push notifications to test them.",
            testSent: "Test push sent \u2014 it should arrive shortly.",
            testFailed: "Could not send test notification.",
            testTitle: "Test notification",
            testBody: "Your notification settings are working correctly."
          }
        },
        push: {
          title: "Push notifications",
          blocked: "Push is blocked. Enable it in Settings to receive alerts.",
          onForDevice: "Push on for this device",
          offForDevice: "Push off for this device",
          registeredDesc: "This device is registered to receive push alerts",
          registerDesc: "Register this device to receive push alerts",
          thisDevice: "This device",
          delivery: "Push delivery",
          registered: "Registered for push alerts",
          notRegistered: "Not registered",
          whatYouReceive: "What you receive",
          categoriesAndQuiet: "Categories & quiet hours",
          categoriesAndQuietDesc: "Choose which alerts arrive and when",
          toasts: {
            permDenied: "Push permissions were denied on this device.",
            registered: "This device is now registered for push delivery.",
            registerFailed: "Unable to register this device for push notifications.",
            alreadyUnregistered: "This device is already not registered for push delivery.",
            paused: "Push delivery paused for this device.",
            pauseFailed: "Unable to pause push delivery for this device."
          }
        },
        email: {
          title: "Email notifications",
          alwaysOn: "Always on",
          loadFailed: "Failed to load email preferences",
          updateFailed: "Failed to update email preference. Try again.",
          loadErrorTitle: "Couldn't load preferences",
          retry: "Retry",
          groups: {
            essential: "Essential",
            shopping: "Shopping",
            coown: "Co-Own",
            marketing: "Marketing"
          },
          categories: {
            securityAlerts: "Security alerts",
            orderUpdates: "Order updates",
            messageNotifications: "Messages",
            priceDropAlerts: "Price drops",
            newListingsFromFollowing: "New listings",
            auctionAlerts: "Auction alerts",
            distributionNotices: "Distribution notices",
            corporateActionNotices: "Corporate actions",
            marketing: "Promotions"
          }
        }
      },
      liveSeller: {
        setup: {
          title: "Go live",
          defaultTitle: "Live auction",
          scheduledTitle: "Show scheduled",
          scheduledSubtitle: "{{time}} \u2014 your show will appear in Coming up.",
          done: "Done",
          goLive: "Go live",
          scheduleShow: "Schedule show",
          cameraCaption: "Camera preview \u2014 check framing before you go live",
          cameraPreviewA11y: "Local camera preview",
          titleFieldLabel: "Stream title",
          titleFieldA11y: "Stream title",
          titlePlaceholder: "e.g. Vintage finds live auction",
          startTimeLabel: "Start time",
          nowLabel: "Now",
          nowMeta: "Go live immediately",
          presetIn1h: "In 1 hour",
          presetIn3h: "In 3 hours",
          presetTonight: "Tonight",
          presetTomorrowEvening: "Tomorrow evening",
          scheduledNote: "Scheduled shows appear in Coming up and followers get notified when you go live.",
          lotsLabel: "Lots",
          lotsSelectedSuffix: " \xB7 {{count}} selected",
          listingsErrorTitle: "Listings unavailable",
          listingsLoadFailed: "Could not load your listings",
          retry: "Try again",
          noListingsTitle: "No active listings",
          noListingsSubtitle: "List an item first \u2014 only your active listings can be sold live.",
          createListing: "Create a listing",
          futureTimeError: "Pick a future time to schedule this show.",
          goLiveFailed: "Could not start the stream \u2014 try again.",
          scheduleFailed: "Could not schedule the show \u2014 try again.",
          listingA11y: "{{title}}, {{price}}"
        },
        live: {
          starting: "Starting\u2026",
          end: "End",
          endStreamA11y: "End stream",
          badgeLabel: "LIVE",
          captionOnAir: "On air",
          captionOnAirFull: "On air \u2014 this is what viewers see",
          captionStartingCamera: "Starting camera\u2026",
          captionVideoUnavailable: "Video unavailable \u2014 viewers still get lots and chat",
          captionPreparingCamera: "Preparing camera\u2026",
          captionLocalPreview: "Local camera preview",
          publishFailed: "Camera or microphone could not be published",
          broadcastA11y: "Broadcast camera feed",
          chatEmpty: "Viewer chat appears here",
          reconnecting: "Reconnecting \u2014 chat and lot updates may be delayed",
          likesA11y: "{{count}} likes",
          messageA11y: "{{name}}: {{message}}",
          messagePinnedA11y: "{{name}}: {{message}} \u2014 pinned",
          pinnedMessageA11y: "Pinned message from {{name}}: {{message}}"
        },
        lot: {
          fallbackTitle: "Lot {{number}}",
          highBid: "High bid",
          bidCount_one: "High bid \xB7 {{count}} bid",
          bidCount_other: "High bid \xB7 {{count}} bids",
          noBids: "No bids yet",
          passedReserve: "Passed \xB7 reserve not met",
          passedNoBids: "Passed \xB7 no bids",
          openBidding: "Open bidding",
          closeLot: "Close lot",
          cancel: "Cancel",
          settle: "Settle",
          nextLot: "Next lot",
          nextLotA11y: "Next lot: {{title}}",
          endStream: "End stream",
          queue_one: "{{count}} lot in queue",
          queue_other: "{{count}} lots in queue",
          statusScheduled: "Scheduled",
          statusOpen: "Open for bidding",
          statusClosing: "Closing soon",
          statusSold: "Sold",
          statusPassed: "Passed",
          statusCancelled: "Cancelled",
          settleSettling: "Settling\u2026",
          settleOrderCreated: "Order created",
          settlePaymentReserved: "Payment pending",
          settlePaymentFailed: "Payment failed",
          settleCompleted: "Completed",
          toastOpenFailed: "Could not open bidding \u2014 try again.",
          toastCloseFailed: "Could not close the lot \u2014 try again.",
          toastCancelFailed: "Could not cancel the lot \u2014 try again.",
          toastNextFailed: "Could not move to the next lot \u2014 try again.",
          toastSettleFailed: "Could not settle the lot \u2014 try again."
        },
        summary: {
          title: "Stream ended",
          viewers: "Viewers",
          lotsSold: "Lots sold",
          totalSales: "Total sales",
          done: "Done"
        },
        moderation: {
          actionsTitle: "Viewer actions",
          muteAction: "Mute viewer",
          unmuteAction: "Unmute viewer",
          kickAction: "Remove from stream",
          cancelAction: "Cancel",
          mutedTag: "muted",
          mutedToast: "{{name}} muted \u2014 they can't chat or rejoin this stream",
          unmutedToast: "{{name}} unmuted",
          kickedToast: "{{name}} removed from the stream",
          failedToast: "Couldn't update the viewer \u2014 try again",
          a11yHint: "Long-press for viewer moderation actions",
          messageActionsTitle: "Message actions",
          pinAction: "Pin message",
          unpinAction: "Unpin message",
          unpinHint: "Long-press to unpin this message",
          pinnedTag: "Pinned"
        },
        endStream: {
          confirmTitle: "End stream?",
          confirmBody: "Viewers will be told the stream has ended. Lots that haven't sold stay unsold \u2014 no more bids can be placed.",
          confirmAction: "End stream",
          cancelAction: "Keep streaming",
          endUnconfirmed: "End of stream could not be confirmed \u2014 check before going live again."
        },
        chat: {
          hostPlaceholder: "Message your viewers"
        },
        broadcast: {
          cameraNeeded: "Camera access needed for preview",
          allowCamera: "Allow camera",
          allowCameraA11y: "Allow camera access",
          noCamera: "No camera on this device",
          defaultPreviewA11y: "Camera preview"
        }
      },
      support: {
        header: {
          help: "Help & Support",
          orderSupport: "Order support",
          case: "Support case",
          ticket: "Support request",
          buyerProtection: "Buyer Protection"
        },
        state: {
          open: "Open",
          new: "New",
          triaged: "Triaged",
          awaitingCustomer: "Waiting for you",
          awaitingCustomerShort: "Waiting for you",
          queued: "Queued",
          inReview: "In review",
          inReviewShort: "In review",
          awaitingExternal: "Waiting on a third party",
          awaitingExternalShort: "Waiting externally",
          resolved: "Resolved",
          closed: "Closed"
        },
        disposition: {
          information_provided: "Information provided",
          customer_withdrew: "Customer withdrew",
          seller_resolved: "Seller resolved",
          refund_approved: "Refund approved",
          refund_denied: "Refund denied",
          return_approved: "Return approved",
          not_eligible: "Not eligible",
          no_violation: "No violation found",
          violation_actioned: "Violation actioned",
          duplicate: "Duplicate case",
          merged: "Merged case",
          external_dispute: "External dispute",
          unable_to_resolve: "Unable to resolve"
        },
        event: {
          case_created: "Case opened",
          case_reopened: "Case reopened",
          message_sent: "Message sent",
          customer_message: "Your message",
          agent_message: "Agent reply",
          agent_ai_message: "Assistant reply",
          agent_human_message: "Support reply",
          system_message: "System notice",
          handoff_requested: "Escalated to human agent",
          triaged: "Triaged",
          assigned: "Assigned to operator",
          queued: "Placed in queue",
          in_review: "In review",
          evidence_reviewed: "Evidence reviewed",
          awaiting_customer: "Awaiting your response",
          awaiting_external: "Awaiting third party",
          resolved: "Resolved",
          closed: "Closed",
          customer_withdrew: "Request withdrawn",
          appealed: "Appealed",
          action_proposed: "Action proposed",
          action_confirmed: "Action confirmed",
          action_executed: "Action completed",
          evidence_received: "Evidence received",
          additional_information_requested: "More information requested",
          external_update: "Status update",
          decision_made: "Decision",
          customer_notified: "Customer notified",
          appeal_requested: "Appeal requested",
          case_resolved: "Case resolved",
          case_closed: "Case closed"
        },
        priority: {
          urgent: "Urgent",
          high: "High",
          normal: "Normal",
          low: "Low"
        },
        case: {
          caseId: "Case {{id}}",
          loadingTitle: "Loading case",
          loadingSub: "One moment while we retrieve the case record.",
          errorTitle: "Could not load case",
          errorSub: "Check your connection and try again.",
          retry: "Retry",
          notFound: "Case not found",
          notFoundSub: "This case may have been removed or is no longer accessible.",
          goBack: "Go back",
          emptyTimeline: "No public activity yet.",
          addInformation: "Add information",
          messagePlaceholder: "Add context, details, or a follow-up\u2026",
          send: "Send",
          sendA11y: "Send information to support",
          sendHint: "Adds this to the case for the support team to read",
          sentToast: "Information added to case",
          sendError: "Could not send. Check your connection and try again.",
          appealAction: "Appeal decision",
          appealA11y: "Appeal the decision on this case",
          appealTitle: "Appeal this decision?",
          appealBody: "Submitting an appeal asks the support team to review the decision again and returns this case to the queue.",
          appealConfirm: "Submit appeal",
          appealHint: "Opens a confirmation before the case goes back to the queue",
          appealToast: "Appeal submitted",
          appealError: "Could not submit appeal. Try again later.",
          appealReason: "Appeal requested by customer from case detail.",
          acceptAction: "Accept resolution",
          acceptA11y: "Accept the resolution on this case and close it",
          acceptTitle: "Accept this resolution?",
          acceptBody: "This records the resolution as accepted and closes the case. A closed case can still be appealed.",
          acceptConfirm: "Accept and close",
          acceptHint: "Opens a confirmation before the case closes",
          acceptToast: "Resolution accepted",
          acceptError: "Could not accept the resolution. Try again later.",
          acceptNotResolved: "This case is no longer awaiting a decision.",
          acceptAlreadyClosed: "This case is already closed.",
          closedNotice: "This case is closed. Contact support to reopen it.",
          closedNoticeAppealable: "This case is closed. Appealing returns it to the queue.",
          contextOrder: "Order",
          contextListing: "Listing",
          contextPayout: "Payout",
          contextUnavailable: "{{kind}} details are not available here.",
          eventIssue: "Issue: {{type}}",
          eventEvidenceCount_one: "{{count}} item attached",
          eventEvidenceCount_other: "{{count}} items attached",
          eventAssignedTo: "Assigned to {{target}}",
          eventInfoAdded: "You added information",
          confirm: "Confirm"
        },
        ticket: {
          notFound: "Ticket not found",
          notFoundSub: "This support request may have been removed.",
          ticketId: "Ticket {{id}}",
          orderId: "Order {{id}}",
          orderLabel: "Order",
          dateLabel: "Date",
          resolution: "Resolution",
          details: "Details",
          evidence: "Evidence",
          timeline: "Timeline",
          submitted: "Request submitted",
          closeTitle: "Close this request?",
          closeBody: "This withdraws your request. You can reopen it later if the issue is not resolved.",
          closeAction: "Close request",
          closeConfirm: "Close",
          closedToast: "Request closed",
          closeError: "Could not close the request. Check your connection and try again.",
          reopenAction: "Reopen request",
          reopenedToast: "Request reopened",
          reopenError: "Could not reopen the request. Check your connection and try again.",
          viewConversation: "View conversation",
          viewOrder: "View order",
          confirm: "Confirm",
          closeA11y: "Close support request",
          reopenA11y: "Reopen support request"
        },
        conversationState: {
          aiActive: "AI assistant",
          humanQueued: "Waiting for an agent",
          humanActive: "With an agent",
          awaitingCustomer: "Waiting for you",
          resolved: "Resolved",
          closed: "Closed"
        },
        actor: {
          agentAi: "Thryftverse assistant",
          agentHuman: "Support",
          customer: "You",
          system: "System"
        },
        conversation: {
          screenTitle: "Support",
          fallbackTitle: "Support conversation",
          loadingTitle: "Loading conversation",
          loadErrorTitle: "Conversation unavailable",
          loadError: "Could not load this conversation.",
          tryAgain: "Try again",
          offlineBanner: "You're offline \u2014 messages will send when you reconnect.",
          emptyTitle: "Nothing here yet",
          emptySubtitle: "Send a message to get started.",
          composerPlaceholder: "Message support\u2026",
          composerSendA11y: "Send message",
          sendError: "Message could not be sent \u2014 try again.",
          retryError: "Could not resend \u2014 try again.",
          tapToRetry: "Tap to retry",
          retrySendA11y: "Resend message",
          loadMore: "Show more",
          loadMoreError: "Could not load more messages.",
          source: "Source",
          subtitleAi: "AI assistant",
          subtitleHumanQueued: "Waiting for an agent",
          subtitleHuman: "Support agent",
          subtitleResolved: "Resolved",
          handoff: "Talk to a person",
          handoffHint: "Adds your conversation to the support team queue",
          handoffReason: "Customer requested a human agent",
          handoffQueued: "You're in the queue \u2014 an agent will pick this up.",
          handoffError: "Could not reach an agent \u2014 try again.",
          resolvedQuestion: "Did this resolve your issue?",
          resolvedYes: "Yes, resolved",
          resolvedYesA11y: "Mark issue as resolved",
          resolvedNo: "No, still need help",
          resolvedMarked: "Marked as resolved.",
          continueHelp: "No problem \u2014 you can keep chatting here.",
          resolutionError: "Could not update \u2014 try again.",
          feedbackQuestion: "Was this answer helpful?",
          feedbackYes: "Yes",
          feedbackYesA11y: "Yes, this answer was helpful",
          feedbackNo: "No",
          feedbackNoA11y: "No, this answer was not helpful",
          feedbackThanks: "Thanks for the feedback.",
          feedbackError: "Could not send feedback \u2014 try again.",
          bannerQueued: "This conversation is queued for a support agent.",
          bannerAwaiting: "The support team is waiting for your reply.",
          bannerResolved: "This conversation is marked resolved. You can still send a message.",
          bannerClosed: "This conversation is closed."
        },
        context: {
          general: "General",
          order: "Order",
          listing: "Listing",
          payout: "Payout",
          report: "Report",
          auction: "Auction",
          coownAsset: "Co-owned item",
          catalogImport: "Catalog import",
          mediaJob: "Media job"
        },
        help: {
          searchPlaceholder: "Search help",
          searchA11y: "Search help articles",
          searching: "Searching\u2026",
          clearSearch: "Clear search",
          searchFailed: "Search failed",
          searchErrorHint: "Check your connection and try again.",
          searchEmpty: "No results for \u201C{{query}}\u201D",
          searchEmptyHint: "Try different keywords or contact support below.",
          articleId: "Article {{id}}",
          expandArticle: "Expand article",
          collapseArticle: "Collapse article",
          stillNeedHelp: "Still need help? Contact support",
          categoryBuying: "Buying",
          categorySelling: "Selling",
          categoryPayments: "Payments",
          categorySafety: "Safety",
          categoryAccount: "Account",
          categoryA11y: "Browse {{category}} help",
          recentConversations: "Recent conversations",
          recentCases: "Recent cases",
          contactSupport: "Contact support",
          contactSupportHint: "Starts a conversation with support",
          talkToPerson: "Talk to a person",
          talkToPersonHint: "Adds your conversation to the support team queue",
          trustSafety: "Trust & Safety",
          reportIllegal: "Report illegal content",
          reportIllegalSubtitle: "Notify us about content that may break the law",
          appealModeration: "Appeal a decision",
          appealModerationSubtitle: "Ask us to review a moderation action",
          legal: "Legal",
          terms: "Terms of Service",
          privacy: "Privacy Policy",
          accessibilityStatement: "Accessibility",
          blog: "Blog",
          loadError: "Could not load help.",
          retry: "Retry",
          openLinkError: "Could not open this link.",
          startError: "Could not start a conversation \u2014 try again.",
          agentError: "Could not reach an agent \u2014 try again.",
          handoffReason: "Customer requested a human agent"
        },
        orderSupport: {
          intro: "Tell us what's wrong and we'll help you sort it out.",
          topicNotReceived: "Item not received",
          topicNotReceivedDesc: "My order has not arrived within the expected timeframe.",
          topicNotAsDescribed: "Not as described",
          topicNotAsDescribedDesc: "The item condition, size, or authenticity does not match the listing.",
          topicDamaged: "Item arrived damaged",
          topicDamagedDesc: "The item was damaged during shipping or arrived broken.",
          topicWrongItem: "Wrong item sent",
          topicWrongItemDesc: "I received a different item than what I ordered.",
          topicReturn: "Request a return",
          topicReturnDesc: "I want to return the item for a refund.",
          topicPayment: "Payment issue",
          topicPaymentDesc: "There was a problem with payment or billing.",
          topicOther: "Other issue",
          topicOtherDesc: "Something else is wrong with my order.",
          detailsPlaceholder: "Describe your issue in detail\u2026",
          detailsA11y: "Support details input",
          evidence: "Evidence",
          evidenceOptional: "Evidence (optional)",
          evidenceHintPhotos: "Attach photos showing the problem.",
          evidenceHintDiscrepancy: "Attach photos showing how the item differs from the listing.",
          evidenceHintDamage: "Attach photos of the damage and original packaging.",
          evidenceHintWrongItem: "Attach photos of the item that arrived and of the label or packaging it arrived in.",
          evidenceHintAuthenticity: "Attach photos of the item itself and of its marking - a label, a hallmark, a serial number.",
          evidenceHintContents: "Attach a photo of everything that arrived, laid out, so what is absent is visible.",
          evidenceHintOptional: "Photos optional.",
          addPhoto: "Add photo",
          addPhotoCount: "Add photo ({{count}}/3)",
          addPhotoA11y: "Add evidence photo",
          removePhotoA11y: "Remove evidence photo",
          maxPhotosToast: "Attach up to 3 photos.",
          galleryPermissionToast: "Allow gallery access to upload evidence.",
          photosAttachedToast_one: "{{count}} photo attached.",
          photosAttachedToast_other: "{{count}} photos attached.",
          photoUploadError: "Unable to upload photo(s). Try again.",
          returnReason: "Why are you returning this?",
          refundAmount: "Refund amount",
          refundAmountPaid: "You paid {{amount}}. Keep the full amount or enter a partial refund.",
          refundAmountFallback: "Enter the refund amount in GBP.",
          refundAmountA11y: "Refund amount in GBP",
          refundAmountExceeds: "Enter an amount up to {{amount}}.",
          refundAmountRequired: "Enter a refund amount.",
          refundAmountInvalid: "Enter a valid amount.",
          openTicketTitle: "Open support request",
          viewTicket: "View ticket",
          whatHappensNext: "What happens next",
          guidanceNotReceived: "We'll contact the seller to confirm dispatch and tracking. If the item cannot be located, we'll work with you on a resolution.",
          guidanceNotAsDescribed: "Provide photos showing the discrepancy. We'll compare against the listing and help resolve this with the seller.",
          guidanceDamaged: "Attach photos of the damage and original packaging. We'll assess the situation and help arrange a resolution.",
          guidanceWrongItem: "Attach photos of the received item. We'll review and help coordinate a return or resolution.",
          guidanceReturn: "We'll review your return eligibility and guide you through the next steps.",
          guidancePayment: "We'll investigate the payment and billing discrepancy and correct any erroneous charges.",
          guidanceOther: "Describe the issue in detail below. Our support team will review and respond.",
          escrowHeld: "Your funds remain held in escrow while this request is open.",
          submittedTitle: "Request submitted",
          submittedTicket: "Ticket {{id}}",
          submittedNote: "You can follow updates on the case details screen.",
          sellerResponseTitle: "Next: seller response",
          sellerResponseBody: "The seller has up to 3 days to respond.",
          existingReturnTitle: "A return is already open",
          existingReturnBody: "Your message was added to support. Track the open return on the order.",
          viewReturn: "View return",
          outcomeNotReceived: "Next: We'll contact the seller to confirm dispatch.",
          outcomeNotAsDescribed: "Next: We'll compare your photos against the listing.",
          outcomeDamaged: "Next: We'll assess the damage and arrange a resolution.",
          outcomeWrongItem: "Next: We'll review the photos and coordinate a return.",
          outcomeReturn: "Next: We'll review your return eligibility.",
          outcomePayment: "Next: We'll investigate the payment discrepancy.",
          outcomeOther: "Next: Our team will review and respond.",
          viewCaseDetails: "View case details",
          submit: "Submit support request",
          submitting: "Submitting\u2026",
          submittedToast: "Support request submitted.",
          done: "Done",
          doneA11y: "Close support request"
        },
        buyerProtection: {
          protected: "You're protected",
          pending: "Protection pending",
          coverageUpTo: "Coverage up to {{amount}}",
          noFeePaid: "No buyer protection fee was paid",
          coverageDetails: "Coverage details",
          feePaid: "Protection fee paid",
          coverageAmount: "Coverage amount",
          eligibleUntil: "Eligible until",
          whatsCovered: "What's covered",
          coveredNotAsDescribed: "Item not as described",
          coveredNotReceived: "Item not received",
          coveredCounterfeit: "Counterfeit or fake items",
          coveredDamaged: "Damaged in transit",
          claimsHistory: "Claims history",
          updatedOn: "Updated {{date}}",
          claimA11y: "View claim: {{topic}}, {{status}}",
          fileClaim: "File a claim",
          formTitle: "File a protection claim",
          reasonLabel: "Reason",
          reasonPlaceholder: "e.g. Item not as described",
          reasonA11y: "Claim reason",
          reasonHint: "Briefly describe the reason for your claim",
          descLabel: "Description",
          descPlaceholder: "Describe the issue in detail\u2026",
          descA11y: "Claim description",
          descHint: "Describe the issue in detail, up to 2000 characters",
          reasonError: "Enter a reason",
          descError: "Describe the issue (at least 10 characters)",
          submitTitle: "Submit claim?",
          submitBody: "This will create a support request with our team.",
          submitConfirm: "Submit",
          cancel: "Cancel",
          submitting: "Submitting\u2026",
          submitClaim: "Submit claim",
          submittedToast: "Claim submitted.",
          submitError: "Failed to submit claim",
          errorTitle: "Couldn't load protection info",
          loadError: "Failed to load protection info",
          retry: "Try again"
        }
      },
      discovery: {
        modes: {
          discover: "Discover",
          pulse: "Pulse",
          looks: "Looks",
          activeHint: "Active {{label}} feed. Tap again to scroll to top.",
          switchHint: "Switch to the {{label}} feed"
        },
        feedback: {
          dismissA11y: "Dismiss feed controls",
          searchImage: "Search image",
          searchImageA11y: "Search image for {{title}}",
          searchImageHint: "Opens visual search seeded with this item's photo",
          notInterested: "Not interested",
          notInterestedA11y: "Not interested in {{title}}",
          notInterestedHint: "Hides this item from your recommendations and tries to save the preference; you can undo or retry",
          showLess: "Show less like this",
          showLessA11y: "Show less like {{title}}",
          showLessHint: "Lowers similar items in your feed without hiding them",
          whySeeing: "Why am I seeing this?",
          whySeeingA11y: "Why am I seeing {{title}}",
          whySeeingHint: "Shows the signals that placed this item in your feed",
          hiddenSaved: "Hidden \u2014 won't be recommended again",
          hiddenSession: "Hidden for this session",
          hiddenFailed: "Couldn't save this preference",
          hiddenQueued: "Hidden from your feed",
          sessionOnly: "Sign in to keep feed preferences",
          retrySave: "Retry saving preference",
          undoHide: "Undo hiding {{title}}",
          undo: "Undo",
          retry: "Retry"
        },
        feed: {
          pillAll: "All",
          pillNew: "New",
          moduleLooks: "Looks",
          modulePosters: "Posters",
          moduleMoodboards: "Moodboards",
          moduleCollections: "Collections",
          moduleEditorials: "Editorial",
          latestItems: "Latest items",
          moduleFailed: "{{label}} couldn't load",
          moduleFailedA11y: "{{label}} couldn't load. Tap to retry.",
          errorTitle: "Discovery unavailable",
          errorSubtitle: "We couldn't load discovery right now. Check your connection and try again.",
          filteredPageEmptyTitle: "No {{category}} in these items",
          filteredPageEmptySubtitle: "Load more items or choose another category.",
          loadMoreItems: "Load more items",
          loadingMoreItems: "Loading more items\u2026",
          filteredEmptyTitle: "No {{category}} items yet",
          filteredEmptySubtitle: "Try another category or check back soon.",
          browseAll: "Browse all",
          emptyTitle: "Nothing to explore yet",
          emptySubtitle: "New items are uploaded every day. Check back soon.",
          curatedCollections: "Curated collections",
          editorialHint: "Read the full story",
          categoryFilterA11y: "Filter by {{label}}{{personalized}}",
          categoryBarA11y: "Discovery categories",
          personalized: ", personalized",
          unavailable: "Discovery content is temporarily unavailable."
        },
        people: {
          loading: "Loading people"
        },
        grid: {
          verifiedCreator: "Verified creator",
          openLook: "Opens the look",
          openPoster: "Opens the poster",
          openMoodboard: "Opens the moodboard",
          lookA11y: "{{title}}, look by {{creator}}",
          lookA11yVerified: "{{title}}, look by {{creator}}, verified creator",
          posterA11y: "Poster by {{creator}}",
          posterA11yVerified: "Poster by {{creator}}, verified creator",
          moodboardA11y: "{{title}}, moodboard by {{curator}}"
        },
        collection: {
          a11y: "Collection: {{title}}"
        },
        filterNav: {
          title: "Search"
        }
      },
      moodboard: {
        history: {
          undo: "Undo",
          redo: "Redo",
          undoHint: "Undo your last change to this board",
          redoHint: "Redo the change you undid",
          nothingToUndo: "Nothing to undo",
          nothingToRedo: "Nothing to redo"
        },
        home: {
          loading: "Loading your moodboards",
          loadError: "We couldn't load moodboards. Try again.",
          searchPlaceholder: "Search moodboards",
          clearSearch: "Clear search",
          clearSearchHint: "Clears the search query",
          clearSearchA11y: "Clear search query",
          yourMoodboards: "Your moodboards",
          railA11y: "Your moodboards rail",
          openEditorHint: "Opens the moodboard editor",
          cardA11y: "Moodboard: {{title}}, {{count}} items",
          cardA11yBy: "Moodboard: {{title}} by {{curator}}, {{count}} items",
          itemSingular: "item",
          itemPlural: "items",
          createFirst: "Create your first moodboard",
          createWithPosterStudio: "Create moodboard with Poster Studio",
          createWithPosterStudioHint: "Opens the Poster Creator with moodboard collage templates",
          createNew: "Create a new moodboard",
          createNewBeta: "Create a new moodboard (beta)",
          createNewHint: "Opens the moodboard editor to create a new collage",
          unavailableTitle: "Moodboards unavailable",
          emptyTitle: "No moodboards yet",
          emptySubtitle: "Create a collage from your listings.",
          emptyCta: "Create a moodboard",
          offlineBanner: "Offline \u2014 moodboards aren't refreshing.",
          title: "Moodboards",
          discover: "Discover",
          noMatch: "No moodboards match '{{query}}'",
          startCreating: "Start creating",
          itemCount_one: "{{count}} item",
          itemCount_other: "{{count}} items",
          relNow: "now",
          relMin: "{{count}}m",
          relHr: "{{count}}h",
          relDay: "{{count}}d",
          relWeek: "{{count}}w",
          relMonth: "{{count}}mo",
          relYear: "{{count}}y"
        },
        editor: {
          canvasEmpty: "Moodboard canvas, empty. Add items from the picker below.",
          comments: "Comments",
          commentsHint: "View and add comments on this moodboard",
          versionHistory: "Version history",
          versionHistoryHint: "View saved versions and restore",
          collaborators: "Collaborators",
          collaboratorsHint: "Invite collaborators and manage roles",
          publishPoster: "Publish as poster",
          publishPosterHint: "Publishes this moodboard as a poster to your feed",
          unavailableTitle: "Editor unavailable",
          offlineBanner: "Offline \u2014 changes are not saved. Reconnect to persist your work.",
          startTitle: "Start your moodboard",
          startSubtitle: "Tap a listing below to begin.",
          addItems: "Add items",
          saving: "Saving\u2026",
          themeSelector: "Canvas theme selector",
          title: "Moodboard",
          canvasItems_one: "Moodboard canvas with {{count}} item. Tap an item to select it.",
          canvasItems_other: "Moodboard canvas with {{count}} items. Tap an item to select it.",
          canvasSelected_one: "Moodboard canvas with {{count}} item. Selected: {{title}}.",
          canvasSelected_other: "Moodboard canvas with {{count}} items. Selected: {{title}}."
        },
        import: {
          retryJob: "Retry import of {{name}}",
          importingJob: "Importing {{name}}, {{stage}}",
          retryHint: "Retries this upload",
          busyHint: "Upload in progress",
          removeJob: "Remove {{name}} from imports",
          removeJobHint: "Removes this item without adding it",
          stageQueued: "Queued",
          stagePreparing: "Preparing",
          stageUploading: "Uploading",
          stageFinalizing: "Finishing",
          stageAdded: "Added",
          stageFailed: "Retry",
          waitingOffline: "Waiting for connection",
          media: "media"
        },
        picker: {
          addToCanvas: "Adds this item to the center of the canvas",
          addItem: "Add {{title}}, {{price}} to moodboard"
        },
        selection: {
          cancel: "Cancel multi-select",
          cancelHint: "Exits multi-select mode",
          bringAllToFront: "Bring all to front",
          bringAllToFrontHint: "Moves all selected items above the others",
          deleteSelected: "Delete all selected",
          deleteSelectedHint: "Deletes all selected items from the canvas",
          bringToFront: "Bring to front",
          bringToFrontHint: "Moves this item above all others",
          sendToBack: "Send to back",
          sendToBackHint: "Moves this item below all others",
          commentItem: "Add a comment anchored to this item",
          removeItem: "Remove from moodboard",
          removeItemHint: "Deletes this item from the canvas",
          cancelVisible: "Cancel",
          commentLabel: "Comment",
          selectedCount_one: "{{count}} selected",
          selectedCount_other: "{{count}} selected"
        },
        source: {
          importLabel: "Import",
          listingsEmpty: "No items available to add",
          looksEmpty: "No published looks",
          looksError: "Couldn\u2019t load your looks",
          looksAddError: "Couldn\u2019t add this look",
          retry: "Retry",
          offlineNote: "Offline \u2014 uploads start when you reconnect",
          addLook: "Adds this look to the center of the canvas",
          retryLooks: "Retry loading looks",
          retryLooksHint: "Fetches your published looks again",
          importMedia: "Import photos or videos",
          importMediaHint: "Opens your photo library to add media to the canvas",
          addLookA11y: "Add look {{title}} to moodboard",
          tabListings: "Listings",
          tabLooks: "Looks",
          tabPhotos: "Photos",
          tabHint: "Shows {{tab}} you can add to the canvas"
        },
        sync: {
          compareVersions: "Compare versions",
          dismissConflict: "Dismiss conflict notice",
          retrySync: "Retry sync",
          retrySyncHint: "Pushes queued changes to the server again",
          compare: "Compare",
          saveFailed: "Couldn't save",
          retry: "Retry",
          synced: "Synced",
          saving: "Saving\u2026",
          conflict: "Your changes conflict with the latest version",
          ok: "OK"
        },
        theme: {
          selectedSuffix: ", selected",
          setHint: "Sets the canvas background theme",
          a11y: "Theme: {{label}}{{selected}}"
        },
        canvas: {
          videoItem: "video item",
          toggleSelection: "Tap to toggle selection.",
          pauseVideo: "Pause video",
          pauseVideoHint: "Pauses playback and returns to the poster frame",
          kindItem: "item",
          selectedState: "Selected.",
          tapToSelectState: "Tap to select.",
          itemA11yMulti: "Canvas {{kind}}: {{title}}, {{price}}. {{state}} Multi-select mode.",
          itemA11y: "Canvas {{kind}}: {{title}}, {{price}}. {{state}} Drag to move, pinch to resize, rotate with two fingers. Long-press for layer order.",
          dragHint: "Drag to move, pinch to resize, rotate with two fingers. Long-press for layer order.",
          playVideo: "Play video",
          playVideoHint: "Plays the video muted on a loop"
        },
        hooks: {
          notFound: "This moodboard could not be found.",
          untitled: "Untitled moodboard",
          loadError: "We couldn't load the moodboard editor. Try again.",
          verifyFailed: "We couldn't verify the latest board state. Your canvas may be out of date \u2014 retry sync when you're back online.",
          conflictUpdated: "Another edit changed this board. Your canvas has been updated to the latest version.",
          forbidden: "You no longer have permission to edit this board. Your unsaved work is preserved locally.",
          published: "Published as poster",
          publishFailed: "Could not publish",
          notReady: "The moodboard is not ready yet.",
          importFailed: "Import failed."
        },
        sheets: {
          collaborators: "Collaborators",
          retry: "Retry",
          noCollaborators: "No collaborators yet.",
          remove: "Remove",
          removeMember: "Remove member",
          pendingInvites: "Pending invites",
          revoke: "Revoke",
          revokeInvite: "Revoke invite",
          newInvite: "New invite",
          invite: "Invite",
          shareToken: "Share this token",
          copy: "Copy",
          comments: "Comments",
          commentsLoadError: "Could not load comments",
          noComments: "No comments yet",
          retryComments: "Retry loading comments",
          addComment: "Add a comment",
          commentInput: "Comment input",
          sendComment: "Send comment",
          send: "Send",
          reportComment: "Report comment",
          reportCommentHint: "Reports this comment for review",
          deleteComment: "Delete comment",
          versions: "Version history",
          restore: "Restore",
          noVersions: "No versions saved yet",
          conflictTitle: "Resolve conflict",
          identical: "Versions are identical",
          dismiss: "Dismiss",
          keepMine: "Keep my version",
          keepServer: "Keep server version"
        }
      },
      verification: {
        title: "Verification",
        status: {
          loadErrorTitle: "Couldn't load your verification status",
          loadErrorBody: "Check your connection and try again.",
          retry: "Try again",
          signInTitle: "Sign in to verify",
          signInBody: "Verification is linked to your account. Sign in to continue.",
          signInAction: "Sign in"
        },
        banner: {
          verifiedTitle: "Verified",
          verifiedDescription: "Identity document verified",
          unverifiedTitle: "Unverified",
          unverifiedDescription: "Verify your identity with a government document to get the trust badge"
        },
        steps: {
          sectionTitle: "Verification steps",
          emailTitle: "Email verified",
          emailConfirmed: "Confirmed",
          emailPending: "Pending \u2014 check your inbox",
          emailValueConfirmed: "Confirmed",
          emailValuePending: "Pending",
          identityTitle: "Identity verification",
          identitySubtitleVerified: "ID verified",
          identitySubtitlePending: "Verification under review",
          identitySubtitleRejected: "Verification declined \u2014 you can resubmit",
          identitySubtitleExpired: "Verification expired \u2014 renew to keep selling",
          identitySubtitleStart: "Verify your identity with a government document",
          identityValueVerified: "Verified",
          identityValuePending: "Pending",
          identityValueRejected: "Resubmit",
          identityValueExpired: "Renew",
          identityValueStart: "Start"
        },
        kyc: {
          identityTitle: "Your details",
          reviewTitle: "Review",
          cancelA11y: "Cancel verification",
          cancelA11yHint: "Cancels the verification process and returns to the status view",
          fullNameLabel: "Full legal name",
          fullNamePlaceholder: "As shown on your ID",
          fullNameA11y: "Legal full name",
          dobLabel: "Date of birth",
          dobPlaceholder: "DD/MM/YYYY",
          dobA11y: "Date of birth",
          dobHint: "Format: DD/MM/YYYY",
          providerNote: "Stripe handles your ID document and selfie capture in a secure browser flow.",
          continueToReview: "Continue",
          continueToReviewA11y: "Continue to review",
          reviewName: "Name",
          reviewDob: "Date of birth",
          privacyNote: "Your data is encrypted and used only for identity verification. It is deleted after review.",
          back: "Back",
          backToIdentityA11y: "Back to your details",
          submit: "Verify identity",
          submitA11y: "Submit verification"
        },
        dac7: {
          sectionTitle: "Tax information (DAC7)",
          rowTitle: "DAC7 tax details",
          rowCompleted: "Tax information provided \xB7 {{country}}",
          rowRequired: "Required for EU sellers under DAC7 regulation",
          detailsTitle: "Tax details",
          cancelA11y: "Cancel",
          cancelA11yHint: "Cancels and returns to the status view",
          infoBanner: "Under the EU DAC7 directive, digital platforms must report seller tax information. This data is shared with EU tax authorities.",
          tinLabel: "Tax identification number (TIN)",
          tinPlaceholder: "Your TIN / National Insurance number",
          countryLabel: "Country of tax residence",
          countrySelectA11y: "Select {{code}}",
          confirmLabel: "I confirm this tax information is accurate and complete",
          confirmA11y: "Confirm tax information is accurate",
          cancel: "Cancel",
          cancelActionA11y: "Cancel tax information entry",
          save: "Save",
          saveA11y: "Save tax information",
          reviewTitle: "Review"
        },
        footer: {
          trustBanner: "Verification builds trust with buyers and unlocks higher selling limits. Your data is encrypted and never shared publicly.",
          guidePrefix: "Questions? Read our ",
          guideLink: "verification guide",
          guideSuffix: "."
        }
      },
      poster: {
        viewer: {
          answerFailed: "Couldn't send your answer",
          answerHint: "Answer the question",
          answerSubmitted: "Answer sent",
          archiveFailed: "Couldn't archive this story",
          archivedToast: "Story archived",
          captionCollapse: "Collapse caption",
          captionExpand: "Expand caption",
          captionHint: "Toggles caption expansion",
          captionMore: " \u2026 more",
          close: "Close",
          closeHint: "Closes the story viewer",
          closeViewer: "Close story viewer",
          collapseCaption: "Collapse caption",
          expandCaption: "Expand caption",
          copyLinkFailed: "Couldn't copy link",
          correctAnswer: "Correct!",
          incorrectAnswer: "Incorrect",
          deleteTitle: "Delete story?",
          deleteBody: "This will permanently remove your poster story.",
          deleteConfirm: "Delete",
          deleteFailed: "Failed to delete story",
          deletedToast: "Story deleted",
          frameOfTotal: "Frame {{index}} of {{total}}",
          frameProgress: "Frame {{index}} of {{total}}{{paused}}",
          pausedState: ", paused",
          hoursAgo: "{{count}}h ago",
          hoursLeft: "{{count}}h left",
          linkCopied: "Link copied",
          loadFailedBody: "Check your connection and try again.",
          loadFailedTitle: "Couldn't load this story",
          mediaErrorTitle: "Couldn't load this media",
          minutesAgo: "{{count}}m ago",
          minutesLeft: "{{count}}m left",
          missingBody: "This story is no longer available.",
          missingTitle: "Story not found",
          more: " \u2026 more",
          moreOptions: "More options",
          moreOptionsHint: "Opens story options",
          mute: "Mute video",
          muteHint: "Toggles video audio",
          nextFrame: "Next frame",
          nextFrameHint: "Skips to the next frame",
          noStories: "No stories available",
          nowViewing: "Now viewing {{creator}}, {{frame}}",
          offlineBody: "You're offline. Reconnect to watch this story.",
          offlineTitle: "You're offline",
          openProfileA11y: "Open {{name}}'s profile",
          openProfileHint: "Opens the creator's profile",
          paused: "Paused",
          photoPermission: "Allow photo access in Settings to save media",
          pollA11y: "Poll: {{question}}",
          prevFrameHint: "Goes back to the previous frame",
          previousFrame: "Previous frame",
          productUnavailable: "This product is no longer available",
          questionA11y: "Question: {{question}}",
          quizA11y: "Quiz: {{question}}",
          reactionFailed: "Couldn't send reaction",
          reactionRemoveFailed: "Couldn't remove reaction",
          reactionSent: "Reaction sent",
          replyFailed: "Couldn't send reply",
          replySent: "Reply sent",
          resumed: "Resumed",
          retryMedia: "Try again",
          retryMediaHint: "Retries loading this media",
          saveFailed: "Couldn't save to camera roll",
          saveUnavailable: "Media isn't available to save",
          savedToCameraRoll: "Saved to camera roll",
          savedToast: "Saved",
          styleVoteA11y: "Style vote: {{question}}",
          tryAgain: "Try again",
          tryAgainHint: "Retries loading the story",
          unmute: "Unmute video",
          unsavedToast: "Removed from saved",
          viewProfileA11y: "View {{username}}'s profile",
          viewProfileHint: "Opens this person's profile",
          viewTaggedProduct: "Opens the tagged product",
          voteFailed: "Couldn't submit vote",
          voteHint: "Tap to vote",
          voteSubmitted: "Vote submitted"
        },
        activity: {
          backHint: "Returns to the previous screen",
          backLabel: "Back",
          completion: "Completion",
          engagement: "Engagement",
          emptyTitle: "No activity yet",
          emptyHint: "When people view and interact with your story, you'll see them here.",
          empty: {
            viewers: {
              title: "No views yet",
              hint: "Views will appear here once people watch your story."
            },
            reactions: {
              title: "No reactions yet",
              hint: "Reactions will appear here as people react."
            },
            stickers: {
              title: "No sticker interactions yet",
              hint: "Poll votes, quiz answers, and question responses will appear here."
            },
            replies: {
              title: "No replies yet",
              hint: "Replies will appear here as people reply."
            }
          },
          frameLabel: "Frame {{index}}",
          framesViewed_one: "{{count}} frame viewed",
          framesViewed_other: "{{count}} frames viewed",
          loadFailed: "Could not load activity",
          loadFailedHint: "Check your connection and try again.",
          mostActiveAt: "Most active at {{time}}",
          peakTimes: "Peak times",
          peakTimesA11y: "Peak times chart showing when your audience is most active by hour",
          perFrameEngagement: "Per-frame engagement",
          reacted: "reacted {{reaction}}",
          reactedA11y: "{{user}} reacted {{reaction}}",
          reactionsTab: "Reactions",
          repliedA11y: "{{user}} replied: {{body}}",
          repliesTab: "Replies",
          retryHint: "Reloads story activity data",
          retryLabel: "Refresh activity",
          showing: "Showing {{tab}}",
          stickersTab: "Stickers",
          summaryA11y: "Story summary: {{viewers}} viewers, {{reactions}} reactions, {{replies}} replies, {{engagement}}% engagement rate{{completion}}",
          summaryCompletionA11y: ", {{value}}% completion",
          tabA11y: "{{label}} ({{count}})",
          tabHint: "Switches to {{label}} view",
          timeDays: "{{count}}d",
          timeHours: "{{count}}h",
          timeMinutes: "{{count}}m",
          timeNow: "now",
          title: "Story Activity",
          viewersTab: "Viewers",
          votedA11y: "{{user}} voted in a style vote",
          votedInStylePoll: "voted in a style poll"
        },
        archive: {
          archivedPill: "Archived",
          backHint: "Returns to the previous screen",
          backLabel: "Back",
          cardA11y: "Story with {{frames}} frames, {{status}}, {{views}} views",
          cardHint: "Opens this story in the viewer",
          clearSearch: "Clear search",
          daysAgo: "{{count}}d ago",
          deleteFailed: "Failed to delete story",
          deleteHint: "Deletes this story",
          deleteLabel: "Delete story",
          deleteMessage: "This will permanently remove your poster story.",
          deleteTitle: "Delete story?",
          emptySearchSubtitle: "Try a different search term or clear the search.",
          emptySearchTitle: "No stories match '{{query}}'",
          empty: {
            all: {
              title: "No stories yet",
              subtitle: "Your published and archived stories will appear here."
            },
            active: {
              title: "No active stories",
              subtitle: "Your active stories will appear here while they are live."
            },
            archived: {
              title: "No archived stories",
              subtitle: "Archived stories will appear here after 24 hours."
            },
            highlights: {
              title: "No highlights yet",
              subtitle: "Create highlights from your archived stories to pin them to your profile."
            }
          },
          expiredPill: "Expired",
          filterActive: "Active ({{count}})",
          filterAll: "All ({{count}})",
          filterArchived: "Archived ({{count}})",
          filterHighlights: "Highlights ({{count}})",
          highlightA11y_one: "Highlight: {{title}}, {{count}} frame",
          highlightA11y_other: "Highlight: {{title}}, {{count}} frames",
          highlightHint: "Opens this highlight in the viewer",
          highlightPill: "Highlight",
          hoursAgo: "{{count}}h ago",
          hoursLeft: "{{count}}h left",
          justNow: "just now",
          loadFailed: "Could not load archive",
          loadFailedHint: "Check your connection and try again.",
          minutesAgo: "{{count}}m ago",
          retryHint: "Reloads the archive",
          retryLabel: "Retry loading",
          searchPlaceholder: "Search stories",
          showing: "Showing {{filter}}",
          storyDeleted: "Story deleted",
          textStory: "Text story",
          title: "My Poster Archive",
          weeksAgo: "{{count}}w ago",
          newHighlight: "New",
          newHighlightA11y: "New highlight",
          newHighlightHint: "Create a highlight from your story frames"
        },
        highlight: {
          closeHint: "Closes the highlight viewer",
          closeLabel: "Close highlight",
          empty: "This highlight has no frames",
          frameA11y: "Frame {{index}} of {{total}}",
          loadFailed: "Could not load highlight",
          mediaError: "Unable to load media",
          mediaRetryHint: "Retries loading the media",
          mediaRetryLabel: "Retry loading media",
          nextFrame: "Next frame",
          prevFrame: "Previous frame",
          retryHint: "Retries loading the highlight data",
          retryLabel: "Retry loading highlight",
          seekHint: "Drag to seek through the video",
          seekLabel: "Seek video"
        },
        highlightCreate: {
          closeHint: "Closes the highlight creator",
          coverBadge: "Cover",
          coverCurrentA11y: "Current cover frame",
          coverSelectorLabel: "Cover selector \u2014 choose a frame for the cover",
          coverSet: "Cover image set",
          coverSetA11y: "Set cover to this frame",
          coverThumbHint: "Sets this frame as the highlight cover",
          createBtn: "Create",
          createFailed: "Failed to create highlight",
          createHint: "Creates the highlight from selected frames",
          createLabel: "Create highlight",
          created: "Highlight created",
          deselectFrame: "Deselect frame",
          emptyHint: "Publish stories first, then create a highlight from them.",
          emptyTitle: "No stories to select",
          frameDeselected: "Frame deselected, {{count}} total selected",
          frameHint: "Selects this frame for the highlight. Long-press to set as cover.",
          frameSelected: "Frame selected, {{count}} total selected",
          framesRequired: "Select at least one frame",
          framesSelected_one: "{{count}} frame selected",
          framesSelected_other: "{{count}} frames selected",
          loadFailed: "Could not load stories",
          loadFailedHint: "Check your connection and try again.",
          nameHint: "Enter a title for your highlight",
          nameLabel: "Highlight title",
          namePlaceholder: "Highlight name",
          nameRequired: "Give your highlight a name",
          selectFrame: "Select frame",
          signInRequired: "Sign in to create highlights",
          tapToAdd: "Tap frames to add them",
          textFrame: "Text",
          title: "New Highlight"
        },
        highlights: {
          newHint: "Creates a new highlight from your stories",
          newLabel: "Create new highlight",
          newTile: "New",
          railLabel: "Story highlights",
          tileA11y_one: "Highlight: {{title}}, {{count}} frame",
          tileA11y_other: "Highlight: {{title}}, {{count}} frames",
          tileHint: "Opens this highlight in the viewer"
        },
        options: {
          archiveStory: "Archive story",
          closeMenu: "Close menu",
          copyLink: "Copy link",
          deleteStory: "Delete story",
          menuLabel: "Story options menu",
          reportStory: "Report story",
          saveToCameraRoll: "Save to camera roll",
          saveToCameraRollHint: "Downloads the published media to your device"
        },
        replyBar: {
          activity: "Activity",
          activityA11y_one: "View story activity, {{count}} viewer",
          activityA11y_other: "View story activity, {{count}} viewers",
          activityA11yNone: "View story activity",
          activityHint: "Views story activity and insights",
          inputHint: "Type a reply and press send",
          inputLabel: "Reply to story",
          placeholder: "Send message",
          quickReplyA11y: "Quick reply: {{text}}",
          quickReplyHint: "Send this quick reply",
          quickReplySent: "Quick reply sent",
          reactionA11y: "{{reaction}} reaction",
          reactionHint: "Toggle this reaction on the story",
          reactionRemoved: "{{reaction}} reaction removed",
          reactionSent: "{{reaction}} reaction sent",
          saveHint: "Bookmarks this story for later viewing",
          saveLabel: "Save story",
          sendHint: "Sends your reply",
          sendLabel: "Send reply",
          sendingLabel: "Sending reply",
          shareHint: "Opens share sheet",
          shareLabel: "Share story",
          showReactions: "Show reactions",
          showReactionsHint: "Opens quick reaction options",
          unsaveLabel: "Remove from saved",
          viewerCount_one: "{{count}} viewer",
          viewerCount_other: "{{count}} viewers"
        },
        stickers: {
          alreadyVoted: "Already voted",
          answerHint: "Type a reply to this question sticker",
          answerLabel: "Type your answer",
          answerPlaceholder: "Type your answer...",
          answerSent: "Answer sent",
          closeInteraction: "Close sticker interaction",
          correct: "Correct!",
          incorrect: "Incorrect",
          optionA11y: "{{label}}, {{percentage}}%",
          poll: "Poll",
          question: "Question",
          quiz: "Quiz",
          sendAnswer: "Send answer",
          sticker: "Sticker",
          styleVote: "Style Vote",
          tapToVote: "Tap to vote",
          voteCount_one: "{{count}} vote",
          voteCount_other: "{{count}} votes"
        },
        stickerLayer: {
          duplicate: "Duplicate",
          front: "Bring to front",
          back: "Send to back",
          lock: "Lock",
          flip: "Flip",
          border: "Toggle border",
          menuTitle: "Edit sticker",
          selected: "Sticker selected",
          reset: "Sticker position reset",
          sticker: "Sticker",
          hint: "Drag to move, pinch to resize, double-tap to reset, long-press for options",
          deleted: "Sticker deleted",
          deleteLabel: "Delete sticker",
          deleteHint: "Removes this sticker from the frame"
        },
        reactions: {
          love: "Love",
          fire: "Fire",
          style: "Style",
          want: "Want",
          wow: "Wow",
          laugh: "Laugh"
        },
        quickReplies: {
          loveThis: "Love this!",
          fire: "Fire!",
          amazing: "Amazing!",
          link: "Link?",
          wantThis: "Want this"
        }
      },
      groups: {
        info: {
          notFound: "Group not found"
        },
        members: {
          title: "Members",
          totalCount_one: "{{count}} member",
          totalCount_other: "{{count}} members",
          searchPlaceholder: "Search members",
          viewProfileA11y: "View profile for {{name}}",
          longPressHint: "Long press for member actions",
          youCreator: "You \xB7 Creator",
          creator: "Creator",
          you: "You",
          unknownUser: "Member",
          addMembers: "Add members",
          emptySearch: "No members found",
          roles: {
            owner: "Owner",
            admin: "Admin",
            member: "Member"
          },
          actions: {
            promote: "Promote to admin",
            demote: "Demote to member",
            remove: "Remove member",
            transfer: "Transfer ownership"
          },
          removeTitle: "Remove member?",
          removeMessage: "Remove {{name}} from this group?",
          removeConfirm: "Remove",
          removeA11y: "Remove {{name}} from group",
          removed: "Member removed",
          removeFailed: "Could not remove member. Try again.",
          promoteTitle: "Promote to admin?",
          promoteMessage: "{{name}} will be able to manage members, edit group info, and remove others.",
          promoteConfirm: "Promote",
          promoted: "{{name}} is now an admin.",
          promoteFailed: "Could not promote member.",
          demoteTitle: "Demote admin?",
          demoteMessage: "{{name}} will no longer have admin privileges.",
          demoteConfirm: "Demote",
          demoted: "{{name}} is now a member.",
          demoteFailed: "Could not demote member.",
          transferTitle: "Transfer ownership?",
          transferMessage: "You will no longer be the owner. {{name}} will become the new group owner and have full control.",
          transferConfirm: "Transfer",
          transferred: "Ownership transferred to {{name}}.",
          transferFailed: "Could not transfer ownership.",
          leaveTitle: "Leave group?",
          leaveMessage: "You will be removed from this group on all devices. Other members will keep their copy.",
          leaveConfirm: "Leave group",
          leaveShort: "Leave",
          left: "You left the group",
          leaveFailed: "Could not leave group. Try again.",
          authRequired: "Authentication required",
          searchFailed: "Could not search for people. Try again.",
          addedCount_one: "{{count}} member added",
          addedCount_other: "{{count}} members added",
          addFailed: "Could not add members. Try again."
        },
        permissions: {
          title: "Group permissions",
          intro: "Owners and admins retain access. Changes apply to the whole group.",
          readOnlyNotice: "You can review these settings, but only an owner or admin can change them.",
          offlineNotice: "Offline \u2014 reconnect to change permissions.",
          loadingA11y: "Loading group permissions",
          loadFailed: "Could not load group permissions",
          loadFailedOfflineSub: "You are offline. Reconnect to view and change group permissions.",
          loadFailedSub: "Check your connection, then try again.",
          updated: "Permission updated",
          updateFailed: "Could not update this permission",
          updateUnknown: "Could not confirm the change. Check your connection and try again.",
          scope: {
            everyone: "Everyone",
            adminsOnly: "Admins only"
          },
          items: {
            editGroupInfo: {
              title: "Edit group info",
              description: "Change the name, description and group photo."
            },
            sendMessages: {
              title: "Send messages",
              description: "Choose whether the group is collaborative or announcement-only."
            },
            addMembers: {
              title: "Add and invite members",
              description: "Add people directly or create a group invite link."
            }
          }
        }
      },
      agents: {
        builder: {
          titleCreate: "Create agent",
          titleEdit: "Edit agent",
          publish: {
            ready: "Ready to publish",
            missingForPublish: "Add instructions (20+ chars), a model, and reply access to publish.",
            missingForDraft: "Name and description are required to save a draft.",
            issuesFound: "Issues found",
            valid: "Valid",
            validate: "Validate",
            validateA11y: "Run preflight validation",
            revalidate: "Re-validate",
            saveDraft: "Save draft",
            saveDraftOnly: "Save as draft",
            action: "Publish"
          },
          publishAgain: "Save & publish",
          published: "Agent published",
          draftSaved: "Draft saved",
          saveFailed: "Could not save this agent.",
          saveOffline: "You're offline. Reconnect to save this agent.",
          offlineBanner: "You're offline \u2014 changes won't save until you reconnect.",
          loadFailed: "Couldn't load this agent",
          loadFailedSub: "Check your connection and try again.",
          loadFailedOfflineSub: "Reconnect to load this agent.",
          nameError: "Use at least 2 characters.",
          instructionError: "Add enough direction for consistent answers (20 characters minimum).",
          steps: {
            identity: "Identity",
            identityDetail: "What people will see in chat.",
            purpose: "Purpose",
            purposeDetail: "What should this agent do?",
            behaviour: "Behaviour",
            behaviourDetail: "How and when it joins, and its voice.",
            modelPermissions: "Model & permissions",
            modelPermissionsDetail: "The AI model and what this agent can access."
          },
          fields: {
            name: "Name",
            namePlaceholder: "e.g. Archive stylist",
            nameA11y: "Agent name",
            shortDescription: "Short description",
            descriptionPlaceholder: "What can this agent help with?",
            descriptionA11y: "Agent description",
            commandHint: "Command hint",
            commandHintA11y: "Agent command hint",
            model: "Model",
            modelCaution: "Changing the model changes how it answers.",
            providerKey: "Provider key",
            providerKeyCaution: "Keep the platform key unless you run your own provider.",
            platformKey: "Platform key",
            platformKeyDetail: "Runs on Thryftverse infrastructure and billing",
            reasoningEffort: "Reasoning effort",
            conversationContext: "Conversation context",
            recentTurns: "Recent turns",
            historyLimit: "History limit",
            triggerMode: "How it joins",
            tone: "Tone",
            responseLength: "Response length",
            conversationStarters: "Conversation starters",
            starterOnePlaceholder: "Find the strongest option in this chat",
            starterOneA11y: "First conversation starter",
            starterTwoPlaceholder: "Summarise the decisions so far",
            starterTwoA11y: "Second conversation starter",
            plannedCapabilities: "Planned capabilities",
            plannedHint: "Takes effect when connected.",
            activeCapabilities: "Active capabilities",
            alwaysCaution: "Always ask before acting",
            category: "Category",
            permissions: "Permissions",
            instructionsPlaceholder: "Describe what this agent should do, its voice, and what it should never do.",
            instructionsA11y: "Agent instructions",
            instructionsCounter: "{{count}} / {{max}}",
            mentionPreview: "Joins when mentioned"
          },
          capabilities: {
            "profile.read_public": "Read your public profile",
            "profile.read_private_preferences": "Read your preferences",
            "closet.read": "Read your closet",
            "saved.read": "Read your saved items",
            "looks.read": "Read your looks",
            "listings.read_own": "Read your listings",
            "orders.read": "Read your orders",
            "wallet.read_balance": "Read your balance",
            "chat.read_current": "Read the current chat",
            "chat.read_selected_history": "Read selected chat history",
            "search.run": "Search",
            "profile.draft_edit": "Draft a profile edit",
            "listing.create_draft": "Draft a listing",
            "listing.draft_edit": "Draft a listing edit",
            "look.create_draft": "Draft a look",
            "poster.create_draft": "Draft a poster",
            "chat.draft_reply": "Draft a reply",
            "offer.draft": "Draft an offer",
            "collection.create_draft": "Draft a collection",
            "chat.send": "Send messages",
            "listing.publish": "Publish listings",
            "look.publish": "Publish looks",
            "poster.publish": "Publish posters",
            "profile.apply_edit": "Apply a profile edit",
            "offer.send": "Send offers",
            "auction.bid": "Place bids",
            "auction.buy_now": "Buy now",
            "coown.place_order": "Place co-own orders",
            "wallet.convert": "Convert balance",
            "wallet.withdraw": "Withdraw balance",
            "payment.confirm": "Confirm payments",
            "account.change_security": "Change security settings"
          },
          tones: {
            focused: "Focused",
            warm: "Warm",
            expert: "Expert"
          },
          lengths: {
            concise: "Concise",
            balanced: "Balanced",
            detailed: "Detailed"
          },
          efforts: {
            low: "Low",
            medium: "Medium",
            high: "High"
          },
          categories: {
            assistant: "Assistant",
            styling: "Styling",
            commerce: "Commerce",
            moderation: "Moderation",
            safety: "Safety",
            automation: "Workflow"
          }
        },
        detail: {
          title: "Agent details",
          loadFailed: "Couldn't load this agent",
          loadFailedSub: "Check your connection and try again.",
          loadFailedOfflineSub: "Reconnect to load this agent.",
          notFound: "Agent not found",
          notFoundSub: "It may have been deleted or is no longer available.",
          yourAgent: "Your agent",
          platformAgent: "Thryftverse agent",
          statusLimited: "Limited runtime",
          statusSetupNeeded: "Setup required",
          providerNotConfigured: "Provider not configured",
          howItJoins: "How it joins",
          invocationAlways: "Every message",
          voice: "Voice",
          voiceQuality: "Voice & quality",
          model: "Model",
          access: "Access",
          noAdditionalAccess: "No additional access",
          supportedConversations: "Supported conversations",
          contextAllChats: "All supported chats",
          contextDirectAndGroup: "Direct and group chats",
          contextGroupChats: "Group chats",
          contextMarketplaceChats: "Marketplace chats",
          allChatContexts: "All supported chats",
          connectedChats: "Connected chats",
          connected: "Connected",
          connectToChat: "Connect to chat",
          connectFailed: "Failed to connect agent. Try again.",
          removeFromChat: "Remove",
          removeTitle: "Remove agent?",
          removeMessage: "Remove this agent from the chat?",
          removeConfirm: "Remove",
          removeFailed: "Failed to remove agent. Try again.",
          removed: "Agent removed",
          rollbackTitle: "Roll back agent?",
          rollbackMessage: "Restore the previous published version?",
          rollbackConfirm: "Roll back",
          rollbackA11y: "Roll back to the previous version",
          rollbackFailed: "Could not roll back. Try again.",
          rollbackDone: "Rolled back",
          playground: "Playground",
          playgroundFailed: "Test failed. Check your provider connection and try again.",
          testMessagePlaceholder: "Test message",
          runTest: "Run test",
          running: "Running",
          runtimeUnavailable: "Runtime unavailable",
          untitledGroup: "Untitled group",
          versions: "Versions",
          versionNumber: "v{{version}}",
          loadingVersions: "Loading versions",
          noVersions: "No previous versions",
          messagesCount: "{{count}} messages",
          memberCount: "{{count}} members",
          tokens: "Tokens",
          tokensBreakdown: "{{input}} in \xB7 {{output}} out",
          confidence: "Confidence",
          clear: "Clear",
          clearPlayground: "Clear playground",
          permissions: {
            reply_in_chat: "Reply in chat",
            read_messages: "Read messages",
            send_messages: "Send messages",
            moderate_chat: "Moderate chat"
          }
        },
        directory: {
          title: "Agents",
          createA11yAi: "Create an AI agent",
          createA11ySpecialist: "Create a specialist agent",
          createPrivate: "Create a private agent",
          yourAgents: "Your agents",
          yourAgentsA11y: "Open your agents",
          yourAgentsHint: "View and manage your custom agents",
          publishedCount: "{{count}} published",
          statusReady: "Ready",
          statusSetup: "Setup required",
          loadFailed: "Couldn't load agents",
          loadFailedSub: "Check your connection and try again.",
          loadFailedOfflineSub: "Reconnect to browse agents.",
          emptyTitle: "No agents here yet",
          emptySubtitle: "Choose another specialty.",
          viewA11y: "View {{name}}",
          viewHint: "Opens the agent detail screen",
          categories: {
            all: "All",
            assistant: "Assist",
            styling: "Style",
            commerce: "Commerce",
            safety: "Safety",
            moderation: "Moderate",
            automation: "Workflow"
          }
        },
        groupMgmt: {
          title: "Chat agents",
          connectedDescription: "Connected to this chat",
          sectionConnected: "Connected",
          sectionAvailable: "Available",
          agentConnected: "Agent connected",
          agentRemoved: "Agent removed",
          connectA11y: "Connect {{name}} to this chat",
          removeA11y: "Remove {{name}} from this chat",
          changeNotApplied: "The change was not applied. Try again.",
          changeUnknown: "Could not confirm the change. Reload agents to check the result.",
          removeMessage: "Remove this agent from the chat?",
          emptyTitle: "No agents configured",
          emptySubtitle: "No agents are ready to connect.",
          loadFailedOfflineSub: "Reconnect to manage chat agents."
        },
        myBots: {
          title: "Your agents",
          createA11y: "Create agent",
          sections: {
            published: "Published",
            drafts: "Drafts",
            disabled: "Disabled"
          },
          emptyTitle: "No agents yet",
          emptyNote: "Create one to start.",
          emptyBody: "Build a private agent for your chats.",
          emptyCta: "Create agent",
          offlineNote: "You're offline",
          loadFailed: "Couldn't load your agents",
          loadFailedSub: "Check your connection and try again.",
          loadFailedOfflineSub: "Reconnect to see your agents.",
          rowDraft: "Draft",
          rowChats: "{{count}} chats",
          rowModelFallback: "Default model",
          rowSetupNeeded: "Provider setup needed",
          viewA11y: "View {{name}}",
          editA11y: "Edit agent",
          deleteA11y: "Delete agent",
          deleteTitle: "Delete agent?",
          deleteMessage: "This permanently removes the agent.",
          deleteFailed: "Failed to delete agent",
          deleted: "Agent deleted"
        }
      },
      supportMedia: {
        label: "Attachments",
        addPhoto: "Add photo",
        addDocument: "Add PDF",
        addPhotoA11y: "Add evidence photo",
        addDocumentA11y: "Add evidence PDF",
        retryA11y: "Retry upload for {{name}}",
        removeA11y: "Remove attachment {{name}}",
        uploading: "Uploading\u2026",
        count_one: "{{count}} of {{max}} attached",
        count_other: "{{count}} of {{max}} attached",
        maxToast: "Attach up to {{max}} files.",
        galleryPermission: "Allow photo access to upload evidence.",
        cameraPermission: "Allow camera access to capture evidence.",
        camera: "Camera",
        addCameraA11y: "Capture evidence photo",
        documentError: "Could not open the document picker.",
        attachedToast_one: "{{count}} file attached.",
        attachedToast_other: "{{count}} files attached.",
        uploadFailed: "Could not upload the file. Try again.",
        someFailedToast: "Some files could not be uploaded. Retry or remove them.",
        submitEvidence: "Attach to case",
        addEvidence: "Add evidence",
        evidenceAddedToast: "Evidence added.",
        documentRow: "Document",
        errors: {
          tooLarge: "This file is too large.",
          unsupportedType: "This file type is not supported.",
          unauthorized: "Sign in again to upload files.",
          network: "Check your connection and try again.",
          server: "The server could not accept the upload. Try again.",
          rejected: "This file could not be verified. Try a different file.",
          unknown: "Upload failed. Try again."
        }
      },
      photoEnhance: {
        title: "Enhance Photo",
        empty: {
          title: "No photo selected",
          body: "Choose a photo from the listing flow to enhance."
        },
        offline: {
          notice: "Offline \u2014 enhancement requires a connection",
          applyError: "You appear to be offline. Check your connection and try again."
        },
        stage: {
          preparing: "Preparing\u2026",
          backgroundRemoval: "Removing background\u2026",
          colorCorrection: "Correcting colour\u2026",
          autoCrop: "Cropping and centring\u2026",
          backgroundReplace: "Replacing background\u2026",
          processing: "Processing\u2026"
        },
        summary: {
          backgroundRemoval: "Background removed, item preserved.",
          colorCorrection: "Colours adjusted for accuracy.",
          backgroundReplace: "Background replaced with a new scene.",
          generic: "Photo enhanced."
        },
        disclosure: {
          standardEditing: "Standard editing",
          aiAssisted: "AI-assisted edit",
          aiGenerated: "AI-generated",
          edited: "Edited"
        },
        checking: "Checking availability\u2026",
        unavailable: {
          title: "Not yet available",
          body: "AI photo enhancement is being prepared. Your original photo is unchanged \u2014 you can still use it in your listing.",
          retry: "Check again",
          applyError: "AI photo enhancement is not available right now."
        },
        error: {
          title: "Something went wrong",
          retry: "Try again",
          generic: "Enhancement failed."
        },
        outcomeUnknown: {
          title: "Check result",
          body: "The connection dropped during enhancement. The job may still be processing.",
          dropped: "The connection dropped. The enhancement may still be processing.",
          retry: "Retry safely"
        },
        actions: {
          cancel: "Cancel",
          cancelEnhancement: "Cancel enhancement",
          revert: "Revert",
          revertA11y: "Revert enhancement",
          revertHint: "Discards the enhanced result and returns to the original",
          usePhoto: "Use Photo",
          usePhotoA11y: "Use enhanced photo",
          usePhotoHint: "Saves the enhanced photo and returns to the listing flow",
          generatePreview: "Generate Preview",
          generatePreviewA11y: "Generate preview",
          generatePreviewHint: "Applies the selected enhancement and shows a before/after preview",
          goBack: "Go back"
        },
        presets: "Presets",
        presetA11y: "Preset: {{label}}",
        background: "Background",
        backgroundA11y: "Background: {{label}}",
        sceneCategoryA11y: "Category: {{category}}",
        compareView: {
          photoPreview: "Photo preview",
          photoWithState: "Comparison photo. {{description}}.",
          description: "{{before}}% before, {{after}}% after",
          before: "Before",
          after: "After",
          beforeView: "Before view",
          afterView: "After view",
          beforeHint: "Show the original photo",
          afterHint: "Show the enhanced photo",
          slider: "Before and after comparison slider",
          showMoreAfter: "Show more after",
          showMoreBefore: "Show more before",
          showBefore: "Show Before",
          showAfter: "Show After",
          showOriginalA11y: "Show original photo",
          showEnhancedA11y: "Show enhanced photo",
          announce: "Enhancement complete: {{label}}. {{summary}} Use the slider or buttons to compare before and after.",
          center: "Split",
          centerView: "Split view",
          centerHint: "Show a 50/50 split"
        }
      },
      ageGate: {
        statement: "You must be 18 or older to use Thryftverse.",
        declaration: "A self-declaration stored on your device. Some features may require age verification later.",
        confirm: "I'm 18 or older",
        confirmLabel: "Confirm I am 18 or older",
        confirmHint: "Confirms you are at least 18 and continues to the marketplace",
        under: "I'm under 18",
        underLabel: "Tell us you are under 18",
        underHint: "Indicates you are below the required age",
        deniedTitle: "Thryftverse is for ages 18 and over",
        deniedBody: "This app is only available to people aged 18 and over.",
        close: "Close app",
        iosCloseHint: "Swipe up from the bottom of the screen to close the app."
      },
      lookDetail: {
        lens: {
          a11y: "Search visually similar items",
          hint: "Opens visual search with this photo"
        },
        explore: {
          filterAll: "All",
          filterAllA11y: "Show all related looks",
          filterTagA11y: "Filter related looks by {{tag}}",
          filterRailA11y: "Filter related looks",
          filteredEmpty: "No matches for {{tag}} in these looks. Try a different filter.",
          resetFilter: "Reset {{tag}}",
          resetFilterA11y: "Reset the {{tag}} filter"
        }
      },
      collection: {
        sections: {
          other: "Everything else"
        }
      },
      preview: {
        footer: {
          backToEdit: "Back to edit",
          returnToPublish: "Return to publish",
          returnToSave: "Return to save"
        }
      },
      inventory: {
        tabs: {
          all: "All",
          active: "Active",
          offers: "Offers",
          paused: "Paused",
          draft: "Draft",
          underReview: "Under review",
          sold: "Sold",
          withCount: "{{label}} ({{count}})"
        },
        search: {
          placeholder: "Search title, brand or category",
          a11yLabel: "Search your listings",
          clear: "Clear search"
        },
        sort: {
          label: "Sort",
          newlyListed: "Newly listed",
          oldest: "Oldest listings",
          recentlyUpdated: "Recently updated",
          priceHigh: "Highest price",
          priceLow: "Lowest price",
          endingSoonest: "Ending soonest",
          mostWatchers: "Most watchers"
        },
        summary: {
          items: "Items",
          active: "Active",
          sold: "Sold",
          paused: "Paused",
          value: "Value",
          partialNote: "Counts for loaded items"
        },
        retry: "Retry",
        a11y: {
          retryLoadMore: "Retry loading more",
          sortBy: "Sort by {{option}}",
          tabWithCount: "{{label}}, {{count}} listings",
          rowToggleSelection: "Toggle selection",
          rowOpenDetails: "Open listing details",
          selectListing: "Select listing",
          deselectListing: "Deselect listing",
          rowActions: "More actions for {{title}}",
          watchers: "{{count}} watching",
          saves: "{{count}} saves",
          pendingOffers: "{{count}} pending offers"
        },
        row: {
          bidCount: "{{count}} bids",
          ended: "Ended",
          endsInMin: "{{count}}m left",
          endsInHours: "{{count}}h left",
          endsInDays: "{{count}}d left",
          updated: "Updated {{date}}",
          promoActive: "Sponsored",
          promoPaused: "Promo paused",
          promoEnded: "Promo ended",
          promoExhausted: "Promo budget spent"
        },
        bulk: {
          selectAll: "Select All",
          deselectAll: "Clear selection",
          allSelected: "All selected",
          done: "Done",
          selectedCount: "{{selected}} of {{total}} selected",
          edit: "Edit",
          pause: "Pause",
          resume: "Resume",
          delete: "Delete",
          a11yEdit: "Edit selected listings",
          a11yPause: "Pause selected listings",
          a11yResume: "Resume selected listings",
          a11yDelete: "Delete selected listings"
        },
        actions: {
          edit: "Edit",
          pause: "Pause",
          resume: "Resume",
          sellSimilar: "Sell similar",
          promote: "Promote",
          deleteDraft: "Delete draft",
          endListing: "End listing"
        },
        empty: {
          all: "You don't have any listings.",
          active: "You don't have any active items.",
          offers: "No pending offers",
          paused: "You don't have any paused listings.",
          draft: "You don't have any drafts.",
          underReview: "No listings under review",
          sold: "You don't have any sold listings.",
          startListing: "Start a listing"
        },
        bulkEdit: {
          title_one: "Edit {{count}} listing",
          title_other: "Edit {{count}} listings",
          subtitle: "Only the fields you change are applied.",
          priceSection: "Price",
          compareAtSection: "Compare-at price",
          shippingMethodSection: "Shipping method",
          shippingPayerSection: "Shipping paid by",
          optNoChange: "No change",
          optSet: "Set",
          optStandard: "Standard",
          optExpress: "Express",
          optBuyer: "Buyer",
          optSeller: "Seller",
          newPriceLabel: "New price (\xA3)",
          percentLabel: "Percent (%)",
          percentPlaceholder: "e.g. 10",
          originalPriceLabel: "Original price (\xA3)",
          originalPriceHelper: "Shown crossed out next to the sale price.",
          priceHelperSet: "Sets every selected listing to this price.",
          priceHelperPct: "Applied to each listing's current price.",
          apply_one: "Apply to {{count}} listing",
          apply_other: "Apply to {{count}} listings",
          applyA11y: "Apply changes to {{count}} listings",
          cancel: "Cancel",
          cancelA11y: "Cancel bulk edit",
          done: "Done",
          closeResultsA11y: "Close edit results",
          resultUpdated_one: "{{count}} updated",
          resultUpdated_other: "{{count}} updated",
          resultFailed_one: "{{count}} failed",
          resultFailed_other: "{{count}} failed",
          resultSkipped_one: "{{count}} skipped",
          resultSkipped_other: "{{count}} skipped",
          skippedPrefix: "Skipped \u2014 {{reason}}",
          skipPriceUnavailable: "Current price unavailable",
          skipNothingToChange: "Nothing to change",
          errorInvalid: "Check the values you entered \u2014 prices must be valid amounts.",
          errorAllSkipped: "Nothing to apply \u2014 every selected listing was skipped.",
          reasonNotFound: "Listing no longer exists",
          reasonForbidden: "Not your listing",
          reasonInvalidPatch: "Value failed validation",
          reasonEmptyPatch: "Nothing to change",
          reasonServerError: "Server error \u2014 retry",
          reasonUnknown: "Unknown error"
        }
      }
    };
  }
});

// src/__tests__/helpers/englishCopy.ts
var englishCopy_exports = {};
__export(englishCopy_exports, {
  appTranslationWithEnglish: () => appTranslationWithEnglish,
  englishCopy: () => englishCopy
});
function englishCopy(namespace, key, params = {}) {
  const [scope, ...rest] = key.split(":");
  const ns = rest.length ? scope : namespace;
  const path = rest.length ? rest : key.split(".");
  const last = path[path.length - 1];
  if (typeof params.count === "number") {
    const pluralised = walk([ns, ...path.slice(0, -1), `${last}_${params.count === 1 ? "one" : "other"}`]);
    if (pluralised !== null) return fill(pluralised, params);
  }
  const direct = walk([ns, ...path]);
  return direct !== null ? fill(direct, params) : key;
}
function appTranslationWithEnglish() {
  return {
    useAppTranslation: (namespace) => ({
      t: (key, params) => englishCopy(namespace, key, params ?? {}),
      i18n: {
        language: "en",
        changeLanguage: async () => void 0,
        exists: (key) => englishCopy(namespace, key) !== key
      }
    })
  };
}
var walk, fill;
var init_englishCopy = __esm({
  "src/__tests__/helpers/englishCopy.ts"() {
    "use strict";
    init_en();
    walk = (path) => {
      let node = en_default;
      for (const part of path) {
        if (node === null || typeof node !== "object") return null;
        node = node[part];
      }
      return typeof node === "string" ? node : null;
    };
    fill = (template, params) => template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, name) => String(params[name] ?? ""));
  }
});

// src/components/lookdetail/__tests__/LookOverflowMenu.test.tsx
import React10 from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import TestRenderer, { act } from "react-test-renderer";

// src/context/AccessibilityPreferencesContext.tsx
import React from "react";

// src/preferences/accessibilityPreferences.ts
import AsyncStorage from "@react-native-async-storage/async-storage";
var ACCESSIBILITY_PREF_STORAGE_KEY = "thryftverse:accessibility-pref:v1";
var DEFAULT_ACCESSIBILITY_PREFERENCES = {
  textSize: "medium",
  reducedMotion: false,
  highContrast: false
};
var TEXT_SIZE_SCALE = {
  small: 0.87,
  medium: 1,
  large: 1.13,
  xlarge: 1.27
};
async function setStoredAccessibilityPreferences(prefs) {
  try {
    const current = await getStoredAccessibilityPreferences();
    const merged = { ...current, ...prefs };
    await AsyncStorage.setItem(
      ACCESSIBILITY_PREF_STORAGE_KEY,
      JSON.stringify(merged)
    );
  } catch {
  }
}
async function getStoredAccessibilityPreferences() {
  try {
    const raw = await AsyncStorage.getItem(ACCESSIBILITY_PREF_STORAGE_KEY);
    if (!raw) return DEFAULT_ACCESSIBILITY_PREFERENCES;
    const parsed = JSON.parse(raw);
    const textSize = typeof parsed.textSize === "string" && parsed.textSize in TEXT_SIZE_SCALE ? parsed.textSize : DEFAULT_ACCESSIBILITY_PREFERENCES.textSize;
    return {
      textSize,
      reducedMotion: typeof parsed.reducedMotion === "boolean" ? parsed.reducedMotion : DEFAULT_ACCESSIBILITY_PREFERENCES.reducedMotion,
      highContrast: typeof parsed.highContrast === "boolean" ? parsed.highContrast : DEFAULT_ACCESSIBILITY_PREFERENCES.highContrast
    };
  } catch {
    return DEFAULT_ACCESSIBILITY_PREFERENCES;
  }
}

// src/context/AccessibilityPreferencesContext.tsx
var AccessibilityPreferencesContext = React.createContext(void 0);
function AccessibilityPreferencesProvider({
  children
}) {
  const [prefs, setPrefs] = React.useState(
    DEFAULT_ACCESSIBILITY_PREFERENCES
  );
  const [isHydrated, setIsHydrated] = React.useState(false);
  React.useEffect(() => {
    let mounted = true;
    getStoredAccessibilityPreferences().then((stored) => {
      if (!mounted) return;
      setPrefs(stored);
      setIsHydrated(true);
    }).catch(() => {
      if (mounted) setIsHydrated(true);
    });
    return () => {
      mounted = false;
    };
  }, []);
  const updatePref = React.useCallback(
    (key, value2) => {
      setPrefs((prev) => {
        const next = { ...prev, [key]: value2 };
        void setStoredAccessibilityPreferences({ [key]: value2 });
        return next;
      });
    },
    []
  );
  const setTextSize = React.useCallback(
    (size) => updatePref("textSize", size),
    [updatePref]
  );
  const setReducedMotion = React.useCallback(
    (enabled) => updatePref("reducedMotion", enabled),
    [updatePref]
  );
  const setHighContrast = React.useCallback(
    (enabled) => updatePref("highContrast", enabled),
    [updatePref]
  );
  const value = React.useMemo(
    () => ({
      textSize: prefs.textSize,
      textSizeScale: TEXT_SIZE_SCALE[prefs.textSize],
      reducedMotion: prefs.reducedMotion,
      highContrast: prefs.highContrast,
      isHydrated,
      setTextSize,
      setReducedMotion,
      setHighContrast
    }),
    [
      prefs,
      isHydrated,
      setTextSize,
      setReducedMotion,
      setHighContrast
    ]
  );
  return /* @__PURE__ */ React.createElement(AccessibilityPreferencesContext.Provider, { value }, children);
}
function useAccessibilityPreferences() {
  const ctx = React.useContext(AccessibilityPreferencesContext);
  if (!ctx) {
    throw new Error(
      "useAccessibilityPreferences must be used within an AccessibilityPreferencesProvider"
    );
  }
  return ctx;
}

// src/components/lookdetail/LookOverflowMenu.tsx
import React9, { useMemo as useMemo3 } from "react";
import { View as View4, Text, StyleSheet as StyleSheet4, Pressable as Pressable2, ActivityIndicator } from "react-native";

// src/theme/ThemeContext.tsx
import React2, { createContext, useContext, useState, useEffect, useCallback, useMemo } from "react";
import { Appearance as Appearance3 } from "react-native";

// src/theme/themePreference.ts
import AsyncStorage3 from "@react-native-async-storage/async-storage";
import { Appearance as Appearance2, DevSettings } from "react-native";

// src/constants/colors.ts
import { Appearance } from "react-native";

// src/theme/accentPreference.ts
import AsyncStorage2 from "@react-native-async-storage/async-storage";
var ACCENT_PRESETS = [
  {
    id: "default",
    label: "Warm Neutral",
    dark: {
      brand: "#F4F0E8",
      brandPressed: "#D8D0C3",
      brandSubtle: "rgba(244,240,232,0.08)",
      brandBorder: "rgba(244,240,232,0.20)"
    },
    light: {
      brand: "#111111",
      brandPressed: "#333333",
      brandSubtle: "rgba(17,17,17,0.06)",
      brandBorder: "rgba(17,17,17,0.16)"
    }
  },
  {
    id: "sage",
    label: "Sage",
    dark: {
      brand: "#8B9D83",
      brandPressed: "#7A8C72",
      brandSubtle: "rgba(139,157,131,0.10)",
      brandBorder: "rgba(139,157,131,0.22)"
    },
    light: {
      brand: "#3D4F37",
      brandPressed: "#33422E",
      brandSubtle: "rgba(61,79,55,0.08)",
      brandBorder: "rgba(61,79,55,0.18)"
    }
  },
  {
    id: "clay",
    label: "Clay",
    dark: {
      brand: "#C4956C",
      brandPressed: "#B0855E",
      brandSubtle: "rgba(196,149,108,0.10)",
      brandBorder: "rgba(196,149,108,0.22)"
    },
    light: {
      brand: "#8B5E3C",
      brandPressed: "#7A5234",
      brandSubtle: "rgba(139,94,60,0.08)",
      brandBorder: "rgba(139,94,60,0.18)"
    }
  },
  {
    id: "slate",
    label: "Slate",
    dark: {
      brand: "#8B9DAE",
      brandPressed: "#7A8C9D",
      brandSubtle: "rgba(139,157,174,0.10)",
      brandBorder: "rgba(139,157,174,0.22)"
    },
    light: {
      brand: "#3D5566",
      brandPressed: "#334858",
      brandSubtle: "rgba(61,85,102,0.08)",
      brandBorder: "rgba(61,85,102,0.18)"
    }
  },
  {
    id: "plum",
    label: "Plum",
    dark: {
      brand: "#9A7B8E",
      brandPressed: "#8A6B7E",
      brandSubtle: "rgba(154,123,142,0.10)",
      brandBorder: "rgba(154,123,142,0.22)"
    },
    light: {
      brand: "#5C3D4F",
      brandPressed: "#4E3343",
      brandSubtle: "rgba(92,61,79,0.08)",
      brandBorder: "rgba(92,61,79,0.18)"
    }
  }
];
var ACCENT_PRESET_MAP = Object.fromEntries(
  ACCENT_PRESETS.map((p) => [p.id, p])
);
var ACCENT_OVERRIDE_GLOBAL_KEY = "__THRYFTVERSE_ACCENT_OVERRIDE__";
var DEFAULT_ACCENT_PRESET = "default";
var VALID_ACCENT_PRESETS = ["default", "sage", "clay", "slate", "plum"];
function getRuntimeAccentPreset() {
  const override = globalThis[ACCENT_OVERRIDE_GLOBAL_KEY];
  if (override && VALID_ACCENT_PRESETS.includes(override)) {
    return override;
  }
  return DEFAULT_ACCENT_PRESET;
}
function getAccentPresetDefinition(preset) {
  return ACCENT_PRESET_MAP[preset] ?? ACCENT_PRESET_MAP.default;
}
function getAccentColors(preset, isDark) {
  const def = getAccentPresetDefinition(preset);
  return isDark ? def.dark : def.light;
}

// src/constants/colors.ts
var THEME_OVERRIDE_GLOBAL_KEY = "__THRYFTVERSE_THEME_OVERRIDE__";
var DARK_COLORS = {
  // 1. BACKGROUND - Deep neutral
  background: "#0A0A0A",
  // 2. SURFACE - Slightly elevated (replaces `card`)
  surface: "#141414",
  // 2b. SURFACE ALT - More elevated tier (replaces `cardAlt`)
  surfaceAlt: "#1C1C1C",
  // 2c. SURFACE RAISED - Between surface and surfaceElevated (mirrors ThemeContext)
  surfaceRaised: "#1F1F1F",
  // 2d. SURFACE ELEVATED - Highest elevation tier (mirrors ThemeContext)
  surfaceElevated: "#242424",
  // 3. BRAND/PRIMARY - Warm off-white luxury accent (replaces gold)
  brand: "#F4F0E8",
  brandPressed: "#D8D0C3",
  // Subtle brand tint — selected states, active tabs, focused fields
  brandSubtle: "rgba(244,240,232,0.08)",
  // 4. TEXT - Three levels of hierarchy + inverse for on-brand surfaces
  textPrimary: "#FFFFFF",
  textSecondary: "#A3A3A3",
  // WCAG 2.2 AA: 5.48:1 on surface #141414, 5.07:1 on surfaceAlt #1C1C1C,
  // 4.62:1 on surfaceElevated #242424 (was #888888 at 4.38:1 on elevated — failed AA)
  textMuted: "#8C8C8C",
  textInverse: "#000000",
  // 5. BORDERS - Subtle separators
  border: "#262626",
  // Canonical name (mirrors ThemeContext). borderLight kept as alias below.
  borderSubtle: "#1E1E1E",
  // Status (minimal set) — WCAG-compliant, mirrors ThemeContext.
  // `danger`/`success`/`warning` are FILL + icon accents — on dark surfaces
  // they are too deep to read as text (danger ≈2:1, success ≈2.3:1 on
  // #141414 — fails WCAG AA). The `*Text` variants are the readable
  // foregrounds for status words/numbers on plain and subtle-tinted
  // surfaces (F08): dangerText ≈5.2:1, successText ≈7:1, warningText ≈7:1.
  danger: "#9b0202",
  dangerSubtle: "rgba(155,2,2,0.10)",
  dangerText: "#EF6461",
  success: "#215634",
  successSubtle: "rgba(33,86,52,0.10)",
  successText: "#4BB377",
  warning: "#D49454",
  warningSubtle: "rgba(212,148,84,0.12)",
  warningText: "#D49454",
  ratingStar: "#D49454",
  brandBorder: "rgba(244,240,232,0.20)",
  warningBorder: "rgba(212,148,84,0.25)",
  dangerBorder: "rgba(155,2,2,0.20)",
  successBorder: "rgba(33,86,52,0.20)",
  coownUpBorder: "rgba(28,86,49,0.20)",
  coownDownBorder: "rgba(95,22,22,0.20)",
  commerceTrustBorder: "rgba(100,144,208,0.20)",
  // Co-Own financial truth — up/down movement only. Per Design.md
  // proposed-semantic: coown-up #1C5631, coown-down #5F1616.
  // Dark-theme financial text needs its own readable values. The deeper
  // hues remain reserved for light-theme text and subtle dark fills.
  coownUp: "#8ED1A7",
  coownDown: "#FF9B9B",
  coownUpSubtle: "rgba(142,209,167,0.16)",
  coownDownSubtle: "rgba(255,155,155,0.16)",
  // Semantic accent colors from Design.md proposed-semantic section.
  // Used for category icon badges and contextual accents — never decorative.
  // Dark values lifted for WCAG AA: these accents also render status text
  // (order status labels, notification action text, lifecycle step labels —
  // wave33 audit). social was #9A6B7A (4.17:1 on surface), discovery was
  // #B85566 (3.97:1), commerceTrust was #4A7AC4 (4.27:1) — all under 4.5.
  social: "#AC8290",
  // 5.57:1 on surface, 4.69:1 on surfaceElevated
  discovery: "#CC7080",
  // 5.44:1 on surface, 4.58:1 on surfaceElevated
  commerceTrust: "#6490D0",
  // 5.65:1 on surface, 4.76:1 on surfaceElevated
  commerceTrustSubtle: "rgba(100,144,208,0.10)",
  discoverySubtle: "rgba(204,112,128,0.12)",
  // @deprecated Premium accent — many external consumers remain. Do not add
  // new uses; creator surfaces should use neutral tokens per AGENTS.md §4.
  bronzeSubtle: "rgba(138,106,63,0.12)",
  // @deprecated Premium accent from Design.md proposed-luxury. Used sparingly
  // for verified status, authenticated value, or curated distinction. Do not
  // add new uses; creator surfaces should use neutral tokens per AGENTS.md §4.
  antiqueGold: "#C9A46A",
  /** @deprecated Premium accent — many external consumers remain. */
  bronze: "#8A6A3F",
  // Text over media scrims — always white regardless of theme
  scrimTextPrimary: "#FFFFFF",
  scrimTextSecondary: "rgba(255,255,255,0.88)",
  // Subtle on-media CHROME (borders, tracks, grid rules, skeleton bars) —
  // not a body-text rung: 4.5:1 on a bright-image scrim would need ~0.92
  // alpha, collapsing the hierarchy into scrimTextSecondary. 0.60 sits at
  // ~3.2:1 on the worst-case composited scrim (was 0.40 at 2.28:1 — below
  // the 3:1 non-text bar). Legible text on scrims must use
  // scrimTextSecondary/scrimTextPrimary (wave33).
  scrimTextTertiary: "rgba(255,255,255,0.60)",
  // On-media warning — theme-stable; ~4.6:1 against the worst case
  // (bright imagery under the 0.6 scrim). Theme warningText fails there.
  scrimWarning: "#FDE3BC",
  // On-media danger — ~4.8:1 against the same worst case.
  scrimDanger: "#FFE4E0",
  // Price/status deltas over media scrims — theme-stable like scrimWarning/
  // scrimDanger: pale hues that hold ≥4.5:1 on the worst-case composited
  // scrim (#666666 — 0.6 black over white imagery). The previous deep
  // market hues (#158d41 / #a22e2e, and #3a9d5e / #852a2a in light)
  // measured 1.2–1.7:1 there — illegible on bright media (wave33).
  scrimDeltaPositive: "#C4F0D4",
  // 4.58:1 worst-case, 16.8:1 on dark imagery
  scrimDeltaNegative: "#FFE0DA",
  // 4.63:1 worst-case, 16.9:1 on dark imagery
  // Media overlay — semantic tokens for text/shadows on top of images.
  // These express intent (media overlay) not mechanism (scrim). Always
  // white-on-dark-scrim in both themes — identical values in light/dark.
  mediaOverlayText: "#FFFFFF",
  mediaOverlayTextMuted: "rgba(255,255,255,0.7)",
  mediaOverlayScrim: "rgba(0,0,0,0.6)",
  mediaOverlayShadow: "rgba(0,0,0,0.6)",
  // Structural / utility colors (mirrors ThemeContext)
  overlay: "rgba(0,0,0,0.66)",
  input: "#1A1A1A",
  inputText: "#FFFFFF",
  row: "#141414",
  rowPressed: "#1A1A1A",
  tabBar: "#0A0A0A",
  header: "#0A0A0A",
  shadow: "#000000",
  // @deprecated Glass/blur surface tokens — many external consumers remain.
  // Do not add new uses; use surfaceElevated + hairline per AGENTS.md §4.
  glassBg: "rgba(255,255,255,0.04)",
  /** @deprecated Glass/blur border — use border (hairline) per AGENTS.md §4. */
  glassBorder: "rgba(255,255,255,0.08)",
  // Outfit builder background swatches — muted darks for dark mode.
  // Restrained, authored palette: warm-charcoal neutrals and deep tonal
  // backdrops, never bright/saturated. Pairs with light-mode warm-paper set.
  outfitBackgrounds: [
    "#1A1A1A",
    // deep charcoal
    "#241F1A",
    // deep warm brown
    "#1E2226",
    // deep slate blue
    "#1B201C",
    // deep forest
    "#221E20",
    // deep taupe
    "#241E22",
    // deep plum
    "#26221C",
    // deep clay
    "#202020"
    // deep neutral grey
  ]
};
var LIGHT_COLORS = {
  // 1. BACKGROUND - Clean white
  background: "#FFFFFF",
  // 2. SURFACE - Light grey for cards (replaces `card`)
  surface: "#F5F5F5",
  // 2b. SURFACE ALT - More elevated tier (replaces `cardAlt`)
  surfaceAlt: "#EFEFEF",
  // 2c. SURFACE RAISED - Between surface and surfaceElevated (mirrors ThemeContext)
  // Monotonic: surface(245) < surfaceAlt(239=darker=recessed) | surfaceRaised(248) > surface(245) = raised
  surfaceRaised: "#F8F8F8",
  // 2d. SURFACE ELEVATED - Highest elevation tier (mirrors ThemeContext)
  surfaceElevated: "#FFFFFF",
  // 3. BRAND/PRIMARY - Dark neutral luxury accent (replaces gold)
  brand: "#111111",
  brandPressed: "#333333",
  // Subtle brand tint — selected states, active tabs, focused fields
  brandSubtle: "rgba(17,17,17,0.06)",
  // 4. TEXT - Three levels of hierarchy + inverse for on-brand surfaces
  textPrimary: "#000000",
  // WCAG 2.2 AA: 6.42:1 on surface #F5F5F5, 6.09:1 on surfaceAlt #EFEFEF.
  // Was #666666 — 4 units from textMuted, i.e. a two-rung ladder with one
  // rung. Token source: packages/tokens/tokens.json text-secondary.light.
  textSecondary: "#595959",
  // WCAG 2.2 AA: 4.97:1 on surface #F5F5F5, 4.70:1 on surfaceAlt #EFEFEF,
  // 4.54:1 on rowPressed #EBEBEB (was #6C6C6C at 4.40:1 on rowPressed — failed AA)
  textMuted: "#6A6A6A",
  textInverse: "#FFFFFF",
  // 5. BORDERS - Subtle separators
  border: "#E5E5E5",
  // Canonical name (mirrors ThemeContext). borderLight kept as alias below.
  borderSubtle: "#F0F0F0",
  // Status (minimal set) — WCAG-compliant, mirrors ThemeContext.
  // `danger`/`success`/`warning` are FILL + icon accents. `warning` at
  // ≈3.1:1 on surface #F5F5F5 fails AA for normal text — `warningText`
  // (≈5.3:1) is the readable foreground. `*Text` tokens exist in both
  // themes so call sites use one grammar (F08).
  danger: "#9b0202",
  dangerSubtle: "rgba(155,2,2,0.08)",
  dangerText: "#9b0202",
  success: "#215634",
  successSubtle: "rgba(33,86,52,0.08)",
  successText: "#215634",
  warning: "#C47A2E",
  warningSubtle: "rgba(196,122,46,0.10)",
  warningText: "#8F5A10",
  ratingStar: "#C47A2E",
  brandBorder: "rgba(17,17,17,0.16)",
  warningBorder: "rgba(196,122,46,0.20)",
  dangerBorder: "rgba(155,2,2,0.16)",
  successBorder: "rgba(33,86,52,0.16)",
  coownUpBorder: "rgba(28,86,49,0.16)",
  coownDownBorder: "rgba(95,22,22,0.16)",
  commerceTrustBorder: "rgba(6,72,154,0.16)",
  // Co-Own financial truth — up/down movement only.
  coownUp: "#1C5631",
  coownDown: "#5F1616",
  coownUpSubtle: "rgba(28,86,49,0.10)",
  coownDownSubtle: "rgba(95,22,22,0.10)",
  // Semantic accent colors — never decorative.
  social: "#6B3245",
  discovery: "#7B0E1E",
  commerceTrust: "#06489A",
  commerceTrustSubtle: "rgba(6,72,154,0.08)",
  discoverySubtle: "rgba(123,14,30,0.10)",
  // @deprecated Premium accent — many external consumers remain. Do not add
  // new uses; creator surfaces should use neutral tokens per AGENTS.md §4.
  bronzeSubtle: "rgba(138,106,63,0.10)",
  // @deprecated Premium accents — used sparingly. Do not add new uses;
  // creator surfaces should use neutral tokens per AGENTS.md §4.
  // Light rendering darkened to #8A6420 — #C9A46A measured 2.14:1 on
  // surface #F5F5F5, below even the 3:1 non-text bar for the icons,
  // status dots and chart accents that consume it (wave33).
  antiqueGold: "#8A6420",
  /** @deprecated Premium accent — many external consumers remain. */
  bronze: "#8A6A3F",
  // Text over media scrims — always white regardless of theme.
  // scrim tokens are theme-invariant — same values as the dark table
  // (see DARK_COLORS comments): tertiary is subtle chrome at ~3.2:1
  // worst-case, deltas are scrim-safe pale hues at ≥4.5:1 worst-case.
  scrimTextPrimary: "#FFFFFF",
  scrimTextSecondary: "rgba(255,255,255,0.88)",
  scrimTextTertiary: "rgba(255,255,255,0.60)",
  scrimWarning: "#FDE3BC",
  scrimDanger: "#FFE4E0",
  scrimDeltaPositive: "#C4F0D4",
  scrimDeltaNegative: "#FFE0DA",
  // Media overlay — semantic tokens for text/shadows on top of images.
  // These express intent (media overlay) not mechanism (scrim). Always
  // white-on-dark-scrim in both themes — identical values in light/dark.
  mediaOverlayText: "#FFFFFF",
  mediaOverlayTextMuted: "rgba(255,255,255,0.7)",
  mediaOverlayScrim: "rgba(0,0,0,0.6)",
  mediaOverlayShadow: "rgba(0,0,0,0.6)",
  // Structural / utility colors (mirrors ThemeContext)
  overlay: "rgba(0,0,0,0.44)",
  input: "#FFFFFF",
  inputText: "#000000",
  row: "#F5F5F5",
  rowPressed: "#EBEBEB",
  tabBar: "#FFFFFF",
  header: "#FFFFFF",
  shadow: "#000000",
  // @deprecated Glass/blur surface tokens — many external consumers remain.
  // Do not add new uses; use surfaceElevated + hairline per AGENTS.md §4.
  glassBg: "rgba(0,0,0,0.04)",
  /** @deprecated Glass/blur border — use border (hairline) per AGENTS.md §4. */
  glassBorder: "rgba(0,0,0,0.08)",
  // Outfit builder background swatches — warm-paper neutrals for light mode.
  // Pinterest-paper aesthetic: muted neutrals, warm greys, soft pastels.
  // Restrained, authored palette — not a rainbow. Pairs with dark-mode set.
  outfitBackgrounds: [
    "#F5F1EA",
    // warm off-white (paper)
    "#EDE6DA",
    // warm cream
    "#E2D9CB",
    // light taupe
    "#D4C9BE",
    // clay
    "#CDD4DE",
    // dusty blue
    "#D4D8CC",
    // soft sage
    "#E0D2D0",
    // muted rose
    "#D8D0E1"
    // soft lavender
  ]
};
function resolveActiveTheme() {
  const runtimeThemeOverride = globalThis[THEME_OVERRIDE_GLOBAL_KEY];
  if (runtimeThemeOverride === "light" || runtimeThemeOverride === "dark") {
    return runtimeThemeOverride;
  }
  return Appearance.getColorScheme() === "light" ? "light" : "dark";
}
function buildColors(mode) {
  const base = mode === "light" ? LIGHT_COLORS : DARK_COLORS;
  const isDark = mode === "dark";
  const accent = getAccentColors(getRuntimeAccentPreset(), isDark);
  return {
    ...base,
    brand: accent.brand,
    brandPressed: accent.brandPressed,
    brandSubtle: accent.brandSubtle,
    brandBorder: accent.brandBorder,
    borderLight: base.borderSubtle
  };
}
var ActiveTheme = resolveActiveTheme();
var Colors = buildColors(ActiveTheme);
Object.freeze(ActiveTheme);
Object.freeze(Colors);

// src/theme/themePreference.ts
var reloadWithExpoUpdates = null;
try {
  const Updates = __require("expo-updates");
  if (typeof Updates?.reloadAsync === "function") {
    reloadWithExpoUpdates = Updates.reloadAsync;
  }
} catch {
  reloadWithExpoUpdates = null;
}

// src/theme/ThemeContext.tsx
var ThemeContext = createContext(null);
function useAppTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useAppTheme must be used within a ThemeProvider");
  }
  return ctx;
}

// src/theme/iconTokens.ts
var IconColorRoleMap = {
  default: "textPrimary",
  subtle: "textSecondary",
  disabled: "textMuted",
  inverse: "textInverse",
  brand: "brand",
  danger: "danger",
  warning: "warning",
  success: "success",
  info: "brand",
  recommendation: "discovery",
  verified: "commerceTrust",
  scrim: "scrimTextPrimary",
  scrimMuted: "scrimTextSecondary"
};
var ICON_COLOR_ROLES = Object.freeze(Object.keys(IconColorRoleMap));
var IconSize = {
  /** 12pt - Micro inline tags, subtle timestamps, tiny indicators */
  micro: 12,
  /** 14pt - Compact chip icons, table metadata, item counters */
  xs: 14,
  /** 16pt - Form helper icons, compact list badges, input prefixes */
  sm: 16,
  /** 18pt - The glyph inside a compact control, and the affordance glyph on a
   *  detail row (chevron, disclosure, open). Named here so the row grammar has
   *  one answer; `Control.iconCompact` is an alias of this value. */
  compact: 18,
  /** 20pt - Standard list row icons, secondary buttons, form inputs */
  md: 20,
  /** 22pt - Standard navigation/action glyph. Alias target of `Control.icon`
   *  and `IconGrammar.standard`. A step above `md`, not a synonym for `lg`. */
  standard: 22,
  /** 24pt - Navigation bars, primary action buttons, tab bar items */
  lg: 24,
  /** 28pt - Bottom sheets, prominent tool controls */
  xl: 28,
  /** 32pt - Empty states, verification prompts, modal headers */
  hero: 32,
  /** 40pt - The large state glyph: offline/empty/error iconography that
   *  dominates a state canvas without becoming a banner. Measured demand:
   *  eight call sites wrote `size={40}` for exactly that job (offline cloud,
   *  image placeholder, person silhouette) with no band to name it, and 40dp
   *  is a heavily used value in all four reference tables (Depop x22, eBay
   *  x32, Pinterest x39, Snapchat x76). Midpoint of hero(32) and display(48). */
  xxl: 40,
  /** 48pt - Feature banners, success celebration states */
  display: 48
};
var IconHitTarget = {
  /** 44pt - Minimum accessible hit target (AGENTS.md §4, Design.md §162) */
  min: 44,
  /** 48pt - the target every default control actually uses, not an aspiration. Measured
   *  rather than inherited: the compiled resource tables of the four reference APKs make
   *  48dp the most frequent dimension in the 40-64dp band (Depop 52 entries, eBay 58,
   *  Pinterest 80, Snapchat 60) while 44dp is comparatively rare (8, 3, 43, 25). Census:
   *  .flagship/w89/reference-dimension-tables.txt. Android's own platform guidance is
   *  48dp, and 44dp is WCAG 2.5.5 AAA - so 48 satisfies both and is what flagship
   *  marketplace apps actually ship. Nothing may go below `min`. */
  preferred: 48
};
var IconOpticalOffset = {
  // Play triangle centroid is at 1/3 of its width from base -> shift right
  "play": { x: 1.5, y: 0 },
  "play-outline": { x: 1.5, y: 0 },
  "play-sharp": { x: 1.5, y: 0 },
  // Chevrons optical balance
  "chevron-forward": { x: 0.5, y: 0 },
  "chevron-back": { x: -0.5, y: 0 },
  "arrow-forward": { x: 0.5, y: 0 },
  "arrow-back": { x: -0.5, y: 0 },
  // Send / paper plane angle balance
  "paper-plane": { x: -0.5, y: -0.5 },
  "paper-plane-outline": { x: -0.5, y: -0.5 },
  "send": { x: 1, y: 0 },
  "send-outline": { x: 1, y: 0 }
};
var SemanticIconMap = {
  // Navigation & Core App
  home: { outline: "home-outline", filled: "home", description: "Home tab" },
  explore: { outline: "search-outline", filled: "search", description: "Explore & discover" },
  search: { outline: "search-outline", filled: "search", description: "Search" },
  create: { outline: "add", filled: "add-circle", description: "Create action" },
  inbox: { outline: "chatbubble-ellipses-outline", filled: "chatbubble-ellipses", description: "Inbox & messaging" },
  chat: { outline: "chatbubble-outline", filled: "chatbubble", description: "Conversation" },
  profile: { outline: "person-outline", filled: "person", description: "User profile" },
  settings: { outline: "settings-outline", filled: "settings", description: "Settings" },
  // Social Engagement
  heart: { outline: "heart-outline", filled: "heart", description: "Like / Favorite" },
  bookmark: { outline: "bookmark-outline", filled: "bookmark", description: "Save / Bookmark" },
  share: { outline: "share-outline", filled: "share", description: "Share content" },
  comment: { outline: "chatbubble-outline", filled: "chatbubble", description: "Comment thread" },
  sparkles: { outline: "bulb-outline", filled: "bulb", description: "Smart & AI features" },
  star: { outline: "star-outline", filled: "star", description: "Rating / Featured" },
  eye: { outline: "eye-outline", filled: "eye", description: "Views / Visibility" },
  eyeOff: { outline: "eye-off-outline", filled: "eye-off", description: "Hidden visibility" },
  // Commerce, Cart & Wallet
  cart: { outline: "bag-handle-outline", filled: "bag-handle", description: "Shopping bag / Cart" },
  pricetag: { outline: "pricetag-outline", filled: "pricetag", description: "Listings & products" },
  wallet: { outline: "wallet-outline", filled: "wallet", description: "Wallet & balance" },
  card: { outline: "card-outline", filled: "card", description: "Payment card" },
  receipt: { outline: "receipt-outline", filled: "receipt", description: "Order receipt" },
  box: { outline: "cube-outline", filled: "cube", description: "Package & delivery" },
  auction: { outline: "hammer-outline", filled: "hammer", description: "Auction" },
  trending: { outline: "trending-up-outline", filled: "trending-up", description: "Market trend" },
  // Media & Camera
  camera: { outline: "camera-outline", filled: "camera", description: "Camera capture" },
  image: { outline: "image-outline", filled: "image", description: "Single image" },
  images: { outline: "images-outline", filled: "images", description: "Image gallery / Carousel" },
  play: { outline: "play-outline", filled: "play", description: "Play video" },
  pause: { outline: "pause-outline", filled: "pause", description: "Pause video" },
  videocam: { outline: "videocam-outline", filled: "videocam", description: "Video recording" },
  layers: { outline: "layers-outline", filled: "layers", description: "Collage & multi-layer" },
  scan: { outline: "scan-outline", filled: "scan", description: "QR / Barcode scanner" },
  // Trust, Security & Verification
  shieldCheck: { outline: "checkmark-circle-outline", filled: "checkmark-circle", description: "Verified & protected" },
  lock: { outline: "lock-closed-outline", filled: "lock-closed", description: "Encrypted / Secure" },
  lockOpen: { outline: "lock-open-outline", filled: "lock-open", description: "Unlocked" },
  verified: { outline: "checkmark-circle-outline", filled: "checkmark-circle", description: "Verified badge" },
  warning: { outline: "warning-outline", filled: "warning", description: "Warning alert" },
  alert: { outline: "alert-circle-outline", filled: "alert-circle", description: "Alert error" },
  info: { outline: "information-circle-outline", filled: "information-circle", description: "Informational note" },
  help: { outline: "help-circle-outline", filled: "help-circle", description: "Help & FAQ" },
  // Settings, Security & System
  leaf: { outline: "leaf-outline", filled: "leaf", description: "Sustainability & eco-friendly" },
  accessibility: { outline: "accessibility-outline", filled: "accessibility", description: "Accessibility" },
  analytics: { outline: "stats-chart-outline", filled: "stats-chart", description: "Analytics & performance" },
  feed: { outline: "newspaper-outline", filled: "newspaper", description: "Curated feed & algorithm" },
  compass: { outline: "compass-outline", filled: "compass", description: "Exploration compass" },
  shield: { outline: "shield-outline", filled: "shield", description: "Security & privacy" },
  key: { outline: "key-outline", filled: "key", description: "Password & credentials" },
  link: { outline: "link-outline", filled: "link", description: "Connected accounts" },
  fingerprint: { outline: "finger-print-outline", filled: "finger-print", description: "Biometric authentication" },
  download: { outline: "download-outline", filled: "download", description: "Data export / download" },
  mail: { outline: "mail-outline", filled: "mail", description: "Email preferences" },
  globe: { outline: "globe-outline", filled: "globe", description: "Language & global settings" },
  palette: { outline: "color-palette-outline", filled: "color-palette", description: "Theme & appearance" },
  people: { outline: "people-outline", filled: "people", description: "Agents & community" },
  repeat: { outline: "repeat-outline", filled: "repeat", description: "Recurring auto-invest" },
  document: { outline: "document-text-outline", filled: "document-text", description: "Tax & legal documents" },
  folder: { outline: "folder-open-outline", filled: "folder-open", description: "Resolution centre & folders" },
  ban: { outline: "ban-outline", filled: "ban", description: "Blocked accounts" },
  phone: { outline: "phone-portrait-outline", filled: "phone-portrait", description: "Device & session" },
  desktop: { outline: "desktop-outline", filled: "desktop", description: "Desktop & session" },
  chip: { outline: "hardware-chip-outline", filled: "hardware-chip", description: "AI agents & assistants" },
  tag: { outline: "pricetag-outline", filled: "pricetag", description: "Listing tag & category" },
  mailUnread: { outline: "mail-unread-outline", filled: "mail-unread", description: "Unread messages" },
  flag: { outline: "flag-outline", filled: "flag", description: "Report / Flag content" },
  pin: { outline: "pin-outline", filled: "pin", description: "Pin conversation" },
  notificationsOff: { outline: "notifications-off-outline", filled: "notifications-off", description: "Muted notifications" },
  arrowUp: { outline: "arrow-up-circle-outline", filled: "arrow-up-circle", description: "Scroll up / Up action" },
  // Common Controls & Utilities
  close: { outline: "close", filled: "close-circle", description: "Dismiss / Close" },
  closeCircle: { outline: "close-circle-outline", filled: "close-circle", description: "Clear input" },
  check: { outline: "checkmark", filled: "checkmark-circle", description: "Confirm" },
  plus: { outline: "add", filled: "add-circle", description: "Add item" },
  trash: { outline: "trash-outline", filled: "trash", description: "Delete item" },
  edit: { outline: "create-outline", filled: "create", description: "Edit item" },
  filter: { outline: "filter-outline", filled: "filter", description: "Filter & sort" },
  options: { outline: "options-outline", filled: "options", description: "Adjust parameters" },
  refresh: { outline: "refresh-outline", filled: "refresh", description: "Refresh data" },
  more: { outline: "ellipsis-horizontal", filled: "ellipsis-horizontal-circle", description: "More actions" },
  back: { outline: "chevron-back", filled: "arrow-back", description: "Back navigation" },
  forward: { outline: "chevron-forward", filled: "arrow-forward", description: "Forward navigation" },
  chevronDown: { outline: "chevron-down", filled: "chevron-down-circle", description: "Dropdown / Expand" },
  chevronUp: { outline: "chevron-up", filled: "chevron-up-circle", description: "Collapse" },
  clock: { outline: "time-outline", filled: "time", description: "Timestamp / Schedule" },
  location: { outline: "location-outline", filled: "location", description: "Geographic location" },
  notifications: { outline: "notifications-outline", filled: "notifications", description: "Push notifications" },
  // Concept aliases — additional names required by the IconConcept alias
  // layer below. These extend the canonical registry so there is a single
  // source of truth for every glyph used in the app.
  menu: { outline: "menu", filled: "menu", description: "Hamburger menu" },
  sort: { outline: "swap-vertical-outline", filled: "swap-vertical", description: "Sort order" },
  remove: { outline: "remove-outline", filled: "remove", description: "Remove item" },
  bag: { outline: "bag-outline", filled: "bag", description: "Shopping bag" },
  offer: { outline: "pricetags-outline", filled: "pricetags", description: "Offer / multi-tag" },
  payout: { outline: "cash-outline", filled: "cash", description: "Payout / cash" },
  send: { outline: "send-outline", filled: "send", description: "Send message" },
  follow: { outline: "person-add-outline", filled: "person-add", description: "Follow user" },
  mic: { outline: "mic-outline", filled: "mic", description: "Microphone" },
  stop: { outline: "stop-outline", filled: "stop", description: "Stop" },
  moon: { outline: "moon-outline", filled: "moon", description: "Dark mode" },
  language: { outline: "language-outline", filled: "language", description: "Language" },
  fire: { outline: "flame-outline", filled: "flame", description: "Trending hot" },
  store: { outline: "storefront-outline", filled: "storefront", description: "Store / shop" },
  inventory: { outline: "file-tray-stacked-outline", filled: "file-tray-stacked", description: "Inventory" },
  dashboard: { outline: "grid-outline", filled: "grid", description: "Dashboard" }
};
var ConceptAliasMap = {
  // Navigation
  back: "back",
  forward: "forward",
  close: "close",
  menu: "menu",
  "chevron-right": "forward",
  "chevron-down": "chevronDown",
  "chevron-left": "back",
  "chevron-up": "chevronUp",
  // Actions
  search: "search",
  filter: "filter",
  sort: "sort",
  share: "share",
  edit: "edit",
  delete: "trash",
  save: "bookmark",
  bookmark: "bookmark",
  flag: "flag",
  report: "flag",
  add: "plus",
  remove: "remove",
  check: "check",
  x: "close",
  more: "more",
  refresh: "refresh",
  // Commerce
  cart: "cart",
  bag: "bag",
  tag: "pricetag",
  price: "pricetag",
  offer: "offer",
  wallet: "wallet",
  payout: "payout",
  receipt: "receipt",
  shipping: "box",
  package: "box",
  // Communication
  message: "chat",
  send: "send",
  chat: "chat",
  mail: "mail",
  notification: "notifications",
  bell: "notifications",
  phone: "phone",
  video: "videocam",
  // User
  profile: "profile",
  person: "profile",
  people: "people",
  group: "people",
  follow: "follow",
  block: "ban",
  // Media
  camera: "camera",
  image: "image",
  mic: "mic",
  play: "play",
  pause: "pause",
  stop: "stop",
  gallery: "images",
  // Status
  success: "check",
  warning: "warning",
  error: "alert",
  info: "info",
  pending: "clock",
  verified: "verified",
  shield: "shield",
  // Settings
  settings: "settings",
  globe: "globe",
  lock: "lock",
  eye: "eye",
  moon: "moon",
  language: "language",
  // Discovery
  home: "home",
  explore: "explore",
  heart: "heart",
  star: "star",
  fire: "fire",
  trending: "trending",
  sparkle: "sparkles",
  // Seller
  store: "store",
  analytics: "analytics",
  inventory: "inventory",
  dashboard: "dashboard",
  listings: "pricetag"
};
function getIconName(concept, filled = false) {
  const semanticName = ConceptAliasMap[concept];
  if (!semanticName) {
    console.warn(`[iconTokens] Unknown icon concept: ${concept}`);
    return "help-outline";
  }
  const def = SemanticIconMap[semanticName];
  if (!def) {
    return "help-outline";
  }
  return filled ? def.filled ?? def.outline : def.outline;
}

// src/theme/fontFamily.ts
var FontFamily = {
  light: "Inter_300Light",
  regular: "Inter_400Regular",
  medium: "Inter_500Medium",
  semibold: "Inter_600SemiBold",
  bold: "Inter_700Bold",
  extrabold: "Inter_800ExtraBold"
};
var FontFamilySerif = {
  regular: "PlayfairDisplay_400Regular",
  bold: "PlayfairDisplay_700Bold"
};

// src/theme/designTokens.ts
import { Dimensions } from "react-native";

// src/theme/typography.v2.ts
var TypographyV2 = {
  display: {
    role: "display",
    size: 32,
    lineHeight: 38,
    weight: "700",
    letterSpacing: -0.5,
    fontFamily: FontFamily.bold
  },
  hero: {
    role: "hero",
    size: 28,
    lineHeight: 34,
    weight: "700",
    letterSpacing: -0.5,
    fontFamily: FontFamily.bold
  },
  screenTitle: {
    role: "screenTitle",
    size: 24,
    lineHeight: 32,
    weight: "700",
    letterSpacing: -0.6,
    fontFamily: FontFamily.bold
  },
  sectionTitle: {
    role: "sectionTitle",
    size: 16,
    lineHeight: 24,
    weight: "600",
    letterSpacing: -0.4,
    fontFamily: FontFamily.semibold
  },
  itemTitle: {
    role: "itemTitle",
    size: 18,
    lineHeight: 24,
    weight: "600",
    letterSpacing: -0.3,
    fontFamily: FontFamily.semibold
  },
  body: {
    role: "body",
    size: 14,
    lineHeight: 20,
    weight: "400",
    letterSpacing: -0.2,
    fontFamily: FontFamily.regular
  },
  bodyStrong: {
    role: "bodyStrong",
    size: 15,
    lineHeight: 21,
    weight: "600",
    letterSpacing: 0,
    fontFamily: FontFamily.semibold
  },
  // Identical to `body` in every respect except the line box. Use for copy that runs to
  // several lines; `body` stays correct for single-line UI inside fixed chrome.
  bodyCopy: {
    role: "bodyCopy",
    size: 14,
    lineHeight: 22,
    weight: "400",
    letterSpacing: -0.2,
    fontFamily: FontFamily.regular
  },
  meta: {
    role: "meta",
    size: 12,
    lineHeight: 16,
    weight: "500",
    letterSpacing: 0.15,
    fontFamily: FontFamily.medium
  },
  // Identical to `meta` in every respect except the line box, for the same reason as bodyCopy.
  metaCopy: {
    role: "metaCopy",
    size: 12,
    lineHeight: 18,
    weight: "500",
    letterSpacing: 0.15,
    fontFamily: FontFamily.medium
  },
  caption: {
    role: "caption",
    size: 12,
    lineHeight: 16,
    weight: "400",
    letterSpacing: 0.1,
    fontFamily: FontFamily.regular
  },
  captionElevated: {
    role: "captionElevated",
    size: 13,
    lineHeight: 18,
    weight: "500",
    letterSpacing: 0,
    fontFamily: FontFamily.medium
  },
  label: {
    role: "label",
    size: 12,
    lineHeight: 16,
    weight: "600",
    letterSpacing: 0.5,
    fontFamily: FontFamily.semibold,
    textTransform: "uppercase"
  },
  priceHero: {
    role: "priceHero",
    size: 28,
    lineHeight: 32,
    weight: "700",
    letterSpacing: -0.5,
    fontFamily: FontFamily.bold,
    tabularFigures: true
  },
  priceList: {
    role: "priceList",
    size: 20,
    lineHeight: 24,
    weight: "700",
    letterSpacing: -0.3,
    fontFamily: FontFamily.bold,
    tabularFigures: true
  },
  numericMeta: {
    role: "numericMeta",
    size: 13,
    lineHeight: 18,
    weight: "600",
    letterSpacing: 0,
    fontFamily: FontFamily.semibold,
    tabularFigures: true
  },
  // ── Editorial serif accents — Playfair Display ──
  // Used sparingly for auction lot titles, editorial section headers,
  // "Discover" module headers, seller profile names. Distinguishes
  // Thryftverse from generic AI marketplace UIs (+13% perceived quality).
  editorialDisplay: {
    role: "editorialDisplay",
    size: 28,
    lineHeight: 36,
    weight: "700",
    letterSpacing: -0.3,
    fontFamily: FontFamilySerif.bold
  },
  editorialTitle: {
    role: "editorialTitle",
    size: 20,
    lineHeight: 28,
    weight: "400",
    letterSpacing: -0.2,
    fontFamily: FontFamilySerif.regular
  }
};

// src/theme/designTokens.ts
var Space = {
  /** 2px - Hairline gaps, sub-token adjustments */
  xxs: 2,
  /** 4px - Micro adjustments, icon gaps */
  xs: 4,
  /** 6px - Midpoint of xs(4) and sm(8). Off the 4px base on purpose: the
   *  reference applications ship 6dp as a named step (Depop `space_6dp` x35,
   *  eBay x34, Pinterest x144, Snapchat x90 in the decoded arsc histograms),
   *  and ~49 call sites here wrote `gap: 6` / `padding: 6` with nothing to
   *  name it by. Registered off-grid in spacingGridContract. */
  xsSm: 6,
  /** 8px - Tight spacing, inline elements, grid gaps */
  sm: 8,
  /** 10px - Between sm(8) and smMd(12) - not a midpoint of two rungs, so the
   *  pair name would stutter. Depop names `space_10dp` outright, 10dp is
   *  Snapchat's second most common dimension (x155), and ~17 call sites wrote
   *  it. Registered off-grid in spacingGridContract. */
  smPlus: 10,
  /** 12px - Medium-tight spacing, grid gaps, rail gaps */
  smMd: 12,
  /** 16px - Default padding, card padding, section gaps */
  md: 16,
  /** 20px - Midpoint of md(16) and lg(24). The heaviest missing stop in every
   *  reference table: Depop x36, eBay x43, Pinterest x135, Snapchat x100. */
  mdLg: 20,
  /** 24px - Section breaks, major separators */
  lg: 24,
  /** 32px - Major sections, hero spacing */
  xl: 32,
  /** 40px - Midpoint of xl(32) and xxl(48). All four references use 40dp
   *  heavily (x22/32/39/76); sheet/panel paddings here wrote it ~11 times. */
  xlXxl: 40,
  /** 48px - Large hero sections, onboarding */
  xxl: 48
};
var Radius = {
  /** 0 - Images (full-bleed), sharp edges. This is the most common shape in every
   *  reference application: eBay names it `card_corner_radius = 0dp`, and 104 of
   *  Depop's own shape drawables, 87 of eBay's and 115 of Pinterest's draw a corner
   *  radius of zero. Media that carries meaning meets the edge. */
  none: 0,
  /** 2px - The hairline corner: rounding a small media bar, a skeleton line, a
   *  gallery thumbnail - a corner that should read as not-quite-sharp without
   *  becoming a visible shape. Off the four-unit base and registered in the
   *  shape contract alongside rail/plate/chat. Reference grammar: Pinterest's
   *  dimen table ships 2dp corner radii (e.g.
   *  `ad_quiz_results_image_corner_radius`), and five call sites here already
   *  drew 2px without a name. */
  xs: 2,
  /** 4px - Buttons, inputs, small elements. Every published step here is a multiple
   *  of four, which is also how the references derive theirs: Pinterest ships a
   *  primitive named `base_rounding_unit` worth 4dp, and its whole rounding system
   *  (`sema_rounding_*`) is generated from it. */
  sm: 4,
  /** 8px - Small cards, chips, badges. eBay's `corner_radius_medium` is 8dp and
   *  `rounded_corner_radius` (8dp) is referenced by 41 of its own drawables - the
   *  single most-used shape value in that application. */
  md: 8,
  /** 12px - Grouped content blocks and larger panels: eBay's `corner_radius_large`.
   *  Not a sheet: a sheet is `Radius.sheet`. */
  lg: 12,
  /** 16px - Inset dialogs and menus that float above the page. eBay's
   *  `dialog_rounded_corner_radius` is 16dp. */
  xl: 16,
  /** 20px - Chat bubbles, and capsules generally: eBay's `capsule_corner_radius` is
   *  20dp. A bubble is a capsule, so the two share one value deliberately. */
  chat: 20,
  /** 24px - Navigation docks and genuinely dominant panels only. */
  xxl: 24,
  /** A bottom sheet is a takeover surface: it covers the page it came from. eBay's
   *  `bottom_sheet_corner_radius` is 24dp and 27 of its shape drawables reference it.
   *  This used to be 20, which was not a value any reference application uses for a
   *  sheet (Depop puts its sheets at `space_8dp` and eBay at 24) and which contradicted
   *  the published `sheetDialog` role in surfaceRadiusRules.ts, which mapped "sheet"
   *  to 12. One surface had two published numbers; 20 belonged to neither.
   *  Not device-verified: no Android device is connected in this environment. */
  sheet: 24,
  /** 18px - Floating rail / dock capsule corners. Kept: it is a rounded bar rather
   *  than a card, and Pinterest's own radius table includes 18dp. Registered as an
   *  off-ladder value in the shape contract rather than rounded to a step. */
  rail: 18,
  /** 10px - On-media tool backplates (a 32pt plate with softened corners). A
   *  rectangle that must read as pressable but not as a card. Depop's own radius
   *  values include 10dp. Moved here from the deprecated EditorRadius table, which
   *  held a duplicate copy of every shape token. */
  plate: 10,
  /** 999px - Pills, avatars, floating buttons, tags. 999 is what the references write
   *  for "fully rounded": Pinterest's radius table uses 999dp at twelve named entries.
   *  React Native clamps a corner to half the shorter side, so one value produces a
   *  perfect circle at any size and nothing has to be halved by hand. */
  full: 999
};
var Type = {
  // ── Display / campaign ──
  /** 32/38/700 — Auth hero, empty state titles, rare campaign statement (mirrors TypographyV2.display) */
  display: { size: 32, lineHeight: 38, weight: "700", letterSpacing: -0.5 },
  /** 28/34/700 — Hero campaign statements, splash headlines (mirrors TypographyV2.hero) */
  hero: { size: 28, lineHeight: 34, weight: "700", letterSpacing: -0.5 },
  // ── Screen identity ──
  /** 24/32/700 — Hero titles, screen headers, profile names (mirrors TypographyV2.screenTitle) */
  title: { size: 24, lineHeight: 32, weight: "700", letterSpacing: -0.6 },
  /** 24/32/700 — Semantic alias: screen identity (mirrors TypographyV2.screenTitle) */
  screenTitle: { size: 24, lineHeight: 32, weight: "700", letterSpacing: -0.6 },
  // ── Section / item titles ──
  /** 16/24/600 — Section titles, card headers, product names, feed item titles (mirrors TypographyV2.sectionTitle) */
  heading: { size: 16, lineHeight: 24, weight: "600", letterSpacing: -0.4 },
  /** 16/24/600 — Section titles, card headers, product names */
  subtitle: { size: 16, lineHeight: 24, weight: "600", letterSpacing: -0.4 },
  /** 16/24/600 — Semantic alias: major section (maps to subtitle) */
  sectionTitle: { size: 16, lineHeight: 24, weight: "600", letterSpacing: -0.4 },
  /** 18/24/600 — Product/person/conversation title in lists */
  itemTitle: { size: 18, lineHeight: 24, weight: "600", letterSpacing: -0.3 },
  // ── Body ──
  /** 14/20/400 — Body text, descriptions, general content */
  body: { size: 14, lineHeight: 20, weight: "400", letterSpacing: -0.2 },
  /** 15/21/600 — Strong body, picker values, emphasized descriptions */
  bodyEmphasis: { size: 15, lineHeight: 21, weight: "600", letterSpacing: 0 },
  /** 15/21/600 — Semantic alias: emphasized body (maps to bodyEmphasis) */
  bodyStrong: { size: 15, lineHeight: 21, weight: "600", letterSpacing: 0 },
  /** 16/22/700 — Card price hero, emphasized numeric values */
  bodyLarge: { size: 16, lineHeight: 22, weight: "700", letterSpacing: -0.2 },
  // ── Price / financial ──
  /** 14/20/600 — Button text, emphasized content, compact prices (LEGACY — prefer priceList for actual prices) */
  price: { size: 14, lineHeight: 20, weight: "600", letterSpacing: -0.2 },
  /** 20/24/700 — Prices in lists, totals */
  priceList: { size: 20, lineHeight: 24, weight: "700", letterSpacing: -0.3 },
  /** 28/32/700 — Hero prices, checkout totals */
  priceLarge: { size: 28, lineHeight: 32, weight: "700", letterSpacing: -0.5 },
  /** 28/32/700 — Semantic alias: PDP/checkout total (maps to priceLarge) */
  priceHero: { size: 28, lineHeight: 32, weight: "700", letterSpacing: -0.5 },
  // ── Caption / metadata ──
  /** 12/16/400 — Captions, metadata, timestamps, hints (mirrors TypographyV2.caption) */
  caption: { size: 12, lineHeight: 16, weight: "400", letterSpacing: 0.1 },
  /** 13/18/500 — Metadata, timestamps, hints (elevated) (mirrors TypographyV2.captionElevated) */
  captionElevated: { size: 13, lineHeight: 18, weight: "500", letterSpacing: 0 },
  /** 12/16/500 — Small metadata, seller handles */
  meta: { size: 12, lineHeight: 16, weight: "500", letterSpacing: 0.15 },
  /** 12/16/600 — Labels, badges, section headers (elevated) */
  metaElevated: { size: 12, lineHeight: 16, weight: "600", letterSpacing: 0.5 },
  /** 12/16/600 — Semantic alias: controls/field labels (maps to metaElevated) */
  label: { size: 12, lineHeight: 16, weight: "600", letterSpacing: 0.5 },
  // ── Numeric metadata ──
  /** 13/18/600 — Bids, quantities, P&L (tabular figures via Numeric.numericMeta) */
  numericMeta: { size: 13, lineHeight: 18, weight: "600", letterSpacing: 0 }
};
var TypeStyles = {
  display: {
    fontFamily: FontFamily.bold,
    fontSize: TypographyV2.display.size,
    letterSpacing: TypographyV2.display.letterSpacing,
    lineHeight: TypographyV2.display.lineHeight
  },
  hero: {
    fontFamily: FontFamily.bold,
    fontSize: TypographyV2.hero.size,
    letterSpacing: TypographyV2.hero.letterSpacing,
    lineHeight: TypographyV2.hero.lineHeight
  },
  heading: {
    fontFamily: FontFamily.bold,
    fontSize: TypographyV2.sectionTitle.size,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    lineHeight: TypographyV2.sectionTitle.lineHeight
  },
  title: {
    fontFamily: FontFamily.bold,
    fontSize: TypographyV2.screenTitle.size,
    letterSpacing: TypographyV2.screenTitle.letterSpacing,
    lineHeight: TypographyV2.screenTitle.lineHeight
  },
  body: {
    fontFamily: FontFamily.regular,
    fontSize: TypographyV2.body.size,
    letterSpacing: TypographyV2.body.letterSpacing,
    lineHeight: TypographyV2.body.lineHeight
  },
  bodyEmphasis: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    lineHeight: TypographyV2.bodyStrong.lineHeight
  },
  bodyStrong: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    lineHeight: TypographyV2.bodyStrong.lineHeight
  },
  caption: {
    fontFamily: FontFamily.regular,
    fontSize: TypographyV2.caption.size,
    letterSpacing: TypographyV2.caption.letterSpacing,
    lineHeight: TypographyV2.caption.lineHeight
  },
  metadata: {
    fontFamily: FontFamily.medium,
    fontSize: TypographyV2.meta.size,
    letterSpacing: TypographyV2.meta.letterSpacing,
    lineHeight: TypographyV2.meta.lineHeight
  },
  overline: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.label.size,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: "uppercase",
    lineHeight: TypographyV2.label.lineHeight
  },
  button: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size,
    letterSpacing: 0,
    lineHeight: TypographyV2.bodyStrong.lineHeight
  }
};
var Elevation = {
  /** No shadow — flat elements, default utility structure */
  none: {
    shadowColor: "transparent",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0
  },
  /** Hairline — barely perceptible separation for grouped content.
   *  Use for cards that need to float above a same-colour canvas. */
  subtle: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1
  },
  /** Card — elevated cards, buttons. Deliberate but restrained. */
  card: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3
  },
  /** Floating — FABs, sticky docks, overlays. Separates from scroll content. */
  floating: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 14,
    elevation: 6
  },
  /** Modal — bottom sheets, dialogs. Clear material separation. */
  modal: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 22,
    elevation: 12
  }
};
var Layout = {
  get screenWidth() {
    return Dimensions.get("window").width;
  },
  get screenHeight() {
    return Dimensions.get("window").height;
  },
  /** 2-column masonry grid item width with 16px gaps */
  get gridItemWidth() {
    return (Dimensions.get("window").width - Space.md * 3) / 2;
  },
  /** Full width minus padding */
  get contentWidth() {
    return Dimensions.get("window").width - Space.md * 2;
  },
  /** Standard grid configuration */
  gridColumns: 2,
  gridGap: Space.sm
};
var Numeric = {
  // Prices in lists, totals
  price: {
    ...Type.price,
    fontVariant: ["tabular-nums"],
    fontFeatureSettings: '"tnum" 1, "lnum" 1'
  },
  // Elevated price (20/24/700)
  priceList: {
    ...Type.priceList,
    fontVariant: ["tabular-nums"]
  },
  // Hero price (28/32/700)
  priceLarge: {
    ...Type.priceLarge,
    fontVariant: ["tabular-nums"]
  },
  // Hero portfolio / wallet value (32/38/700)
  display: {
    ...Type.display,
    fontVariant: ["tabular-nums"]
  },
  // Numeric metadata — bids, quantities, P&L (13/18/600)
  numericMeta: {
    ...Type.numericMeta,
    fontVariant: ["tabular-nums"]
  },
  // Order book, depth, stats grids — compact mono feel
  mono: {
    size: 13,
    lineHeight: 18,
    weight: "500",
    letterSpacing: 0,
    fontVariant: ["tabular-nums"]
  }
};
var Control = {
  /**
   * The box a full-width control declares for itself: a list row, a settings
   * row, a dock button. 48pt, read out of the reference applications' compiled
   * layouts rather than their resource tables (.flagship/w101/axml-surface-census.py,
   * 4,126 layouts; every `@dimen` they cite resolved against that same package's
   * aapt2-decoded table):
   *   - eBay declares `min_touch_target_unit` = 48dp and uses it 154 times across
   *     73 layouts (53 of them as `layout_height`, 42 as `minHeight`), plus
   *     `ui_ebaybutton_height` = 48dp 20 times across 14 layouts.
   *   - Depop declares `space_48dp` = 48dp and uses it 251 times across 126
   *     layouts (112 `minHeight`, 82 `layout_height`), plus `min_touch_area_size`
   *     = 48dp 36 times.
   *   - Pinterest declares `button_height_large` = 48dp (20 uses) and reaches
   *     Material's `mtrl_min_touch_target_size` = 48dp 13 times.
   * In all four packages' dimension tables 48dp is the second most common value
   * in the 24-72dp band and it outweighs 44dp in every one of them - 52 to 8 in
   * Depop, 63 to 3 in eBay, 81 to 43 in Pinterest, 73 to 27 in Snapchat, whose
   * dimension names its build strips (3,809 of 3,864), so that pair of counts is
   * by value alone. See docs/flagship-elevation/REA-SURFACE-GEOMETRY-2026-10.md.
   *
   * This replaced `Control.hit` at 349 `minHeight` declarations and at the
   * default `minHeight` of FlatRow and FlagshipNavigationRow. Rows stack, so a
   * taller row does not run into a neighbour; square icon controls did not move,
   * and the reason is written on `hit`.
   *
   * Not looked at on a device - there is no device in this environment. Rows are
   * 4pt taller than they were, stated here rather than claimed as seen.
   */
  row: 48,
  /** The floor every target must reach.
   *
   * For a square icon-only control - a header action, a toolbar glyph - this is
   * also the right box: the box *is* the minimum target, and what it draws is
   * smaller (`chrome`, `chromeCompact`). That is what the references do at the
   * other end of the range too: Pinterest names
   * `closeup_action_button_size` = 44dp and uses it 25 times across 7 layouts,
   * `anket_inline_survey_btn_height` = 44dp 10 times, while eBay sizes the same
   * control from `min_touch_target_unit` = 48dp (`layout_width` 46 uses,
   * `layout_height` 53). The references disagree, so a control that sits beside
   * other controls in a bar 52-58pt tall keeps the lower of the two, and the
   * move to 48 stays open debt rather than a guess made without a device.
   *
   * It is not a row height. A full-width control declares `row`. */
  hit: 44,
  /** Compact visible background used only when a control needs containment. */
  chromeCompact: 32,
  /** Visible background a contained control draws. Deliberately smaller than the
   *  box the control declares: a 44pt box with 36pt of chrome reads as a control
   *  you can press; a 44pt grey square reads as a tile. */
  chrome: 36,
  /** Standard navigation/action glyph. An alias, not a second answer: the
   *  number is owned by `IconSize.standard`, which is where a glyph size is
   *  named. Kept under `Control` because a control reaches for its glyph size
   *  from its own scale. */
  icon: IconSize.standard,
  /** Compact inline glyph. Alias of `IconSize.compact`. */
  iconCompact: IconSize.compact,
  /** Extra touch area for a control whose only content is a glyph, so that its
   *  target reaches IconHitTarget.preferred (48) - (48 - 18) / 2 = 15 - and
   *  covers the compact glyph and covers `icon` too. This is for glyph-only
   *  controls. 48 is measured here, not inherited: the reference APKs' compiled
   *  resource tables use 48dp far more often than 44dp in the 40-64dp band (52,
   *  58, 80, 60 entries versus 8, 3, 43, 25). A control that declares its own target box, or that is sized by a text label, does not need this - padding overlaps a neighbour and makes it harder to hit.
   *  This is `HitSlop.around(Control.iconCompact)` - the same number, and the
   *  shape contract test fails if the two ever disagree. */
  glyphHitSlop: 15
};
var HIT_TARGET = IconHitTarget.preferred;
var hitSlopFor = (drawnBox, target = HIT_TARGET) => Math.max(0, Math.ceil((target - drawnBox) / 2));
var HitSlop = {
  /** 48pt - every reference application's own named touch dimension. */
  target: HIT_TARGET,
  /** 44pt - nothing may be smaller than this, and 212 sites currently are. */
  floor: IconHitTarget.min,
  /** Prefer the derivation: it follows the box the control actually draws. */
  around: hitSlopFor,
  /** Visible control boxes this system ships. */
  chrome: hitSlopFor(Control.chrome),
  chromeCompact: hitSlopFor(Control.chromeCompact),
  icon: hitSlopFor(Control.icon),
  iconCompact: hitSlopFor(Control.iconCompact),
  /** Glyph-only controls: a glyph with no box of its own is the box. */
  glyphMicro: hitSlopFor(IconSize.micro),
  glyphXs: hitSlopFor(IconSize.xs),
  glyphSm: hitSlopFor(IconSize.sm),
  glyphMd: hitSlopFor(IconSize.md),
  glyphLg: hitSlopFor(IconSize.lg),
  glyphXl: hitSlopFor(IconSize.xl)
};
var Stroke = {
  /** Subtle separators and grouped-list hairlines. */
  hairline: 0.5,
  /** Fields and intentionally outlined controls. One point is what the references
   *  write for an outline: Depop's circular-border drawable points its stroke at
   *  @dimen/space_1dp, 1dp is the dominant named stroke width in Pinterest's table
   *  (193 entries), and eBay's are written as 1px hairlines - one device pixel,
   *  deliberately thinner than a dp. Nothing in between: 1.5pt is in no grammar,
   *  and a 1.5pt ring beside a 1pt field outline is the kind of near-miss that
   *  makes an interface read as assembled rather than designed. */
  standard: 1,
  /** Selection/focus only; never routine card decoration. */
  emphasis: 2,
  /** A ring whose job is to separate media from media, not to outline a control:
   *  overlapping avatars in a group hero, the cut-out around a skeleton avatar, the
   *  selected swatch in a colour picker. The chrome grammar above has no role for
   *  this surface, so nine call sites had been writing 3pt, 4pt and 2.5pt for the
   *  same thing - three numbers for one purpose, which is the defect, not the
   *  numbers themselves. The references name these per purpose rather than reusing
   *  a chrome value: eBay's own resource table carries `partial_error_border_width`,
   *  `member_chat_filter_counter_icon_stroke_width` and `camera_focus_thickness` as
   *  named dimensions. This is the same move, at the size the media here needs.
   *  Three of those nine call sites drew 4pt and one drew 2.5pt; they now draw 3.
   *  That is a visible change on group-photo stacks and it is not device-verified. */
  mediaRing: 3
};
var IconGrammar = {
  /** Standard navigation/action glyph. 20–24pt optical band. */
  standard: IconSize.standard,
  /** Compact inline glyph for metadata rows. 14–18pt optical band. */
  metadata: IconSize.sm,
  /** Small badge/indicator glyph. 12–14pt optical band. */
  badge: IconSize.micro,
  /** Hero/empty-state glyph. 28–32pt optical band. */
  hero: IconSize.xl,
  /** Outline = default/resting state. Filled = selected/active/saved.
   *  Only filled (selected-state) glyph names belong here — outline names
   *  are the default, not a filled state. Used by semantic state pairs at
   *  consuming controls (saved/unsaved, sound-on/muted, visibility-on/hidden). */
  filledStates: ["heart", "bookmark", "star"]
};
var AspectRatio = {
  /** 1:1 — legacy/default square */
  square: 1,
  /** 3:4 — Poshmark 2026 portrait standard */
  portrait: 3 / 4,
  /** 9:16 — story / tall portrait format */
  portraitTall: 9 / 16,
  /** 4:3 — landscape */
  landscape: 4 / 3,
  /** 16:9 — wide */
  wide: 16 / 9,
  /** 4:5 — marketplace standard (Depop, Instagram) */
  marketplace: 4 / 5
};
var FeedLayout = {
  /** Expanded header height (wordmark + actions visible) */
  headerExpanded: 58,
  /** Collapsed header height (compact, scrolled state) */
  headerCollapsed: 52,
  /** Grid gap between masonry columns */
  gridGap: Space.smMd,
  /** Poster rail card width */
  posterCardWidth: 76,
  /** Poster rail card height (9:16-ish aspect) */
  posterCardHeight: 135,
  /** Listing card chrome height (title + price + seller row) */
  listingCardChromeHeight: 110,
  /** Skeleton height variation ratios for natural masonry rhythm */
  skeletonHeightRatios: [1.25, 1.08, 1.32, 1.16],
  /** Missing media fallback height ratio */
  missingMediaHeightRatio: 0.78,
  /** Feed tab indicator height */
  tabIndicatorHeight: 2,
  /** Feed tab horizontal padding */
  tabPaddingH: Space.md,
  /** Feed tab vertical padding */
  tabPaddingV: Space.sm,
  /** Pull-to-refresh distance threshold */
  refreshDistance: 80
};
var SearchLayout = {
  /** Search bar height (44pt touch target + internal padding) */
  searchBarHeight: 48,
  /** Search bar border radius */
  searchBarRadius: Radius.lg,
  /** Tab bar height (44pt touch target) */
  tabBarHeight: 44,
  /** Tab indicator height */
  tabIndicatorHeight: 2,
  /** Recent search pill height */
  recentPillHeight: 36,
  /** Recent search pill radius */
  recentPillRadius: Radius.full,
  /** Suggestion row height (44pt touch target) */
  suggestionRowHeight: 44,
  /** Filter chip height */
  filterChipHeight: 32,
  /** Filter chip radius */
  filterChipRadius: Radius.full,
  /** Trending search pill height */
  trendingPillHeight: 36,
  /** Editorial card height */
  editorialCardHeight: 120,
  /** Explore grid gap */
  exploreGridGap: Space.smMd
};
var CommerceLayout = {
  /** Related rail card width */
  relatedCardWidth: 148,
  /** Related rail card image height */
  relatedCardImageHeight: 168,
  /** Related rail badge offset */
  relatedBadgeOffset: Space.sm,
  /** Bundle upsell thumbnail size */
  bundleThumbSize: 72,
  /** Dock thumbnail size (anchoring product in sticky dock) */
  dockThumbnailSize: 40,
  /** Dock protection strip icon size */
  dockProtectionIcon: 16,
  /** Media stage max zoom */
  mediaMaxZoom: 4,
  /** Media stage min zoom */
  mediaMinZoom: 1,
  /** Media stage double-tap zoom target (normal motion) */
  mediaDoubleTapZoom: 2.5,
  /** Media stage double-tap zoom target (reduced motion) */
  mediaDoubleTapZoomReduced: 2,
  /** Fullscreen viewer max zoom */
  fullscreenMaxZoom: 5,
  /** Fullscreen viewer swipe-to-dismiss threshold */
  fullscreenDismissThreshold: 100,
  /** Price chart height */
  priceChartHeight: 120,
  /** Price chart padding */
  priceChartPadding: Space.sm,
  /** Price chart min width */
  priceChartMinWidth: 280,
  /** Price chart max width */
  priceChartMaxWidth: 440,
  /** Candle chart height */
  candleChartHeight: 140,
  /** Candle chart volume section height */
  candleChartVolumeHeight: 30,
  /** Candle width */
  candleWidth: 6,
  /** Candle gap */
  candleGap: 2
};
var EditorRadius = {
  /** Sheet top corners. Alias of `Radius.sheet` (24) - it was 20 here and 12 in the
   *  role table at the same time, which is how one surface ended up with two numbers. */
  sheet: Radius.sheet,
  /** Floating rail / dock capsule corners. Alias of `Radius.rail`. */
  rail: Radius.rail,
  /** Tool backplate. Alias of `Radius.plate`. */
  plate: Radius.plate,
  /** Slider thumbs / pills. Alias of `Radius.full`. */
  thumb: Radius.full
};

// src/components/common/AppIcon.tsx
import React4, { memo } from "react";
import { View, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";

// src/components/common/HouseGlyphs.tsx
import React3 from "react";
import { Svg, G, Path, Rect, Circle } from "react-native-svg";
var GRID = 24;
var STROKE = 1.6;
var DETAIL_STROKE = 2.4;
var MARKER = "marker";
var KNOCKOUT = "knockout";
var auction = {
  outline: [
    /* @__PURE__ */ React3.createElement(Rect, { key: "head", x: 5.5, y: 3.5, width: 9.5, height: 4.5, rx: 1 }),
    /* @__PURE__ */ React3.createElement(Path, { key: "stem", d: "M10.5 8v5.5" }),
    /* @__PURE__ */ React3.createElement(Rect, { key: "block", x: 3, y: 13.5, width: 14, height: 3.5, rx: 1 })
  ],
  filled: [
    /* @__PURE__ */ React3.createElement(Rect, { key: "head", x: 5.5, y: 3.5, width: 9.5, height: 4.5, rx: 1 }),
    /* @__PURE__ */ React3.createElement(Path, { key: "stem", d: "M10.5 8v5.5", fill: "none" }),
    /* @__PURE__ */ React3.createElement(Rect, { key: "block", x: 3, y: 13.5, width: 14, height: 3.5, rx: 1 })
  ]
};
var box = {
  outline: [
    /* @__PURE__ */ React3.createElement(Path, { key: "body", d: "M3.5 9h17v9.5a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1z" }),
    /* @__PURE__ */ React3.createElement(Path, { key: "lid", d: "M3.5 9 6 5.5h12L20.5 9", fill: "none" }),
    /* @__PURE__ */ React3.createElement(Path, { key: "tape", d: "M12 5.5v4" })
  ],
  filled: [
    /* @__PURE__ */ React3.createElement(Path, { key: "body", d: "M3.5 9h17v9.5a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1z" }),
    /* @__PURE__ */ React3.createElement(Path, { key: "lid", d: "M3.5 9 6 5.5h12L20.5 9", fill: "none" }),
    /* @__PURE__ */ React3.createElement(Path, { key: "tape", d: "M12 5.5v4", fill: "none" })
  ]
};
var offer = {
  outline: [
    /* @__PURE__ */ React3.createElement(Path, { key: "tag", d: "M8.4 5.5h11.1a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H8.4L3 12z" }),
    /* @__PURE__ */ React3.createElement(Path, { key: "fall", d: "M11.6 9.4 15 14.2 18.4 9.4", fill: "none" })
  ],
  filled: [
    /* @__PURE__ */ React3.createElement(Path, { key: "tag", d: "M8.4 5.5h11.1a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H8.4L3 12z" }),
    /* @__PURE__ */ React3.createElement(Path, { key: "fall", d: "M11.6 9.4 15 14.2 18.4 9.4", fill: "none", strokeWidth: DETAIL_STROKE, stroke: KNOCKOUT })
  ]
};
var trending = {
  outline: [
    /* @__PURE__ */ React3.createElement(Path, { key: "line", d: "M2.8 15.4 7.4 10.2 11.2 13.1 15.8 7.4 18.6 10.4" }),
    /* @__PURE__ */ React3.createElement(Circle, { key: "marker", cx: 19.6, cy: 11.5, r: 1.9, fill: MARKER, stroke: "none" })
  ],
  filled: [
    /* @__PURE__ */ React3.createElement(Path, { key: "line", d: "M2.8 15.4 7.4 10.2 11.2 13.1 15.8 7.4 18.6 10.4", fill: "none", strokeWidth: DETAIL_STROKE }),
    /* @__PURE__ */ React3.createElement(Circle, { key: "marker", cx: 19.6, cy: 11.5, r: 2.1, fill: MARKER, stroke: "none" })
  ]
};
var analytics = {
  outline: [
    /* @__PURE__ */ React3.createElement(Path, { key: "axis", d: "M3.6 3.6V20.6H21" }),
    /* @__PURE__ */ React3.createElement(Rect, { key: "col-1", x: 7, y: 13.4, width: 4, height: 7.2 }),
    /* @__PURE__ */ React3.createElement(Rect, { key: "col-2", x: 13.2, y: 8, width: 4, height: 12.6 })
  ],
  filled: [
    /* @__PURE__ */ React3.createElement(Path, { key: "axis", d: "M3.6 3.6V20.6H21", fill: "none" }),
    /* @__PURE__ */ React3.createElement(Rect, { key: "col-1", x: 7, y: 13.4, width: 4, height: 7.2 }),
    /* @__PURE__ */ React3.createElement(Rect, { key: "col-2", x: 13.2, y: 8, width: 4, height: 12.6 })
  ]
};
var inventory = {
  outline: [
    /* @__PURE__ */ React3.createElement(Path, { key: "hook", d: "M12 4.6a1.7 1.7 0 0 1 1.7 1.7c0 1.1-.8 1.6-1.7 2", fill: "none" }),
    /* @__PURE__ */ React3.createElement(Path, { key: "hanger", d: "M12 8.3 4.6 14.8h14.8z" })
  ],
  filled: [
    /* @__PURE__ */ React3.createElement(Path, { key: "hook", d: "M12 4.6a1.7 1.7 0 0 1 1.7 1.7c0 1.1-.8 1.6-1.7 2", fill: "none" }),
    /* @__PURE__ */ React3.createElement(Path, { key: "hanger", d: "M12 8.3 4.6 14.8h14.8z" })
  ]
};
var verified = {
  outline: [
    /* @__PURE__ */ React3.createElement(Path, { key: "seal", d: "M12 2.6 19.4 6.9v9.4L12 20.6l-7.4-4.3V6.9z" }),
    /* @__PURE__ */ React3.createElement(Path, { key: "mark", d: "m8.4 11.3 2.7 2.8 4.5-5.5", fill: "none" })
  ],
  filled: [
    /* @__PURE__ */ React3.createElement(Path, { key: "seal", d: "M12 2.6 19.4 6.9v9.4L12 20.6l-7.4-4.3V6.9z" }),
    /* @__PURE__ */ React3.createElement(Path, { key: "mark", d: "m8.4 11.3 2.7 2.8 4.5-5.5", fill: "none", strokeWidth: DETAIL_STROKE, stroke: KNOCKOUT })
  ]
};
function paint(token, color, knockout) {
  return token === MARKER ? color : knockout ?? color;
}
function resolvePalette(nodes, color, knockout) {
  return nodes.map((element) => {
    if (!React3.isValidElement(element)) return element;
    const props = { ...element.props };
    if (props.fill === MARKER || props.fill === KNOCKOUT) {
      props.fill = paint(String(props.fill), color, knockout);
    }
    if (props.stroke === KNOCKOUT) {
      props.stroke = paint(KNOCKOUT, color, knockout);
    }
    if (props.children) {
      props.children = resolvePalette(
        Array.isArray(props.children) ? props.children : [props.children],
        color,
        knockout
      );
    }
    return React3.cloneElement(element, props);
  });
}
var MIN_RENDERED_PX = 1.35;
var MAX_GRID_UNITS = 2.1;
function houseStrokeFor(size) {
  const needed = MIN_RENDERED_PX * GRID / size;
  return Math.round(Math.min(MAX_GRID_UNITS, Math.max(STROKE, needed)) * 100) / 100;
}
function frame(name, drawn, filled, props) {
  const size = props.size ?? 24;
  const isAccessible = props.accessible ?? Boolean(props.accessibilityLabel);
  const hidden = Boolean(props.decorative) && !isAccessible;
  return /* @__PURE__ */ React3.createElement(
    Svg,
    {
      width: size,
      height: size,
      viewBox: `0 0 ${GRID} ${GRID}`,
      fill: filled ? props.color : "none",
      stroke: props.color,
      strokeWidth: houseStrokeFor(size),
      strokeLinecap: "butt",
      strokeLinejoin: "miter",
      style: props.style,
      accessible: isAccessible,
      accessibilityLabel: props.accessibilityLabel,
      accessibilityRole: isAccessible ? "image" : void 0,
      accessibilityElementsHidden: hidden,
      importantForAccessibility: hidden ? "no-hide-descendants" : "auto",
      testID: props.testID ?? `house-glyph-${name}`
    },
    /* @__PURE__ */ React3.createElement(G, null, resolvePalette(
      filled ? drawn.filled : drawn.outline,
      props.color,
      props.knockout
    ))
  );
}
function pair(name, drawn) {
  return {
    outline: (props) => frame(name, drawn, false, props),
    filled: (props) => frame(name, drawn, true, props)
  };
}
var HOUSE_GLYPHS = {
  auction: pair("auction", auction),
  box: pair("box", box),
  offer: pair("offer", offer),
  trending: pair("trending", trending),
  analytics: pair("analytics", analytics),
  verified: pair("verified", verified),
  inventory: pair("inventory", inventory)
};
var DRAWN_NAMES = new Set(Object.keys(HOUSE_GLYPHS));
function isHouseGlyphName(value) {
  return typeof value === "string" && DRAWN_NAMES.has(value);
}
var HOUSE_GLYPH_NAMES = Object.freeze(Object.keys(HOUSE_GLYPHS));
var HOUSE_GLYPH_GRAMMAR = Object.freeze({
  grid: GRID,
  stroke: STROKE,
  linecap: "butt",
  linejoin: "miter"
});

// src/components/common/AppIcon.tsx
var AppIcon = memo(function AppIcon2({
  concept,
  name,
  size = "md",
  color = "textPrimary",
  colorRole,
  variant = "outline",
  focused,
  opticalCenter = true,
  style,
  glyphStyle,
  decorative,
  indicator = false,
  indicatorColor = "danger",
  accessibilityLabel,
  accessible,
  testID
}) {
  const { colors: colors2 } = useAppTheme();
  const resolvedSize = typeof size === "number" ? size : IconSize[size] ?? IconSize.md;
  const resolvedColor = colorRole ? colors2[IconColorRoleMap[colorRole]] : typeof color === "string" && color in colors2 ? colors2[color] : color;
  const resolvedIndicatorColor = typeof indicatorColor === "string" && indicatorColor in colors2 ? colors2[indicatorColor] : indicatorColor;
  const effectiveVariant = focused ? "filled" : variant;
  const isAccessible = accessible ?? Boolean(accessibilityLabel);
  const hiddenFromAccessibility = Boolean(decorative) && !isAccessible;
  const showIndicator = Boolean(indicator);
  const dotSize = Math.max(6, Math.round(resolvedSize * 0.3));
  const indicatorDot = showIndicator ? /* @__PURE__ */ React4.createElement(
    View,
    {
      style: [
        styles.indicator,
        {
          width: dotSize,
          height: dotSize,
          borderRadius: dotSize / 2,
          backgroundColor: resolvedIndicatorColor,
          borderColor: colors2.surface
        }
      ],
      accessible: false,
      accessibilityElementsHidden: true,
      importantForAccessibility: "no-hide-descendants",
      testID: testID ? `${testID}-indicator` : void 0
    }
  ) : null;
  const askedFor = concept ? ConceptAliasMap[concept] : isHouseGlyphName(name) ? name : void 0;
  if (askedFor && isHouseGlyphName(askedFor)) {
    const glyph = HOUSE_GLYPHS[askedFor][effectiveVariant]({
      size: resolvedSize,
      color: resolvedColor,
      knockout: colors2.textInverse,
      style,
      decorative,
      accessible,
      accessibilityLabel,
      testID
    });
    if (!indicatorDot) {
      return glyph;
    }
    return (
      // Neutral wrapper: the glyph keeps its own accessibility declaration and
      // the dot hides itself — the box is layout only.
      /* @__PURE__ */ React4.createElement(View, { style: styles.container }, glyph, indicatorDot)
    );
  }
  let resolvedGlyph;
  if (concept) {
    resolvedGlyph = getIconName(concept, effectiveVariant === "filled");
  } else if (name) {
    if (name in SemanticIconMap) {
      const semanticDef = SemanticIconMap[name];
      resolvedGlyph = semanticDef?.[effectiveVariant] ?? name;
    } else {
      resolvedGlyph = name;
    }
  } else {
    resolvedGlyph = "help-outline";
  }
  const offset = opticalCenter ? IconOpticalOffset[resolvedGlyph] : void 0;
  const isOffsetNeeded = offset && (offset.x !== 0 || offset.y !== 0);
  const iconElement = /* @__PURE__ */ React4.createElement(
    Ionicons,
    {
      name: resolvedGlyph,
      size: resolvedSize,
      color: resolvedColor,
      style: glyphStyle,
      testID,
      accessibilityElementsHidden: hiddenFromAccessibility,
      importantForAccessibility: hiddenFromAccessibility ? "no-hide-descendants" : "auto"
    }
  );
  if (!isOffsetNeeded && !style && !isAccessible && !indicatorDot) {
    return iconElement;
  }
  const offsetTransform = isOffsetNeeded ? [{ translateX: offset.x * (resolvedSize / 24) }, { translateY: offset.y * (resolvedSize / 24) }] : void 0;
  return /* @__PURE__ */ React4.createElement(
    View,
    {
      style: [
        styles.container,
        offsetTransform ? { transform: offsetTransform } : void 0,
        style
      ],
      accessible: isAccessible,
      accessibilityRole: isAccessible ? "image" : void 0,
      accessibilityLabel,
      importantForAccessibility: isAccessible ? "yes" : "no-hide-descendants"
    },
    iconElement,
    indicatorDot
  );
});
var styles = StyleSheet.create({
  container: {
    alignItems: "center",
    justifyContent: "center"
  },
  indicator: {
    position: "absolute",
    top: -1,
    right: -1,
    // A thin surface ring keeps the dot legible over imagery — the same
    // separation the badge pill gets on AppIconButton.
    borderWidth: Stroke.standard
  }
});

// src/i18n/useAppTranslation.ts
import { useTranslation } from "react-i18next";
function useAppTranslation(namespace) {
  const { t, i18n } = useTranslation([namespace, "common"]);
  return { t, i18n };
}

// src/components/BottomSheet.tsx
import React8, { useCallback as useCallback2, useEffect as useEffect3 } from "react";
import {
  View as View3,
  StyleSheet as StyleSheet3,
  useWindowDimensions as useWindowDimensions2,
  Pressable,
  BackHandler
} from "react-native";
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  runOnJS,
  withSpring,
  withTiming
} from "react-native-reanimated";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// src/hooks/useHaptic.ts
import * as Haptics2 from "expo-haptics";
import { Platform as Platform2 } from "react-native";

// src/platform/haptics/HapticsEngine.ts
import { Platform } from "react-native";

// src/platform/haptics/hapticPatterns.ts
function transient(time, intensity, sharpness) {
  return {
    Event: {
      EventType: "HapticTransient",
      Time: time,
      EventParameters: [
        { ParameterID: "HapticIntensity", ParameterValue: intensity },
        { ParameterID: "HapticSharpness", ParameterValue: sharpness }
      ]
    }
  };
}
function continuous(time, duration, intensity, sharpness) {
  return {
    Event: {
      EventType: "HapticContinuous",
      Time: time,
      EventDuration: duration,
      EventParameters: [
        { ParameterID: "HapticIntensity", ParameterValue: intensity },
        { ParameterID: "HapticSharpness", ParameterValue: sharpness }
      ]
    }
  };
}
var ConfirmPattern = {
  description: "Crisp double-tap \u2014 positive confirmation",
  ahap: {
    Version: 1,
    Metadata: { Project: "Thryftverse", Description: "Confirm" },
    Pattern: [
      transient(0, 0.5, 0.6),
      transient(0.08, 0.9, 0.85)
    ]
  },
  android: [0, 20, 60, 40]
};
var RejectPattern = {
  description: "Soft diffuse buzz \u2014 negation/rejection",
  ahap: {
    Version: 1,
    Metadata: { Project: "Thryftverse", Description: "Reject" },
    Pattern: [
      continuous(0, 0.12, 0.4, 0.15)
    ]
  },
  android: [0, 120]
};
var GestureStartPattern = {
  description: "Light tick \u2014 gesture began",
  ahap: {
    Version: 1,
    Metadata: { Project: "Thryftverse", Description: "Gesture start" },
    Pattern: [
      transient(0, 0.35, 0.4)
    ]
  },
  android: [0, 15]
};
var GestureEndPattern = {
  description: "Heavier tick \u2014 gesture completed",
  ahap: {
    Version: 1,
    Metadata: { Project: "Thryftverse", Description: "Gesture end" },
    Pattern: [
      transient(0, 0.6, 0.7)
    ]
  },
  android: [0, 25]
};
var SegmentTickPattern = {
  description: "Very light tick \u2014 segment change",
  ahap: {
    Version: 1,
    Metadata: { Project: "Thryftverse", Description: "Segment tick" },
    Pattern: [
      transient(0, 0.2, 0.5)
    ]
  },
  android: [0, 10]
};
var ToggleOnPattern = {
  description: "Warm rising pattern \u2014 toggle on",
  ahap: {
    Version: 1,
    Metadata: { Project: "Thryftverse", Description: "Toggle on" },
    Pattern: [
      transient(0, 0.3, 0.2),
      continuous(0.03, 0.15, 0.55, 0.25)
    ]
  },
  android: [0, 10, 20, 80]
};
var ToggleOffPattern = {
  description: "Cool falling pattern \u2014 toggle off",
  ahap: {
    Version: 1,
    Metadata: { Project: "Thryftverse", Description: "Toggle off" },
    Pattern: [
      continuous(0, 0.12, 0.5, 0.35),
      transient(0.14, 0.25, 0.3)
    ]
  },
  android: [0, 60, 30, 15]
};
var IncrementPattern = {
  description: "Light tick \u2014 increasing intensity (stepper up)",
  ahap: {
    Version: 1,
    Metadata: { Project: "Thryftverse", Description: "Increment" },
    Pattern: [
      transient(0, 0.45, 0.55)
    ]
  },
  android: [0, 20]
};
var DecrementPattern = {
  description: "Light tick \u2014 decreasing intensity (stepper down)",
  ahap: {
    Version: 1,
    Metadata: { Project: "Thryftverse", Description: "Decrement" },
    Pattern: [
      transient(0, 0.35, 0.45)
    ]
  },
  android: [0, 15]
};
var SuccessCelebrationPattern = {
  description: "Two taps with rising intensity \u2014 major success (offer accepted, payment completed)",
  ahap: {
    Version: 1,
    Metadata: { Project: "Thryftverse", Description: "Success celebration" },
    Pattern: [
      transient(0, 0.4, 0.4),
      transient(0.12, 1, 0.85)
    ]
  },
  android: [0, 20, 100, 40]
};
var ErrorShakePattern = {
  description: "Three sharp taps \u2014 error/failure",
  ahap: {
    Version: 1,
    Metadata: { Project: "Thryftverse", Description: "Error shake" },
    Pattern: [
      transient(0, 0.7, 0.9),
      transient(0.07, 0.7, 0.9),
      transient(0.14, 0.7, 0.9)
    ]
  },
  android: [0, 30, 40, 30, 40, 30]
};
var HapticPatternRegistry = {
  confirm: ConfirmPattern,
  reject: RejectPattern,
  gestureStart: GestureStartPattern,
  gestureEnd: GestureEndPattern,
  segmentTick: SegmentTickPattern,
  toggleOn: ToggleOnPattern,
  toggleOff: ToggleOffPattern,
  increment: IncrementPattern,
  decrement: DecrementPattern,
  successCelebration: SuccessCelebrationPattern,
  errorShake: ErrorShakePattern
};
function ahapToHapticEvents(ahap) {
  const events = [];
  for (const entry of ahap.Pattern) {
    if ("Event" in entry) {
      const evt = entry.Event;
      if (evt.EventType === "HapticTransient") {
        const intensity = evt.EventParameters.find(
          (p) => p.ParameterID === "HapticIntensity"
        );
        const sharpness = evt.EventParameters.find(
          (p) => p.ParameterID === "HapticSharpness"
        );
        events.push({
          time: Math.round(evt.Time * 1e3),
          type: "transient",
          intensity: intensity?.ParameterValue,
          sharpness: sharpness?.ParameterValue
        });
      } else if (evt.EventType === "HapticContinuous") {
        const intensity = evt.EventParameters.find(
          (p) => p.ParameterID === "HapticIntensity"
        );
        const sharpness = evt.EventParameters.find(
          (p) => p.ParameterID === "HapticSharpness"
        );
        events.push({
          time: Math.round(evt.Time * 1e3),
          type: "continuous",
          duration: Math.round(evt.EventDuration * 1e3),
          intensity: intensity?.ParameterValue,
          sharpness: sharpness?.ParameterValue
        });
      }
    }
  }
  return events;
}

// src/platform/haptics/HapticsEngine.ts
var _module = null;
var _loadAttempted = false;
function getHapticFeedback() {
  if (_loadAttempted) return _module;
  _loadAttempted = true;
  try {
    _module = __require("react-native-haptic-feedback");
  } catch {
    _module = null;
  }
  return _module;
}
var IMPACT_TYPE_MAP = {
  light: "impactLight",
  medium: "impactMedium",
  heavy: "impactHeavy",
  rigid: "rigid",
  soft: "soft"
};
var NOTIFICATION_TYPE_MAP = {
  success: "notificationSuccess",
  warning: "notificationWarning",
  error: "notificationError"
};
var isIOS = Platform.OS === "ios";
var hapticsEnabled = true;
var defaultOptions = {
  enableVibrateFallback: false,
  ignoreAndroidSystemSettings: false
};
function configure(config) {
  hapticsEnabled = config.enabled;
  defaultOptions = {
    enableVibrateFallback: config.enableVibrateFallback,
    ignoreAndroidSystemSettings: config.ignoreAndroidSystemSettings
  };
  const mod = getHapticFeedback();
  if (mod) {
    try {
      mod.setEnabled(config.enabled);
    } catch {
    }
  }
}
function setEnabled(enabled) {
  hapticsEnabled = enabled;
  const mod = getHapticFeedback();
  if (mod) {
    try {
      mod.setEnabled(enabled);
    } catch {
    }
  }
}
function isEnabled() {
  return hapticsEnabled;
}
function trigger(type, options) {
  if (!hapticsEnabled) return;
  const mod = getHapticFeedback();
  if (!mod) return;
  try {
    mod.trigger(type, { ...defaultOptions, ...options });
  } catch {
  }
}
function triggerImpact(style) {
  const type = IMPACT_TYPE_MAP[style];
  if (!type) return;
  trigger(type);
}
function triggerNotification(type) {
  const feedbackType = NOTIFICATION_TYPE_MAP[type];
  if (!feedbackType) return;
  trigger(feedbackType);
}
function triggerSelection() {
  trigger("selection");
}
function confirm() {
  trigger("confirm");
}
function reject() {
  trigger("reject");
}
function gestureStart() {
  trigger("gestureStart");
}
function gestureEnd() {
  trigger("gestureEnd");
}
function segmentTick() {
  trigger("segmentTick");
}
function toggleOn() {
  trigger("toggleOn");
}
function toggleOff() {
  trigger("toggleOff");
}
function increment() {
  trigger("impactLight");
}
function decrement() {
  trigger("impactLight");
}
function firePatternEvents(events) {
  if (!hapticsEnabled) return;
  const mod = getHapticFeedback();
  if (!mod) return;
  try {
    mod.triggerPattern(events, defaultOptions);
  } catch {
  }
}
function triggerPatternEvents(events) {
  firePatternEvents(events);
}
function successCelebration() {
  const definition = HapticPatternRegistry.successCelebration;
  const events = ahapToHapticEvents(definition.ahap);
  firePatternEvents(events);
}
function errorShake() {
  const definition = HapticPatternRegistry.errorShake;
  const events = ahapToHapticEvents(definition.ahap);
  firePatternEvents(events);
}
var HapticsEngine = {
  configure,
  setEnabled,
  isEnabled,
  trigger,
  triggerImpact,
  triggerNotification,
  triggerSelection,
  triggerPatternEvents,
  confirm,
  reject,
  gestureStart,
  gestureEnd,
  segmentTick,
  toggleOn,
  toggleOff,
  increment,
  decrement,
  successCelebration,
  errorShake
};

// src/utils/haptics.ts
import * as Haptics from "expo-haptics";
var reducedMotionGate = false;
try {
  const { AccessibilityInfo: AccessibilityInfo3 } = __require("react-native");
  AccessibilityInfo3.isReduceMotionEnabled().then((v) => {
    reducedMotionGate = v;
  }).catch(() => {
  });
  AccessibilityInfo3.addEventListener?.("reduceMotionChanged", (v) => {
    reducedMotionGate = v;
  });
} catch {
}
async function triggerHaptic(type) {
  try {
    switch (type) {
      case "light" /* LIGHT */:
        if (reducedMotionGate) return;
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        break;
      case "medium" /* MEDIUM */:
        if (reducedMotionGate) return;
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        break;
      case "heavy" /* HEAVY */:
        if (reducedMotionGate) return;
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
        break;
      case "success" /* SUCCESS */:
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        break;
      case "error" /* ERROR */:
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        break;
      case "warning" /* WARNING */:
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        break;
    }
  } catch (e) {
    console.warn("Haptics not available:", e);
  }
}
var haptics = {
  tap: () => triggerHaptic("light" /* LIGHT */),
  press: () => triggerHaptic("medium" /* MEDIUM */),
  success: () => triggerHaptic("success" /* SUCCESS */),
  error: () => triggerHaptic("error" /* ERROR */),
  like: () => triggerHaptic("medium" /* MEDIUM */),
  save: () => triggerHaptic("success" /* SUCCESS */),
  // NEW: Signature tactile vocabulary for Thryftverse
  scrollSnap: () => triggerHaptic("light" /* LIGHT */),
  priceTick: () => triggerHaptic("light" /* LIGHT */),
  imagePeek: () => triggerHaptic("light" /* LIGHT */),
  auctionTick: () => triggerHaptic("warning" /* WARNING */),
  coOwnPulse: () => triggerHaptic("medium" /* MEDIUM */),
  bundleAdd: () => triggerHaptic("success" /* SUCCESS */),
  glassTap: () => triggerHaptic("light" /* LIGHT */),
  heavyPress: () => triggerHaptic("heavy" /* HEAVY */),
  warning: () => triggerHaptic("warning" /* WARNING */),
  selection: () => triggerHaptic("light" /* LIGHT */)
};

// src/utils/hapticPatterns.ts
var HapticPatterns = {
  // Like / double-tap: two quick light taps — a tactile "heartbeat"
  like: () => {
    haptics.tap();
    setTimeout(() => haptics.tap(), 60);
  },
  // Purchase complete: medium impact → success notification
  purchaseComplete: () => {
    haptics.press();
    setTimeout(() => haptics.success(), 100);
  },
  // Bid placed: selection → light tap (commitment then confirmation)
  bidPlaced: () => {
    haptics.selection();
    setTimeout(() => haptics.tap(), 50);
  },
  // Outbid: warning notification — urgency without alarm
  outbid: () => {
    haptics.warning();
  },
  // Swipe-to-delete: heavy impact → error notification
  delete: () => {
    haptics.heavyPress();
    setTimeout(() => haptics.error(), 80);
  },
  // Reach end of feed: subtle selection tick
  feedEnd: () => {
    haptics.selection();
  },
  // Pull-to-refresh trigger: medium impact
  refresh: () => {
    haptics.press();
  },
  // Tab switch: selection tick
  tabSwitch: () => {
    haptics.selection();
  },
  // Toggle: light tap
  toggle: () => {
    haptics.tap();
  },
  // Long-press reveal: heavy impact
  longPress: () => {
    haptics.heavyPress();
  },
  // Co-Own unit purchased: success → light tap
  coOwnUnit: () => {
    haptics.success();
    setTimeout(() => haptics.tap(), 120);
  },
  // Auction won: success → success (double celebration)
  auctionWon: () => {
    haptics.success();
    setTimeout(() => haptics.success(), 200);
  },
  // Save / bookmark: light tap → selection
  save: () => {
    haptics.tap();
    setTimeout(() => haptics.selection(), 40);
  }
};

// src/hooks/useHaptic.ts
var ANDROID_IMPACT_ENABLED = true;
var isIOS2 = Platform2.OS === "ios";
var isAndroid = Platform2.OS === "android";
var impactSupported = isIOS2 || isAndroid && ANDROID_IMPACT_ENABLED;
var notificationSupported = isIOS2 || isAndroid;
var reducedMotionGate2 = false;
try {
  const { AccessibilityInfo: AccessibilityInfo3 } = __require("react-native");
  AccessibilityInfo3.isReduceMotionEnabled().then((v) => {
    reducedMotionGate2 = v;
  }).catch(() => {
  });
  AccessibilityInfo3.addEventListener?.("reduceMotionChanged", (v) => {
    reducedMotionGate2 = v;
  });
} catch {
}
function shouldSuppressImpact() {
  return !impactSupported || reducedMotionGate2;
}
var haptic = {
  light: () => {
    if (shouldSuppressImpact()) return;
    Haptics2.impactAsync(Haptics2.ImpactFeedbackStyle.Light).catch(() => {
    });
  },
  medium: () => {
    if (shouldSuppressImpact()) return;
    Haptics2.impactAsync(Haptics2.ImpactFeedbackStyle.Medium).catch(() => {
    });
  },
  heavy: () => {
    if (shouldSuppressImpact()) return;
    Haptics2.impactAsync(Haptics2.ImpactFeedbackStyle.Heavy).catch(() => {
    });
  },
  // iOS 16+ richer impact styles — fall back to Light/Medium on older OS.
  rigid: () => {
    if (shouldSuppressImpact()) return;
    const style = Haptics2.ImpactFeedbackStyle.Rigid;
    if (style) {
      Haptics2.impactAsync(style).catch(() => {
      });
    } else {
      Haptics2.impactAsync(Haptics2.ImpactFeedbackStyle.Medium).catch(() => {
      });
    }
  },
  soft: () => {
    if (shouldSuppressImpact()) return;
    const style = Haptics2.ImpactFeedbackStyle.Soft;
    if (style) {
      Haptics2.impactAsync(style).catch(() => {
      });
    } else {
      Haptics2.impactAsync(Haptics2.ImpactFeedbackStyle.Light).catch(() => {
      });
    }
  },
  success: () => {
    if (!notificationSupported) return;
    Haptics2.notificationAsync(Haptics2.NotificationFeedbackType.Success).catch(() => {
    });
  },
  error: () => {
    if (!notificationSupported) return;
    Haptics2.notificationAsync(Haptics2.NotificationFeedbackType.Error).catch(() => {
    });
  },
  warning: () => {
    if (!notificationSupported) return;
    Haptics2.notificationAsync(Haptics2.NotificationFeedbackType.Warning).catch(() => {
    });
  },
  selection: () => {
    if (!notificationSupported || reducedMotionGate2) return;
    Haptics2.selectionAsync().catch(() => {
    });
  },
  // Compound "haptics-as-language" gesture patterns. Each entry composes
  // the primitives above into a timed sequence that communicates a
  // specific UI event (like, purchase, bid, outbid, save, etc.).
  // See utils/hapticPatterns.ts for the full vocabulary.
  patterns: HapticPatterns,
  // Play a named AHAP pattern through the platform HapticsEngine (Core
  // Haptics on iOS, VibrationEffect on Android). Richer than the primitive
  // impact/notification calls above — used for celebratory, error, and
  // textured gesture feedback. No-op when the engine is unavailable.
  playPattern: (name) => {
    switch (name) {
      case "confirm":
        HapticsEngine.confirm();
        break;
      case "reject":
        HapticsEngine.reject();
        break;
      case "gestureStart":
        HapticsEngine.gestureStart();
        break;
      case "gestureEnd":
        HapticsEngine.gestureEnd();
        break;
      case "segmentTick":
        HapticsEngine.segmentTick();
        break;
      case "toggleOn":
        HapticsEngine.toggleOn();
        break;
      case "toggleOff":
        HapticsEngine.toggleOff();
        break;
      case "increment":
        HapticsEngine.increment();
        break;
      case "decrement":
        HapticsEngine.decrement();
        break;
      case "successCelebration":
        HapticsEngine.successCelebration();
        break;
      case "errorShake":
        HapticsEngine.errorShake();
        break;
    }
  }
};
function useHaptic() {
  return haptic;
}

// src/hooks/useMotionConfig.ts
import { useMemo as useMemo2 } from "react";

// src/theme/motionTokens.ts
import { Easing } from "react-native-reanimated";
var Motion = {
  duration: {
    instant: 0,
    /** 80ms — instant feedback (button press highlight). AGENTS §27.2. */
    touch: 80,
    /** 160ms — press release (slower than press-down for asymmetric feel).
     *  2026 micro-interaction research: press-down fast (80ms), release
     *  slower (160ms) — separates "sluggish" from "twitchy". */
    pressRelease: 160,
    /** 120ms — Quick feedback (tap, press). */
    fast: 120,
    /** 180ms — Standard state change (sheet open, tab switch). */
    normal: 180,
    /** 280ms — Larger transitions (screen push, modal). */
    slow: 280,
    /** 400ms — Emphasis moments (success animation). */
    slower: 400,
    /** 600ms — Hero/page transitions, elaborate onboarding moments. */
    crawl: 600,
    /** 120ms — Editor: snap-to-guide settle. */
    snapToGuide: 120,
    /** 180ms — Editor: layer selection lift. */
    layerLift: 180,
    /** 200ms — Editor: bottom-surface rail swap. */
    railSwap: 200,
    /** 150ms — Editor: trash-zone removal. */
    deleteDismiss: 150
  },
  // ── Motion tiers (2026 Apple HIG) ─────────────────────────────────────
  // Semantic grouping of durations into the three canonical tiers so
  // callers can reference a tier instead of a magic number. Each tier
  // maps to a duration band; reduced-motion collapses all to `instant`.
  tier: {
    /** 0ms — no visible motion. Reduced-motion fallback for all tiers. */
    instant: 0,
    /** 120ms — micro feedback: button presses, toggles, icon swaps. */
    micro: 120,
    /** 280ms — deliberate transition: sheet, tab switch, screen push. */
    deliberate: 280
  },
  // Spring configs (Reanimated 4 compatible).
  // Flagship range per AGENTS §27.3: damping 12–18, stiffness 120–280, mass 0.8–1.0.
  // Lower damping = more bounce. Higher stiffness = snappier.
  // Semantic presets per audit: tap, settle, sheet, reorder, success.
  // Do not create a bespoke spring per screen.
  spring: {
    // Quick tap feedback — snappy, settles fast
    tap: { damping: 18, stiffness: 280, mass: 0.8 },
    // Gentle press — slightly softer
    press: { damping: 15, stiffness: 200, mass: 0.9 },
    // Settle — layout settle after drag/reorder, controlled with minimal overshoot
    settle: { damping: 24, stiffness: 240, mass: 0.9 },
    // Sheet/modal entrance — smooth, confident
    sheet: { damping: 22, stiffness: 180, mass: 1 },
    // Flagship sheet entrance — faster settle, zero float.
    // Calibrated to iOS 26 sheet physics (~damping ratio 0.9, ~400ms settle).
    // Use for editor sheets that must feel premium (SheetContainer, effects sheets).
    sheetFlagship: { damping: 30, stiffness: 400, mass: 1 },
    // Entrance — generic entrance (alias for sheet, kept for backward compat)
    entrance: { damping: 22, stiffness: 180, mass: 1 },
    // Reorder — list reordering, controlled with slight liveliness
    reorder: { damping: 20, stiffness: 220, mass: 0.9 },
    // Card lift — playful but controlled
    lift: { damping: 16, stiffness: 160, mass: 1 },
    // Success celebration — bouncy, rare and brief
    success: { damping: 12, stiffness: 120, mass: 1 },
    // Shared element transition — smooth, no overshoot
    sharedElement: { damping: 26, stiffness: 200, mass: 1 },
    // Urgent attention pulse — unread indicators, alerts (tight, lively)
    urgency: { damping: 14, stiffness: 220, mass: 0.9 },
    // Segment indicator slide — controlled, no overshoot (tab rail, segmented controls)
    indicator: { damping: 24, stiffness: 240, mass: 0.9 },
    // Bounce-free content crossfade/slide — used for mode changes and directional slides
    glide: { damping: 28, stiffness: 260, mass: 1 },
    // Editor: snap-to-guide "safe-rack" settle — stiff, minimal overshoot
    snapTo: { damping: 12, stiffness: 300, mass: 0.9 },
    // Editor: layer becomes selected — slight lift
    layerLift: { damping: 16, stiffness: 220, mass: 0.9 },
    // Editor: bottom-surface rail swap — smooth, not bouncy
    railSwap: { damping: 20, stiffness: 200, mass: 0.8 },
    // Editor: trash-zone removal — fast, decisive
    deleteDismiss: { damping: 10, stiffness: 320, mass: 0.8 }
  },
  // Easing curves (for non-spring animations). Reanimated Easing functions.
  // 2026 Apple HIG: ease-out for entries, ease-in for exits, ease-in-out
  // for state changes. Never apply motion to static content — only to
  // interactive state changes (AGENTS.md §17).
  easing: {
    // Standard ease — for opacity fades
    smooth: Easing.inOut(Easing.ease),
    // Entrance — decelerate into rest (ease-out)
    entrance: Easing.out(Easing.cubic),
    // Exit — accelerate away (ease-in)
    exit: Easing.in(Easing.cubic),
    // Gentle ease-out for content reveals (slightly softer than entrance)
    easeOut: Easing.out(Easing.quad),
    // Sharp ease-in-out for icon swaps / state morphs
    crisp: Easing.inOut(Easing.cubic)
  },
  // ── Interaction → tier + easing mapping ─────────────────────────────────
  // The canonical assignment of motion tier and easing curve to each
  // interaction type. Callers should reference these instead of inventing
  // per-screen values. Every entry is an interactive state change —
  // static content never animates (AGENTS.md §17).
  mapping: {
    /** Button press — micro tier, spring (interactive feedback). */
    buttonPress: { tier: "micro", easing: "spring" },
    /** Sheet presentation — deliberate tier, ease-out (entry). */
    sheetPresentation: { tier: "deliberate", easing: "entrance" },
    /** Sheet dismissal — deliberate tier, ease-in (exit). */
    sheetDismissal: { tier: "deliberate", easing: "exit" },
    /** Tab switch — deliberate tier, ease-in-out (state change). */
    tabSwitch: { tier: "deliberate", easing: "crisp" },
    /** List item reveal — micro tier, ease-out (entry). */
    listItemReveal: { tier: "micro", easing: "entrance" },
    /** Toggle / icon swap — micro tier, ease-in-out (state change). */
    toggle: { tier: "micro", easing: "crisp" },
    /** Modal entrance — deliberate tier, ease-out (entry). */
    modalEntrance: { tier: "deliberate", easing: "entrance" },
    /** Screen push — deliberate tier, ease-out (entry). */
    screenPush: { tier: "deliberate", easing: "entrance" }
  },
  // Stagger delays for list entrance (AGENTS §17: do not animate every
  // historical item on initial load — cap cascades to the first viewport).
  stagger: {
    fast: 40,
    // 40ms between items — quick cascade
    normal: 60,
    // 60ms — standard cascade
    slow: 100,
    // 100ms — dramatic cascade
    // Maximum number of items to stagger on initial mount. Items beyond this
    // appear instantly so long lists do not animate their entire history
    // (AGENTS §16: "Do not animate every historical item on initial load").
    maxItems: 8
  },
  // ── Standardized transition presets ──────────────────────────────────────
  // The audit (§Motion architecture) calls for one global motion contract with
  // standardized transitions: FadeInDown for list items, slide for sheets,
  // spring for interactive feedback. These presets give every surface a
  // consistent entrance language without per-screen "magic" values.
  transitions: {
    /** List item entrance — FadeInDown. Used for feed/list rows. */
    listItem: {
      duration: 220,
      delay: 0,
      translateY: 8,
      easing: "entrance"
    },
    /** Sheet entrance — slide up + fade. Used for bottom sheets, modals. */
    sheet: {
      duration: 280,
      translateY: 24,
      easing: "entrance"
    },
    /** Tab content crossfade — directional slide + fade. */
    tabSwitch: {
      duration: 200,
      translateX: 12,
      easing: "crisp"
    },
    /** Mode/content crossfade — pure opacity, no travel. */
    crossfade: {
      duration: 180,
      easing: "smooth"
    },
    /** Media load crossfade — opacity only, never pop (Design.md §Component A). */
    mediaLoad: {
      duration: 250,
      easing: "smooth"
    },
    /** Shimmer sweep — continuous skeleton shimmer loop. ≤600ms per audit M6.
     *  Reduced-motion collapses this to a static placeholder (no animation). */
    shimmer: {
      duration: 600,
      easing: "smooth"
    }
  },
  // ── Gesture thresholds (audit §Gesture matrix) ───────────────────────────
  // Canonical thresholds so each media/editor screen does not invent its own.
  gestures: {
    /** Minimum horizontal pan distance before a swipe is recognised. */
    panThreshold: 8,
    /** Distance before a vertical dismiss drag is committed. */
    dismissThreshold: 100,
    /** Long-press time before a reveal/peek fires. */
    longPressMs: 350,
    /** Double-tap window for like / zoom. */
    doubleTapMs: 280,
    /** Pinch zoom below this factor snaps back to min. */
    pinchMinSnap: 1,
    /** Max zoom for standard media stages (detail surfaces may override). */
    pinchMaxDefault: 4
  }
};
var REDUCED_SPRING = { damping: 100, stiffness: 1e3, mass: 1 };
var REDUCED_TIMING = { duration: 0 };
var InteractionIntensity = {
  S0: 0,
  // invisible — filter chip toggle, sort — no haptic, silent state change
  S1: 1,
  // visual only — like/save/favorite — icon swap, no haptic
  S2: 2,
  // visual + subtle haptic — add-to-cart, send, confirm selection — light impact
  S3: 3,
  // dedicated success — publish listing, publish look — success surface + haptic
  S4: 4
  // celebratory — rare, first-ever publish, milestone
};
var editorInteractionIntensity = {
  filterChipToggle: InteractionIntensity.S0,
  sortChange: InteractionIntensity.S0,
  likeSave: InteractionIntensity.S1,
  addToCollection: InteractionIntensity.S1,
  confirmSelection: InteractionIntensity.S2,
  send: InteractionIntensity.S2,
  layerAdd: InteractionIntensity.S2,
  layerSelect: InteractionIntensity.S2,
  snapToGuide: InteractionIntensity.S2,
  zOrderChange: InteractionIntensity.S2,
  deleteLayer: InteractionIntensity.S3,
  publishLook: InteractionIntensity.S3,
  publishPoster: InteractionIntensity.S3,
  firstPublish: InteractionIntensity.S4
};

// src/hooks/useReducedMotion.ts
import React5 from "react";
import { AccessibilityInfo, Platform as Platform3 } from "react-native";
function useReducedMotion() {
  const { reducedMotion: inAppReducedMotion } = useAccessibilityPreferences();
  const [osReducedMotion, setOsReducedMotion] = React5.useState(false);
  React5.useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) {
        setOsReducedMotion(enabled);
      }
    }).catch(() => {
      if (mounted) {
        setOsReducedMotion(false);
      }
    });
    const subscription = AccessibilityInfo.addEventListener?.(
      "reduceMotionChanged",
      (enabled) => {
        if (mounted) {
          setOsReducedMotion(enabled);
        }
      }
    );
    return () => {
      mounted = false;
      subscription?.remove?.();
    };
  }, []);
  return osReducedMotion || inAppReducedMotion;
}
function useReducedTransparency() {
  const [reducedTransparency, setReducedTransparency] = React5.useState(Platform3.OS === "ios");
  React5.useEffect(() => {
    if (Platform3.OS !== "ios") {
      return;
    }
    let mounted = true;
    let receivedEvent = false;
    const subscription = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      (enabled) => {
        receivedEvent = true;
        if (mounted) setReducedTransparency(enabled);
      }
    );
    AccessibilityInfo.isReduceTransparencyEnabled().then((enabled) => {
      if (mounted && !receivedEvent) {
        setReducedTransparency(enabled);
      }
    }).catch(() => {
    });
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);
  return reducedTransparency;
}

// src/hooks/useMotionConfig.ts
function useMotionConfig() {
  const reducedMotion = useReducedMotion();
  return useMemo2(() => {
    const spring = reducedMotion ? {
      tap: REDUCED_SPRING,
      press: REDUCED_SPRING,
      settle: REDUCED_SPRING,
      sheet: REDUCED_SPRING,
      entrance: REDUCED_SPRING,
      reorder: REDUCED_SPRING,
      lift: REDUCED_SPRING,
      success: REDUCED_SPRING,
      sharedElement: REDUCED_SPRING,
      urgency: REDUCED_SPRING,
      indicator: REDUCED_SPRING,
      glide: REDUCED_SPRING,
      snapTo: REDUCED_SPRING,
      layerLift: REDUCED_SPRING,
      railSwap: REDUCED_SPRING,
      deleteDismiss: REDUCED_SPRING
    } : Motion.spring;
    const transitions = reducedMotion ? {
      listItem: { ...Motion.transitions.listItem, duration: Motion.duration.instant, translateY: 0 },
      sheet: { ...Motion.transitions.sheet, duration: Motion.duration.instant, translateY: 0 },
      tabSwitch: { ...Motion.transitions.tabSwitch, duration: Motion.duration.instant, translateX: 0 },
      crossfade: { ...Motion.transitions.crossfade, duration: Motion.duration.instant },
      mediaLoad: { ...Motion.transitions.mediaLoad, duration: Motion.duration.instant }
    } : Motion.transitions;
    return {
      duration: reducedMotion ? { ...Motion.duration, touch: 0, pressRelease: 0, fast: 0, normal: 0, slow: 0, slower: 0, crawl: 0 } : Motion.duration,
      // Tiers collapse to instant (0ms) under reduced motion so every
      // surface that references a tier settles instantly without travel.
      tier: reducedMotion ? { instant: 0, micro: 0, deliberate: 0 } : Motion.tier,
      spring,
      transitions,
      stagger: reducedMotion ? { fast: 0, normal: 0, slow: 0, maxItems: 0 } : Motion.stagger,
      gestures: Motion.gestures,
      mapping: Motion.mapping,
      // Timing config for withTiming calls — instant when reduced motion is on.
      timing: REDUCED_TIMING,
      // Convenience: true when full motion is allowed. Use to gate decorative
      // animation (shimmer, parallax) without branching on duration === 0.
      isEnabled: !reducedMotion,
      isReducedMotion: reducedMotion
    };
  }, [reducedMotion]);
}

// src/hooks/useModalFocusManagement.ts
import { useEffect as useEffect2, useRef } from "react";
import { findNodeHandle, AccessibilityInfo as AccessibilityInfo2 } from "react-native";
function useModalFocusManagement({
  visible,
  contentRef,
  triggerRef
}) {
  const wasVisibleRef = useRef(false);
  useEffect2(() => {
    const wasVisible = wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (visible && !wasVisible) {
      const timeoutId = setTimeout(() => {
        const node = findNodeHandle(contentRef.current);
        if (node) {
          AccessibilityInfo2.setAccessibilityFocus(node);
        }
      }, 100);
      return () => clearTimeout(timeoutId);
    }
    if (!visible && wasVisible) {
      if (triggerRef?.current) {
        const node = findNodeHandle(triggerRef.current);
        if (node) {
          AccessibilityInfo2.setAccessibilityFocus(node);
        }
      }
    }
  }, [visible, contentRef, triggerRef]);
}

// src/theme/sheetChrome.ts
import { useWindowDimensions } from "react-native";
var SheetChrome = {
  /** eBay `bottom_sheet_corner_radius` = 24dp; use the app's named sheet role. */
  radius: Radius.sheet,
  grabber: {
    /** Pinterest, Depop and eBay `m3_comp_sheet_bottom_docked_drag_handle_width` = 32dp. */
    width: 32,
    /** Pinterest, Depop and eBay `m3_comp_sheet_bottom_docked_drag_handle_height` = 4dp. */
    height: 4,
    borderRadius: Radius.full
  },
  handle: {
    /** The reference touch dimensions are 48dp; the app's row token owns that value. */
    touchHeight: Control.row,
    /** Pinterest, Depop and eBay `m3_bottom_sheet_drag_handle_bottom_padding` = 20dp. */
    bottomPadding: 20
  },
  /** Pinterest `bottom_sheet_header_cell_height` = 60dp. */
  header: {
    minHeight: 60
  },
  done: {
    /** Pinterest, Depop and eBay `m3_btn_dialog_btn_min_width` = 64dp. */
    minWidth: 64,
    /** Pinterest, Depop and eBay `abc_alert_dialog_button_dimen` = 48dp. */
    minHeight: Control.row
  },
  /** Pinterest, Depop and eBay `material_bottom_sheet_max_width` = 640dp. */
  maxWidth: 640,
  /** The app's three named 48dp touch aliases, all resolving to the same evidence. */
  touchTarget: {
    row: Control.row,
    hitSlop: HitSlop.target,
    icon: IconHitTarget.preferred
  }
};
function sheetFrameFor(windowWidth, cap = SheetChrome.maxWidth) {
  const width = Math.min(windowWidth, cap);
  const inset = (windowWidth - width) / 2;
  return { width, left: inset, right: inset };
}
function sheetContentWidthFor(windowWidth, cap = SheetChrome.maxWidth) {
  return sheetFrameFor(windowWidth, cap).width;
}

// src/platform/keyboard/KeyboardProvider.tsx
import React6 from "react";
import {
  KeyboardProvider as RNUKeyboardProvider,
  KeyboardAwareScrollView,
  KeyboardStickyView,
  useKeyboardHandler,
  useKeyboardContext
} from "react-native-keyboard-controller";

// src/components/LiquidGlassBackdrop.tsx
import React7 from "react";
import { Platform as Platform4, StyleSheet as StyleSheet2, View as View2 } from "react-native";
import { BlurView } from "expo-blur";
import {
  LiquidGlassView,
  isLiquidGlassSupported as packageSupported
} from "@callstack/liquid-glass";
function LiquidGlassBackdrop({
  intensity = 60,
  tint,
  style,
  fallbackColor,
  children,
  interactive = false,
  effect = "regular",
  absoluteFill = true
}) {
  const { colors: colors2, isDark } = useAppTheme();
  const reducedTransparency = useReducedTransparency();
  const resolvedTint = tint === "dark" || tint !== "light" && isDark ? "dark" : "light";
  const baseStyle = absoluteFill ? StyleSheet2.absoluteFill : null;
  if (Platform4.OS !== "ios" || reducedTransparency) {
    return /* @__PURE__ */ React7.createElement(View2, { style: [baseStyle, style, { backgroundColor: fallbackColor ?? colors2.background }] }, children);
  }
  if (packageSupported) {
    return /* @__PURE__ */ React7.createElement(
      LiquidGlassView,
      {
        interactive,
        effect,
        colorScheme: isDark ? "dark" : "light",
        style: [baseStyle, style]
      },
      children
    );
  }
  return /* @__PURE__ */ React7.createElement(
    BlurView,
    {
      intensity,
      tint: resolvedTint,
      style: [baseStyle, style]
    },
    children
  );
}

// src/components/BottomSheet.tsx
var VARIANT_CONFIGS = {
  // System-like utility sheet — restrained material.
  system: {
    shadow: Elevation.floating,
    backdropMaxOpacity: 1,
    useGlassBackdrop: false
  },
  // Keyboard-aware form/editor — same restrained material as system.
  form: {
    shadow: Elevation.floating,
    backdropMaxOpacity: 1,
    useGlassBackdrop: false
  },
  // Object/detail inspector — lighter backdrop so media behind stays visible.
  inspector: {
    shadow: Elevation.floating,
    backdropMaxOpacity: 0.72,
    useGlassBackdrop: false
  },
  // Payment/confirmation — clear consequence, no decorative blur.
  transaction: {
    shadow: Elevation.floating,
    backdropMaxOpacity: 1,
    useGlassBackdrop: false
  },
  // Full-bleed media experience — glass material is appropriate here.
  immersive: {
    shadow: Elevation.modal,
    backdropMaxOpacity: 1,
    useGlassBackdrop: true
  }
};
function BottomSheet({
  visible,
  onDismiss,
  children,
  header,
  footer,
  snapPoint = 0.55,
  variant = "system",
  blurIntensity = 25,
  springDamping = 18,
  triggerRef,
  scrollable = true
}) {
  void springDamping;
  const insets = useSafeAreaInsets();
  const haptic2 = useHaptic();
  const { spring, isEnabled: isEnabled2 } = useMotionConfig();
  const { colors: colors2, isDark } = useAppTheme();
  const { height: screenHeight, width: windowWidth } = useWindowDimensions2();
  const baseConfig = VARIANT_CONFIGS[variant];
  const variantConfig = baseConfig;
  const sheetFrame = sheetFrameFor(windowWidth);
  const sheetContentWidth = sheetContentWidthFor(windowWidth);
  const styles2 = React8.useMemo(
    () => createStyles(colors2, variantConfig, sheetContentWidth),
    [colors2, variantConfig, sheetContentWidth]
  );
  const sheetHeight = screenHeight * snapPoint;
  const translateY = useSharedValue(sheetHeight);
  const backdropOpacity = useSharedValue(0);
  const contextY = useSharedValue(0);
  const contentRef = React8.useRef(null);
  useModalFocusManagement({ visible, contentRef, triggerRef });
  const open = useCallback2(() => {
    translateY.value = withSpring(0, spring.entrance);
    backdropOpacity.value = withTiming(variantConfig.backdropMaxOpacity, {
      duration: isEnabled2 ? Motion.duration.normal : 0
    });
  }, [translateY, backdropOpacity, spring, isEnabled2, variantConfig.backdropMaxOpacity]);
  const close = useCallback2(() => {
    translateY.value = withSpring(sheetHeight, spring.entrance, (finished) => {
      if (finished) {
        runOnJS(onDismiss)();
      }
    });
    backdropOpacity.value = withTiming(0, {
      duration: isEnabled2 ? Motion.duration.normal : 0
    });
  }, [translateY, backdropOpacity, sheetHeight, onDismiss, spring, isEnabled2]);
  useEffect3(() => {
    if (visible) {
      open();
    } else {
      translateY.value = sheetHeight;
      backdropOpacity.value = 0;
    }
  }, [visible, open, translateY, backdropOpacity, sheetHeight]);
  useEffect3(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [visible, close]);
  const nativeScrollGesture = React8.useMemo(() => Gesture.Native(), []);
  const panGesture = Gesture.Pan().requireExternalGestureToFail(nativeScrollGesture).activeOffsetY([-10, 10]).failOffsetX([-15, 15]).onStart(() => {
    "worklet";
    contextY.value = translateY.value;
  }).onUpdate((e) => {
    "worklet";
    translateY.value = Math.max(0, contextY.value + e.translationY);
  }).onEnd((e) => {
    "worklet";
    const threshold = sheetHeight * 0.35;
    const shouldClose = translateY.value > threshold || e.velocityY > 600;
    if (shouldClose) {
      runOnJS(haptic2.medium)();
      runOnJS(close)();
    } else {
      translateY.value = withSpring(0, spring.entrance);
    }
  });
  const sheetStyle = useAnimatedStyle(() => {
    "worklet";
    return {
      transform: [{ translateY: translateY.value }]
    };
  });
  const backdropStyle = useAnimatedStyle(() => {
    "worklet";
    return {
      opacity: backdropOpacity.value,
      pointerEvents: backdropOpacity.value > 0.01 ? "auto" : "none"
    };
  });
  if (!visible) return null;
  return /* @__PURE__ */ React8.createElement(View3, { style: StyleSheet3.absoluteFill, pointerEvents: "box-none", accessibilityViewIsModal: true }, /* @__PURE__ */ React8.createElement(Reanimated.View, { style: [styles2.backdrop, backdropStyle] }, variantConfig.useGlassBackdrop ? /* @__PURE__ */ React8.createElement(
    LiquidGlassBackdrop,
    {
      intensity: blurIntensity,
      tint: isDark ? "dark" : "light",
      fallbackColor: "transparent",
      style: StyleSheet3.absoluteFill
    }
  ) : null, /* @__PURE__ */ React8.createElement(
    Pressable,
    {
      style: StyleSheet3.absoluteFill,
      onPress: close,
      accessibilityRole: "button",
      accessibilityLabel: "Close sheet",
      accessibilityHint: "Dismisses this overlay"
    }
  )), /* @__PURE__ */ React8.createElement(GestureDetector, { gesture: panGesture }, /* @__PURE__ */ React8.createElement(
    Reanimated.View,
    {
      ref: contentRef,
      accessibilityRole: "none",
      style: [
        styles2.sheet,
        {
          width: sheetFrame.width,
          left: sheetFrame.left,
          right: sheetFrame.right,
          height: sheetHeight + insets.bottom,
          paddingBottom: insets.bottom
        },
        sheetStyle
      ]
    },
    /* @__PURE__ */ React8.createElement(View3, { style: styles2.handleWrap, accessible: false, importantForAccessibility: "no-hide-descendants" }, /* @__PURE__ */ React8.createElement(View3, { style: styles2.handle })),
    header,
    /* @__PURE__ */ React8.createElement(GestureDetector, { gesture: nativeScrollGesture }, scrollable ? /* @__PURE__ */ React8.createElement(
      KeyboardAwareScrollView,
      {
        style: styles2.contentWrap,
        contentContainerStyle: { flexGrow: 1 },
        keyboardShouldPersistTaps: "handled",
        keyboardDismissMode: "on-drag"
      },
      children
    ) : /* @__PURE__ */ React8.createElement(View3, { style: styles2.contentWrap }, children)),
    footer
  )));
}
var createStyles = (colors2, config, contentWidth) => StyleSheet3.create({
  backdrop: {
    ...StyleSheet3.absoluteFill,
    // Semantic overlay token — standard dimming, not decoration.
    backgroundColor: colors2.overlay
  },
  sheet: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors2.surfaceElevated,
    borderTopLeftRadius: SheetChrome.radius,
    borderTopRightRadius: SheetChrome.radius,
    // Subtle upward-cast shadow for modal separation. The Elevation token
    // height is negated so the shadow casts above the sheet's top edge.
    shadowColor: config.shadow.shadowColor,
    shadowOffset: {
      width: config.shadow.shadowOffset.width,
      height: -config.shadow.shadowOffset.height
    },
    shadowOpacity: config.shadow.shadowOpacity,
    shadowRadius: config.shadow.shadowRadius,
    elevation: config.shadow.elevation,
    // Hairline top border for clean edge separation against the backdrop.
    borderTopWidth: StyleSheet3.hairlineWidth,
    borderColor: colors2.borderSubtle
  },
  handleWrap: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: SheetChrome.touchTarget.row,
    height: SheetChrome.handle.touchHeight,
    marginBottom: SheetChrome.handle.bottomPadding
  },
  handle: {
    width: SheetChrome.grabber.width,
    height: SheetChrome.grabber.height,
    borderRadius: SheetChrome.grabber.borderRadius,
    // Hairline chrome on an opaque sheet: in light mode 0.2 black over the
    // sheet composites to the palette border value, so one token covers
    // both themes instead of a per-theme blend.
    backgroundColor: colors2.border
  },
  contentWrap: {
    flex: 1,
    width: contentWidth,
    paddingHorizontal: Space.md
  }
});

// src/components/lookdetail/LookOverflowMenu.tsx
function LookOverflowMenuImpl({
  visible,
  isOwner,
  repostBusy,
  canSaveVideo,
  saveVideoBusy,
  onClose,
  onSaveVideo,
  onEdit,
  onDelete,
  onRecreate,
  onRepost,
  onReport
}) {
  const { colors: colors2 } = useAppTheme();
  const styles2 = useMemo3(() => createStyles2(colors2), [colors2]);
  const { t } = useAppTranslation("looks");
  const saveRowGlyph = saveVideoBusy ? /* @__PURE__ */ React9.createElement(ActivityIndicator, { size: "small", color: colors2.textPrimary }) : /* @__PURE__ */ React9.createElement(AppIcon, { name: "download-outline", size: IconSize.md, color: "textPrimary", opticalCenter: true, accessible: false });
  return /* @__PURE__ */ React9.createElement(BottomSheet, { visible, onDismiss: onClose, snapPoint: 0.55, scrollable: false }, /* @__PURE__ */ React9.createElement(
    View4,
    {
      style: styles2.overflowContent,
      accessibilityRole: "menu",
      accessibilityLabel: t("overflow.menu")
    },
    isOwner ? /* @__PURE__ */ React9.createElement(React9.Fragment, null, canSaveVideo ? /* @__PURE__ */ React9.createElement(
      Pressable2,
      {
        style: styles2.overflowItem,
        onPress: onSaveVideo,
        accessibilityRole: "menuitem",
        accessibilityLabel: saveVideoBusy ? t("overflow.savingVideoA11y") : t("overflow.saveVideo"),
        accessibilityHint: t("overflow.saveVideoHint"),
        disabled: saveVideoBusy
      },
      saveRowGlyph,
      /* @__PURE__ */ React9.createElement(Text, { style: [styles2.overflowItemText, saveVideoBusy && { color: colors2.textMuted }] }, saveVideoBusy ? t("overflow.savingVideo") : t("overflow.saveVideo"))
    ) : null, /* @__PURE__ */ React9.createElement(
      Pressable2,
      {
        style: styles2.overflowItem,
        onPress: onEdit,
        accessibilityRole: "menuitem",
        accessibilityLabel: t("overflow.edit"),
        accessibilityHint: t("overflow.editHint")
      },
      /* @__PURE__ */ React9.createElement(AppIcon, { name: "edit", size: IconSize.md, color: "textPrimary", opticalCenter: true, accessible: false }),
      /* @__PURE__ */ React9.createElement(Text, { style: styles2.overflowItemText }, t("overflow.edit"))
    ), /* @__PURE__ */ React9.createElement(View4, { style: styles2.overflowDivider }), /* @__PURE__ */ React9.createElement(
      Pressable2,
      {
        style: styles2.overflowItem,
        onPress: onDelete,
        accessibilityRole: "menuitem",
        accessibilityLabel: t("overflow.delete"),
        accessibilityHint: t("overflow.deleteHint")
      },
      /* @__PURE__ */ React9.createElement(AppIcon, { name: "trash", size: IconSize.md, color: "dangerText", opticalCenter: true, accessible: false }),
      /* @__PURE__ */ React9.createElement(Text, { style: [styles2.overflowItemText, { color: colors2.dangerText }] }, t("overflow.delete"))
    )) : /* @__PURE__ */ React9.createElement(React9.Fragment, null, /* @__PURE__ */ React9.createElement(
      Pressable2,
      {
        style: styles2.overflowItem,
        onPress: onRecreate,
        accessibilityRole: "menuitem",
        accessibilityLabel: t("overflow.recreate"),
        accessibilityHint: t("overflow.recreateHint")
      },
      /* @__PURE__ */ React9.createElement(AppIcon, { name: "bulb-outline", size: IconSize.md, color: "textPrimary", opticalCenter: true, accessible: false }),
      /* @__PURE__ */ React9.createElement(Text, { style: styles2.overflowItemText }, t("overflow.recreate"))
    ), /* @__PURE__ */ React9.createElement(
      Pressable2,
      {
        style: styles2.overflowItem,
        onPress: onRepost,
        accessibilityRole: "menuitem",
        accessibilityLabel: t("overflow.repostA11y"),
        accessibilityHint: t("overflow.repostHint"),
        disabled: repostBusy
      },
      repostBusy ? /* @__PURE__ */ React9.createElement(ActivityIndicator, { size: "small", color: colors2.textPrimary }) : /* @__PURE__ */ React9.createElement(AppIcon, { name: "repeat", size: IconSize.md, color: "textPrimary", opticalCenter: true, accessible: false }),
      /* @__PURE__ */ React9.createElement(Text, { style: [styles2.overflowItemText, repostBusy && { color: colors2.textMuted }] }, repostBusy ? t("overflow.reposting") : t("overflow.repost"))
    ), /* @__PURE__ */ React9.createElement(View4, { style: styles2.overflowDivider }), /* @__PURE__ */ React9.createElement(
      Pressable2,
      {
        style: styles2.overflowItem,
        onPress: onReport,
        accessibilityRole: "menuitem",
        accessibilityLabel: t("overflow.reportA11y"),
        accessibilityHint: t("overflow.reportHint")
      },
      /* @__PURE__ */ React9.createElement(AppIcon, { name: "warning", size: IconSize.md, color: "dangerText", opticalCenter: true, accessible: false }),
      /* @__PURE__ */ React9.createElement(Text, { style: [styles2.overflowItemText, { color: colors2.dangerText }] }, t("overflow.report"))
    ))
  ));
}
var LookOverflowMenu = React9.memo(LookOverflowMenuImpl);
function createStyles2(colors2) {
  return StyleSheet4.create({
    // ── Overflow menu — flagship bottom sheet anatomy ──
    overflowContent: {
      paddingBottom: Space.lg
    },
    overflowItem: {
      flexDirection: "row",
      alignItems: "center",
      gap: Space.md,
      minHeight: 48,
      paddingVertical: Space.smMd,
      paddingHorizontal: Space.lg
    },
    overflowItemText: {
      flex: 1,
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors2.textPrimary
    },
    overflowDivider: {
      height: StyleSheet4.hairlineWidth,
      backgroundColor: colors2.border,
      marginVertical: Space.xs
    }
  });
}

// src/components/lookdetail/__tests__/LookOverflowMenu.test.tsx
var colors = {
  textPrimary: "#111111",
  textSecondary: "#666666",
  textMuted: "#999999",
  brand: "#111111",
  brandLight: "rgba(0,0,0,0.08)",
  danger: "#B00020",
  success: "#00695C",
  warning: "#B26A00",
  dangerText: "#B00020",
  successText: "#00695C",
  warningText: "#B26A00",
  surface: "#FFFFFF",
  surfaceAlt: "#F5F5F5",
  surfaceElevated: "#EEEEEE",
  border: "#DDDDDD",
  overlay: "rgba(0,0,0,0.4)"
};
vi.mock("../../../theme/ThemeContext", () => ({
  useAppTheme: () => ({ colors, isDark: false })
}));
vi.mock("../../common/AppIcon", () => ({ AppIcon: () => null }));
vi.mock("../../../i18n/useAppTranslation", async () => {
  const { appTranslationWithEnglish: appTranslationWithEnglish2 } = await Promise.resolve().then(() => (init_englishCopy(), englishCopy_exports));
  return appTranslationWithEnglish2();
});
function handlers() {
  return {
    onClose: vi.fn(),
    onSaveVideo: vi.fn(),
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    onRecreate: vi.fn(),
    onRepost: vi.fn(),
    onReport: vi.fn()
  };
}
function renderSheet(overrides = {}) {
  const h = handlers();
  const props = {
    visible: true,
    isOwner: true,
    repostBusy: false,
    canSaveVideo: true,
    saveVideoBusy: false,
    ...h,
    ...overrides
  };
  let tree;
  act(() => {
    tree = TestRenderer.create(
      React10.createElement(
        AccessibilityPreferencesProvider,
        null,
        React10.createElement(LookOverflowMenu, props)
      )
    );
  });
  return { tree, handlers: h };
}
var isTextHost = (node) => node.type === "Text";
function labels(tree) {
  return tree.root.findAll(isTextHost).map((node) => String(node.props.children));
}
function rowFor(tree, label) {
  const labelNode = tree.root.findAll(isTextHost).find((node2) => String(node2.props.children) === label);
  if (!labelNode) throw new Error(`no row labelled "${label}" (labels: ${labels(tree).join(", ")})`);
  let node = labelNode;
  while (node && typeof node.props?.onPress !== "function") node = node.parent;
  if (!node) throw new Error(`row "${label}" has no press handler`);
  return node;
}
beforeEach(() => {
  vi.clearAllMocks();
});
describe("Look detail overflow sheet", () => {
  it("offers the owner the save above the management rows", () => {
    const { tree } = renderSheet();
    const shown = labels(tree);
    expect(shown).toContain("Save to camera roll");
    expect(shown.indexOf("Save to camera roll")).toBeLessThan(shown.indexOf("Edit look"));
    expect(shown[shown.length - 1]).toBe("Delete look");
  });
  it("pressing the row asks for the save", () => {
    const { tree, handlers: h } = renderSheet();
    act(() => {
      rowFor(tree, "Save to camera roll").props.onPress();
    });
    expect(h.onSaveVideo).toHaveBeenCalledTimes(1);
    expect(h.onClose).not.toHaveBeenCalled();
  });
  it("shows the row working while the file is being fetched", () => {
    const { tree } = renderSheet({ saveVideoBusy: true });
    const shown = labels(tree);
    expect(shown).toContain("Saving\u2026");
    expect(shown).not.toContain("Save to camera roll");
    const row = rowFor(tree, "Saving\u2026");
    expect(row.props.disabled).toBe(true);
    expect(row.props.accessibilityLabel).toBe("Saving this video");
  });
  it("does not offer a save it cannot keep", () => {
    const { tree } = renderSheet({ canSaveVideo: false });
    expect(labels(tree)).not.toContain("Save to camera roll");
    expect(labels(tree)).toEqual(["Edit look", "Delete look"]);
  });
  it("does not offer it in someone else\u2019s menu", () => {
    const { tree } = renderSheet({ isOwner: false, canSaveVideo: true });
    const shown = labels(tree);
    expect(shown).not.toContain("Save to camera roll");
    expect(shown).toContain("Recreate this look");
    expect(shown).toContain("Repost");
    expect(shown[shown.length - 1]).toBe("Report");
  });
  it("shows the repost row working while the repost runs", () => {
    const { tree } = renderSheet({ isOwner: false, canSaveVideo: false, repostBusy: true });
    const shown = labels(tree);
    expect(shown).toContain("Reposting\u2026");
    expect(rowFor(tree, "Reposting\u2026").props.disabled).toBe(true);
  });
  it("explains what each row does to a screen reader", () => {
    for (const isOwner of [true, false]) {
      const { tree } = renderSheet({ isOwner });
      const rows = tree.root.findAll((node) => node.props?.accessibilityRole === "menuitem");
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        expect(typeof row.props.accessibilityLabel).toBe("string");
        expect(typeof row.props.accessibilityHint).toBe("string");
      }
    }
  });
});
