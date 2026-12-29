// The page: the list of places, the pop-ups and the player.
import { CODE_URL, SITE_NAME } from '../config.js';
import { allTownsLoaded, loadPlaces, nearestPlace, plain, searchPlaces, similarPlaces, townAt, warmUpTowns } from '../timeline-importer/places.js';
import { addStop, emptyTrip, mergeStop, moveStop, newId, removeStop, setVehicle, updateStop } from '../timeline-importer/trip.js';
import { QUALITIES, TOO_LONG, canEncode, canSave, guess, saveVideo } from './exporter.js';
import { SHAPES, buildFilm } from './film.js';
import { km } from './geo.js';
import { LOOKS } from './look.js';
import { mapStyle } from './mapstyle.js';
import { MOST, addPhoto, photoUrl, tidyPhotos } from './photos.js';
import { chapterDays, legChapters, tidyRecap } from './recap.js';
import { searchOnline } from './search.js';
import { loadRoad } from './routes.js';
import { LiveSound } from './sound.js';
import { findCoast } from './sea.js';
import { StageLater } from './stage-later.js';
import { PICTURES as pictures, VEHICLES } from './vehicle-list.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const { data, aria, ...rest } = props, n = Object.assign(document.createElement(tag), rest);
  Object.assign(n.dataset, data);
  for (const [k, v] of Object.entries(aria || {})) n.setAttribute(k === 'role' ? 'role' : `aria-${k}`, v);
  n.append(...children.filter(c => c !== null && c !== undefined));
  return n;
};
const icon = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', d); s.append(p); return s; };
const X = 'M6 6l12 12M18 6L6 18', PLUS = 'M12 5v14M5 12h14', UP_DOWN = 'M12 4v16M7.500 8.500L12 4l4.500 4.500M7.500 15.500L12 20l4.500-4.500', PENCIL = 'M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19z', BIN = 'M4 7h16M9.500 7V4h5v3M6.500 7l1 13h9l1-13M10.500 11v5M13.500 11v5', CAMERA = 'M4 8h3.500l1.500-2.500h6L16.500 8H20v11H4zM12 10a3.300 3.300 0 1 0 0 6.600a3.300 3.300 0 1 0 0-6.600', PLAY = 'M8 5.5v13l11-6.5z', PAUSE = 'M7 5h4v14H7zM13 5h4v14h-4z';
const SUN = 'M12 7.500a4.500 4.500 0 1 0 0 9a4.500 4.500 0 1 0 0-9zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.400 1.400M17.600 17.600L19 19M5 19l1.400-1.400M17.600 6.400L19 5', MOON = 'M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z';
const SOUND_ON = 'M4 9.500h3.500L12 5.500v13l-4.500-4H4zM15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11', SOUND_OFF = 'M4 9.500h3.500L12 5.500v13l-4.500-4H4zM16 9.500l5 5M21 9.500l-5 5';
const EXAMPLE = {
  title: 'My India trip',
  stops: [['Delhi', 28.6448, 77.2167], ['Agra', 27.1767, 78.0081], ['Jaipur', 26.9124, 75.7873], ['Mumbai', 18.9388, 72.8354], ['Goa', 15.4989, 73.8278], ['Hampi', 15.335, 76.46]].map(([name, lat, lng], i) => ({ id: `e${i}`, name, lat, lng, country: 'IN' })),
  legs: ['auto', 'train', 'plane', 'boat', 'bike'].map((vehicle, i) => ({ from: `e${i}`, to: `e${i + 1}`, vehicle })),
};
const STORE = 'triptoon-trip';

// ---------- state ----------
// Choices from "Video options". length: seconds, or 0 until someone moves the slider. Then a film gets its natural length, up to about a minute.
const SHORTEST = 30, LONGEST = 300;
let length = 0, together = false;               // a trip always opens "One by one"
try { const s = +localStorage.getItem('triptoon-length'); if (s >= SHORTEST && s <= LONGEST) length = s; } catch { /* private mode */ }
let trip = emptyTrip(''), shape = 'tall', film = null, time = 0, playing = false, busy = false, last = 0;
let soundOn = true;
const allAtOnce = () => together && trip.recap?.chapters.length > 1;
const audible = () => soundOn && !allAtOnce();         // many vehicles at once would only be noise
const sound = new LiveSound(), startSound = () => sound.start(trip.legs.map(l => l.vehicle));
try {
  const saved = JSON.parse(localStorage.getItem(STORE));
  if (saved?.sound === false) soundOn = false;
  if (saved && good(saved.trip)) { trip = saved.trip; if (Object.hasOwn(SHAPES, saved.shape)) shape = saved.shape; }
} catch { /* a fresh start is fine */ }

function good(t) {
  return Boolean(t && Array.isArray(t.stops) && Array.isArray(t.legs) && t.legs.length === Math.max(0, t.stops.length - 1)
    && t.legs.every(l => VEHICLES.some(v => v.id === l?.vehicle))
    && t.stops.every(s => s && Number.isFinite(s.lat) && Number.isFinite(s.lng) && Math.abs(s.lat) <= 90 && Math.abs(s.lng) <= 180
      && (!s.photos || (Array.isArray(s.photos) && s.photos.every(p => typeof p === 'string'))))
    && (t.title == null || typeof t.title === 'string') && t.stops.every(s => typeof s.id === 'string')
    && (!t.recap || (Array.isArray(t.recap.chapters) && t.recap.chapters.length && t.recap.chapters.every(c => c?.id && Date.parse(c.from) <= Date.parse(c.to)))));
}
const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ trip, shape, sound: soundOn })); } catch { /* private mode */ } };

// The look of the video. It stays light until someone picks dark, whatever the page looks like.
let look = 'light';
try { const l = localStorage.getItem('triptoon-video-look'); if (Object.hasOwn(LOOKS, l)) look = l; } catch { /* private mode */ }
$('screen').dataset.look = look;                       // for the picture shown before the map is there
function setLook(next) {
  look = next; keep('triptoon-video-look', look);
  $('screen').dataset.look = look;
  stage.setLook(look);
  if (!playing) show();
}
const stage = new StageLater($('film'), $('map'), look);     // the page works while the map still loads
let previewRatio = 1;

function change(next, { keepTime = false } = {}) {
  if (undoing) hideToast();                      // "Undo" only takes back the last step, never the work after it
  trip = next.recap ? tidyRecap(next) : next;
  save();
  render();
  rebuild(keepTime);
  options(); soundButton();
  if (playing && audible()) startSound();        // a new vehicle needs its sound
  forgetLater();
  roads = fetchRoads();
}
/** Remembers the trip as it is now. Call the answer to bring it back. */
function bookmark() {
  const before = trip, was = together, long = length;
  return options => { together = was; length = long; change(before, options); };
}
/** Loads a whole trip, for example from the Timeline importer. */
export function setTrip(next) {
  if (!good(next)) throw new Error('That trip has missing or broken places.');
  together = false; opened = null; ownTitle = '';
  change(structuredClone(next));
}

function rebuild(keepTime) {
  const at = film && keepTime ? time / film.duration : 0;
  film = trip.stops.length > 1 ? buildFilm(trip, shape, { seconds: length, together: allAtOnce() }) : null;
  if (!film) pause();
  time = film ? at * film.duration : 0;
  showLength();
  layout();
  show();
}
let roadRun = 0, roads = null, lateRoad = false;       // roads: settles when every road has been asked for
async function fetchRoads() {
  const run = ++roadRun, { stops, legs } = trip;
  // The traveller type of a recap depends on which places are by the sea.
  if (trip.recap && await findCoast(stops).catch(() => false)) {
    if (run !== roadRun) return;
    if (busy) lateRoad = true; else rebuild(true);
  }
  for (let i = 0; i < legs.length; i++) {
    if (film?.wantsRoad?.(i) === false) continue;
    const found = await loadRoad(stops[i], stops[i + 1], legs[i].vehicle, () => run === roadRun);
    if (run !== roadRun) return;
    if (found) { if (busy) lateRoad = true; else rebuild(true); }
  }
}

// ---------- player ----------
function layout() {
  $('transport').hidden = !film;
  const size = film?.size || SHAPES[shape], box = $('screen').parentElement, css = getComputedStyle(box);
  const w = box.clientWidth - parseFloat(css.paddingLeft) * 2, h = box.clientHeight - parseFloat(css.paddingTop) * 2 - (film ? $('transport').offsetHeight + 14 : 0), k = Math.max(80 / Math.min(...size), Math.min(w / size[0], h / size[1]));
  Object.assign($('screen').style, { width: `${size[0] * k}px`, height: `${size[1] * k}px` });
  previewRatio = Math.min(1.5, Math.max(0.75, k * devicePixelRatio));
  if (!busy) stage.resize(size, previewRatio);
}
function show() {
  $('bigplay').hidden = !inviting();
  $('hello').hidden = Boolean(film);
  $('hello-text').hidden = !trip.stops.length;
  $('hero').hidden = trip.stops.length > 0;
  $('recap').hidden = !trip.stops.length || !!trip.recap;        // the big card is there before the first place
  $('make').disabled = !film || !stage.real;
  $('reset').hidden = !trip.stops.length;
  $('reset').textContent = trip.stops.every(s => EXAMPLE.stops.some(e => e.id === s.id)) ? 'Make my own trip' : 'Start again';
  if (busy) return;
  if (film) stage.draw(film, time); else stage.blank();
  tick();
}
const clock = s => { s = Math.round(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function tick() {
  if (!film) return;
  $('seek').value = time / film.duration * 1000;
  $('seek').setAttribute('aria-valuetext', `${clock(time)} of ${clock(film.duration)}`);
  $('time').textContent = clock(film.duration - time);
  $('bigplay').hidden = !inviting();
}
// The big play button only shows at the start and the end, so it never hides the vehicle. The card at the end of a recap stays free too.
const inviting = () => film && !playing && !busy && (time < 0.1 || (time > film.duration - 0.1 && !film.stats));
function buttons() {
  $('play').replaceChildren(icon(playing ? PAUSE : PLAY));
  $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  $('bigplay').hidden = !inviting();
}
function play() {
  if (!film || playing || busy) return;
  if (time >= film.duration - 0.05) time = 0;
  if (audible()) startSound();
  playing = true; last = performance.now(); buttons();
  requestAnimationFrame(frame);
}
function pause() { playing = false; sound.stop(); buttons(); }
function frame(now) {
  if (!playing) return;
  if (!stage.real) { last = now; requestAnimationFrame(frame); return; }      // the film starts when the map is there
  time += Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;       // a slow phone slows down, it never skips
  if (time >= film.duration) { time = film.duration; pause(); }
  stage.draw(film, time); tick();
  if (playing) { if (audible()) sound.follow(film.at(time).vehicle); requestAnimationFrame(frame); }
}
stage.onmap = () => { if (!playing && !busy) { film ? stage.draw(film, time) : stage.blank(); } };
$('play').onclick = () => (playing ? pause() : play());
$('bigplay').onclick = play;
// One switch for the preview and the saved video.
function soundButton() {
  $('sound').replaceChildren(icon(audible() ? SOUND_ON : SOUND_OFF));
  $('sound').setAttribute('aria-pressed', audible());
  $('sound').disabled = allAtOnce();
  $('sound').title = allAtOnce() ? 'All together has no sound' : soundOn ? 'Sound is on' : 'Sound is off, also in the video you save';
}
$('sound').onclick = () => { soundOn = !soundOn; if (!soundOn) sound.stop(); else if (playing) startSound(); soundButton(); save(); };
soundButton();
// Pages in the background stop drawing, so the sound stops too.
document.addEventListener('visibilitychange', () => { if (document.hidden) sound.stop(); else if (playing && audible()) startSound(); });
$('film').onclick = () => (playing ? pause() : play());
$('seek').oninput = () => { if (!film) return; pause(); time = $('seek').value / 1000 * film.duration; stage.draw(film, time); tick(); };
new ResizeObserver(() => { layout(); if (!playing) show(); }).observe($('screen').parentElement);

// ---------- list of places ----------
const vehicleName = id => VEHICLES.find(v => v.id === id)?.label || 'Car';
const CLOSE = 30;                               // km: stops this near could be one place
// The list is drawn again after every change, so put the keyboard back where it was.
const focusOn = key => key && document.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
function render() {
  const key = document.activeElement?.dataset?.key;
  if (document.activeElement !== $('title')) $('title').value = trip.title || '';
  const rows = trip.stops.map((s, i) => {
    const row = el('li', { className: 'stop', data: { stop: s.id } }, mover(s),
      el('button', { className: 'name', data: { key: `name-${s.id}` }, aria: { label: `${s.name || 'No name'}. Change this place` }, onclick: () => editStop(s.id), title: 'Change this place' }, el('span', {}, s.name || 'No name'), icon(PENCIL)),
      photoButton(s),
      el('button', { className: 'icon', aria: { label: `Remove ${s.name}` }, title: 'Remove', onclick: () => once(() => remove(s)) }, icon(BIN)));
    const leg = trip.legs[i];
    if (!leg) return [row];
    return [row, el('li', { className: 'leg' }, el('button', { className: 'ride', data: { key: `ride-${leg.to}` }, aria: { label: `${vehicleName(leg.vehicle)} to ${trip.stops[i + 1].name}. Change vehicle` }, onclick: () => chooseVehicle(i) },
      el('img', { src: pictures[leg.vehicle] || pictures.car, alt: '' }), vehicleName(leg.vehicle), icon(PENCIL)),
      km(s, trip.stops[i + 1]) < CLOSE ? el('button', { className: 'text join', aria: { label: `Join ${s.name} and ${trip.stops[i + 1].name} into one place` }, onclick: () => chooseName(s, trip.stops[i + 1]) }, 'Join as one place') : null,
      el('button', { className: 'icon insert', data: { key: `add-${leg.to}` }, aria: { label: `Add a place between ${s.name} and ${trip.stops[i + 1].name}` }, title: 'Add a place here', onclick: () => addBetween(i) }, icon(PLUS)))];
  });
  $('stops').replaceChildren(...(trip.recap && trip.legs.length ? tripRows(rows) : rows.flat()));
  $('find').placeholder = trip.stops.length ? 'Add the next place' : 'Where did you start?';
  focusOn(key);
}
// ---------- changing the order ----------
// The positions a place can move to: anywhere, or in a recap anywhere inside its own trip.
function reach(stop) {
  if (!trip.recap) return [0, trip.stops.length - 1];
  const mine = trip.stops.flatMap((s, i) => (s.chapter && s.chapter === stop.chapter ? [i] : []));
  return mine.length ? [mine[0], mine.at(-1)] : [0, 0];
}
function reorder(id, to) {
  const back = bookmark(), stop = trip.stops.find(s => s.id === id);
  if (!stop || trip.stops.indexOf(stop) === to) return;
  change(moveStop(trip, id, to), { keepTime: true });
  focusOn(`move-${id}`);
  toast(trip.recap ? `Moved ${stop.name}` : `${stop.name} is now place ${to + 1} of ${trip.stops.length}`, 'Undo', () => { back({ keepTime: true }); focusOn(`move-${id}`); });
}
// The red dot of a place. Drag it, use the arrow keys, or tap it for "Go earlier" and "Go later".
function mover(stop) {
  const [from, to] = reach(stop);
  if (from === to) return el('span', { className: 'dot' });
  let dragged = false;
  return el('button', { className: 'mover', data: { key: `move-${stop.id}` }, title: 'Drag to change the order', aria: { label: `Move ${stop.name}. Use the up and down arrow keys` },
    onpointerdown: e => { dragged = false; if (e.isPrimary && e.button === 0) drag(e, stop, () => { dragged = true; }); },
    onclick: () => { if (!dragged) editStop(stop.id); },
    onkeydown: e => {
      const by = { ArrowUp: -1, ArrowDown: 1 }[e.key], [first, last] = reach(stop), next = trip.stops.findIndex(s => s.id === stop.id) + by;
      if (!by) return;
      e.preventDefault();
      if (next >= first && next <= last) reorder(stop.id, next);
    } }, el('span', {}, icon(UP_DOWN)));
}
let dragging = false;
// The place follows the finger and the others make room. The vehicles stay where they are, as in moveStop.
function drag(down, stop, onStart) {
  if (dragging) return;
  const handle = down.currentTarget, list = $('stops'), [first, last] = reach(stop), from = trip.stops.findIndex(s => s.id === stop.id);
  const rows = trip.stops.slice(first, last + 1).map(s => list.querySelector(`[data-stop="${CSS.escape(s.id)}"]`));
  if (rows.some(r => !r)) return;
  const row = rows[from - first], slots = rows.map(r => r.offsetTop), listTop = () => list.getBoundingClientRect().top;
  const start = down.clientY - listTop();        // measured from the list, so scrolling doesn't matter
  let y = down.clientY, to = from, active = false, timer = 0;
  dragging = true;
  try { handle.setPointerCapture(down.pointerId); } catch { /* the finger is already gone */ }
  const place = () => {
    const by = Math.max(slots[0] - slots[from - first], Math.min(slots.at(-1) - slots[from - first], y - listTop() - start)), top = slots[from - first] + by;
    to = first + slots.reduce((best, s, i) => (Math.abs(s - top) < Math.abs(slots[best] - top) ? i : best), 0);
    rows.forEach((r, i) => {
      const at = first + i, shift = at > from && at <= to ? -1 : at < from && at >= to ? 1 : 0;
      r.style.transform = `translateY(${r === row ? by : slots[i + shift] - slots[i]}px)`;
    });
  };
  // Near the edge of what can be seen, the list scrolls along.
  const scroll = () => {
    const panel = list.closest('.panel'), own = getComputedStyle(panel).overflowY !== 'visible', box = own ? panel : document.scrollingElement;
    const stage = document.querySelector('.stage'), covered = !own && getComputedStyle(stage).position === 'sticky' ? stage.getBoundingClientRect().bottom : 0;
    const foot = panel.querySelector('.finish'), top = own ? panel.getBoundingClientRect().top : Math.max(0, covered), bottom = getComputedStyle(foot).position === 'sticky' ? foot.getBoundingClientRect().top : innerHeight;
    const over = y < top + 50 ? y - top - 50 : y > bottom - 50 ? y - bottom + 50 : 0;
    // Not past the list itself: there is nowhere to drop a place there.
    const more = over < 0 ? row.getBoundingClientRect().top < top + 50 && to > first : row.getBoundingClientRect().bottom > bottom - 50 && to < last;
    if (over && more) { box.scrollTop += Math.max(-14, Math.min(14, over / 4)); place(); }
    timer = requestAnimationFrame(scroll);
  };
  const move = e => {
    if (e.pointerId !== down.pointerId) return;
    y = e.clientY;
    if (!active) {
      if (Math.abs(y - down.clientY) < 5) return;
      active = true; onStart();
      list.classList.add('sorting'); row.classList.add('dragged');
      timer = requestAnimationFrame(scroll);
    }
    place();
  };
  const finish = keepIt => {
    cancelAnimationFrame(timer);
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel); removeEventListener('keydown', key, true);
    list.classList.remove('sorting'); row.classList.remove('dragged');
    for (const r of rows) r.style.transform = '';
    dragging = false;
    if (keepIt && active) reorder(stop.id, to);
  };
  const up = e => { if (e.pointerId === down.pointerId) finish(true); }, cancel = e => { if (e.pointerId === down.pointerId) finish(false); };
  const key = e => { if (e.key === 'Escape') { e.preventDefault(); finish(false); } };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel); addEventListener('keydown', key, true);
}
// A recap has many places, so it shows its trips. Tapping one opens its places.
let opened = null;
function tripRows(rows) {
  const owner = legChapters(trip), out = [];
  for (const c of trip.recap.chapters) {
    const mine = owner.flatMap((id, i) => (id === c.id ? [i] : [])), show = opened === c.id;
    if (!mine.length) continue;
    out.push(el('li', { className: 'stop chapter' }, el('span', { className: 'dot' }),
      el('button', { className: 'name', data: { key: `trip-${c.id}` }, aria: { expanded: String(show) }, onclick: () => { opened = show ? null : c.id; render(); } }, el('span', {}, c.name, el('small', {}, chapterDays(c))), icon(show ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6')),
      el('button', { className: 'icon', aria: { label: `Remove ${c.name}` }, title: 'Remove', onclick: () => once(() => removeTrip(c)) }, icon(BIN))));
    // The first place, then each ride with the place it goes to.
    if (show) out.push(...[rows[mine[0]][0], ...mine.flatMap(i => [rows[i][1], rows[i + 1][0]])].map(r => { r.classList.add('inner'); return r; }));
  }
  return out;
}
// The list moves up after a removal, so the second tap of a double tap would take the next one too.
let removed = 0;
function once(run) { const now = performance.now(); if (now - removed < 450) return; removed = now; run(); }
// The name of a trip in a recap follows its places: name is what the place is called now, or empty if it is gone.
function retitle(next, stop, name = '') {
  const id = stop.chapter, mine = next.stops.filter(s => s.chapter === id), chapter = next.recap?.chapters.find(c => c.id === id);
  if (!chapter?.name || !mine.length || name === stop.name || mine.some(s => s.name === stop.name)) return next;
  const parts = chapter.name.split(/, | and /), at = parts.indexOf(stop.name);
  if (at < 0) return next;
  parts.splice(at, 1, ...(name && !parts.includes(name) ? [name] : []));
  const more = parts.at(-1) === 'more', names = more ? parts.slice(0, -1) : parts;
  const words = !names.length ? mine[0].name : more ? `${names.join(', ')} and more` : names.join(names.length > 2 ? ', ' : ' and ');
  return { ...next, recap: { ...next.recap, chapters: next.recap.chapters.map(c => (c === chapter ? { ...c, name: words } : c)) } };
}
function removeTrip(c) {
  const back = bookmark();
  change(trip.stops.filter(s => s.chapter === c.id).reduce((t, s) => removeStop(t, s.id), trip));
  toast(`Removed ${c.name}`, 'Undo', () => back());
}
function join(stop, into) {
  const back = bookmark(), count = () => trip.stops.reduce((n, s) => n + (s.photos?.length || 0), 0), had = count();
  change(retitle(mergeStop(trip, stop.id, into.id), stop, into.home ? '' : into.name));
  const lost = had - count();
  toast(`${stop.name} is now part of ${into.name}${lost ? `. A place can show ${MOST} photos, so ${lost} ${lost === 1 ? 'was' : 'were'} left out` : ''}`, 'Undo', () => { back(); focusOn(`name-${stop.id}`); });
}
function remove(stop) {
  const back = bookmark();
  change(retitle(removeStop(trip, stop.id), stop));
  toast(`Removed ${stop.name}`, 'Undo', () => { back(); focusOn(`name-${stop.id}`); });
}
// ---------- photos ----------
// The camera next to a place. With photos it shows the first one, and opens all of them.
let reading = null;                            // the place whose photos are being opened right now
function photoButton(stop) {
  const n = stop.photos?.length || 0, first = n ? el('img', { alt: '' }) : null;
  if (n) photoUrl(stop.photos[0]).then(url => { if (url) first.src = url; else first.replaceWith(icon(CAMERA)); });
  return el('button', { className: `icon photo${n ? ' full' : ''}${reading === stop.id ? ' reading' : ''}`, data: { key: `photo-${stop.id}` }, title: n ? 'Photos of this place' : 'Add photos', disabled: Boolean(reading),
    aria: { label: n ? `Photos of ${stop.name}: ${n}` : `Add photos of ${stop.name}` }, onclick: () => (n ? showPhotos(stop.id) : pickPhotos(stop.id)) }, first || icon(CAMERA), n > 1 ? el('b', { aria: { hidden: 'true' } }, String(n)) : null);
}
const photosOf = id => trip.stops.find(s => s.id === id)?.photos || [];
function setPhotos(id, photos) {
  const { photos: _, ...stop } = trip.stops.find(s => s.id === id);
  change({ ...trip, stops: trip.stops.map(s => (s.id === id ? { ...stop, ...(photos.length && { photos }) } : s)) }, { keepTime: true });
}
// Deletes photos that were taken out, once "Undo" can't bring them back.
let forgetting = 0;
const forgetLater = () => { clearTimeout(forgetting); forgetting = setTimeout(forgetPhotos, 60000); };
function forgetPhotos() {
  if (reading || !$('toast').hidden || dialog.open) return forgetLater();
  let other = null;                            // the trip may have been changed in another tab
  try { other = JSON.parse(localStorage.getItem(STORE))?.trip; } catch { /* private mode */ }
  tidyPhotos(new Set([trip, other].flatMap(t => t?.stops || []).flatMap(s => s?.photos || [])));
}
const picker = $('photos');
let pickFor = null;
function pickPhotos(id) { pickFor = id; picker.value = ''; picker.click(); }
picker.onchange = async () => {
  const id = pickFor, files = [...picker.files], room = MOST - photosOf(id).length;
  if (!files.length || reading) return;
  if (dialog.open) dialog.close();
  pause();
  reading = id; render();
  const slow = setTimeout(() => toast('Getting your photos ready…'), 800), added = [];
  let bad = 0;
  // One at a time, because big photos need a lot of memory.
  for (const file of files) {
    if (added.length === room) break;
    try { added.push(await addPhoto(file)); } catch (e) { console.warn('Could not open a photo', e); bad++; }
  }
  clearTimeout(slow); reading = null;
  if (!trip.stops.some(s => s.id === id)) return render();      // removed in the meantime
  if (!added.length) { render(); return toast('That picture didn’t open. Try another one.'); }
  setPhotos(id, [...photosOf(id), ...added]);
  focusOn(`photo-${id}`);
  // Shows the new photo in the video right away.
  const spot = film?.album?.find(p => p.id === added[0]);
  if (spot && !busy) { time = Math.min(spot.from + 0.7, spot.to - 0.35); stage.draw(film, time); tick(); }
  const fit = added.filter(id => film?.album?.some(p => p.id === id)).length, all = added.length;
  toast(bad ? `${bad} ${bad === 1 ? 'picture' : 'pictures'} didn’t open. The others are in.` : files.length > room ? `A place can show ${MOST} photos, so we took the first ${added.length}.`
    : film && !fit ? `No room for ${all === 1 ? 'this photo' : 'these photos'}. Make the video longer under “Video options”.`
    : film && fit < all && !allAtOnce() ? `Only ${fit} of ${all} photos fit. Make the video longer under “Video options”.` : all === 1 ? 'Photo added. It stays on your device.' : `${all} photos added. They stay on your device.`);
};
function showPhotos(id) {
  const stop = trip.stops.find(s => s.id === id), photos = photosOf(id);
  open(`Photos of ${stop.name}`, [
    el('div', { className: 'photos' }, ...photos.map((p, i) => {
      const img = el('img', { alt: `Photo ${i + 1}` });
      photoUrl(p).then(url => { if (url) img.src = url; });
      return el('div', {}, img, el('button', { className: 'icon', aria: { label: `Remove photo ${i + 1}` }, title: 'Remove', onclick: () => {
        const back = bookmark();
        setPhotos(id, photosOf(id).filter(o => o !== p));
        dialog.close();                          // "Undo" can't be reached behind a pop-up
        toast('Photo removed', 'Undo', () => back({ keepTime: true }));
      } }, icon(X)));
    })),
    photos.length < MOST ? el('div', { className: 'row' }, el('button', { className: 'btn plain', onclick: () => pickPhotos(id) }, 'Add more photos')) : null,
    el('div', { className: 'row' }, el('button', { className: 'btn main', onclick: () => dialog.close() }, 'Done')),
  ]);
}
let toastTimer, undoing = false;
function hideToast() { clearTimeout(toastTimer); undoing = false; $('toast').hidden = true; }
function toast(message, action, run) {
  const box = $('toast'), hide = hideToast;
  undoing = action === 'Undo';
  const wait = () => { clearTimeout(toastTimer); toastTimer = setTimeout(hide, action ? 10000 : 6000); };
  const button = action && el('button', { onclick: () => { clearTimeout(toastTimer); hide(); run(); } }, action);
  box.replaceChildren(el('span', {}, message), ...(button ? [button] : []));
  box.hidden = false;
  // It stays while someone points at it or has reached it with the keyboard.
  box.onpointerenter = () => clearTimeout(toastTimer);
  box.onpointerleave = wait;
  box.onfocusin = () => { if (button?.matches(':focus-visible')) clearTimeout(toastTimer); };
  box.onfocusout = wait;
  wait();
  // The button that was just pressed may be gone. Undo is the best next stop.
  if (button && (document.activeElement === document.body || document.activeElement?.hidden)) button.focus({ preventScroll: true });
}
$('title').oninput = () => { if (undoing) hideToast(); trip = { ...trip, title: $('title').value }; save(); if (film) { film.trip = trip; if (!playing) stage.draw(film, time); } };
$('title').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
let ownTitle = '';                             // a name typed before looking at the example comes back afterwards
$('reset').onclick = () => { const back = bookmark(); length = 0; keep('triptoon-length', 0); change(emptyTrip(ownTitle)); ownTitle = ''; toast('Trip cleared', 'Undo', () => { back(); keep('triptoon-length', length); }); };
$('example').onclick = () => { const own = trip.stops.length ? '' : trip.title || ''; setTrip(EXAMPLE); ownTitle = own; play(); $('play').focus({ preventScroll: true }); };

// ---------- finding a place ----------
// Typing searches the bundled town list. The online search only runs when asked,
// because the free service is meant for occasional use.
// "Goa" finds Panaji, but someone who typed Goa wants to read Goa.
const asTyped = (p, typed, text = typed.split(',')[0]) => (plain(p.region || '') === plain(text) && plain(p.name) !== plain(text) ? { ...p, name: p.region, region: p.name } : p);
// Towns that share a name: one that is already in the trip comes first, then one in the country of the
// last place, then the one nearest to it. Never one that is tiny next to the other.
async function nearestTwin(found, last) {
  if (!last || !found.length) return found;
  const name = plain(found[0].name), twins = found.filter(p => plain(p.name) === name && p.population >= found[0].population / 10);
  if (twins.length < 2) return found;
  const country = last.country || last.town?.split('|')[2] || (allTownsLoaded() && (await nearestPlace(last.lat, last.lng).catch(() => null))?.countryCode);
  if (!country && !allTownsLoaded()) return found;      // the biggest one, until the whole list is here
  const rank = p => (trip.stops.some(s => km(s, p) < 5) ? 0 : p.countryCode === country ? 1 : 2);
  const [best] = twins.sort((a, b) => rank(a) - rank(b) || km(last, a) - km(last, b));
  return best ? [best, ...found.filter(p => p !== best)] : found;
}
const where = p => [p.region, p.country].filter((v, k, a) => v && v !== p.name && a.indexOf(v) === k).join(', ');
// The year card counts towns and countries, so a place added to a recap needs to say which town it is.
async function withTown(place) {
  const places = trip.recap && await loadPlaces().catch(() => null), town = places && townAt(places, place.lat, place.lng);
  return town ? { ...place, town: [town.name, town.region, town.countryCode].join('|') } : place;
}
// In a recap a new place joins the last trip, and that trip opens to show it.
function add(place) {
  const chapter = trip.recap?.chapters.at(-1)?.id;
  if (chapter) opened = chapter;
  change(addStop(trip, { ...place, ...(chapter && { chapter }) }));
}
// The + between two places. In a recap the new place belongs to the trip it was added to.
function addBetween(i) {
  const [a, b] = [trip.stops[i], trip.stops[i + 1]], chapter = trip.recap && legChapters(trip)[i];
  const find = el('input', { placeholder: 'Type a place', autocomplete: 'off', data: { first: '' }, aria: { role: 'combobox', expanded: 'false', controls: 'between', label: 'Type a place' } }), list = el('ul', { className: 'found', id: 'between', hidden: true, aria: { role: 'listbox' } });
  const put = place => {
    const back = bookmark(), id = newId();
    change(addStop(trip, { ...place, id, ...(chapter && { chapter }) }, trip.stops.findIndex(s => s.id === b.id)), { keepTime: true });
    focusOn(`name-${id}`);
    toast(`Added ${place.name}`, 'Undo', () => { back({ keepTime: true }); focusOn(`add-${b.id}`); });
  };
  finder(find, list, place => { dialog.close(); put(place); }, () => a);
  open(`Add a place between ${a.name} and ${b.name}`, [
    el('div', { className: 'search' }, find), list,
    el('div', { className: 'ways' }, el('button', { className: 'text', onclick: () => pickOnMap(null, async place => put(await withTown(place)), a) }, 'Pick on the map')),
  ]);
}
function finder(input, list, onPick, last = () => null) {
  let items = [], on = 0, run = 0, said = '', busyWith = 0, eager = 0;      // busyWith: the search still looking, eager: the one Enter was pressed for
  const close = () => { list.hidden = true; items = []; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const choose = async item => {
    if (!item) return;
    if (item.online) return online(input.value.trim());
    input.value = ''; close(); onPick(await withTown({ name: item.name, lat: item.lat, lng: item.lng, ...(item.countryCode && { country: item.countryCode }) }));
  };
  const draw = note => {
    said = note;
    const tip = note ? [el('li', { className: 'note', aria: { role: 'presentation' } }, note)] : [];
    list.replaceChildren(...tip, ...items.map((p, i) => el('li', { id: `${list.id}-${i}`, className: i === on ? 'on' : '', aria: { role: 'option', selected: String(i === on) }, onpointerdown: e => e.preventDefault(), onclick: () => choose(p) },
      p.name, p.online ? null : el('small', {}, where(p)))));
    const opening = list.hidden;
    list.hidden = !items.length && !note;
    if (opening && !list.hidden && input === $('find') && phone.matches) $('add').scrollIntoView({ block: 'start' });
    input.setAttribute('aria-expanded', String(!list.hidden));
    if (items.length) input.setAttribute('aria-activedescendant', `${list.id}-${on}`); else input.removeAttribute('aria-activedescendant');
  };
  const search = async () => {
    const text = input.value.trim(), mine = ++run;
    busyWith = 0;
    if (text.length < 2) return close();
    busyWith = mine;
    let found = [], note = '', guesses = false;
    const wait = setTimeout(() => { if (mine === run && list.hidden) draw('Searching…'); }, 400);       // the town list may still be on its way
    try {
      found = (await nearestTwin(await searchPlaces(text, 12), last())).slice(0, 5).map((p, i) => (i ? p : asTyped(p, text)));
      if (!found.length) {
        found = await similarPlaces(text, 3, last());
        guesses = found.length > 0;
        note = guesses ? 'Did you mean one of these?' : 'We don’t know that town. Check the spelling, or search online.';
      }
    } catch { note = 'The town list could not load. Try searching online.'; }
    clearTimeout(wait);
    if (mine !== run) return;
    // Enter only takes a guess when it is a big town, one letter away. Otherwise it searches online.
    on = guesses && !(found[0].edits < 2 && found[0].population >= 50000) ? found.length : 0;
    items = [...found, { name: `Search online for “${text}”`, online: true }];
    busyWith = 0;
    draw(note);
    if (eager === mine) return choose(items[on]);
    // The first answers come from the bigger towns. Look again once the whole list is here.
    if (!allTownsLoaded()) loadPlaces().then(() => { if (mine === run) search(); }, () => {});
  };
  const online = async text => {
    const mine = ++run;
    items = []; draw('Searching…');
    let found = [], note = 'Nothing found. Check the spelling, or pick it on the map.';
    try {
      found = await searchOnline(text);
    } catch { note = 'Online search is not answering. You can still pick the place on the map.'; }
    if (mine !== run) return;
    items = found.filter((p, i) => found.findIndex(q => q.name === p.name && where(q) === where(p)) === i); on = 0; draw(found.length ? '' : note);
  };
  input.oninput = search;
  input.onfocus = () => { warmUpTowns(); if (input.value.trim().length > 1) search(); };
  // A short wait, so the page doesn't move under the finger that is tapping something else.
  input.onblur = () => setTimeout(() => { if (document.activeElement !== input) { run++; close(); } }, 250);
  input.onkeydown = e => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length) { e.preventDefault(); on = (on + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; draw(said); list.children[on + (said ? 1 : 0)]?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); if (busyWith && busyWith === run) eager = run; else choose(items[on]); }
    else if (e.key === 'Escape' && !list.hidden) { e.preventDefault(); e.stopPropagation(); run++; close(); }
  };
}
const phone = matchMedia('(max-width: 860px)');
finder($('find'), $('found'), place => { add(place); $('find').focus({ preventScroll: true }); $('add').scrollIntoView({ block: 'nearest' }); }, () => trip.stops.at(-1));
// On a phone the keyboard needs the room, so the video scrolls away while someone types (see style.css).
$('find').addEventListener('focus', () => document.body.classList.add('typing'));
$('find').addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== $('find')) document.body.classList.remove('typing'); }, 250));

// ---------- pop-ups ----------
const dialog = $('dialog');
let onClose = null, keepOpen = false;          // keepOpen: a click outside does not close it
function open(title, content, { wide = false, closed = null, keep = false, about = '' } = {}) {
  pause();
  if (dialog.open) shut();
  dialog.className = wide ? 'wide' : '';
  dialog.replaceChildren(el('div', { className: 'head' }, el('h2', { id: 'dialog-title' }, title), el('button', { className: 'icon', aria: { label: 'Close' }, onclick: () => dialog.close() }, icon(X))), ...content.filter(Boolean));
  // about: the id of a text that screen readers read out as soon as the pop-up opens.
  if (about) dialog.setAttribute('aria-describedby', about); else dialog.removeAttribute('aria-describedby');
  onClose = closed;
  keepOpen = keep;
  dialog.showModal();
  dialog.querySelector('[data-first]')?.focus({ preventScroll: true });
}
function shut() { const f = onClose; onClose = null; dialog.close(); f?.(); }
dialog.onclose = () => { if (dialog.open) return; const f = onClose; onClose = null; f?.(); };
dialog.onclick = e => {
  if (e.target !== dialog || busy || keepOpen) return;
  const b = dialog.getBoundingClientRect();      // the white edge around the content is still the pop-up
  if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) dialog.close();
};

function chooseVehicle(i) {
  open(`How did you get to ${trip.stops[i + 1].name}?`, [el('div', { className: 'rides', aria: { role: 'group', label: 'Vehicle' } }, ...VEHICLES.map(v =>
    el('button', { data: trip.legs[i].vehicle === v.id ? { first: '' } : {}, aria: { pressed: String(trip.legs[i].vehicle === v.id) }, onclick: () => { dialog.close(); change(setVehicle(trip, i, v.id), { keepTime: true }); } }, el('img', { src: pictures[v.id], alt: '' }), v.label)))]);
}
// Two stops close together: one tap picks which name stays.
function chooseName(a, b) {
  if (a.name === b.name) return join(b, a);
  open('Which name should stay?', [el('div', { className: 'names' }, ...[[a, b], [b, a]].map(([keep, other]) =>
    el('button', { className: 'btn plain', onclick: () => { dialog.close(); join(other, keep); } }, keep.name)))]);
}
// The other places in the trip, nearest first, each once.
function others(stop) {
  const seen = new Set([stop.name]);
  return trip.stops.filter(s => s.id !== stop.id && !(trip.recap && s.home)).sort((a, b) => km(stop, a) - km(stop, b)).filter(s => !seen.has(s.name) && seen.add(s.name)).slice(0, 4);
}
function editStop(id) {
  const stop = trip.stops.find(s => s.id === id), at = trip.stops.indexOf(stop);
  const name = el('input', { value: stop.name, maxLength: 40, autocomplete: 'off' });
  const find = el('input', { placeholder: 'Search for a different place', autocomplete: 'off', aria: { role: 'combobox', expanded: 'false', controls: 'refound', label: 'Search for a different place' } }), list = el('ul', { className: 'found', id: 'refound', hidden: true, aria: { role: 'listbox' } });
  const typed = () => name.value.trim() || stop.name;
  const commit = extra => change(retitle(updateStop(trip, id, { name: typed(), ...extra }), trip.stops.find(s => s.id === id), typed()), { keepTime: true });
  const leave = () => { onClose = null; dialog.close(); };
  // A typed name is kept however the pop-up is closed.
  const keepName = () => { if (trip.stops.find(s => s.id === id)?.name !== typed()) commit(); };
  finder(find, list, place => { name.value = place.name; leave(); commit(place); }, () => trip.stops[trip.stops.findIndex(s => s.id === id) - 1]);
  name.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); leave(); keepName(); } };
  // Moving keeps the pop-up open, so a place can go several steps in a row.
  const spot = el('p', { aria: { live: 'polite' } }), order = el('div', { className: 'part', hidden: trip.stops.length < 2 });
  const steps = [['Go earlier', -1], ['Go later', 1]].map(([label, by]) => el('button', { className: 'btn plain', onclick: () => {
    change(moveStop(updateStop(trip, id, { name: typed() }), id, trip.stops.findIndex(s => s.id === id) + by), { keepTime: true });
    place();
  } }, label));
  const place = () => {
    const at = trip.stops.findIndex(s => s.id === id), end = trip.stops.length - 1;
    spot.textContent = `This is place ${at + 1} of ${end + 1} in your trip.`;
    steps[0].disabled = at === 0; steps[1].disabled = at === end;
    if (document.activeElement === document.body || document.activeElement?.disabled) steps.find(b => !b.disabled)?.focus();
  };
  order.append(spot, el('div', { className: 'names' }, ...steps));
  open('Change this place', [
    el('label', { className: 'field' }, 'Name in the video', name),
    el('div', { className: 'search' }, find), list,
    el('div', { className: 'ways' }, el('button', { className: 'text', onclick: () => pickOnMap(stop, async spot => commit(await withTown(spot))) }, 'Move it on the map')),
    order,
    others(stop).length ? el('div', { className: 'part' }, el('p', { id: 'part-of' }, `Is ${stop.name} part of a bigger place? Tap it to join them:`), el('div', { className: 'names', aria: { role: 'group', labelledby: 'part-of' } }, ...others(stop).map(o =>
      el('button', { className: 'btn plain', onclick: () => { leave(); join(stop, o); } }, o.name)))) : null,
    el('div', { className: 'row' }, el('button', { className: 'btn danger', onclick: () => { leave(); remove(stop); } }, 'Remove this place')),
    el('div', { className: 'row' }, el('button', { className: 'btn main', onclick: () => { leave(); keepName(); } }, 'Done')),
  ], { closed: () => { keepName(); if (document.activeElement === document.body) focusOn(`name-${id}`); } });
  place();
}
async function pickOnMap(stop, done, near = trip.stops.at(-1)) {
  const box = el('div', { className: 'map' }), start = stop || near;
  const pin = icon('M12 1C7 1 3.5 4.700 3.500 9.300 3.500 15 12 23 12 23s8.500-8 8.500-13.700C20.500 4.700 17 1 12 1z');
  pin.setAttribute('class', 'pin'); pin.setAttribute('fill', '#ff3d5a'); pin.setAttribute('stroke', '#fff'); pin.setAttribute('stroke-width', '1.6');
  let map = null;
  const use = el('button', { className: 'btn main', disabled: true, onclick: async () => {
    const c = map.getCenter().wrap(), spot = { lat: c.lat, lng: c.lng };
    use.disabled = true;
    if (stop) { dialog.close(); done(spot); return; }
    const near = await nearestPlace(spot.lat, spot.lng).catch(() => null);
    if (!dialog.open || !map) return;
    dialog.close(); done({ name: near && near.distanceKm < 25 ? near.name : 'My place', ...spot });
  } }, 'Use this spot');
  open('Move the map under the pin', [el('div', { className: 'pickmap' }, box, pin), el('div', { className: 'row' }, use)], { wide: true, closed: () => { map?.remove(); map = null; } });
  try { await stage.loaded; } catch { return; }           // the page already says the map can't load
  if (!box.isConnected || !dialog.open) return;
  const { maplibregl } = stage;
  use.disabled = false;
  map = new maplibregl.Map({ container: box, style: mapStyle(theme()), center: start ? [start.lng, start.lat] : [79, 21], zoom: start ? (stop ? 11 : 6) : 3, dragRotate: false, pitchWithRotate: false, attributionControl: { compact: true, customAttribution: '© OpenStreetMap contributors, © OpenMapTiles' } });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }));
  map.touchZoomRotate.disableRotation();
  map.on('click', e => map.easeTo({ center: e.lngLat }));       // tapping a spot brings it under the pin
}
$('pick').onclick = () => pickOnMap(null, async place => add(await withTown(place)));

$('timeline').onclick = () => openImporter();
$('from-photos').onclick = $('photos-big').onclick = () => openImporter({ photos: true });
$('recap').onclick = $('recap-big').onclick = () => openImporter({ recap: true });
$('by-hand').onclick = () => $('find').focus();
async function openImporter({ recap = false, photos = false } = {}) {
  const box = el('div', {}, 'One moment…');
  open(recap ? 'Year recap' : 'Bring in your trip', [box], { wide: true });
  try {
    const { mountImporter } = await import('../timeline-importer/importer-ui.js');
    if (!box.isConnected) return;
    box.replaceChildren();
    mountImporter(box, { recap, photos, onPhotos: photos ? null : () => openImporter({ photos: true }), onTrip: async (next, { pictures, say }) => {
      let bad = 0, n = 0;
      // Before the trip changes, so that one "Undo" takes everything back. One at a time, because big photos need a lot of memory.
      for (const [id, picture] of pictures || []) {
        say(`Getting your photos ready: ${++n} of ${pictures.size}`);
        try { next.stops.find(s => s.id === id).photos = [await addPhoto(await picture.open())]; } catch (e) { console.warn('Could not open a photo', e); bad++; }
        if (!box.isConnected || !dialog.open) return forgetLater();
      }
      const before = trip, back = bookmark();
      dialog.close(); setTrip(next); play();
      if (before.stops.length) toast('This replaced your old trip', 'Undo', () => { pause(); back(); }); else toast(bad ? `${bad} ${bad === 1 ? 'photo' : 'photos'} didn’t open, but the ${bad === 1 ? 'place is' : 'places are'} in` : recap ? 'Tap a trip to see its places' : 'Tap a place to rename, join or remove it');
    } });
  } catch (e) { console.error(e); box.textContent = 'This part could not open. You can still add your places by hand.'; }
}

// ---------- shape ----------
const SHAPE_NAMES = { tall: 'Tall', square: 'Square', wide: 'Wide' };
function shapes() {
  $('shapes').replaceChildren(...Object.entries(SHAPES).map(([id, [w, h]]) => {
    const mark = el('i'), k = 20 / Math.max(w, h);
    Object.assign(mark.style, { width: `${w * k}px`, height: `${h * k}px` });
    return el('button', { data: { key: `shape-${id}` }, aria: { pressed: String(id === shape) }, onclick: () => { shape = id; save(); shapes(); focusOn(`shape-${id}`); rebuild(true); } }, mark, SHAPE_NAMES[id]);
  }));
}

// ---------- video options ----------
// One line of choices: a label, some buttons and, if useful, a short note.
function optionRow(label, choices, current, onPick, note = '') {
  return el('div', { className: 'option' }, el('b', {}, label),
    el('div', { className: 'shapes', aria: { role: 'group', label } }, ...choices.map(([id, text]) =>
      el('button', { data: { key: `${label}-${id}` }, aria: { pressed: String(id === current) }, onclick: () => { onPick(id); options(); focusOn(`${label}-${id}`); } }, text))),
    note ? el('p', {}, note) : null);
}
const minutes = s => { const m = Math.max(2, Math.round(s / 60)); return `about ${m} minutes`; };
let quality = 'auto', speed = 0;
try { const q = localStorage.getItem('triptoon-quality'); if (Object.hasOwn(QUALITIES, q)) quality = q; speed = +localStorage.getItem('triptoon-speed') || 0; } catch { /* private mode */ }
const keep = (key, value) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };
function setQuality(q) { quality = q; keep('triptoon-quality', q); }
// The length slider stays the same element all the time, so it can be dragged while the rest is drawn again.
const slider = el('input', { type: 'range', id: 'length', min: SHORTEST, max: LONGEST, step: 10 }), lengthText = el('output', { htmlFor: 'length' }), lengthNote = el('p');
const lengthRow = el('div', { className: 'option length' }, el('div', {}, el('label', { htmlFor: 'length' }, 'Length'), lengthText), slider, el('div', { className: 'ends', aria: { hidden: 'true' } }, el('span', {}, '30 sec'), el('span', {}, '5 min')), lengthNote);
const inWords = s => { s = Math.round(s); const m = Math.floor(s / 60), r = s % 60; return [m ? `${m} min` : '', r || !m ? `${r} sec` : ''].filter(Boolean).join(' '); };
let sliding = 0;
// Always says how long the video will really be.
function showLength() {
  const real = film ? film.duration : length || 60, wanted = length || real;
  if (!sliding) slider.value = wanted;
  lengthText.textContent = inWords(real);
  slider.setAttribute('aria-valuetext', inWords(real));
  slider.style.setProperty('--part', `${(slider.value - SHORTEST) / (LONGEST - SHORTEST) * 100}%`);
  const wait = film && speed ? guess(film, quality, speed) : 0;
  lengthNote.textContent = film && wanted - real > 1.5 ? (allAtOnce() && real > 85 ? 'All together can be 1 min 30 sec at most. One by one can be longer.' : `${inWords(real)} is the longest for this trip. Add more places for a longer video.`)
    : quality === 'auto' && wait > TOO_LONG ? `Saving may take ${minutes(wait)} on this device. A shorter video is quicker.`
    : real > 90 && !speed ? 'Longer videos take longer to save.' : '';
}
function setLength(done) {
  clearTimeout(sliding); sliding = 0;
  length = +slider.value; keep('triptoon-length', length);
  rebuild(true);
  if (done) options();
}
slider.oninput = () => {
  if (undoing) hideToast();                       // the words follow the finger, the film follows a moment later
  lengthText.textContent = inWords(slider.value);
  slider.setAttribute('aria-valuetext', inWords(slider.value));
  slider.style.setProperty('--part', `${(slider.value - SHORTEST) / (LONGEST - SHORTEST) * 100}%`);
  clearTimeout(sliding); sliding = setTimeout(setLength, 150);
};
slider.onchange = () => setLength(true);
function options() {
  const wait = film && speed && quality !== 'auto' ? guess(film, quality, speed) : 0, year = trip.recap;
  showLength();
  if (!lengthRow.isConnected) $('option-rows').append(lengthRow);
  while (lengthRow.nextSibling) lengthRow.nextSibling.remove();
  $('option-rows').append(...[
    optionRow('Video colours', [['light', 'Light'], ['dark', 'Dark']], look, setLook),
    year?.chapters.length > 1 ? optionRow('Show my trips', [['no', 'One by one'], ['yes', 'All together']], together ? 'yes' : 'no', s => { if (undoing) hideToast(); together = s === 'yes'; rebuild(false); soundButton(); if (!audible()) sound.stop(); else if (playing) startSound(); }) : null,
    optionRow('Quality', [['auto', 'Auto'], ...Object.keys(QUALITIES).map(q => [q, `${q}p`])], quality, setQuality,
      quality === 'auto' ? 'Auto picks the best quality that saves quickly on your device.' : wait > TOO_LONG ? `Saving may take ${minutes(wait)} on this device. Auto is quicker.` : 'A bigger number looks sharper and takes longer to save.'),
  ].filter(Boolean));
}
$('options').ontoggle = () => { options(); if ($('options').open) $('options').parentElement.scrollIntoView({ block: 'nearest' }); };

// ---------- saving the video ----------
const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
// Said at the start, so nobody adds ten places first and then finds out.
async function headsUp() {
  const insideApp = /Instagram|FBAN|FBAV|WhatsApp|; wv\)/.test(navigator.userAgent);
  const text = insideApp ? `To save your video, open this page in ${iPhone ? 'Safari' : 'Chrome'}.`
    : await canEncode() ? '' : iPhone ? 'To save videos, update your iPhone or iPad first.' : 'This browser can’t save videos. Open this page in an up-to-date Chrome, Edge or Safari.';
  $('heads-up').textContent = text;
  $('heads-up').hidden = !text;
}
let finished = null;                            // opens a video that was made but not saved yet
$('again').onclick = () => finished?.();
$('make').onclick = () => make(quality);
// A road that came in while a video was being made goes into the film afterwards.
function useLateRoads() {
  if (lateRoad) rebuild(true);
  lateRoad = false;
}
// Roads come one a second, so someone quick can press the button before they are all here.
async function waitForRoads(signal) {
  if (navigator.onLine === false) return;
  let timer;
  await Promise.race([roads, new Promise(r => { timer = setTimeout(r, Math.min(45000, Math.max(ROAD_WAIT, trip.legs.length * 1300))); signal.addEventListener('abort', r); })]);
  clearTimeout(timer);
}
const ROAD_WAIT = 20000;
async function make(wanted) {
  if (!film || busy || !stage.real) return;
  const cannot = () => open('This browser can’t save videos', [el('p', {}, `${iPhone ? 'Update your iPhone or iPad' : 'Open this page in an up-to-date Chrome, Edge or Safari'} and try again.${iPhone ? '' : ' Your places are kept in this browser, so you will need to add them again there.'}`)]);
  if (!canSave()) return cannot();
  const stopper = new AbortController(), fill = el('i'), words = el('p', { aria: { live: 'off' } }, 'Finding the roads…');
  let hurry = '';
  const warning = el('div', { hidden: true, aria: { role: 'status' } });
  open('Making your video', [el('div', { className: 'bar' }, fill), words, warning, el('p', {}, 'Keep this page open until it’s done.'), el('div', { className: 'row' }, el('button', { className: 'btn plain', onclick: () => dialog.close() }, 'Stop'))], { closed: () => stopper.abort() });
  busy = true; buttons();
  let result = null, problem = null, most = 0;
  try {
    await waitForRoads(stopper.signal);
    stopper.signal.throwIfAborted();
    useLateRoads();
    result = await saveVideo(stage.real, film, {
      signal: stopper.signal, quality: wanted, sound: audible(),
      onProgress: ({ step, part, left, slow }) => {
        if (slow && warning.hidden) {
          const shorter = wanted === 'auto';
          if (!shorter || film.duration > 65) {
            warning.replaceChildren(el('p', {}, `${shorter ? `A video of ${inWords(film.duration)}` : `${wanted}p`} will take ${minutes(slow)} on this device.`),
              el('button', { className: 'btn main', onclick: () => { hurry = shorter ? 'length' : 'quality'; dialog.close(); } }, shorter ? 'Make it 1 minute, it’s quicker' : 'Use Auto, it’s quicker'));
            warning.hidden = false;
          }
        }
        // Fetching the map is the first tenth of the bar.
        most = Math.max(most, step === 'map' ? part * 10 : 10 + part * 90);
        fill.style.width = `${most}%`;
        words.textContent = step === 'map' ? 'Getting the map ready…' : `${Math.floor(most)}%${left === null ? '' : left > 150 ? `, about ${Math.round(left / 60)} minutes left` : left > 75 ? ', about 2 minutes left' : left > 40 ? ', about a minute left' : left > 12 ? ', less than a minute left' : ', nearly there'}`;
      },
    });
  } catch (e) { problem = e; }
  busy = false;
  useLateRoads();
  onClose = null;
  if (dialog.open) dialog.close();
  layout(); show();
  if (hurry === 'length') { length = 60; keep('triptoon-length', length); rebuild(true); options(); }
  if (hurry) { setQuality('auto'); options(); return make('auto'); }
  if (stopper.signal.aborted) return;
  if (problem) {
    console.error(problem);
    return problem.message === 'no-encoder' ? cannot() : open('The video didn’t work this time', [el('p', {}, 'Check your internet, close other tabs and try again.')]);
  }
  const fileName = `${(trip.title || 'my-trip').replace(/[\uFE0E\uFE0F\u20E3]/g, '').trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'my-trip'}.mp4`;
  finished = null; $('again').hidden = true;
  speed = result.speed; keep('triptoon-speed', speed); options();
  showVideo({ ...result, auto: wanted === 'auto' }, fileName);
}
function showVideo(result, fileName) {
  let saved = false;
  const url = URL.createObjectURL(result.blob), file = new File([result.blob], fileName, { type: 'video/mp4' });
  const share = navigator.canShare?.({ files: [file] });
  const video = el('video', { src: url, controls: true, playsInline: true, loop: true });
  // On an iPhone a download goes to Files. Only sharing can put the video in Photos, so that button leads there.
  const photos = iPhone && share, said = el('p', { hidden: !photos, aria: { role: 'status' } }, photos ? 'To keep it in your Photos, tap “Save or share”, then “Save Video”.' : '');
  const shareIt = share && el('button', { className: photos ? 'btn main' : 'btn plain', onclick: () => navigator.share({ files: [file] }).then(() => { saved = true; }, e => {
    if (e.name === 'AbortError') return;         // they closed the list themselves
    said.textContent = `This phone can’t share this video from here. Tap “${photos ? 'Save to Files' : 'Save video'}”, then share it from there.`;
    said.hidden = false;
  }) }, photos ? 'Save or share' : 'Share');
  const saveIt = el('button', { className: photos ? 'btn plain' : 'btn main', onclick: e => { el('a', { href: url, download: fileName }).click(); saved = true; e.currentTarget.textContent = photos ? 'Saved in Files' : 'Saved. Look in your downloads'; } }, photos ? 'Save to Files' : 'Save video');
  open('Your video is ready', [
    video,
    el('div', { className: 'row' },
      shareIt || null, saveIt),
    said,
    result.auto && result.side < 1080 ? el('p', {}, `This video is ${result.side}p, so you didn’t have to wait long.`) : null,
    result.silent ? el('p', {}, 'This browser couldn’t add the sound. Try an up-to-date Chrome, Edge or Safari.') : null,
  ].filter(Boolean), { keep: true, closed: () => {
    video.pause();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    finished = saved ? null : () => showVideo(result, fileName);
    $('again').hidden = !finished;
    if (finished) toast('Your video isn’t saved yet. “Open my video” brings it back.');
  } });
  // Some browsers only start a video by themselves when it is silent.
  video.play().catch(e => { if (e.name !== 'NotAllowedError') return; video.muted = true; return video.play(); }).catch(() => {});
}

// ---------- light or dark page ----------
// The page follows the device until someone presses the button. index.html sets it before the first paint.
const night = matchMedia('(prefers-color-scheme: dark)');
const theme = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
function setTheme(next) {
  document.documentElement.dataset.theme = next;
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--sea').trim();
  const label = next === 'dark' ? 'Light page' : 'Dark page';
  $('theme').replaceChildren(icon(next === 'dark' ? SUN : MOON));
  $('theme').title = label; $('theme').setAttribute('aria-label', label);
}
$('theme').onclick = () => {
  const next = theme() === 'dark' ? 'light' : 'dark';
  // Back to what the device uses? Then follow the device again.
  try { if ((next === 'dark') === night.matches) localStorage.removeItem('triptoon-theme'); else localStorage.setItem('triptoon-theme', next); } catch { /* private mode */ }
  setTheme(next);
};
night.addEventListener('change', () => { let chosen; try { chosen = localStorage.getItem('triptoon-theme'); } catch { /* private mode */ } if (!chosen) setTheme(night.matches ? 'dark' : 'light'); });
setTheme(theme());

// ---------- welcome ----------
// Bhanu approved this text word for word. Every sentence must stay true: see "Privacy" in the README.
const WELCOMED = 'triptoon-welcomed';
function welcome() {
  open(el('span', {}, `Welcome to ${SITE_NAME}!\u00a0`, el('span', { aria: { hidden: 'true' } }, '👋')), [
    el('div', { id: 'welcome', className: 'welcome' },
      el('p', {}, el('b', {}, 'Your trips stay yours.'), ' Your Timeline file is opened right here in your browser, and your video is made here too. We never upload your file or keep a copy.'),
      el('p', {}, `To draw the map and roads, ${SITE_NAME} asks free map services about the places on your route. They never get your Timeline file.`),
      el('p', {}, `We made ${SITE_NAME} so anyone can turn their trips into a fun video to share. No editing skills needed!`),
      el('p', {}, `${SITE_NAME} is free and fully open source. Curious how it works? `, el('a', { href: CODE_URL, target: '_blank', rel: 'noopener' }, 'See the code on GitHub'), '.')),
    el('div', { className: 'row stay' }, el('button', { className: 'btn main', data: { first: '' }, onclick: () => dialog.close() }, 'Let’s go!')),
  ], { about: 'welcome', keep: true, closed: () => keep(WELCOMED, 'yes') });
}
$('privacy').onclick = welcome;
$('code').href = CODE_URL;
function welcomeOnce() {
  try { if (localStorage.getItem(WELCOMED)) return; } catch { /* private mode: say it every time */ }
  welcome();
}

// ---------- go ----------
$('brand').textContent = SITE_NAME;
// In January and February people look back at the year before.
const YEAR = new Date().getFullYear() - (new Date().getMonth() < 2 ? 1 : 0);
$('hero-year').textContent = YEAR;
$('hero-text').textContent = `All your ${YEAR} trips in one video`;
$('recap-big').textContent = `Make my ${YEAR} recap`;
$('recap').append(`Make my ${YEAR} recap`, el('img', { src: 'data/vehicles/plane.webp', alt: '' }));
buttons(); shapes(); options(); headsUp();
try { render(); rebuild(false); } catch (e) {
  console.warn('The saved trip is damaged, so this is a fresh start.', e);
  trip = emptyTrip(''); shape = 'tall';
  shapes(); render(); rebuild(false);
}
forgetPhotos();
roads = fetchRoads();
welcomeOnce();
stage.ready.then(show, () => toast('The map could not load. Check your internet, then open this page again.'));
document.fonts.load('700 20px "Baloo 2"').then(() => document.fonts.load('800 20px "Baloo 2"')).then(() => { if (!playing) stage.onmap?.(); });
window.mapAnimator = { setTrip, getTrip: () => structuredClone(trip), loaded: stage.loaded, get stage() { return stage.real || stage; }, get film() { return film; }, seek(t) { pause(); time = t; stage.draw(film, t); tick(); } };
