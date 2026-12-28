// Draws one frame of the film: map, route, vehicle, names and credits.
import * as maplibregl from '../vendor/maplibre-gl.mjs';
import { MAP_CREDIT, SITE_URL } from '../config.js';
import { TILE, clamp, kmCount, kmText, lerp, projector, smooth, toLngLat } from './geo.js';
import { LOOKS } from './look.js';
import { drawPhotos, photosReady } from './photos.js';
import { mapStyle, useBundledSea } from './mapstyle.js';
import { keepTiles, keptTile } from './tiles.js';
import { VehicleRenderer } from './vehicles.js';

maplibregl.addProtocol('kept', keptTile);
const FONT = '"Baloo 2", "Noto Sans", system-ui, sans-serif';
const VEHICLE = 172;                          // size of the vehicle sprite's box, relative to a 540 wide frame
const pop = t => { t = clamp(t, 0, 1); return t === 0 ? 0 : 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2; };
const mix = (a, b, t) => `rgb(${[1, 3, 5].map(i => Math.round(lerp(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), t))).join()})`;

export class Stage {
  constructor(canvas, host, look = 'light') {
    this.look = LOOKS[look];
    this.canvas = canvas;
    this.host = host;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.vehicles = new VehicleRenderer(512);
    this.size = [540, 960];
    this.ratio = 1;
    Object.assign(host.style, { width: '540px', height: '960px' });
    this.map = new maplibregl.Map({
      container: host, style: mapStyle(look), center: [79, 21], zoom: 2.4, interactive: false, attributionControl: false,
      renderWorldCopies: true, fadeDuration: 0, pixelRatio: 1, transformRequest: keepTiles, maxTileCacheSize: 160, maxPitch: 60, canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
      transformConstrain: (center, zoom) => ({ center, zoom }),
    });
    this.tilesDown = false;
    this.map.on('error', e => {
      if (e.sourceId === 'tiles' && !this.map.getSource('tiles')?.vectorLayerIds && !this.tilesDown) { this.tilesDown = true; useBundledSea(this.map); }
    });
    this.ready = new Promise(r => { this.map.once('style.load', r); });
    this.map.on('idle', () => { if (!this.rendering) this.onmap?.(); });   // new map pieces arrived
  }
  // look: 'light' or 'dark'
  setLook(look) {
    if (this.look === LOOKS[look]) return;
    this.look = LOOKS[look];
    this.held = null;
    // Only the colours of each layer. Giving the map a whole new style would load the borders and the sea again.
    for (const { id, paint } of mapStyle(look).layers) for (const [name, value] of Object.entries(paint)) this.map.setPaintProperty(id, name, value);
  }
  // ratio = output pixels per map pixel
  resize(size, ratio) {
    if (this.size[0] === size[0] && this.size[1] === size[1] && this.ratio === ratio) return;
    this.size = size; this.ratio = ratio;
    Object.assign(this.host.style, { width: `${size[0]}px`, height: `${size[1]}px` });
    this.canvas.width = Math.round(size[0] * ratio); this.canvas.height = Math.round(size[1] * ratio);
    this.map.setPixelRatio(ratio); this.map.resize();
    this.vehicles.resize(Math.round(Math.min(...size) / 540 * VEHICLE * 2 * ratio));
  }
  aim(cam) {
    const [lng, lat] = toLngLat(cam.x, cam.y);
    this.map.jumpTo({ center: [lng, lat], zoom: cam.zoom, pitch: cam.pitch, bearing: cam.bearing });
    this.render();
  }
  render() { this.rendering = true; try { this.map.redraw(); } finally { this.rendering = false; } }
  settled() { return this.map.loaded() && this.map.areTilesLoaded(); }
  // Waits until the map has everything it needs for the current view.
  async settle(limit = 8000, signal) {
    const end = performance.now() + limit;
    while (!this.settled()) {
      // Drawing is the slow part, so only draw again once the missing pieces are here.
      do {
        signal?.throwIfAborted();
        if (performance.now() > end) { this.render(); return false; }
        await new Promise(r => { const m = new MessageChannel(); m.port1.onmessage = () => { m.port1.close(); r(); }; m.port2.postMessage(0); });
      } while (!this.map.areTilesLoaded());
      this.render();
    }
    return true;
  }
  // hold: a camera position that stays still. Its map and route are drawn once and used again.
  draw(film, t, { aimed = false, hold = null } = {}) {
    this.resize(film.size, this.ratio);
    const f = film.at(t);
    photosReady(film, t)?.then(() => this.onmap?.());            // a photo that is still opening shows a moment later
    if (!aimed) this.aim(f.cam);
    const c = this.ctx;
    const again = hold !== null && hold === this.held;
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1;
    c.drawImage(again ? this.base : this.map.getCanvas(), 0, 0, this.canvas.width, this.canvas.height);
    c.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    c.globalAlpha = 1; c.lineCap = c.lineJoin = 'round';
    const pr = projector(f.cam, this.size), k = Math.min(...this.size) / 540;
    if (!again) this.edges(pr, f.cam);
    if (!again && !film.paint) this.routes(film, f, pr, k);
    if (hold !== null && !again) {
      const b = this.base ??= document.createElement('canvas');
      b.width = this.canvas.width; b.height = this.canvas.height;
      b.getContext('2d', { alpha: false }).drawImage(this.canvas, 0, 0);
    }
    this.held = hold;
    if (film.paint) { film.paint(this, f, pr, k); return f; }      // a recap draws itself over the map
    this.pins(film, f, pr, k);
    if (f.photos.length) { const q = pr.point(...film.places[f.stop]); drawPhotos(this, f.photos, film.photoBox, [q[0], q[1] - 70 * k], k); }     // from above the vehicle, so the name stays free
    if (f.vehicle && f.vehicle.scale > 0.01) this.vehicle(f, pr, k);
    this.words(film, f, k);
    return f;
  }
  // A trip around the world is wider than the picture is, so there is room above and below the map.
  edges(pr, cam) {
    const c = this.ctx, [W, H] = this.size, top = pr.point(cam.x, 0)?.[1], bottom = pr.point(cam.x, 1)?.[1];
    if (top > 0) { c.fillStyle = this.look.map.sea; c.fillRect(0, 0, W, Math.min(H, top + 1)); }
    if (bottom < H) { c.fillStyle = this.look.map.ice; c.fillRect(0, bottom - 1, W, H - bottom + 1); }
  }
  blank() {                                    // nothing to play yet: a calm map of the world
    this.resize(this.size, this.ratio);
    this.aim({ x: 0.72, y: 0.44, zoom: 2.2, pitch: 0, bearing: 0 });
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.drawImage(this.map.getCanvas(), 0, 0, this.canvas.width, this.canvas.height);
    this.ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    this.credit(Math.min(...this.size) / 540);
  }
  stroke(lines, width, color, dash = []) {
    const c = this.ctx;
    c.lineWidth = width; c.strokeStyle = color; c.setLineDash(dash);
    for (const line of lines) { c.beginPath(); line.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.stroke(); }
    c.setLineDash([]);
  }
  routes(film, f, pr, k) {
    // Only what is near the screen, thinned to what the eye can see.
    const thin = points => {
      const out = [], min = 1.2 / pr.scale;
      let last = null;
      points.forEach((p, i) => { if (!last || i === points.length - 1 || Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) > min) { out.push(p); last = p; } });
      return out;
    };
    film.legs.forEach((leg, i) => {
      if (i > f.leg - 1) this.stroke(pr.path(thin(leg.path.points)), 3.2 * k, this.look.ahead, [1 * k, 8 * k]);
    });
    const gone = film.legs.flatMap((leg, i) => (i < f.leg ? leg.path.points : i === f.leg && f.done > 0 ? leg.path.before(f.done) : []));
    if (gone.length > 1) { const lines = pr.path(thin(gone)); this.stroke(lines, 9.5 * k, this.look.casing); this.stroke(lines, 5.5 * k, this.look.route); }
  }
  vehicle(f, pr, k) {
    const v = f.vehicle, ground = pr.point(v.x, v.y), air = pr.point(v.x, v.y, v.up * k);
    if (!ground || !air) return;
    const box = VEHICLE * 2 * k * v.scale * ground[2], c = this.ctx, look = { heading: v.heading, bearing: f.cam.bearing, pitch: Math.max(f.cam.pitch, 30), time: f.t, moving: v.moving };
    const lift = v.up * k;
    this.glow(ground, box, 1);
    c.globalAlpha = this.look.shadow;
    c.drawImage(this.vehicles.render(v.kind, { ...look, shadow: true }), ground[0] - box / 2 + (5 + lift * 0.12) * k, ground[1] - box / 2 + 4 * k, box, box);
    c.globalAlpha = 1;
    c.drawImage(this.vehicles.render(v.kind, look), air[0] - box / 2, air[1] - box / 2, box, box);
  }
  // On a dark map a vehicle stands in a soft pool of light, so its dark parts don't get lost.
  glow([x, y], box, alpha) {
    const rgb = this.look.glow, c = this.ctx, r = box * 0.42;
    if (!rgb) return;
    const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, `rgba(${rgb},.5)`); g.addColorStop(0.4, `rgba(${rgb},.3)`); g.addColorStop(0.7, `rgba(${rgb},.1)`); g.addColorStop(1, `rgba(${rgb},0)`);
    c.save();
    c.globalAlpha = alpha; c.translate(x, y); c.scale(1, 0.8); c.fillStyle = g;
    c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill();
    c.restore();
  }
  text(s, x, y, size, { weight = 700, color = this.look.ink, align = 'center', halo = 0, max = Infinity, steady = false } = {}) {
    const c = this.ctx;
    c.font = `${weight} ${size}px ${FONT}`; c.textAlign = align; c.textBaseline = 'middle';
    const w = c.measureText(s).width;
    if (w > max) c.font = `${weight} ${size * max / w}px ${FONT}`;
    if (steady) return this.steady(s, x, y, { color, halo });
    if (halo) { c.lineWidth = halo; c.strokeStyle = this.look.halo; c.strokeText(s, x, y); }
    c.fillStyle = color; c.fillText(s, x, y);
    return Math.min(w, max);
  }
  // For numbers that count up: every digit gets the same room, so the words around them don't shake.
  steady(s, x, y, { color, halo }) {
    const c = this.ctx, digit = c.measureText('0').width, parts = s.match(/\d|\D+/g).map(p => [p, /\d/.test(p) ? digit : c.measureText(p).width]), w = parts.reduce((sum, p) => sum + p[1], 0);
    const each = draw => { let at = x - w / 2; for (const [p, wide] of parts) { draw(p, at + wide / 2); at += wide; } };
    c.textAlign = 'center';
    if (halo) { c.lineWidth = halo; c.strokeStyle = this.look.halo; each((p, at) => c.strokeText(p, at, y)); }
    c.fillStyle = color; each((p, at) => c.fillText(p, at, y));
    return w;
  }
  pill(s, x, y, size, { fill = this.look.paper, color = this.look.ink, weight = 700, padX = 0.7, padY = 0.32, max = Infinity } = {}) {
    const c = this.ctx;
    c.font = `${weight} ${size}px ${FONT}`;
    let label = s;
    while (label.length > 2 && c.measureText(label).width > max) label = `${label.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
    const w = c.measureText(label).width + size * padX * 2, h = size * (1.15 + padY * 2);
    c.fillStyle = this.look.shade; c.beginPath(); c.roundRect(x - w / 2, y - h / 2 + size * 0.14, w, h, h / 2); c.fill();
    c.fillStyle = fill; c.beginPath(); c.roundRect(x - w / 2, y - h / 2, w, h, h / 2); c.fill();
    this.text(label, x, y + size * 0.07, size, { weight, color });
    return [w, h];
  }
  // In the far view a name sits below (1) or above (-1) its place, or stays away (0).
  // Decided once for the whole film, so names don't hop about while the camera moves.
  sides(film, k) {
    const c = this.ctx, cam = film.at(film.duration).cam, pr = projector(cam, this.size), n = film.places.length, taken = [], sides = [], seen = [], W = this.size[0];
    for (const i of film.places.map((_, i) => i).sort((a, b) => first(a) - first(b))) {
      const q = pr.point(...film.places[i]), name = film.trip.stops[i].name || 'Stop', size = 17 * k;
      sides[i] = 0;
      if (!q || seen.some(o => o[2] === name && Math.hypot(o[0] - q[0], o[1] - q[1]) < 30 * k)) continue;
      seen.push([q[0], q[1], name]);
      c.font = `700 ${size}px ${FONT}`;
      const w = Math.min(c.measureText(name).width, W * 0.62) + size * 1.4, h = size * 1.8, x = clamp(q[0], w / 2 + 14 * k, W - w / 2 - 14 * k);
      sides[i] = [1, -1].find(d => !taken.some(b => Math.abs(b[0] - x) < (b[2] + w) / 2 + 3 && Math.abs(b[1] - q[1] - d * 25 * k) < (b[3] + h) / 2 + 2)) || 0;
      if (sides[i]) taken.push([x, q[1] + sides[i] * 25 * k, w, h]);
    }
    function first(i) { return i === 0 ? -2 : i === n - 1 ? -1 : i; }
    return sides;
  }
  pins(film, f, pr, k) {
    const c = this.ctx, taken = [], [W, H] = this.size, n = film.places.length;
    // 1 in the far view, 0 up close, and in between while the camera dives or rises.
    const far = { intro: 1, dive: 1 - smooth(f.u), rise: smooth(f.u), end: 1 }[f.scene] ?? 0;
    if (far && this.sided !== film) { this.sided = film; this.side = this.sides(film, k); }
    const last = f.scene === 'rise' ? n - 1 : -1;               // the final name settles down as the camera leaves
    const order = film.places.map((_, i) => i).sort((a, b) => rank(a) - rank(b));
    function rank(i) { return i === f.stop ? -3 : i === 0 ? -2 : i === n - 1 ? -1 : i; }
    const seen = [], named = [], car = f.vehicle && f.vehicle.scale > 0.01 ? pr.point(f.vehicle.x, f.vehicle.y) : null;
    film.places.forEach((p, i) => {
      const q = pr.point(p[0], p[1]);
      if (!q || q[0] < -60 || q[0] > W + 60 || q[1] < -60 || q[1] > H + 60) return;
      const show = f.scene === 'intro' ? pop((f.since - 0.35 - 0.9 * i / n) / 0.4) : 1;
      if (show <= 0) return;
      const r = lerp(9.5, 7.5, far) * k * show, been = i <= f.reached;
      c.fillStyle = this.look.casing; c.beginPath(); c.arc(q[0], q[1], r * 1.45, 0, 7); c.fill();
      c.fillStyle = been ? this.look.route : this.look.dot; c.beginPath(); c.arc(q[0], q[1], r, 0, 7); c.fill();
      seen[i] = [q, show];
    });
    const cover = f.photos.length ? film.photoBox : null, covered = cover && smooth(Math.min(f.photos[0].age, f.photos[0].left) / 0.28);
    const plus = f.arrived && seen[f.arrived.i] && this.plus(f.arrived, seen[f.arrived.i][0], k);
    if (plus) taken.push(plus);                                 // other names make room for it
    for (const i of order) {
      if (!seen[i]) continue;
      const [q, show] = seen[i], here = i === f.stop || i === last, name = film.trip.stops[i].name || 'Stop';
      let grow = 0, seeing = 1;
      if (i === last) grow = 1 - smooth(f.u * 2.5);
      else if (here) {
        const quick = Math.max(5, f.length / 0.5), leave = i === n - 1 ? 1 : (1 - f.u) * quick;      // no slower at a long stop
        grow = smooth(Math.min(f.u * quick, leave));
        seeing = smooth(Math.min(i ? f.u * quick : 1, leave));
      } else if (car) {                                          // names step aside for the vehicle
        const gap = Math.hypot(q[0] - car[0], q[1] - car[1]) / k;
        seeing = lerp(1, clamp((gap - 62) / 34, 0, 1), clamp(f.vehicle.scale * 1.5, 0, 1));
      }
      const side = far ? this.side[i] : 1;
      if (far && i !== last) seeing *= side > 0 ? 1 : side < 0 ? smooth(Math.abs(2 * far - 1) * 2) : smooth(1 - far * 1.5);
      if (i === last && side <= 0) seeing *= side ? smooth(Math.abs(2 * far - 1) * 2) : smooth(2 - far * 2);
      if (named.some(o => o[2] === name && Math.hypot(o[0] - q[0], o[1] - q[1]) < 30 * k)) continue;   // a round trip names its start once
      if (seeing <= 0.01) continue;
      const size = (lerp(19, 17, far) + 9 * grow) * k * show, y = q[1] + (lerp(40, 25, far) + 8 * grow) * k * (side < 0 && far > 0.5 ? -1 : 1);
      c.font = `700 ${size}px ${FONT}`;
      const w = Math.min(c.measureText(name).width, W * 0.62) + size * 1.4, h = size * 1.8;
      const x = clamp(q[0], w / 2 + 14 * k, W - w / 2 - 14 * k);
      if (!here) seeing *= smooth((w / 2 - Math.abs(x - q[0])) / (36 * k)) * smooth((q[1] + 60 * k) / (50 * k));      // fades out as its place leaves the picture
      if (cover && !here && Math.abs(x - cover[0]) < (w + cover[2]) / 2 && Math.abs(y - cover[1]) < (h + cover[3]) / 2) seeing *= 1 - covered;
      // Fades as it gets close to a name that matters more, instead of blinking off.
      for (const b of taken) {
        if (b === plus && Math.hypot(plus[5] - q[0], plus[6] - q[1]) < 30 * k) continue;      // the number belongs to this very place
        const apart = Math.max(Math.abs(b[0] - x) - (b[2] + w) / 2, Math.abs(b[1] - y) - (b[3] + h) / 2);
        seeing *= 1 - b[4] * (1 - smooth(apart / ((far ? 3 : 26) * k)));
      }
      if (seeing <= 0.01) continue;
      named.push([q[0], q[1], name]);
      taken.push([x, y, w, h, Math.min(1, seeing * 1.5)]);
      c.globalAlpha = seeing;
      this.pill(name, x, y, size, { ...(here && { fill: mix(this.look.paper, this.look.yellow, grow), color: mix(this.look.ink, this.look.onYellow, grow) }), max: W * (cover && here && film.shape === 'wide' ? 0.36 : 0.62) });
    }
    c.globalAlpha = 1;
  }
  // The distance just travelled, under the name of the place. It bounces in while it counts up.
  plus({ km, since, left }, q, k) {
    const c = this.ctx, size = 36 * k, y = q[1] + 97 * k, grow = pop(since / 0.35), show = smooth(left / 0.2);
    if (grow <= 0 || show <= 0) return null;
    const words = part => `+${kmCount(km * part, km)} km`;
    c.save();
    c.globalAlpha = show; c.translate(q[0], y); c.scale(grow, grow);
    const w = this.text(words(smooth(since / 0.5)), 0, 0, size, { weight: 800, color: this.look.route, halo: 9 * k, steady: true });
    c.restore();
    return [q[0], y, w, size * 1.2, show, ...q];
  }
  credit(k) {
    const [W, H] = this.size;
    this.ctx.globalAlpha = 0.75;
    this.text(MAP_CREDIT, W - 10 * k, H - 12 * k, 10.5 * k, { weight: 500, align: 'right', halo: 2.5 * k });
    this.ctx.globalAlpha = 1;
  }
  words(film, f, k) {
    const [W, H] = this.size, c = this.ctx, top = H * (H > W ? 0.13 : 0.12), title = film.trip.title?.trim();
    this.credit(k);
    const titleIn = f.scene === 'intro' ? smooth(f.since / 0.5) : f.scene === 'dive' ? 1 - smooth(f.u * 2.5) : f.scene === 'end' ? smooth(f.since / 0.5) : 0;
    if (titleIn > 0) {
      c.globalAlpha = titleIn;
      if (title) this.text(title, W / 2, top - (1 - titleIn) * 14 * k, 50 * k, { weight: 800, halo: 11 * k, max: W * 0.86 });
      if (f.scene === 'end') {
        const { stops } = film.trip, n = stops.filter((s, i) => !stops.slice(0, i).some(o => o.name === s.name && km(o, s) < 100)).length;      // two towns can share a name
        this.text(`${n} ${n === 1 ? 'place' : 'places'} · ${kmText(film.distance)} km`, W / 2, top + 42 * k, 25 * k, { weight: 700, halo: 7 * k, max: W * 0.8 });
      }
      c.globalAlpha = 1;
    }
    if (f.scene === 'end') {                  // the small sign-off that brings new people to the site
      const a = smooth((f.since - 0.5) / 0.5);
      c.globalAlpha = a;
      const line = `Make your own: ${SITE_URL}`;
      c.font = `700 ${18 * k}px ${FONT}`;       // a long address gets smaller, never cut off
      this.pill(line, W / 2, H * (H > W ? 0.885 : 0.88) + (1 - a) * 10 * k, 18 * k * Math.min(1, W * 0.8 / c.measureText(line).width));
      c.globalAlpha = 1;
    }
  }
}
