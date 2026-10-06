/**
 * Live design-token + geometry harvester — throwaway research harness.
 * Run from web/ so that `playwright` resolves from web/node_modules:
 *   node ../research/raw-2026-10/harvest.mjs --only=ebay,depop
 *
 * Writes one JSON per site into research/raw-2026-10/<site>-tokens.json
 * plus screenshots into research/raw-2026-10/shots/.
 *
 * READ/ONLY on the web app: this file is research scaffolding, not app code.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
// playwright lives in web/node_modules; resolve it absolutely so this harness
// can live outside the Next.js app tree (we must not touch web/).
const WEB = path.resolve(HERE, '..', '..', 'web');
const { chromium } = await import(url.pathToFileURL(path.join(WEB, 'node_modules', 'playwright', 'index.mjs')).href);
const SHOTS = path.join(HERE, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const args = Object.fromEntries(
  process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k, v.join('=') || true];
  })
);
const ONLY = args.only ? String(args.only).split(',').map((s) => s.trim()) : null;

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

const SITES = {
  ebay: {
    label: 'eBay',
    home: 'https://www.ebay.com/',
    listing: 'https://www.ebay.com/sch/i.html?_nkw=sneakers',
    pdpHref: /\/itm\//,
  },
  depop: {
    label: 'Depop',
    home: 'https://www.depop.com/',
    listing: 'https://www.depop.com/search/?q=vintage%20jacket',
    pdpHref: /\/products\//,
  },
  pinterest: {
    label: 'Pinterest',
    home: 'https://www.pinterest.com/',
    listing: 'https://www.pinterest.com/search/pins/?q=outfit%20ideas',
    pdpHref: /\/pin\//,
  },
  vinted: {
    label: 'Vinted',
    home: 'https://www.vinted.co.uk/',
    listing: 'https://www.vinted.co.uk/catalog?search_text=jacket',
    pdpHref: /\/items\//,
  },
  etsy: {
    label: 'Etsy',
    home: 'https://www.etsy.com/',
    listing: 'https://www.etsy.com/search?q=vintage%20jacket',
    pdpHref: /\/listing\//,
  },
  stockx: {
    label: 'StockX',
    home: 'https://stockx.com/',
    listing: 'https://stockx.com/search?s=sneakers',
    pdpHref: /^https:\/\/stockx\.com\/[a-z0-9-]+$/i,
  },
  grailed: {
    label: 'Grailed',
    home: 'https://www.grailed.com/',
    listing: 'https://www.grailed.com/shop?query=jacket',
    pdpHref: /\/listings\//,
  },
  // Archived fallbacks for sites that hard-block this network. Clearly labelled:
  // these are Wayback Machine snapshots, NOT live pages.
  ebay_archive: {
    label: 'eBay (Wayback 2026-06-01 snapshot — LIVE LOAD IS HTTP 403)',
    home: 'https://web.archive.org/web/20260601120000/https://www.ebay.com/',
    listing: 'https://web.archive.org/web/20260601120000/https://www.ebay.com/sch/i.html?_nkw=sneakers',
    pdpHref: /\/itm\//,
    slow: true,
  },
  etsy_archive: {
    label: 'Etsy (Wayback 2026-06-01 snapshot — LIVE LOAD IS HTTP 403)',
    home: 'https://web.archive.org/web/20260601172910/https://www.etsy.com/',
    listing: 'https://web.archive.org/web/20260601172910/https://www.etsy.com/search?q=vintage%20jacket',
    pdpHref: /\/listing\//,
    slow: true,
  },
};

/* ------------------------------------------------------------------ *
 * In-page extractor. Must be self-contained (serialized by Playwright).
 * ------------------------------------------------------------------ */
function extractInPage() {
  const CAP = { vars: 400, tuples: 90, radius: 40, shadow: 40, motion: 60, rows: 12 };

  const q = (n) => Math.round(n * 100) / 100;

  const shortSel = (el) => {
    if (!el || el.nodeType !== 1) return null;
    const parts = [];
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && depth < 4) {
      let s = cur.tagName.toLowerCase();
      if (cur.id && /^[A-Za-z][\w-]*$/.test(cur.id)) {
        parts.unshift(`${s}#${cur.id}`);
        break;
      }
      const cls = (cur.className && typeof cur.className === 'string' ? cur.className : '')
        .trim()
        .split(/\s+/)
        .filter((c) => c && c.length < 34 && !/^css-[a-z0-9]{6,}/i.test(c) && !/^[a-z]+-[a-z0-9]{7,}$/i.test(c))
        .slice(0, 2);
      if (cls.length) s += '.' + cls.join('.');
      else if (cur.parentElement) {
        const sibs = Array.from(cur.parentElement.children).filter((x) => x.tagName === cur.tagName);
        if (sibs.length > 1) s += `:nth-of-type(${sibs.indexOf(cur) + 1})`;
      }
      parts.unshift(s);
      if (cur.parentElement && cur.parentElement.tagName === 'BODY') break;
      cur = cur.parentElement;
      depth++;
    }
    return parts.join(' > ');
  };

  const visible = (el, r) => {
    if (!r || r.width <= 0 || r.height <= 0) return false;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') return false;
    if (parseFloat(cs.opacity || '1') < 0.05) return false;
    return true;
  };

  const roleOf = (el) => {
    const t = el.tagName.toLowerCase();
    const explicit = el.getAttribute('role');
    const aria = el.getAttribute('aria-label');
    const p = el.closest('[role],header,nav,main,footer,aside,form,section');
    const landmark = p ? `${p.tagName.toLowerCase()}${p.getAttribute('role') ? `[role=${p.getAttribute('role')}]` : ''}` : null;
    let kind = 'text';
    if (/^h[1-6]$/.test(t)) kind = t;
    else if (t === 'button') kind = 'button';
    else if (t === 'a') kind = 'link';
    else if (t === 'input' || t === 'textarea' || t === 'select') kind = `input:${el.getAttribute('type') || t}`;
    else if (t === 'label') kind = 'label';
    else if (t === 'time') kind = 'time';
    return { tag: t, kind, role: explicit, ariaLabel: aria ? aria.slice(0, 60) : null, landmark };
  };

  const ownText = (el) => {
    let s = '';
    for (const n of el.childNodes) if (n.nodeType === 3) s += n.nodeValue;
    return s.replace(/\s+/g, ' ').trim();
  };

  /* ---------------- 1. CSS custom properties ---------------- */
  function varsFromRules() {
    const found = {};
    const stats = { totalSheets: 0, readableSheets: 0, blockedSheets: 0, rulesScanned: 0 };
    const accept = (sel) => {
      if (!sel) return false;
      const s = sel.toLowerCase();
      return (
        s === ':root' ||
        /^:root\b/.test(s) ||
        /^html\b/.test(s) ||
        /^body\b/.test(s) ||
        /^html\s*,/.test(s) ||
        /(^|,)\s*(:root|html|body)\s*($|,|\{)/.test(s)
      );
    };
    const walk = (rules, depth) => {
      if (depth > 6) return;
      for (const r of rules || []) {
        stats.rulesScanned++;
        if (stats.rulesScanned > 200000) return;
        if (r.cssRules && r.selectorText === undefined) {
          walk(r.cssRules, depth + 1);
          continue;
        }
        if (!r.style || !accept(r.selectorText)) continue;
        const sel = r.selectorText;
        for (let i = 0; i < r.style.length; i++) {
          const name = r.style[i];
          if (!name.startsWith('--')) continue;
          const key = `${name}`;
          if (!found[key]) found[key] = { name, value: null, selectors: [], sources: [] };
          const val = r.style.getPropertyValue(name).trim();
          if (found[key].value === null) found[key].value = val;
          if (!found[key].selectors.includes(sel) && found[key].selectors.length < 4) found[key].selectors.push(sel);
          if (found[key].sources.length < 3) found[key].sources.push(r.parentRule ? 'nested@media' : 'stylesheet');
        }
      }
    };
    for (const s of Array.from(document.styleSheets)) {
      stats.totalSheets++;
      let rules;
      try {
        rules = s.cssRules;
      } catch (e) {
        stats.blockedSheets++;
        continue;
      }
      if (!rules) {
        stats.blockedSheets++;
        continue;
      }
      stats.readableSheets++;
      walk(rules, 0);
    }
    return { found, stats };
  }

  function computedVars(el) {
    const out = {};
    try {
      const cs = getComputedStyle(el);
      for (let i = 0; i < cs.length; i++) {
        const n = cs[i];
        if (typeof n === 'string' && n.startsWith('--')) out[n] = String(cs.getPropertyValue(n)).trim().slice(0, 160);
      }
    } catch (e) {}
    const keys = Object.keys(out);
    return { total: keys.length, sample: Object.fromEntries(keys.slice(0, 400).map((k) => [k, out[k]])) };
  }

  const ruleVars = varsFromRules();
  const varList = Object.entries(ruleVars.found)
    .slice(0, CAP.vars)
    .map(([k, v]) => ({ name: k, value: (v.value || '').slice(0, 160), selectors: v.selectors }));
  const rootComputed = computedVars(document.documentElement);
  const bodyComputed = computedVars(document.body);

  /* ---------------- 2. Element census ---------------- */
  const els = Array.from(document.querySelectorAll('body *'));
  const census = [];
  const typeMap = new Map();
  const radiusMap = new Map();
  const shadowMap = new Map();
  const motionMap = new Map();
  const maxWidthMap = new Map();
  const gridMap = new Map();
  const bgMap = new Map();
  const fontMap = new Map();

  const bump = (map, key, extra) => {
    if (!map.has(key)) map.set(key, { key, count: 0, examples: [], ...extra });
    const e = map.get(key);
    e.count++;
    if (extra && extra.example && e.examples.length < 4 && !e.examples.includes(extra.example)) e.examples.push(extra.example);
    return e;
  };

  let btnCount = 0;
  const buttonHeights = new Map();
  const chipHeights = new Map();

  for (const el of els) {
    if (census.length > 6000) break;
    const r = el.getBoundingClientRect();
    if (!visible(el, r)) continue;
    const cs = getComputedStyle(el);
    const sel = shortSel(el);
    const rec = {
      sel,
      tag: el.tagName.toLowerCase(),
      w: q(r.width),
      h: q(r.height),
      x: q(r.left + scrollX),
      y: q(r.top + scrollY),
      ff: cs.fontFamily,
      fs: cs.fontSize,
      lh: cs.lineHeight,
      fw: cs.fontWeight,
      ls: cs.letterSpacing,
      br: cs.borderTopLeftRadius,
      sh: cs.boxShadow === 'none' ? null : cs.boxShadow.slice(0, 220),
      color: cs.color,
      bg: cs.backgroundColor,
      disp: cs.display,
      pos: cs.position,
      maxW: cs.maxWidth,
      gap: cs.gap || `${cs.columnGap} ${cs.rowGap}`,
      gtc: cs.gridTemplateColumns,
      td: cs.transitionDuration,
      tp: cs.transitionProperty,
      tf: cs.transitionTimingFunction,
      ad: cs.animationDuration,
      an: cs.animationName,
    };
    census.push(rec);

    const txt = ownText(el);
    const fsN = parseFloat(rec.fs);
    if (txt && txt.length >= 2 && fsN >= 9 && !/rgba\(0, 0, 0, 0\)/.test(rec.color)) {
      const key = `${rec.fs}|${rec.lh}|${rec.fw}|${rec.ls}`;
      const role = roleOf(el);
      const e = bump(typeMap, key, {
        example: sel ? `${sel} [${role.kind}${role.landmark ? ' in ' + role.landmark : ''}]` : null,
        sample: txt.slice(0, 60),
        role,
      });
      e.ff = rec.ff;
      e.color = rec.color;
    }
    if (rec.ff && txt) fontMap.set(rec.ff, (fontMap.get(rec.ff) || 0) + 1);

    if (rec.br && rec.br !== '0px') bump(radiusMap, rec.br, { example: sel });
    if (rec.sh) bump(shadowMap, rec.sh, { example: sel });
    if (rec.td && rec.td !== '0s' && rec.tp && rec.tp !== 'none') {
      bump(motionMap, `T ${rec.tp} ${rec.td} ${rec.tf}`, { example: sel });
    }
    if (rec.ad && rec.ad !== '0s' && rec.an && rec.an !== 'none') {
      bump(motionMap, `A ${rec.an} ${rec.ad} ${rec.tf}`, { example: sel });
    }
    if (rec.maxW && rec.maxW !== 'none' && r.width > 320) bump(maxWidthMap, rec.maxW, { example: sel });
    if ((rec.disp === 'grid' || rec.disp === 'flex') && el.children.length >= 4) {
      bump(gridMap, `${rec.disp} cols=${String(rec.gtc).slice(0, 90)} gap=${rec.gap}`, { example: sel });
    }
    if (rec.bg && rec.bg !== 'rgba(0, 0, 0, 0)') bump(bgMap, rec.bg, { example: sel });

    // buttons
    const isBtn =
      rec.tag === 'button' ||
      el.getAttribute('role') === 'button' ||
      /(^|[\s_-])(btn|button|cta)([\s_-]|$)/i.test(String(el.className || '')) ||
      (rec.tag === 'input' && /submit|button/i.test(el.getAttribute('type') || ''));
    if (isBtn && r.height >= 24 && r.height <= 84 && r.width >= 40) {
      btnCount++;
      bump(buttonHeights, `${q(r.height)}px`, { example: `${sel} "${(el.innerText || el.value || '').replace(/\s+/g, ' ').slice(0, 34)}"` });
    }
    // chips: short label, inline-ish, tall enough to be a pill, rounded
    const label = (el.innerText || '').replace(/\s+/g, ' ').trim();
    if (
      label.length > 0 &&
      label.length <= 28 &&
      !label.includes('\n') &&
      r.height >= 20 &&
      r.height <= 46 &&
      r.width >= 34 &&
      r.width <= 260 &&
      (rec.disp === 'inline-flex' || rec.disp === 'flex' || rec.disp === 'inline-block') &&
      parseFloat(rec.br) >= 6
    ) {
      bump(chipHeights, `${q(r.height)}px r=${rec.br}`, { example: `${sel} "${label.slice(0, 30)}"` });
    }
  }

  /* ---------------- 3. Tile grid detection ---------------- */
  function gatherCandidates(minW) {
    const vw = innerWidth;
    const cand = [];
    for (const el of document.querySelectorAll('a,li,article,div,section')) {
      const r = el.getBoundingClientRect();
      if (r.width < minW || r.width > 520) continue;
      if (r.width > vw * 0.6) continue;
      if (r.height < 80) continue;
      const imgs = Array.from(el.querySelectorAll('img'));
      if (!imgs.length) continue;
      let best = 0;
      for (const im of imgs) {
        const ir = im.getBoundingClientRect();
        const a = ir.width * ir.height;
        if (a > best) best = a;
      }
      const boxArea = r.width * r.height;
      if (boxArea <= 0 || best < boxArea * 0.3) continue;
      if (el.querySelectorAll('a,li,article').length > 12) continue; // too big a wrapper
      const lines = (el.innerText || '')
        .split('\n')
        .map((s) => s.replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      cand.push({
        el,
        parent: el.parentElement,
        box: { w: q(r.width), h: q(r.height), x: q(r.left + scrollX), y: q(r.top + scrollY) },
        mediaFrac: q(best / boxArea),
        lines,
        lineCount: lines.length,
      });
    }
    return cand;
  }

  function clusterRows(tiles) {
    const sorted = tiles.slice().sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
    const rows = [];
    for (const t of sorted) {
      const row = rows.find((rw) => Math.abs(rw.y - t.box.y) < Math.max(10, t.box.h * 0.16));
      if (row) {
        // reject overlap: two tiles in one row must not intersect horizontally
        const overlaps = row.items.some((o) => !(t.box.x + t.box.w <= o.box.x + 4 || o.box.x + o.box.w <= t.box.x + 4));
        if (overlaps) {
          rows.push({ y: t.box.y, items: [t] });
          continue;
        }
        row.items.push(t);
        row.y = Math.min(row.y, t.box.y);
      } else rows.push({ y: t.box.y, items: [t] });
    }
    return rows.sort((a, b) => a.y - b.y);
  }

  function rowColumns(row) {
    const xs = row.items.slice().sort((a, b) => a.box.x - b.box.x);
    const cols = [];
    for (const it of xs) {
      if (!cols.length || it.box.x - cols[cols.length - 1].box.x > 24) cols.push(it);
    }
    return cols;
  }

  function detectTiles() {
    let cand = gatherCandidates(110);
    if (cand.length < 6) cand = gatherCandidates(88);
    if (cand.length < 3) return { detected: false, tiles: cand.length, note: 'fewer than 3 tile candidates — page may be blocked/empty' };

    // collapse nested duplicates by geometry
    const byBox = new Map();
    for (const c of cand) {
      const k = `${Math.round(c.box.w)}x${Math.round(c.box.h)}@${Math.round(c.box.x)},${Math.round(c.box.y)}`;
      const prev = byBox.get(k);
      if (!prev || c.lineCount > prev.lineCount) byBox.set(k, c);
    }
    let tiles = Array.from(byBox.values());

    // group by parent element: a real product grid shares one parent
    const groups = new Map();
    for (const t of tiles) {
      if (!t.parent) continue;
      if (!groups.has(t.parent)) groups.set(t.parent, []);
      groups.get(t.parent).push(t);
    }
    let gridEl = null;
    let bestGroup = null;
    let bestScore = 0;
    for (const [p, members] of groups) {
      if (members.length < 3) continue;
      const widthSpread = Math.max(...members.map((m) => m.box.w)) - Math.min(...members.map((m) => m.box.w));
      const score = members.length * 1000 - widthSpread * 4;
      if (score > bestScore) {
        bestScore = score;
        bestGroup = members;
        gridEl = p;
      }
    }
    // fall back to a display:grid/flex ancestor if parent grouping found nothing
    if (!bestGroup) {
      bestGroup = tiles;
      let a = tiles[0] ? tiles[0].el.parentElement : null;
      let hops = 0;
      while (a && hops < 5) {
        const d = getComputedStyle(a).display;
        if (d === 'grid' || d === 'flex') { gridEl = a; break; }
        a = a.parentElement; hops++;
      }
    }
    tiles = bestGroup;

    const rows = clusterRows(tiles);
    const multi = rows.filter((r) => rowColumns(r).length >= 2);
    const perRowCounts = multi.map((r) => rowColumns(r).length);
    const mode = (arr) => {
      if (!arr.length) return 0;
      const m = new Map();
      for (const v of arr) m.set(v, (m.get(v) || 0) + 1);
      return Array.from(m.entries()).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
    };
    const widest = multi.slice().sort((a, b) => rowColumns(b).length - rowColumns(a).length || a.y - b.y)[0];
    const wcols = widest ? rowColumns(widest) : [];
    const gaps = [];
    for (let i = 1; i < wcols.length; i++) {
      gaps.push(q(wcols[i].box.x - (wcols[i - 1].box.x + wcols[i - 1].box.w)));
    }
    const rowGaps = [];
    for (let i = 1; i < multi.length; i++) {
      rowGaps.push(q(multi[i].y - (multi[i - 1].y + multi[i - 1].items[0].box.h)));
    }

    // grid container style
    let gridStyle = null;
    if (gridEl) {
      const gcs = getComputedStyle(gridEl);
      const gr = gridEl.getBoundingClientRect();
      gridStyle = {
        sel: shortSel(gridEl),
        display: gcs.display,
        gridTemplateColumns: String(gcs.gridTemplateColumns).slice(0, 400),
        gap: gcs.gap,
        columnGap: gcs.columnGap,
        rowGap: gcs.rowGap,
        padding: `${gcs.paddingLeft} ${gcs.paddingTop} ${gcs.paddingRight} ${gcs.paddingBottom}`,
        width: q(gr.width),
        maxWidth: gcs.maxWidth,
        marginInline: `${gcs.marginLeft} ${gcs.marginRight}`,
        justify: gcs.justifyContent,
        flexWrap: gcs.flexWrap,
      };
    }

    const captionAnatomy = [];
    const captionSource = wcols.length >= 2 ? wcols : tiles.slice(0, 4);
    for (const it of captionSource.slice(0, 4)) {
      const lines = [];
      const walkText = (node) => {
        for (const child of node.children) {
          const cr = child.getBoundingClientRect();
          if (cr.width <= 0 || cr.height <= 0) continue;
          const txt = ownText(child);
          if (txt) {
            const ccs = getComputedStyle(child);
            lines.push({
              text: txt.slice(0, 90),
              tag: child.tagName.toLowerCase(),
              sel: shortSel(child),
              fs: ccs.fontSize,
              fw: ccs.fontWeight,
              lh: ccs.lineHeight,
              color: ccs.color,
              tt: ccs.textTransform,
              ws: ccs.whiteSpace,
              clamp: ccs.webkitLineClamp,
            });
          }
        }
      };
      try {
        walkText(it.el);
      } catch (e) {}
      const imgs = Array.from(it.el.querySelectorAll('img')).map((im) => {
        const ir = im.getBoundingClientRect();
        const ics = getComputedStyle(im);
        let mediaBox = null;
        const par = im.parentElement;
        if (par) {
          const pr = par.getBoundingClientRect();
          mediaBox = { sel: shortSel(par), w: q(pr.width), h: q(pr.height), ratio: pr.height ? q(pr.width / pr.height) : null, overflow: getComputedStyle(par).overflow, position: getComputedStyle(par).position };
        }
        return {
          rendered: `${q(ir.width)}x${q(ir.height)}`,
          ratio: ir.height ? q(ir.width / ir.height) : null,
          natural: `${im.naturalWidth}x${im.naturalHeight}`,
          naturalRatio: im.naturalHeight ? q(im.naturalWidth / im.naturalHeight) : null,
          objectFit: ics.objectFit,
          aspectRatio: ics.aspectRatio,
          loading: im.getAttribute('loading'),
          mediaBox,
          src: (im.currentSrc || im.src || '').slice(0, 110),
        };
      });
      captionAnatomy.push({
        box: it.box,
        mediaFrac: it.mediaFrac,
        innerTextLines: it.lines.slice(0, 8),
        textNodes: lines.slice(0, 10),
        imgs,
      });
    }
    return {
      detected: true,
      tiles: tiles.length,
      rowsFound: rows.length,
      rowsWithTwoPlus: multi.length,
      tilesPerRowMode: mode(perRowCounts),
      tilesPerRowMax: perRowCounts.length ? Math.max(...perRowCounts) : 0,
      perRowCounts: perRowCounts.slice(0, 14),
      interTileGapsPx: gaps,
      interRowGapsPx: rowGaps.slice(0, 10),
      gridContainer: gridStyle,
      widestRowY: widest ? widest.y : null,
      tileWidths: Array.from(new Set(tiles.map((t) => Math.round(t.box.w)))).sort((a, b) => a - b).slice(0, 14),
      tileHeights: Array.from(new Set(tiles.map((t) => Math.round(t.box.h)))).sort((a, b) => a - b).slice(0, 14),
      captionAnatomy,
      allRowsShape: multi.slice(0, CAP.rows).map((r) => ({ y: q(r.y), n: rowColumns(r).length, w: r.items[0].box.w })),
    };
  }

  /* ---------------- 4. Chrome: header / tab bar / containers ---------------- */
  function chrome() {
    const vw = innerWidth, vh = innerHeight;
    const out = { headers: [], bottomBars: [], containers: [], stickyCount: 0, fixedCount: 0 };
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (cs.position === 'sticky' || cs.position === 'fixed') {
        if (cs.position === 'sticky') out.stickyCount++;
        else out.fixedCount++;
      }
      if ((cs.position === 'sticky' || cs.position === 'fixed') && r.height >= 36 && r.height <= 140 && r.width >= vw * 0.7 && r.top <= 8) {
        out.headers.push({
          sel: shortSel(el),
          tag: el.tagName.toLowerCase(),
          role: el.getAttribute('role'),
          h: q(r.height),
          w: q(r.width),
          top: q(r.top),
          position: cs.position,
          zIndex: cs.zIndex,
          bg: cs.backgroundColor,
          backdrop: cs.backdropFilter === 'none' ? null : cs.backdropFilter,
          borderBottom: cs.borderBottomWidth === '0px' ? null : `${cs.borderBottomWidth} ${cs.borderBottomStyle} ${cs.borderBottomColor}`,
          shadow: cs.boxShadow === 'none' ? null : cs.boxShadow.slice(0, 160),
        });
      }
      if (
        (cs.position === 'fixed' || cs.position === 'sticky') &&
        r.height >= 36 &&
        r.height <= 110 &&
        r.width >= vw * 0.6 &&
        r.bottom >= vh - 10
      ) {
        const label = (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 90);
        out.bottomBars.push({
          sel: shortSel(el),
          h: q(r.height),
          w: q(r.width),
          bottom: q(r.bottom),
          bg: cs.backgroundColor,
          position: cs.position,
          shadow: cs.boxShadow === 'none' ? null : cs.boxShadow.slice(0, 140),
          label,
          items: el.querySelectorAll('a,button,[role="tab"],[role="link"]').length,
          tabs: Array.from(el.querySelectorAll('a,button')).map((t) => (t.innerText || t.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 24)).filter(Boolean).slice(0, 8),
        });
      }
      // layout containers
      if (r.width >= 900 && r.width <= 1700 && r.height > 200 && (cs.display === 'block' || cs.display === 'flex' || cs.display === 'grid')) {
        const pcs = el.parentElement ? getComputedStyle(el.parentElement) : null;
        if (pcs && Math.abs(parseFloat(pcs.maxWidth) - r.width) < 200) continue;
        out.containers.push({
          sel: shortSel(el),
          w: q(r.width),
          left: q(r.left),
          right: q(vw - r.right),
          maxW: cs.maxWidth,
          padding: `${cs.paddingLeft} ${cs.paddingRight}`,
          display: cs.display,
          colGap: cs.columnGap,
          rowGap: cs.rowGap,
          gtc: String(cs.gridTemplateColumns).slice(0, 120),
        });
      }
    }
    out.containers = out.containers.sort((a, b) => b.w - a.w).slice(0, 12);
    // widest single content column guess
    const px = Array.from(document.querySelectorAll('body *'))
      .map((el) => ({ el, r: el.getBoundingClientRect(), cs: getComputedStyle(el) }))
      .filter(({ r }) => r.width >= 1000 && r.width <= 1440);
    out.widestContentBox = px.length ? Math.max(...px.map((p) => q(p.r.width))) : null;
    return out;
  }

  /* ---------------- 5. Environment / block detection ---------------- */
  function pageFacts() {
    const bodyText = (document.body ? document.body.innerText : '').replace(/\s+/g, ' ');
    const blockPatterns = [
      /verify you are (a )?human/i,
      /are you a robot/i,
      /unusual traffic/i,
      /access denied/i,
      /enable javascript and cookies/i,
      /press (&|and) hold/i,
      /checking your browser/i,
      /cf-browser-verification/i,
      /just a moment/i,
      /pardon (our|the) interruption/i,
      /request blocked/i,
      /403 forbidden/i,
    ];
    const matched = blockPatterns.filter((p) => p.test(bodyText)).map((p) => p.source);
    const iframes = Array.from(document.querySelectorAll('iframe')).map((f) => (f.src || '').slice(0, 120));
    const captchaIframes = iframes.filter((s) => /captcha|recaptcha|hcaptcha|challenge|turnstile|perimeterx|datadome|akamai/i.test(s));
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"],[aria-modal="true"],dialog[open]')).map((d) => ({
      sel: shortSel(d),
      text: (d.innerText || '').replace(/\s+/g, ' ').slice(0, 180),
      h: q(d.getBoundingClientRect().height),
    }));
    return {
      url: location.href,
      title: document.title,
      lang: document.documentElement.lang,
      readyState: document.readyState,
      viewport: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio, scrollY: Math.round(scrollY) },
      bodyTextLen: bodyText.length,
      bodyTextHead: bodyText.slice(0, 400),
      blockPatternsMatched: matched,
      iframeCount: iframes.length,
      captchaIframes,
      dialogs: dialogs.slice(0, 4),
      consentMarkers: {
        oneTrust: !!document.querySelector('#onetrust-banner-sdk,#onetrust-consent-sdk'),
        cookiebot: !!document.querySelector('#CybotCookiebotDialog'),
        usercentrics: !!document.querySelector('#usercentrics-root'),
        quantcast: !!document.querySelector('#qc-cmp2-container'),
        trustarc: !!document.querySelector('.truste_box_overlay,#trustarc-banner-container'),
        genericCookieText: /we use cookies|cookie settings|manage (your )?(cookie )?preferences|we value your privacy/i.test(bodyText),
      },
      scripts: Array.from(document.querySelectorAll('script[src]')).map((s) => s.src).filter((s) => /next|nuxt|react|vue|angular|svelte|astro|remix|gatsby|hydrogen|shopify|vite|webpack|chunk/i.test(s)).slice(0, 12),
      metaGenerator: (document.querySelector('meta[name="generator"]') || {}).content || null,
      htmlClasses: (document.documentElement.className || '').slice(0, 200),
      bodyClasses: (document.body ? document.body.className : '').slice(0, 200),
      frameworkHints: {
        nextData: !!document.getElementById('__NEXT_DATA__'),
        nextFlight: !!document.querySelector('script[src*="_next"]'),
        nuxt: !!document.getElementById('__NUXT__') || !!document.querySelector('[data-n-head]'),
        reactRoot: !!document.querySelector('#root,#__next,#app,[data-reactroot]'),
        webpackChunks: Array.from(document.querySelectorAll('script[src]')).filter((s) => /chunk|bundle|_next\/static/i.test(s.src)).length,
        styledComponents: !!document.querySelector('style[data-styled],style[data-styled-components]'),
        emotion: !!document.querySelector('style[data-emotion]'),
        tailwindLike: Array.from(document.querySelectorAll('[class]')).slice(0, 4000).filter((e) => /(^|\s)(flex|grid|gap-\d|px-\d|rounded-|text-\w+-\d|bg-\w+-\d)/.test(String(e.className))).length,
      },
      perf: (() => {
        try {
          const nav = performance.getEntriesByType('navigation')[0];
          const paints = performance.getEntriesByType('paint');
          return {
            domContentLoaded: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
            loadEvent: nav ? Math.round(nav.loadEventEnd) : null,
            transferSizeKB: nav ? Math.round(nav.transferSize / 1024) : null,
            fcp: paints.find((p) => p.name === 'first-contentful-paint') ? Math.round(paints.find((p) => p.name === 'first-contentful-paint').startTime) : null,
            resourceCount: performance.getEntriesByType('resource').length,
          };
        } catch (e) {
          return null;
        }
      })(),
    };
  }

  const top = (map, cap, mapper) =>
    Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, cap)
      .map(mapper);

  return {
    pageFacts: pageFacts(),
    cssVars: {
      definedInRules: varList,
      definedCount: Object.keys(ruleVars.found).length,
      sheetStats: ruleVars.stats,
      computedOnHtml: rootComputed,
      computedOnBody: bodyComputed,
    },
    fonts: {
      stacks: Array.from(fontMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 14)
        .map(([ff, n]) => ({ ff, visibleTextElements: n })),
      bodyComputed: getComputedStyle(document.body).fontFamily,
      htmlComputed: getComputedStyle(document.documentElement).fontFamily,
    },
    typeScale: top(typeMap, CAP.tuples, (e) => ({
      tuple: e.key,
      count: e.count,
      fontFamily: e.ff,
      color: e.color,
      role: e.role,
      examples: e.examples,
      sample: e.sample,
    })),
    radii: top(radiusMap, CAP.radius, (e) => ({ radius: e.key, count: e.count, examples: e.examples })),
    shadows: top(shadowMap, CAP.shadow, (e) => ({ shadow: e.key, count: e.count, examples: e.examples })),
    motion: top(motionMap, CAP.motion, (e) => ({ decl: e.key, count: e.count, examples: e.examples })),
    maxWidths: top(maxWidthMap, 20, (e) => ({ maxWidth: e.key, count: e.count, examples: e.examples })),
    grids: top(gridMap, 24, (e) => ({ decl: e.key, count: e.count, examples: e.examples })),
    backgrounds: top(bgMap, 24, (e) => ({ color: e.key, count: e.count, examples: e.examples })),
    buttonHeights: top(buttonHeights, 20, (e) => ({ height: e.key, count: e.count, examples: e.examples })),
    buttonSamplesTotal: btnCount,
    chipHeights: top(chipHeights, 24, (e) => ({ height: e.key, count: e.count, examples: e.examples })),
    tiles: detectTiles(),
    chrome: chrome(),
    elementCensusCount: census.length,
  };
}

/* ------------------------------------------------------------------ */

const CONSENT = [
  '#onetrust-accept-btn-handler',
  '#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll',
  'button[data-testid="uc-accept-all-button"]',
  'button:has-text("Accept all")',
  'button:has-text("Accept All")',
  'button:has-text("Accept all cookies")',
  'button:has-text("Allow all")',
  'button:has-text("I accept")',
  'button:has-text("Agree")',
  'button:has-text("Got it")',
  'button:has-text("OK")',
  '[aria-label="Accept cookies"]',
  'button[title="Accept"]',
];

async function settle(page, ms = 3500, slow = false) {
  try {
    await page.waitForLoadState('domcontentloaded', { timeout: 20000 });
  } catch (e) {}
  await page.waitForTimeout(slow ? ms + 4000 : ms);
  // nudge lazy content
  try {
    await page.evaluate(async () => {
      const step = Math.round(innerHeight * 0.9);
      for (let i = 0; i < 3; i++) {
        scrollTo(0, i * step);
        await new Promise((r) => setTimeout(r, 220));
      }
      scrollTo(0, 0);
      await new Promise((r) => setTimeout(r, 200));
    });
  } catch (e) {}
  await page.waitForTimeout(slow ? 2500 : 900);
}

async function dismissConsent(page) {
  const clicked = [];
  for (const sel of CONSENT) {
    try {
      const loc = page.locator(sel).first();
      if (await loc.isVisible({ timeout: 700 })) {
        await loc.click({ timeout: 2500 });
        clicked.push(sel);
        await page.waitForTimeout(1200);
        break;
      }
    } catch (e) {}
  }
  return clicked;
}

async function load(browser, siteKey, kind, target, viewport, slow = false) {
  const ctx = await browser.newContext({
    viewport,
    userAgent: UA,
    locale: 'en-GB',
    timezoneId: 'Europe/London',
    deviceScaleFactor: 1,
    isMobile: viewport.width < 500,
    hasTouch: viewport.width < 500,
  });
  const page = await ctx.newPage();
  const reqs = [];
  page.on('response', (res) => {
    const u = res.url();
    if (/\.css(\?|$)/.test(u) || /\.js(\?|$)/.test(u)) reqs.push({ s: res.status(), u: u.slice(0, 120) });
  });
  const rec = { site: siteKey, kind, requestedUrl: target, viewport, startedAt: new Date().toISOString() };
  try {
    const resp = await page.goto(target, { waitUntil: 'domcontentloaded', timeout: slow ? 110000 : 55000 });
    rec.httpStatus = resp ? resp.status() : null;
    rec.responseHeaders = resp ? Object.fromEntries(Object.entries(resp.headers()).slice(0, 25)) : null;
    await settle(page, 3500, slow);
    rec.consentClicked = await dismissConsent(page);
    if (rec.consentClicked.length) await settle(page, 2200, slow);

    rec.extract = await page.evaluate(extractInPage);

    // sticky header after scroll
    try {
      await page.evaluate(() => scrollTo(0, 900));
      await page.waitForTimeout(700);
      rec.extractAfterScroll = {
        chrome: await page.evaluate(() => {
          const vw = innerWidth;
          const out = [];
          for (const el of document.querySelectorAll('body *')) {
            const cs = getComputedStyle(el);
            if (cs.position !== 'sticky' && cs.position !== 'fixed') continue;
            const r = el.getBoundingClientRect();
            if (r.width < vw * 0.7 || r.height < 30 || r.height > 150 || r.top > 12) continue;
            out.push({ sel: (el.tagName + (el.id ? '#' + el.id : '')).slice(0, 60), h: Math.round(r.height), top: Math.round(r.top), position: cs.position });
          }
          return out.slice(0, 6);
        }),
        headerStillPinned: await page.evaluate(() => {
          for (const el of document.querySelectorAll('body *')) {
            const cs = getComputedStyle(el);
            if ((cs.position === 'sticky' || cs.position === 'fixed') && el.getBoundingClientRect().top <= 12) {
              const r = el.getBoundingClientRect();
              if (r.width > innerWidth * 0.7 && r.height > 30 && r.height < 160) return { sel: el.tagName, h: Math.round(r.height), top: Math.round(r.top) };
            }
          }
          return null;
        }),
        scrollY: await page.evaluate(() => Math.round(scrollY)),
      };
      await page.evaluate(() => scrollTo(0, 0));
    } catch (e) {
      rec.scrollProbeError = String(e).slice(0, 200);
    }

    const shot = path.join(SHOTS, `${siteKey}-${kind}-${viewport.width}.png`);
    await page.screenshot({ path: shot, fullPage: false });
    rec.screenshot = path.relative(HERE, shot).replace(/\\/g, '/');
    rec.cssAndJsResponses = reqs.slice(0, 30);
    rec.ok = true;
  } catch (e) {
    rec.ok = false;
    rec.error = String(e).slice(0, 600);
    try {
      rec.extract = await page.evaluate(extractInPage);
      rec.partial = true;
    } catch (e2) {
      rec.extractError = String(e2).slice(0, 200);
    }
    try {
      const shot = path.join(SHOTS, `${siteKey}-${kind}-${viewport.width}-FAIL.png`);
      await page.screenshot({ path: shot, fullPage: false });
      rec.screenshot = path.relative(HERE, shot).replace(/\\/g, '/');
    } catch (e3) {}
  } finally {
    await ctx.close().catch(() => {});
  }
  return rec;
}

async function resolvePdp(ctx, site) {
  const page = await ctx.newPage();
  try {
    await page.goto(site.listing, { waitUntil: 'domcontentloaded', timeout: 55000 });
    await settle(page, 3000);
    await dismissConsent(page);
    const href = await page.evaluate((src) => {
      const re = new RegExp(src, 'i');
      const anchors = Array.from(document.querySelectorAll('a[href]'));
      const seen = [];
      for (const a of anchors) {
        const h = a.href;
        if (!re.test(h)) continue;
        if (/\/search|\/catalog|\/sch\//.test(h)) continue;
        const r = a.getBoundingClientRect();
        if (r.width < 60 || r.height < 60) continue;
        if (h.length > 190) continue;
        if (seen.includes(h)) continue;
        seen.push(h);
        if (seen.length >= 8) break;
      }
      return seen;
    }, site.pdpHref.source);
    return href && href.length ? href[0] : null;
  } catch (e) {
    return null;
  } finally {
    await page.close().catch(() => {});
  }
}

async function runSite(browser, key) {
  const site = SITES[key];
  const out = { site: key, label: site.label, urls: { home: site.home, listing: site.listing }, generatedAt: new Date().toISOString(), pages: [] };

  // desktop pass
  for (const [kind, target] of [
    ['home', site.home],
    ['listing', site.listing],
  ]) {
    process.stderr.write(`[${key}] desktop ${kind} ...\n`);
    out.pages.push(await load(browser, key, kind, target, DESKTOP, !!site.slow));
  }

  // mobile pass
  for (const [kind, target] of [
    ['home', site.home],
    ['listing', site.listing],
  ]) {
    process.stderr.write(`[${key}] mobile ${kind} ...\n`);
    out.pages.push(await load(browser, key, kind, target, MOBILE, !!site.slow));
  }

  // resolve a real PDP
  let pdp = site.pdpUrl || null;
  if (!pdp) {
    const ctx = await browser.newContext({ viewport: DESKTOP, userAgent: UA, locale: 'en-GB', timezoneId: 'Europe/London' });
    pdp = await resolvePdp(ctx, site);
    await ctx.close().catch(() => {});
  }
  out.resolvedPdp = pdp;
  if (pdp) {
    process.stderr.write(`[${key}] desktop pdp ${pdp} ...\n`);
    out.pages.push(await load(browser, key, 'pdp', pdp, DESKTOP, !!site.slow));
  } else {
    out.pages.push({ site: key, kind: 'pdp', ok: false, error: 'could not resolve a product-detail href from the listing page', extract: null });
  }
  return out;
}

(async () => {
  const keys = ONLY ? ONLY.filter((k) => SITES[k]) : Object.keys(SITES);
  const launchOpts = {
    args: ['--disable-blink-features=AutomationControlled', '--no-sandbox', '--disable-dev-shm-usage'],
  };
  if (args.channel) launchOpts.channel = String(args.channel); // e.g. real installed "chrome"
  const browser = await chromium.launch(launchOpts);
  const summary = [];
  for (const key of keys) {
    let rec;
    try {
      rec = await runSite(browser, key);
    } catch (e) {
      rec = { site: key, fatal: String(e).slice(0, 600), pages: [] };
    }
    const file = path.join(HERE, `${key}-tokens${args.suffix ? String(args.suffix) : ''}.json`);
    fs.writeFileSync(file, JSON.stringify(rec, null, 1));
    const s = rec.pages.map((p) => ({
      kind: p.kind,
      vw: p.viewport ? p.viewport.width : null,
      ok: !!p.ok,
      status: p.httpStatus ?? null,
      url: p.extract && p.extract.pageFacts ? p.extract.pageFacts.url : p.requestedUrl,
      title: p.extract && p.extract.pageFacts ? String(p.extract.pageFacts.title).slice(0, 70) : null,
      blocked: p.extract && p.extract.pageFacts ? p.extract.pageFacts.blockPatternsMatched : null,
      err: p.error || null,
    }));
    summary.push({ site: key, file: path.basename(file), pages: s });
    process.stderr.write(`[${key}] wrote ${file}\n`);
  }
  fs.writeFileSync(path.join(HERE, '_run-summary.json'), JSON.stringify({ generatedAt: new Date().toISOString(), summary }, null, 1));
  await browser.close();
  process.stdout.write(JSON.stringify({ summary }, null, 1));
})();
