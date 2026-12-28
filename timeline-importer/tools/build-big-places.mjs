// Makes places-big.csv, the towns of 100,000 people or more, out of places.csv.
// Usage: node tools/build-big-places.mjs   (run it after build-places.mjs)
import { readFileSync, writeFileSync } from 'node:fs';

const file = (name) => new URL(`../${name}`, import.meta.url);
const out = [];
let head = '';
for (const line of readFileSync(file('places.csv'), 'utf8').split('\n')) {
  if (line[0] === '#') head = line;
  else if (+line.split(',')[3] >= 100) {
    if (head) out.push(head);
    head = '';
    out.push(line);
  }
}
writeFileSync(file('places-big.csv'), out.join('\n') + '\n');
