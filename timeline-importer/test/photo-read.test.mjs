import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readPhoto, readPhotos, suggestPhotoTrips } from '../photo-read.js';
import { buildTrip, buildTrips } from '../timeline-trip.js';
import { TimelineError } from '../timeline-read.js';
import { distanceKm, parsePlaces } from '../places.js';
import { photo } from './make-photos.mjs';
import { zip } from './zip.mjs';

const places = parsePlaces(readFileSync(new URL('../places.csv', import.meta.url), 'utf8'));
const heic = readFileSync(new URL('../samples/photo-agra.heic', import.meta.url));
const AT = { delhi: [28.6129, 77.2295], agra: [27.1751, 78.0421], jaipur: [26.9239, 75.8267], goa: [15.4989, 73.8278], home: [12.9352, 77.6245] };
const shot = (taken, at, more) => new Blob([photo(taken, { lat: at[0], lng: at[1], ...more })]);
const names = (t) => t.stops.map((s) => s.name);
const code = (c) => (e) => e instanceof TimelineError && e.code === c && e.message.length > 20;
const GOLDEN = [
  shot('2026-02-12 10:00:00', AT.delhi), shot('2026-02-12 10:05:00', AT.delhi), shot('2026-02-14 08:00:00', AT.agra),
  shot('2026-02-14 09:00:00', AT.agra), shot('2026-02-15 16:00:00', AT.jaipur),
];

test('reads place, time and time zone, in both byte orders and on all sides of the world', async () => {
  for (const big of [false, true]) {
    for (const [lat, lng] of [[27.1751, 78.0421], [-33.8568, 151.2153], [40.6892, -74.0445], [-13.1631, -72.545]]) {
      const p = await readPhoto(new Blob([photo('2026-03-01 09:30:00', { lat, lng, big, zone: '-05:00' })]));
      assert.ok(distanceKm(p, { lat, lng }) < 0.01, `${lat},${lng}`);
      assert.deepEqual([p.local, p.offset], [Date.UTC(2026, 2, 1, 9, 30), -300]);
    }
  }
  const p = await readPhoto(new Blob([heic]));
  assert.ok(distanceKm(p, { lat: 27.175, lng: 78.042 }) < 0.05);
  assert.deepEqual([p.local, p.offset], [Date.UTC(2026, 1, 14, 17, 45, 10), 330]);
});

test('a place that a phone blanked out is no place', async () => {
  assert.equal((await readPhoto(new Blob([photo('2026-03-01 09:30:00', { lat: 0, lng: 0 })]))).lat, undefined);
  await assert.rejects(readPhotos([shot('2026-03-01 09:30:00', [0, 0]), new Blob([photo('2026-03-01 09:30:00')])]), code('noPlace'));
});

test('cut off and broken photos say nothing, and never crash', async () => {
  for (const whole of [photo('2026-03-01 09:30:00', { lat: 10, lng: 76 }), heic]) {
    for (let n = 0; n < whole.length; n += 3) await readPhoto(new Blob([whole.subarray(0, n)]));
    for (let n = 0; n < whole.length; n++) {
      const bad = Buffer.from(whole);
      bad[n] = 255;
      const p = await readPhoto(new Blob([bad]));
      assert.ok(p.lat === undefined || (Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180));
    }
  }
  await assert.rejects(readPhotos([new Blob(['hello, not a photo at all'])]), code('noPlace'));
  await assert.rejects(readPhotos([zip({ 'a.txt': 'hello' })]), code('noPhotos'));
  await assert.rejects(readPhotos([new Blob(['PK\x03\x04 nonsense that is not a zip at all'])]), code('badZip'));
});

test('photos in any order become a trip, with one stop for each town and its photos', async () => {
  const { history, photos, left } = await readPhotos([...GOLDEN].reverse().concat(new Blob([photo('2026-02-13 09:30:00')])));
  assert.equal(left, 1);
  const trips = suggestPhotoTrips(history, places);
  assert.deepEqual(trips.map((t) => [t.name, t.from, t.to]), [['Delhi and Agra', '2026-02-12', '2026-02-15']]);
  const { trip } = buildTrips(history, places, trips, { keepShort: true });
  assert.deepEqual(names(trip), ['Delhi', 'Agra', 'Jaipur']);
  assert.deepEqual(trip.stops.map((s) => s.shots), [[0, 1], [2, 3], [4]]);
  assert.deepEqual(new Uint8Array(await (await photos[4].open()).arrayBuffer()), new Uint8Array(await GOLDEN[4].arrayBuffer()));
});

test('a zip gives the same trip as its photos', async () => {
  const files = {};
  for (const [i, b] of GOLDEN.entries()) files[`Camera/IMG_${i}.jpg`] = Buffer.from(await b.arrayBuffer());
  const { history, photos, left } = await readPhotos([zip({ ...files, '__MACOSX/Camera/._IMG_0.jpg': 'x', 'read me.txt': 'x' })]);
  assert.deepEqual([photos.length, left], [5, 0]);
  assert.deepEqual(names(buildTrip(history, places, { keepShort: true }).trip), ['Delhi', 'Agra', 'Jaipur']);
  assert.deepEqual(Buffer.from(await (await photos[4].open()).arrayBuffer()), files['Camera/IMG_4.jpg']);
});

test('Google Photos in a Takeout zip: the place comes from the note next to the photo', async () => {
  const note = (title, [latitude, longitude], time) => JSON.stringify({ title, photoTakenTime: { timestamp: String(Date.parse(time) / 1000) }, geoData: { latitude, longitude, altitude: 0 } });
  const { history, photos, left } = await readPhotos([zip({
    'Takeout/Google Photos/Trip/a.jpg': photo('2026-02-12 10:00:00'), 'Takeout/Google Photos/Trip/a.jpg.supplemental-metadata.json': note('a.jpg', AT.delhi, '2026-02-12T04:30:00Z'),
    'Takeout/Google Photos/Trip/b.jpg': photo('2026-02-14 10:00:00'), 'Takeout/Google Photos/Trip/b.jpg.supp.json': note('b.jpg', AT.agra, '2026-02-14T04:30:00Z'),
    'Takeout/Google Photos/Trip/c.mp4': 'a video', 'Takeout/Google Photos/Trip/c.mp4.json': note('c.mp4', AT.jaipur, '2026-02-15T04:30:00Z'),
    'Takeout/Google Photos/Trip/metadata.json': '{"title":"Trip"}',
  })]);
  assert.deepEqual(names(buildTrip(history, places, { keepShort: true }).trip), ['Delhi', 'Agra', 'Jaipur']);
  assert.deepEqual([photos.length, photos[2].open, left], [3, null, 0]);
  assert.ok([300, 330].includes(history.visits[0].offset)); // it depends on where this test runs
});

test('a flight is a plane, and a year of photos has its trips but not home', async () => {
  const list = [];
  for (let week = 0; week < 40; week++) list.push(shot(new Date(Date.UTC(2026, 0, 4 + week * 7, 18)).toISOString().slice(0, 19).replace('T', ' '), AT.home, { zone: '+05:30' }));
  list.push(shot('2026-03-10 08:00:00', AT.home), shot('2026-03-10 13:00:00', AT.goa), shot('2026-03-12 13:00:00', AT.goa), ...GOLDEN);
  const { history } = await readPhotos(list);
  assert.ok(distanceKm(history.home, { lat: AT.home[0], lng: AT.home[1] }) < 0.1);
  const trips = suggestPhotoTrips(history, places);
  assert.deepEqual(trips.map((t) => t.from), ['2026-03-10', '2026-02-12']);
  const { trip } = buildTrip(history, places, { ...trips[0], keepShort: true });
  assert.deepEqual(names(trip), ['Bengaluru', 'Panaji']);
  assert.equal(trip.legs[0].vehicle, 'plane');
  assert.equal(trip.stops[0].shots, undefined, 'photos from home are not shown');
});

test('nobody can see where exactly a photo was taken', async () => {
  const far = await readPhotos([...GOLDEN, shot('2026-02-16 16:00:00', AT.home)]);
  // A day in one city, with a photo at home in the morning and evening.
  const city = [AT.home, [12.9763, 77.5929], [12.9987, 77.592], [12.9507, 77.5848], AT.home];
  const near = await readPhotos(city.map((at, i) => shot(`2026-05-01 ${10 + i * 2}:00:00`, at)));
  for (const { history } of [far, near]) {
    for (const size of ['few', 'normal', 'many']) {
      const { trip } = buildTrip(history, places, { size, keepShort: true });
      assert.ok(trip.stops.length > 1);
      // Every stop, against the photos of that stop.
      for (const s of trip.stops) for (const i of s.shots) {
        const v = history.visits.find((o) => o.shots.includes(i));
        assert.ok(distanceKm(s, v) > 0.2, `${s.name} is ${Math.round(distanceKm(s, v) * 1000)} m away`);
      }
    }
  }
});

test('a whole library is quick to turn into trips', async () => {
  const list = Array.from({ length: 8000 }, (_, i) => {
    const day = Math.floor(i / 12), away = day % 40 > 34;
    const [lat, lng] = away ? AT.goa : AT.home;
    return new Blob([photo(new Date(Date.UTC(2025, 0, 1 + day, 8 + (i % 12))).toISOString().slice(0, 19).replace('T', ' '), { lat: lat + (i % 7) * 0.01, lng: lng + (i % 5) * 0.01 })]);
  });
  const from = performance.now();
  const { history } = await readPhotos(list);
  assert.ok(suggestPhotoTrips(history, places).length > 10);
  assert.ok(performance.now() - from < 8000);
});
