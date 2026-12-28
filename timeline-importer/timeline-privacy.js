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
 * @param {{ lat, lng }[]} known  the homes and workplaces that Google has labelled
 */
export function markPrivate(visits, known) {
  // Every place someone stayed at, with all its visits.
  const spots = [];
  const spotGrid = new Grid();
  for (const v of visits) {
    let spot = null;
    let least = Infinity;
    for (const [s, away] of spotGrid.near(v, 0.2)) if (away < least) [spot, least] = [s, away];
    if (!spot) {
      spot = { lat: v.lat, lng: v.lng, time: 0, longest: 0, noName: false, days: new Set(), longDays: new Set() };
      spots.push(spot);
      spotGrid.add(spot);
    }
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
