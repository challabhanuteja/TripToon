// Turns a history from timeline-read.js into trips that make a good short video.

import { distanceKm, townAt } from './places.js';
import { hiddenSpot, hideNearby, LONG_STAY } from './timeline-privacy.js';
import { guessVehicle, joinTrips } from './trip.js';

const HOUR = 3600000;
const DAY = 24 * HOUR;

/** How many stops to aim for, and how close two places must be to count as one. */
export const SIZES = {
  few: { max: 6, share: 0.04, cap: 25 },
  normal: { max: 10, share: 0.02, cap: 10 },
  many: { max: 15, share: 0.005, cap: 2 },
};

// ---- Dates -------------------------------------------------------------------------------

// Minutes from UTC at a visit. Old files leave it out: use this device's time zone if the
// place is roughly in it, and otherwise work it out from the longitude.
export function offsetAt(v) {
  if (v.offset != null) return v.offset;
  const sun = Math.round(v.lng / 15) * 60;
  const here = -new Date(v.start).getTimezoneOffset();
  return Math.abs(here - sun) <= 150 ? here : sun;
}

const dayOf = (v, t) => new Date(t + offsetAt(v) * 60000).toISOString().slice(0, 10);
export const startDay = (v) => dayOf(v, v.start);
export const endDay = (v) => dayOf(v, v.end);

function iso(v, t) {
  if (v.offset == null) return new Date(t).toISOString().replace('.000Z', 'Z');
  const o = Math.abs(v.offset);
  const two = (n) => String(n).padStart(2, '0');
  return new Date(t + v.offset * 60000).toISOString().slice(0, 19) + (v.offset < 0 ? '-' : '+') + two(Math.floor(o / 60)) + ':' + two(o % 60);
}

/** First and last day in the file, as YYYY-MM-DD. */
export function dateRange(history) {
  let last = history.visits[0];
  for (const v of history.visits) if (v.end > last.end) last = v;
  return { from: startDay(history.visits[0]), to: endDay(last) };
}

// ---- Finding trips -----------------------------------------------------------------------

const dwell = (v) => v.end - v.start;

// Where someone lives can change over the years, so look at each quarter on its own.
// `sure` on the answer is false when the file never shows a real home, only a longest stay.
export function homeFinder(visits) {
  const quarters = new Map();
  const quarterOf = (v) => {
    const d = new Date(v.start);
    return d.getUTCFullYear() * 4 + Math.floor(d.getUTCMonth() / 3);
  };
  for (const v of visits) {
    const q = quarters.get(quarterOf(v)) || new Map();
    quarters.set(quarterOf(v), q);
    const key = `${Math.round(v.lat * 5)},${Math.round(v.lng * 5)}`;
    const cell = q.get(key) || { time: 0, home: 0, best: v };
    cell.time += dwell(v);
    if (v.kind === 'home') cell.home += dwell(v);
    if (dwell(v) > dwell(cell.best)) cell.best = v;
    q.set(key, cell);
  }
  const homes = new Map();
  let longest = null;
  for (const [q, cells] of quarters) {
    const top = [...cells.values()].sort((a, b) => b.home - a.home || b.time - a.time)[0];
    if (!longest || top.time > longest.time) longest = top;
    // A week or less in one place could be a holiday, so don't call it home.
    if (top.home || top.time > 7 * DAY) homes.set(q, top.best);
  }
  return Object.assign((v) => homes.get(quarterOf(v)) || longest.best, { sure: homes.size > 0 });
}

/**
 * Finds journeys away from home (more than 60 km away, for 6 hours or more), newest first.
 * A file of two weeks or less counts as one trip.
 * @returns {{ name, from, to, days }[]}
 */
export function suggestTrips(history, places) {
  const { visits } = history;
  const homeOf = homeFinder(visits);
  const all = dateRange(history);
  const countDays = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY) + 1;
  if (countDays(all.from, all.to) <= 14) {
    const away = visits.filter((v) => v.kind !== 'home');
    return [{ name: nameTrip(away.length ? away : visits, places, homeOf(visits[0])), ...all, days: countDays(all.from, all.to) }];
  }
  const trips = [];
  let run = [];
  let before = null;
  const close = (after) => {
    if (run.length && run.at(-1).end - run[0].start >= 6 * HOUR) {
      const near = (home, t) => home && Math.abs(home - t) < 2 * DAY;
      const from = before && near(before.end, run[0].start) ? endDay(before) : startDay(run[0]);
      const to = after && near(after.start, run.at(-1).end) ? startDay(after) : endDay(run.at(-1));
      trips.push({ name: nameTrip(run, places, homeOf(run[0])), from, to, days: countDays(from, to) });
    }
    run = [];
  };
  for (const v of visits) {
    if (distanceKm(v, homeOf(v)) > 60) run.push(v);
    else {
      close(v);
      before = v;
    }
  }
  close(null);
  return trips.reverse();
}

// "Hampi" for one town, "Goa" for several in one region, "Japan" for several regions
// abroad, and otherwise the two main towns: "Agra and Jaipur".
export function nameTrip(visits, places, home) {
  const towns = new Map(); // in the order they were visited
  for (const v of visits) {
    const town = townAt(places, v.lat, v.lng);
    if (!town) continue;
    const key = `${town.name},${town.region}`;
    if (!towns.has(key)) towns.set(key, { town, time: 0 });
    towns.get(key).time += dwell(v);
  }
  const all = [...towns.values()];
  if (!all.length) return 'My trip';
  const most = Math.max(...all.map((t) => t.time));
  const main = all.filter((t) => t.time >= most * 0.2);
  const { name, region, country } = main[0].town;
  if (main.length === 1) return name;
  if (region && main.every((t) => t.town.region === region && t.town.country === country)) return region;
  if (main.every((t) => t.town.country === country) && country !== (home && townAt(places, home.lat, home.lng)?.country)) return country;
  const two = [...main].sort((a, b) => b.time - a.time).slice(0, 2);
  return main.filter((t) => two.includes(t)).map((t) => t.town.name).join(' and ');
}

// ---- Building one trip -------------------------------------------------------------------

const makeGroup = (v) => ({ visits: [v], main: v, lat: v.lat, lng: v.lng, start: v.start, end: v.end, time: dwell(v) });
const copyGroup = (g) => ({ ...g, visits: g.visits.slice() });

/** Adds group `g` to the end of group `into`. The longest stay decides where the group is. */
function grow(into, g) {
  for (const v of g.visits) into.visits.push(v);
  if (dwell(g.main) > dwell(into.main)) [into.main, into.lat, into.lng] = [g.main, g.lat, g.lng];
  into.end = Math.max(into.end, g.end);
  into.time += g.time;
}

/** Joins neighbours when `same(a, b)` says so. The groups passed in are not changed. */
function joinIf(groups, same) {
  const out = [];
  for (const g of groups) {
    const last = out.at(-1);
    if (last && same(last, g)) grow(last, g);
    else out.push(copyGroup(g));
  }
  return out;
}
const join = (groups, km) => joinIf(groups, (a, b) => distanceKm(a, b) < km);

/** The moves around some days, in the order of their middle, so that travel() can find them quickly. */
function sortMoves(moves, from, to) {
  return moves
    .filter((m) => m.end >= from && m.start <= to)
    .map((m) => ({ ...m, middle: (m.start + m.end) / 2 }))
    .sort((a, b) => a.middle - b.middle);
}

function travel(a, b, moves) {
  const totals = {};
  const hours = Math.max(0, b.start - a.end) / HOUR;
  let low = 0;
  for (let high = moves.length; low < high; ) {
    const half = (low + high) >> 1;
    if (moves[half].middle < a.end) low = half + 1;
    else high = half;
  }
  for (let i = low; i < moves.length && moves[i].middle <= b.start; i++) {
    const m = moves[i];
    const km = m.meters / 1000 || (m.from && m.to ? distanceKm(m.from, m.to) : 0);
    const vehicle = m.vehicle || guessVehicle(m.from || a, m.to || b, (m.end - m.start) / HOUR);
    totals[vehicle] = (totals[vehicle] || 0) + km;
  }
  const best = Object.entries(totals).sort((x, y) => y[1] - x[1])[0];
  const km = distanceKm(a, b);
  // Trust the file, unless it only explains a small part of the way.
  return best && best[1] >= km * 0.3 ? best[0] : guessVehicle(a, b, hours);
}

/** An airport is part of the flight, not a stop, when the real stop is close by. */
function foldAirports(groups, moves) {
  return groups.filter((g, i) => {
    const [a, b] = [groups[i - 1], groups[i + 1]];
    if (!a || !b || g.time > 5 * HOUR) return true;
    const flewIn = travel(a, g, moves) === 'plane';
    const flewOut = travel(g, b, moves) === 'plane';
    return flewIn === flewOut || distanceKm(g, flewIn ? b : a) >= 70;
  });
}

// Short stops (tea, fuel) are left out. The bigger the trip, the longer a stop has to be.
const minStay = (km, wide) => Math.max(km <= 1 ? 5 : km <= 10 ? 20 : km <= 25 ? 45 : 90, wide > 50 ? 30 : 0) * 60000;

/**
 * Builds a trip from the days `from` to `to` (YYYY-MM-DD, both included).
 * @param {'few'|'normal'|'many'} size
 * @param {boolean} keepShort  keep short stops too, for photos: nobody takes one without a reason
 * @param {number} most  at most this many stops, instead of the size's own limit
 * @returns {{ trip, namesMissing: boolean }} namesMissing: the file had no place names, so towns were used
 */
export function buildTrip(history, places, { from, to, size = 'normal', title, most, keepShort = false } = {}) {
  const all = dateRange(history);
  from ||= all.from;
  to ||= all.to;
  // Cut long stays to the chosen days, so weeks at home don't count.
  const inside = [];
  for (const v of history.visits) {
    if (endDay(v) < from || startDay(v) > to) continue;
    const dayStart = Date.parse(from) - offsetAt(v) * 60000;
    const dayEnd = Date.parse(to) + DAY - offsetAt(v) * 60000;
    inside.push({ ...v, start: Math.max(v.start, dayStart), end: Math.min(v.end, dayEnd), cutStart: v.start < dayStart, cutEnd: v.end > dayEnd });
  }
  const name = title || 'My trip';
  if (!inside.length) return { trip: { title: name, stops: [], legs: [] }, namesMissing: false };

  const { share, cap } = SIZES[size];
  const max = most ?? SIZES[size].max;
  const wide = inside.reduce((most, v) => Math.max(most, distanceKm(inside[0], v)), 0);
  const lastEnd = inside.reduce((end, v) => Math.max(end, v.end), 0);
  const moves = sortMoves(history.moves, inside[0].start - DAY, lastEnd + DAY);
  // On a longer trip, places we can only name by their town are one stop per town.
  const townOf = new Map();
  const label = (g, km) => {
    const v = g.main;
    const isPrivate = !!v.hide || v.kind === 'home' || v.kind === 'work';
    if (!townOf.has(v)) townOf.set(v, townAt(places, v.lat, v.lng, { areas: wide <= 30 })); // on a day out in one city, its areas are the places
    return { town: townOf.get(v), isPrivate, own: !isPrivate && km < 3 ? v.name : null };
  };
  const tidy = (list, km) =>
    joinIf(join(list, km), (g, h) => {
      const [a, b] = [label(g, km), label(h, km)];
      return wide > 30 && a.town && !a.own && !b.own && b.town?.name === a.town.name && b.town.region === a.town.region;
    });
  const single = foldAirports(join(inside.map(makeGroup), 0.2), moves);
  const startKm = Math.max(0.3, Math.min(cap, wide * share));
  let km = startKm;
  let groups;
  for (;;) {
    const before = groups;
    groups = tidy(single, km);
    const stay = keepShort ? 0 : minStay(km, wide);
    const kept = tidy(groups.filter((g, i) => i === 0 || i === groups.length - 1 || g.time >= stay), km);
    if (kept.length >= 2 || km <= 0.3) groups = kept;
    // Too far: the route is nearly gone, so go back one step.
    if (before && groups.length < 4) {
      groups = before;
      break;
    }
    // Stop before places so far apart join that hardly any route is left.
    if (groups.length <= max || km * 1.6 > Math.max(0.3, wide / 3)) break;
    km *= 1.6;
  }
  if (groups.length > max) {
    // Still too many: keep both ends and the longest stays, each area once.
    km = startKm;
    groups = tidy(single, km);
    const apart = Math.max(km, wide * 0.05);
    const last = groups.length - 1;
    const keep = [groups[0], groups[last]];
    for (const g of groups.slice(1, last).sort((a, b) => b.time - a.time)) {
      if (keep.length === max) break;
      if (keep.every((k) => distanceKm(k, g) >= apart)) keep.push(g);
    }
    groups = tidy(groups.filter((g) => keep.includes(g)), km);
  }

  let namesMissing = false;
  const labels = groups.map((g, i) => {
    const v = g.main;
    const l = label(g, km);
    // Most trips start and end at home or where people sleep, whatever the file says.
    return (i === 0 || i === groups.length - 1) && (!v.name || dwell(v) >= LONG_STAY) ? { ...l, isPrivate: true, own: null } : l;
  });
  // These videos are shared in public, so never show the real address. A place without a name
  // could be a friend's house. On a longer trip, the middle of its town looks the same.
  const hidden = groups.flatMap((g, i) => {
    const v = g.main;
    const { town, isPrivate } = labels[i];
    if (!isPrivate && v.name) return [];
    const { lat, lng } = v.hide || v.at || v;
    const all = new Map(); // each place once
    for (const o of g.visits) if (!o.name) all.set(`${o.lat.toFixed(3)},${o.lng.toFixed(3)}`, o);
    return [{ i, lat, lng, town, strong: isPrivate, all: [...all.values()] }];
  });
  const spots = new Map(wide > 30 ? hidden.map((p) => [p.i, hiddenSpot(p, p.town, true)]) : hideNearby(hidden).map((s, n) => [hidden[n].i, s]));
  const stops = groups.map((g, i) => {
    const v = g.main;
    const { town, isPrivate, own } = labels[i];
    if (!v.kind && !v.name) namesMissing = true;
    const shown = own || town?.name || (v.kind === 'home' ? 'Home' : !isPrivate && v.name) || `Stop ${i + 1}`;
    const stop = { id: `t${i + 1}`, name: shown, lat: +v.lat.toFixed(5), lng: +v.lng.toFixed(5), ...spots.get(i) };
    if (!own && town) stop.isTown = true;
    // Photos taken here (photo-read.js), but none from home.
    const shots = g.visits.flatMap((o) => (o.kind === 'home' ? [] : o.shots || []));
    if (shots.length) stop.shots = shots;
    const lastVisit = g.visits.at(-1);
    if (!g.visits[0].cutStart) stop.arrive = iso(g.visits[0], g.start);
    if (!lastVisit.cutEnd) stop.depart = iso(lastVisit, g.end);
    return stop;
  });
  // Different places in one town: "Agra", "Agra 2". Coming back to the same place keeps its name.
  const seen = new Map();
  for (const s of stops) {
    const twins = seen.get(s.name) || [];
    let n = twins.findIndex((t) => distanceKm(t, s) < Math.max(1, km));
    if (n < 0) n = twins.push(s) - 1;
    seen.set(s.name, twins);
    if (n > 0 && !(wide > 30 && s.isTown)) s.name += ` ${n + 1}`;
    delete s.isTown;
  }
  const legs = groups.slice(1).map((g, i) => ({ from: stops[i].id, to: stops[i + 1].id, vehicle: travel(groups[i], g, moves) }));
  return { trip: { title: name, stops, legs }, namesMissing };
}

/** Stops to share out when several trips go in one video. */
export const TOTALS = { few: 10, normal: 15, many: 20 };

/** Puts date ranges in order. Ranges that touch become one: { from, to, names }. */
export function mergeRanges(ranges) {
  const merged = [];
  for (const r of [...ranges].sort((a, b) => (a.from < b.from ? -1 : 1))) {
    const last = merged.at(-1);
    if (last && r.from <= last.to) {
      if (r.to > last.to) last.to = r.to;
      if (r.name && !last.names.includes(r.name)) last.names.push(r.name);
    } else merged.push({ from: r.from, to: r.to, names: r.name ? [r.name] : [] });
  }
  return merged;
}

/**
 * Builds one trip out of several date ranges, in date order. Ranges that touch are treated as one.
 * @param {{ from, to, name? }[]} ranges
 * @returns {{ trip, namesMissing: boolean, from, to, count }} count: how many trips went in
 */
export function buildTrips(history, places, ranges, { size = 'normal', keepShort } = {}) {
  const merged = mergeRanges(ranges);
  const many = merged.length > 1;
  // Each trip needs 3: home, somewhere, home. The homes in between are shared.
  const most = many ? Math.max(3, Math.min(SIZES[size].max, Math.floor(TOTALS[size] / merged.length) + 1)) : undefined;
  const built = merged.map((r) => buildTrip(history, places, { ...r, size, most, keepShort })).filter((b) => b.trip.stops.length);
  const names = [...new Set(merged.flatMap((r) => r.names))];
  const title = !names.length || names.length > 3 ? 'My trips' : names.length < 3 && !names.some((n) => n.includes(' and ')) ? names.join(' and ') : names.join(', ');
  return {
    trip: joinTrips(built.map((b) => b.trip), many ? title : names.join(', ') || 'My trip'),
    namesMissing: built.some((b) => b.namesMissing),
    from: merged[0]?.from, to: merged.at(-1)?.to, count: built.length,
  };
}
