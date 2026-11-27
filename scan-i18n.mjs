import fs from 'fs';
import path from 'path';
const ROOT = 'src/creator';
const files = [];
function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (e.name === '__tests__' || e.name === 'node_modules') continue;
      walk(p);
    } else if (/\.tsx?$/.test(e.name) && !/\.(test|spec)\./.test(e.name)) files.push(p);
  }
}
walk(ROOT);
const strRe = /'((?:[^'\\\n]|\\.){3,})'|"((?:[^"\\\n]|\\.){3,})"|`((?:[^`\\]|\\.){3,})`/g;
const out = [];
for (const f of files) {
  let s = fs.readFileSync(f, 'utf8');
  s = s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');
  const hasT = /useAppTranslation|useTranslation\(|\bt\(\s*['"`]/.test(s);
  const lits = [];
  for (const m of s.matchAll(strRe)) {
    const v = m[1] ?? m[2] ?? m[3];
    if (!/[a-zA-Z]/.test(v)) continue;
    if (!/\s/.test(v) && !/[A-Z]/.test(v[0])) continue;
    if (/^[\w./\\-]+$/.test(v) && !v.includes(' ')) continue;
    if (/^[\w-]+(\.[\w-]+)+$/.test(v)) continue;
    if (/https?:|\.png|\.jpg|\.ttf|\.otf|rgba?\(|#[0-9a-fA-F]{3}/.test(v)) continue;
    lits.push(v.slice(0, 90));
  }
  const uniq = [...new Set(lits)].filter((x) => /[a-z]/.test(x));
  if (uniq.length) out.push({ f, hasT, uniq: uniq.slice(0, 20) });
}
const noT = out.filter((o) => !o.hasT);
console.log('files w/ candidate literals:', out.length, '| files WITHOUT any t():', noT.length);
for (const o of noT) console.log('\n###', o.f, '\n  ' + o.uniq.join('\n  '));
