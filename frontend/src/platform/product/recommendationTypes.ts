import type { Listing } from '../../domain';

export type RecommendationSectionKey =
  | 'similar_style'
  | 'same_brand'
  | 'same_size_condition'
  | 'better_price'
  | 'more_from_seller'
  | 'complete_the_look'
  | 'seen_in_looks'
  | 'inspired_by_saves'
  | 'continue_exploring';

export interface RecommendationLook {
  id: string;
  type: 'look';
  title: string;
  coverImage: string;
  creatorId: string;
  creatorUsername: string | null;
}

export type RecommendationItem = Listing | RecommendationLook;

export function isRecommendationLook(item: RecommendationItem): item is RecommendationLook {
  return (item as RecommendationLook).type === 'look';
}

export interface RecommendationSection {
  key: RecommendationSectionKey;
  title: string;
  subtitle?: string;
  reason?: string;
  personalised: boolean;
  items: RecommendationItem[];
  nextCursor?: string;
}

export interface RecommendationResponse {
  listingId: string;
  decision?: {
    /**
     * The serve this response came from, or absent when the response carried
     * none. The backend generates one per recommendation request (`rec_<uuid>`),
     * writes a `recommendation_serves` row plus one impression row per served
     * item, and returns it here.
     *
     * It is the only handle the client has on "this was shown to you by that
     * serve". Hiding or giving feedback on an item without it lands as an
     * unattributed interaction, so the tuning pipeline cannot tell a rejection
     * of this recommendation apart from a rejection of the listing in general.
     * A surface that shows recommendations but has no requestId cannot confirm
     * impressions at all, and `/interactions` 422s an attributed write whose
     * requestId has no confirmed impression row.
     *
     * Optional rather than required because a cached or fallback decision may not
     * carry one; absence must stay visible so no surface invents attribution.
     */
    requestId?: string;
    policyVersion: string;
    capabilityLevel: 'heuristic_baseline';
    trainedModel: false;
    generatedAt: string;
  };
  sections: RecommendationSection[];
}

export interface RecommendationRequest {
  listingId: string;
  sections?: RecommendationSectionKey[];
  limit?: number;
  cursor?: string;
  sessionId?: string;
}

export const RECOMMENDATION_REASON_CODES: Record<RecommendationSectionKey, string> = {
  similar_style: 'Same category and visual style',
  same_brand: 'Same brand',
  same_size_condition: 'Your size and condition',
  better_price: 'Lower price alternatives',
  more_from_seller: 'From the same seller',
  complete_the_look: 'Complementary categories',
  seen_in_looks: 'Tagged in community Looks',
  inspired_by_saves: 'Based on your saves',
  continue_exploring: 'Recently viewed and trending',
};

export const COMPLEMENTARY_CATEGORY_MAP: Record<string, string[]> = {
  tops: ['bottoms', 'outerwear', 'shoes', 'bags'],
  bottoms: ['tops', 'shoes', 'bags', 'outerwear'],
  dresses: ['shoes', 'bags', 'accessories', 'outerwear'],
  shoes: ['bottoms', 'dresses', 'bags'],
  bags: ['tops', 'bottoms', 'shoes', 'accessories'],
  outerwear: ['tops', 'bottoms', 'shoes', 'bags'],
  accessories: ['tops', 'dresses', 'bags'],
  jewellery: ['dresses', 'tops', 'bags'],
};

export function getComplementaryCategories(category: string | null | undefined): string[] {
  if (!category) return [];
  const normalized = category.toLowerCase().trim();
  return COMPLEMENTARY_CATEGORY_MAP[normalized] ?? [];
}
