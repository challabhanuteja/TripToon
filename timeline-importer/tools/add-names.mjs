// Writes famous small places, such as Kedarnath, and the other names of towns, such as Calicut for
// Kozhikode, into places.csv. Change tools/famous-places.csv or tools/other-names.csv, then run this and
// build-big-places.mjs. Also run it after build-places.mjs. A place taken off the list stays in places.csv.
import { readFileSync, writeFileSync } from 'node:fs';
import { plain } from '../places.js';

const file = (name) => new URL(`../${name}`, import.meta.url);
const table = (name) => readFileSync(file(`tools/${name}`), 'utf8').trimEnd().split('\n').slice(1).map((line) => line.split(','));
let lines = readFileSync(file('places.csv'), 'utf8').trimEnd().split('\n');

// Famous places go to the end of their region.
const others = table('other-names.csv');
const added = new Map();
for (const [name, lat, lng, people, country, region, more] of table('famous-places.csv')) {
  const group = `#${country},${region}`;
  const line = [name, lat, lng, people].join(',');
  if (!added.has(group)) added.set(group, []);
  if (!lines.some((l) => l === line || l.startsWith(`${line},`))) added.get(group).push(line);
  for (const typed of more ? more.split('|') : []) others.push([typed, plain(name), country, region]);
}
let at = '';
lines = lines.flatMap((line, i) => {
  if (line[0] === '#') at = line;
  const end = i + 1 === lines.length || lines[i + 1][0] === '#';
  const extra = end && added.get(at);
  if (extra) added.delete(at);
  return extra ? [line, ...extra] : [line];
});
for (const [group, extra] of added) if (extra.length) lines.push(group, ...extra);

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
for (const line of others) {
  const [typed, name, country, region] = line;
  const town = towns.get(`${country},${region},${name}`);
  if (!town) throw new Error(`Not in places.csv: ${line}`);
  if (typed !== plain(typed) || seen.has(typed)) throw new Error(`Write it in plain letters, and only once: ${line}`);
  seen.add(typed);
  town.others.push(typed);
}
for (const town of towns.values()) if (town.others.length) lines[town.i] += `,${town.others.join('|')}`;
writeFileSync(file('places.csv'), lines.join('\n') + '\n');
console.log(seen.size, 'other names');
