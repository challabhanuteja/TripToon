// The last picture of a year recap: a card with the numbers of the year and a traveller type.
// Everything on it is counted from the trips in the film, so it changes when someone removes a trip
// or changes a vehicle. It never says anything about home: no name, no distance from it.
import { clamp, kmCount, kmText, smooth } from './geo.js';
import { byTheSea } from './sea.js';
import { VEHICLES } from './vehicle-list.js';

const DAY = 24 * 3600000, ROAD = ['car', 'bike', 'auto', 'bus'];
/** Seconds until nothing on the card moves any more. */
export const CARD_CALM = 1.8;

/** Counts the year. film needs trip, legs ({ vehicle, km }) and distance. sea: is this place by the sea? */
export function yearStats({ trip, legs, distance }, sea = byTheSea) {
  const { chapters } = trip.recap, marked = trip.stops.some(s => s.home);
  // In a recap made before homes were marked, a place without a trip could be home, so it doesn't count.
  const away = trip.stops.filter(s => (marked ? !s.home : s.chapter)), places = new Map();
  // Two sights in one town are one place. Places added by hand only have a name.
  for (const s of [...away].sort((a, b) => !a.town - !b.town)) {
    const key = s.town || [...places.keys()].find(k => k.split('|')[0] === s.name) || s.name;
    places.set(key, places.get(key) || sea(s) === true);
  }
  const coast = [...places.values()].filter(Boolean).length, shown = places.size, codes = new Set(away.map(s => s.town?.split('|')[2]));
  for (const c of chapters) for (const key of c.more || []) { places.set(key, places.get(key) || false); codes.add(key.split('|')[2]); }
  const rides = {}, far = {};
  for (const l of legs) { rides[l.vehicle] = (rides[l.vehicle] || 0) + 1; far[l.vehicle] = (far[l.vehicle] || 0) + l.km; }
  const [top] = Object.keys(rides).sort((a, b) => rides[b] - rides[a] || far[b] - far[a]);
  return {
    trips: chapters.length, places: places.size, km: distance, top, share: rides[top] / legs.length, kinds: Object.keys(rides).length,
    countries: codes.has(undefined) ? 0 : codes.size,          // 0: not known for every place, so nothing is said
    coast, shown, road: ROAD.reduce((sum, v) => sum + (far[v] || 0), 0),
    short: chapters.filter(c => (Date.parse(c.to) - Date.parse(c.from)) / DAY < 3).length,
  };
}

const BY_VEHICLE = {
  auto: ['Auto Legend', 'Mostly by auto'], bicycle: ['Pedal Pro', 'Mostly by bicycle'], walk: ['Happy Walker', 'Mostly on foot'], bike: ['Two-Wheel Star', 'Mostly by motorbike'],
  train: ['Rail Rover', 'Mostly by train'], bus: ['Bus Champion', 'Mostly by bus'], plane: ['Cloud Hopper', 'Mostly by plane'], boat: ['Wave Rider', 'Mostly by boat'],
};
/** The first rule that fits gives the type, so the same trips always give the same one. */
export function travellerType(s) {
  const [name, why] = s.countries >= 4 ? ['Globe Trotter', `${s.countries} countries in one year`]
    : s.coast >= 3 && s.coast * 2 >= s.shown ? ['Coast Hopper', `${s.coast} places by the sea`]
    : s.kinds >= 4 && s.share < 0.4 ? ['All-Rounder', `${s.kinds} ways to travel`]
    : BY_VEHICLE[s.top] && s.share >= 0.4 ? [BY_VEHICLE[s.top][0], s.share > 0.5 ? BY_VEHICLE[s.top][1] : BY_VEHICLE[s.top][1].replace('Mostly', 'Often')]
    : s.road >= 5000 ? ['Highway Hero', `${kmText(s.road)} km by road`]
    : s.trips >= 6 && s.short * 3 >= s.trips * 2 ? ['Weekend Wanderer', `${s.short} short trips`]
    : ['Road Tripper', `${kmText(s.road)} km by road`];
  return (s.road < 1 || s.road * 2 < s.km) && s.kinds > 1 && name === 'Road Tripper' ? { name: 'All-Rounder', why: `${s.kinds} ways to travel` } : { name, why };
}

const pop = t => { t = clamp(t, 0, 1); return t === 0 ? 0 : 1 + 1.9 * (t - 1) ** 3 + 0.9 * (t - 1) ** 2; };
const ROOM = { walk: 1.65, bicycle: 1.55, bike: 1.35, auto: 1.4 };      // tall ones need more space around them
const pictures = new WeakMap();                 // one picture of the vehicle for each size of the film
function picture(stage, kind) {
  const kept = pictures.get(stage);
  if (kept?.kind === kind && kept.px === stage.vehicles.px) return kept.image;
  const image = stage.vehicles.portrait(kind, ROOM[kind] ?? 1.25);
  pictures.set(stage, { kind, px: stage.vehicles.px, image });
  return image;
}

/** Draws the card. t: seconds since it came. The space under it stays free for the "Make your own" line. */
export function drawCard(stage, stats, type, t, k) {
  const c = stage.ctx, { look } = stage, [W, H] = stage.size, tall = H > W, wide = W > H;
  const w = (tall ? 456 : wide ? 820 : 480) * k, h = (tall ? 606 : 338) * k, x = (W - w) / 2, y = tall ? H * 0.195 : H * 0.195, cx = W / 2;
  const come = smooth(t / 0.35), pad = 18 * k, gap = 12 * k;
  const box = (x, y, w, h, r, fill) => { c.fillStyle = fill; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
  c.save();
  c.globalAlpha = come;
  c.translate(0, (1 - come) * 40 * k);
  box(x, y + 6 * k, w, h, 34 * k, look.shade);
  box(x, y, w, h, 34 * k, look.paper);

  // The type, with the vehicle used most.
  const seen = pop((t - 0.3) / 0.45), image = picture(stage, stats.top), side = (tall ? 250 : 176) * k;
  const px = tall ? cx : x + (wide ? 245 : 92) * k, py = y + (tall ? 148 : 84) * k, tx = tall ? cx : px + 88 * k, align = tall ? 'center' : 'left', most = tall ? w - pad * 2 : x + w - pad - tx;
  if (seen > 0) {                                // white vehicles need some sky behind them
    c.fillStyle = look.sky; c.beginPath(); c.arc(px, py, (tall ? 88 : 64) * k * seen, 0, 7); c.fill();
    c.drawImage(image, px - side * seen / 2, py - side * seen / 2, side * seen, side * seen);
  }
  stage.text('My traveller type', tx, y + (tall ? 36 : 40) * k, 21 * k, { weight: 700, align, max: most });
  c.globalAlpha = come * smooth((t - 0.45) / 0.3);
  stage.text(type.name, tx, y + (tall ? 264 : 84) * k, (tall ? 54 : 46) * k, { weight: 800, color: look.route, align, max: most });
  stage.text(type.why, tx, y + (tall ? 306 : 122) * k, 22 * k, { weight: 700, align, max: most });
  c.globalAlpha = come;

  // The numbers count up together.
  const up = 1 - (1 - clamp((t - 0.35) / 1.2, 0, 1)) ** 3, n = v => Math.round(v * up).toLocaleString('en-IN'), some = (v, one, many) => [n(v), v === 1 ? one : many];
  const first = [some(stats.trips, 'trip', 'trips'), some(stats.places, 'place', 'places'), ...(stats.countries > 1 ? [some(stats.countries, 'country', 'countries')] : [])];
  const second = [[kmCount(stats.km * up, stats.km), 'km'], [VEHICLES.find(v => v.id === stats.top).label, 'most used']];
  const rows = wide ? [[...first, ...second]] : [first, second], top = y + (tall ? 340 : 162) * k, high = (y + h - pad - top - gap * (rows.length - 1)) / rows.length;
  rows.forEach((row, r) => {
    const cell = (w - pad * 2 - gap * (row.length - 1)) / row.length, cy = top + r * (high + gap), big = Math.min(high * 0.42, 50 * k);
    row.forEach(([value, label], i) => {
      const left = x + pad + i * (cell + gap), last = label === 'most used';
      box(left, cy, cell, high, 20 * k, last ? look.yellow : look.wash);
      const color = last ? look.onYellow : look.ink;
      stage.text(value, left + cell / 2, cy + high * 0.4, big, { weight: 800, color, max: cell - 30 * k });
      stage.text(label, left + cell / 2, cy + high * 0.76, Math.min(21 * k, high * 0.24), { weight: 700, color, max: cell - 16 * k });
    });
  });
  c.restore();
}
