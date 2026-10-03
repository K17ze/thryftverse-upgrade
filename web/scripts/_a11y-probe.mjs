import { chromium } from 'playwright';
const BASE = 'http://localhost:3211';
const routes = ['/', '/explore', '/collections', '/search', '/wallet/send', '/bag', '/poster/archive', '/inbox'];
const browser = await chromium.launch();
const page = await browser.newPage();
const failures = [];
for (const r of routes) {
  try {
    await page.goto(BASE + r, { waitUntil: 'networkidle', timeout: 30000 });
    const res = await page.evaluate(() => {
      const badLinks = [...document.querySelectorAll('a[role="listitem"], a[aria-roledescription="slide"]')]
        .map(a => `${a.getAttribute('href') || a.textContent?.slice(0, 30)} [${a.getAttribute('role')}|${a.getAttribute('aria-roledescription')}]`);
      const wrappedLinks = document.querySelectorAll('[role="listitem"] a, [role="listitem"] button').length;
      const listitems = document.querySelectorAll('[role="listitem"]').length;
      const slides = document.querySelectorAll('[role="listitem"][aria-roledescription="slide"], [aria-roledescription="slide"]').length;
      const navWithPressed = [...document.querySelectorAll('nav')].filter(n => n.querySelector('[aria-pressed]')).length;
      const groups = document.querySelectorAll('[role="group"][aria-roledescription="carousel"]').length;
      const bareButtonsInLists = [...document.querySelectorAll('[role="list"] > button')].length;
      return { badLinks, wrappedLinks, listitems, slides, navWithPressed, groups, bareButtonsInLists };
    });
    const status = res.badLinks.length === 0 && res.navWithPressed === 0 && res.bareButtonsInLists === 0 ? 'PASS' : 'FAIL';
    console.log(`${status} ${r}  badLinks=${res.badLinks.length} wrappedInteractives=${res.wrappedLinks} listitems=${res.listitems} slides=${res.slides} navW/pressed=${res.navWithPressed} carousels=${res.groups} bareBtnsInLists=${res.bareButtonsInLists}`);
    if (status === 'FAIL') { failures.push(r); res.badLinks.slice(0, 5).forEach(b => console.log('   ↳', b)); }
  } catch (e) {
    console.log(`ERR  ${r}  ${e.message.slice(0, 80)}`);
    failures.push(r);
  }
}
await browser.close();
process.exit(failures.length ? 1 : 0);
