// Map maths. "World" coordinates are web mercator with the whole world 1 wide.
export const TILE = 512;
const D = Math.PI / 180;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const toWorld = (lng, lat) => {
  const s = Math.sin(clamp(lat, -84, 84) * D);
  return [lng / 360 + 0.5, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
};
export const toLngLat = (x, y) => [(x - 0.5) * 360, Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / D];
export function km(a, b) {
  const h = Math.sin((b.lat - a.lat) * D / 2) ** 2 + Math.cos(a.lat * D) * Math.cos(b.lat * D) * Math.sin((b.lng - a.lng) * D / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
// A distance the way people read it: 1,240 or, for short ones, 4.2
export const kmText = d => (d >= 9.95 ? Math.round(d).toLocaleString('en-IN') : d.toFixed(1));
// The same while it counts up to a total: whole numbers all the way, unless the total itself has a decimal.
export const kmCount = (now, total) => (total >= 9.95 ? Math.round(now).toLocaleString('en-IN') : now.toFixed(1));

// The same tilted camera MapLibre uses, so drawings land exactly on the map.
// cam = { x, y (world), zoom, pitch, bearing }, size = [w, h] in map pixels.
export function projector(cam, [w, h]) {
  const scale = TILE * 2 ** cam.zoom, dist = 1.5 * h;           // MapLibre's default field of view
  const cp = Math.cos(cam.pitch * D), sp = Math.sin(cam.pitch * D), cb = Math.cos(cam.bearing * D), sb = Math.sin(cam.bearing * D);
  // up = height above the ground, in map pixels at the screen centre
  const view = (wx, wy, up = 0) => {
    const dx = (wx - cam.x) * scale, dy = (wy - cam.y) * scale;
    const rx = dx * cb + dy * sb, ry = -dx * sb + dy * cb;
    return [rx, ry * cp - up * sp, dist - ry * sp - up * cp];
  };
  const screen = v => [w / 2 + v[0] * dist / v[2], h / 2 + v[1] * dist / v[2], dist / v[2]];
  const near = dist * 0.12;
  return {
    scale, view, near,
    point: (wx, wy, up) => { const v = view(wx, wy, up); return v[2] < near ? null : screen(v); },
    // Screen polylines for a world path, cut where it passes behind the camera.
    path(points) {
      const out = []; let line = null, prev = null;
      const cut = (a, b) => { const t = (near - a[2]) / (b[2] - a[2]); return screen([lerp(a[0], b[0], t), lerp(a[1], b[1], t), near]); };
      for (const p of points) {
        const v = view(p[0], p[1], p[2] || 0), ok = v[2] >= near;
        if (ok) {
          if (!line) { line = []; out.push(line); if (prev) line.push(cut(prev, v)); }
          line.push(screen(v));
        } else if (line) { line.push(cut(prev, v)); line = null; }
        prev = v;
      }
      return out;
    },
  };
}
