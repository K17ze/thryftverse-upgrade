/**
 * Digest printer for the harvest JSONs. Research scaffolding only.
 *   node research/raw-2026-10/analyze.mjs [site ...]
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const sites = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const files = sites.length
  ? sites.map((s) => `${s}-tokens.json`)
  : fs.readdirSync(HERE).filter((f) => /-tokens.*\.json$/.test(f));

const pad = (s, n) => String(s).padEnd(n).slice(0, n);
const line = (s) => process.stdout.write(s + '\n');

for (const f of files) {
  const p = path.join(HERE, f);
  if (!fs.existsSync(p)) continue;
  const j = JSON.parse(fs.readFileSync(p, 'utf8'));
  line(`\n${'='.repeat(78)}\n${f}   (${j.label || j.site})   pdp=${j.resolvedPdp || 'NONE'}`);
  for (const pg of j.pages) {
    const e = pg.extract;
    const vw = pg.viewport ? pg.viewport.width : '?';
    const head = `--- ${pg.kind} @${vw}  ok=${pg.ok} status=${pg.httpStatus ?? '-'}`;
    if (!e) {
      line(`${head}  NO EXTRACT ${pg.error ? '| ' + String(pg.error).slice(0, 140) : ''}`);
      continue;
    }
    const pf = e.pageFacts;
    line(`${head} url=${String(pf.url).slice(0, 96)}`);
    line(`    title="${String(pf.title).slice(0, 70)}" lang=${pf.lang} bodyLen=${pf.bodyTextLen} block=[${pf.blockPatternsMatched.join(',')}] captchaIframes=${pf.captchaIframes.length} dialogs=${pf.dialogs.length}`);
    if (pf.dialogs.length) line(`    DIALOG: ${String(pf.dialogs[0].text).slice(0, 130)}`);
    if (pf.bodyTextLen < 400) line(`    BODY: ${String(pf.bodyTextHead).slice(0, 150)}`);
    line(`    frameworks: ${JSON.stringify(pf.frameworkHints)}`);
    line(`    perf: ${JSON.stringify(pf.perf)}`);
    line(`    vars: defined=${e.cssVars.definedCount} computedHtml=${e.cssVars.computedOnHtml.total} computedBody=${e.cssVars.computedOnBody.total} sheets=${e.cssVars.sheetStats.totalSheets}(blocked ${e.cssVars.sheetStats.blockedSheets}) rules=${e.cssVars.sheetStats.rulesScanned}`);
    const vn = e.cssVars.definedInRules.map((v) => v.name);
    const tier = {};
    for (const n of vn) {
      const m = n.match(/^--([a-z]+)-/);
      const k = m ? m[1] : '(none)';
      tier[k] = (tier[k] || 0) + 1;
    }
    line(`    varTiers: ${JSON.stringify(tier)}`);
    line(`    fonts: ${e.fonts.stacks.slice(0, 3).map((s) => `[${s.visibleTextElements}] ${String(s.ff).slice(0, 70)}`).join(' | ')}`);
    line(`    typeScale(${e.typeScale.length}):`);
    for (const t of e.typeScale.slice(0, 12))
      line(`      ${pad(t.tuple, 34)} n=${pad(t.count, 4)} ${pad(t.role.kind, 7)} ${pad(t.role.landmark || '', 10)} "${String(t.sample).slice(0, 46)}"`);
    line(`    radii: ${e.radii.slice(0, 8).map((r) => `${r.radius}(x${r.count})`).join(' ')}`);
    line(`    shadows: ${e.shadows.slice(0, 5).map((r) => `"${String(r.shadow).slice(0, 60)}"(x${r.count})`).join(' ')}`);
    line(`    motion: ${e.motion.slice(0, 8).map((r) => `"${String(r.decl).slice(0, 52)}"(x${r.count})`).join(' ')}`);
    line(`    maxWidths: ${e.maxWidths.slice(0, 6).map((r) => `${r.maxWidth}(x${r.count})`).join(' ')}`);
    line(`    bgTop: ${e.backgrounds.slice(0, 6).map((r) => `${r.color}(x${r.count})`).join(' ')}`);
    line(`    btns: ${e.buttonHeights.slice(0, 9).map((r) => `${r.height}(x${r.count})`).join(' ')}`);
    line(`    chips: ${e.chipHeights.slice(0, 9).map((r) => `${r.height}(x${r.count})`).join(' ')}`);
    const t = e.tiles;
    if (t.detected) {
      line(`    tiles: n=${t.tiles} perRowMode=${t.tilesPerRowMode} max=${t.tilesPerRowMax} counts=[${t.perRowCounts.join(',')}] gaps=[${t.interTileGapsPx.join(',')}] rowGaps=[${t.interRowGapsPx.join(',')}]`);
      line(`    tileW=${t.tileWidths.join(',')} tileH=${t.tileHeights.join(',')}`);
      line(`    grid=${JSON.stringify(t.gridContainer)}`);
      const ca = t.captionAnatomy[0];
      if (ca) {
        line(`    captionLines: ${JSON.stringify(ca.innerTextLines)}`);
        line(`    captionNodes: ${ca.textNodes.map((n) => `${n.sel}|${n.fs}/${n.lh}/${n.fw}|${n.tt}${n.clamp && n.clamp !== 'none' ? '|clamp' + n.clamp : ''}|"${n.text.slice(0, 26)}"`).join('  ')}`);
        line(`    img: ${ca.imgs.map((i) => `r=${i.rendered} ar=${i.ratio} nat=${i.natural} fit=${i.objectFit} cssAR=${i.aspectRatio} box=${i.mediaBox ? i.mediaBox.w + 'x' + i.mediaBox.h + ' ar=' + i.mediaBox.ratio : '-'}`).join(' || ')}`);
      }
    } else line(`    tiles: NOT DETECTED (${t.note || ''})`);
    line(`    headers: ${JSON.stringify(e.chrome.headers.slice(0, 3))}`);
    line(`    bottomBars: ${JSON.stringify(e.chrome.bottomBars.slice(0, 2))}`);
    if (pg.extractAfterScroll) line(`    afterScroll: pinned=${JSON.stringify(pg.extractAfterScroll.headerStillPinned)}`);
  }
}
