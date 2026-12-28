// The film of a recap, checked without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFilm } from '../../js/film.js';
import { tidyRecap } from '../../js/recap.js';
import { removeStop } from '../trip.js';

// n trips out from home, each with its own places.
function year(n, places = 2, quickAfter = 20) {
  const home = i => ({ id: `h${i}`, name: 'Bengaluru', lat: 12.97, lng: 77.59 }), stops = [home(0)], chapters = [];
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < places; k++) stops.push({ id: `p${i}-${k}`, name: `Place ${i}-${k}`, lat: 14 + (i * 7 % 17) + k * 0.4, lng: 73 + (i * 5 % 13), chapter: `c${i}` });
    stops.push(home(i + 1));
    chapters.push({ id: `c${i}`, name: `Trip ${i}`, from: '2026-03-01', to: '2026-03-04', ...(i >= quickAfter && { quick: true }) });
  }
  return { title: 'My 2026', stops, legs: stops.slice(1).map((s, i) => ({ from: stops[i].id, to: s.id, vehicle: ['car', 'train', 'plane'][i % 3] })), recap: { year: 2026, chapters } };
}
const jump = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) * 512 * 2 ** Math.min(a.zoom, b.zoom);

test('about a minute, however many trips', () => {
  for (const n of [6, 14, 20, 60]) for (const shape of ['tall', 'square', 'wide']) {
    const film = buildFilm(year(n), shape);
    assert.ok(Math.abs(film.duration - 60) < 0.01, `${n} trips: ${film.duration}`);
  }
  assert.ok(buildFilm(year(1, 1), 'tall').duration < 30);
});

test('nothing jumps, and a still picture really is still', () => {
  for (const n of [1, 14, 60]) {
    const film = buildFilm(year(n), 'tall');
    let last = film.at(0), stills = 0, frames = 0;
    for (let t = 0; t <= film.duration; t += 1 / 60, frames++) {
      const f = film.at(t);
      for (const v of Object.values(f.cam)) assert.ok(Number.isFinite(v));
      assert.ok(jump(f.cam, last.cam) < 60 && Math.abs(f.cam.zoom - last.cam.zoom) < 0.25, `camera jumps at ${t}`);
      if (f.still) { stills++; if (f.still === last.still) assert.deepEqual(f.cam, last.cam); }
      if (f.vehicle && last.vehicle && f.vehicle.scale > 0.2 && last.vehicle.scale > 0.2) assert.ok(jump({ ...f.vehicle, zoom: f.cam.zoom }, { ...last.vehicle, zoom: f.cam.zoom }) < 60, `vehicle jumps at ${t}`);
      last = f;
    }
    assert.ok(stills > frames * 0.4);
  }
});

test('taking a trip out leaves no empty ride at home', () => {
  const trip = year(3, 1), left = tidyRecap(removeStop(trip, 'p1-0'));
  assert.deepEqual(left.recap.chapters.map(c => c.id), ['c0', 'c2']);
  assert.deepEqual(left.stops.map(s => s.name), ['Bengaluru', 'Place 0-0', 'Bengaluru', 'Place 2-0', 'Bengaluru']);
  left.legs.forEach((l, i) => assert.deepEqual([l.from, l.to], [left.stops[i].id, left.stops[i + 1].id]));
});

test('all trips together: same length, everyone starts and gets home', () => {
  for (const n of [2, 14, 60]) for (const seconds of [30, 60, 90]) {
    const film = buildFilm(year(n), 'tall', { seconds, together: true });
    assert.ok(Math.abs(film.duration - seconds) < 0.01);
    let last = film.at(0);
    for (let t = 0; t <= film.duration; t += 1 / 60) {
      const f = film.at(t);
      assert.ok(jump(f.cam, last.cam) < 60 && Math.abs(f.cam.zoom - last.cam.zoom) < 0.25, `camera jumps at ${t}`);
      if (f.still && f.still === last.still) assert.deepEqual(f.cam, last.cam);
      last = f;
    }
    assert.equal(film.at(5).vehicles.length, Math.min(n, 20));
    const end = film.scenes.at(-1).start;
    for (const l of film.legs) assert.ok(l.end > l.start && l.end <= end);
  }
});

test('a chosen length', () => {
  for (const seconds of [30, 60, 90]) assert.ok(Math.abs(buildFilm(year(14), 'tall', { seconds }).duration - seconds) < 0.01);
  const { recap, ...plain } = year(3);
  for (const seconds of [30, 60, 90]) assert.ok(Math.abs(buildFilm(plain, 'tall', { seconds }).duration - seconds) < 1.5);
  assert.ok(buildFilm({ ...plain, stops: plain.stops.slice(0, 2), legs: plain.legs.slice(0, 1) }, 'tall', { seconds: 90 }).duration < 30);
});

test('the very last moment works for every length', () => {
  for (let n = 1; n <= 25; n++) for (const seconds of [30, 60, 90]) for (const together of [false, true]) {
    const film = buildFilm(year(n), 'tall', { seconds, together });
    assert.equal(film.at(film.duration).scene, 'end');
    assert.equal(film.at(film.duration + 1).scene, 'end');
  }
});
