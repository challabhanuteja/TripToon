// The numbers and the traveller type at the end of a recap, checked without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { travellerType, yearStats } from '../../js/year-card.js';
import { findCoast, byTheSea } from '../../js/sea.js';
import { tidyRecap } from '../../js/recap.js';
import { buildRecap, tripsInYear } from '../recap.js';
import { findPlaces, parsePlaces } from '../places.js';
import { readTimeline } from '../timeline-read.js';
import { suggestTrips } from '../timeline-trip.js';
import { mergeStop, removeStop, updateStop } from '../trip.js';

const text = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const places = parsePlaces(text('places.csv'));
const full = await readTimeline(new Blob([text('samples/android-full-year.json')]));
const ranges = tripsInYear(suggestTrips(full, places), 2026);
const recap = list => buildRecap(full, places, list, { year: 2026 }).trip;
const filmOf = trip => ({ trip, legs: trip.legs.map(l => ({ vehicle: l.vehicle, km: 100 })), distance: trip.legs.length * 100 });
const stats = (trip, sea = () => false) => yearStats(filmOf(trip), sea);
const plainStats = { trips: 5, places: 6, km: 900, top: 'car', share: 1, kinds: 1, countries: 1, coast: 0, shown: 6, road: 900, short: 1 };
const type = changes => travellerType({ ...plainStats, ...changes }).name;

test('counts only the ticked trips, and never home', () => {
  const all = stats(recap(ranges)), four = stats(recap(ranges.slice(0, 4)));
  assert.equal(all.trips, 14);
  assert.equal(four.trips, 4);
  assert.ok(four.places < all.places);
  assert.equal(all.countries, 3); // India, France and the Netherlands
  const names = JSON.stringify(recap(ranges).recap) + recap(ranges).stops.map(s => s.town);
  assert.doesNotMatch(names, /Bengaluru/);
});

test('a town is counted once, however often it was visited', () => {
  const mysore = ranges.filter(t => t.name.startsWith('Mys'));
  assert.equal(mysore.length, 3);
  assert.deepEqual([stats(recap(mysore)).trips, stats(recap(mysore)).places], [3, 1]);
});

test('towns that did not fit in the film still count', () => {
  const trip = recap(ranges), more = trip.recap.chapters.flatMap(c => c.more || []);
  assert.ok(more.some(m => m.startsWith('Manali|')));
  const s = stats(trip);
  assert.equal(s.places, s.shown + more.length);
});

test('a removed, moved or joined place changes the numbers', () => {
  const trip = recap(ranges), was = stats(trip), paris = trip.stops.find(s => s.name === 'Paris'), amsterdam = trip.stops.find(s => s.name === 'Amsterdam');
  const less = stats(tidyRecap(removeStop(trip, paris.id)));
  assert.deepEqual([less.places, less.countries], [was.places - 1, was.countries - 1]);
  assert.equal(stats(mergeStop(trip, amsterdam.id, paris.id)).countries, was.countries - 1);
  const moved = updateStop(trip, paris.id, { name: 'Rome', lat: 41.9, lng: 12.5 });
  assert.equal(moved.stops.find(s => s.id === paris.id).town, undefined);
  assert.equal(stats(moved).countries, 0); // not known for every place, so the card says nothing
  assert.equal(stats(updateStop(trip, paris.id, { name: 'City of love' })).places, was.places);
});

test('a recap made before homes were marked does not count home', () => {
  const trip = recap(ranges), old = { ...trip, stops: trip.stops.map(({ home, town, ...s }) => s) };
  assert.ok(stats(old).places <= stats(trip).places + 1);
  assert.equal(stats(old).countries, 0);
});

test('the most used vehicle is the one on most rides, a tie goes to the longer way', () => {
  const trip = { stops: [], recap: { chapters: [{ from: '2026-01-01', to: '2026-01-02' }] } };
  const top = legs => yearStats({ trip, legs: legs.map(([vehicle, km]) => ({ vehicle, km })), distance: 1 }).top;
  assert.equal(top([['auto', 5], ['auto', 5], ['plane', 9000]]), 'auto');
  assert.equal(top([['car', 5], ['train', 500]]), 'train');
});

test('clear rules give the traveller type', () => {
  assert.equal(type({ countries: 4 }), 'Globe Trotter');
  assert.equal(type({ coast: 3 }), 'Coast Hopper');
  assert.equal(type({ coast: 3, shown: 7 }), 'Road Tripper');
  assert.equal(type({ kinds: 4, share: 0.3 }), 'All-Rounder');
  for (const [top, name] of Object.entries({ auto: 'Auto Legend', bicycle: 'Pedal Pro', walk: 'Happy Walker', bike: 'Two-Wheel Star', train: 'Rail Rover', bus: 'Bus Champion', plane: 'Cloud Hopper', boat: 'Wave Rider' })) assert.equal(type({ top }), name);
  assert.equal(type({ road: 6000 }), 'Highway Hero');
  assert.equal(type({ trips: 9, short: 6 }), 'Weekend Wanderer');
  assert.equal(type({}), 'Road Tripper');
  assert.equal(type({ top: 'plane', share: 0.35, kinds: 3, road: 0 }), 'All-Rounder');
});

test('by the sea only means places that really are', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async url => ({ json: async () => JSON.parse(readFileSync(url, 'utf8')) });
  const spots = names => names.map(n => findPlaces(places, n, 1)[0]);
  const coast = spots(['Panaji', 'Kochi', 'Mumbai', 'Chennai', 'Puri', 'Port Blair', 'Kanyakumari', 'Barcelona', 'Honolulu']), inland = spots(['Bengaluru', 'Hyderabad', 'Kolkata', 'Pune', 'Delhi', 'Leh', 'Paris', 'London', 'Madurai', 'Geneva']);
  try { assert.equal(await findCoast([...coast, ...inland]), true); assert.equal(await findCoast(coast), false); } finally { globalThis.fetch = real; }
  for (const p of coast) assert.equal(byTheSea(p), true, p.name);
  for (const p of inland) assert.equal(byTheSea(p), false, p.name);
});
