// Finds the places in a history that must not be shown exactly, because videos are shared in public:
// home, work, and anywhere else someone lives, sleeps or keeps going back to.
// Google often leaves "home" and "work" out, so how long and how often someone stays counts too.

import { distanceKm } from './places.js';

const HOUR = 3600000;
const DAY = 24 * HOUR;
const STEP = 0.02; // degrees, about 2 km

/** This long in one place could be a night, or a day at work. */
export const LONG_STAY = 5 * HOUR;
const NAMED_KM = 0.5; // a place Google knows by name, such as a park, says little about a home further away

// Finds things close to a spot without looking at all of them.
class Grid {
  squares = new Map();
  add(item) {
    const key = `${Math.floor(item.lat / STEP)},${Math.floor(item.lng / STEP)}`;
    this.squares.has(key) ? this.squares.get(key).push(item) : this.squares.set(key, [item]);
  }
  *near(spot, km) {
    const y = Math.floor(spot.lat / STEP);
    const x = Math.floor(spot.lng / STEP);
    const high = Math.ceil(km / (111 * STEP));
    const wide = Math.min(20, Math.ceil(km / (111 * STEP * Math.max(0.05, Math.cos((spot.lat * Math.PI) / 180)))));
    for (let dy = -high; dy <= high; dy++) {
      for (let dx = -wide; dx <= wide; dx++) {
        for (const item of this.squares.get(`${y + dy},${x + dx}`) || []) {
          const away = distanceKm(item, spot);
          if (away <= km) yield [item, away];
        }
      }
    }
  }
}

/**
 * Sets `hide` on every visit that is at or near a private place. It is the position of that place,
 * so all visits around one home are later shown at one spot, and can't be used to work out where it is.
 * Other visits without a name get `at`, one position for each place.
 * @param {{ lat, lng }[]} known  the homes and workplaces that Google has labelled
 */
export function markPrivate(visits, known) {
  // Every place someone stayed at, with all its visits.
  const spots = [];
  const spotGrid = new Grid();
  const placeOf = new Map();
  for (const v of visits) {
    let spot = null;
    let least = Infinity;
    for (const [s, away] of spotGrid.near(v, 0.2)) if (away < least) [spot, least] = [s, away];
    if (!spot) {
      spot = { lat: v.lat, lng: v.lng, time: 0, longest: 0, noName: false, days: new Set(), longDays: new Set() };
      spots.push(spot);
      spotGrid.add(spot);
    }
    if (!v.name) placeOf.set(v, (spot.at ??= { lat: spot.lat, lng: spot.lng }));
    const stay = v.end - v.start;
    const day = Math.floor(v.start / DAY);
    spot.time += stay;
    if (!v.name) {
      spot.noName = true;
      spot.longest = Math.max(spot.longest, stay);
    }
    if (stay >= 2 * HOUR) spot.days.add(day);
    if (stay >= 3 * HOUR) spot.longDays.add(day);
  }

  const hidden = []; // the most important first
  const hiddenGrid = new Grid();
  const hide = ({ lat, lng }, km) => {
    for (const [h] of hiddenGrid.near({ lat, lng }, 0.3)) if (h.km >= km) return;
    const point = { lat, lng, km, order: hidden.length };
    hidden.push(point);
    hiddenGrid.add(point);
  };
  for (const p of known) hide(p, 2);
  // Someone who spends more than a week in a place probably lives or works there.
  const lived = (s) => s.time > 7 * DAY && s.longDays.size >= 3;
  for (const s of spots.filter(lived).sort((a, b) => b.time - a.time)) hide(s, 2);
  for (const s of spots) {
    if (s.noName ? s.longest >= LONG_STAY || s.days.size >= 2 : s.longDays.size >= 5) hide(s, NAMED_KM);
  }

  for (const v of visits) {
    let best = null;
    for (const [h, away] of hiddenGrid.near(v, 2)) {
      if (away <= (v.name ? Math.min(h.km, NAMED_KM) : h.km) && (!best || h.order < best.order)) best = h;
    }
    if (best) v.hide = { lat: best.lat, lng: best.lng };
    // One position for every visit to the same place, so that it is always hidden the same way.
    else if (!v.name) v.at = placeOf.get(v);
  }
}

/** Where to show a private place: the middle of its town or area, or a spot 500 m to 3 km away. */
export function hiddenSpot(place, town, wide) {
  if (town && (wide || distanceKm(place, town) < 5)) return { lat: town.lat, lng: town.lng };
  const round = (n) => +(Math.round(n / STEP) * STEP).toFixed(2);
  const spot = { lat: round(place.lat), lng: round(place.lng) };
  // Rounding can land right on the real place. Then take the next step, on the town's side.
  if (distanceKm(spot, place) < 0.5) {
    const up = town ? town.lat > spot.lat : spot.lat < 0;
    spot.lat = +(spot.lat + (up ? STEP : -STEP)).toFixed(2);
  }
  return spot;
}

const FINE = 0.01; // degrees, about 1 km

/**
 * Hides the places of a trip inside one town, where the middle of the town would make them all one.
 * Every place gets a spot of its own, about 300 m to 2 km away, so the trip keeps its shape.
 * @param {{ lat, lng, town, strong, all }[]} list  strong: home, work, and where people sleep,
 *   all: every place without a name that was joined into this one
 * @returns {{ lat, lng }[]} in the same order. The same place always gets the same spot
 */
export function hideNearby(list) {
  const done = []; // { place, spot }
  const answer = new Map();
  const places = list.flatMap((p) => p.all);
  for (const p of [...list].sort((a, b) => !!b.strong - !!a.strong)) {
    let spot = done.find((d) => distanceKm(d.place, p) < 0.2)?.spot;
    if (!spot && p.strong) {
      spot = hiddenSpot(p, p.town, false);
      if (done.some((d) => distanceKm(d.spot, spot) < 0.3) || p.all.some((o) => distanceKm(o, spot) < 0.3)) spot = null;
    }
    spot ||= freeSpot(p, done, places);
    done.push({ place: p, spot });
    answer.set(p, spot);
  }
  return list.map((p) => answer.get(p));
}

// The closest crossing of a grid that is not at a private place, and not taken yet. After years in one
// city there are private places everywhere, so further out only the place itself counts.
function freeSpot(p, done, places) {
  const step = FINE / Math.max(0.1, Math.cos((Math.round(p.lat) * Math.PI) / 180)); // about 1 km from east to west too
  const [y, x] = [Math.round(p.lat / FINE), Math.round(p.lng / step)];
  const least = p.strong ? 0.5 : 0.3;
  for (let ring = 2; ; ring++) {
    let best = null;
    let bestCost = Infinity;
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        const spot = { lat: +((y + dy) * FINE).toFixed(4), lng: +((x + dx) * step).toFixed(4) };
        const away = distanceKm(spot, p);
        if (away < least || done.some((d) => distanceKm(d.spot, spot) < 0.3) || (ring < 5 && places.some((o) => distanceKm(o, spot) < 0.3))) continue;
        // A little towards the town, which keeps most spots near a coast on land.
        const cost = away + (p.town ? 0.3 * distanceKm(spot, p.town) : 0);
        if (cost < bestCost) [best, bestCost] = [spot, cost];
      }
    }
    if (best) return best;
  }
}
