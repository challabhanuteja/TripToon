// The film of a recap, checked without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFilm } from '../../js/film.js';
import { projector } from '../../js/geo.js';
import { legChapters, tidyRecap } from '../../js/recap.js';
import { moveStop, removeStop } from '../trip.js';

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
    assert.equal(film.at(5).vehicles.length, n);      // every trip has its own vehicle
    const end = film.scenes.at(-1).start;
    for (const l of film.legs) assert.ok(l.end > l.start && l.end <= end);
  }
});

test('a chosen length, up to five minutes', () => {
  for (const seconds of [30, 60, 90, 180, 300]) assert.ok(Math.abs(buildFilm(year(14), 'tall', { seconds }).duration - seconds) < 0.01);
  const { recap, ...plain } = year(3);
  for (const seconds of [30, 60, 90, 180, 300]) assert.ok(Math.abs(buildFilm(plain, 'tall', { seconds }).duration - seconds) < 0.5);
  // Sharing one picture for five minutes would make every trip crawl.
  assert.ok(Math.abs(buildFilm(year(14), 'tall', { seconds: 300, together: true }).duration - 90) < 0.01);
});

test('a short trip in a long film never crawls, freezes or jumps', () => {
  const { recap, ...plain } = year(1);
  for (const vehicle of ['car', 'plane', 'walk']) for (const seconds of [30, 90, 300]) {
    const short = { ...plain, stops: plain.stops.slice(0, 2), legs: [{ ...plain.legs[0], vehicle }] }, film = buildFilm(short, 'tall', { seconds });
    assert.ok(film.duration < 200);
    let last = film.at(0);
    for (let t = 1 / 30; t < film.duration; t += 1 / 30) {
      const f = film.at(t);
      assert.ok(jump(f.cam, last.cam) < 40 && Math.abs(f.cam.zoom - last.cam.zoom) < 0.25, `camera jumps at ${t}`);
      if (f.scene === 'leg' && last.scene === 'leg' && f.u > 0.25 && f.u < 0.75) assert.ok(jump({ ...f.vehicle, zoom: f.cam.zoom }, { ...last.vehicle, zoom: f.cam.zoom }) > 1, `the vehicle crawls at ${t}`);
      last = f;
    }
    for (const s of film.scenes) if (s.type === 'stop') assert.ok(s.length < 4);
  }
});

test('the very last moment works for every length', () => {
  for (let n = 1; n <= 25; n++) for (const seconds of [30, 60, 90, 300]) for (const together of [false, true]) {
    const film = buildFilm(year(n), 'tall', { seconds, together });
    assert.equal(film.at(film.duration).scene, 'end');
    assert.equal(film.at(film.duration + 1).scene, 'end');
  }
});

// Bhanu's rule: a vehicle never leaves the picture while it is on its way.
test('every vehicle stays in the picture', () => {
  const far = year(14);
  Object.assign(far.stops.find(s => s.id === 'p6-0'), { lat: 48.86, lng: 2.35 });
  Object.assign(far.stops.find(s => s.id === 'p6-1'), { lat: 40.7, lng: -74 });
  const { recap, ...plain } = far;
  for (const [name, trip, options] of [['together', far, { together: true }], ['together, near', year(5), { together: true }], ['one by one', far, {}], ['ordinary', { ...plain, stops: plain.stops.slice(12, 24), legs: plain.legs.slice(12, 23) }, {}]])
    for (const shape of ['tall', 'square', 'wide']) for (const seconds of [15, 30, 60, 90, 300]) {
      const film = buildFilm(trip, shape, { ...options, seconds }), [w, h] = film.size;
      let fastest = 0, last = null;
      for (let t = 0; t <= film.duration; t += 1 / 20) {
        const f = film.at(t), pr = projector(f.cam, film.size);
        if (last !== null && f.scene === 'all') fastest = Math.max(fastest, Math.abs(f.cam.zoom - last) * 20);
        last = f.cam.zoom;
        for (const v of f.vehicles || (f.vehicle ? [f.vehicle] : [])) {
          if (v.scale < 0.05) continue;
          const q = pr.point(v.x, v.y);
          assert.ok(q && q[0] > 8 && q[0] < w - 8 && q[1] > 8 && q[1] < h - 8, `${name}, ${shape}, ${seconds} s: ${v.kind} at ${q} of ${w} x ${h}, ${t.toFixed(1)} s, ${f.scene}`);
        }
      }
      if (process.env.SHOW) console.log(name, shape, seconds, 'fastest zoom', fastest.toFixed(2), 'still from', film.scenes[1].still?.toFixed(1));
    }
});

test('all together is one gentle step back, without a jerk', () => {
  for (const n of [2, 14, 60]) for (const seconds of [30, 60, 90]) {
    const film = buildFilm(year(n), 'tall', { seconds, together: true });
    let zoom = film.at(0).cam.zoom, speed = 0;
    for (let i = 1; i <= film.duration * 30; i++) {
      const next = film.at(i / 30).cam.zoom, now = (next - zoom) * 30;
      assert.ok(now < 1e-6, `zooms in again at ${i / 30}`);
      assert.ok(now > -0.8 && Math.abs(now - speed) * 30 < 0.4, `jerks at ${i / 30}: ${speed} to ${now}`);
      zoom = next; speed = now;
    }
  }
});

test('one by one: the kilometres of every trip can be read before the next one', () => {
  for (const n of [3, 14, 40]) for (const seconds of [30, 60]) {
    const film = buildFilm(year(n), 'tall', { seconds });
    for (const id of new Set(film.scenes.filter(v => v.type === 'trip' || v.type === 'more').map(v => v.chapter.id))) {
      const mine = film.scenes.filter(v => v.chapter?.id === id), end = mine.at(-1).start + mine.at(-1).length, there = Math.max(...mine[0].chapter.legs.map(l => l.end));
      assert.ok(end - there > (seconds === 60 ? 0.3 : 0.15), `${id} of ${n} in ${seconds} s: ${end - there}`);
    }
  }
});

test('a trip stays in one piece, and a trip without a ride is not counted', () => {
  const trip = year(5), away = trip.stops.findIndex(s => s.chapter), id = trip.stops[away].id;
  let moved = trip;
  for (let to = away + 1; to < away + 5; to++) {
    moved = tidyRecap(moveStop(moved, id, to));
    const owner = legChapters(moved), runs = owner.filter((c, i) => c !== owner[i - 1]);
    assert.equal(runs.length, new Set(owner).size);
    assert.deepEqual(new Set(owner), new Set(moved.recap.chapters.map(c => c.id)));
  }
});

test('a vehicle that goes back the way it came turns round smoothly', () => {
  const stops = [['Bengaluru', 12.97, 77.59], ['Mysuru', 12.3, 76.65, 'a'], ['Bengaluru', 12.97, 77.59], ['Chennai', 13.08, 80.27, 'b'], ['Bengaluru', 12.97, 77.59]].map(([name, lat, lng, chapter], i) => ({ id: `s${i}`, name, lat, lng, ...(chapter && { chapter }) }));
  const trip = { title: '', stops, legs: stops.slice(1).map((s, i) => ({ from: stops[i].id, to: s.id, vehicle: 'car' })), recap: { year: 2026, chapters: ['a', 'b'].map(id => ({ id, name: id, from: '2026-03-01', to: '2026-03-02' })) } };
  const film = buildFilm(trip, 'tall', { seconds: 60 });
  let last = null;
  for (let t = 0; t < film.duration; t += 1 / 120) {
    const v = film.at(t).vehicle, way = v && ((v.heading - (last?.heading ?? v.heading) + 540) % 360 + 360) % 360 - 180;
    if (v) assert.ok(Math.abs(way) < 40, `turns ${way} at ${t}`);
    last = v;
  }
});
