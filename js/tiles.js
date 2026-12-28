// Keeps map pieces in memory. The preview, the "getting ready" step and the saved video
// all share them, so nothing is downloaded twice and saving never waits on the network for long.

const kept = new Map(), sizes = new Map(), MAX_BYTES = 150e6, AT_ONCE = 16;
const queue = [];
let running = 0, wanted = 0, finished = 0, bytes = 0;

function next() {
  while (running < AT_ONCE && queue.length) {
    const job = queue.shift();
    running++;
    job().finally(() => { running--; finished++; next(); });
  }
}
async function download(url) {
  for (let go = 0; ; go++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (r.status === 404 || r.status === 204) return new ArrayBuffer(0);
      if (!r.ok) throw new Error(`Map answered ${r.status}`);
      return await r.arrayBuffer();
    } catch (e) { if (go) throw e; }
  }
}
function trim() {                               // forget the pieces unused for longest
  for (const url of kept.keys()) {
    if (bytes <= MAX_BYTES) return;
    if (sizes.has(url)) { bytes -= sizes.get(url); sizes.delete(url); kept.delete(url); }
  }
}
function get(url) {
  let p = kept.get(url);
  if (p) { kept.delete(url); kept.set(url, p); return p; }      // most recently used goes last
  wanted++;
  p = new Promise((ok, no) => { queue.push(() => download(url).then(ok, no)); });
  p.then(b => { sizes.set(url, b.byteLength); bytes += b.byteLength; trim(); }, () => kept.delete(url));
  kept.set(url, p);
  next();
  return p;
}
// Answers MapLibre's requests for kept:// addresses (see stage.js).
export const keptTile = async ({ url }) => ({ data: (await get(url.slice(7))).slice(0) });

// MapLibre asks this for every request; only map pieces go through the store.
// The download starts here, because MapLibre may drop the request when the view moves on.
export function keepTiles(url, type) {
  if (type !== 'Tile' || !url.startsWith('https://')) return { url };
  get(url);
  return { url: `kept://${url}` };
}
export const waiting = () => running + queue.length;
export const counts = () => ({ wanted, finished });
