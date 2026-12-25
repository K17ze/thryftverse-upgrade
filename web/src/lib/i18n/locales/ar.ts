/**
 * GENERATED FILE — do not edit by hand.
 * Regenerate: node scripts/sync-locales.mjs (from web/)
 * Source: frontend/src/i18n/locales/<code>.json (common, stateCopy, and the
 *         ported domain vocabulary paths listed in the generator)
 *         + authored chrome/sync/offline tables in the generator.
 */

import type { DeepPartial, Messages } from '../locales';

export const ar: DeepPartial<Messages> = {
  "common": {
    "buttons": {
      "save": "حفظ",
      "cancel": "إلغاء",
      "delete": "حذف",
      "edit": "تعديل",
      "share": "مشاركة",
      "retry": "إعادة المحاولة",
      "close": "إغلاق",
      "done": "تم",
      "continue": "متابعة",
      "clearAll": "مسح الكل",
      "clearFilters": "مسح عوامل التصفية",
      "browseAll": "تصفح الكل",
      "refresh": "تحديث",
      "follow": "متابعة",
      "unfollow": "إلغاء المتابعة",
      "message": "رسالة",
      "buy": "شراء",
      "bid": "مزايدة",
      "sell": "بيع",
      "ok": "حسناً",
      "confirm": "تأكيد",
      "verify": "تحقّق"
    },
    "states": {
      "loading": "جارٍ التحميل...",
      "loadingMore": "جارٍ تحميل المزيد...",
      "noResults": "لا توجد نتائج",
      "somethingWentWrong": "حدث خطأ ما",
      "youAreOffline": "أنت غير متصل",
      "retry": "إعادة المحاولة",
      "searching": "جارٍ البحث..."
    },
    "navigation": {
      "back": "رجوع",
      "home": "الرئيسية",
      "search": "بحث",
      "profile": "الملف الشخصي",
      "settings": "الإعدادات"
    },
    "actions": {
      "follow": "متابعة",
      "unfollow": "إلغاء المتابعة",
      "message": "رسالة",
      "buy": "شراء",
      "bid": "مزايدة",
      "sell": "بيع"
    },
    "trust": {
      "verified": "موثّق",
      "responseTime": "وقت الاستجابة",
      "reviews": "التقييمات",
      "followers": "المتابعون",
      "following": "يتابع"
    },
    "misc": {
      "items": "عناصر",
      "on": "تشغيل",
      "off": "إيقاف",
      "none": "لا شيء",
      "notSignedIn": "غير مسجّل الدخول"
    },
    "on": "مفعّل",
    "off": "معطّل",
    "none": "لا شيء",
    "mediaUpload": {
      "openDraft": "فتح المسودة",
      "audio": "صوت",
      "failed": "تعذّر الرفع",
      "paused": "متوقف مؤقتًا",
      "cancelling": "جارٍ الإلغاء…",
      "processing": "قيد المعالجة",
      "uploadComplete": "اكتمل الرفع",
      "photo": "صورة",
      "video": "فيديو"
    },
    "listingMedia": {
      "coverTag": "غلاف"
    },
    "accessibility": {
      "closePicker": "إغلاق المنتقي",
      "closePickerHint": "إغلاق ورقة المنتقي",
      "goBack": "رجوع",
      "backHint": "يعود إلى الشاشة السابقة"
    },
    "filters": {
      "removeSellerRating": "إزالة عامل التصفية الخاص بتقييم البائع",
      "removeColour": "إزالة اللون {{value}}",
      "removeMaterial": "إزالة الخامة {{value}}",
      "freeDelivery": "شحن مجاني",
      "removeFreeDelivery": "إزالة فلتر الشحن المجاني"
    }
  },
  "chrome": {
    "tabs": {
      "home": "الرئيسية",
      "explore": "استكشاف",
      "inbox": "البريد الوارد",
      "profile": "الملف الشخصي",
      "signIn": "تسجيل الدخول",
      "createAria": "إنشاء — أدرج عنصراً جديداً"
    },
    "nav": {
      "home": "الرئيسية",
      "explore": "استكشاف",
      "pulse": "Pulse",
      "coown": "Co-Own",
      "auctions": "مزادات",
      "live": "مباشر",
      "galleria": "Galleria"
    },
    "groups": {
      "categories": "الفئات",
      "discover": "اكتشاف",
      "invest": "استثمار",
      "track": "متابعة",
      "bid": "مزايدة",
      "sell": "بيع",
      "liveShopping": "تسوق مباشر",
      "editorial": "مقالات"
    },
    "links": {
      "allCategories": "كل الفئات",
      "collections": "المجموعات",
      "outfits": "الإطلالات",
      "searchByPhoto": "البحث بالصورة",
      "browseEverything": "تصفح الكل",
      "browseAssets": "تصفح الأصول",
      "yourPortfolio": "محفظتك",
      "pools": "مجموعات الشراء",
      "startPool": "ابدأ مجموعة شراء",
      "distributions": "التوزيعات",
      "priceAlerts": "تنبيهات الأسعار",
      "liveAuctions": "مزادات مباشرة",
      "myBids": "مزايداتي",
      "startAuction": "بدء مزاد",
      "listAnItem": "أدرج عنصراً",
      "sellerHub": "مركز البائع",
      "liveNow": "مباشر الآن",
      "goLive": "ابدأ البث المباشر",
      "latestIssue": "أحدث إصدار",
      "orders": "الطلبات",
      "wallet": "المحفظة",
      "aboutThryftverse": "حول Thryftverse",
      "inviteEarn": "ادعُ واكسب",
      "sustainability": "الاستدامة",
      "accessibility": "إتاحة الوصول",
      "buyerProtection": "حماية المشتري",
      "helpCentre": "مركز المساعدة",
      "supportCentre": "مركز الدعم",
      "settings": "الإعدادات",
      "privacy": "الخصوصية",
      "terms": "الشروط",
      "about": "حول",
      "help": "المساعدة",
      "support": "الدعم",
      "outfitBuilder": "منسّق الإطلالات"
    },
    "header": {
      "searchPlaceholder": "ابحث عن عناصر وماركات وأعضاء",
      "notifications": "الإشعارات",
      "inbox": "البريد الوارد",
      "bag": "السلة",
      "departments": "الأقسام",
      "sellNow": "بيع الآن"
    },
    "footer": {
      "tagline": "سوق الأزياء المستعملة.",
      "colShop": "تسوق",
      "colSell": "بيع",
      "colAbout": "حول",
      "colHelp": "المساعدة",
      "legalAria": "القانونية والمساعدة",
      "madeFor": "مصنوع من أجل الأزياء الدائرية",
      "copyright": "© 2026 Thryftverse"
    },
    "account": {
      "yourAccount": "حسابك",
      "menu": "الحساب",
      "viewProfile": "عرض الملف الشخصي",
      "saved": "المحفوظات",
      "offers": "العروض",
      "aiAgents": "وكلاء الذكاء الاصطناعي",
      "signOut": "تسجيل الخروج"
    },
    "search": {
      "suggestions": "اقتراحات البحث",
      "matchingItems": "عناصر مطابقة",
      "members": "الأعضاء",
      "recent": "عمليات البحث الأخيرة",
      "trending": "عمليات بحث رائجة",
      "popularBrands": "ماركات رائجة",
      "removeRecent": "إزالة \"{term}\" من عمليات البحث الأخيرة"
    },
    "aria": {
      "primaryNav": "رئيسي",
      "sections": "أقسام {label}"
    }
  },
  "stateCopy": {
    "actions": {
      "tryAgain": "حاول مجدداً",
      "refresh": "تحديث",
      "browseListings": "تصفح العناصر",
      "addListing": "أضف عنصراً",
      "clearFilters": "مسح الفلاتر"
    }
  },
  "sync": {
    "live": "مباشر",
    "syncing": "جاري المزامنة…",
    "offline": "غير متصل",
    "cached": "مخزّن مؤقتًا",
    "pendingCount": "{count} في انتظار المزامنة",
    "retryFailed": "إعادة المحاولات الفاشلة",
    "discardFailed": "تجاهل المحاولات الفاشلة"
  },
  "offline": {
    "banner": "أنت غير متصل. يتم عرض المحتوى المخزّن."
  },
  "listing": {
    "status": {
      "reserved": {
        "label": "محجوزة"
      },
      "scheduled": {
        "label": "مجدول",
        "explanation": "سيُنشر هذا الإعلان في الوقت الذي حدّدته. لا يمكن للمشترين رؤيته قبل ذلك.",
        "actionLabel": "إلغاء الجدولة",
        "outcome": "أُزيل من الجدولة. يبقى مسودة حتى تنشره."
      },
      "risk_pending": {
        "label": "قيد المراجعة",
        "explanation": "هذا الإعلان معلّق ريثما تتم مراجعته. لا يمكن تغيير حالته الآن."
      },
      "active": {
        "label": "نشط"
      },
      "draft": {
        "label": "مسودة"
      },
      "paused": {
        "label": "متوقف مؤقتًا"
      },
      "sold": {
        "label": "تم البيع"
      },
      "deleted": {
        "label": "محذوف"
      },
      "unknown": {
        "label": "غير معروف"
      }
    },
    "manage": {
      "relist": {
        "action": "إعادة النشر",
        "success": "تمت إعادة نشر الإعلان",
        "notEligible": "لا يمكن إعادة نشر هذا الإعلان",
        "failed": "تعذّرت إعادة نشر الإعلان"
      }
    },
    "detail": {
      "browseSimilar": "تصفح مشابه",
      "messageSeller": "رسالة",
      "buyNow": "اشترِ الآن",
      "makeOffer": "قدّم عرضاً"
    }
  },
  "inventory": {
    "summary": {
      "items": "العناصر",
      "active": "نشط",
      "paused": "متوقف مؤقتًا",
      "sold": "تم البيع"
    },
    "tabs": {
      "all": "الكل",
      "active": "نشط",
      "paused": "متوقف مؤقتًا",
      "sold": "تم البيع",
      "draft": "مسودة"
    }
  },
  "search": {
    "sort": {
      "newest": "الأحدث",
      "mostLiked": "الأكثر إعجاباً"
    }
  },
  "wantedItems": {
    "title": "أبحث عن",
    "subtitle": "أخبرنا بما تبحث عنه.",
    "guestNote": "سجّل الدخول لنشر ما تبحث عنه.",
    "composer": {
      "label": "بماذا تبحث؟",
      "placeholder": "مثال: دوك مارتن مقاس 10، جاكيت كارهارت من التسعينيات",
      "addDetails": "إضافة تفاصيل (العلامة، المقاس، الميزانية)",
      "hideDetails": "إخفاء التفاصيل",
      "brand": "العلامة التجارية",
      "category": "الفئة",
      "size": "المقاس",
      "maxPrice": "أقصى سعر (£)",
      "maxPriceA11y": "أقصى سعر بالجنيه الإسترليني",
      "post": "نشر الطلب",
      "posting": "جارٍ النشر…",
      "tooShort": "صف ما تبحث عنه (حرفان على الأقل).",
      "postError": "تعذّر نشر طلبك. حاول مجددًا."
    },
    "board": {
      "heading": "ما يبحث عنه المجتمع",
      "loading": "جارٍ التحميل…",
      "error": "تعذّر تحميل الطلبات الآن.",
      "retry": "إعادة المحاولة",
      "empty": "لا توجد طلبات مفتوحة بعد. كن أول من ينشر ما يبحث عنه.",
      "loadMore": "تحميل المزيد",
      "loadingMore": "جارٍ التحميل…"
    },
    "mine": {
      "heading": "طلباتي",
      "empty": "لم تنشر طلبًا بعد.",
      "open": "مفتوح",
      "fulfilled": "مكتمل",
      "withdrawn": "مسحوب",
      "offerCount_one": "عرض {{count}}",
      "offerCount_other": "{{count}} عرض",
      "offers": "العروض",
      "hideOffers": "إخفاء العروض",
      "offersLoading": "جارٍ تحميل العروض…",
      "offersError": "تعذّر تحميل العروض.",
      "offersEmpty": "لا توجد عروض بعد.",
      "markFulfilled": "وضع علامة مكتمل",
      "saving": "جارٍ الحفظ…",
      "reopen": "إعادةفتح",
      "withdraw": "سحب",
      "removing": "جارٍ السحب…",
      "foundWhatYouWereLookingFor": "هل وجدت ما كنت تبحث عنه؟"
    },
    "matches": {
      "heading": "أشخاص يبحثون عما لديك",
      "empty": "لا توجد طلبات مفتوحة تطابق إعلاناتك النشطة بعد. ستظهر هنا الطلبات التي تحمل علامتك التجارية أو فئتك أو مقاسك.",
      "matchedOne": "يطابق إعلانك",
      "matchedOther": "يطابق {{count}} من إعلاناتك",
      "reply": "رد",
      "sending": "جارٍ الإرسال…",
      "sent": "أُرسل",
      "replyError": "تعذّر إرسال ردك.",
      "fromNotification": "من إشعارك",
      "noLongerMatch": "الطلب الموجود في إشعارك لم يعد تطابقًا مفتوحًا — ربما اكتمل أو تم سحبه."
    },
    "replies": {
      "heading": "ردودي",
      "empty": "لم ترد على أي طلب بعد. عندما يبحث أحدهم عما لديك، رد من التطابقات أعلاه.",
      "offered": "عرضت {{title}}",
      "aListing": "إعلان"
    },
    "a11y": {
      "viewOffers": "عرض العروض لـ {{query}}",
      "hideOffers": "إخفاء العروض لـ {{query}}",
      "withdraw": "سحب الطلب: {{query}}",
      "reopen": "إعادة فتح الطلب: {{query}}",
      "markFulfilled": "وضع علامة مكتمل على الطلب: {{query}}",
      "viewOffer": "عرض {{title}} من @{{username}}، £{{price}}"
    }
  }
};
