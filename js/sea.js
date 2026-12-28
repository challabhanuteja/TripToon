// Finds a way over the sea between two places, so boats don't cross land.
// It draws the bundled coastline on a small grid, looks for the shortest wet way, then smooths it.
import { TILE, toWorld } from './geo.js';

const GRID = 360;                              // squares along the longer side
let coast = null;
const loadCoast = () => coast ??= fetch(new URL('../data/ocean.json', import.meta.url)).then(r => r.json()).then(o => o.features.flatMap(f => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)).flat().map(ring => ring.map(p => toWorld(p[0], p[1]))))
  .catch(e => { coast = null; throw e; });

function grid(rings, [x0, y0, x1, y1], step) {
  const w = Math.ceil((x1 - x0) / step), h = Math.ceil((y1 - y0) / step), wet = new Uint8Array(w * h), rows = Array.from({ length: h }, () => []);
  for (const shift of [-1, 0, 1]) {              // the sea repeats on both sides of the world
    if (x1 < shift || x0 > shift + 1) continue;
    for (const ring of rings) for (let i = 1; i < ring.length; i++) {
      const [ax, ay] = ring[i - 1], [bx, by] = ring[i];
      const top = Math.max(0, Math.ceil((Math.min(ay, by) - y0) / step - 0.5)), end = Math.min(h - 1, Math.ceil((Math.max(ay, by) - y0) / step - 0.5) - 1);
      for (let r = top; r <= end; r++) rows[r].push(ax + shift + (y0 + (r + 0.5) * step - ay) / (by - ay) * (bx - ax));
    }
  }
  rows.forEach((xs, r) => {
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) for (let c = Math.max(0, Math.ceil((xs[i] - x0) / step - 0.5)); c < w && x0 + (c + 0.5) * step < xs[i + 1]; c++) wet[r * w + c] = 1;
  });
  return { w, h, wet };
}

// Shortest way from square a to square b. Squares beside land cost more, so boats keep off the coast.
function search({ w, h, wet }, a, b) {
  const cost = new Float64Array(w * h).fill(Infinity), from = new Int32Array(w * h).fill(-1), heap = [];
  const guess = i => Math.hypot(i % w - b % w, Math.floor(i / w) - Math.floor(b / w));
  const add = (i, f) => { let k = heap.push([f, i]) - 1; while (k) { const up = (k - 1) >> 1; if (heap[up][0] <= heap[k][0]) break; [heap[up], heap[k]] = [heap[k], heap[up]]; k = up; } };
  const take = () => {
    const first = heap[0], last = heap.pop();
    if (heap.length) { heap[0] = last; for (let k = 0; ;) { let n = 2 * k + 1; if (n >= heap.length) break; if (n + 1 < heap.length && heap[n + 1][0] < heap[n][0]) n++; if (heap[k][0] <= heap[n][0]) break; [heap[n], heap[k]] = [heap[k], heap[n]]; k = n; } }
    return first[1];
  };
  const done = new Uint8Array(w * h);
  cost[a] = 0; add(a, guess(a));
  while (heap.length) {
    const i = take();
    if (i === b) { const way = []; for (let n = b; n >= 0; n = from[n]) way.push(n); return way.reverse(); }
    if (done[i]) continue;
    done[i] = 1;
    const x = i % w, y = Math.floor(i / w);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy, n = ny * w + nx;
      if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= w || ny >= h || !wet[n] || (dx && dy && !(wet[y * w + nx] && wet[ny * w + x]))) continue;
      const shore = (nx > 0 && !wet[n - 1]) || (nx < w - 1 && !wet[n + 1]) || (ny > 0 && !wet[n - w]) || (ny < h - 1 && !wet[n + w]);
      const c = cost[i] + Math.hypot(dx, dy) * (shore ? 2.5 : 1);
      if (c < cost[n]) { cost[n] = c; from[n] = i; add(n, c + guess(n)); }
    }
  }
  return null;
}

// World points from a to b over the sea, or null when there is no sensible way.
export async function seaWay(a, b) {
  const rings = await loadCoast(), A = toWorld(a.lng, a.lat), B = toWorld(b.lng, b.lat);
  B[0] += Math.round(A[0] - B[0]);
  const far = Math.hypot(A[0] - B[0], A[1] - B[1]);
  for (const room of [0.6, 2.5]) {               // look nearby first, then further round
    const pad = Math.max(far * room, 20 / (TILE * 2 ** 9)), box = [Math.min(A[0], B[0]) - pad, Math.max(0.02, Math.min(A[1], B[1]) - pad), Math.max(A[0], B[0]) + pad, Math.min(0.98, Math.max(A[1], B[1]) + pad)];
    const step = Math.max(box[2] - box[0], box[3] - box[1]) / GRID, g = grid(rings, box, step), { w, h, wet } = g;
    // The nearest water to a port. Places far inland have none.
    const port = p => {
      const px = (p[0] - box[0]) / step - 0.5, py = (p[1] - box[1]) / step - 0.5, reach = Math.min(40, Math.ceil(far * 0.25 / step) + 2);
      let best = -1, near = reach;
      for (let y = Math.max(0, Math.floor(py - reach)); y <= Math.min(h - 1, py + reach); y++) for (let x = Math.max(0, Math.floor(px - reach)); x <= Math.min(w - 1, px + reach); x++) {
        const d = Math.hypot(x - px, y - py);
        if (wet[y * w + x] && d < near) { near = d; best = y * w + x; }
      }
      return best;
    };
    const s = port(A), e = port(B), way = s >= 0 && e >= 0 ? search(g, s, e) : null;
    if (!way) continue;
    // Straighten the stairs of the grid: go as far as the water allows, then round the corners.
    const at = i => [i % w, Math.floor(i / w)], clear = (i, j) => {
      const [ax, ay] = at(i), [bx, by] = at(j), n = Math.ceil(Math.hypot(bx - ax, by - ay) * 2);
      for (let k = 0; k <= n; k++) {
        const x = Math.round(ax + (bx - ax) * k / n), y = Math.round(ay + (by - ay) * k / n);
        if (!wet[y * w + x] || (k > 2 && k < n - 2 && !(wet[y * w + Math.min(w - 1, x + 1)] && wet[y * w + Math.max(0, x - 1)] && wet[Math.min(h - 1, y + 1) * w + x] && wet[Math.max(0, y - 1) * w + x]))) return false;
      }
      return true;
    };
    let line = [A], k = 0;
    const put = i => { const [x, y] = at(i); line.push([box[0] + (x + 0.5) * step, box[1] + (y + 0.5) * step]); };
    put(way[0]);
    while (k < way.length - 1) { let j = way.length - 1; while (j > k + 1 && !clear(way[k], way[j])) j--; k = j; put(way[k]); }
    line.push(B);
    for (let r = 0; r < 3; r++) line = line.flatMap((p, i) => { const q = line[i + 1]; return !q ? [p] : i === 0 ? [p, mid(p, q, 0.75)] : i === line.length - 2 ? [mid(p, q, 0.25)] : [mid(p, q, 0.25), mid(p, q, 0.75)]; });
    return line;
  }
  return null;
}

// Which places are by the sea. The coastline is a simplified one, so this only says "near the coast", nothing finer.
const BY_THE_SEA = 7;                         // km
const shore = new Map(), spotOf = p => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;
/** true, false, or undefined until findCoast has looked at this place. */
export const byTheSea = p => shore.get(spotOf(p));
/** Looks up every place that is not known yet. Resolves true when there was something new. */
export async function findCoast(places) {
  const todo = places.filter(p => !shore.has(spotOf(p)));
  if (!todo.length) return false;
  const rings = await loadCoast();
  for (const p of todo) shore.set(spotOf(p), isNear(rings, p));
  return true;
}
function isNear(rings, p) {
  const [x, y] = toWorld(p.lng, p.lat), limit = BY_THE_SEA / (40075 * Math.cos(p.lat * Math.PI / 180));
  let wet = false;                               // small islands are missing from the coastline, so they look like open sea
  for (const ring of rings) for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1], [bx, by] = ring[i], dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    if ((ay > y) !== (by > y) && x < ax + (y - ay) / dy * dx) wet = !wet;
    if (Math.min(ay, by) - limit > y || Math.max(ay, by) + limit < y) continue;
    const t = len ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
    if (Math.hypot(x - ax - t * dx, y - ay - t * dy) < limit) return true;
  }
  return wet;
}
const mid = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
