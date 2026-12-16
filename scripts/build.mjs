#!/usr/bin/env node
// Bake data/predictions.json and the images you've added into public/index.html.
// Images: public/images/people/<person-id>.<ext> and public/images/logos/<company-id>.<ext>
// Anything missing falls back to initials (people) or the company name (logos).
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const data = JSON.parse(readFileSync(new URL('data/predictions.json', root), 'utf8'));
const EXT = /\.(jpe?g|png|webp|svg|gif)$/i;

function scan(dir) {
  const url = new URL(`public/images/${dir}/`, root);
  const out = {};
  if (!existsSync(url)) return out;
  for (const f of readdirSync(url)) {
    if (!EXT.test(f)) continue;
    const key = f.replace(EXT, '').toLowerCase();
    if (out[key]) console.log(`  ! two images for ${dir}/${key}; using ${f}`);
    out[f.replace(EXT, '').toLowerCase()] = `images/${dir}/${encodeURIComponent(f)}`;
  }
  return out;
}

const people = scan('people'), logos = scan('logos');
const assets = { people: {}, logos: {} };
const missing = [];
for (const p of data.people) {
  if (people[p.id]) assets.people[p.id] = people[p.id]; else missing.push(`images/people/${p.id}.jpg`);
}
for (const c of data.companies) {
  if (logos[c.id]) assets.logos[c.id] = logos[c.id]; else missing.push(`images/logos/${c.id}.svg`);
}
if (logos.telem) assets.telem = logos.telem; // optional: images/logos/telem.svg replaces the "T" mark
const known = new Set(['logos/telem', ...data.people.map((p) => `people/${p.id}`), ...data.companies.map((c) => `logos/${c.id}`)]);
const strays = [...Object.keys(people).map((k) => `people/${k}`), ...Object.keys(logos).map((k) => `logos/${k}`)].filter((k) => !known.has(k));

const safe = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
// Link previews need absolute image URLs. Vercel provides the production domain; SITE_URL overrides it.
const host = process.env.SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || '';
const site = host && (/^https?:/.test(host) ? host : `https://${host}`).replace(/\/+$/, '');
const html = readFileSync(new URL('site/template.html', root), 'utf8')
  .replaceAll('__SITE__', safe(site).slice(1, -1))
  .replace('__DATA__', safe(data))
  .replace('__ASSETS__', safe(assets));
writeFileSync(new URL('public/index.html', root), html);

console.log(`built public/index.html (${Object.keys(assets.people).length}/${data.people.length} photos, ${Object.keys(assets.logos).length}/${data.companies.length} logos)`);
if (missing.length) console.log(`  missing (using fallbacks): ${missing.join(', ')}`);
if (strays.length) console.log(`  ! not matched to anyone, check the file name: ${strays.join(', ')}`);
