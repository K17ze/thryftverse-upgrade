// Controlled-network QA for the real live-mode app. No request reaches a
// backend; test identities and rows exist only in this browser context.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium } from 'playwright';

const base = process.env.BASE_URL ?? 'http://localhost:3012';
const output = '../.flagship/oct10-design/controlled-network';
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const userId = 'board-test-user';
const api = 'http://127.0.0.1:3015';
const publicProfile = { ok: true, user: { id: 'other-user', username: 'other_seller', displayName: 'Other seller', bio: null, avatar: null, emailVerified: false, createdAt: '2026-10-10T00:00:00Z' }, stats: { activeListingCount: 0, soldListingCount: 0, followerCount: 0, followingCount: 0, reviewCount: 0, ratingAverage: null }, viewer: { isSelf: false, canViewSocialContent: true, canViewShop: true, canMessage: true } };
// Server-rendered profile resolution also needs controlled responses.
// This loopback server serves only the two public read contracts below.
const server = createServer((request, response) => {
  const path = new URL(request.url, api).pathname;
  const body = path === '/api/v1/users/by-username/other_seller'
    ? { ok: true, user: { id: 'other-user' } }
    : path === '/api/v1/users/other-user/profile' ? publicProfile : null;
  response.writeHead(body ? 200 : 404, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body ?? { message: 'Controlled route not provided' }));
});
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(3015, '127.0.0.1', resolve); });
const board = (n) => ({ id: `board-${n}`, ownerId: userId, title: `Test moodboard ${n}`, isPublic: true, itemCount: n, createdAt: '2026-10-10T00:00:00Z' });
const collection = { id: 'collection-test', name: 'Available collection', itemIds: [], isPrivate: true, createdAt: '2026-10-10T00:00:00Z' };

async function scenario(name, serve, verify, { extraServe } = {}) {
  if (process.env.QA_SCENARIO && !name.includes(process.env.QA_SCENARIO)) return;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', colorScheme: 'light' });
  await context.addInitScript((id) => {
    localStorage.setItem('thryftverse.auth.session.v1', JSON.stringify({ accessToken: 'controlled-test-token', refreshToken: 'controlled-test-refresh', userId: id }));
    localStorage.setItem('thryftverse.web.store', JSON.stringify({ state: { hasSeenOnboarding: true }, version: 0 }));
    localStorage.setItem('thryftverse.web.settings-prefs', JSON.stringify({ state: { ageConfirmedAt: '2026-10-10T00:00:00Z', appearance: 'light' }, version: 0 }));
  }, userId);
  const requests = [];
  await context.route(`${api}/api/v1/**`, async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.split('/api/v1')[1];
    requests.push(path);
    const headers = { 'Access-Control-Allow-Origin': base, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'authorization,content-type,x-request-id,idempotency-key', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const reply = async (body, status = 200) => route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/users/me') return reply({ ok: true, user: { id: userId, username: 'board_test', email: null, displayName: 'Board test', bio: null, avatar: null, coverPhoto: null, location: null, website: null, role: 'user', emailVerified: false, createdAt: '2026-10-10T00:00:00Z' } });
    if (path === '/collections' || path === '/me/moodboards') return serve(path, url, reply, route);
    if (extraServe && await extraServe(path, url, reply, route)) return;
    if (path.includes('/stream')) return route.abort();
    return reply({ ok: true, items: [], entries: [], reviews: [], categories: [], following: [], itemIds: [], searches: [], conversations: [], count: 0, unreadCount: 0, hasMore: false, nextOffset: null });
  });
  const page = await context.newPage();
  try {
    await page.goto(`${base}/saved?section=boards`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    // Resolving a new account clears its age declaration. Complete the
    // real gate for this synthetic test identity instead of bypassing it.
    await page.waitForURL('**/onboarding');
    await page.getByRole('button', { name: /18 or older/ }).click();
    await page.waitForURL((url) => url.pathname !== '/onboarding');
    // Both the confirmation handler and its hydration effect may consume
    // the return stash. Restore the tested surface after the real gate.
    if (new URL(page.url()).pathname !== '/saved') await page.goto(`${base}/saved?section=boards`, { waitUntil: 'domcontentloaded' });
    await verify(page);
    assert.ok(requests.includes('/me/moodboards'), 'Run against live mode with the controlled API base');
    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForFunction((value) => document.documentElement.dataset.theme === value, theme);
      await page.evaluate(async () => {
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        // Audit the settled theme, after any finite color transition.
        await Promise.all(document.getAnimations().filter((animation) =>
          Number.isFinite(animation.effect?.getComputedTiming().iterations)
        ).map((animation) => animation.finished.catch(() => {})));
      });
      await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
      const violations = await page.evaluate(async () => {
        const scope = document.querySelector('[role="dialog"]') ? '[role="dialog"]' : 'main';
        const results = await window.axe.run({ include: [[scope]] }, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag22aa'] } });
        return results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((node) => ({ html: node.html, reason: node.failureSummary })) }));
      });
      assert.deepEqual(violations, [], `Automated accessibility: ${name}, ${theme}`);
    }
    console.log(`PASS ${name}`);
  } finally {
    await context.close();
  }
}

try {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await scenario('cold load reserves board geometry and only then shows genuine empty', async (path, url, reply) => {
    await held;
    return reply(path === '/collections' ? { ok: true, collections: [] } : { items: [], hasMore: false, nextOffset: null });
  }, async (page) => {
    await page.getByRole('status', { name: 'Loading boards' }).waitFor();
    assert.equal(await page.getByText('No boards yet', { exact: true }).count(), 0);
    await page.screenshot({ path: `${output}/boards-loading.png` });
    release();
    await page.getByText('No boards yet', { exact: true }).waitFor();
  });

  let releaseOffline;
  let failOffline = true;
  const offlineHold = new Promise((resolve) => { releaseOffline = resolve; });
  await scenario('paused offline reads explain unavailability and resume on reconnect', async (path, url, reply, route) => {
    await offlineHold;
    if (failOffline) return route.abort('internetdisconnected');
    return reply(path === '/collections' ? { ok: true, collections: [] } : { items: [board(3)], hasMore: false, nextOffset: null });
  }, async (page) => {
    await page.getByRole('status', { name: 'Loading boards' }).waitFor();
    await page.context().setOffline(true);
    releaseOffline();
    await page.getByText("You're offline", { exact: true }).waitFor({ timeout: 60000 });
    assert.equal(await page.getByText('No boards yet', { exact: true }).count(), 0);
    await page.screenshot({ path: `${output}/boards-offline.png` });
    failOffline = false;
    await page.context().setOffline(false);
    await page.getByRole('link', { name: 'Test moodboard 3, 3 items', exact: true }).waitFor();
  });

  let failed = true;
  await scenario('partial failure retains boards and retry restores both sources', async (path, url, reply) => {
    if (path === '/collections') return failed ? reply({ message: 'Controlled failure' }, 422) : reply({ ok: true, collections: [collection] });
    return reply({ items: [board(1)], hasMore: false, nextOffset: null });
  }, async (page) => {
    await page.getByText('Some boards couldn’t load. Your available boards are shown below.').waitFor();
    await page.getByRole('link', { name: 'Test moodboard 1, 1 item', exact: true }).waitFor();
    assert.equal(await page.getByText('No boards yet', { exact: true }).count(), 0);
    await page.screenshot({ path: `${output}/boards-partial.png` });
    failed = false;
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    await page.getByRole('link', { name: 'Available collection, 0 items, private board', exact: true }).waitFor();
    await page.getByText('Some boards couldn’t load. Your available boards are shown below.').waitFor({ state: 'detached' });
  });

  let bothFailed = true;
  await scenario('complete failure is recoverable and never masquerades as empty', async (path, url, reply) => {
    if (bothFailed) return reply({ message: 'Controlled failure' }, 422);
    return reply(path === '/collections' ? { ok: true, collections: [] } : { items: [board(2)], hasMore: false, nextOffset: null });
  }, async (page) => {
    await page.getByText('Couldn’t load boards', { exact: true }).waitFor();
    assert.equal(await page.getByText('No boards yet', { exact: true }).count(), 0);
    await page.screenshot({ path: `${output}/boards-error.png` });
    bothFailed = false;
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    await page.getByRole('link', { name: 'Test moodboard 2, 2 items', exact: true }).waitFor();
  });

  let tailFailed = true;
  await scenario('25th board stays reachable and a failed append preserves the first page', async (path, url, reply) => {
    if (path === '/collections') return reply({ ok: true, collections: [] });
    if (url.searchParams.get('offset') === '24') {
      return tailFailed ? reply({ message: 'Controlled append failure' }, 422) : reply({ items: [board(25)], hasMore: false, nextOffset: null });
    }
    return reply({ items: Array.from({ length: 24 }, (_, i) => board(i + 1)), hasMore: true, nextOffset: 24 });
  }, async (page) => {
    await page.getByRole('button', { name: 'Load more boards', exact: true }).waitFor();
    assert.equal(await page.getByRole('link', { name: /^Test moodboard / }).count(), 24);
    await page.getByRole('button', { name: 'Load more boards', exact: true }).click();
    const retry = page.getByRole('button', { name: 'Couldn’t load more — try again', exact: true });
    await retry.waitFor();
    assert.equal(await page.getByRole('link', { name: /^Test moodboard / }).count(), 24);
    tailFailed = false;
    await retry.click();
    await page.getByRole('link', { name: 'Test moodboard 25, 25 items', exact: true }).waitFor();
    assert.equal(await page.getByRole('link', { name: /^Test moodboard / }).count(), 25);
    await page.getByText("You've reached the end", { exact: true }).waitFor();
  });

  let creatorScoped = false;
  await scenario('public profile boards read the public creator-scoped contract', async (path, url, reply) => {
    return reply(path === '/collections' ? { ok: true, collections: [] } : { items: [], hasMore: false, nextOffset: null });
  }, async (page) => {
    await page.getByText('No boards yet', { exact: true }).waitFor();
    await page.goto(`${base}/u/other_seller`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.getByRole('tab', { name: /^Boards/ }).click();
    await page.getByRole('link', { name: 'Public collection of ideas, 7 items', exact: true }).waitFor();
    assert.equal(creatorScoped, true);
    await page.screenshot({ path: `${output}/public-profile-boards.png` });
  }, { extraServe: async (path, url, reply) => {
    if (path === '/users/by-username/other_seller') {
      await reply({ ok: true, user: { id: 'other-user' } }); return true;
    }
    if (path === '/users/other-user/profile') {
      await reply(publicProfile); return true;
    }
    if (path === '/moodboards') {
      creatorScoped = url.searchParams.get('creatorId') === 'other-user';
      await reply({ items: [{ ...board(7), ownerId: 'other-user', title: 'Public collection of ideas' }], hasMore: false, nextOffset: null }); return true;
    }
    return false;
  }});

  let releaseMembership;
  let releaseThird;
  let releaseWrite;
  const membershipHold = new Promise((resolve) => { releaseMembership = resolve; });
  const thirdHold = new Promise((resolve) => { releaseThird = resolve; });
  const writeHold = new Promise((resolve) => { releaseWrite = resolve; });
  let membershipFailed = true;
  let secondContainsItem = false;
  let writes = 0;
  const reads = new Map();
  await scenario('picker preserves membership across pages, blocks unknown state and recovers failed reads', async (path, url, reply) => {
    if (path === '/collections') return reply({ ok: true, collections: [] });
    return reply(url.searchParams.get('offset') === '2'
      ? { items: [board(3)], hasMore: false, nextOffset: null }
      : { items: [board(1), board(2)], hasMore: true, nextOffset: 2 });
  }, async (page) => {
    await page.getByRole('link', { name: 'Test moodboard 1, 1 item', exact: true }).waitFor();
    assert.equal(reads.size, 0, 'Closed picker must not read every board detail');
    await page.goto(`${base}/saved?section=saved`, { waitUntil: 'domcontentloaded' });
    const file = page.getByRole('button', { name: 'File Test listing to a board', exact: true });
    await file.waitFor();
    await file.locator('..').hover();
    await file.click();
    const dialog = page.getByRole('dialog', { name: 'Save to board', exact: true });
    const first = dialog.getByRole('button', { name: /Test moodboard 1/ });
    const second = dialog.getByRole('button', { name: /Test moodboard 2/ });
    await dialog.getByText('Checking…').first().waitFor();
    assert.equal(await first.isDisabled(), true);
    assert.equal(await first.getAttribute('aria-pressed'), null);
    assert.equal(writes, 0);
    releaseMembership();
    await dialog.getByRole('button', { name: 'Try again to check saved items', exact: true }).waitFor();
    assert.equal(await first.getAttribute('aria-pressed'), 'true');
    assert.equal(await second.isDisabled(), true);
    await page.screenshot({ path: `${output}/picker-partial-membership.png` });
    membershipFailed = false;
    await dialog.getByRole('button', { name: 'Try again to check saved items', exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"] button')].some((el) => el.textContent.includes('Test moodboard 2') && el.getAttribute('aria-pressed') === 'false'));
    await dialog.getByRole('button', { name: 'Load more boards', exact: true }).click();
    await dialog.getByRole('button', { name: /Test moodboard 3/ }).waitFor();
    assert.equal(await first.isEnabled(), true);
    assert.equal(await first.getAttribute('aria-pressed'), 'true');
    assert.equal(reads.get('/moodboards/board-1'), 1, 'Appending a page retains existing membership cache');
    releaseThird();
    await second.click();
    await dialog.getByText('Updating…', { exact: true }).waitFor();
    assert.equal(await second.isDisabled(), true);
    releaseWrite();
    await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"] button')].some((el) => el.textContent.includes('Test moodboard 2') && el.getAttribute('aria-pressed') === 'true'));
    assert.equal(writes, 1);
  }, { extraServe: async (path, url, reply, route) => {
    if (path === '/users/me/saved') { await reply({ ok: true, itemIds: ['test-listing'] }); return true; }
    if (path === '/listings/test-listing') { await reply({ ok: true, listing: { id: 'test-listing', title: 'Test listing', sellerId: userId, category: 'women', condition: 'good', priceGbp: 10, status: 'active', images: [] } }); return true; }
    if (path === '/moodboards/board-2/items' && route.request().method() === 'POST') {
      writes += 1; await writeHold; secondContainsItem = true;
      await reply({ ok: true, itemId: 'confirmed-test-membership' }); return true;
    }
    if (/^\/moodboards\/board-[123]$/.test(path)) {
      reads.set(path, (reads.get(path) ?? 0) + 1);
      await membershipHold;
      if (path.endsWith('3')) await thirdHold;
      if (path.endsWith('2') && membershipFailed) { await reply({ message: 'Controlled membership failure' }, 422); return true; }
      const contains = path.endsWith('1') || (path.endsWith('2') && secondContainsItem);
      await reply({ items: contains ? [{ id: 'confirmed-test-membership', listingId: 'test-listing' }] : [] }); return true;
    }
    return false;
  }});
  {
    let releaseSearches;
    let failSearchRead = true;
    const searchHold = new Promise((resolve) => { releaseSearches = resolve; });
    await scenario('saved searches cold read shows loading, failure and retry before genuine empty', async (path, url, reply) => {
      return reply(path === '/collections' ? { ok: true, collections: [] } : { items: [], hasMore: false, nextOffset: null });
    }, async (page) => {
      await page.getByRole('tab', { name: /^Searches/ }).click();
      await page.getByRole('status', { name: 'Loading saved searches' }).waitFor();
      assert.equal(await page.getByText('No saved searches', { exact: true }).count(), 0);
      releaseSearches();
      await page.getByText('Couldn’t load saved searches', { exact: true }).waitFor();
      assert.equal(await page.getByText('No saved searches', { exact: true }).count(), 0);
      await page.screenshot({ path: `${output}/saved-searches-error.png` });
      failSearchRead = false;
      await page.getByRole('button', { name: 'Try again', exact: true }).click();
      await page.getByText('No saved searches', { exact: true }).waitFor();
    }, { extraServe: async (path, url, reply) => {
      if (path !== '/users/me/saved-searches') return false;
      await searchHold;
      await reply(failSearchRead ? { message: 'Controlled read failure' } : { ok: true, searches: [] }, failSearchRead ? 422 : 200);
      return true;
    }});
  }

  {
    const search = { id: 'search-test', query: 'linen', filters: { categories: ['women'] }, alertsEnabled: true, createdAt: '2026-10-10T00:00:00Z' };
    let releaseToggle;
    let writes = 0;
    let failRefresh = false;
    const toggleHold = new Promise((resolve) => { releaseToggle = resolve; });
    await scenario('saved search pending controls, failed mutation and partial read remain truthful', async (path, url, reply) => {
      return reply(path === '/collections' ? { ok: true, collections: [] } : { items: [], hasMore: false, nextOffset: null });
    }, async (page) => {
      await page.getByRole('tab', { name: /^Searches/ }).click();
      const run = page.getByRole('button', { name: 'Run search “linen”', exact: true });
      await run.waitFor();
      const toggle = page.getByRole('switch', { name: 'Alerts for “linen”', exact: true });
      const remove = page.getByRole('button', { name: 'Delete saved search “linen”', exact: true });
      await toggle.click();
      await page.getByText('Updating…', { exact: true }).waitFor();
      assert.equal(await toggle.isDisabled(), true);
      assert.equal(await remove.isDisabled(), true);
      releaseToggle();
      await page.getByText('Couldn’t confirm your changes. Refresh to check your saved searches.', { exact: true }).waitFor();
      assert.equal(await toggle.getAttribute('aria-checked'), 'true');
      assert.equal(writes, 1);
      failRefresh = true;
      await page.getByRole('button', { name: 'Refresh', exact: true }).click();
      await page.getByText('Couldn’t refresh your searches. Your available searches are shown below.', { exact: true }).waitFor();
      assert.equal(await run.isVisible(), true);
      assert.equal(await toggle.isDisabled(), true);
      assert.equal(await remove.isDisabled(), true);
      await page.screenshot({ path: `${output}/saved-searches-partial.png` });
      failRefresh = false;
      await page.getByRole('button', { name: 'Refresh', exact: true }).click();
      await page.waitForFunction(() => !document.querySelector('[role="switch"]')?.disabled);
      await page.context().setOffline(true);
      await page.getByText('You’re offline. Your saved searches may be out of date.', { exact: true }).waitFor();
      assert.equal(await run.isVisible(), true);
      assert.equal(await toggle.isDisabled(), true);
      await page.context().setOffline(false);
      await page.waitForFunction(() => !document.querySelector('[role="switch"]')?.disabled);
      await run.click();
      await page.waitForURL('**/search?*');
      const url = new URL(page.url());
      assert.equal(url.searchParams.get('q'), 'linen');
      assert.equal(url.searchParams.get('category'), 'women');
      // Keep the accessibility audit on the changed panel.
      await page.goBack();
      await run.waitFor();
    }, { extraServe: async (path, url, reply, route) => {
      if (path === '/users/me/saved-searches') {
        await reply(failRefresh ? { message: 'Controlled refresh failure' } : { ok: true, searches: [search] }, failRefresh ? 422 : 200);
        return true;
      }
      if (path === '/users/me/saved-searches/search-test' && route.request().method() === 'PATCH') {
        writes += 1; await toggleHold; await reply({ message: 'Controlled update failure' }, 422); return true;
      }
      return false;
    }});
  }
  {
    let failOlder = true;
    const thread = { id: 'conversation-test', type: 'direct', participantIds: [userId, 'other-test-user'], participantProfiles: [{ id: 'other-test-user', username: 'test_member', displayName: 'Test member', avatar: null }], lastMessage: 'Recent parcel update', lastMessageTime: '2026-10-10T12:00:00Z', unread: false };
    const message = (id, body, createdAt) => ({ id, senderType: 'user', senderUserId: 'other-test-user', body, metadata: {}, createdAt });
    await scenario('conversation search discloses partial history and finds older matches after retry', async (path, url, reply) => {
      return reply(path === '/collections' ? { ok: true, collections: [] } : { items: [], hasMore: false, nextOffset: null });
    }, async (page) => {
      await page.goto(`${base}/inbox/conversation-test`, { waitUntil: 'domcontentloaded' });
      const conversation = page.getByRole('region', { name: 'Conversation with Test member', exact: true });
      await conversation.waitFor();
      await conversation.getByRole('button', { name: 'Search in conversation', exact: true }).click();
      const search = conversation.getByRole('textbox', { name: 'Search loaded messages in Test member', exact: true });
      await search.fill('needle');
      await conversation.getByText('No matches in loaded messages', { exact: true }).waitFor();
      await conversation.getByText('0 matches so far', { exact: true }).waitFor();
      await conversation.getByRole('button', { name: 'Load older messages', exact: true }).click();
      await conversation.getByRole('button', { name: 'Couldn’t load — try again', exact: true }).waitFor();
      assert.equal(await search.isVisible(), true);
      failOlder = false;
      await conversation.getByRole('button', { name: 'Couldn’t load — try again', exact: true }).click();
      await conversation.getByText('1 match', { exact: true }).waitFor();
      await conversation.getByRole('textbox', { name: 'Search in Test member', exact: true }).waitFor();
      assert.equal(await conversation.getByText('No matches in loaded messages', { exact: true }).count(), 0);
      await page.screenshot({ path: `${output}/conversation-search-complete.png` });
      await conversation.getByRole('textbox', { name: 'Search in Test member', exact: true }).press('Escape');
      await conversation.getByText('Recent parcel update', { exact: true }).waitFor();
    }, { extraServe: async (path, url, reply) => {
      if (path === '/chat/conversations') { await reply({ ok: true, conversations: [thread] }); return true; }
      if (path === '/chat/conversations/conversation-test') { await reply({ ok: true, conversation: thread }); return true; }
      if (path === '/chat/conversations/conversation-test/messages') {
        if (url.searchParams.has('before')) {
          await reply(failOlder ? { message: 'Controlled history failure' } : { ok: true, messages: [message('older-test', 'Earlier needle match', '2026-10-09T12:00:00Z')], hasMore: false, oldestCursor: 'older-test' }, failOlder ? 422 : 200);
        } else {
          await reply({ ok: true, messages: [message('recent-test', 'Recent parcel update', '2026-10-10T12:00:00Z')], hasMore: true, oldestCursor: 'recent-test' });
        }
        return true;
      }
      return false;
    }});
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
