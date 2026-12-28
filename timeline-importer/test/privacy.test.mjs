// Home, work and street addresses must never end up in a trip, also when the file has no labels.
// Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readTimeline } from '../timeline-read.js';
import { buildTrip, buildTrips, suggestTrips } from '../timeline-trip.js';
import { buildRecap } from '../recap.js';
import { hiddenSpot } from '../timeline-privacy.js';
import { distanceKm, parsePlaces, townAt } from '../places.js';

const places = parsePlaces(readFileSync(new URL('../places.csv', import.meta.url), 'utf8'));
const json = (x) => new Blob([JSON.stringify(x)]);
const HOUR = 3600000;
const DAY = 24 * HOUR;
const START = Date.UTC(2026, 0, 5); // a Monday

const HOME = { lat: 12.93456, lng: 77.61234 };
const WORK = { lat: 12.98765, lng: 77.70321 };
const PARK = { lat: 12.9763, lng: 77.5929 };
const HAMPI = { lat: 15.335, lng: 76.46 };
const FORT = { lat: 15.3173, lng: 76.4722 };

/** Weeks of [place, start hour, end hour]: nights at home, days at work, a trip on days 20 to 22, a park on Sundays. */
function weeks(days) {
  const stays = [];
  for (let i = 0; i < days; i++) {
    if (i >= 20 && i < 23) stays.push([HAMPI, i * 24, i * 24 + 9], [FORT, i * 24 + 10, i * 24 + 20], [HAMPI, i * 24 + 21, i * 24 + 23.9]);
    else stays.push([HOME, i * 24, i * 24 + 8], [i % 7 === 6 ? PARK : WORK, i * 24 + 9, i * 24 + 13], [HOME, i * 24 + 14, i * 24 + 23.9]);
  }
  return stays;
}

const iso = (h) => new Date(START + h * HOUR).toISOString();
const deg = (p) => `${p.lat}°, ${p.lng}°`;
const e7 = (p) => ({ latitudeE7: Math.round(p.lat * 1e7), longitudeE7: Math.round(p.lng * 1e7) });
const near = (p, i) => ({ lat: p.lat + Math.sin(i) * 0.0003, lng: p.lng + Math.cos(i) * 0.0003 }); // a phone is never exact

const FORMATS = {
  android: (s) => ({ semanticSegments: s.map(([p, a, b], i) => ({ startTime: iso(a), endTime: iso(b), visit: { topCandidate: { semanticType: 'UNKNOWN', placeLocation: { latLng: deg(near(p, i)) } } } })) }),
  iphone: (s) => s.map(([p, a, b], i) => ({ startTime: iso(a), endTime: iso(b), visit: { topCandidate: { semanticType: 'Unknown', placeLocation: `geo:${near(p, i).lat},${near(p, i).lng}` } } })),
  takeout: (s) => ({ timelineObjects: s.map(([p, a, b], i) => ({ placeVisit: { location: { ...e7(near(p, i)), address: '221B Rose Villa, 5th Cross\nBengaluru' }, duration: { startTimestamp: iso(a), endTimestamp: iso(b) } } })) }),
  records: (s) => ({ locations: s.flatMap(([p, a, b]) => { const all = []; for (let h = a; h <= b; h += 0.25) all.push({ ...e7(near(p, h)), timestamp: iso(h) }); return all; }) }),
  'raw signals': (s) => ({ rawSignals: s.flatMap(([p, a, b]) => { const all = []; for (let h = a; h <= b; h += 0.25) all.push({ position: { LatLng: deg(near(p, h)), timestamp: iso(h) } }); return all; }) }),
  'path only': (s) => s.map(([p, a, b]) => ({ startTime: iso(a), endTime: iso(b), timelinePath: [0, (b - a) / 2, b - a].map((h) => ({ point: `geo:${near(p, h).lat},${near(p, h).lng}`, durationMinutesOffsetFromStartTime: String(h * 60) })) })),
  'moves only': (s) => ({ semanticSegments: s.slice(1).map(([p, a], i) => ({ startTime: iso(s[i][2]), endTime: iso(a), activity: { start: { latLng: deg(near(s[i][0], i)) }, end: { latLng: deg(near(p, i)) }, distanceMeters: 9000, topCandidate: { type: 'IN_BUS' } } })) }),
};

const day = (n) => new Date(START + n * DAY).toISOString().slice(0, 10);
function check(trip, secrets, what, least = 0.45) {
  assert.ok(trip.stops.length, what);
  assert.doesNotMatch(JSON.stringify(trip), /rose|221|5th/i, what);
  assert.ok(!JSON.stringify(trip).includes('hide'), what);
  for (const s of trip.stops) for (const p of secrets) assert.ok(distanceKm(s, p) > least, `${what}: ${s.name} is ${Math.round(distanceKm(s, p) * 1000)} m away`);
}

for (const [format, write] of Object.entries(FORMATS)) {
  test(`${format} without labels: home and work are never shown`, async () => {
    const h = await readTimeline(json(write(weeks(40))));
    const trips = suggestTrips(h, places);
    assert.ok(trips.length, 'the trip is still found');
    for (const size of ['few', 'normal', 'many']) {
      check(buildTrips(h, places, trips, { size }).trip, [HOME, WORK], 'the suggested trip');
      check(buildTrip(h, places, { size }).trip, [HOME, WORK], 'all days');
      for (const [a, b] of [[2, 2], [2, 4], [5, 6], [6, 6], [19, 24], [38, 39]]) check(buildTrip(h, places, { from: day(a), to: day(b), size }).trip, [HOME, WORK], `days ${a} to ${b}`);
    }
    check(buildRecap(h, places, trips, { year: 2026 }).trip, [HOME, WORK], 'the recap');
  });

  test(`${format} without labels, only a few days`, async () => {
    for (const days of [1, 2, 4]) {
      const h = await readTimeline(json(write(weeks(days))));
      for (const size of ['few', 'normal', 'many']) check(buildTrip(h, places, { size }).trip, [HOME], `${days} days`);
      const holiday = await readTimeline(json(write([[HOME, 0, 8], ...weeks(23).filter(([, a]) => a >= 480).map(([p, a, b]) => [p, a - 456, b - 456]), [HOME, 97, 99]])));
      check(buildTrip(holiday, places).trip, [HOME], 'a short holiday');
    }
  });
}

test('one labelled home is enough, wherever the label is', async () => {
  const label = { placeLocation: { latLng: deg(HOME) }, semanticType: 'HOME' };
  const moves = FORMATS['moves only'](weeks(3)).semanticSegments;
  const one = await readTimeline(json({ semanticSegments: [{ startTime: iso(0), endTime: iso(1), visit: { topCandidate: label } }, ...moves] }));
  check(buildTrip(one, places, { size: 'many' }).trip, [HOME], 'a label on a visit that is replaced');

  // Work is only labelled in the list of frequent places. The visits are short, and up to 1.5 km off.
  const off = (p, km) => ({ lat: p.lat + km / 111, lng: p.lng });
  const visits = [[PARK, 9, 10], [off(WORK, 0.4), 11, 12], [PARK, 13, 14], [off(HOME, 1.5), 15, 16], [off(WORK, -0.6), 17, 18], [PARK, 19, 20]];
  const file = FORMATS.android(visits);
  file.userLocationProfile = { frequentPlaces: [{ placeLocation: deg(HOME), label: 'HOME' }, { placeLocation: deg(WORK), label: 'WORK' }] };
  const h = await readTimeline(json(file));
  const { trip } = buildTrip(h, places, { size: 'many' });
  check(trip, [HOME, WORK], 'frequent places');
  check(trip, [off(HOME, 1.5), off(WORK, 0.4), off(WORK, -0.6)], 'visits near them', 0.2);
  assert.equal(h.visits.filter((v) => v.hide).length, 3);
});

test('visits around one home are all shown at one spot', async () => {
  const around = Array.from({ length: 12 }, (_, i) => [{ lat: HOME.lat + Math.sin(i) * 0.012, lng: HOME.lng + Math.cos(i) * 0.012 }, i * 4 + 1, i * 4 + 2]);
  const file = FORMATS.android([[HOME, 0, 0.5], ...around, [PARK, 60, 61]]);
  file.semanticSegments[0].visit.topCandidate.semanticType = 'INFERRED_HOME';
  const { trip } = buildTrip(await readTimeline(json(file)), places, { size: 'many' });
  check(trip, [HOME], 'around home');
  assert.ok(new Set(trip.stops.map((s) => `${s.lat},${s.lng}`)).size <= 2);
});

test('street addresses are not names, real places are', async () => {
  const visit = (location, i) => ({ placeVisit: { location: { ...e7({ lat: 12.9 + i * 0.03, lng: 77.6 }), ...location }, duration: { startTimestamp: iso(i * 2), endTimestamp: iso(i * 2 + 1) } } });
  const names = async (list) => (await readTimeline(json({ timelineObjects: list.map(visit) }))).visits.map((v) => v.name);
  assert.deepEqual(await names([
    { address: '221B Rose Villa, 5th Cross\nBengaluru' }, { name: '221B Rose Villa', address: '221B Rose Villa, 5th Cross\nBengaluru' }, { name: 'Rose Villa', address: 'Rose Villa, 5th Cross' },
    { name: '14 Hill Road' }, { name: 'Flat 12, Rose Villa' }, { name: 'H.No. 8-2-120/4' }, { name: '#45, 3rd Main' }, { name: 'Hauptstraße 5' }, { name: 'Rue Verte 12 B' }, { name: 12345 }, { name: '  ' },
  ]), Array(11).fill(null));
  const real = ['Cubbon Park', 'Taj Mahal', 'Munnar Tea Gardens', 'Phoenix Marketcity', 'Café de Flore', '東京タワー'];
  assert.deepEqual(await names(real.map((name) => ({ name, address: 'MG Road\nIndia' }))), real);
});

test('a hidden spot is never the real place', () => {
  let n = 1;
  const random = () => (n = (n * 16807) % 2147483647) / 2147483647; // the same numbers every time
  for (let i = 0; i < 50000; i++) {
    const place = { lat: random() * 130 - 60, lng: random() * 360 - 180 };
    const town = i % 10 ? null : townAt(places, place.lat, place.lng, { areas: true });
    const spot = hiddenSpot(place, town, false);
    if (town && spot.lat === town.lat && spot.lng === town.lng) continue; // the town's own middle says nothing
    const km = distanceKm(spot, place);
    assert.ok(km >= 0.5 && km < 3.5, `${km} km`);
  }
});

test('a local trip keeps its shape, but shows no place without a name exactly', async () => {
  let n = 1;
  const random = () => (n = (n * 16807) % 2147483647) / 2147483647; // the same numbers every time
  for (const [lat, lng] of [[HOME.lat, HOME.lng], [19.07, 72.83], [51.5, -0.12], [64.14, -21.9], [-33.87, 151.2]]) {
    for (const size of [0.02, 0.06, 0.12]) {
      for (let round = 0; round < 40; round++) {
        const spots = Array.from({ length: 6 }, () => ({ lat: lat + (random() - 0.5) * size, lng: lng + (random() - 0.5) * size }));
        const stays = [...spots, spots[0]].map((p, i) => [p, i * 2, i * 2 + 1]);
        const { trip } = buildTrip(await readTimeline(json(FORMATS.android(stays))), places, { size: 'many' });
        // A stop may land near another place by chance, which nobody can tell. It must not be near its own.
        for (const s of trip.stops) {
          const own = stays.find(([, a]) => Date.parse(iso(a)) === Date.parse(s.arrive))[0];
          assert.ok(distanceKm(s, own) > 0.2, `${lat} ${size}: ${s.name} is ${Math.round(distanceKm(s, own) * 1000)} m away`);
        }
        const shown = new Set(trip.stops.map((s) => `${s.lat},${s.lng}`));
        const apart = spots.every((p, i) => spots.every((q, j) => i === j || distanceKm(p, q) > 0.45));
        if (apart) assert.ok(shown.size >= new Set(trip.stops.map((s) => s.arrive)).size - 1, 'every place has its own spot');
        for (const s of trip.stops) assert.ok(Math.min(...spots.map((p) => distanceKm(p, s))) < 5.1, 'still close by');
      }
    }
  }
});

test("a friend's house is hidden the same way on every trip, and named places stay", async () => {
  const friend = { lat: 12.9121, lng: 77.6446 };
  const visits = [0, 1, 2, 3].flatMap((d) => [[HOME, d * 24, d * 24 + 8], [friend, d * 24 + 10, d * 24 + 11], [PARK, d * 24 + 13, d * 24 + 14], [HOME, d * 24 + 15, d * 24 + 23]]);
  const file = FORMATS.android(visits);
  file.semanticSegments.forEach((s, i) => { if (visits[i][0] === PARK) s.visit.topCandidate.name = 'Cubbon Park'; });
  const h = await readTimeline(json(file));
  const seen = new Set();
  for (const d of [0, 1, 2, 3]) {
    const { trip } = buildTrip(h, places, { from: day(d), to: day(d), size: 'many' });
    check(trip, [HOME, friend], 'a day', 0.25);
    assert.equal(trip.stops.length, 4);
    assert.ok(distanceKm(trip.stops[2], PARK) < 0.1);
    seen.add(`${trip.stops[1].lat},${trip.stops[1].lng}`);
  }
  assert.equal(seen.size, 1);
});
