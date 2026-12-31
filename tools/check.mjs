// Run before every release: node tools/check.mjs
// Checks that the version number matches everywhere and that every file the pages and the offline copy need exists.
import { readFileSync, existsSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname, read = f => readFileSync(root + f, 'utf8'), bad = [];
const V = read('sw.js').match(/const V = '(\d+)'/)[1], file = u => { const p = u.split('?')[0]; return p.endsWith('/') ? p + 'index.html' : p; };
for (const f of ['index.html', 'flight/index.html', 'racing/index.html']) {
  const s = read(f);
  for (const [, u] of s.matchAll(/(?:src|href)="(\/(?:shared|vendor)\/[^"]+)"/g)) { if (!u.endsWith('?v=' + V)) bad.push(`${f}: ${u} should end in ?v=${V}`); if (!existsSync(root + file(u))) bad.push(`${f}: ${u} is missing`); }
  for (const [, js] of s.matchAll(/<script>([\s\S]*?)<\/script>/g)) try { new Function(js); } catch (e) { bad.push(`${f}: ${e.message}`); }
}
const lists = new Function('self', read('sw.js') + ';return [...MUST, ...NICE]')({ addEventListener() {}, location: {} });
for (const u of lists) if (!existsSync(root + file(u))) bad.push(`sw.js: ${u} is missing`);
console.log(bad.length ? bad.join('\n') : `OK, version ${V}`); process.exit(bad.length ? 1 : 0);
