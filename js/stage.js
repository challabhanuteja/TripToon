// Draws one frame of the film: map, route, vehicle, names and credits.
import * as maplibregl from '../vendor/maplibre-gl.mjs';
import { MAP_CREDIT, SITE_URL } from '../config.js';
import { TILE, clamp, projector, smooth, toLngLat } from './geo.js';
import { mapStyle, useBundledSea } from './mapstyle.js';
import { keepTiles, keptTile } from './tiles.js';
import { VehicleRenderer } from './vehicles.js';

maplibregl.addProtocol('kept', keptTile);
const FONT = '"Baloo 2", "Noto Sans", system-ui, sans-serif', INK = '#17303a', ROUTE = '#ff3d5a', YELLOW = '#ffc61a';
const VEHICLE = 172;                          // size of the vehicle sprite's box, relative to a 540 wide frame
const pop = t => { t = clamp(t, 0, 1); return t === 0 ? 0 : 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2; };

export class Stage {
  constructor(canvas, host) {
    this.canvas = canvas;
    this.host = host;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.vehicles = new VehicleRenderer(512);
    this.size = [540, 960];
    this.ratio = 1;
    Object.assign(host.style, { width: '540px', height: '960px' });
    this.map = new maplibregl.Map({
      container: host, style: mapStyle(), center: [79, 21], zoom: 2.4, interactive: false, attributionControl: false,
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
    if (f.vehicle && f.vehicle.scale > 0.01) this.vehicle(f, pr, k);
    this.words(film, f, k);
    return f;
  }
  // A trip around the world is wider than the picture is, so there is room above and below the map.
  edges(pr, cam) {
    const c = this.ctx, [W, H] = this.size, top = pr.point(cam.x, 0)?.[1], bottom = pr.point(cam.x, 1)?.[1];
    if (top > 0) { c.fillStyle = '#93d3e8'; c.fillRect(0, 0, W, Math.min(H, top + 1)); }
    if (bottom < H) { c.fillStyle = '#ffffff'; c.fillRect(0, bottom - 1, W, H - bottom + 1); }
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
      if (i > f.leg - 1) this.stroke(pr.path(thin(leg.path.points)), 3.2 * k, 'rgba(23,48,58,.38)', [1 * k, 8 * k]);
    });
    const gone = film.legs.flatMap((leg, i) => (i < f.leg ? leg.path.points : i === f.leg && f.done > 0 ? leg.path.before(f.done) : []));
    if (gone.length > 1) { const lines = pr.path(thin(gone)); this.stroke(lines, 9.5 * k, '#ffffff'); this.stroke(lines, 5.5 * k, ROUTE); }
  }
  vehicle(f, pr, k) {
    const v = f.vehicle, ground = pr.point(v.x, v.y), air = pr.point(v.x, v.y, v.up * k);
    if (!ground || !air) return;
    const box = VEHICLE * 2 * k * v.scale * ground[2], c = this.ctx, look = { heading: v.heading, bearing: f.cam.bearing, pitch: Math.max(f.cam.pitch, 30), time: f.t, moving: v.moving };
    const lift = v.up * k;
    c.globalAlpha = 0.24;
    c.drawImage(this.vehicles.render(v.kind, { ...look, shadow: true }), ground[0] - box / 2 + (5 + lift * 0.12) * k, ground[1] - box / 2 + 4 * k, box, box);
    c.globalAlpha = 1;
    c.drawImage(this.vehicles.render(v.kind, look), air[0] - box / 2, air[1] - box / 2, box, box);
  }
  text(s, x, y, size, { weight = 700, color = INK, align = 'center', halo = 0, max = Infinity } = {}) {
    const c = this.ctx;
    c.font = `${weight} ${size}px ${FONT}`; c.textAlign = align; c.textBaseline = 'middle';
    const w = c.measureText(s).width;
    if (w > max) c.font = `${weight} ${size * max / w}px ${FONT}`;
    if (halo) { c.lineWidth = halo; c.strokeStyle = '#fff'; c.strokeText(s, x, y); }
    c.fillStyle = color; c.fillText(s, x, y);
    return Math.min(w, max);
  }
  pill(s, x, y, size, { fill = '#fff', color = INK, weight = 700, padX = 0.7, padY = 0.32, max = Infinity } = {}) {
    const c = this.ctx;
    c.font = `${weight} ${size}px ${FONT}`;
    let label = s;
    while (label.length > 2 && c.measureText(label).width > max) label = `${label.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
    const w = c.measureText(label).width + size * padX * 2, h = size * (1.15 + padY * 2);
    c.fillStyle = 'rgba(12,37,48,.18)'; c.beginPath(); c.roundRect(x - w / 2, y - h / 2 + size * 0.14, w, h, h / 2); c.fill();
    c.fillStyle = fill; c.beginPath(); c.roundRect(x - w / 2, y - h / 2, w, h, h / 2); c.fill();
    this.text(label, x, y + size * 0.07, size, { weight, color });
    return [w, h];
  }
  pins(film, f, pr, k) {
    const c = this.ctx, wide = ['intro', 'dive', 'rise', 'end'].includes(f.scene), taken = [], [W, H] = this.size, n = film.places.length;
    const order = film.places.map((_, i) => i).sort((a, b) => rank(a) - rank(b));
    function rank(i) { return i === f.stop ? -3 : i === 0 ? -2 : i === n - 1 ? -1 : i; }
    const seen = [], named = [], car = f.vehicle && f.vehicle.scale > 0.3 ? pr.point(f.vehicle.x, f.vehicle.y) : null;
    film.places.forEach((p, i) => {
      const q = pr.point(p[0], p[1]);
      if (!q || q[0] < -60 || q[0] > W + 60 || q[1] < -60 || q[1] > H + 60) return;
      const show = f.scene === 'intro' ? pop((f.since - 0.35 - 0.9 * i / n) / 0.4) : 1;
      if (show <= 0) return;
      const r = (wide ? 7.5 : 9.5) * k * show, been = i <= f.reached;
      c.fillStyle = '#fff'; c.beginPath(); c.arc(q[0], q[1], r * 1.45, 0, 7); c.fill();
      c.fillStyle = been ? ROUTE : INK; c.beginPath(); c.arc(q[0], q[1], r, 0, 7); c.fill();
      seen[i] = [q, show];
    });
    for (const i of order) {
      if (!seen[i]) continue;
      const [q, show] = seen[i], here = i === f.stop, name = film.trip.stops[i].name || 'Stop';
      const gap = car && !here ? Math.hypot(q[0] - car[0], q[1] - car[1]) / k : 999;     // names step aside for the vehicle
      if (gap < 62) continue;
      const grow = here ? Math.min(f.u * 5, i === n - 1 && f.scene === 'stop' ? 1 : (1 - f.u) * 5, 1) : 0;
      const size = (wide ? 17 : 19 + 9 * smooth(grow)) * k * show, below = (wide ? 25 : 40 + 8 * smooth(grow)) * k;
      c.font = `700 ${size}px ${FONT}`;
      const w = Math.min(c.measureText(name).width, W * 0.62) + size * 1.4, h = size * 1.8;
      const x = clamp(q[0], w / 2 + 14 * k, W - w / 2 - 14 * k);
      const spots = here || !wide ? [q[1] + below] : [q[1] + below, q[1] - below];
      c.globalAlpha = Math.min(1, (gap - 62) / 34);
      if (named.some(o => o[2] === name && Math.hypot(o[0] - q[0], o[1] - q[1]) < 30 * k)) continue;   // a round trip names its start once
      named.push([q[0], q[1], name]);
      const y = spots.find(s => !taken.some(b => Math.abs(b[0] - x) < (b[2] + w) / 2 + 3 && Math.abs(b[1] - s) < (b[3] + h) / 2 + 2));
      if (y === undefined || (Math.abs(x - q[0]) > w / 2 && !here)) continue;
      taken.push([x, y, w, h]);
      this.pill(name, x, y, size, { fill: here ? YELLOW : '#fff', max: W * 0.62 });
    }
    c.globalAlpha = 1;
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
        const n = new Set(film.trip.stops.map(s => s.name)).size, km = film.distance >= 10 ? Math.round(film.distance).toLocaleString('en-IN') : film.distance.toFixed(1);
        this.text(`${n} ${n === 1 ? 'place' : 'places'} · ${km} km`, W / 2, top + 42 * k, 25 * k, { weight: 700, halo: 7 * k, max: W * 0.8 });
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
