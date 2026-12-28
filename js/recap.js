// The film of a whole year: every trip gets its share of the time.
// The camera stands still while a trip is drawn and glides to the next one,
// so many trips stay easy to follow, and quick to save.
import { Path, SHAPES, bounds } from './film.js';
import { TILE, clamp, km, kmCount, lerp, projector, smooth, toWorld } from './geo.js';
import { drawPhotos, showing } from './photos.js';
import { legPath } from './routes.js';
import { CARD_CALM, drawCard, travellerType, yearStats } from './year-card.js';
import { SITE_URL } from '../config.js';

const PITCH = 36, VEHICLE = 172;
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
  const tight = seconds < 45, INTRO = tight ? 2 : 2.6, YEAR = tight || together ? 1 : 2.4, END = tight ? 3.4 : 4.8, MORE = tight ? 2.4 : 3.2, LEAD = 0.5;
  const size = SHAPES[shape], [W, H] = size, { stops } = trip;
  const places = [toWorld(stops[0].lng, stops[0].lat)], legs = [], owner = legChapters(trip);
  let distance = 0;
  stops.slice(1).forEach((s, i) => {
    const { points, km: long } = legPath(stops[i], s, trip.legs[i].vehicle, places[i][0], i), path = new Path(points), straight = km(stops[i], s);
    distance += long;
    legs.push({ path, straight, km: long, vehicle: trip.legs[i].vehicle, box: bounds(points), i });
    places.push(points.at(-1));
  });

  // Fits a box into the space between the title and the bottom of the picture.
  const boxOf = list => bounds(list.flatMap(l => [[l.box[0], l.box[1]], [l.box[2], l.box[3]]]));
  const frame = (b, tilt = PITCH, top = 9.4) => {
    const zoom = clamp(Math.min(Math.log2(W * 0.66 / (TILE * Math.max(b[2] - b[0], 1e-7))), Math.log2(H * (H > W ? 0.5 : 0.42) / (TILE * Math.max(b[3] - b[1], 1e-7)))), -0.6, top), pitch = tilt * smooth((zoom - 1.7) / 1.5);     // so the edge of the world stays out of view
    const world = TILE * 2 ** zoom, half = H / 2 / world, y = (b[1] + b[3]) / 2 - H * (H > W ? 0.03 : 0.06) / world;
    return { x: (b[0] + b[2]) / 2, y: half >= 0.5 ? 0.5 : clamp(y, half, 1 - half), zoom, pitch, bearing: 0 };
  };

  const blend = (a, b, s) => {                  // the picture grows around a fixed point
    const zoom = lerp(a.zoom, b.zoom, s), k = Math.abs(a.zoom - b.zoom) < 0.05 ? s : (2 ** -zoom - 2 ** -a.zoom) / (2 ** -b.zoom - 2 ** -a.zoom);
    return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), zoom, pitch: lerp(a.pitch, b.pitch, s), bearing: 0 };
  };
  const between = (a, b, t) => blend(a, b, smooth(t));

  // Trips in date order. The smallest ones of a very full year share one picture near the end.
  const info = new Map(trip.recap.chapters.map(c => [c.id, c])), chapters = [];
  legs.forEach((leg, i) => {
    if (chapters.at(-1)?.id !== owner[i]) chapters.push({ id: owner[i], ...info.get(owner[i]), legs: [] });
    chapters.at(-1).legs.push(leg);
  });
  // The photos of each trip: the first one of every place, then the others.
  const album = [];
  chapters.forEach((c, n) => {
    const at = [...(n ? [] : [c.legs[0].i]), ...c.legs.map(l => l.i + 1)].filter(i => stops[i].photos?.length);
    c.photos = [0, 1, 2].flatMap(j => at.filter(i => stops[i].photos[j]).map(i => ({ id: stops[i].photos[j], stop: i, j })));
  });
  const minor = chapters.length > 20 ? chapters.filter(c => c.quick && !c.photos.length) : [], extra = together ? [] : minor;
  const main = chapters.length > extra.length ? chapters.filter(c => !extra.includes(c)) : chapters, rest = main === chapters ? [] : extra;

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
    c.weight = 1 + 0.45 * (c.legs.length - 1) + (c.legs.length > 2 && longest > shortest * 5 ? 0.7 : 0) + 0.5 * Math.min(3, c.photos.length);     // far away, then a tour there
  }
  let zoomAt = null;                            // only when all trips are shown together
  const progress = (l, t) => {
    const u = clamp((t - l.start) / (l.end - l.start), 0, 1);
    if (!zoomAt) return smooth((u - 0.06) / 0.88);
    // While the camera steps back the ground shrinks. This keeps the vehicle's pace on the screen even.
    return smooth((u - 0.03) / 0.94) * 2 ** ((zoomAt(l.end) - zoomAt(t)) * (1 - smooth((u - 0.6) / 0.4)));
  };
  const room = seconds - INTRO - YEAR - END - LEAD * 2 - (rest.length && !together ? MORE : 0), heavy = main.reduce((s, c) => s + c.weight, 0);
  // Every still picture of the film, one after another.
  const views = [], add = (length, view) => { const start = views.length ? views.at(-1).start + views.at(-1).length : 0; views.push({ start, length, ...view }); return views.at(-1); };
  const overview = frame(boxOf(legs), 0, 9);
  if (!together) add(INTRO, { type: 'intro', cam: overview });
  if (together) {
    // Everyone sets off at the same moment. The whole film is one slow step back: it opens close to
    // home, and by the time the furthest place is reached the whole year is in the picture.
    const zooms = chapters.map(c => frame(boxOf(c.legs)).zoom), closest = Math.max(...zooms), widest = Math.min(...zooms);
    const b = boxOf(chapters[zooms.indexOf(closest)].legs), close = frame(bounds([[b[0], b[1]], [b[2], b[3]], ...chapters.map(c => places[c.legs[0].i])]));
    add(INTRO, { type: 'intro', cam: close });
    const start = INTRO + LEAD, view = add(room + LEAD * 2, { type: 'all', cam: overview }), limit = start + room, from = view.start, back = LEAD + room * 0.66;
    // Gathers speed slowly, keeps it, and slows down just as slowly.
    const RAMP = 0.3, ramp = u => { const x = u / RAMP; return RAMP * (x ** 3 - x ** 4 / 2); };
    const ease = u => (u <= 0 ? 0 : u >= 1 ? 1 : (u < RAMP ? ramp(u) : u > 1 - RAMP ? 1 - RAMP - ramp(1 - u) : u - RAMP / 2) / (1 - RAMP));
    view.still = from + back;
    view.camAt = t => blend(close, overview, ease((t - from) / back));
    zoomAt = t => lerp(close.zoom, overview.zoom, ease((t - from) / back));
    // The first moment that all of a ride fits in the picture. Nobody arrives before that.
    const fits = l => {
      const { points } = l.path, every = Math.ceil(points.length / 40), some = points.filter((_, i) => i % every === 0 || i === points.length - 1);
      const ok = t => { const pr = projector(view.camAt(t), size); return some.every(p => { const q = pr.point(p[0], p[1]); return q && q[0] > W * 0.1 && q[0] < W * 0.9 && q[1] > H * 0.23 && q[1] < H * 0.9; }); };
      let a = start, b = view.still;
      if (ok(a)) return a;
      for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (ok(m)) b = m; else a = m; }
      return b;
    };
    // And on the way there the vehicle must not run ahead of the camera.
    const inside = l => Array.from({ length: 30 }, (_, i) => l.start + (l.end - l.start) * (i + 1) / 30).every(t => {
      const p = l.path.point(progress(l, t) * l.path.length), q = projector(view.camAt(t), size).point(p[0], p[1]);
      return q && q[0] > W * 0.07 && q[0] < W * 0.93 && q[1] > H * 0.2 && q[1] < H * 0.94;
    });
    chapters.forEach((c, n) => {
      // Short trips are over first, far ones take until the end.
      let goal = start + room * (closest - widest < 0.5 ? 1 : lerp(1, 0.35, (zooms[n] - widest) / (closest - widest))), at = start;
      const part = l => 1 + 0.25 * Math.log2(1 + l.straight / 100);
      c.legs.forEach((l, i) => {
        const left = c.legs.slice(i).reduce((sum, m) => sum + part(m), 0), share = part(l) / left;
        l.start = at;
        l.end = Math.max(at + share * (goal - at), fits(l));
        while (!inside(l) && l.end < limit) l.end = Math.min(limit, l.end + room * 0.02);
        // Late because the camera was not there yet? Then the rest of the trip gets a fair time too.
        goal = Math.min(limit, Math.max(goal, l.end + (left - part(l)) * room * 0.04));
        if (i === c.legs.length - 1) l.end = Math.min(l.end, limit);
        at = l.end;
      });
    });
  } else main.forEach((c, n) => {
    const time = Math.min(room * c.weight / heavy, 1 + perLeg * c.legs.length + Math.min(3, c.photos.length)), shots = shotsOf(c, Math.max(1, Math.floor(time / 1.7)));
    const rest = Math.min(0.55, time * 0.25), ride = time - rest;       // at the end the vehicle stands still, so the kilometres can be read
    const share = l => 1 + 0.25 * Math.log2(1 + l.straight / 100), all = c.legs.reduce((s, l) => s + share(l), 0);
    shots.forEach((shot, k) => {
      const before = n === 0 && k === 0 ? LEAD : 0, after = n === main.length - 1 && k === shots.length - 1 ? LEAD : 0, stay = k === shots.length - 1 ? rest : 0;
      const view = add(before + after + stay + shot.legs.reduce((s, l) => s + share(l), 0) / all * ride, { type: 'trip', cam: frame(boxOf(shot.legs)), chapter: c });
      let at = view.start + before;
      for (const l of shot.legs) { l.start = at; l.end = at += share(l) / all * ride; }
      if (stay) shot.legs.at(-1).stays = stay;
    });
  });
  if (rest.length && !together) {
    const list = rest.flatMap(c => c.legs), view = add(MORE, { type: 'more', cam: frame(boxOf(list)), chapter: { id: 'more', name: rest.length === 1 ? 'And 1 more trip' : `And ${rest.length} more trips`, legs: list } });
    const pace = Math.min(1, (MORE - 0.4) / (1.9 + 0.4 * Math.max(...rest.map(c => c.legs.length))));      // everyone is there before the picture goes
    rest.forEach((c, n) => c.legs.forEach((l, k) => { l.start = view.start + (0.5 + 1.2 * n / rest.length + 0.4 * k) * pace; l.end = l.start + 0.6 * pace; }));
  }
  add(YEAR, { type: 'year', cam: overview });      // the whole year on the map, then the card over the same picture
  add(END, { type: 'end', cam: overview });
  const duration = views.at(-1).start + END, first = new Map(), last = new Map();
  for (const v of views) if (v.chapter) { if (!first.has(v.chapter.id)) first.set(v.chapter.id, v.start); last.set(v.chapter.id, v.start + v.length); }
  // One name for each trip on the last picture: its place furthest from where it began.
  const signs = main.map(c => {
    const start = stops[c.legs[0].i], far = c.legs.map(l => l.i + 1).sort((a, b) => km(start, stops[b]) - km(start, stops[a]))[0];
    return { p: places[far], leg: legs[far - 1], name: c.name || stops[far].name, far: km(start, stops[far]) };
  }).sort((a, b) => b.far - a.far);

  // Where a name stands in "All together": middle, width and height.
  function signBox(s, pr) {
    const k = Math.min(W, H) / 540, size = 17 * k, q = pr.point(s.p[0], s.p[1]) || [-W, -H], w = Math.min(s.name.length * size * 0.56, W * 0.55) + size * 1.4;
    return [clamp(q[0], w / 2 + 10 * k, W - w / 2 - 10 * k), q[1] + 24 * k, w, size * 1.8];
  }
  // All together: when each name comes and goes. The camera only steps back, so a name that has
  // to make room for a further place fades out once and stays away.
  if (together) {
    const seen = new Set(), k = Math.min(W, H) / 540, size = 17 * k;
    for (const s of [...signs].sort((a, b) => a.leg.end - b.leg.end)) { s.from = seen.has(s.name) ? Infinity : s.leg.end; s.till = Infinity; seen.add(s.name); }
    for (let t = views[1].start; t < duration; t += 0.2) {
      const pr = projector((views[1].camAt(Math.min(t, views[1].still))), [W, H]), taken = [];
      for (const s of signs) {                  // the furthest first
        if (t < s.from || t >= s.till) continue;
        const a = signBox(s, pr);
        if (!a || a[1] < H * 0.2 || taken.some(b => Math.abs(a[0] - b[0]) < (a[2] + b[2]) / 2 + 3 && Math.abs(a[1] - b[1]) < size * 1.8 + 3)) s.till = t; else taken.push(a);
      }
    }
    for (const s of signs) if (s.till - s.from < 1.2) s.from = Infinity;
  }
  if (together) smallPhotos(); else for (const c of main) if (c.photos.length) cornerPhotos(c);
  // One by one: a card in a corner, away from the trip. It comes when the vehicle arrives and stays until the trip is over.
  function cornerPhotos(c) {
    const start = first.get(c.id) + 0.3, end = last.get(c.id) - 0.15, EACH = 1.1;
    const arrive = p => (p.stop === c.legs[0].i ? start : legs[p.stop - 1].end - 0.1);
    const list = c.photos.slice(0, Math.max(1, Math.min(6, Math.floor((end - start) / EACH)))).sort((a, b) => a.stop - b.stop || a.j - b.j);
    const k = Math.min(W, H) / 540, [w, h] = { tall: [190, 176], square: [150, 140], wide: [152, 160] }[shape].map(v => v * k), left = w / 2 + 14 * k, right = W - left, low = H - h / 2 - 26 * k;
    // The spot that hides the least of the places and the way.
    const cams = views.filter(v => v.chapter === c).map(v => projector(v.cam, size)), marks = cams.flatMap(pr => c.legs.flatMap(l => {
      const { points } = l.path, every = Math.ceil(points.length / 60);
      return [...points.filter((_, i) => i % every === 0).map(p => [pr.point(p[0], p[1]), 1]), [pr.point(...places[l.i]), 12], [pr.point(...places[l.i + 1]), 12]];
    })).filter(m => m[0]);
    const cost = ([x, y]) => marks.reduce((s, [q, much]) => s + (Math.abs(q[0] - x) < w / 2 + 22 * k && q[1] > y - h / 2 - 52 * k && q[1] < y + h / 2 + 14 * k ? much : 0), 0);
    const spots = [[right, low], [left, low], [W / 2, low], [right, H * 0.55], [left, H * 0.55], [right, H * 0.27 + h / 2], [left, H * 0.27 + h / 2]];
    const best = spots.reduce((a, b) => (cost(b) < cost(a) ? b : a)), box = [...best, w, h];
    let next = end;
    for (const p of list.reverse()) {
      const from = Math.max(start, Math.min(arrive(p), next - EACH));
      if (next - from < 0.5) continue;
      album.unshift({ id: p.id, stop: p.stop, from, to: end, box }); next = from;
    }
  }
  // All together: one small card for each trip, above its place, only where it covers nothing.
  function smallPhotos() {
    const k = Math.min(W, H) / 540, side = 96 * k, all = views[1], over = all.start + all.length - 0.1, SHOW = 1.9;
    for (const c of [...chapters].filter(c => c.photos.length).sort((a, b) => b.legs.at(-1).end - a.legs.at(-1).end)) {
      const p = c.photos[0], came = p.stop === c.legs[0].i ? c.legs[0].start : legs[p.stop - 1].end - 0.1, latest = over - SHOW;
      search: for (let from = Math.min(came, latest); from <= Math.min(latest, came + 6); from += 0.4) for (const [dx, dy] of [[0, -1], [0.62, -0.95], [-0.62, -0.95]]) {
        const rect = t => { const q = projector(all.camAt(t), size).point(...places[p.stop]); return q && [q[0] + dx * side, q[1] + dy * (side / 2 + 16 * k), side, side]; };
        const free = [0, 0.4, 0.8, 1.2, 1.6, SHOW].every(s => {
          const t = from + s, r = rect(t), hits = b => Math.abs(r[0] - b[0]) < (r[2] + b[2]) / 2 + 4 * k && Math.abs(r[1] - b[1]) < (r[3] + b[3]) / 2 + 4 * k;
          const home = projector(all.camAt(t), size).point(...places[0]);
          return r && r[0] - side / 2 > 6 * k && r[0] + side / 2 < W - 6 * k && r[1] - side / 2 > H * 0.235 && r[1] + side / 2 < H - 26 * k
            && !(home && Math.abs(home[0] - r[0]) < side / 2 && Math.abs(home[1] - r[1]) < side / 2) && !signs.some(n => t > n.from - 0.1 && t < n.till + 0.5 && hits(signBox(n, projector(all.camAt(t), size))))
            && !chapters.some(o => {        // nor a vehicle of another trip
              const l = o !== c && o.legs.findLast(l => t >= l.start - 0.1);
              if (!l || t > o.legs.at(-1).end) return false;
              const q = projector(all.camAt(t), size).point(...l.path.point(progress(l, t) * l.path.length));
              return q && hits([q[0], q[1], 44 * k, 44 * k]);
            })
            && !album.some(o => t > o.from - 0.1 && t < o.to + 0.1 && hits(o.rect(t)));
        });
        if (!free) continue;
        album.push({ id: p.id, stop: p.stop, from, to: from + SHOW, rect });
        break search;
      }
    }
    album.sort((a, b) => a.from - b.from);
  }

  // How long the camera takes from one view to the next. The bigger the jump, the longer.
  const glide = views.map((v, i) => {
    const a = v.cam, next = views[i + 1];
    if (!next) return 0;
    const b = next.camAt?.(next.start) || next.cam, jump = Math.abs(a.zoom - b.zoom) + Math.min(2, Math.hypot(a.x - b.x, a.y - b.y) * 2 ** Math.min(a.zoom, b.zoom));
    return jump < 0.02 ? 0 : Math.min(0.55 + 0.22 * jump, 1.7, v.length * 0.8, next.length * 0.8);
  });
  const routes = together ? main.map(c => c.legs) : [main.flatMap(c => c.legs)];      // the legs each vehicle drives, in order
  const fleet = clamp(0.42 - 0.008 * routes.length, 0.28, 0.4);        // the more vehicles, the smaller
  const reached = r => Math.max(...r.map(l => l.straight)), furthest = routes.reduce((best, r, i) => (reached(r) > reached(routes[best]) ? i : best), 0);
  const heading = (l, d, zoom) => {
    const w = Math.min(26 / (TILE * 2 ** zoom), l.path.length * 0.2), a = l.path.point(d - w), b = l.path.point(d + w);
    return Math.atan2(b[0] - a[0], a[1] - b[1]) * 180 / Math.PI;
  };

  function at(t) {
    t = clamp(t, 0, duration);
    const n = Math.max(0, views.findLastIndex(v => t >= v.start)), view = views[n], since = t - view.start, left = view.length - since;
    const f = { t, scene: view.type, u: since / view.length, since, left: duration - t, chapter: view.chapter || null, vehicle: null, still: `view-${n}`, cam: view.camAt ? view.camAt(t) : view.cam, leg: -1, done: 0, stop: -1, reached: -1, photos: showing(album, t) };
    if (view.camAt && t < view.still) f.still = null;
    if (glide[n] && left < glide[n] / 2) { f.cam = between(f.cam, views[n + 1].camAt ? views[n + 1].camAt(t) : views[n + 1].cam, 0.5 - left / glide[n]); f.still = null; }
    else if (n && since < glide[n - 1] / 2) { f.cam = between(views[n - 1].cam, f.cam, 0.5 + since / glide[n - 1]); f.still = null; }
    if (view.type !== 'trip' && view.type !== 'all') return f;
    if (together) {
      f.vehicles = routes.map(r => drive(r, t, f.cam.zoom));
      for (const v of f.vehicles) { v.scale *= fleet; v.up *= fleet; }
      f.vehicle = f.vehicles[furthest];         // the one you hear
      return f;
    }
    const { leg, done, ...vehicle } = drive(routes[0], t, f.cam.zoom);
    return Object.assign(f, { leg, done, vehicle });
  }
  // Where the vehicle of one route is, and which way it looks.
  function drive(route, t, zoom) {
    const i = clamp(route.findLastIndex(l => t >= l.start), 0, route.length - 1), l = route[i], p = progress(l, t), d = p * l.path.length, [x, y] = l.path.point(d), a = t - l.start, b = l.end + (l.stays || 0) - t;
    const prev = route[i - 1], next = route[i + 1], calm = 0.16;
    let scale = 0.84, way = heading(l, d, zoom);
    // One angle for both halves of a turn, so a vehicle that goes back the way it came never flips over.
    const bend = (from, to) => turn(0, heading(to, 0, zoom) - heading(from, from.path.length, zoom), 1);
    // At a stop the vehicle turns round, or makes room for the next one.
    if (!prev || prev.vehicle !== l.vehicle) scale *= smooth(a / calm);
    else if (a < calm) way -= bend(prev, l) * (0.5 - a / calm / 2);
    if (!next || next.vehicle !== l.vehicle) scale *= smooth(b / calm);
    else if (b < calm) way += bend(l, next) * (0.5 - b / calm / 2);
    const px = l.path.length * TILE * 2 ** zoom, u = clamp(a / (l.end - l.start), 0, 1);
    return { leg: l.i, done: d, kind: l.vehicle, x, y, scale, moving: smooth(Math.min(u, 1 - u) / 0.15), heading: way, up: l.vehicle === 'plane' ? Math.min(110, px * 0.16) * Math.sin(Math.PI * p) ** 0.8 : 0 };
  }

  // ---------- drawing ----------
  const homes = places.map((_, i) => !stops[i].chapter);
  // Many small vehicles: each picture is drawn once and used again.
  const pictures = new Map();
  function small(stage, f, v, pr, k) {
    const ground = pr.point(v.x, v.y), air = pr.point(v.x, v.y, v.up * k);
    if (!ground || !air) return;
    const box = VEHICLE * 2 * k * v.scale * ground[2], px = Math.ceil(VEHICLE * 2 * k * 0.84 * fleet * stage.ratio * 1.15), c = stage.ctx;
    const look = { heading: Math.round((v.heading - f.cam.bearing) / 4) * 4, bearing: 0, pitch: Math.round(Math.max(f.cam.pitch, 30) / 3) * 3, time: 0, moving: 0 };
    const picture = shadow => {
      const key = `${v.kind} ${((look.heading % 360) + 360) % 360} ${look.pitch} ${px} ${shadow}`;
      let p = pictures.get(key);
      if (!p) {
        p = document.createElement('canvas'); p.width = p.height = px;
        const g = p.getContext('2d'); g.imageSmoothingQuality = 'high';
        g.drawImage(stage.vehicles.render(v.kind, { ...look, shadow }), 0, 0, px, px);
        if (pictures.size > 600) pictures.clear();
        pictures.set(key, p);
      }
      return p;
    };
    const lift = v.up * k;
    stage.glow(ground, box, 1);
    c.globalAlpha = stage.look.shadow; c.drawImage(picture(true), ground[0] - box / 2 + (2 + lift * 0.12) * k, ground[1] - box / 2 + 2 * k, box, box);
    c.globalAlpha = 1; c.drawImage(picture(false), air[0] - box / 2, air[1] - box / 2, box, box);
  }

  // How far the vehicles got on these rides by now, and how long ago one last arrived.
  function travelled(list, t) {
    let sum = 0, total = 0, since = Infinity;
    for (const l of list) { total += l.km; if (t >= l.end) since = Math.min(since, t - l.end); sum += l.km * (t >= l.end ? 1 : progress(l, t)); }
    return { sum, total, since };
  }

  function paint(stage, f, pr, k) {
    const c = stage.ctx, { look } = stage, over = f.scene === 'year' || f.scene === 'end', wide = f.scene === 'intro' || over, all = f.scene === 'all', mine = new Set(all ? legs : f.chapter?.legs);
    const dot = (q, r, color) => { c.fillStyle = look.casing; c.beginPath(); c.arc(q[0], q[1], r * 1.45, 0, 7); c.fill(); c.fillStyle = color; c.beginPath(); c.arc(q[0], q[1], r, 0, 7); c.fill(); };
    const lines = (l, part) => {
      const points = part >= 1 ? l.path.points : l.path.before(part * l.path.length), min = 1.2 / pr.scale, out = [];
      for (const p of points) { const o = out.at(-1); if (!o || p === points.at(-1) || Math.abs(p[0] - o[0]) + Math.abs(p[1] - o[1]) > min) out.push(p); }
      return pr.path(out);
    };
    const reach = Math.max(W, H) * 1.6 / pr.scale, near = l => l.box[0] < f.cam.x + reach && l.box[2] > f.cam.x - reach && l.box[1] < f.cam.y + reach && l.box[3] > f.cam.y - reach;
    const done = l => (f.scene === 'intro' ? 0 : over ? 1 : progress(l, f.t)), seen = legs.filter(near);

    // Trips that are over fade back, the one being told stands out.
    for (const l of seen) if (!mine.has(l) && done(l) >= 1) { if (!wide) c.globalAlpha = 0.4; stage.stroke(lines(l, 1), (wide ? 4 : 3) * k, look.route); c.globalAlpha = 1; }
    if (f.scene === 'trip') for (const l of seen) if (mine.has(l) && done(l) < 1) stage.stroke(lines(l, 1), 3 * k, look.ahead, [1 * k, 8 * k]);
    const drawn = seen.filter(l => mine.has(l) && done(l) > 0).map(l => lines(l, done(l)));
    for (const d of drawn) stage.stroke(d, (all ? 6 : 9) * k, look.casing);
    for (const d of drawn) stage.stroke(d, (all ? 3.6 : 5.2) * k, look.route);

    // Dots.
    const spots = [], now = new Set(all ? [] : [...mine].flatMap(l => [l.i, l.i + 1]));
    places.forEach((p, i) => {
      const leg = legs[Math.max(0, i - 1)], been = i === 0 || done(leg) >= 1, q = pr.point(p[0], p[1]);
      const grow = f.scene === 'intro' ? smooth((f.since - 0.3 - 1.1 * i / places.length) / 0.3) : been || now.has(i) ? 1 : 0;
      if (!q || !grow || q[0] < -40 || q[0] > W + 40 || q[1] < -40 || q[1] > H + 40) return;
      spots[i] = q;
      dot(q, (now.has(i) ? 8.5 : 5) * k * grow, been || wide ? look.route : look.dot);
    });

    // Photos lie on the map, under the vehicle and the names.
    const cover = !all && f.photos[0]?.box;
    if (cover) drawPhotos(stage, f.photos, cover, pr.point(...places[f.photos[0].stop]), k, { edge: 6 });
    else for (const p of f.photos) { const r = p.rect(f.t); if (r) drawPhotos(stage, [p], r, pr.point(...places[p.stop]), k, { edge: 4, tilt: false }); }

    for (const vehicle of f.vehicles || (f.vehicle ? [f.vehicle] : [])) if (vehicle.scale > 0.01) { if (together) small(stage, f, vehicle, pr, k); else stage.vehicle({ ...f, vehicle }, pr, k); }

    // Names, the most important first. One that would cover another is left out.
    const car = f.vehicle && pr.point(f.vehicle.x, f.vehicle.y), taken = [[W / 2, H * 0.12, W, H * 0.17], ...(f.chapter ? [[W / 2, H * (H > W ? 0.115 : 0.11) + 70 * k, 200 * k, 38 * k]] : [])], used = new Set();
    if (cover) taken.push(cover);
    const name = (s, q, size, fill, alpha = 1, gap = 27) => {
      if (used.has(s) || !q || alpha <= 0) return;
      c.font = `700 ${size}px "Baloo 2", "Noto Sans", system-ui, sans-serif`;
      const w = Math.min(c.measureText(s).width, W * 0.55) + size * 1.4, h = size * 1.8, x = clamp(q[0], w / 2 + 10 * k, W - w / 2 - 10 * k);
      if (Math.abs(x - q[0]) > w / 2) return;
      const y = [q[1] + gap * k, q[1] - gap * k].find(v => v < H - 34 * k && !taken.some(b => Math.abs(b[0] - x) < (b[2] + w) / 2 + 2 && Math.abs(b[1] - v) < (b[3] + h) / 2 + 2));
      if (y === undefined) return;
      taken.push([x, y, w, h]); used.add(s);
      c.globalAlpha = alpha; stage.pill(s, x, y, size, { fill, color: fill === look.yellow ? look.onYellow : look.ink, max: W * 0.55 }); c.globalAlpha = 1;
    };
    const names = f.scene === 'end' ? 1 - smooth(f.since / 0.3) : 1;      // they make room for the card
    if (together && f.scene !== 'intro') {
      for (const s of signs) {
        const q = pr.point(s.p[0], s.p[1]), alpha = smooth((f.t - s.from) / 0.4) * smooth((s.till - f.t) / 0.4) * names, size = 17 * k;
        if (!q || !(alpha > 0)) continue;
        c.font = `700 ${size}px "Baloo 2", "Noto Sans", system-ui, sans-serif`;
        const w = Math.min(c.measureText(s.name).width, W * 0.55) + size * 1.4;
        c.globalAlpha = alpha; stage.pill(s.name, clamp(q[0], w / 2 + 10 * k, W - w / 2 - 10 * k), q[1] + 24 * k, size, { max: W * 0.55 }); c.globalAlpha = 1;
      }
    } else if (over) {
      for (const s of signs) name(s.name, pr.point(s.p[0], s.p[1]), 16 * k, look.paper, f.scene === 'end' ? names : smooth((f.since - 0.2) / 0.4), 22);
    } else if (f.scene === 'trip') {
      const to = f.leg + 1, there = legs[f.leg].path.length - f.done < 1e-12 || done(legs[f.leg]) > 0.97;
      name(stops[to].name, spots[to], 23 * k, there ? look.yellow : look.paper, 1, 36);
      for (const i of [...now].sort((a, b) => homes[a] - homes[b])) {
        const q = spots[i], gap = q && car ? Math.hypot(q[0] - car[0], q[1] - car[1]) / k : 999;       // names step aside for the vehicle
        name(stops[i].name, q, 18 * k, look.paper, clamp((gap - 48) / 30, 0, 1));
      }
    }

    // Words.
    stage.credit(k);
    const top = H * (H > W ? 0.115 : 0.11), title = this.trip.title?.trim();
    if (f.chapter) {
      const come = smooth((f.t - first.get(f.chapter.id)) / 0.25), go = smooth((last.get(f.chapter.id) - f.t) / 0.15);
      c.globalAlpha = come * go;
      stage.text(f.chapter.name || '', W / 2, top + (1 - come) * 14 * k, 44 * k, { weight: 800, halo: 10 * k, max: W * 0.86 });
      // Counts along with the vehicle, and bounces each time it gets somewhere.
      const { sum, total, since } = travelled(f.chapter.legs, f.t);
      if (sum > 0) stage.text(`+${kmCount(sum, total)} km`, W / 2, top + (f.chapter.from ? 70 : 42) * k + (1 - come) * 14 * k, 27 * k * (1 + 0.3 * Math.sin(Math.PI * clamp(since / 0.35, 0, 1))), { weight: 800, color: look.route, halo: 7 * k, steady: true });
      if (f.chapter.from) stage.text(chapterDays(f.chapter), W / 2, top + 38 * k + (1 - come) * 14 * k, 24 * k, { weight: 700, halo: 7 * k });
    } else {
      const show = f.scene === 'intro' ? smooth(f.since / 0.4) * (together ? 1 : smooth((INTRO - f.since) / 0.2)) : all || together || f.scene === 'end' ? 1 : smooth((f.since - 0.1) / 0.5);
      const counting = all || (together && f.scene === 'intro');      // everyone's distance adds up on the way
      c.globalAlpha = show;
      if (title) stage.text(title, W / 2, top - (1 - show) * 14 * k, 60 * k, { weight: 800, halo: 12 * k, max: W * 0.86 });
      c.globalAlpha = show * names;
      if (names > 0) stage.text(`${chapters.length} ${chapters.length === 1 ? 'trip' : 'trips'} · ${kmCount(counting ? travelled(legs, f.t).sum : distance, distance)} km`, W / 2, top + 46 * k, 25 * k, { steady: together, weight: 700, halo: 7 * k, max: W * 0.8 });
      if (f.scene === 'end') {
        drawCard(stage, stats, type, f.since, k);
        // the small sign-off that brings new people to the site
        const a = smooth((f.since - 0.6) / 0.5), line = `Make your own: ${SITE_URL}`;
        c.globalAlpha = a; c.font = `700 ${18 * k}px "Baloo 2", "Noto Sans", system-ui, sans-serif`;
        stage.pill(line, W / 2, H * (H > W ? 0.885 : 0.88) + (1 - a) * 10 * k, 18 * k * Math.min(1, W * 0.8 / c.measureText(line).width));
      }
    }
    c.globalAlpha = 1;
  }
  const stats = yearStats({ trip, legs, distance }), type = travellerType(stats), quick = new Set(minor.flatMap(c => c.legs.map(l => l.i)));
  return { size, shape, trip, places, legs, scenes: views, duration, distance, album, stats, type, calm: CARD_CALM, at, paint, wantsRoad: i => !quick.has(i) };
}

/** After an edit: home twice in a row becomes one, and a trip without places is gone. */
export function tidyRecap(trip) {
  const stops = [], legs = [];
  trip.stops.forEach((s, i) => {
    const last = stops.at(-1);
    if (last && !last.chapter && !s.chapter && (last.name === s.name || (last.home && s.home)) && km(last, s) < 15) return;
    if (last) legs.push({ from: last.id, to: s.id, vehicle: trip.legs[i - 1].vehicle });
    stops.push(s);
  });
  // A place that moved into another trip belongs to that trip now, so no trip is cut in two.
  const { recap, ...rest } = trip, seen = new Set();
  let last = null;
  stops.forEach((s, i) => {
    if (!s.chapter) return;
    if (s.chapter !== last && seen.has(s.chapter)) stops[i] = { ...s, chapter: last }; else last = s.chapter;
    seen.add(last);
  });
  const owners = new Set(legChapters({ stops, legs })), chapters = recap.chapters.filter(c => owners.has(c.id));
  return { ...rest, stops, legs, ...(chapters.length && { recap: { ...recap, chapters } }) };
}
