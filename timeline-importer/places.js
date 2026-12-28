// Finds towns by name or by position, fully offline.
// Town list: GeoNames (https://www.geonames.org), CC BY 4.0.

const DATA_URL = new URL('./places.csv', import.meta.url);
const BIG_TOWNS_URL = new URL('./places-big.csv', import.meta.url); // the towns of 100,000 people or more, made by tools/build-big-places.mjs

// Names people type that differ from the name in the list.
const ALIASES = {
  kochi: 'cochin', bombay: 'mumbai', bangalore: 'bengaluru', madras: 'chennai', calcutta: 'kolkata',
  panjim: 'panaji', alleppey: 'alappuzha', benares: 'varanasi', banaras: 'varanasi', trivandrum: 'thiruvananthapuram',
  pondicherry: 'puducherry', mysore: 'mysuru', mangalore: 'mangaluru', vizag: 'visakhapatnam', gurgaon: 'gurugram',
  kukatpally: 'kukatpalli', goa: 'panaji', kashmir: 'srinagar', ladakh: 'leh', andaman: 'port blair', bali: 'denpasar', srisailam: 'srisailain', nyc: 'new york city', saigon: 'ho chi minh city', kanyakumari: 'kanniyakumari', 'cape comorin': 'kanniyakumari', 'new york': 'new york city',
};
// Better known names to show.
const SHOW_AS = { 'IN:Cochin': 'Kochi', 'IN:Kukatpalli': 'Kukatpally', 'IN:Srisailain': 'Srisailam' };

let loading = null;
let loaded = null;
let loadingBig = null;

// Letters that don't come apart into a plain letter and an accent.
const LETTERS = { ł: 'l', ø: 'o', ı: 'i', đ: 'd', ð: 'd', ß: 'ss', æ: 'ae', œ: 'oe', þ: 'th', ə: 'a' };

/** Lower case, no accents or marks: "Rishīkesh" -> "rishikesh", "Winston-Salem" -> "winston salem". */
export const plain = (s) => {
  s = String(s).toLowerCase();
  // Most names have nothing special, and this runs for every town in the list.
  if (/[^\x00-\x7f]/.test(s)) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[łøıđðßæœþə]/g, (c) => LETTERS[c]);
  if (/[^a-z ]| {2}/.test(s)) s = s.replace(/['’‘ʻʼ`´]/g, '').replace(/[\s.\u2010-\u2015-]+/g, ' ');
  return s.trim();
};

// What people write after a comma: "London, UK", "Dallas, TX".
const COUNTRY_CODES = { uk: 'GB', usa: 'US', uae: 'AE' };
const STATES = {};
for (const s of ('al alabama,ak alaska,az arizona,ar arkansas,ca california,co colorado,ct connecticut,de delaware,dc district of columbia,fl florida,ga georgia,hi hawaii,id idaho,il illinois,in indiana,' +
  'ia iowa,ks kansas,ky kentucky,la louisiana,me maine,md maryland,ma massachusetts,mi michigan,mn minnesota,ms mississippi,mo missouri,mt montana,ne nebraska,nv nevada,nh new hampshire,nj new jersey,' +
  'nm new mexico,ny new york,nc north carolina,nd north dakota,oh ohio,ok oklahoma,or oregon,pa pennsylvania,ri rhode island,sc south carolina,sd south dakota,tn tennessee,tx texas,ut utah,vt vermont,' +
  'va virginia,wa washington,wv west virginia,wi wisconsin,wy wyoming').split(',')) STATES[s.slice(0, 2)] = s.slice(3);

/** Is this town in the region or country that was typed? */
function isIn(p, typed) {
  if (plain(p.region).startsWith(typed) || plain(p.country).startsWith(typed)) return true;
  const code = typed.replace(/ /g, ''); // "U.S.A."
  if (code.length > 3) return false;
  return p.countryCode === (COUNTRY_CODES[code] || code.toUpperCase()) || (p.countryCode === 'US' && !!STATES[code] && plain(p.region) === STATES[code]);
}

export function distanceKm(a, b) {
  const r = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Builds the lookup from the text of places.csv. */
export function parsePlaces(text) {
  const work = parse(text);
  for (;;) {
    const { done, value } = work.next();
    if (done) return value;
  }
}

// The same in small steps, with room for taps and typing in between.
async function parseGently(text) {
  const work = parse(text);
  for (;;) {
    const until = performance.now() + 12;
    do {
      const { done, value } = work.next();
      if (done) return value;
    } while (performance.now() < until);
    await new Promise((r) => setTimeout(r));
  }
}

function* parse(text) {
  const list = [];
  const grid = new Map(); // one bucket per 1 x 1 degree square
  const names = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
  const countries = {};
  let code = '';
  let region = '';
  let n = 0;
  for (const line of text.split('\n')) {
    if (++n % 500 === 0) yield;
    if (!line) continue;
    const p = line.split(',');
    if (line[0] === '#') {
      code = p[0].slice(1);
      region = p[1] || '';
      if (!(code in countries)) {
        try { countries[code] = names?.of(code) || code; } catch { countries[code] = code; }
      }
      continue;
    }
    const place = {
      name: SHOW_AS[`${code}:${p[0]}`] || p[0], region, country: countries[code], countryCode: code,
      lat: +p[1], lng: +p[2], population: +p[3] * 1000,
    };
    Object.defineProperty(place, 'key', { value: plain(p[0]) });
    list.push(place);
    const cell = `${Math.floor(place.lat)},${Math.floor(place.lng)}`;
    grid.has(cell) ? grid.get(cell).push(place) : grid.set(cell, [place]);
  }
  yield* joinCityAreas(list, grid);
  return { list, grid };
}

// The town list has parts of big cities as towns of their own, such as Kukatpalli in Hyderabad.
// Anything much smaller, close by and in the same state belongs to the city.
function* joinCityAreas(list, grid) {
  const cities = list.filter((p) => p.population >= 500000).sort((a, b) => b.population - a.population);
  for (const city of cities) {
    if (city.city) continue;
    yield;
    const km = 12.5 * (city.population / 1e6) ** 0.4; // 21 km for Hyderabad, 9 km for a city of half a million
    for (const p of near(grid, city.lat, city.lng, km)) {
      if (p !== city && !p.city && p.population < city.population / 2 && p.region === city.region && p.countryCode === city.countryCode) {
        Object.defineProperty(p, 'city', { value: city });
      }
    }
  }
}

/** The grid squares that reach 60 km around a spot. */
function squares(grid, lat, lng) {
  const found = [];
  const wide = Math.min(8, Math.ceil(0.6 / Math.max(0.08, Math.cos((lat * Math.PI) / 180))));
  for (let y = Math.floor(lat) - 1; y <= Math.floor(lat) + 1; y++) {
    for (let dx = -wide; dx <= wide; dx++) {
      const x = ((((Math.floor(lng) + dx + 180) % 360) + 360) % 360) - 180;
      const square = grid.get(`${y},${x}`);
      if (square) found.push(square);
    }
  }
  return found;
}

/** Places within `km` (60 at most), each as it is in the list. */
function* near(grid, lat, lng, km) {
  for (const square of squares(grid, lat, lng)) {
    for (const p of square) {
      if (Math.abs(p.lat - lat) > 0.55) continue; // over 60 km, no need to measure
      if (distanceKm(p, { lat, lng }) <= km) yield p;
    }
  }
}

/** Loads the town list (about 1 MB zipped). Called by itself on first use. */
export function loadPlaces() {
  loading ??= fetch(DATA_URL)
    .then((r) => {
      if (!r.ok) throw new Error(`places.csv: ${r.status}`);
      return r.text();
    })
    .then(parseGently)
    .then((places) => (loaded = places))
    .catch((e) => {
      loading = null; // let the next call try again
      throw e;
    });
  return loading;
}

// Just the bigger towns (about 50 KB zipped), to answer typing while the whole list still loads.
// Only for typed searches: finding the town at a spot needs the whole list.
function loadBigTowns() {
  loadingBig ??= fetch(BIG_TOWNS_URL)
    .then((r) => (r.ok ? r.text() : ''))
    .then(parseGently)
    .catch(() => {
      loadingBig = null;
      return { list: [] };
    });
  return loadingBig;
}

/** Gets the town lists before someone types: the small one first, so the big one doesn't slow it down. */
export async function warmUpTowns() {
  if (!loaded) await loadBigTowns();
  await loadPlaces().catch(() => {}); // the search itself reports a problem
}

/** False while searchPlaces may still answer from the bigger towns only. */
export const allTownsLoaded = () => loaded !== null;

/**
 * Before the whole list has loaded, this answers from the bigger towns if it can.
 * @returns {Promise<Place[]>} best matches first, [] when nothing matches
 */
export async function searchPlaces(query, limit = 6) {
  if (!loaded) {
    const found = findPlaces(await loadBigTowns(), query, limit);
    if (found.length && !loaded) return found;
  }
  return findPlaces(await loadPlaces(), query, limit);
}

/** @returns {Promise<(Place & {distanceKm:number})|null>} null when no town is within 60 km */
export async function nearestPlace(lat, lng) {
  return townAt(await loadPlaces(), lat, lng, { areas: true });
}

export function findPlaces(places, query, limit = 6) {
  // "Springfield, Illinois" narrows by region or country.
  const [first, ...rest] = String(query).split(',').map(plain);
  if (!first) return [];
  const alias = ALIASES[first];
  const saint = first.startsWith('st ') ? `saint ${first.slice(3)}` : first.startsWith('saint ') ? `st ${first.slice(6)}` : null;
  const more = rest.filter(Boolean);
  const found = [];
  for (const p of places.list) {
    let score;
    if (p.key === alias) score = 4;
    else if (p.key === first || p.key === saint) score = 3;
    else if (p.key.startsWith(first) || (saint && p.key.startsWith(saint))) score = 1;
    else if (first.length > 2 && p.key.includes(` ${first}`)) score = 0;
    else continue;
    if (!more.every((m) => isIn(p, m))) continue;
    found.push([score + Math.log10(p.population), p]);
  }
  return found.sort((a, b) => b[0] - a[0]).slice(0, limit).map((f) => f[1]);
}

/** Towns whose name is close to a misspelled one. Use it when searchPlaces finds nothing.
 *  With `from`, a place on the trip, towns near it come first.
 *  @returns {Promise<(Place & {edits:number})[]>} edits is how many letters differ */
export async function similarPlaces(query, limit = 3, from = null) {
  return findSimilar(await loadPlaces(), query, limit, from);
}

export function findSimilar(places, query, limit = 3, from = null) {
  const typed = letters(plain(String(query).split(',')[0]));
  if (typed.length < 4) return [];
  const most = typed.length < 6 ? 1 : 2;
  const starts = SOUNDS.find((s) => s.includes(typed[0])) || typed[0];
  const measure = (key) => (starts.includes(key[0]) ? edits(typed, letters(key), most) : null);
  const other = new Map(); // well known other names, such as Bangalore for Bengaluru
  for (const [name, key] of Object.entries(ALIASES)) {
    const m = measure(name);
    if (m) other.set(key, m);
  }
  const found = [];
  for (const p of places.list) {
    const m = other.get(p.key) || measure(p.key);
    if (!m) continue;
    const away = from ? Math.log10(1 + distanceKm(from, p) / 100) : 0;
    found.push([Math.log10(p.population) - 2 * m.edits - (m.whole ? 0 : 1.5) - away, m.edits, p]);
  }
  return found.sort((a, b) => b[0] - a[0]).slice(0, limit).map(([, n, p]) => ({ ...p, edits: n }));
}

const letters = (s) => s.replace(/[^\p{L}\p{N}]/gu, '');
// First letters people mix up. Any other first letter is taken as typed, which keeps this quick.
const SOUNDS = ['ckq', 'vw', 'jz', 'iey', 'ou'];

// How many letters must change, be added, left out or swapped to get from `a` to `b`, or to the
// start of `b` when someone is still typing. Null when it is more than `most`.
function edits(a, b, most) {
  if (b.length < a.length - most) return null;
  const wide = Math.min(b.length, a.length + most);
  let before = [];
  let last = Array.from({ length: wide + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let least = i;
    for (let j = 1; j <= wide; j++) {
      let n = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) n = Math.min(n, before[j - 2] + 1);
      row.push(n);
      if (n < least) least = n;
    }
    if (least > most) return null;
    [before, last] = [last, row];
  }
  if (wide === b.length && last[wide] <= most) return { edits: last[wide], whole: true };
  const start = Math.min(...last);
  return start <= most ? { edits: start, whole: false } : null;
}

// A big city "owns" more ground than a village, so a spot in its suburbs gets the city's name.
const reach = (p) => 3 * (p.population / 10000) ** 0.35;

/** The town at a spot. Parts of a big city count as the city, unless `areas` is true. */
export function townAt(places, lat, lng, { areas = false } = {}) {
  let best = null;
  let bestScore = Infinity;
  const spot = { lat, lng };
  for (const square of squares(places.grid, lat, lng)) {
    for (const p of square) {
      const north = Math.abs(p.lat - lat);
      if (north > 0.55) continue; // over 60 km
      const size = reach(p);
      if (north * 111 >= bestScore * size) continue; // already too far north or south to win
      const km = distanceKm(p, spot);
      if (km <= 60 && km / size < bestScore) [best, bestScore] = [p, km / size];
    }
  }
  if (best?.city && !areas) best = best.city;
  return best && { ...best, distanceKm: distanceKm(best, { lat, lng }) };
}
