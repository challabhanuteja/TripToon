// Finds towns by name or by position, fully offline.
// Town list: GeoNames (https://www.geonames.org), CC BY 4.0.

const DATA_URL = new URL('./places.csv', import.meta.url);

// Names people type that differ from the name in the list.
const ALIASES = {
  kochi: 'cochin', bombay: 'mumbai', bangalore: 'bengaluru', madras: 'chennai', calcutta: 'kolkata',
  panjim: 'panaji', alleppey: 'alappuzha', benares: 'varanasi', banaras: 'varanasi', trivandrum: 'thiruvananthapuram',
  pondicherry: 'puducherry', mysore: 'mysuru', mangalore: 'mangaluru', vizag: 'visakhapatnam', gurgaon: 'gurugram',
  kukatpally: 'kukatpalli', goa: 'panaji', nyc: 'new york city', saigon: 'ho chi minh city',
};
// Better known names to show.
const SHOW_AS = { 'IN:Cochin': 'Kochi' };

let loading = null;

/** Lower case, no accents: "Rishīkesh" -> "rishikesh". */
export const plain = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export function distanceKm(a, b) {
  const r = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Builds the lookup from the text of places.csv. */
export function parsePlaces(text) {
  const list = [];
  const grid = new Map(); // one bucket per 1 x 1 degree square
  const names = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
  const countries = {};
  let code = '';
  let region = '';
  for (const line of text.split('\n')) {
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
  joinCityAreas(list, grid);
  return { list, grid };
}

// The town list has parts of big cities as towns of their own, such as Kukatpalli in Hyderabad.
// Anything much smaller, close by and in the same state belongs to the city.
function joinCityAreas(list, grid) {
  const cities = list.filter((p) => p.population >= 500000).sort((a, b) => b.population - a.population);
  for (const city of cities) {
    if (city.city) continue;
    const km = 12.5 * (city.population / 1e6) ** 0.4; // 21 km for Hyderabad, 9 km for a city of half a million
    for (const p of near(grid, city.lat, city.lng, km)) {
      if (p !== city && !p.city && p.population < city.population / 2 && p.region === city.region && p.countryCode === city.countryCode) {
        Object.defineProperty(p, 'city', { value: city });
      }
    }
  }
}

/** Places within `km` (60 at most), each as it is in the list. */
function* near(grid, lat, lng, km) {
  const wide = Math.min(8, Math.ceil(0.6 / Math.max(0.08, Math.cos((lat * Math.PI) / 180))));
  for (let y = Math.floor(lat) - 1; y <= Math.floor(lat) + 1; y++) {
    for (let dx = -wide; dx <= wide; dx++) {
      const x = ((((Math.floor(lng) + dx + 180) % 360) + 360) % 360) - 180;
      for (const p of grid.get(`${y},${x}`) || []) {
        if (Math.abs(p.lat - lat) > 0.55) continue; // over 60 km, no need to measure
        if (distanceKm(p, { lat, lng }) <= km) yield p;
      }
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
    .then(parsePlaces)
    .catch((e) => {
      loading = null; // let the next call try again
      throw e;
    });
  return loading;
}

/** @returns {Promise<Place[]>} best matches first, [] when nothing matches */
export async function searchPlaces(query, limit = 6) {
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
  const more = rest.filter(Boolean);
  const found = [];
  for (const p of places.list) {
    let score;
    if (p.key === alias) score = 4;
    else if (p.key === first) score = 3;
    else if (p.key.startsWith(first)) score = 1;
    else if (first.length > 2 && p.key.includes(` ${first}`)) score = 0;
    else continue;
    if (!more.every((m) => plain(p.region).startsWith(m) || plain(p.country).startsWith(m))) continue;
    found.push([score + Math.log10(p.population), p]);
  }
  return found.sort((a, b) => b[0] - a[0]).slice(0, limit).map((f) => f[1]);
}

// A big city "owns" more ground than a village, so a spot in its suburbs gets the city's name.
const reach = (p) => 3 * (p.population / 10000) ** 0.35;

/** The town at a spot. Parts of a big city count as the city, unless `areas` is true. */
export function townAt(places, lat, lng, { areas = false } = {}) {
  let best = null;
  let bestScore = Infinity;
  for (const p of near(places.grid, lat, lng, 60)) {
    const score = distanceKm(p, { lat, lng }) / reach(p);
    if (score < bestScore) [best, bestScore] = [p, score];
  }
  if (best?.city && !areas) best = best.city;
  return best && { ...best, distanceKm: distanceKm(best, { lat, lng }) };
}
