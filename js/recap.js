// The film of a whole year: every trip gets its share of the time.
// The camera stands still while a trip is drawn and glides to the next one,
// so many trips stay easy to follow, and quick to save.
import { Path, SHAPES, bounds } from './film.js';
import { TILE, clamp, km, lerp, smooth, toWorld } from './geo.js';
import { legPath } from './routes.js';
import { SITE_URL } from '../config.js';

const INK = '#17303a', ROUTE = '#ff3d5a', YELLOW = '#ffc61a', PITCH = 36;
const daysText = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const chapterDays = c => (c.from === c.to ? daysText.format(new Date(c.from)) : daysText.formatRange(new Date(c.from), new Date(c.to)));
const turn = (a, b, t) => a + ((((b - a) % 360) + 540) % 360 - 180) * t;

/** Which chapter each leg belongs to. Places added by hand join the trip before them. */
export function legChapters(trip) {
  let last = trip.stops.find(s => s.chapter)?.chapter;
  return trip.legs.map((_, i) => (last = trip.stops[i + 1].chapter ?? trip.stops[i].chapter ?? last));
}

const TOGETHER = 90;                           // when all trips share the picture, more seconds than this would make them crawl

// seconds: 0 is a minute, or less with only a few trips.
export function buildRecap(trip, shape, { seconds: chosen = 0, together = false } = {}) {
  const seconds = Math.min(chosen || 60, together ? TOGETHER : Infinity), perLeg = chosen ? 7 : 4;     // the most seconds one ride may take
  const tight = seconds < 45, INTRO = tight ? 2 : 2.6, END = tight ? 3.6 : 4.8, MORE = tight ? 2.4 : 3.2, LEAD = 0.5;
  const size = SHAPES[shape], [W, H] = size, { stops } = trip;
  const places = [toWorld(stops[0].lng, stops[0].lat)], legs = [], owner = legChapters(trip);
  let distance = 0;
  stops.slice(1).forEach((s, i) => {
    const { points, real } = legPath(stops[i], s, trip.legs[i].vehicle, places[i][0], i), path = new Path(points), straight = km(stops[i], s);
    const ends = Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]), long = straight * (ends > 0 && real ? clamp(path.length / ends, 1, 6) : 1);
    distance += long;
    legs.push({ path, straight, km: long, vehicle: trip.legs[i].vehicle, box: bounds(points), i });
    places.push(points.at(-1));
  });

  // Fits a box into the space between the title and the bottom of the picture.
  const boxOf = list => bounds(list.flatMap(l => [[l.box[0], l.box[1]], [l.box[2], l.box[3]]]));
  const frame = (b, tilt = PITCH, top = 9.4) => {
    const zoom = clamp(Math.min(Math.log2(W * 0.66 / (TILE * Math.max(b[2] - b[0], 1e-7))), Math.log2(H * 0.5 / (TILE * Math.max(b[3] - b[1], 1e-7)))), -0.6, top), pitch = tilt * smooth((zoom - 1.7) / 1.5);     // so the edge of the world stays out of view
    const world = TILE * 2 ** zoom, half = H / 2 / world, y = (b[1] + b[3]) / 2 - H * 0.03 / world;
    return { x: (b[0] + b[2]) / 2, y: half >= 0.5 ? 0.5 : clamp(y, half, 1 - half), zoom, pitch, bearing: 0 };
  };

  // Trips in date order. The smallest ones of a very full year share one picture near the end.
  const info = new Map(trip.recap.chapters.map(c => [c.id, c])), chapters = [];
  legs.forEach((leg, i) => {
    if (chapters.at(-1)?.id !== owner[i]) chapters.push({ id: owner[i], ...info.get(owner[i]), legs: [] });
    chapters.at(-1).legs.push(leg);
  });
  const extra = chapters.filter(c => c.quick), main = chapters.length > extra.length ? chapters.filter(c => !c.quick) : chapters, rest = main === chapters ? [] : extra;

  // Bigger trips get more time. A year with only a few trips makes a shorter film.
  // Straight distances only, so the film keeps its length when the roads arrive.
  const shotsOf = (c, most) => {
    const shots = c.legs.map(l => ({ legs: [l], zoom: frame(l.box).zoom }));
    while (shots.length > 1) {
      let best = null;
      for (let i = 1; i < shots.length; i++) {
        const a = shots[i - 1], b = shots[i], joined = [...a.legs, ...b.legs], zoom = frame(boxOf(joined)).zoom;
        const cost = (a.zoom - zoom) * a.legs.length + (b.zoom - zoom) * b.legs.length, near = Math.max(a.zoom, b.zoom) - zoom < 0.5;
        if (!best || cost < best.cost) best = { i, cost, near, shot: { legs: joined, zoom } };
      }
      if (shots.length <= most && !best.near) break;
      shots.splice(best.i - 1, 2, best.shot);
    }
    return shots;
  };
  for (const c of main) {
    const longest = Math.max(...c.legs.map(l => l.straight)), shortest = Math.min(...c.legs.map(l => l.straight));
    c.weight = 1 + 0.45 * (c.legs.length - 1) + (c.legs.length > 2 && longest > shortest * 5 ? 0.7 : 0);     // far away, then a tour there
  }
  const progress = (l, t) => {
    const u = clamp((t - l.start) / (l.end - l.start), 0, 1), k = l.far;
    if (!(k > 0.7)) return smooth((u - 0.06) / 0.88);
    const v = smooth(0.5 + u / 2) * 2 - 1;      // slows down gently at the end
    return (Math.exp(k * v) - 1) / (Math.exp(k) - 1);
  };
  const room = seconds - INTRO - END - LEAD * 2 - (rest.length && !together ? MORE : 0), heavy = main.reduce((s, c) => s + c.weight, 0);
  // Every still picture of the film, one after another.
  const views = [], add = (length, view) => { const start = views.length ? views.at(-1).start + views.at(-1).length : 0; views.push({ start, length, ...view }); return views.at(-1); };
  const overview = frame(boxOf(legs), 0, 9);
  add(INTRO, { type: 'intro', cam: overview });
  if (together) {
    // Everyone sets off at the same moment. Short trips are over first, far ones take until the end.
    const near = c => frame(boxOf(c.legs)).zoom, zooms = chapters.map(near), closest = Math.max(...zooms), widest = Math.min(...zooms);
    const start = INTRO + LEAD, view = add(room + LEAD * 2, { type: 'all' }), span = b => Math.max(b[2] - b[0], b[3] - b[1], 1e-7);
    const nearest = boxOf(chapters[zooms.indexOf(closest)].legs);
    chapters.forEach((c, n) => {
      const time = room * (closest - widest < 0.5 ? 1 : lerp(1, 0.25, (zooms[n] - widest) / (closest - widest)));
      // Whoever leaves for far away takes longer and speeds up bit by bit, so the camera
      // steps back at a calm pace and the short trips can be seen up close.
      c.legs[0].far = Math.log(Math.max(1, span(c.legs[0].box) / span(nearest)));
      const part = l => (1 + 0.25 * Math.log2(1 + l.straight / 100)) * (1 + clamp((l.far || 0) / 3, 0, 1)), whole = c.legs.reduce((sum, l) => sum + part(l), 0);
      let at = start;
      for (const l of c.legs) { l.start = at; l.end = at += part(l) / whole * time; }
    });
    // The camera always has everywhere the vehicles have been, and where they will be in a moment, in the picture.
    // It only ever steps back, and stands still once the furthest place is in it.
    const STEP = 1 / 20, AHEAD = Math.min(1.6, room / 8), count = Math.ceil(view.length / STEP), boxes = [];
    let seen = nearest;
    for (let n = 0; n <= count; n++) {
      const t = view.start + n * STEP, spots = [];
      for (const l of legs) if (t >= l.start) spots.push(...(t - STEP < l.end ? [l.path.point(progress(l, t) * l.path.length)] : []));
      seen = bounds([[seen[0], seen[1]], [seen[2], seen[3]], ...spots]);
      boxes.push(seen);
    }
    const ahead = Math.ceil(AHEAD / STEP), sums = [[0, 0, 0, 0]], last = boxes.at(-1);
    for (let n = 0; n <= count + ahead + 1; n++) { const b = boxes[n] || last; sums.push(sums[n].map((v, k) => v + b[k])); }
    const total = x => { const n = Math.min(sums.length - 2, Math.floor(x)); return sums[n].map((v, k) => lerp(v, sums[n + 1][k], x - n)); };
    view.cam = frame(last);
    view.still = view.start + STEP * boxes.findIndex(b => b.every((v, k) => v === last[k]));
    view.camAt = t => {
      if (t >= view.still) return view.cam;
      const x = clamp((t - view.start) / STEP, 0, count), a = total(x), b = total(x + ahead);
      return frame(a.map((v, k) => (b[k] - v) / ahead));
    };
  } else main.forEach((c, n) => {
    const time = Math.min(room * c.weight / heavy, 1 + perLeg * c.legs.length), shots = shotsOf(c, Math.max(1, Math.floor(time / 1.7)));
    const share = l => 1 + 0.25 * Math.log2(1 + l.straight / 100), all = c.legs.reduce((s, l) => s + share(l), 0);
    shots.forEach((shot, k) => {
      const before = n === 0 && k === 0 ? LEAD : 0, after = n === main.length - 1 && k === shots.length - 1 ? LEAD : 0;
      const view = add(before + after + shot.legs.reduce((s, l) => s + share(l), 0) / all * time, { type: 'trip', cam: frame(boxOf(shot.legs)), chapter: c });
      let at = view.start + before;
      for (const l of shot.legs) { l.start = at; l.end = at += share(l) / all * time; }
    });
  });
  if (rest.length && !together) {
    const list = rest.flatMap(c => c.legs), view = add(MORE, { type: 'more', cam: frame(boxOf(list)), chapter: { id: 'more', name: rest.length === 1 ? 'And 1 more trip' : `And ${rest.length} more trips`, legs: list } });
    rest.forEach((c, n) => c.legs.forEach((l, k) => { l.start = view.start + 0.5 + 1.2 * n / rest.length + 0.4 * k; l.end = l.start + 0.6; }));
  }
  add(END, { type: 'end', cam: overview });
  const duration = views.at(-1).start + END, first = new Map(), last = new Map();
  for (const v of views) if (v.chapter) { if (!first.has(v.chapter.id)) first.set(v.chapter.id, v.start); last.set(v.chapter.id, v.start + v.length); }
  // How long the camera takes from one view to the next. The bigger the jump, the longer.
  const glide = views.map((v, i) => {
    const a = v.cam, next = views[i + 1];
    if (!next) return 0;
    const b = next.camAt?.(next.start) || next.cam, jump = Math.abs(a.zoom - b.zoom) + Math.min(2, Math.hypot(a.x - b.x, a.y - b.y) * 2 ** Math.min(a.zoom, b.zoom));
    return jump < 0.02 ? 0 : Math.min(0.55 + 0.22 * jump, 1.7, v.length * 0.8, next.length * 0.8);
  });
  const between = (a, b, t) => {                // the picture grows around a fixed point
    const s = smooth(t), zoom = lerp(a.zoom, b.zoom, s), k = Math.abs(a.zoom - b.zoom) < 0.05 ? s : (2 ** -zoom - 2 ** -a.zoom) / (2 ** -b.zoom - 2 ** -a.zoom);
    return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), zoom, pitch: lerp(a.pitch, b.pitch, s), bearing: 0 };
  };
  const routes = together ? main.map(c => c.legs) : [main.flatMap(c => c.legs)];      // the legs each vehicle drives, in order
  const reached = r => Math.max(...r.map(l => l.straight)), furthest = routes.reduce((best, r, i) => (reached(r) > reached(routes[best]) ? i : best), 0);
  const heading = (l, d, zoom) => {
    const w = Math.min(26 / (TILE * 2 ** zoom), l.path.length * 0.2), a = l.path.point(d - w), b = l.path.point(d + w);
    return Math.atan2(b[0] - a[0], a[1] - b[1]) * 180 / Math.PI;
  };

  function at(t) {
    t = clamp(t, 0, duration);
    const n = Math.max(0, views.findLastIndex(v => t >= v.start)), view = views[n], since = t - view.start, left = view.length - since;
    const f = { t, scene: view.type, u: since / view.length, since, left: duration - t, chapter: view.chapter || null, vehicle: null, still: `view-${n}`, cam: view.camAt ? view.camAt(t) : view.cam, leg: -1, done: 0, stop: -1, reached: -1 };
    if (view.camAt && t < view.still) f.still = null;
    if (glide[n] && left < glide[n] / 2) { f.cam = between(f.cam, views[n + 1].camAt ? views[n + 1].camAt(t) : views[n + 1].cam, 0.5 - left / glide[n]); f.still = null; }
    else if (n && since < glide[n - 1] / 2) { f.cam = between(views[n - 1].cam, f.cam, 0.5 + since / glide[n - 1]); f.still = null; }
    if (view.type !== 'trip' && view.type !== 'all') return f;
    if (together) {
      f.vehicles = routes.map(r => drive(r, t, f.cam.zoom));
      const small = clamp(0.42 - 0.008 * routes.length, 0.28, 0.4);      // the more there are, the smaller
      for (const v of f.vehicles) { v.scale *= small; v.up *= small; }
      f.vehicle = f.vehicles[furthest];         // the one you hear
      return f;
    }
    const { leg, done, ...vehicle } = drive(routes[0], t, f.cam.zoom);
    return Object.assign(f, { leg, done, vehicle });
  }
  // Where the vehicle of one route is, and which way it looks.
  function drive(route, t, zoom) {
    const i = clamp(route.findLastIndex(l => t >= l.start), 0, route.length - 1), l = route[i], p = progress(l, t), d = p * l.path.length, [x, y] = l.path.point(d), a = t - l.start, b = l.end - t;
    const prev = route[i - 1], next = route[i + 1], calm = 0.16;
    let scale = 0.84, way = heading(l, d, zoom);
    // At a stop the vehicle turns round, or makes room for the next one.
    if (!prev || prev.vehicle !== l.vehicle) scale *= smooth(a / calm);
    else if (a < calm) way = turn(way, heading(prev, prev.path.length, zoom), 0.5 - a / calm / 2);
    if (!next || next.vehicle !== l.vehicle) scale *= smooth(b / calm);
    else if (b < calm) way = turn(way, heading(next, 0, zoom), 0.5 - b / calm / 2);
    const px = l.path.length * TILE * 2 ** zoom, u = clamp(a / (a + b), 0, 1);
    return { leg: l.i, done: d, kind: l.vehicle, x, y, scale, moving: smooth(Math.min(u, 1 - u) / 0.15), heading: way, up: l.vehicle === 'plane' ? Math.min(110, px * 0.16) * Math.sin(Math.PI * p) ** 0.8 : 0 };
  }

  // ---------- drawing ----------
  const homes = places.map((_, i) => !stops[i].chapter);
  // One name for each trip on the last picture: its place furthest from where it began.
  const signs = main.map(c => {
    const start = stops[c.legs[0].i], far = c.legs.map(l => l.i + 1).sort((a, b) => km(start, stops[b]) - km(start, stops[a]))[0];
    return { p: places[far], leg: legs[far - 1], name: c.name || stops[far].name, far: km(start, stops[far]) };
  }).sort((a, b) => b.far - a.far);

  function paint(stage, f, pr, k) {
    const c = stage.ctx, wide = f.scene === 'intro' || f.scene === 'end', all = f.scene === 'all', mine = new Set(all ? legs : f.chapter?.legs);
    const dot = (q, r, color) => { c.fillStyle = '#fff'; c.beginPath(); c.arc(q[0], q[1], r * 1.45, 0, 7); c.fill(); c.fillStyle = color; c.beginPath(); c.arc(q[0], q[1], r, 0, 7); c.fill(); };
    const lines = (l, part) => {
      const points = part >= 1 ? l.path.points : l.path.before(part * l.path.length), min = 1.2 / pr.scale, out = [];
      for (const p of points) { const o = out.at(-1); if (!o || p === points.at(-1) || Math.abs(p[0] - o[0]) + Math.abs(p[1] - o[1]) > min) out.push(p); }
      return pr.path(out);
    };
    const reach = Math.max(W, H) * 1.6 / pr.scale, near = l => l.box[0] < f.cam.x + reach && l.box[2] > f.cam.x - reach && l.box[1] < f.cam.y + reach && l.box[3] > f.cam.y - reach;
    const done = l => (f.scene === 'intro' ? 0 : f.scene === 'end' ? 1 : progress(l, f.t)), seen = legs.filter(near);

    // Trips that are over fade back, the one being told stands out.
    for (const l of seen) if (!mine.has(l) && done(l) >= 1) { if (!wide) c.globalAlpha = 0.4; stage.stroke(lines(l, 1), (wide ? 4 : 3) * k, ROUTE); c.globalAlpha = 1; }
    if (f.scene === 'trip') for (const l of seen) if (mine.has(l) && done(l) < 1) stage.stroke(lines(l, 1), 3 * k, 'rgba(23,48,58,.38)', [1 * k, 8 * k]);
    const drawn = seen.filter(l => mine.has(l) && done(l) > 0).map(l => lines(l, done(l)));
    for (const d of drawn) stage.stroke(d, (all ? 6 : 9) * k, '#ffffff');
    for (const d of drawn) stage.stroke(d, (all ? 3.6 : 5.2) * k, ROUTE);

    // Dots.
    const spots = [], now = new Set(all ? [] : [...mine].flatMap(l => [l.i, l.i + 1]));
    places.forEach((p, i) => {
      const leg = legs[Math.max(0, i - 1)], been = i === 0 || done(leg) >= 1, q = pr.point(p[0], p[1]);
      const grow = f.scene === 'intro' ? smooth((f.since - 0.3 - 1.1 * i / places.length) / 0.3) : been || now.has(i) ? 1 : 0;
      if (!q || !grow || q[0] < -40 || q[0] > W + 40 || q[1] < -40 || q[1] > H + 40) return;
      spots[i] = q;
      dot(q, (now.has(i) ? 8.5 : 5) * k * grow, been || wide ? ROUTE : INK);
    });

    for (const vehicle of f.vehicles || (f.vehicle ? [f.vehicle] : [])) if (vehicle.scale > 0.01) stage.vehicle({ ...f, vehicle }, pr, k);

    // Names, the most important first. One that would cover another is left out.
    const car = f.vehicle && pr.point(f.vehicle.x, f.vehicle.y), taken = [[W / 2, H * 0.12, W, H * 0.17]], used = new Set();
    const name = (s, q, size, fill, alpha = 1, gap = 27) => {
      if (used.has(s) || !q || alpha <= 0) return;
      c.font = `700 ${size}px "Baloo 2", "Noto Sans", system-ui, sans-serif`;
      const w = Math.min(c.measureText(s).width, W * 0.55) + size * 1.4, h = size * 1.8, x = clamp(q[0], w / 2 + 10 * k, W - w / 2 - 10 * k);
      if (Math.abs(x - q[0]) > w / 2) return;
      const y = [q[1] + gap * k, q[1] - gap * k].find(v => v < H - 34 * k && !taken.some(b => Math.abs(b[0] - x) < (b[2] + w) / 2 + 2 && Math.abs(b[1] - v) < (b[3] + h) / 2 + 2));
      if (y === undefined) return;
      taken.push([x, y, w, h]); used.add(s);
      c.globalAlpha = alpha; stage.pill(s, x, y, size, { fill, max: W * 0.55 }); c.globalAlpha = 1;
    };
    if (f.scene === 'end') {
      taken.push([W / 2, H * 0.885, W, H * 0.07]);
      for (const s of signs) name(s.name, pr.point(s.p[0], s.p[1]), 16 * k, '#fff', smooth((f.since - 0.5) / 0.5), 22);
    } else if (all) {                           // a trip gets its name once its furthest place is reached
      for (const s of [...signs].sort((a, b) => a.leg.end - b.leg.end)) name(s.name, pr.point(s.p[0], s.p[1]), 17 * k, '#fff', smooth((f.t - s.leg.end) / 0.3), 24);
    } else if (f.scene === 'trip') {
      const to = f.leg + 1, there = legs[f.leg].path.length - f.done < 1e-12 || done(legs[f.leg]) > 0.97;
      name(stops[to].name, spots[to], 23 * k, there ? YELLOW : '#fff', 1, 36);
      for (const i of [...now].sort((a, b) => homes[a] - homes[b])) {
        const q = spots[i], gap = q && car ? Math.hypot(q[0] - car[0], q[1] - car[1]) / k : 999;       // names step aside for the vehicle
        name(stops[i].name, q, 18 * k, '#fff', clamp((gap - 48) / 30, 0, 1));
      }
    }

    // Words.
    stage.credit(k);
    const top = H * (H > W ? 0.115 : 0.11), title = this.trip.title?.trim();
    if (f.chapter) {
      const come = smooth((f.t - first.get(f.chapter.id)) / 0.25), go = smooth((last.get(f.chapter.id) - f.t) / 0.15);
      c.globalAlpha = come * go;
      stage.text(f.chapter.name || '', W / 2, top + (1 - come) * 14 * k, 44 * k, { weight: 800, halo: 10 * k, max: W * 0.86 });
      if (f.chapter.from) stage.text(chapterDays(f.chapter), W / 2, top + 38 * k + (1 - come) * 14 * k, 24 * k, { weight: 700, halo: 7 * k });
    } else {
      const show = f.scene === 'intro' ? smooth(f.since / 0.4) * (together ? 1 : smooth((INTRO - f.since) / 0.2)) : all ? 1 : smooth((f.since - 0.1) / 0.5);
      c.globalAlpha = show;
      if (title) stage.text(title, W / 2, top - (1 - show) * 14 * k, 60 * k, { weight: 800, halo: 12 * k, max: W * 0.86 });
      stage.text(`${chapters.length} ${chapters.length === 1 ? 'trip' : 'trips'} · ${Math.round(distance).toLocaleString('en-IN')} km`, W / 2, top + 46 * k, 25 * k, { weight: 700, halo: 7 * k, max: W * 0.8 });
      if (f.scene === 'end') {                  // the small sign-off that brings new people to the site
        const a = smooth((f.since - 0.6) / 0.5), line = `Make your own: ${SITE_URL}`;
        c.globalAlpha = a; c.font = `700 ${18 * k}px "Baloo 2", "Noto Sans", system-ui, sans-serif`;
        stage.pill(line, W / 2, H * (H > W ? 0.885 : 0.88) + (1 - a) * 10 * k, 18 * k * Math.min(1, W * 0.8 / c.measureText(line).width));
      }
    }
    c.globalAlpha = 1;
  }
  const quick = new Set(rest.flatMap(c => c.legs.map(l => l.i)));
  return { size, shape, trip, places, legs, scenes: views, duration, distance, at, paint, wantsRoad: i => !quick.has(i) };
}

/** After an edit: home twice in a row becomes one, and a trip without places is gone. */
export function tidyRecap(trip) {
  const stops = [], legs = [];
  trip.stops.forEach((s, i) => {
    const last = stops.at(-1);
    if (last && !last.chapter && !s.chapter && last.name === s.name && km(last, s) < 15) return;
    if (last) legs.push({ from: last.id, to: s.id, vehicle: trip.legs[i - 1].vehicle });
    stops.push(s);
  });
  const { recap, ...rest } = trip, chapters = recap.chapters.filter(c => stops.some(s => s.chapter === c.id));
  return { ...rest, stops, legs, ...(chapters.length && { recap: { ...recap, chapters } }) };
}
