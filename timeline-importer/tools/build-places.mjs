// Rebuilds places.csv from GeoNames data (CC BY 4.0).
// Usage, from an empty folder:
//   npm i all-the-cities@3.1.0 cities.json@1.1.67
//   node /path/to/tools/build-places.mjs . /path/to/places.csv
// Then run add-other-names.mjs and build-big-places.mjs.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [, , from, out] = process.argv;
const require = createRequire(resolve(from, 'x.js'));
const cities = require('all-the-cities');
const admin = Object.fromEntries(require('cities.json/admin1.json').map((a) => [a.code, a.name]));

const clean = (s) => s.replace(/[,\n"]/g, ' ').replace(/\s+/g, ' ').trim();
// South Asian names come with marks people there don't use in English: "Rishīkesh" -> "Rishikesh".
const PLAIN = new Set(['IN', 'PK', 'BD', 'NP', 'LK', 'BT']);
const nameOf = (c) => clean(PLAIN.has(c.country) ? c.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : c.name);

// Small towns that GeoNames gives a big city's population.
const PEOPLE = { 'IN,29.448,Gorakhpur': 20000, 'IN,19.231,Nowrangapur': 30000, 'IN,20.770,Bilimora': 53000 };
const peopleOf = (c) => PEOPLE[`${c.country},${c.loc.coordinates[1].toFixed(3)},${nameOf(c)}`] || c.population;

const rows = cities
  // PPLX is "section of a town". Those make confusing stop names, so leave them out.
  .filter((c) => c.featureCode !== 'PPLX' && (c.population >= 2000 || /^PPL(C|A|A2)$/.test(c.featureCode)))
  .map((c) => ({
    country: c.country,
    region: clean(admin[`${c.country}.${c.adminCode}`] || ''),
    line: [nameOf(c), c.loc.coordinates[1].toFixed(3), c.loc.coordinates[0].toFixed(3), Math.max(1, Math.round(peopleOf(c) / 1000))].join(','),
  }))
  .sort((a, b) => (a.country + a.region < b.country + b.region ? -1 : 1));

// To keep the file small, the country and region are written once: "#IN,Goa" starts a group.
let last = '';
const lines = [];
for (const r of rows) {
  const head = `#${r.country},${r.region}`;
  if (head !== last) lines.push((last = head));
  lines.push(r.line);
}
writeFileSync(out, lines.join('\n') + '\n');
console.log(rows.length, 'places');
