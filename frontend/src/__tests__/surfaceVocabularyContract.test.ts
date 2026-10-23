import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * The contract behind the vocabulary authored for surfaces whose copy calls already existed
 * but had no strings: the item-detail trust rows, the seller's away state on the seller card,
 * the public profile's rating/response/member-since lines, the search suggestion sheet's own
 * rows, hints and states, the bid sheet's extended-bidding notice, the group agent's
 * connect/remove controls, and the bot builder's publish action.
 *
 * Those surfaces were showing their key names - to a sighted user on the screen and to a
 * screen reader - because `t()` returns the key when no catalogue provides the value. For the
 * last three that is exactly what `npm run i18n:check` reported: seven calls under
 * "dead - no namespace in scope resolves it, and the call has no fallback", one of them a
 * call at a copy *group* rather than a leaf. This test is what keeps the strings, their
 * interpolation contract and the deliberate *non*-additions in place. The namespace
 * reachability of each call is measured by that gate, which reads the source; this file
 * measures the copy.
 *
 * The last group is the other direction of the same defect: copy that belongs to the
 * catalogue was being written by the *caller* of a shared component. `CommerceDetailSellerRow`
 * took a finished sentence from each surface that used it, so the auction PDP said "12 sales ·
 * 92.4% response" and the Co-Own asset detail said "4.8★", in English, on a screen whose
 * every other word was translated. The strings those two callers were hand-writing are
 * authored here (`listing.detail.offerResponseRate`, the unnamed-row names, the message
 * control's label and its pending state), and the guard checks that neither caller writes a
 * trust sentence, a role label or a tier name in a literal any more.
 *
 * The group after it is the same defect inside one screen. A support case offers two decisions
 * - accept the resolution, or appeal it - and the appeal half of that pair was authored while
 * the accept half was hand-written at the call site with `defaultValue` strings. On a device in
 * any other language the user was asked to *accept* a decision in English and to *contest* the
 * same decision in their own language. The copy authored there also corrects what the strings
 * said: the accept sheet implied the decision was finished, while
 * backend/api/src/routes/support.ts:640-673 lets a closed case back to 'queued' through exactly
 * this appeal, and the notice below the controls told every closed reader to contact support
 * even when the screen was showing them the control that reopens it.
 *
 * The interpolation contract in INTERPOLATION is not invented here: each parameter name is
 * the one the component passes (SellerInfoCard passes `date`, ProfileHero passes
 * `rating`/`count`/`label`/`date`, SearchAutocomplete passes `term`, BidSheet passes `time`
 * with the extended close its own bid response carried, GroupBotManagementScreen passes
 * `name`). A key authored with the wrong parameter name renders its own placeholder to the
 * user, which is the failure mode this exists to catch.
 */

const CATALOGUE = JSON.parse(
  readFileSync(new URL('../i18n/locales/en.json', import.meta.url), 'utf8'),
) as Record<string, unknown>;

const at = (path: string): unknown =>
  path.split('.').reduce<unknown>((node, key) => {
    if (node && typeof node === 'object' && key in node) return (node as Record<string, unknown>)[key];
    return undefined;
  }, CATALOGUE);

const text = (path: string): string => {
  const value = at(path);
  expect(typeof value, `${path} is not a string`).toBe('string');
  return value as string;
};

const AUTHORED = [
  'listing.detail.sellerAway',
  'listing.detail.sellerAwayBack',
  'listing.detail.trust.buyerProtection',
  'listing.detail.trust.buyerProtectionHint',
  'listing.detail.trust.secureCheckout',
  'listing.detail.trust.secureCheckoutDetail',
  'listing.detail.trust.memberSince',
  'listing.detail.trust.seeAllReviews',
  'listing.detail.trust.seeAllReviewsHint',
  'profile.hero.ratedA11y',
  'profile.hero.ratedWithCountA11y_one',
  'profile.hero.ratedWithCountA11y_other',
  'profile.hero.replies',
  'profile.hero.joined',
  'search.autocomplete.searchForHint',
  'search.autocomplete.recentA11y',
  'search.autocomplete.trendingA11y',
  'search.autocomplete.categoryA11y',
  'search.autocomplete.fillAndSearchHint',
  'search.autocomplete.clearRecent',
  'search.autocomplete.clearRecentA11y',
  'search.autocomplete.dismissA11y',
  'search.autocomplete.demo',
  'search.autocomplete.loading',
  'search.errors.syncUnavailable',
  'commerce.auction.extendedBidding',
  'commerce.auction.finalWindowNotice',
  'commerce.auction.biddingExtendedWithTime',
  'agents.groupMgmt.connectA11y',
  'agents.groupMgmt.removeA11y',
  'agents.builder.publish.action',
  'listing.detail.offerResponseRate',
  'listing.detail.unnamedSellerProfile',
  'listing.detail.unnamedIssuerProfile',
  'listing.detail.messageSeller',
  'listing.detail.messageSellerPending',
  'coOwn.detail.issuerProfileHint',
  'support.case.acceptAction',
  'support.case.acceptA11y',
  'support.case.acceptTitle',
  'support.case.acceptBody',
  'support.case.acceptConfirm',
  'support.case.acceptHint',
  'support.case.acceptToast',
  'support.case.acceptError',
  'support.case.acceptNotResolved',
  'support.case.acceptAlreadyClosed',
  'support.case.appealHint',
  'support.case.sendHint',
  'support.case.closedNoticeAppealable',
];

const INTERPOLATION: Record<string, string[]> = {
  'listing.detail.sellerAwayBack': ['date'],
  'listing.detail.trust.memberSince': ['date'],
  'profile.hero.ratedA11y': ['rating'],
  'profile.hero.ratedWithCountA11y_one': ['rating', 'count'],
  'profile.hero.ratedWithCountA11y_other': ['rating', 'count'],
  'profile.hero.replies': ['label'],
  'profile.hero.joined': ['date'],
  'search.autocomplete.recentA11y': ['term'],
  'search.autocomplete.trendingA11y': ['term'],
  'search.autocomplete.categoryA11y': ['term'],
  'commerce.auction.biddingExtendedWithTime': ['time'],
  'agents.groupMgmt.connectA11y': ['name'],
  'agents.groupMgmt.removeA11y': ['name'],
  'listing.detail.offerResponseRate': ['percent'],
};

const render = (path: string, params: Record<string, string>) =>
  Object.entries(params).reduce(
    (value, [name, replacement]) => value.replaceAll(`{{${name}}}`, replacement),
    text(path),
  );

const placeholdersIn = (value: string) =>
  (value.match(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g) ?? []).map((token) => token.replace(/[{}]/g, '').trim());

describe('the item-detail trust rows', () => {
  it('name the protection, the payment path and the seller, in the order a buyer reads them', () => {
    expect(text('listing.detail.trust.buyerProtection')).toBe('Buyer Protection');
    expect(text('listing.detail.trust.secureCheckout')).toBe('Secure checkout');
    expect(text('listing.detail.trust.seeAllReviews')).toBe('See all reviews');
  });

  it('say when the seller joined rather than labelling a date nobody can read', () => {
    expect(render('listing.detail.trust.memberSince', { date: 'October 2021' })).toBe(
      'Member since October 2021',
    );
  });

  it('describe what pressing each row does', () => {
    expect(placeholdersIn(text('listing.detail.trust.buyerProtectionHint'))).toEqual([]);
    expect(text('listing.detail.trust.buyerProtectionHint')).toContain('covered');
    expect(text('listing.detail.trust.seeAllReviewsHint')).toContain('reviews');
  });

  it('state the payment rule the app already applies elsewhere, without inventing a new one', () => {
    const detail = text('listing.detail.trust.secureCheckoutDetail');
    expect(detail).toContain('app');
    // The same rule the chat surface states: off-platform payment is outside protection.
    expect(text('messaging.safety.body')).toContain('Off-platform payments');
  });
});

describe('the seller away on the seller card', () => {
  it('uses the same words the away vocabulary already uses', () => {
    expect(text('listing.detail.sellerAway')).toBe(text('common.awayMode.dockBadge'));
    expect(text('listing.detail.sellerAwayBack')).toContain('back');
    expect(text('listing.detail.sellerAwayBack')).toContain('{{date}}');
    expect(render('listing.detail.sellerAwayBack', { date: '24 October' })).toContain('24 October');
  });
});

describe('the public profile stats', () => {
  it('read as sentences, not as three labels bolted onto numbers', () => {
    // The wording is the one publicProfileShopIdentity.test.tsx names as the acceptance
    // target for this surface; a label that differs from it finds nothing for a screen
    // reader to land on even when both are "reasonable".
    expect(render('profile.hero.ratedWithCountA11y_other', { rating: '4.8', count: '23' })).toBe(
      'Rated 4.8 from 23 reviews — view reviews',
    );
    expect(render('profile.hero.joined', { date: 'June 2024' })).toBe('Joined June 2024');
    expect(render('profile.hero.replies', { label: 'within 2h' })).toBe('Replies within 2h');
  });

  it('has a plural pair whose two forms differ where the language needs them to', () => {
    const one = text('profile.hero.ratedWithCountA11y_one');
    const other = text('profile.hero.ratedWithCountA11y_other');
    expect(one).not.toBe(other);
    expect(render('profile.hero.ratedWithCountA11y_one', { rating: '5.0', count: '1' })).toContain('from 1 review');
    expect(render('profile.hero.ratedWithCountA11y_other', { rating: '4.8', count: '128' })).toContain(
      'from 128 reviews',
    );
  });

  it('describes the figure the profile actually shows, without inventing a scale', () => {
    const label = text('profile.hero.ratedA11y');
    expect(label).not.toMatch(/out of 5|\/ ?5|best|top|excellent|great/i);
    expect(render('profile.hero.ratedA11y', { rating: '4.8' })).toContain('4.8');
  });
});

describe('the search suggestion sheet', () => {
  it('labels each suggestion by what it is, the way the reference products do', () => {
    expect(render('search.autocomplete.recentA11y', { term: 'carhartt' })).toBe('Recent search: carhartt');
    expect(render('search.autocomplete.trendingA11y', { term: 'leather jacket' })).toBe(
      'Trending search: leather jacket',
    );
    expect(render('search.autocomplete.categoryA11y', { term: 'denim' })).toBe('Browse the denim category');
  });

  it('has its own states, and the fallback one says what is not live', () => {
    expect(text('search.autocomplete.loading')).toBe('Finding suggestions');
    const demo = text('search.autocomplete.demo');
    expect(demo).toContain('built-in');
    expect(demo).not.toMatch(/perfect|all results/i);
  });

  it('keeps the dismiss and clear controls describable', () => {
    expect(text('search.autocomplete.dismissA11y')).toContain('search');
    expect(text('search.autocomplete.clearRecent')).toBe('Clear recent searches');
    expect(text('search.autocomplete.clearRecentA11y')).toContain('above');
  });

  it('names the listings sync as the listings sync, not as a failed search', () => {
    const sync = text('search.errors.syncUnavailable');
    expect(sync.toLowerCase()).toContain('listings');
    expect(sync).not.toBe(text('search.errors.searchUnavailableBody'));
  });
});

describe('the strings this round deliberately did not write', () => {
  // Six calls ask for strings the catalogue already has a few lines from them. Writing a
  // second copy would give one thing a third name, so the gap is recorded as a call to
  // repoint instead, and this is what keeps the duplicate from arriving later by accident.
  const NOT_AUTHORED = [
    'search.autocomplete.recent',
    'search.autocomplete.trending',
    'search.autocomplete.categories',
    'search.autocomplete.searchFor',
    'search.placeholderMarketplace',
    'search.filters.openSearchHint',
  ];

  it('are not sitting beside the canonical strings they should be pointing at', () => {
    for (const path of NOT_AUTHORED) expect(at(path), `${path} duplicates an existing string`).toBeUndefined();
  });

  it('still have the canonical string they can be pointed at', () => {
    expect(text('search.sections.recent')).toBe('Recent');
    expect(text('search.sections.trending')).toBe('Trending searches');
    expect(text('search.sections.categories')).toBe('Categories');
    expect(text('search.typeahead.searchFor')).toContain('{{query}}');
    expect(text('search.placeholder')).not.toHaveLength(0);
    expect(text('search.filters.openSheetHint')).toContain('filter');
  });
});

describe("the bid sheet's extended-bidding notice", () => {
  // The states these strings describe are defined in the app already
  // (src/utils/auctionDetailLogic.ts:934-968: 'may_extend' means a bid placed now will push
  // the end out, 'extended' means a committed bid already moved it), and so is the mechanic
  // (backend/api/src/config.ts:636-642, applied at bid time in routes/auctions.ts). The
  // short-form vocabulary was there - `mayExtend`, `extended`, used by AuctionCountdownBar -
  // and the sentence was not, so the sheet asked for four keys no catalogue provided and a
  // bidder about to commit a binding amount read the key names instead.
  it('states each state once, under the name the rest of the app already uses', () => {
    // The four dead calls included two names for a state this catalogue already had. A second
    // name is how the same fact arrives on screen twice in two different words.
    expect(at('commerce.auction.biddingExtended')).toBeUndefined();
    expect(at('commerce.auction.finalWindowNotice')).toBeDefined();
    expect(text('commerce.auction.extended')).toBe('Bidding extended');
    expect(text('commerce.auction.mayExtend')).toBe('May extend');
  });

  it('names the mechanic as a row label, distinct from the states that row carries', () => {
    const label = text('commerce.auction.extendedBidding');
    expect(label).toBe('Extended bidding');
    expect(label).not.toBe(text('commerce.auction.extended'));
    expect(label.toLowerCase()).not.toBe(text('commerce.auction.mayExtend').toLowerCase());
  });

  it("says what bidding now does, without naming a duration no lot's copy has computed", () => {
    const notice = text('commerce.auction.finalWindowNotice');
    expect(notice.toLowerCase()).toContain('extend');
    // The trigger window and the extension step are per-auction values carried on the auction
    // row (backend/api/src/routes/auctionBidTerms.ts:22, 256-258; applied at bid time in
    // backend/api/src/index.ts:40666-40692). Copy that says "5 minutes" would be a guess
    // about somebody else's lot - and the extension is capped, which a sentence about a
    // single bid cannot promise either.
    expect(notice).not.toMatch(/\d+\s*(second|minute|sec|min|hour|hr)/i);
    expect(notice).not.toMatch(/always|guaranteed|indefinitely/i);
  });

  it('gives the new close when the bid response proves one, in the same words as the short form', () => {
    const withTime = text('commerce.auction.biddingExtendedWithTime');
    expect(withTime.startsWith(text('commerce.auction.extended'))).toBe(true);
    expect(render('commerce.auction.biddingExtendedWithTime', { time: '21:40' })).toContain('21:40');
  });
});

describe('the group agent connect and remove controls', () => {
  // One icon-only control (+ / −) whose whole meaning lives in its accessible name. The name
  // it asked for existed in no catalogue, so a screen reader heard "groupMgmt.connectA11y"
  // where a sighted user saw a plus sign (§13: no icon-only control without a label).
  it('names the agent the control acts on, in the verbs this namespace already uses', () => {
    expect(render('agents.groupMgmt.connectA11y', { name: 'Parcel concierge' })).toBe(
      'Connect Parcel concierge to this chat',
    );
    expect(render('agents.groupMgmt.removeA11y', { name: 'Parcel concierge' })).toBe(
      'Remove Parcel concierge from this chat',
    );
    expect(text('agents.groupMgmt.agentConnected').toLowerCase()).toContain('connect');
    expect(text('agents.groupMgmt.agentRemoved').toLowerCase()).toContain('remove');
  });

  it('describes the two states of one control as two different actions', () => {
    expect(text('agents.groupMgmt.connectA11y')).not.toBe(text('agents.groupMgmt.removeA11y'));
    expect(text('agents.groupMgmt.connectA11y').toLowerCase()).not.toContain('remove');
    expect(text('agents.groupMgmt.removeA11y').toLowerCase()).not.toContain('connect');
  });
});

describe("the bot builder's publish action", () => {
  // `agents.builder.publish` is the publish step's copy group - a namespace with leaves
  // inside it (ready, validate, saveDraft). The primary button pointed at the group, so the
  // lookup returned an object, i18next fell back to the key, and the control a user presses
  // to publish read "builder.publish".
  it('is a leaf the call can reach, not the group the call was pointing at', () => {
    expect(typeof at('agents.builder.publish')).toBe('object');
    expect(typeof at('agents.builder.publish.action')).toBe('string');
  });

  it('says publish, and does not borrow the wording of the other actions in the step', () => {
    const action = text('agents.builder.publish.action');
    expect(action.toLowerCase()).toBe('publish');
    expect(action).not.toBe(text('agents.builder.publish.saveDraft'));
    expect(action).not.toBe(text('agents.builder.publish.saveDraftOnly'));
    expect(action).not.toBe(text('agents.builder.publish.validate'));
    // An already-published agent keeps its own, different label - saving and publishing are
    // two things the user can do to a live agent.
    expect(action).not.toBe(text('agents.builder.publishAgain'));
  });
});

describe('the seller row and the surfaces that call it', () => {
  // The rendered behaviour of this primitive is asserted in
  // src/__tests__/sellerRowTrustFacts.test.tsx, which mounts it. What is guarded here is the
  // contract at the call sites: a shared component that accepts a finished sentence invites
  // every caller to write its own, and that is how one app ends up saying the same fact four
  // ways - the same defect utils/sellerStanding.ts documents for the rating line, arriving a
  // second time through the props of the row that renders it.
  const readSource = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const row = readSource('../components/commerce/detail/CommerceDetailSellerRow.tsx');
  const auctionCaller = readSource('../components/auctiondetail/AuctionDetailSellerSection.tsx');
  const issuerCaller = readSource('../components/coown/asset-detail/AssetDetailIdentity.tsx');

  it('takes facts and a tier from its callers, and no pre-written trust sentence', () => {
    expect(row).toContain('facts?: CommerceDetailSellerRowFacts');
    expect(row).toContain('tierLine?: string');
    // The two prop declarations that let a caller hand the row a finished sentence. (The
    // names still appear in the file's own explanation of what the contract replaced.)
    expect(row).not.toMatch(/\bratingLine\??\s*:/);
    expect(row).not.toMatch(/\bstatsLine\??\s*:/);
    // And the literals those sentences used to carry.
    expect(row).not.toContain("'Verified issuer'");
    expect(row).not.toContain("roleLabel ?? 'Seller'");
  });

  it("says what the response rate is, in the backend's own terms, with no invented window", () => {
    // backend/api/src/lib/sellerPerformance.ts:350-371 defines response_rate as the share of
    // the seller's offers in the last 90 days the seller acted on. The figure was being
    // printed as "92.4% response", which reads like message replies and is not what was
    // measured.
    const line = text('listing.detail.offerResponseRate');
    expect(line.toLowerCase()).toContain('offers');
    expect(line.toLowerCase()).not.toContain('messages');
    expect(line.toLowerCase()).not.toContain('response rate');
    // No part of the app's copy states the window today; inventing one in a row label would
    // be a claim no surface here has computed.
    expect(line).not.toMatch(/\b(90|30|7)\s*(day|week|month)/i);
    expect(placeholdersIn(line)).toEqual(['percent']);
  });

  it('names the message control and its pending state as the listing already names follow', () => {
    const label = text('listing.detail.messageSeller');
    expect(label).toBe('Message');
    // The accessible name is the action with the person in it; the visible label is not.
    expect(label).not.toBe(text('listing.detail.messageSellerA11y'));
    expect(placeholdersIn(text('listing.detail.messageSellerA11y'))).toEqual(['name']);
    // "Starting…" is the conversation being created, not a spinner on a done action.
    expect(text('listing.detail.messageSellerPending')).not.toBe(label);
    expect(text('listing.detail.messageSellerPending')).not.toContain('Message');
  });

  it('names an unnamed row from the catalogue, in words another language can reorder', () => {
    for (const path of ['listing.detail.unnamedSellerProfile', 'listing.detail.unnamedIssuerProfile']) {
      expect(placeholdersIn(text(path))).toEqual([]);
    }
    expect(text('listing.detail.unnamedSellerProfile')).not.toBe(text('listing.detail.unnamedIssuerProfile'));
    expect(text('listing.detail.unnamedSellerProfile').toLowerCase()).toContain('seller');
    expect(text('listing.detail.unnamedIssuerProfile').toLowerCase()).toContain('issuer');
  });

  it('leaves the auction caller passing numbers, not a stats line, and its labels in the catalogue', () => {
    expect(auctionCaller).toContain('responseRatePct:');
    expect(auctionCaller).toContain("tt('detail.follow')");
    expect(auctionCaller).toContain("tt('detail.following')");
    expect(auctionCaller).toContain("tt('detail.followPending')");
    expect(auctionCaller).toContain("tt('detail.messageSellerA11y'");
    expect(auctionCaller).not.toContain("'Following…'");
    expect(auctionCaller).not.toContain("'Starting…'");
    expect(auctionCaller).not.toMatch(/%\s*response/);
    expect(auctionCaller).not.toMatch(/sales`/);
  });

  it('reads the issuer tier from the verification copy every other surface uses', () => {
    expect(issuerCaller).toContain("'settings:verification.trustedSeller'");
    expect(issuerCaller).toContain("'settings:verification.idVerified'");
    expect(issuerCaller).toContain("'verification:steps.emailTitle'");
    expect(issuerCaller).toContain("tt('detail.issuerTrust')");
    expect(issuerCaller).not.toContain("'Trusted Seller'");
    expect(issuerCaller).not.toContain("'ID Verified'");
    expect(issuerCaller).not.toContain("'Email verified'");
    // A star glyph in a text line is not this app's star grammar: the row draws the icon.
    expect(issuerCaller).not.toContain('★');
  });

  it('tells a screen reader what pressing the row does, in the words of the surface that owns the destination', () => {
    // The row names the control; only the caller knows where it goes. A labelled pressable in
    // React Native replaces its children, so a row with a name and no hint is a control whose
    // destination is a guess.
    expect(row).toContain('accessibilityHint?: string');
    expect(row.match(/accessibilityLabel=\{spokenName\}\s*\n\s*accessibilityHint=\{accessibilityHint\}/g)?.length).toBe(2);
    expect(auctionCaller).toContain("tt('detail.viewShopHint')");
    expect(issuerCaller).toContain("tt('detail.issuerProfileHint')");
    // Two destinations and two truths: an issuer's profile is not a seller's shop, and one
    // hint reused across both would be the same lie in a different namespace.
    expect(text('coOwn.detail.issuerProfileHint')).not.toBe(text('listing.detail.viewShopHint'));
    expect(text('coOwn.detail.issuerProfileHint').toLowerCase()).toContain('issuer');
    expect(text('listing.detail.viewShopHint').toLowerCase()).toContain('shop');
  });
});

describe('the two halves of one decision on a support case', () => {
  const caseScreen = readFileSync(new URL('../screens/SupportCaseDetailScreen.tsx', import.meta.url), 'utf8');

  it('gives the half the user must accept the same shape the half they already had', () => {
    // A support case presents two decisions and the screen gated both correctly from the record;
    // only one of them had strings. `defaultValue` is the copy a locale can never replace, so on
    // a device set to Spanish the user was asked to accept a resolution in English and to appeal
    // the same resolution in Spanish. The act itself is defined server-side
    // (backend/api/src/routes/support.ts:869-957); the words belong to the catalogue.
    for (const verb of ['accept', 'appeal']) {
      for (const part of ['Action', 'A11y', 'Title', 'Body', 'Confirm', 'Hint', 'Toast', 'Error']) {
        expect(typeof at(`support.case.${verb}${part}`), `support.case.${verb}${part} is not authored`).toBe('string');
      }
    }
  });

  it('states the consequence in the sheet and confirms the act in the toast', () => {
    // The visible control names the decision; the sheet's button names what pressing it does;
    // the toast confirms the act after it happened. One string doing all three is how a
    // confirmation stops telling the truth about the thing it confirms.
    expect(text('support.case.acceptAction')).not.toBe(text('support.case.acceptConfirm'));
    expect(text('support.case.appealAction')).not.toBe(text('support.case.appealConfirm'));
    expect(text('support.case.acceptConfirm')).not.toBe(text('support.case.acceptToast'));
    expect(text('support.case.acceptBody').length).toBeGreaterThan(text('support.case.acceptToast').length);
    expect(text('support.case.appealBody').length).toBeGreaterThan(text('support.case.appealToast').length);
  });

  it('says what accepting does, and does not take away a right the user still has', () => {
    const body = text('support.case.acceptBody').toLowerCase();
    // The endpoint records `resolution_accepted`, moves the case to 'closed' and resolves the
    // linked conversation (support.ts:922-943). Both belong in the sheet the user confirms from.
    expect(body).toContain('accept');
    expect(body).toContain('clos');
    // The state machine the appeal route itself cites - `closed: ['triaged', 'queued']` in
    // caseStateMachine.ts, asserted at support.ts:658 - keeps a closed case appealable. A confirm
    // sheet that implied the decision were irrevocable would be a lie about a right the user has.
    expect(text('support.case.acceptBody')).not.toMatch(/irreversib|permanent|cannot be undone|final decision|waive/i);
    expect(text('support.case.appealBody').toLowerCase()).toContain('queue');
  });

  it('tells a closed reader how their case closes, in the state they are actually in', () => {
    // The notice renders whenever the message input is gone, i.e. the case is closed. Two kinds
    // of closed: one where this screen is showing the control that reopens the case, one where it
    // is not. One string for both sent users to contact support while their own thumb was over
    // the button that does it.
    expect(text('support.case.closedNoticeAppealable')).not.toBe(text('support.case.closedNotice'));
    expect(text('support.case.closedNoticeAppealable').toLowerCase()).toContain('appeal');
    expect(text('support.case.closedNotice').toLowerCase()).toContain('support');
    expect(caseScreen).toContain("{canAppeal ? t('case.closedNoticeAppealable') : t('case.closedNotice')}");
  });

  it('reports a case closed elsewhere as closed, not as an acceptance this press performed', () => {
    // 409 CASE_CLOSED means the case was already closed by someone else: only local state
    // changed on this device, so the previous success toast claimed an act the server did not
    // perform here (§11).
    const said = text('support.case.acceptAlreadyClosed');
    expect(said.toLowerCase()).toContain('already closed');
    expect(said).not.toBe(text('support.case.acceptToast'));
    expect(caseScreen).toContain("show(t('case.acceptAlreadyClosed'), 'info')");
    expect(caseScreen).not.toMatch(/CASE_CLOSED[\s\S]{0,200}case\.acceptToast/);
  });

  it('leaves no call in the decision flow carrying its own English', () => {
    const handWritten = caseScreen.match(/t\('case\.[A-Za-z_]+',\s*\{\s*defaultValue/g) ?? [];
    expect(handWritten, `hand-written copy left in SupportCaseDetailScreen: ${handWritten.join(' | ')}`).toEqual([]);
    // Both controls open a confirmation before anything changes; a screen reader is told that
    // before it is told what the button does.
    expect(caseScreen).toContain("accessibilityHint={t('case.acceptHint')}");
    expect(caseScreen).toContain("accessibilityHint={t('case.appealHint')}");
    expect(text('support.case.acceptHint')).not.toBe(text('support.case.appealHint'));
    // The same rule for the one other control on the screen: a named control whose destination a
    // reader has to infer is half a control. Counted, so a control added later without a hint
    // fails here instead of being found by a lint rule nobody reads.
    const named = (caseScreen.match(/accessibilityLabel=\{t\('case\./g) ?? []).length;
    const hinted = (caseScreen.match(/accessibilityHint=\{t\('case\./g) ?? []).length;
    expect(named).toBeGreaterThan(0);
    expect(named).toBe(hinted);
  });
});

describe('every authored string', () => {
  it('exists, is not a placeholder, and is not its own key name', () => {
    for (const path of AUTHORED) {
      const value = text(path);
      expect(value.trim().length).toBeGreaterThan(3);
      expect(value).not.toBe(path);
      expect(value).not.toMatch(/TODO|TBD|placeholder/i);
    }
  });

  it('interpolates exactly the parameters the call site passes', () => {
    for (const [path, expected] of Object.entries(INTERPOLATION)) {
      expect(placeholdersIn(text(path)).sort(), `${path} parameter contract`).toEqual([...expected].sort());
    }
  });

  it('leaves no sentence that only makes sense in one word order', () => {
    // A template whose only content is a placeholder inherited from another string is a
    // composition the target language cannot reorder. Named here so it is a known shape
    // rather than a pattern that spreads.
    expect(text('profile.hero.replies')).toBe('Replies {{label}}');
    expect(text('listing.detail.trust.memberSince')).toBe('Member since {{date}}');
    expect(placeholdersIn(text('profile.hero.replies'))).toEqual(['label']);
  });
});
