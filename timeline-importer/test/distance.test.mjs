// The distances in the film, checked without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFilm } from '../../js/film.js';
import { km, kmCount, kmText } from '../../js/geo.js';

const at = (name, lat, lng, extra) => ({ id: name + lng, name, lat, lng, ...extra });
const pune = at('Pune', 18.52, 73.86), mumbai = at('Mumbai', 18.94, 72.84), delhi = at('Delhi', 28.64, 77.22);
const trip = (stops, vehicles, more) => ({ title: 'Test', stops, legs: vehicles.map((vehicle, i) => ({ from: stops[i].id, to: stops[i + 1].id, vehicle })), ...more });

test('a flight counts the straight way over the globe', () => {
  const film = buildFilm(trip([mumbai, delhi], ['plane']));
  assert.ok(Math.abs(film.legs[0].km - km(mumbai, delhi)) < 1e-6);
  assert.equal(film.distance, film.legs[0].km);
});

test('the distance shows at every place but the first, for at least a second', () => {
  const many = Array.from({ length: 41 }, (_, i) => at(`Place ${i}`, 12 + i * 0.4, 76 + (i % 2)));
  for (const film of [buildFilm(trip([pune, mumbai, delhi], ['car', 'plane'])), buildFilm(trip(many, many.slice(1).map(() => 'car')))]) {
    const shown = new Map();
    for (let t = 0; t <= film.duration; t += 1 / 30) {
      const { arrived, scene, stop } = film.at(t);
      if (!arrived) continue;
      assert.ok(['stop', 'leg', 'rise'].includes(scene), `shown during ${scene}`);
      if (scene === 'stop') assert.equal(arrived.i, stop);
      assert.equal(arrived.km, film.legs[arrived.i - 1].km);
      shown.set(arrived.i, (shown.get(arrived.i) || 0) + 1 / 30);
    }
    assert.deepEqual([...shown.keys()], film.legs.map((_, i) => i + 1));
    for (const [i, seconds] of shown) assert.ok(seconds > 1, `place ${i}: only ${seconds} s`);
  }
});

test('no "+0 km" when a ride goes nowhere', () => {
  const film = buildFilm(trip([pune, { ...pune, id: 'again' }, mumbai], ['car', 'car']));
  for (let t = 0; t <= film.duration; t += 0.1) assert.notEqual(film.at(t).arrived?.i, 1);
});

test('distances are easy to read', () => {
  assert.deepEqual([4.23, 151.58, 1240.4, 123456].map(kmText), ['4.2', '152', '1,240', '1,23,456']);
  assert.deepEqual([kmCount(0, 900), kmCount(4.4, 900), kmCount(900, 900), kmCount(1.2, 4.2)], ['0', '4', '900', '1.2']);
});
