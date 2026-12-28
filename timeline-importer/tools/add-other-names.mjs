// Writes the other names of towns, such as Calicut for Kozhikode, into places.csv.
// Change tools/other-names.csv, then run this and build-big-places.mjs. Also run it after build-places.mjs.
import { readFileSync, writeFileSync } from 'node:fs';
import { plain } from '../places.js';

const file = (name) => new URL(`../${name}`, import.meta.url);
const lines = readFileSync(file('places.csv'), 'utf8').trimEnd().split('\n');
const towns = new Map(); // "IN,Kerala,kozhikode" -> its line, the biggest town if there are several
let head = '';
lines.forEach((line, i) => {
  if (line[0] === '#') return (head = line.slice(1));
  const [name, lat, lng, people] = line.split(',');
  lines[i] = [name, lat, lng, people].join(',');
  const key = `${head},${plain(name)}`;
  if (!towns.has(key) || +people > towns.get(key).people) towns.set(key, { i, people: +people, others: [] });
});
const seen = new Set();
for (const line of readFileSync(file('tools/other-names.csv'), 'utf8').trimEnd().split('\n').slice(1)) {
  const [typed, name, country, region] = line.split(',');
  const town = towns.get(`${country},${region},${name}`);
  if (!town) throw new Error(`Not in places.csv: ${line}`);
  if (typed !== plain(typed) || seen.has(typed)) throw new Error(`Write it in plain letters, and only once: ${line}`);
  seen.add(typed);
  town.others.push(typed);
}
for (const { i, others } of towns.values()) if (others.length) lines[i] += `,${others.join('|')}`;
writeFileSync(file('places.csv'), lines.join('\n') + '\n');
console.log(seen.size, 'other names');
