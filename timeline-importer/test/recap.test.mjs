// Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readTimeline } from '../timeline-read.js';
import { suggestTrips } from '../timeline-trip.js';
import { parsePlaces } from '../places.js';
import { buildRecap, defaultYear, tripsInYear, yearsOf } from '../recap.js';

const text = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const places = parsePlaces(text('places.csv'));
const full = await readTimeline(new Blob([text('samples/android-full-year.json')]));
const found = suggestTrips(full, places);
const names = (t) => t.stops.map((s) => s.name);
const HOUR = 3600000;
const DAY = 24 * HOUR;

const wellFormed = ({ trip, count }) => {
  assert.equal(new Set(trip.stops.map((s) => s.id)).size, trip.stops.length);
  assert.equal(trip.legs.length, Math.max(0, trip.stops.length - 1));
  trip.legs.forEach((l, i) => assert.deepEqual([l.from, l.to], [trip.stops[i].id, trip.stops[i + 1].id]));
  const { chapters } = trip.recap;
  assert.equal(count, chapters.length);
  assert.equal(new Set(chapters.map((c) => c.id)).size, chapters.length);
  assert.deepEqual(chapters.map((c) => c.from), chapters.map((c) => c.from).sort());
  // Chapters come one after another, and each has a stop.
  const order = trip.stops.map((s) => s.chapter).filter(Boolean).filter((c, i, all) => c !== all[i - 1]);
  assert.deepEqual(order, chapters.map((c) => c.id));
};

// A made-up history. Each stay is [lat, lng, first day, last day], at home the rest of the time.
const HOME = [12.9352, 77.6245];
function historyOf(stays, first, last, { perDay = 1, tag = 'home' } = {}) {
  const visits = [];
  for (let t = Date.parse(first); t <= Date.parse(last); t += DAY) {
    const day = new Date(t).toISOString().slice(0, 10);
    const away = stays.find((s) => s[2] <= day && day <= s[3]);
    const [lat, lng] = away || HOME;
    const step = (22 * HOUR) / perDay;
    for (let i = 0; i < perDay; i++) {
      const start = t + HOUR + i * step;
      visits.push({ lat: lat + (i % 3) * 0.001, lng, start, end: start + step * 0.9, offset: 0, name: null, kind: away ? null : tag });
    }
  }
  return { visits, moves: [], formats: [] };
}

// 60 trips of two or three days, one every six days. The first ones are the furthest.
function sixtyTrips(perDay) {
  const stays = [];
  for (let i = 0; i < 60; i++) {
    const day = (n) => new Date(Date.parse('2026-01-03') + (i * 6 + n) * DAY).toISOString().slice(0, 10);
    stays.push([13 + (60 - i) * 0.2, 78.9, day(0), day(1 + (i % 2))]);
  }
  return historyOf(stays, '2026-01-01', '2026-12-31', { perDay });
}

test('years with trips, and the year to show first', () => {
  const t = (from, to) => ({ name: 'x', from, to });
  const trips = [t('2025-12-30', '2026-01-02'), t('2023-05-01', '2023-05-04')];
  assert.deepEqual(yearsOf(trips), [2026, 2025, 2023]);
  assert.deepEqual(yearsOf([]), []);
  const both = [t('2026-03-01', '2026-03-03'), t('2027-01-02', '2027-01-04')];
  assert.equal(defaultYear(both, new Date(2026, 11, 28)), 2026);
  assert.equal(defaultYear(both, new Date(2027, 0, 5)), 2026);
  assert.equal(defaultYear(both, new Date(2027, 1, 28)), 2026);
  assert.equal(defaultYear(both, new Date(2027, 2, 1)), 2027);
  assert.equal(defaultYear(both, new Date(2030, 5, 1)), 2027);
  assert.equal(defaultYear([], new Date(2026, 5, 1)), 2026);
});

test('a trip over New Year is cut to the year', () => {
  const trips = [{ name: 'Goa', from: '2025-12-30', to: '2026-01-02', days: 4 }, { name: 'B', from: '2025-02-01', to: '2025-02-02', days: 2 }];
  assert.deepEqual(tripsInYear(trips, 2025).map((t) => [t.name, t.from, t.to, t.days]), [['B', '2025-02-01', '2025-02-02', 2], ['Goa', '2025-12-30', '2025-12-31', 2]]);
  assert.deepEqual(tripsInYear(trips, 2026).map((t) => [t.from, t.to]), [['2026-01-01', '2026-01-02']]);
  assert.equal(trips[0].to, '2026-01-02');

  const h = historyOf([[15.5, 73.8, '2025-12-30', '2026-01-02']], '2025-10-01', '2026-02-10');
  const [trip] = suggestTrips(h, places);
  const old = buildRecap(h, places, [trip], { year: 2025 });
  wellFormed(old);
  assert.equal(old.to, '2025-12-31');
  assert.equal(old.trip.stops[0].chapter, undefined);
  assert.equal(old.trip.stops.at(-1).chapter, 'c1'); // the year ends away from home
  const next = buildRecap(h, places, [trip], { year: 2026 });
  wellFormed(next);
  assert.equal(next.from, '2026-01-01');
  assert.equal(next.trip.stops[0].chapter, 'c1');
  assert.equal(next.trip.stops.at(-1).chapter, undefined);
});

test('full year sample: a chapter for each trip, and none for home', () => {
  assert.deepEqual(yearsOf(found), [2026, 2025]);
  assert.equal(tripsInYear(found, 2025).length, 2);
  const trips = tripsInYear(found, 2026);
  assert.equal(trips.length, 14);
  const r = buildRecap(full, places, [...trips].reverse(), { year: 2026 });
  wellFormed(r);
  assert.equal(r.trip.title, 'My 2026');
  assert.equal(r.trip.recap.year, 2026);
  assert.deepEqual([r.count, r.from, r.to], [14, trips[0].from, trips.at(-1).to]);
  assert.deepEqual(r.trip.recap.chapters.map((c) => c.name), trips.map((t) => t.name));
  assert.ok(r.trip.recap.chapters.every((c) => !('quick' in c)));
  for (const s of r.trip.stops) assert.equal(!s.chapter, s.name === 'Bengaluru', s.name);
  assert.equal(names(r.trip).filter((n) => n === 'Bengaluru').length, 15); // shared between trips
  assert.ok(r.trip.legs.length >= 28 && r.trip.legs.length <= 45);
  const abroad = r.trip.recap.chapters.find((c) => c.name === 'Paris and Amsterdam');
  assert.deepEqual(r.trip.stops.filter((s) => s.chapter === abroad.id).map((s) => s.name), ['Paris', 'Amsterdam']);
  for (const s of r.trip.stops) assert.ok(Math.hypot(s.lat - HOME[0], s.lng - HOME[1]) > 0.005); // never the real home
});

test('fewer trips get more stops each', () => {
  const trips = tripsInYear(found, 2026);
  const leh = trips.find((t) => t.name.includes('Leh'));
  const stops = (ranges) => buildRecap(full, places, ranges, { year: 2026 }).trip.stops.length;
  assert.ok(stops([leh]) >= 5 && stops([leh]) <= 8);
  assert.ok(stops([leh]) > 4);
});

test('trips that overlap or touch become one chapter', () => {
  const trips = tripsInYear(found, 2026);
  const goa = trips.find((t) => t.name === 'Goa');
  const r = buildRecap(full, places, [goa, { from: '2026-08-15', to: goa.to, name: 'Beach' }, trips[0]], { year: 2026 });
  wellFormed(r);
  assert.deepEqual(r.trip.recap.chapters.map((c) => [c.name, c.from, c.to]), [[trips[0].name, trips[0].from, trips[0].to], ['Goa and Beach', goa.from, goa.to]]);
});

test('days at home, days without places and an empty choice', () => {
  const trips = tripsInYear(found, 2026);
  const quiet = [{ from: '2026-02-02', to: '2026-02-04' }, { from: '2026-12-30', to: '2026-12-31' }];
  const r = buildRecap(full, places, [trips[0], ...quiet], { year: 2026 });
  wellFormed(r);
  assert.equal(r.count, 1);
  for (const ranges of [[], quiet]) {
    const none = buildRecap(full, places, ranges, { year: 2026 });
    wellFormed(none);
    assert.deepEqual(none, { trip: { title: 'My 2026', stops: [], legs: [], recap: { year: 2026, chapters: [] } }, namesMissing: false, from: undefined, to: undefined, count: 0 });
  }
});

test('home is the place of that time, and a short file has none', () => {
  // Moves from Bengaluru to Delhi in April, and visits Bengaluru in August.
  const moved = historyOf([[28.6, 77.2, '2026-04-01', '2026-08-09'], [28.6, 77.2, '2026-08-13', '2026-09-30']], '2026-01-01', '2026-09-30', { tag: null });
  const r = buildRecap(moved, places, suggestTrips(moved, places), { year: 2026 });
  wellFormed(r);
  const last = r.trip.recap.chapters.at(-1);
  assert.equal(last.name, 'Bengaluru');
  assert.deepEqual(r.trip.stops.slice(-3).map((s) => s.chapter), [undefined, last.id, undefined]);

  const short = historyOf([[10, 76.3, '2026-05-01', '2026-05-02'], [10.1, 77.06, '2026-05-03', '2026-05-06']], '2026-05-01', '2026-05-06');
  const s = buildRecap(short, places, suggestTrips(short, places), { year: 2026 });
  wellFormed(s);
  assert.deepEqual(s.trip.stops.map((x) => x.chapter), ['c1', 'c1']);
});

test('60 trips: the 40 smallest are quick, with one place each', () => {
  const h = sixtyTrips(4);
  const trips = suggestTrips(h, places);
  assert.equal(trips.length, 60);
  const r = buildRecap(h, places, trips, { year: 2026 });
  wellFormed(r);
  assert.equal(r.count, 60);
  const { chapters } = r.trip.recap;
  assert.ok(chapters.slice(0, 20).every((c) => !('quick' in c))); // the furthest ones
  assert.ok(chapters.slice(20).every((c) => c.quick === true));
  for (const c of chapters) assert.equal(r.trip.stops.filter((s) => s.chapter === c.id).length, 1);
});

test('40,000 visits and 60 trips are quick to build', () => {
  const h = sixtyTrips(110);
  assert.ok(h.visits.length >= 40000);
  h.moves = h.visits.slice(1).map((v, i) => ({ start: h.visits[i].end, end: v.start, meters: 900, vehicle: 'car' }));
  const trips = suggestTrips(h, places);
  const start = Date.now();
  const r = buildRecap(h, places, trips, { year: 2026 });
  const took = Date.now() - start;
  wellFormed(r);
  assert.equal(r.count, 60);
  assert.ok(took < 2000, `${took} ms`);
});
