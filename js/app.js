// The page: the list of places, the pop-ups and the player.
import * as maplibregl from '../vendor/maplibre-gl.mjs';
import { SITE_NAME } from '../config.js';
import { nearestPlace, searchPlaces } from '../timeline-importer/places.js';
import { addStop, emptyTrip, mergeStop, moveStop, removeStop, setVehicle, updateStop } from '../timeline-importer/trip.js';
import { canSave, saveVideo } from './exporter.js';
import { SHAPES, buildFilm } from './film.js';
import { km } from './geo.js';
import { mapStyle } from './mapstyle.js';
import { searchOnline } from './search.js';
import { loadRoad } from './routes.js';
import { Stage } from './stage.js';
import { VEHICLES } from './vehicles.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const { data, aria, ...rest } = props, n = Object.assign(document.createElement(tag), rest);
  for (const [k, v] of Object.entries(aria || {})) n.setAttribute(k === 'role' ? 'role' : `aria-${k}`, v);
  n.append(...children.filter(c => c !== null && c !== undefined));
  return n;
};
const icon = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', d); s.append(p); return s; };
const X = 'M6 6l12 12M18 6L6 18', PENCIL = 'M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19z', BIN = 'M4 7h16M9.500 7V4h5v3M6.500 7l1 13h9l1-13M10.500 11v5M13.500 11v5', PLAY = 'M8 5.5v13l11-6.5z', PAUSE = 'M7 5h4v14H7zM13 5h4v14h-4z';
const EXAMPLE = {
  title: 'My India trip',
  stops: [['Delhi', 28.6448, 77.2167], ['Agra', 27.1767, 78.0081], ['Jaipur', 26.9124, 75.7873], ['Mumbai', 18.9388, 72.8354], ['Goa', 15.4989, 73.8278], ['Hampi', 15.335, 76.46]].map(([name, lat, lng], i) => ({ id: `e${i}`, name, lat, lng })),
  legs: ['auto', 'train', 'plane', 'boat', 'bike'].map((vehicle, i) => ({ from: `e${i}`, to: `e${i + 1}`, vehicle })),
};
const STORE = 'triptoon-trip';

// ---------- state ----------
let trip = emptyTrip(''), shape = 'tall', film = null, time = 0, playing = false, busy = false, last = 0;
try {
  const saved = JSON.parse(localStorage.getItem(STORE));
  if (saved && good(saved.trip)) { trip = saved.trip; if (SHAPES[saved.shape]) shape = saved.shape; }
} catch { /* a fresh start is fine */ }

function good(t) {
  return Boolean(t && Array.isArray(t.stops) && Array.isArray(t.legs) && t.legs.length === Math.max(0, t.stops.length - 1)
    && t.stops.every(s => Number.isFinite(s.lat) && Number.isFinite(s.lng) && Math.abs(s.lat) <= 90 && Math.abs(s.lng) <= 180));
}
const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ trip, shape })); } catch { /* private mode */ } };

const stage = new Stage($('film'), $('map'));
const pictures = stage.vehicles.thumbnails();
stage.ratio = 0;                                // forces the first resize below
let previewRatio = 1;

function change(next, { keepTime = false } = {}) {
  trip = next;
  save();
  render();
  rebuild(keepTime);
  fetchRoads();
}
/** Loads a whole trip, for example from the Timeline importer. */
export function setTrip(next) {
  if (!good(next)) throw new Error('That trip has missing or broken places.');
  change(structuredClone(next));
}

function rebuild(keepTime) {
  const at = film && keepTime ? time / film.duration : 0;
  film = trip.stops.length > 1 ? buildFilm(trip, shape) : null;
  if (!film) pause();
  time = film ? at * film.duration : 0;
  layout();
  show();
}
let roadRun = 0;
async function fetchRoads() {
  const run = ++roadRun, { stops, legs } = trip;
  for (let i = 0; i < legs.length; i++) {
    const found = await loadRoad(stops[i], stops[i + 1], legs[i].vehicle, () => run === roadRun);
    if (run !== roadRun) return;
    if (found && !busy) rebuild(true);
  }
}

// ---------- player ----------
function layout() {
  $('transport').hidden = !film;
  const size = film?.size || SHAPES[shape], box = $('screen').parentElement, css = getComputedStyle(box);
  const w = box.clientWidth - parseFloat(css.paddingLeft) * 2, h = box.clientHeight - parseFloat(css.paddingTop) * 2 - (film ? $('transport').offsetHeight + 14 : 0), k = Math.min(w / size[0], h / size[1]);
  Object.assign($('screen').style, { width: `${Math.max(80, size[0] * k)}px`, height: `${Math.max(80, size[1] * k)}px` });
  previewRatio = Math.min(1.5, Math.max(0.75, k * devicePixelRatio));
  if (!busy) stage.resize(size, previewRatio);
}
function show() {
  $('bigplay').hidden = !inviting();
  $('hello').hidden = Boolean(film);
  $('hello-text').textContent = trip.stops.length ? 'Add one more place to see your trip move.' : 'Add the places you went. We turn them into a video.';
  $('example').hidden = trip.stops.length > 0;
  $('make').disabled = !film;
  $('reset').hidden = !trip.stops.length;
  if (busy) return;
  if (film) stage.draw(film, time); else stage.blank();
  tick();
}
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function tick() {
  if (!film) return;
  $('seek').value = time / film.duration * 1000;
  $('seek').setAttribute('aria-valuetext', `${clock(time)} of ${clock(film.duration)}`);
  $('time').textContent = clock(film.duration - time);
  $('bigplay').hidden = !inviting();
}
// The big play button only shows at the start and the end, so it never hides the vehicle.
const inviting = () => film && !playing && !busy && (time < 0.1 || time > film.duration - 0.1);
function buttons() {
  $('play').replaceChildren(icon(playing ? PAUSE : PLAY));
  $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  $('bigplay').hidden = !inviting();
}
function play() {
  if (!film || playing || busy) return;
  if (time >= film.duration - 0.05) time = 0;
  playing = true; last = performance.now(); buttons();
  requestAnimationFrame(frame);
}
function pause() { playing = false; buttons(); }
function frame(now) {
  if (!playing) return;
  time += Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;       // a slow phone slows down, it never skips
  if (time >= film.duration) { time = film.duration; pause(); }
  stage.draw(film, time); tick();
  if (playing) requestAnimationFrame(frame);
}
stage.onmap = () => { if (!playing && !busy) { film ? stage.draw(film, time) : stage.blank(); } };
$('play').onclick = () => (playing ? pause() : play());
$('bigplay').onclick = play;
$('film').onclick = () => (playing ? pause() : play());
$('seek').oninput = () => { if (!film) return; pause(); time = $('seek').value / 1000 * film.duration; stage.draw(film, time); tick(); };
new ResizeObserver(() => { layout(); if (!playing) show(); }).observe($('screen').parentElement);

// ---------- list of places ----------
const vehicleName = id => VEHICLES.find(v => v.id === id)?.label || 'Car';
const CLOSE = 30;                               // km: stops this near could be one place
function render() {
  if (document.activeElement !== $('title')) $('title').value = trip.title || '';
  $('stops').replaceChildren(...trip.stops.flatMap((s, i) => {
    const row = el('li', { className: 'stop' }, el('span', { className: 'dot' }),
      el('button', { className: 'name', onclick: () => editStop(s.id), title: 'Change this place' }, el('span', {}, s.name || 'No name'), icon(PENCIL)),
      el('button', { className: 'icon', aria: { label: `Remove ${s.name}` }, title: 'Remove', onclick: () => remove(s) }, icon(BIN)));
    const leg = trip.legs[i];
    if (!leg) return [row];
    return [row, el('li', { className: 'leg' }, el('button', { className: 'ride', aria: { label: `${vehicleName(leg.vehicle)} to ${trip.stops[i + 1].name}. Change vehicle` }, onclick: () => chooseVehicle(i) },
      el('img', { src: pictures[leg.vehicle] || pictures.car, alt: '' }), vehicleName(leg.vehicle)),
      km(s, trip.stops[i + 1]) < CLOSE ? el('button', { className: 'text join', aria: { label: `Join ${s.name} and ${trip.stops[i + 1].name} into one place` }, onclick: () => chooseName(s, trip.stops[i + 1]) }, 'Join as one place') : null)];
  }));
  $('find').placeholder = trip.stops.length ? 'Add the next place' : 'Where did you start?';
}
function join(stop, into) {
  const before = trip;
  change(mergeStop(trip, stop.id, into.id));
  toast(`${stop.name} is now part of ${into.name}`, 'Undo', () => change(before));
}
function remove(stop) {
  const before = trip;
  change(removeStop(trip, stop.id));
  toast(`Removed ${stop.name}`, 'Undo', () => change(before));
}
let toastTimer;
function toast(message, action, run) {
  clearTimeout(toastTimer);
  $('toast').replaceChildren(el('span', {}, message), ...(action ? [el('button', { onclick: () => { $('toast').hidden = true; run(); } }, action)] : []));
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000);
}
$('title').oninput = () => { trip = { ...trip, title: $('title').value }; save(); if (film) { film.trip = trip; if (!playing) stage.draw(film, time); } };
$('title').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
$('reset').onclick = () => { const before = trip; change(emptyTrip('')); toast('Trip cleared', 'Undo', () => change(before)); };
$('example').onclick = () => { setTrip(EXAMPLE); play(); };

// ---------- finding a place ----------
// Typing searches the bundled town list. The online search only runs when asked,
// because the free service is meant for occasional use.
function finder(input, list, onPick) {
  let items = [], on = 0, run = 0;
  const close = () => { list.hidden = true; items = []; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const choose = async item => {
    if (!item) return;
    if (item.online) return online(input.value.trim());
    input.value = ''; close(); onPick({ name: item.name, lat: item.lat, lng: item.lng });
  };
  const draw = note => {
    list.replaceChildren(...items.map((p, i) => el('li', { id: `${list.id}-${i}`, className: i === on ? 'on' : '', aria: { role: 'option', selected: String(i === on) }, onpointerdown: e => e.preventDefault(), onclick: () => choose(p) },
      p.name, p.online ? null : el('small', {}, [p.region, p.country].filter((v, k, a) => v && v !== p.name && a.indexOf(v) === k).join(', ')))), ...(note ? [el('li', { className: 'note', aria: { role: 'presentation' } }, note)] : []));
    list.hidden = !items.length && !note;
    input.setAttribute('aria-expanded', String(!list.hidden));
    if (items.length) input.setAttribute('aria-activedescendant', `${list.id}-${on}`); else input.removeAttribute('aria-activedescendant');
  };
  const search = async () => {
    const text = input.value.trim(), mine = ++run;
    if (text.length < 2) return close();
    let found = [], note = '';
    try { found = await searchPlaces(text, 5); } catch { note = 'The town list could not load. Try searching online.'; }
    if (mine !== run) return;
    on = 0;
    items = [...found, { name: `Search online for “${text}”`, online: true }];
    draw(note);
  };
  const online = async text => {
    const mine = ++run;
    items = []; draw('Searching…');
    let found = [], note = 'Nothing found. Check the spelling, or pick it on the map.';
    try {
      found = await searchOnline(text);
    } catch { note = 'Online search is not answering. You can still pick the place on the map.'; }
    if (mine !== run) return;
    items = found; on = 0; draw(found.length ? '' : note);
  };
  input.oninput = search;
  input.onfocus = () => { if (input.value.trim().length > 1) search(); };
  input.onblur = () => { run++; close(); };
  input.onkeydown = e => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length) { e.preventDefault(); on = (on + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(items[on]); }
    else if (e.key === 'Escape' && !list.hidden) { e.preventDefault(); e.stopPropagation(); run++; close(); }
  };
}
finder($('find'), $('found'), place => { change(addStop(trip, place)); $('find').focus({ preventScroll: true }); $('add').scrollIntoView({ block: 'nearest' }); });

// ---------- pop-ups ----------
const dialog = $('dialog');
let onClose = null;
function open(title, content, { wide = false, closed = null } = {}) {
  pause();
  if (dialog.open) shut();
  dialog.className = wide ? 'wide' : '';
  dialog.replaceChildren(el('div', { className: 'head' }, el('h2', { id: 'dialog-title' }, title), el('button', { className: 'icon', aria: { label: 'Close' }, onclick: () => dialog.close() }, icon(X))), ...content.filter(Boolean));
  onClose = closed;
  dialog.showModal();
}
function shut() { const f = onClose; onClose = null; dialog.close(); f?.(); }
dialog.onclose = () => { if (dialog.open) return; const f = onClose; onClose = null; f?.(); };
dialog.onclick = e => { if (e.target === dialog && !busy) dialog.close(); };

function chooseVehicle(i) {
  open(`How did you get to ${trip.stops[i + 1].name}?`, [el('div', { className: 'rides', aria: { role: 'radiogroup', label: 'Vehicle' } }, ...VEHICLES.map(v =>
    el('button', { aria: { role: 'radio', checked: String(trip.legs[i].vehicle === v.id) }, onclick: () => { dialog.close(); change(setVehicle(trip, i, v.id), { keepTime: true }); } }, el('img', { src: pictures[v.id], alt: '' }), v.label)))]);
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
  return trip.stops.filter(s => s.id !== stop.id).sort((a, b) => km(stop, a) - km(stop, b)).filter(s => !seen.has(s.name) && seen.add(s.name)).slice(0, 4);
}
function editStop(id) {
  const stop = trip.stops.find(s => s.id === id), at = trip.stops.indexOf(stop);
  const name = el('input', { value: stop.name, maxLength: 40, autocomplete: 'off' });
  const find = el('input', { placeholder: 'Search for a different place', autocomplete: 'off', aria: { role: 'combobox', expanded: 'false', controls: 'refound', label: 'Search for a different place' } }), list = el('ul', { className: 'found', id: 'refound', hidden: true, aria: { role: 'listbox' } });
  const commit = extra => change(updateStop(trip, id, { name: name.value.trim() || stop.name, ...extra }), { keepTime: true });
  finder(find, list, place => { name.value = place.name; dialog.close(); commit(place); });
  name.onkeydown = e => { if (e.key === 'Enter') { dialog.close(); commit(); } };
  const move = to => { dialog.close(); change(moveStop(updateStop(trip, id, { name: name.value.trim() || stop.name }), id, to)); };
  open('Change this place', [
    el('label', { className: 'field' }, 'Name in the video', name),
    el('div', { className: 'search' }, find), list,
    el('div', { className: 'ways' }, el('button', { className: 'text', onclick: () => pickOnMap(stop, commit) }, 'Move it on the map')),
    others(stop).length ? el('div', { className: 'part' }, el('p', { id: 'part-of' }, 'Is it part of another place? Join them:'), el('div', { className: 'names', aria: { role: 'group', labelledby: 'part-of' } }, ...others(stop).map(o =>
      el('button', { className: 'btn plain', onclick: () => { dialog.close(); join(stop, o); } }, o.name)))) : null,
    el('div', { className: 'row' },
      at > 0 ? el('button', { className: 'btn plain', onclick: () => move(at - 1) }, 'Go here earlier') : null,
      at < trip.stops.length - 1 ? el('button', { className: 'btn plain', onclick: () => move(at + 1) }, 'Go here later') : null,
      el('button', { className: 'btn danger', onclick: () => { dialog.close(); remove(stop); } }, 'Remove this place')),
    el('div', { className: 'row' }, el('button', { className: 'btn main', onclick: () => { dialog.close(); commit(); } }, 'Done')),
  ]);
}
function pickOnMap(stop, done) {
  const box = el('div', { className: 'map' }), start = stop || trip.stops[trip.stops.length - 1];
  const pin = icon('M12 1C7 1 3.5 4.700 3.500 9.300 3.500 15 12 23 12 23s8.500-8 8.500-13.700C20.500 4.700 17 1 12 1z');
  pin.setAttribute('class', 'pin'); pin.setAttribute('fill', '#ff3d5a'); pin.setAttribute('stroke', '#fff'); pin.setAttribute('stroke-width', '1.6');
  let map = null;
  const use = el('button', { className: 'btn main', onclick: async () => {
    const c = map.getCenter().wrap(), spot = { lat: c.lat, lng: c.lng };
    use.disabled = true;
    if (stop) { dialog.close(); done(spot); return; }
    const near = await nearestPlace(spot.lat, spot.lng).catch(() => null);
    if (!dialog.open || !map) return;
    dialog.close(); done({ name: near && near.distanceKm < 25 ? near.name : 'My place', ...spot });
  } }, 'Use this spot');
  open('Drag the map under the pin', [el('div', { className: 'pickmap' }, box, pin), el('div', { className: 'row' }, use)], { wide: true, closed: () => { map?.remove(); map = null; } });
  map = new maplibregl.Map({ container: box, style: mapStyle(), center: start ? [start.lng, start.lat] : [79, 21], zoom: start ? (stop ? 11 : 6) : 3, dragRotate: false, pitchWithRotate: false, attributionControl: { compact: true, customAttribution: '© OpenStreetMap contributors, © OpenMapTiles' } });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }));
  map.touchZoomRotate.disableRotation();
}
$('pick').onclick = () => pickOnMap(null, place => change(addStop(trip, place)));

$('timeline').onclick = async () => {
  const box = el('div', {}, 'One moment…');
  open('Bring in your trip', [box], { wide: true });
  try {
    const { mountImporter } = await import('../timeline-importer/importer-ui.js');
    if (!box.isConnected) return;
    box.replaceChildren();
    mountImporter(box, { onTrip: (next, info) => { dialog.close(); setTrip(next); play(); toast('Tap a place to rename, join or remove it'); } });
  } catch (e) { console.error(e); box.textContent = 'The Timeline importer could not open. You can still add your places by hand.'; }
};

// ---------- shape ----------
const SHAPE_NAMES = { tall: 'Tall', square: 'Square', wide: 'Wide' };
function shapes() {
  $('shapes').replaceChildren(...Object.entries(SHAPES).map(([id, [w, h]]) => {
    const mark = el('i'), k = 20 / Math.max(w, h);
    Object.assign(mark.style, { width: `${w * k}px`, height: `${h * k}px` });
    return el('button', { aria: { role: 'radio', checked: String(id === shape) }, onclick: () => { shape = id; save(); shapes(); rebuild(true); } }, mark, SHAPE_NAMES[id]);
  }));
}

// ---------- saving the video ----------
$('make').onclick = async () => {
  if (!film || busy) return;
  if (!canSave()) return open('This browser can’t save videos', [el('p', {}, 'Open this page in an up-to-date Chrome, Edge or Safari and try again. Your places are kept on this device, so you will need to add them again there.')]);
  const stopper = new AbortController(), fill = el('i'), words = el('p', { aria: { live: 'off' } }, 'Getting the map ready…'), film0 = film;
  open('Making your video', [el('div', { className: 'bar' }, fill), words, el('p', {}, 'Keep this page open until it’s done.'), el('div', { className: 'row' }, el('button', { className: 'btn plain', onclick: () => dialog.close() }, 'Stop'))], { closed: () => stopper.abort() });
  busy = true; buttons();
  let result = null, problem = null, most = 0;
  try {
    result = await saveVideo(stage, film0, {
      signal: stopper.signal,
      onProgress: ({ step, part, left }) => {
        // Fetching the map is the first tenth of the bar.
        most = Math.max(most, step === 'map' ? part * 10 : 10 + part * 90);
        fill.style.width = `${most}%`;
        words.textContent = step === 'map' ? 'Getting the map ready…' : `${Math.floor(most)}%${left === null ? '' : left > 150 ? `, about ${Math.round(left / 60)} minutes left` : left > 75 ? ', about 2 minutes left' : left > 40 ? ', about a minute left' : left > 12 ? ', less than a minute left' : ', nearly there'}`;
      },
    });
  } catch (e) { problem = e; }
  busy = false;
  onClose = null;
  if (dialog.open) dialog.close();
  layout(); show();
  if (stopper.signal.aborted) return;
  if (problem) { console.error(problem); return open('The video didn’t work this time', [el('p', {}, problem.message === 'no-encoder' ? 'This browser can’t make this kind of video. Try an up-to-date Chrome, Edge or Safari.' : 'Check your internet, close other tabs and try again.')]); }
  const fileName = `${(trip.title || 'my-trip').trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'my-trip'}.mp4`;
  const url = URL.createObjectURL(result.blob), file = new File([result.blob], fileName, { type: 'video/mp4' });
  const share = navigator.canShare?.({ files: [file] });
  open('Your video is ready', [
    el('video', { src: url, controls: true, playsInline: true, loop: true, autoplay: true, muted: true }),
    el('div', { className: 'row' },
      share ? el('button', { className: 'btn plain', onclick: () => navigator.share({ files: [file] }).catch(() => {}) }, 'Share') : null,
      el('button', { className: 'btn main', onclick: () => el('a', { href: url, download: fileName }).click() }, 'Save video')),
    result.side < 1080 ? el('p', {}, `Saved at ${result.side}p, so you didn’t have to wait long.`) : null,
  ].filter(Boolean), { closed: () => setTimeout(() => URL.revokeObjectURL(url), 60000) });
};

// ---------- go ----------
$('brand').textContent = SITE_NAME;
buttons(); shapes(); render();
stage.ready.then(() => { rebuild(false); fetchRoads(); });
document.fonts.load('700 20px "Baloo 2"').then(() => document.fonts.load('800 20px "Baloo 2"')).then(() => { if (!playing) stage.onmap(); });
window.mapAnimator = { setTrip, getTrip: () => structuredClone(trip), stage, get film() { return film; }, seek(t) { pause(); time = t; stage.draw(film, t); tick(); } };
