import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';
import { readFileSync, writeFileSync } from 'node:fs';
const src = readFileSync(process.argv[2], 'utf8');
const res = await postcss([tailwind({ base: process.cwd() })]).process(src, { from: process.argv[2] });
writeFileSync(process.argv[3], res.css);
console.log('compiled', process.argv[2], '->', process.argv[3], res.css.length);
