// Works out the line each leg follows. Land vehicles use real roads when the
// free routing service answers, and a gentle curve when it does not.
import { ROUTERS } from '../config.js';
import { km, toLngLat, toWorld } from './geo.js';
import { seaWay } from './sea.js';

const PROFILE = { car: 'drive', bike: 'drive', auto: 'drive', bus: 'drive', bicycle: 'cycle', walk: 'walk', boat: 'sea' };
const LIMIT_KM = { drive: 4000, cycle: 800, walk: 200, sea: Infinity };
const D = Math.PI / 180;
const cache = new Map();
let queue = Promise.resolve();
const nap = ms => new Promise(r => setTimeout(r, ms));

// The service allows one request a second.
function polite(job) {
  const result = queue.then(job);
  queue = result.catch(() => {}).then(() => nap(1100));
  return result;
}
const keyOf = (a, b, profile) => [profile, a.lng, a.lat, b.lng, b.lat].map(v => (typeof v === 'number' ? v.toFixed(4) : v)).join(',');
const profileFor = (a, b, vehicle) => { const p = PROFILE[vehicle]; return p && km(a, b) <= LIMIT_KM[p] ? p : null; };

// Drops points too close to the line to be seen, which keeps long roads light.
function tidy(line) {
  const xs = line.map(p => p[0]), ys = line.map(p => p[1]), span = a => a.reduce((m, v) => Math.max(m, v), -Infinity) - a.reduce((m, v) => Math.min(m, v), Infinity);
  const limit = Math.max(span(xs), span(ys), 1e-5) / 2500, keep = new Uint8Array(line.length), todo = [[0, line.length - 1]];
  keep[0] = keep[line.length - 1] = 1;
  while (todo.length) {
    const [i, j] = todo.pop(), [ax, ay] = line[i], dx = line[j][0] - ax, dy = line[j][1] - ay, len = dx * dx + dy * dy;
    let far = 0, at = -1;
    for (let k = i + 1; k < j; k++) {
      const t = len ? Math.min(1, Math.max(0, ((line[k][0] - ax) * dx + (line[k][1] - ay) * dy) / len)) : 0, d = Math.hypot(line[k][0] - ax - t * dx, line[k][1] - ay - t * dy);
      if (d > far) { far = d; at = k; }
    }
    if (far > limit) { keep[at] = 1; todo.push([i, at], [at, j]); }
  }
  return line.filter((_, i) => keep[i]);
}

export function roadNow(a, b, vehicle) {
  const p = profileFor(a, b, vehicle);
  return (p && cache.get(keyOf(a, b, p))) || null;
}
// Fetches a road if it is worth fetching. Resolves true when something new arrived.
export async function loadRoad(a, b, vehicle, stillWanted = () => true) {
  const profile = profileFor(a, b, vehicle), key = profile && keyOf(a, b, profile);
  if (!profile || cache.has(key) || km(a, b) < 0.05) return false;
  if (profile === 'sea') {
    try { cache.set(key, (await seaWay(a, b))?.map(p => toLngLat(p[0], p[1])) || null); return Boolean(cache.get(key)); } catch { return false; }
  }
  return polite(async () => {
    if (cache.has(key) || !stillWanted()) return false;
    try {
      const r = await fetch(`${ROUTERS[profile]}${a.lng.toFixed(5)},${a.lat.toFixed(5)};${b.lng.toFixed(5)},${b.lat.toFixed(5)}?overview=${km(a, b) < 500 ? 'full' : 'simplified'}&geometries=geojson`, { signal: AbortSignal.timeout(12000) });
      if (r.status === 429 || r.status >= 500) return false;                 // try again another time
      const route = (await r.json()).routes?.[0];
      const line = route?.geometry?.coordinates;
      // A detour many times longer than the straight line looks wrong, so skip it.
      cache.set(key, line?.length > 1 && route.distance / 1000 < km(a, b) * 6 + 5 ? Object.assign(tidy(line), { km: route.distance / 1000 }) : null);
      return Boolean(cache.get(key));
    } catch { return false; }
  });
}

const lineKm = line => line.slice(1).reduce((sum, [lng, lat], i) => sum + km({ lng: line[i][0], lat: line[i][1] }, { lng, lat }), 0);

function greatCircle(a, b, n = 96) {
  const v = p => [Math.cos(p.lat * D) * Math.cos(p.lng * D), Math.cos(p.lat * D) * Math.sin(p.lng * D), Math.sin(p.lat * D)];
  const A = v(a), B = v(b), w = Math.acos(Math.min(1, Math.max(-1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])));
  if (w < 1e-4 || w > 3.1) return [[a.lng, a.lat], [b.lng, b.lat]];
  return Array.from({ length: n + 1 }, (_, i) => {
    const f = i / n, p = Math.sin((1 - f) * w) / Math.sin(w), q = Math.sin(f * w) / Math.sin(w), x = p * A[0] + q * B[0], y = p * A[1] + q * B[1], z = p * A[2] + q * B[2];
    return [Math.atan2(y, x) / D, Math.atan2(z, Math.hypot(x, y)) / D];
  });
}

// World points for one leg. startX keeps the line on the same copy of the world
// as the leg before it, so trips across the Pacific go the short way round.
// km is the one distance used everywhere: what the road service says, else the length of
// the sea route, else the straight way over the globe.
export function legPath(a, b, vehicle, startX, index) {
  const road = roadNow(a, b, vehicle);
  let line = road ? [[a.lng, a.lat], ...road, [b.lng, b.lat]] : null;
  if (!line && (vehicle === 'plane' || km(a, b) > 1500)) line = greatCircle(a, b);
  const out = [];
  let px = startX;
  const push = (lng, lat) => { const p = toWorld(lng, lat); p[0] += Math.round(px - p[0]); px = p[0]; out.push(p); };
  if (line) for (const p of line) push(p[0], p[1]);
  else {
    push(a.lng, a.lat); push(b.lng, b.lat);
    const [A, B] = out, bend = (index % 2 ? -1 : 1) * 0.12, cx = (A[0] + B[0]) / 2 + (B[1] - A[1]) * bend, cy = (A[1] + B[1]) / 2 - (B[0] - A[0]) * bend;
    out.length = 0;
    for (let i = 0; i <= 60; i++) { const t = i / 60, u = 1 - t; out.push([u * u * A[0] + 2 * u * t * cx + t * t * B[0], u * u * A[1] + 2 * u * t * cy + t * t * B[1]]); }
  }
  return { points: out, km: road ? road.km ?? lineKm(line) : km(a, b) };
}
