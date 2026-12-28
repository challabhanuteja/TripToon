// The film as a pure function of time: film.at(seconds) says where the camera
// and the vehicle are. The preview and the saved video both use it.
import { TILE, clamp, lerp, smooth, toWorld } from './geo.js';
import { buildRecap } from './recap.js';
import { MOST, showing } from './photos.js';
import { legPath } from './routes.js';

export const SHAPES = { tall: [540, 960], square: [720, 720], wide: [960, 540] };
const PITCH = 48, LONGEST = 62;               // seconds of travel and stops before things speed up
const FASTEST = 4.6;                          // most zoom levels per second
// In a long film the camera rides closer to the vehicle, so it keeps moving briskly instead of crawling.
const CLOSER = 4, CLOSEST = 14.4, CLOSER_HIGH = 1.5;          // most zoom levels closer. Less in the air and at sea, where there is little to see.
const SLOWEST = 2.2;                          // once the camera is that close, how much slower than usual things may get
const PHOTO = 1.7, PHOTO_LEAST = 0.9, PHOTOS_EXTRA = 30;       // seconds for one photo, and the most that photos add to a film
// At a stop with photos the place makes room for them: how far it moves from the middle, as a part of the picture,
// and the box for the photos: middle, width and height, as parts of the picture too.
const ALBUM = {
  tall: { move: [0, 0.14], box: [0.5, 0.275, 0.85, 0.45] },
  square: { move: [0, 0.22], box: [0.5, 0.265, 0.8, 0.44] },
  wide: { move: [-0.21, 0], box: [0.745, 0.49, 0.43, 0.82] },
};
const ROAD = 20, VIEW = 86;                   // how far, in map pixels, bends are evened out for the vehicle and the camera

export class Path {
  constructor(points) {
    this.points = points;
    this.at = [0];
    for (let i = 1; i < points.length; i++) this.at.push(this.at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    this.length = this.at[this.at.length - 1];
    this.sum = [[0, 0]];                       // running total of position, for quick averages
    for (let i = 1; i < points.length; i++) { const len = this.at[i] - this.at[i - 1], s = this.sum[i - 1]; this.sum.push([s[0] + (points[i][0] + points[i - 1][0]) / 2 * len, s[1] + (points[i][1] + points[i - 1][1]) / 2 * len]); }
  }
  index(d) { let a = 0, b = this.at.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (this.at[m] <= d) a = m; else b = m; } return a; }
  point(d) {
    d = clamp(d, 0, this.length);
    const i = this.index(d), p = this.points[i], q = this.points[i + 1] || p, len = (this.at[i + 1] ?? d) - this.at[i], t = len > 0 ? (d - this.at[i]) / len : 0;
    return [lerp(p[0], q[0], t), lerp(p[1], q[1], t)];
  }
  total(d) { const i = this.index(d), p = this.points[i], q = this.point(d), len = d - this.at[i], s = this.sum[i]; return [s[0] + (p[0] + q[0]) / 2 * len, s[1] + (p[1] + q[1]) / 2 * len]; }
  // The average position within reach of d. It irons out small bends, and shrinks to the exact point at both ends.
  soft(d, reach) {
    d = clamp(d, 0, this.length);
    const w = Math.min(reach, d, this.length - d);
    if (w <= this.length * 1e-6) return this.point(d);
    const a = this.total(d - w), b = this.total(d + w);
    return [(b[0] - a[0]) / (2 * w), (b[1] - a[1]) / (2 * w)];
  }
  before(d) { return [...this.points.slice(0, this.index(clamp(d, 0, this.length)) + 1), this.point(d)]; }
}

const turn = (a, b, t) => a + ((((b - a) % 360) + 540) % 360 - 180) * t;
export const bounds = points => points.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);

// seconds: how long the film should be, if someone chose that. together: only for a recap.
export function buildFilm(trip, shape = 'tall', { seconds = 0, together = false } = {}) {
  if (trip.recap) return buildRecap(trip, shape, { seconds, together });
  const size = SHAPES[shape], [W, H] = size, { stops } = trip;
  const first = toWorld(stops[0].lng, stops[0].lat), places = [first], legs = [];
  let distance = 0;
  for (let i = 0; i < stops.length - 1; i++) {
    const { points, km: long } = legPath(stops[i], stops[i + 1], trip.legs[i].vehicle, places[i][0], i);
    const path = new Path(points), b = bounds(points);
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

  // The pace of the whole film: 1 is the usual one, 2 takes twice as long. Sets how long everything lasts and how close the camera is.
  const usual = legs.map(l => ({ zoom: l.zoom, run: l.run, closer: Math.min(l.vehicle === 'plane' || l.vehicle === 'boat' ? CLOSER_HIGH : CLOSER, CLOSEST - l.zoom) }));
  let stopZoom = [], hold = 0, perPhoto = 0;
  // Many photos in a short film: every place shows fewer of them, and each one a little shorter.
  const countPhotos = most => stops.reduce((n, s) => n + Math.min(most, s.photos?.length || 0), 0), photoRoom = seconds ? seconds * 0.25 : PHOTOS_EXTRA;
  let most = MOST;
  while (most > 1 && countPhotos(most) * PHOTO_LEAST > photoRoom) most--;
  const photosAt = i => stops[i].photos?.slice(0, most) || [], photoTime = i => (photosAt(i).length ? photosAt(i).length * perPhoto + 0.3 : 0);
  const swoop = (least, i) => clamp(Math.abs(stopZoom[i] - overview.zoom) * 1.5 / FASTEST, least, 3);
  const setPace = pace => {
    const zoomIn = usual.map(l => clamp(Math.log2(pace), 0, l.closer));
    legs.forEach((leg, i) => { leg.zoom = usual[i].zoom + zoomIn[i]; });
    stopZoom = stops.map((_, i) => clamp(Math.max(legs[i - 1]?.zoom ?? 0, legs[i]?.zoom ?? 0) + 0.45, 4.6, Math.min(CLOSEST, 13.4 + Math.max(0, Math.log2(pace)))));
    // A big change of zoom, such as from a street to a flight, gets more time so it doesn't rush.
    legs.forEach((leg, i) => { leg.run = Math.max(usual[i].run, Math.max(stopZoom[i] - leg.zoom, stopZoom[i + 1] - leg.zoom) * 1.5 / 0.42 / FASTEST) * Math.min(pace, SLOWEST * 2 ** zoomIn[i]); });
    hold = 1.1 * Math.min(pace, SLOWEST);
    perPhoto = Math.min(PHOTO * clamp(pace, 0.6, 1.4), photoRoom / Math.max(1, countPhotos(most)));
    return legs.reduce((s, l) => s + l.run, 0) + hold * (stops.length - 0.1);
  };
  const whole = pace => setPace(pace) + 5.9 + swoop(1.7, 0) + swoop(1.8, stops.length - 1) + stops.reduce((s, _, i) => s + photoTime(i), 0);
  if (!seconds) setPace(Math.min(1, LONGEST / setPace(1)));
  else {
    // Even when someone asks for a long film, a short trip only gets as long as it stays lively.
    let slow = 0.001, fast = SLOWEST * 2 ** CLOSER;
    if (whole(fast) > seconds) { for (let n = 0; n < 40; n++) { const pace = (slow + fast) / 2; if (whole(pace) > seconds) fast = pace; else slow = pace; } setPace(slow); }
  }

  // Scenes, one after another.
  const scenes = [], add = (type, length, extra) => { const last = scenes[scenes.length - 1], start = last ? last.start + last.length : 0; scenes.push({ type, start, length, ...extra }); };
  add('intro', 2.3); add('dive', swoop(1.7, 0));
  legs.forEach((_, i) => { add('stop', (i ? hold : hold * 0.6) + photoTime(i), { i, photos: photoTime(i) }); add('leg', legs[i].run, { i }); });
  add('stop', hold * 1.3 + photoTime(stops.length - 1), { i: stops.length - 1, photos: photoTime(stops.length - 1) }); add('rise', swoop(1.8, stops.length - 1)); add('end', 3.6);
  const duration = scenes[scenes.length - 1].start + scenes[scenes.length - 1].length;

  // Every photo with its moment in the film. A new one lands on top of the one before.
  const album = [], aside = [];
  scenes.forEach((s, n) => {
    if (!s.photos) return;
    photosAt(s.i).forEach((id, j) => album.push({ id, stop: s.i, from: s.start + 0.1 + j * perPhoto, to: s.start + s.photos + 0.1 }));
    const reach = o => Math.min(1.3, o.length * 0.48);
    aside.push({ from: s.start - reach(scenes[n - 1]), start: s.start, end: s.start + s.length, to: s.start + s.length + reach(scenes[n + 1]) });
  });
  const spot = ALBUM[shape], photoBox = [spot.box[0] * W, spot.box[1] * H, spot.box[2] * W, spot.box[3] * H];
  // Moves the camera a little, so the place stands beside its photos instead of behind them.
  const stepAside = (cam, t) => {
    const by = aside.reduce((sum, a) => sum + (t <= a.from || t >= a.to ? 0 : t < a.start ? smooth((t - a.from) / (a.start - a.from)) : t <= a.end ? 1 : smooth((a.to - t) / (a.to - a.end))), 0);
    if (!by) return cam;
    const sx = spot.move[0] * W * by, sy = spot.move[1] * H * by, far = 1.5 * H, cos = Math.cos(cam.pitch * Math.PI / 180), sin = Math.sin(cam.pitch * Math.PI / 180), world = TILE * 2 ** cam.zoom;
    const y = sy * far / (cos * far + sy * sin), x = sx * (far - y * sin) / far;
    return { ...cam, x: cam.x - x / world, y: cam.y - y / world };
  };

  const heading = (path, d, zoom) => {
    const reach = ROAD / (TILE * 2 ** zoom), w = Math.min(26 / (TILE * 2 ** zoom), path.length * 0.2), a = path.soft(d - w, reach), b = path.soft(d + w, reach);
    return Math.atan2(b[0] - a[0], a[1] - b[1]) * 180 / Math.PI;
  };
  // Along a leg the zoom changes smoothly, and the vehicle keeps the same speed
  // on screen, so it neither crawls nor shoots off when the camera moves out.
  legs.forEach((leg, i) => {
    const z0 = stopZoom[i], z1 = stopZoom[i + 1], N = Math.max(360, Math.round(leg.run * 40));
    leg.zoomAt = u => u < 0.5 ? lerp(z0, leg.zoom, smooth(u / 0.42)) : lerp(z1, leg.zoom, smooth((1 - u) / 0.42));
    // Speed is measured along the evened-out road, so tight bends don't make it stutter.
    const { path } = leg, M = clamp(path.points.length, 400, 3000), reach = ROAD / (TILE * 2 ** leg.zoom), far = [0];
    for (let m = 1, was = path.point(0); m <= M; m++) { const q = path.soft(path.length * m / M, reach); far.push(far[m - 1] + Math.max(Math.hypot(q[0] - was[0], q[1] - was[1]), path.length / M * 0.3)); was = q; }
    const table = [0]; let parts = [0];
    for (let n = 1; n <= N; n++) { const u = (n - 0.5) / N; table.push(table[n - 1] + 2 ** -leg.zoomAt(u) * smooth(Math.min(u, 1 - u) / 0.22)); }
    for (let n = 1, m = 0; n <= N; n++) {
      const want = table[n] / table[N] * far[M];
      while (m < M - 1 && far[m + 1] < want) m++;
      parts.push(far[M] ? Math.min(1, (m + (want - far[m]) / (far[m + 1] - far[m])) / M) : n / N);
    }
    const read = (list, u) => { const f = clamp(u, 0, 1) * N, n = Math.min(N - 1, Math.floor(f)); return lerp(list[n], list[n + 1], f - n); };
    // Averages a list over a moment. With pinned, both ends keep their exact value.
    const even = (list, pinned, seconds = 0.3) => list.map((_, n) => { const wide = Math.round(seconds * N / leg.run), w = pinned ? Math.min(wide, n, N - n) : wide; let sum = 0; for (let j = -w; j <= w; j++) sum += list[clamp(n + j, 0, N)]; return sum / (2 * w + 1); });
    parts = even(parts, true);
    leg.progress = u => read(parts, u);
    // Which way the vehicle faces, evened out over time so it steers instead of twitching.
    const faces = [];
    for (let n = 0; n <= N; n++) { const h = heading(path, parts[n] * path.length, leg.zoomAt(n / N)); faces.push(n ? turn(faces[n - 1], h, 1) : h); }
    const calm = even(even(faces));
    leg.heading = u => read(calm, u);
    // The camera follows a calmer line than the vehicle, so winding roads don't shake it.
    const line = parts.map((p, n) => {
      const d = p * path.length, r = Math.min(VIEW / (TILE * 2 ** leg.zoomAt(n / N)), d, path.length - d), q = [0, 0];
      for (let k = -2; k <= 2; k++) { const s = path.soft(d + r * k / 4, r / 2); q[0] += s[0] / 5; q[1] += s[1] / 5; }
      return q;
    });
    const calmer = (points, ...seconds) => { const [xs, ys] = [0, 1].map(k => seconds.reduce((list, t) => even(list, true, t), points.map(q => q[k]))); return u => [read(xs, u), read(ys, u)]; };
    leg.look = calmer(line, 0.3, 0.3);
    leg.place = calmer(parts.map((p, n) => path.soft(p * path.length, ROAD / (TILE * 2 ** leg.zoomAt(n / N)))), 0.12, 0.12);
  });

  const stopCam = i => ({ x: places[i][0], y: places[i][1], zoom: stopZoom[i], pitch: PITCH, bearing: 0 });
  // Moves between two cameras so the picture grows around a fixed point.
  const between = (a, b, t) => {
    const s = smooth(t), zoom = lerp(a.zoom, b.zoom, s);
    const k = Math.abs(a.zoom - b.zoom) < 0.05 ? s : (2 ** -zoom - 2 ** -a.zoom) / (2 ** -b.zoom - 2 ** -a.zoom);
    return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), zoom, pitch: lerp(a.pitch, b.pitch, s), bearing: 0 };
  };
  // The "+230 km" under a place's name: it pops as the vehicle gets there. After a very short stop it stays a moment longer.
  const arrivals = scenes.flatMap(s => (s.type === 'stop' && s.i && legs[s.i - 1].km >= 0.05 ? [{ i: s.i, km: legs[s.i - 1].km, from: s.start, till: s.start + Math.max(s.length, 1.1) }] : []));
  const arrivedAt = t => { const a = arrivals.findLast(a => t >= a.from && t < a.till); return a ? { i: a.i, km: a.km, since: t - a.from, left: a.till - t } : null; };
  const kmBefore = i => legs.slice(0, i).reduce((s, l) => s + l.km, 0);

  function at(t) {
    t = clamp(t, 0, duration);
    const scene = scenes.findLast(s => t >= s.start) || scenes[0], u = clamp((t - scene.start) / scene.length, 0, 1), since = t - scene.start;
    const f = { t, scene: scene.type, u, since, left: duration - t, vehicle: null, leg: -1, done: 0, stop: -1, reached: -1, km: 0, arrived: arrivedAt(t) };
    if (scene.type === 'intro') f.cam = { ...overview, zoom: overview.zoom - 0.12 * (1 - smooth(u)) };
    else if (scene.type === 'dive') f.cam = between(overview, stopCam(0), u);
    else if (scene.type === 'rise' || scene.type === 'end') {
      f.cam = scene.type === 'rise' ? between(stopCam(stops.length - 1), overview, u) : overview;
      f.leg = legs.length; f.reached = stops.length - 1; f.km = distance;
      if (scene.type === 'rise') f.vehicle = pose(legs.length - 1, 1, 1 - smooth(u * 2.2));
    } else if (scene.type === 'stop') {
      // The vehicle waits for the photos, then the usual change of vehicle follows.
      const { i } = scene, u = clamp((since - scene.photos) / (scene.length - scene.photos), 0, 1);
      f.cam = stopCam(i); f.stop = i; f.reached = i; f.leg = i; f.km = kmBefore(i);
      // At a stop the old vehicle shrinks away and the next one pops up.
      const next = Math.min(i, legs.length - 1), was = Math.max(0, i - 1), change = i > 0 && i < legs.length;
      if (!change) f.vehicle = pose(i ? was : 0, i ? 1 : 0, i ? 1 : smooth(u * 2));
      else if (legs[was].vehicle === legs[next].vehicle) { f.vehicle = pose(next, 0, 1); f.vehicle.heading = turn(pose(was, 1, 1).heading, f.vehicle.heading, smooth((u - 0.35) / 0.65)); }
      else f.vehicle = u < 0.5 ? pose(was, 1, 1 - smooth((u - 0.2) / 0.3)) : pose(next, 0, smooth((u - 0.5) / 0.35));
    } else {
      const { i } = scene, leg = legs[i], p = leg.progress(u), d = p * leg.path.length, zoom = leg.zoomAt(u);
      const [x, y] = leg.look(u);
      f.cam = { x, y, zoom, pitch: PITCH, bearing: 0 };
      f.leg = i; f.done = d; f.reached = i; f.km = kmBefore(i) + leg.km * p;
      f.vehicle = pose(i, p, 1, u);
      f.vehicle.moving = smooth(Math.min(u, 1 - u) / 0.15);
    }
    f.length = scene.length;
    f.photos = showing(album, t);
    f.cam = stepAside(f.cam, t);
    return f;
  }
  function pose(i, p, scale, u = p) {
    const leg = legs[i], [x, y] = leg.place(u), px = leg.path.length * TILE * 2 ** leg.zoom;
    return { kind: leg.vehicle, x, y, scale, moving: 0, heading: leg.heading(u), up: leg.vehicle === 'plane' ? Math.min(120, px * 0.16) * Math.sin(Math.PI * clamp(p, 0, 1)) ** 0.8 : 0 };
  }
  return { size, shape, trip, places, legs, scenes, duration, distance, album, photoBox, at };
}
