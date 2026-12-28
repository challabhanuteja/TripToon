// Where photos appear in the film. Drawing itself is checked by tools/check.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFilm } from '../../js/film.js';
import { projector } from '../../js/geo.js';
import { mergeStop } from '../trip.js';

const towns = [['Delhi', 28.64, 77.22], ['Agra', 27.18, 78.01], ['Jaipur', 26.91, 75.79], ['Mumbai', 18.94, 72.84], ['Goa', 15.5, 73.83]];
const trip = (photos) => ({
  title: 'T',
  stops: towns.map(([name, lat, lng], i) => ({ id: `s${i}`, name, lat, lng, ...(photos && { photos: Array.from({ length: photos }, (_, j) => `p${i}${j}`) }) })),
  legs: ['car', 'train', 'plane', 'boat'].map((vehicle, i) => ({ from: `s${i}`, to: `s${i + 1}`, vehicle })),
});
const recap = () => {
  const stops = [['Pune', 18.52, 73.86]], chapters = [], legs = [];
  for (let c = 0; c < 6; c++) {
    chapters.push({ id: `c${c}`, name: `Trip ${c}`, from: `2026-0${c + 1}-01`, to: `2026-0${c + 1}-03`, quick: c > 3 });
    stops.push([`Town ${c}`, 10 + c * 3, 72 + c * 2, `c${c}`], ['Pune', 18.52, 73.86]);
  }
  const all = stops.map(([name, lat, lng, chapter], i) => ({ id: `s${i}`, name, lat, lng, ...(chapter && { chapter, photos: [`a${i}`, `b${i}`] }) }));
  for (let i = 1; i < all.length; i++) legs.push({ from: `s${i - 1}`, to: `s${i}`, vehicle: 'car' });
  return { title: 'T', stops: all, legs, recap: { year: 2026, chapters } };
};

for (const shape of ['tall', 'square', 'wide']) test(`${shape}: the place stays clear of its photos, and the camera never jumps`, () => {
  const film = buildFilm(trip(2), shape), [x, y, w, h] = film.photoBox, k = Math.min(...film.size) / 540;
  assert.equal(film.album.length, 10);
  let was = null;
  for (let t = 0; t < film.duration; t += 1 / 30) {
    const f = film.at(t), pr = projector(f.cam, film.size);
    if (f.photos.length) {
      assert.equal(f.scene, 'stop');
      const q = pr.point(...film.places[f.stop]);
      assert.ok(q[1] - y > h / 2 + 70 * k || x - q[0] > w / 2 + 80 * k, `at ${t}`);
      assert.ok(q[1] + 125 * k < film.size[1], 'room for the name and the distance');
    }
    if (was) assert.ok(Math.hypot(...pr.point(was.x, was.y).slice(0, 2).map((v, i) => v - film.size[i] / 2)) < 40 * k, `jump at ${t}`);
    was = f.cam;
  }
});
test('without photos nothing changes', () => {
  const film = buildFilm(trip(0));
  assert.equal(film.album.length, 0);
  assert.ok(film.scenes.every((s) => !s.photos));
});
test('a chosen length is kept, and many photos make room for the journey', () => {
  const film = buildFilm(trip(3), 'tall', { seconds: 30 });
  assert.ok(Math.abs(film.duration - 30) < 1);
  assert.ok(film.album.every((p) => p.to - p.from >= 0.85));
  assert.ok(film.scenes.filter((s) => s.type === 'leg').every((s) => s.length > 0.8));
});
test('recap: every trip shows a photo while it is told, also a small one', () => {
  for (const shape of ['tall', 'square', 'wide']) {
    const film = buildFilm(recap(), shape);
    assert.ok(film.duration <= 60.01);
    assert.equal(new Set(film.album.map((p) => p.stop)).size, 6);
    for (const p of film.album) for (const t of [p.from + 0.01, p.to - 0.01]) assert.equal(film.at(t).chapter.id, `c${(p.stop - 1) / 2}`);
  }
});
test('all together: small photos never cover each other and are gone before the end', () => {
  const film = buildFilm(recap(), 'tall', { together: true });
  assert.ok(film.album.length > 0);
  for (let t = 0; t < film.duration; t += 0.1) {
    const f = film.at(t), boxes = f.photos.map((p) => p.rect(t));
    if (boxes.length) assert.equal(f.scene, 'all');
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.ok(Math.abs(a[0] - b[0]) >= (a[2] + b[2]) / 2 || Math.abs(a[1] - b[1]) >= (a[3] + b[3]) / 2)));
  }
});
test('joining two places keeps the photos of both, three at most', () => {
  const t = trip(2), joined = mergeStop(t, 's1', 's0');
  assert.deepEqual(joined.stops[0].photos, ['p00', 'p01', 'p10']);
});
