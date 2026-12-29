// Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { readTimeline, readPoint, TimelineError } from '../timeline-read.js';
import { buildTrip, buildTrips, suggestTrips, dateRange } from '../timeline-trip.js';
import { parsePlaces, findPlaces, findSimilar, townAt } from '../places.js';
import * as T from '../trip.js';

const text = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const sample = (f) => new Blob([text(`samples/${f}`)]);
const json = (x) => new Blob([JSON.stringify(x)]);
const places = parsePlaces(text('places.csv'));
const names = (t) => t.stops.map((s) => s.name);
const rides = (t) => t.legs.map((l) => l.vehicle);
const code = (c) => (e) => e instanceof TimelineError && e.code === c && e.message.length > 20;

// A small zip writer, only for these tests.
function zip(files) {
  const parts = [];
  const dir = [];
  let at = 0;
  for (const [name, body] of Object.entries(files)) {
    const n = Buffer.from(name);
    const raw = Buffer.from(body);
    const packed = deflateRawSync(raw);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(packed.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(packed.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, packed);
    dir.push(c, n);
    at += 30 + n.length + packed.length;
  }
  const d = Buffer.concat(dir);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return new Blob([...parts, d, e]);
}

const wellFormed = (t) => {
  assert.equal(t.legs.length, Math.max(0, t.stops.length - 1));
  t.legs.forEach((l, i) => {
    assert.deepEqual([l.from, l.to], [t.stops[i].id, t.stops[i + 1].id]);
    assert.ok(T.VEHICLES.includes(l.vehicle));
  });
};

test('Android: finds the Goa holiday among weeks at home', async () => {
  const h = await readTimeline(sample('android-three-trips.json'));
  const trips = suggestTrips(h, places);
  assert.deepEqual(trips.map((t) => t.from), ['2026-11-13', '2026-09-19', '2026-08-21']);
  assert.deepEqual([trips[0].from, trips[0].to], ['2026-11-13', '2026-11-17']);
  const { trip, namesMissing } = buildTrip(h, places, trips[0]);
  wellFormed(trip);
  assert.ok(namesMissing);
  assert.equal(names(trip)[0], 'Bengaluru');
  assert.equal(names(trip).at(-1), 'Bengaluru');
  assert.equal(trip.stops[1].arrive, '2026-11-13T14:40:00+05:30'); // the hotel, not the airport
  assert.equal(rides(trip)[0], 'plane');
  assert.equal(rides(trip).at(-1), 'train');
  assert.ok(trip.stops.length <= 10 && trip.stops.length >= 5);
});

test('home is never shown at its real position', async () => {
  const h = await readTimeline(sample('android-three-trips.json'));
  for (const size of ['few', 'normal', 'many']) {
    const { trip } = buildTrip(h, places, { from: '2026-11-13', to: '2026-11-17', size });
    for (const s of trip.stops) assert.ok(Math.hypot(s.lat - 12.9352, s.lng - 77.6245) > 0.005);
  }
  const { trip } = buildTrip(h, places, { from: '2026-10-20', to: '2026-10-21' });
  for (const s of trip.stops) assert.ok(Math.hypot(s.lat - 12.9352, s.lng - 77.6245) > 0.002);
});

test('iPhone', async () => {
  const h = await readTimeline(sample('iphone-rajasthan.json'));
  const { trip } = buildTrip(h, places);
  wellFormed(trip);
  assert.equal(names(trip)[0], names(trip).at(-1));
  assert.ok(names(trip).includes('Agra') && names(trip).includes('Jaipur'));
  assert.equal(rides(trip)[0], 'train');
  assert.equal(rides(trip).at(-1), 'bus');
  assert.match(trip.stops[1].arrive, /^2026-12-04T0\d:\d\d:00\+05:30$/);
});

test('old Takeout keeps place names and ignores the tea break', async () => {
  const h = await readTimeline(sample('takeout-kerala.json'));
  const { trip, namesMissing } = buildTrip(h, places, { size: 'many' });
  wellFormed(trip);
  assert.equal(namesMissing, false);
  assert.deepEqual(names(trip), ['Kochi', 'Munnar Tea Gardens', 'Periyar Lake', 'Kumarakom Bird Sanctuary', 'Alappuzha Houseboats', 'Kochi']);
  assert.deepEqual(rides(trip), ['car', 'car', 'bus', 'boat', 'train']);
});

test('old Takeout raw points', async () => {
  const h = await readTimeline(sample('takeout-raw-points.json'));
  const { trip } = buildTrip(h, places);
  wellFormed(trip);
  assert.equal(trip.stops.length, 6);
  assert.ok(names(trip).includes('Munnar'));
});

test('Takeout zip with several months, a settings file and raw points', async () => {
  const h = await readTimeline(zip({
    'Takeout/Location History/Settings.json': '{"deviceSettings":[]}',
    'Takeout/Location History/Records.json': text('samples/takeout-raw-points.json'),
    'Takeout/Location History/Semantic Location History/2023/2023_MAY.json': text('samples/takeout-kerala.json'),
    'Takeout/Location History/Semantic Location History/2023/2023_JUNE.json': '{"timelineObjects":[]}',
  }));
  assert.deepEqual(h.formats, ['takeout']);
  assert.equal(h.visits.length, 7);
});

test('the same file twice does not double the visits', async () => {
  const h = await readTimeline([sample('takeout-kerala.json'), sample('takeout-kerala.json')]);
  assert.equal(h.visits.length, 7);
});

test('friendly errors', async () => {
  const bad = (b, c) => assert.rejects(readTimeline(b), code(c));
  await bad(sample('broken.json'), 'broken');
  await bad(sample('not-a-timeline.json'), 'unknown');
  await bad(json({ type: 'FeatureCollection', features: [{ properties: { google_maps_url: 'http://maps.google.com/?cid=1' } }] }), 'savedPlaces');
  await bad(new Blob(['']), 'empty');
  await bad(new Blob(['%PDF-1.7']), 'notJson');
  await bad(json({ hello: 1 }), 'unknown');
  await bad(json([]), 'noTravel');
  await bad(json({ semanticSegments: [] }), 'noTravel');
  await bad(json({ deviceSettings: [] }), 'settings');
  await bad(new Blob(['PK\x03\x04 nonsense that is not a zip at all']), 'badZip');
  await bad([], 'empty');
});

test('strange entries are skipped', async () => {
  const good = JSON.parse(text('samples/iphone-rajasthan.json'));
  const h = await readTimeline(json([null, 7, {}, { visit: {} }, { startTime: 'x', visit: {} }, { startTime: '2026-12-04T05:00:00Z', visit: { topCandidate: { placeLocation: 'geo:999,1' } } }, ...good]));
  assert.equal(h.visits.length, 11);
});

test('positions in every spelling', () => {
  const want = { lat: 12.5, lng: -77.25 };
  for (const v of ['12.5°, -77.25°', 'geo:12.5,-77.25', { latLng: '12.5°, -77.25°' }, { latitudeE7: 125000000, longitudeE7: -772500000 }, { latE7: 125000000, lngE7: -772500000 + 4294967296 }]) assert.deepEqual(readPoint(v), want);
  for (const v of [null, '', 'geo:', '0,0', {}, '99, 10']) assert.equal(readPoint(v), null);
});

test('phone file with only a path still gives stops', async () => {
  const p = (min, lat, lng) => ({ point: `geo:${lat},${lng}`, durationMinutesOffsetFromStartTime: String(min) });
  const h = await readTimeline(json([{ startTime: '2026-01-02T08:00:00.000+05:30', endTime: '2026-01-02T10:00:00.000+05:30', timelinePath: [p(0, 19.07, 72.88), p(30, 19.07, 72.88), p(60, 18.9, 73.1), p(90, 18.75, 73.4), p(119, 18.75, 73.4)] }]));
  assert.equal(h.visits.length, 2);
});

test('several trips become one, in date order, sharing home', async () => {
  const h = await readTimeline(sample('android-three-trips.json'));
  const trips = suggestTrips(h, places); // newest first
  const all = buildTrips(h, places, trips);
  wellFormed(all.trip);
  assert.equal(all.count, 3);
  assert.equal(names(all.trip).filter((n) => n === 'Bengaluru').length, 4);
  assert.ok(all.trip.stops.length <= 15);
  assert.equal(new Set(all.trip.stops.map((s) => s.id)).size, all.trip.stops.length);
  const times = all.trip.stops.flatMap((s) => [s.arrive, s.depart]).filter(Boolean).map((t) => Date.parse(t));
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
  const one = buildTrips(h, places, [trips[0]]);
  assert.deepEqual(one.trip.stops, buildTrip(h, places, trips[0]).trip.stops);
  assert.equal(one.trip.title, trips[0].name);
  // The same days twice, or days inside another choice, are not shown twice.
  const twice = buildTrips(h, places, [trips[0], { from: '2026-11-14', to: '2026-11-15', name: 'My days' }]);
  assert.equal(twice.count, 1);
  assert.deepEqual(names(twice.trip), names(one.trip));
});

test('trips that start somewhere else get a leg between them', () => {
  const t = (...s) => ({ title: '', stops: s.map(([name, lat, lng], i) => ({ id: `t${i + 1}`, name, lat, lng })), legs: s.slice(1).map((_, i) => ({ from: `t${i + 1}`, to: `t${i + 2}`, vehicle: 'bus' })) });
  const joined = T.joinTrips([t(['A', 10, 76], ['B', 11, 77]), t(['C', 28, 77], ['D', 27, 78]), t(['D', 27, 78], ['E', 27, 79])]);
  wellFormed(joined);
  assert.deepEqual(names(joined), ['A', 'B', 'C', 'D', 'E']);
  assert.deepEqual(rides(joined), ['bus', 'plane', 'bus', 'bus']);
  assert.deepEqual(T.joinTrips([]).stops, []);
});

test('years of history stay within the stop limits and are quick', async () => {
  const segs = [];
  let t = Date.parse('2016-01-01T00:00:00Z');
  for (let i = 0; i < 40000; i++, t += 2 * 3600000) {
    const away = i % 1200 > 1100;
    const lat = (away ? 27 : 12.9) + Math.sin(i * 12.9) * (away ? 1.5 : 0.05);
    segs.push({ startTime: new Date(t).toISOString(), endTime: new Date(t + 5400000).toISOString(), visit: { topCandidate: { placeLocation: { latLng: `${lat}°, ${77 + Math.cos(i * 7.7) * (away ? 1.5 : 0.05)}°` } } } });
  }
  const start = Date.now();
  const h = await readTimeline(json({ semanticSegments: segs }));
  assert.ok(suggestTrips(h, places).length >= 30);
  for (const [size, max] of [['few', 6], ['normal', 10], ['many', 15]]) {
    const { trip } = buildTrip(h, places, { size });
    wellFormed(trip);
    assert.ok(trip.stops.length >= 2 && trip.stops.length <= max);
  }
  assert.ok(Date.now() - start < 8000);
});

test('a date range with nothing in it gives an empty trip', async () => {
  const h = await readTimeline(sample('takeout-kerala.json'));
  assert.deepEqual(dateRange(h), { from: '2023-05-06', to: '2023-05-13' });
  assert.equal(buildTrip(h, places, { from: '2020-01-01', to: '2020-01-02' }).trip.stops.length, 0);
});

test('towns by name and by position', () => {
  assert.equal(findPlaces(places, 'Kochi')[0].region, 'Kerala');
  assert.equal(findPlaces(places, 'springfield, illinois')[0].region, 'Illinois');
  assert.deepEqual(findPlaces(places, '  '), []);
  assert.equal(townAt(places, 12.9698, 77.75).name, 'Bengaluru');
  assert.equal(townAt(places, 0, -150), null);
});

test('editing keeps legs in step and never changes the old trip', () => {
  let t = T.emptyTrip('x');
  for (const [name, lat, lng] of [['A', 10, 76], ['B', 11, 77], ['C', 12, 78]]) t = T.addStop(t, { name, lat, lng });
  const [a, b, c] = t.stops.map((s) => s.id);
  t = T.setVehicle(t, 1, 'auto');
  const before = JSON.stringify(t);
  const moved = T.moveStop(t, a, 2);
  assert.deepEqual(names(moved), ['B', 'C', 'A']);
  assert.deepEqual(rides(moved), rides(t));
  assert.deepEqual(T.moveStop(moved, a, 0), t); // moving it back restores everything
  wellFormed(moved);
  wellFormed(T.removeStop(t, b));
  for (const at of [0, 1, 2, 3]) wellFormed(T.addStop(t, { name: 'D', lat: 1, lng: 1 }, at));
  const between = T.addStop(t, { name: 'D', lat: 11.5, lng: 77.5 }, 2);
  assert.deepEqual(names(between), ['A', 'B', 'D', 'C']);
  assert.deepEqual(rides(between), [rides(t)[0], 'auto', 'auto']); // both halves keep the vehicle
  assert.equal(T.updateStop(t, c, { name: 'Z' }).stops[2].name, 'Z');
  assert.throws(() => T.setVehicle(t, 0, 'rocket'));
  assert.equal(JSON.stringify(t), before);
});

test('parts of a big city count as the city', () => {
  const at = (lat, lng, o) => townAt(places, lat, lng, o).name;
  assert.equal(at(17.4948, 78.3996), 'Hyderabad'); // Kukatpally
  assert.equal(at(17.4948, 78.3996, { areas: true }), 'Kukatpally');
  assert.equal(at(17.4435, 78.3772), 'Hyderabad'); // Hitec City
  assert.equal(at(17.97, 79.59), 'Warangal');
  assert.equal(at(28.57, 77.32), 'Noida'); // in another state than Delhi
  assert.equal(at(23.22, 72.65), 'Gandhinagar');
  assert.equal(findPlaces(places, 'kukatpally')[0].name, 'Kukatpally');
});

const phoneVisits = (rows) => json(rows.map(([lat, lng, from, to]) => ({ startTime: `2026-05-${from}:00.000+05:30`, endTime: `2026-05-${to}:00.000+05:30`, visit: { topCandidate: { semanticType: 'Unknown', placeLocation: `geo:${lat},${lng}` } } })));

test('a trip shows one Hyderabad, a day inside it shows the areas', async () => {
  const trip = await readTimeline(phoneVisits([
    [17.4948, 78.3996, '01T08:00', '01T12:00'], [17.3616, 78.4747, '01T13:00', '01T18:00'], [17.4948, 78.3996, '01T19:00', '02T07:00'],
    [17.97, 79.59, '02T10:00', '03T10:00'], [17.4435, 78.3772, '03T14:00', '03T20:00'], [17.4948, 78.3996, '03T21:00', '04T09:00'],
  ]));
  assert.deepEqual(names(buildTrip(trip, places, { size: 'many' }).trip), ['Hyderabad', 'Warangal', 'Hyderabad']);
  const day = await readTimeline(phoneVisits([[17.4948, 78.3996, '01T08:00', '01T12:00'], [17.3616, 78.4747, '01T13:00', '01T18:00'], [17.4948, 78.3996, '01T19:00', '01T22:00']]));
  assert.deepEqual(names(buildTrip(day, places).trip), ['Kukatpally', 'Hyderabad', 'Kukatpally']);
});

test('merging a place into another', () => {
  let t = T.emptyTrip('x');
  for (const [name, lat, lng] of [['Kukatpally', 17.4948, 78.3996], ['Hyderabad', 17.384, 78.456], ['Warangal', 17.97, 79.59], ['Kukatpally', 17.4948, 78.3996]]) t = T.addStop(t, { name, lat, lng });
  t = T.setVehicle(T.setVehicle(t, 1, 'train'), 2, 'bus');
  t.stops[0].arrive = '2026-05-01T08:00:00+05:30';
  t.stops[1].depart = '2026-05-02T07:00:00+05:30';
  const before = JSON.stringify(t);
  const m = T.mergeStop(t, t.stops[0].id, t.stops[1].id);
  wellFormed(m);
  assert.deepEqual(names(m), ['Hyderabad', 'Warangal', 'Hyderabad']);
  assert.deepEqual(rides(m), ['train', 'bus']);
  assert.deepEqual([m.stops[0].lat, m.stops[0].arrive, m.stops[0].depart], [17.384, '2026-05-01T08:00:00+05:30', '2026-05-02T07:00:00+05:30']);
  assert.equal(JSON.stringify(t), before);
  const far = T.mergeStop(t, t.stops[1].id, t.stops[2].id); // the later one stays
  wellFormed(far);
  assert.deepEqual(names(far), ['Kukatpally', 'Warangal', 'Kukatpally']);
  assert.equal(T.mergeStop(t, t.stops[0].id, 'nope'), t);
});

test('removing a stop keeps the vehicle of the longer leg', () => {
  let t = T.emptyTrip('x');
  for (const [name, lat, lng] of [['Delhi', 28.6, 77.2], ['Mumbai', 19, 72.8], ['Pune', 18.5, 73.9], ['Goa', 15.5, 73.8]]) t = T.addStop(t, { name, lat, lng });
  ['plane', 'auto', 'train'].forEach((v, i) => (t = T.setVehicle(t, i, v)));
  const without = (i) => { const r = T.removeStop(t, t.stops[i].id); wellFormed(r); return rides(r); };
  assert.deepEqual([0, 1, 2, 3].map(without), [['auto', 'train'], ['plane', 'train'], ['plane', 'train'], ['plane', 'auto']]);
  assert.equal(T.removeStop(t, 'nope'), t);
});

test('misspelled towns', () => {
  const first = (q) => findSimilar(places, q)[0]?.name;
  for (const [typed, name] of Object.entries({
    hydrabad: 'Hyderabad', hyderbad: 'Hyderabad', mumbay: 'Mumbai', banglore: 'Bengaluru', chenai: 'Chennai', kolkatta: 'Kolkata', newdelhi: 'New Delhi',
    jaipor: 'Jaipur', varansi: 'Varanasi', ahmdabad: 'Ahmedabad', udiapur: 'Udaipur', kochin: 'Kochi', hydrab: 'Hyderabad', bangkock: 'Bangkok', landon: 'London',
  })) assert.equal(first(typed), name, typed);
  assert.equal(findSimilar(places, 'hyderbad')[0].edits, 1);
  const hyderabad = { lat: 17.38, lng: 78.46 };
  assert.equal(findSimilar(places, 'hampy', 3, hyderabad)[0].name, 'Hampi');
  assert.equal(findSimilar(places, 'mannali', 3, { lat: 30.7, lng: 76.8 })[0].region, 'Himachal Pradesh');
  for (const q of ['', 'goa', 'xqzvbnm', '12345678']) assert.deepEqual(findSimilar(places, q), [], q);
});

test('towns however they are typed', () => {
  const first = (q) => { const p = findPlaces(places, q)[0]; return p && `${p.name}, ${p.region || p.country}`; };
  for (const [typed, found] of Object.entries({
    Lodz: /^Łódź/, Tromso: /^Tromsø/, Bialystok: /^Białystok/, "Xi'an": /^Xi/, "Cox's Bazar": /^Cox’s Bazar/, 'coxs bazar': /^Cox’s Bazar/, 'Cox’s Bazar': /^Cox’s Bazar/,
    'Winston Salem': /^Winston-Salem/, 'winston-salem': /^Winston-Salem/, 'new  york': /^New York City/, 'New York, USA': /^New York City/, 'new york, ny': /^New York City/, 'New York, U.S.A.': /^New York City/,
    'London, UK': /^London, England/, 'Dubai, UAE': /^Dubai/, 'Dallas, TX': /^Dallas, Texas/, 'London, Canada': /^London, Ontario/, 'St Petersburg': /^Saint Petersburg/, 'St. Petersburg, Florida': /Florida/,
    Kanyakumari: /^Kanyakumari/, 'Hyderabad, India': /Telangana/, Bengaluru: /^Bengaluru/,
  })) assert.match(String(first(typed)), found, typed);
  assert.equal(first("'"), undefined);
  assert.equal(first('Dallas, UK'), undefined);
});

const stay = (lat, from, to, more = {}) => ({ placeVisit: { location: { latitudeE7: lat * 1e7, longitudeE7: 77e7, ...more }, duration: { startTimestamp: from, endTimestamp: to } } });
const month = (m) => JSON.stringify({ timelineObjects: [stay(10 + m, `2022-0${m}-01T08:00:00Z`, `2022-0${m}-01T10:00:00Z`), stay(10.5 + m, `2022-0${m}-02T08:00:00Z`, `2022-0${m}-02T10:00:00Z`)] });
const raw = text('samples/takeout-raw-points.json');

test('Takeout zip: a damaged month, a photo and an empty month', async () => {
  const [a, bad, c] = ['T/2022/2022_JANUARY.json', 'T/2022/2022_FEBRUARY.json', 'T/2022/2022_MÄRZ.json'];
  const file = Buffer.from(await zip({ [a]: month(1), [bad]: month(2), [c]: month(3) }).arrayBuffer());
  file.fill(0xff, file.indexOf(bad) + bad.length, file.indexOf(bad) + bad.length + 20);
  assert.equal((await readTimeline(new Blob([file]))).visits.length, 4);

  const photo = await readTimeline(zip({ 'T/Photos/IMG_20200101_1234.json': '{"title":"x"}', 'T/Location History/Records.json': raw }));
  assert.deepEqual(photo.formats, ['records']);
  const empty = await readTimeline(zip({ [a]: '{"timelineObjects":[]}', 'T/Location History/Records.json': raw }));
  assert.equal(empty.visits.length, photo.visits.length);
});

test('a zip with a wrong name length is called damaged, not too big', async () => {
  const file = Buffer.from(await zip({ 'Timeline.json': month(1) }).arrayBuffer());
  file.writeUInt16LE(60000, file.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 28);
  await assert.rejects(readTimeline(new Blob([file])), code('badZip'));
});

test('old raw points and a newer file are used together', async () => {
  const old = await readTimeline(new Blob([raw]));
  const both = await readTimeline([new Blob([raw]), sample('iphone-rajasthan.json')]);
  assert.equal(both.visits.length, old.visits.length + 11);
  assert.deepEqual(both.visits.map((v) => v.start), both.visits.map((v) => v.start).sort((a, b) => a - b));
  // Not for days that the visits already cover.
  const same = await readTimeline([new Blob([raw]), sample('takeout-kerala.json')]);
  assert.equal(same.visits.length, dateRange(old).from.startsWith('2023-05') ? 7 : 7 + old.visits.length);
});

test('small oddities do not spoil the whole file', async () => {
  const good = JSON.parse(text('samples/android-three-trips.json'));
  const count = (await readTimeline(json(good))).visits.length;
  const odd = { semanticSegments: [...good.semanticSegments, { startTime: 1e20, endTime: 1e20, visit: good.semanticSegments.find((s) => s.visit).visit }], rawSignals: {}, userLocationProfile: { frequentPlaces: {} } };
  assert.equal((await readTimeline(json(odd))).visits.length, count);

  const at = ['2022-03-01T08:00:00Z', '2022-03-01T10:00:00Z'];
  const h = await readTimeline(json({ timelineObjects: [stay(10, ...at), stay(12, ...at), stay(13, at[1], at[0]), stay(14, '2022-03-02T08:00:00Z', at[1], { otherCandidateLocations: {} })] }));
  assert.equal(h.visits.length, 4);
  assert.ok(h.visits.every((v) => v.end >= v.start));
  assert.ok(buildTrip(h, places).trip.stops.length >= 2);
});

test('a stay on the date line', async () => {
  const points = (lat, lng, day) => Array.from({ length: 9 }, (_, i) => ({ latitudeE7: lat * 1e7, longitudeE7: (i % 2 ? lng : -lng) * 1e7, timestamp: `2022-01-0${day}T0${i}:00:00Z` }));
  const { visits } = await readTimeline(json({ locations: [...points(-16.8, 179.9998, 1), ...points(-17, 179.9998, 2)] }));
  assert.equal(visits.length, 2);
  for (const v of visits) assert.ok(Math.abs(v.lng) > 179.99 && Math.abs(v.lng) <= 180);
});

test('all days of a very long history are quick', () => {
  const visits = [];
  const moves = [];
  for (let i = 0; i < 130000; i++) {
    const [start, lat] = [1.4e12 + i * 3600000, 12 + Math.sin(i * 12.9)];
    visits.push({ lat, lng: 77 + Math.cos(i * 7.7), start, end: start + 1800000, offset: 330, name: null, kind: null });
    moves.push({ start: start + 1800000, end: start + 3600000, vehicle: 'bus', meters: 200000, from: null, to: null });
  }
  const begin = Date.now();
  const { trip } = buildTrip({ visits, moves, formats: [] }, places);
  wellFormed(trip);
  assert.ok(Date.now() - begin < 10000, `${Date.now() - begin} ms`);
});

test('well-known other names of towns', () => {
  const big = parsePlaces(text('places-big.csv'));
  const first = (list, q) => { const p = findPlaces(list, q)[0]; return p && `${p.name}, ${p.region}`; };
  for (const [typed, found] of Object.entries({
    Calicut: /^Kozhikode, Kerala/, Baroda: /^Vadodara/, Trichy: /^Tiruchirappalli/, Peking: /^Beijing/, Gurugram: /^Gurgaon/, Mysuru: /^Mysore/, Mangaluru: /^Mangalore/, Trichur: /, Kerala/, Poona: /^Pune/, Rangoon: /./,
    Bombay: /^Mumbai/, 'Calicut, India': /^Kozhikode/, Gorakhpur: /Uttar Pradesh/,
  })) {
    assert.match(String(first(places, typed)), found, typed);
    if (typed !== 'Trichur') assert.match(String(first(big, typed)), found, `${typed} in the short list`);
  }
  for (const [typed, found] of Object.entries({ Goa: /^Panaji/, Simla: /^Shimla/, Ooty: /Tamil Nadu/, Manali: /Himachal/, Una: /Himachal/, Kullu: /Himachal/, calicu: /^Kozhikode/ })) assert.match(String(first(places, typed)), found, typed);
  assert.equal(findSimilar(places, 'callicut')[0].name, 'Kozhikode');
  // Famous small places, and the famous one of several.
  for (const line of text('tools/famous-places.csv').trim().split('\n').slice(1)) {
    const [name, lat, , , country] = line.split(',');
    const p = findPlaces(places, name)[0];
    assert.deepEqual([p?.name, p?.countryCode, p?.lat], [name, country, +lat], name);
  }
  assert.ok(text('places.csv').trim().split('\n').every((l) => l[0] === '#' || /^[^,]+,-?\d+\.\d{3},-?\d+\.\d{3},\d+(,[^,]+)?$/.test(l)));
  assert.equal(first(places, 'Mahabalipuram'), 'Mahabalipuram, Tamil Nadu');
  // Every name in the list leads to its town.
  for (const line of text('tools/other-names.csv').trim().split('\n').slice(1)) {
    const [typed, , country, region] = line.split(',');
    const p = findPlaces(places, typed)[0];
    assert.deepEqual([p?.countryCode, p?.region], [country, region], typed);
  }
});
