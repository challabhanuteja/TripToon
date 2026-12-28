// The film as a pure function of time: film.at(seconds) says where the camera
// and the vehicle are. The preview and the saved video both use it.
import { TILE, clamp, km, lerp, smooth, toWorld } from './geo.js';
import { buildRecap } from './recap.js';
import { legPath } from './routes.js';

export const SHAPES = { tall: [540, 960], square: [720, 720], wide: [960, 540] };
const PITCH = 48, LONGEST = 62;               // seconds of travel and stops before things speed up

export class Path {
  constructor(points) {
    this.points = points;
    this.at = [0];
    for (let i = 1; i < points.length; i++) this.at.push(this.at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    this.length = this.at[this.at.length - 1];
  }
  index(d) { let a = 0, b = this.at.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (this.at[m] <= d) a = m; else b = m; } return a; }
  point(d) {
    d = clamp(d, 0, this.length);
    const i = this.index(d), p = this.points[i], q = this.points[i + 1] || p, len = (this.at[i + 1] ?? d) - this.at[i], t = len > 0 ? (d - this.at[i]) / len : 0;
    return [lerp(p[0], q[0], t), lerp(p[1], q[1], t)];
  }
  before(d) { return [...this.points.slice(0, this.index(clamp(d, 0, this.length)) + 1), this.point(d)]; }
}

export const bounds = points => points.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);

// seconds: how long the film should be, if someone chose that. together: only for a recap.
export function buildFilm(trip, shape = 'tall', { seconds = 0, together = false } = {}) {
  if (trip.recap) return buildRecap(trip, shape, { seconds: seconds || 60, together });
  const size = SHAPES[shape], [W, H] = size, { stops } = trip;
  const first = toWorld(stops[0].lng, stops[0].lat), places = [first], legs = [];
  let distance = 0;
  for (let i = 0; i < stops.length - 1; i++) {
    const { points, real } = legPath(stops[i], stops[i + 1], trip.legs[i].vehicle, places[i][0], i);
    const path = new Path(points), b = bounds(points), straight = km(stops[i], stops[i + 1]);
    const ends = Math.hypot(points[0][0] - points[points.length - 1][0], points[0][1] - points[points.length - 1][1]);
    const long = straight * (ends > 0 && real ? clamp(path.length / ends, 1, 6) : 1);
    distance += long;
    // Close enough to see the vehicle move, far enough to see where it goes.
    const fit = Math.min(Math.log2(W * 0.7 / (TILE * Math.max(b[2] - b[0], 1e-7))), Math.log2(H * 0.6 / (TILE * Math.max(b[3] - b[1], 1e-7))));
    legs.push({ path, km: long, vehicle: trip.legs[i].vehicle, zoom: clamp(fit + 0.75, 1.6, 13.2), run: clamp(2.5 + 0.42 * Math.log2(1 + long / 15), 2.5, 5.4) });
    places.push(points[points.length - 1]);
  }
  const all = bounds(legs.flatMap(l => l.path.points));
  const overview = {
    x: (all[0] + all[2]) / 2, y: (all[1] + all[3]) / 2, pitch: 0, bearing: 0,
    zoom: clamp(Math.min(Math.log2(W * 0.68 / (TILE * Math.max(all[2] - all[0], 1e-7))), Math.log2(H * 0.5 / (TILE * Math.max(all[3] - all[1], 1e-7)))), -0.6, 12.5),
  };
  // Only a trip around the world shows past the top or bottom edge of the map.
  const half = H / 2 / (TILE * 2 ** overview.zoom);
  overview.y = half >= 0.5 ? 0.5 : clamp(overview.y, half, 1 - half);

  const stopZoom = stops.map((_, i) => clamp(Math.max(legs[i - 1]?.zoom ?? 0, legs[i]?.zoom ?? 0) + 0.45, 4.6, 13.4));
  let hold = 1.1;
  const travel = legs.reduce((s, l) => s + l.run, 0) + hold * stops.length;
  // Even when someone asks for a long film, a short trip may only slow down so much.
  const k = seconds ? clamp((seconds - 9.4) / travel, 0, 2.2) : Math.min(1, LONGEST / travel);
  if (k !== 1) { hold *= k; for (const l of legs) l.run *= k; }

  // Scenes, one after another.
  const scenes = [], add = (type, length, extra) => { const last = scenes[scenes.length - 1], start = last ? last.start + last.length : 0; scenes.push({ type, start, length, ...extra }); };
  add('intro', 2.3); add('dive', 1.7);
  legs.forEach((_, i) => { add('stop', i ? hold : hold * 0.6, { i }); add('leg', legs[i].run, { i }); });
  add('stop', hold * 1.3, { i: stops.length - 1 }); add('rise', 1.8); add('end', 3.6);
  const duration = scenes[scenes.length - 1].start + scenes[scenes.length - 1].length;

  // Along a leg the zoom changes smoothly, and the vehicle keeps the same speed
  // on screen, so it neither crawls nor shoots off when the camera moves out.
  legs.forEach((leg, i) => {
    const z0 = stopZoom[i], z1 = stopZoom[i + 1], N = 240;
    leg.zoomAt = u => u < 0.5 ? lerp(z0, leg.zoom, smooth(u / 0.42)) : lerp(z1, leg.zoom, smooth((1 - u) / 0.42));
    leg.table = [0];
    for (let n = 1; n <= N; n++) { const u = (n - 0.5) / N; leg.table.push(leg.table[n - 1] + 2 ** -leg.zoomAt(u) * smooth(Math.min(u, 1 - u) / 0.22)); }
    const total = leg.table[N];
    leg.progress = u => { const f = clamp(u, 0, 1) * N, n = Math.min(N - 1, Math.floor(f)); return lerp(leg.table[n], leg.table[n + 1], f - n) / total; };
  });

  const stopCam = i => ({ x: places[i][0], y: places[i][1], zoom: stopZoom[i], pitch: PITCH, bearing: 0 });
  // Moves between two cameras so the picture grows around a fixed point.
  const between = (a, b, t) => {
    const s = smooth(t), zoom = lerp(a.zoom, b.zoom, s);
    const k = Math.abs(a.zoom - b.zoom) < 0.05 ? s : (2 ** -zoom - 2 ** -a.zoom) / (2 ** -b.zoom - 2 ** -a.zoom);
    return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), zoom, pitch: lerp(a.pitch, b.pitch, s), bearing: 0 };
  };
  const heading = (path, d, zoom) => {
    const w = Math.min(26 / (TILE * 2 ** zoom), path.length * 0.2), a = path.point(d - w), b = path.point(d + w);
    return Math.atan2(b[0] - a[0], a[1] - b[1]) * 180 / Math.PI;
  };
  const kmBefore = i => legs.slice(0, i).reduce((s, l) => s + l.km, 0);

  function at(t) {
    t = clamp(t, 0, duration);
    const scene = scenes.findLast(s => t >= s.start) || scenes[0], u = clamp((t - scene.start) / scene.length, 0, 1), since = t - scene.start;
    const f = { t, scene: scene.type, u, since, left: duration - t, vehicle: null, leg: -1, done: 0, stop: -1, reached: -1, km: 0 };
    if (scene.type === 'intro') f.cam = { ...overview, zoom: overview.zoom - 0.12 * (1 - smooth(u)) };
    else if (scene.type === 'dive') f.cam = between(overview, stopCam(0), u);
    else if (scene.type === 'rise' || scene.type === 'end') {
      f.cam = scene.type === 'rise' ? between(stopCam(stops.length - 1), overview, u) : overview;
      f.leg = legs.length; f.reached = stops.length - 1; f.km = distance;
      if (scene.type === 'rise') f.vehicle = pose(legs.length - 1, 1, f.cam.zoom, 1 - smooth(u * 2.2));
    } else if (scene.type === 'stop') {
      const { i } = scene;
      f.cam = stopCam(i); f.stop = i; f.reached = i; f.leg = i; f.km = kmBefore(i);
      // At a stop the old vehicle shrinks away and the next one pops up.
      const next = Math.min(i, legs.length - 1), was = Math.max(0, i - 1), change = i > 0 && i < legs.length;
      if (!change) f.vehicle = pose(i ? was : 0, i ? 1 : 0, f.cam.zoom, i ? 1 : smooth(u * 2));
      else if (legs[was].vehicle === legs[next].vehicle) { f.vehicle = pose(next, 0, f.cam.zoom, 1); f.vehicle.heading = turn(pose(was, 1, f.cam.zoom, 1).heading, f.vehicle.heading, smooth((u - 0.35) / 0.65)); }
      else f.vehicle = u < 0.5 ? pose(was, 1, f.cam.zoom, 1 - smooth((u - 0.2) / 0.3)) : pose(next, 0, f.cam.zoom, smooth((u - 0.5) / 0.35));
    } else {
      const { i } = scene, leg = legs[i], p = leg.progress(u), d = p * leg.path.length, zoom = leg.zoomAt(u);
      // The camera follows a softened version of the path, so winding roads don't shake it.
      const reach = W * 0.16 / (TILE * 2 ** zoom), soft = Math.min(reach, d, leg.path.length - d);
      let x = 0, y = 0;
      for (let k = -3; k <= 3; k++) { const q = leg.path.point(d + soft * k / 3); x += q[0] / 7; y += q[1] / 7; }
      f.cam = { x, y, zoom, pitch: PITCH, bearing: 0 };
      f.leg = i; f.done = d; f.reached = i; f.km = kmBefore(i) + leg.km * p;
      f.vehicle = pose(i, p, zoom, 1);
      f.vehicle.moving = smooth(Math.min(u, 1 - u) / 0.15);
    }
    return f;
  }
  const turn = (a, b, t) => a + ((((b - a) % 360) + 540) % 360 - 180) * t;
  function pose(i, p, zoom, scale) {
    const leg = legs[i], d = p * leg.path.length, [x, y] = leg.path.point(d), px = leg.path.length * TILE * 2 ** leg.zoom;
    return { kind: leg.vehicle, x, y, scale, moving: 0, heading: heading(leg.path, d, zoom), up: leg.vehicle === 'plane' ? Math.min(120, px * 0.16) * Math.sin(Math.PI * clamp(p, 0, 1)) ** 0.8 : 0 };
  }
  return { size, shape, trip, places, legs, scenes, duration, distance, at };
}
