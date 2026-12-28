// Turns a year of trips into one trip with a chapter for each, for a one minute film.
//
// { title, stops, legs, recap: { year, chapters: [{ id, name, from, to, quick?, more? }] } }
// stop.chapter is the id of its chapter. Stops at home have none, and say home: true.
// stop.town is "name|region|country", so the year card can count places and countries.
// chapter.more lists towns of that trip that did not fit in the film, written the same way.

import { distanceKm, townAt } from './places.js';
import { joinTrips, mergeStop } from './trip.js';
import { buildTrip, endDay, homeFinder, mergeRanges, startDay } from './timeline-trip.js';

const DAY = 24 * 3600000;
const LEGS = 45; // what fits in a minute
const BIG = 20; // more trips than this, and the smaller ones get a quick chapter
const HOME_KM = 15;
const AWAY_KM = 60; // the same as for a trip
const STAY = 5 * 3600000; // shorter stops could be a change of planes

/** Years that have trips, newest first. A trip over New Year counts for both. */
export function yearsOf(trips) {
  const years = new Set();
  for (const t of trips) for (let y = +t.from.slice(0, 4); y <= +t.to.slice(0, 4); y++) years.add(y);
  return [...years].sort((a, b) => b - a);
}

/** The year to show first. In January and February people look back at the year before. */
export function defaultYear(trips, today = new Date()) {
  const year = today.getFullYear() - (today.getMonth() < 2 ? 1 : 0);
  const years = yearsOf(trips);
  return years.includes(year) || !years.length ? year : years[0];
}

/** The trips of one year in date order. Days outside the year are cut off. */
export function tripsInYear(trips, year) {
  const [first, last] = [`${year}-01-01`, `${year}-12-31`];
  return trips
    .filter((t) => t.from <= last && t.to >= first)
    .map((t) => {
      const from = t.from < first ? first : t.from;
      const to = t.to > last ? last : t.to;
      return { ...t, from, to, days: countDays(from, to) };
    })
    .sort((a, b) => (a.from === b.from ? 0 : a.from < b.from ? -1 : 1));
}

const countDays = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;

// Only the days of one trip, so that 60 trips don't each read years of history.
function cut({ visits, moves }, { from, to }) {
  const start = Date.parse(from) - DAY;
  const end = Date.parse(to) + 2 * DAY;
  const near = (x) => x.end >= start && x.start <= end;
  return { visits: visits.filter((v) => near(v) && endDay(v) >= from && startDay(v) <= to), moves: moves.filter(near) };
}

const chapterName = (names) =>
  names.length > 3 ? `${names.slice(0, 2).join(', ')} and more` : names.join(names.length > 2 || names.some((n) => n.includes(' and ')) ? ', ' : ' and ') || 'My trip';

/**
 * Builds one trip out of the chosen trips of a year. Trips on touching days become one chapter.
 * @param {{ from, to, name? }[]} ranges
 * @returns {{ trip, namesMissing: boolean, from, to, count }} count: how many chapters there are
 */
export function buildRecap(history, places, ranges, { year }) {
  const homeOf = homeFinder(history.visits);
  const parts = mergeRanges(tripsInYear(ranges, year)).map((r) => {
    const days = cut(history, r);
    const home = homeOf.sure ? homeOf({ start: Date.parse(r.from) }) : null;
    const far = Math.round(Math.max(0, ...days.visits.map((v) => distanceKm(home || days.visits[0], v))));
    return { ...r, days, home, far };
  });
  const most = Math.max(3, Math.min(8, Math.floor(LEGS / Math.min(BIG, parts.length)) + 1));
  const longest = [...parts].sort((a, b) => b.far - a.far || countDays(b.from, b.to) - countDays(a.from, a.to));
  const big = new Set(longest.slice(0, BIG));

  let namesMissing = false;
  const chapters = [];
  const built = [];
  for (const p of parts) {
    if (!p.days.visits.length) continue;
    const quick = !big.has(p);
    const one = buildTrip(p.days, places, { from: p.from, to: p.to, most: quick ? 3 : most });
    const id = `c${chapters.length + 1}`;
    const isHome = homeTest(places, p.home);
    const trip = markStops(one.trip, places, isHome, id);
    if (trip.stops.length < 2 || !trip.stops.some((s) => s.chapter)) continue;
    built.push(trip);
    const more = leftOut(p, trip, places, isHome);
    chapters.push({ id, name: chapterName(p.names), from: p.from, to: p.to, ...(quick && { quick }), ...(more.length && { more }) });
    namesMissing ||= one.namesMissing;
  }
  const { title, stops, legs } = joinTrips(built, `My ${year}`);
  return {
    trip: { title, stops, legs, recap: { year, chapters } },
    namesMissing, from: chapters[0]?.from, to: chapters.at(-1)?.to, count: chapters.length,
  };
}

const townKey = (t) => t && [t.name, t.region, t.countryCode].join('|');

/** Says whether a spot is in the home town. */
function homeTest(places, home) {
  const town = home && townAt(places, home.lat, home.lng);
  const test = (s) => {
    if (!home) return false;
    if (distanceKm(home, s) < HOME_KM) return true;
    const t = town && townAt(places, s.lat, s.lng);
    return !!t && t.name === town.name && t.region === town.region;
  };
  return Object.assign(test, { town });
}

/** Towns where someone stayed on this trip, but that the film has no room for. Only names, never a spot. */
function leftOut({ days, home }, trip, places, isHome) {
  const time = new Map();
  for (const v of days.visits) {
    if ((home && distanceKm(home, v) < AWAY_KM) || isHome(v)) continue;
    const key = townKey(townAt(places, v.lat, v.lng));
    if (key) time.set(key, (time.get(key) || 0) + v.end - v.start);
  }
  const shown = new Set(trip.stops.map((s) => s.town));
  return [...time].filter(([key, t]) => t >= STAY && !shown.has(key)).map(([key]) => key);
}

// Gives every stop its chapter, except at home. Home is always shown as the same town, so that
// a trip that starts at the office still begins where the last one ended.
function markStops(trip, places, isHome, chapter) {
  const { town } = isHome;
  const homes = [];
  const stops = trip.stops.map((s) => {
    if (!isHome(s)) {
      const at = townKey(townAt(places, s.lat, s.lng));
      return { ...s, chapter, ...(at && { town: at }) };
    }
    homes.push(s.id);
    return { ...s, home: true, ...(town && { name: town.name, lat: town.lat, lng: town.lng }) };
  });
  const marked = { ...trip, stops };
  return homes.length > 1 ? mergeStop(marked, homes[1], homes[0]) : marked; // two in a row become one
}
