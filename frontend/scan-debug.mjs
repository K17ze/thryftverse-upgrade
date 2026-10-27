import fs from 'node:fs';
import path from 'node:path';

const root = 'src';
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (e.name === '__tests__' || e.name === '__mocks__') continue;
      walk(p);
    } else if (/\.tsx$/.test(e.name) && !/\.(test|spec)\.tsx$/.test(e.name)) {
      files.push(p);
    }
  }
})(root);

const elRe = /<([A-Za-z]+)\b[\s\S]*?\/>/g;
const hits = []; let elCount=0; let nameCount=0;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  let m;
  while ((m = elRe.exec(src))) {
    const tag = m[1];
    if (tag !== 'AppIcon' && tag !== 'AppIconButton') continue; elCount++;
    const el = m[0];
    const nameM = el.match(/name=\{?['"]([a-zA-Z0-9:-]+)['"]\}?/);
    if (nameM && nameM[1].endsWith('-outline')) nameCount++; if (!nameM) continue;
    if (!nameM[1].endsWith('-outline')) continue;
    const props = [...el.matchAll(/\b(variant|focused|selected)\s*=\s*(\{[^}]*\}|"[^"]*")/g)];
    if (!props.length) continue;
    const line = src.slice(0, m.index).split('\n').length;
    hits.push(
      `${f.split(path.sep).join('/')}:${line}  <${tag}> name=${nameM[1]}  ` +
        props.map((p) => `${p[1]}=${p[2]}`).join(' '),
    );
  }
}
console.log(hits.join('\n'));
console.log('elements',elCount,'outlineNamed',nameCount,'TOTAL', hits.length);
