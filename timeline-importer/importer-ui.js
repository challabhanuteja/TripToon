// The "choose your file, pick your trip" steps, ready to put on any page:
//
//   import { mountImporter } from './importer-ui.js';
//   const importer = mountImporter(element, { onTrip: (trip, info) => { ... } });
//
// onTrip gets one finished trip, even when several were picked, and
// info = { from, to, size, namesMissing, count }, where count is how many trips are in it.
// With { recap: true } people get all trips of one year instead, and onTrip gets one trip with
// chapters (see recap.js) and info = { from, to, count, namesMissing, recap: true }.
// With { photos: true } the trip comes from people's own photos instead of a Timeline file. Then info also has
// pictures, a Map from the id of a stop to { open }, and open() gives the photo to show there. While onTrip
// works on them it can call info.say(text). onPhotos, if given, is called by people who have no Timeline.
// importer.open(file) reads a file you already have, importer.reset() goes back to the start.

import { loadPlaces } from './places.js';
import { buildRecap, defaultYear, tripsInYear, yearsOf } from './recap.js';
import { readPhotos, suggestPhotoTrips } from './photo-read.js';
import { readTimeline } from './timeline-background.js';
import { TimelineError } from './timeline-read.js';
import { buildTrips, dateRange, mergeRanges, suggestTrips } from './timeline-trip.js';

const html = (recap, photos, more) => `
<section class="tli-step" data-step="file">${photos ? photoStart() : `
  <h2 tabindex="-1">${recap ? 'Make my year recap' : 'Use my Google Timeline'}</h2>${recap ? '\n  <p>Pick your Timeline file. We find your trips.</p>' : ''}
  <div class="tli-drop">
    <button type="button" class="tli-main" data-do="choose">Choose Timeline file</button>
    <input type="file" accept=".json,.zip,application/json,application/zip,application/octet-stream" multiple hidden>
    <p>Your file stays on this device. We never upload it.</p>
  </div>
  <p class="tli-says" role="status"></p>
  <details>
    <summary>How do I get my file?</summary>
    <h3>Android phone</h3>
    <ol><li>Open your phone's Settings</li><li>Tap Location, then Location services</li><li>Tap Timeline, then Export Timeline data</li><li>Save the file, then choose it here</li></ol>
    <h3>iPhone</h3>
    <ol><li>Open Google Maps and tap your picture</li><li>Tap Your Timeline, then the three dots</li><li>Tap Location and privacy settings</li><li>Tap Export Timeline data and save it to Files</li></ol>
    <h3>Using a computer?</h3>
    <p>Send the file from your phone to yourself, for example by email, and download it on the computer.</p>
    <p>Have an old Google Takeout zip? That works too.</p>
  </details>${more ? '\n  <button type="button" class="tli-plain" data-do="photos">No Timeline? Use your photos</button>' : ''}`}
</section>
<section class="tli-step" data-step="pick" hidden>${recap ? RECAP_PICK : PICK}${photos ? SHOW : ''}
  <button type="button" class="tli-plain" data-do="back">${photos ? 'Choose other photos' : 'Choose another file'}</button>
  <div class="tli-go"><p class="tli-says" role="status"></p><button type="button" class="tli-main" data-do="use"></button></div>
</section>`;

// ---- Only for photos ----

// Phones hide the places of photos from websites, each in its own way. So everyone first sees the steps for their own device.
const WAYS = {
  iphone: ['iPhone', `<li>Tap Choose photos, then Photo Library</li><li>Tap <b>Options</b> and turn on <b>Location</b>. Without it, your iPhone hides where the photos were taken</li><li>Pick one or two photos from each place</li>`],
  android: ['Android phone', `<li>Android hides photo places from websites, but not in a zip. So open the <b>Files by Google</b> app</li><li>Select one or two photos from each place</li><li>Tap the three dots, then <b>Compress</b></li><li>Come back here and choose that zip file</li>`],
  computer: ['Computer', `<li>Choose photos copied from your phone or camera, or a zip of them</li><li>In Google Photos? Open photos.google.com, select your photos and press Download</li>`],
};
const device = () => {
  const { userAgent, maxTouchPoints } = navigator;
  return /Android/.test(userAgent) ? 'android' : /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1) ? 'iphone' : 'computer';
};
const photoStart = () => {
  const mine = device();
  const way = (d) => `<h3>${WAYS[d][0]}</h3>\n    <ol>${WAYS[d][1]}</ol>`;
  return `
  <h2 tabindex="-1">Use my photos</h2>
  <p>Your photos know where and when you took them. We turn that into your trip.</p>
  <div class="tli-tip">${way(mine)}</div>
  <div class="tli-drop">
    <button type="button" class="tli-main" data-do="choose">${mine === 'android' ? 'Choose zip file' : 'Choose photos'}</button>
    <input type="file" accept="image/*,.heic,.heif,.zip,application/zip,application/x-zip-compressed" multiple hidden>
    <p>Your photos stay on this device. We never upload them.</p>
  </div>
  <p class="tli-says" role="status"></p>
  <details>
    <summary>On another device?</summary>
    ${Object.keys(WAYS).filter((d) => d !== mine).map(way).join('\n    ')}
  </details>`;
};
const NO_PLACE = {
  iphone: "These photos don't say where they were taken. Choose them again, and tap Options in the photo list to turn on Location.",
  android: "These photos don't say where they were taken, because Android hides it. Put them in a zip first, as shown above, and choose the zip.",
  computer: "These photos don't say where they were taken. Photos sent by WhatsApp or other chat apps lose it, so use the originals.",
};
const SHOW = '\n  <label class="tli-show"><input type="checkbox" checked>Show my photos in the video</label>';

const PICK = `
  <h2 tabindex="-1">Which trips?</h2>
  <p>Pick one, or as many as you like for one video.</p>
  <fieldset class="tli-sizes"><legend>How many places?</legend>
    <label><input type="radio" value="few"><span>A few</span></label>
    <label><input type="radio" value="normal" checked><span>Normal</span></label>
    <label><input type="radio" value="many"><span>Lots</span></label>
  </fieldset>
  <ul class="tli-trips"></ul>
  <button type="button" class="tli-plain" data-do="more">Show more trips</button>
  <form class="tli-days">
    <p>Or choose your own days, then press Add these days.</p>
    <label>First day<input type="date" name="from" required></label>
    <label>Last day<input type="date" name="to" required></label>
    <button>Add these days</button>
  </form>`;

const RECAP_PICK = `
  <h2 tabindex="-1"></h2>
  <fieldset class="tli-sizes tli-years"><legend>Which year?</legend></fieldset>
  <ul class="tli-trips"></ul>`;

const AT_ONCE = 5;
const MOST_YEARS = 5;
let copies = 0;

function addStyles() {
  if (document.querySelector('link[data-tli]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./importer.css', import.meta.url).href;
  link.dataset.tli = '';
  document.head.append(link);
}

function showDays(from, to) {
  const f = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const [a, b] = [new Date(from), new Date(to)];
  return from === to ? f.format(a) : f.formatRange ? f.formatRange(a, b) : `${f.format(a)} to ${f.format(b)}`;
}

export function mountImporter(element, { onTrip, onPhotos = null, recap = false, photos = false }) {
  addStyles();
  const root = document.createElement('div');
  root.className = 'tli';
  root.innerHTML = html(recap, photos, onPhotos);
  element.replaceChildren(root);

  const $ = (s) => root.querySelector(s);
  const steps = { file: $('[data-step=file]'), pick: $('[data-step=pick]') };
  const input = $('input[type=file]');
  const drop = $('.tli-drop');
  const list = $('.tli-trips');
  const form = $('form');
  const useButton = $('[data-do=use]');
  const moreButton = $('[data-do=more]');
  const years = $('.tli-years');
  const sizes = [...root.querySelectorAll('.tli-sizes input')];
  const group = `tli-size-${copies++}`;
  sizes.forEach((r) => (r.name = group));

  let history = null;
  let places = null;
  let trips = [];
  let found = []; // trips of every year, only for a recap
  let picked = new Set();
  let pictures = []; // only for photos
  let left = 0; // photos that had no place or date
  let year = 0; // only for a recap
  let shown = AT_ONCE;
  let newDays = false; // days were changed but not added yet
  let turn = 0; // so a slow first file can't replace a newer one

  function say(step, text, bad = false) {
    const p = steps[step].querySelector('.tli-says');
    p.textContent = text;
    p.classList.toggle('tli-bad', bad);
  }

  function go(step, focus = true) {
    for (const [name, s] of Object.entries(steps)) s.hidden = name !== step;
    if (focus) steps[step].querySelector('h2').focus({ preventScroll: true });
  }

  function row(text, checked, onchange) {
    const li = document.createElement('li');
    const label = document.createElement('label');
    const box = document.createElement('input');
    const name = document.createElement('b');
    box.type = 'checkbox';
    box.checked = checked;
    box.onchange = () => onchange(box.checked);
    name.textContent = text;
    label.append(box, name);
    li.append(label);
    return li;
  }

  function drawTrips() {
    list.replaceChildren(
      ...trips.slice(0, shown).map((t) => {
        const li = row(t.name, picked.has(t), (on) => {
          on ? picked.add(t) : picked.delete(t);
          count();
        });
        const days = document.createElement('span');
        days.textContent = showDays(t.from, t.to);
        li.firstChild.append(days);
        return li;
      }),
    );
    if (recap && trips.length) list.prepend(allRow());
    if (moreButton) moreButton.hidden = trips.length <= shown;
  }

  // ---- Only for a recap ----

  function allRow() {
    const li = row('All trips', true, (on) => {
      picked = new Set(on ? trips : []);
      for (const box of list.querySelectorAll('li:not(.tli-all) input')) box.checked = on;
      count();
    });
    li.className = 'tli-all';
    return li;
  }

  function drawYears(all) {
    years.hidden = all.length < 2;
    years.replaceChildren(
      years.firstElementChild,
      ...all.slice(0, MOST_YEARS).map((y) => {
        const label = document.createElement('label');
        const dot = document.createElement('input');
        const text = document.createElement('span');
        Object.assign(dot, { type: 'radio', name: `${group}-year`, value: y, checked: y === year });
        dot.onchange = () => showYear(y);
        text.textContent = y;
        label.append(dot, text);
        return label;
      }),
    );
  }

  function showYear(y) {
    year = y;
    trips = tripsInYear(found, year);
    shown = trips.length;
    picked = new Set(trips);
    steps.pick.querySelector('h2').textContent = trips.length ? `Your ${year} trips` : 'No trips yet';
    list.hidden = useButton.parentElement.hidden = !trips.length;
    drawTrips();
    count();
  }

  function startRecap() {
    found = suggestTrips(history, places);
    year = defaultYear(found);
    drawYears(yearsOf(found));
    showYear(year);
    say('file', '');
    say('pick', found.length ? '' : "We didn't find any trips in this file. Try another one.");
    go('pick');
  }

  function useRecap() {
    const { trip, ...info } = buildRecap(history, places, [...picked], { year });
    if (trip.stops.length < 2) {
      say('pick', 'These trips are too short for a video. Pick some more.', true);
      return;
    }
    onTrip(trip, { ...info, recap: true });
  }

  function count() {
    say('pick', '');
    const n = picked.size;
    useButton.disabled = !n;
    if (recap) {
      const all = list.querySelector('.tli-all input');
      if (all) [all.checked, all.indeterminate] = [n === trips.length, n > 0 && n < trips.length];
      const together = mergeRanges([...picked]).length;      // trips on touching days become one
      useButton.textContent = n ? `Make a video of ${together} ${together === 1 ? 'trip' : 'trips'}` : 'Pick a trip first';
      return;
    }
    useButton.textContent = n > 1 ? `Use ${n} trips` : n ? 'Use this trip' : 'Pick a trip first';
  }

  async function use() {
    if (newDays) {
      newDays = false; // say it once, then do as asked
      say('pick', 'You changed the days. Press Add these days to use them, or press the yellow button again to go on without them.');
      return;
    }
    const size = sizes.find((r) => r.checked).value;
    const { trip, ...info } = buildTrips(history, places, [...picked], { size, keepShort: photos });
    if (trip.stops.length < 2) {
      say('pick', photos ? 'These photos are all from one place. Pick more trips, or add photos from other places.' : 'You stayed in one place on those days. Try more days.', true);
      return;
    }
    say('pick', '');
    if (!photos) return onTrip(trip, { size, ...info });
    const show = $('.tli-show input').checked;
    const chosen = new Map();
    for (const s of trip.stops) {
      // One from the middle of the stay. The first and last are often taken on the way.
      const shots = (s.shots || []).filter((i) => pictures[i].open);
      if (show && shots.length) chosen.set(s.id, pictures[shots[shots.length >> 1]]);
      delete s.shots;
    }
    useButton.disabled = true;
    try {
      await onTrip(trip, { size, ...info, pictures: chosen, say: (text) => say('pick', text) });
    } finally {
      useButton.disabled = false;
    }
  }

  // Days someone chose themselves become one more trip in the list, already picked.
  function addDays(from, to) {
    const { trip } = buildTrips(history, places, [{ from, to }], { keepShort: photos });
    if (trip.stops.length < 2) {
      say('pick', trip.stops.length ? 'You stayed in one place on those days. Try more days.' : 'There are no places on those days. Try other days.', true);
      return;
    }
    let mine = trips.find((t) => t.from === from && t.to === to);
    if (!mine) {
      mine = { name: 'My days', from, to };
      trips.unshift(mine);
      shown++;
    }
    newDays = false;
    // These days replace any ticked trip they overlap, or they would disappear inside it.
    for (const t of picked) if (t.from <= to && t.to >= from) picked.delete(t);
    picked.add(mine);
    drawTrips();
    count();
  }

  async function open(files) {
    const mine = ++turn;
    go('file', false);
    say('file', photos ? 'Looking at your photos…' : 'Reading your file. Big files can take a minute.');
    await new Promise((r) => setTimeout(r, 30)); // let the message appear first
    loadPlaces().catch(() => {}); // meanwhile; a problem is reported below
    try {
      const seen = photos && (await readPhotos(files, (n, all) => mine === turn && say('file', `Looking at your photos: ${n} of ${all}`)));
      const read = photos ? seen.history : await readTimeline(files);
      const towns = await loadPlaces().catch(() => {
        throw new TimelineError('offline', "We couldn't load the list of towns. Check your internet, then try again.");
      });
      if (mine !== turn) return;
      [history, places, shown] = [read, towns, AT_ONCE];
      await new Promise((r) => setTimeout(r)); // a breath between two bigger jobs
      if (mine !== turn) return;
      if (recap) return startRecap();
      if (photos) [pictures, left] = [seen.photos, seen.left];
      trips = photos ? suggestPhotoTrips(history, places) : suggestTrips(history, places);
      // People choose their photos by hand, so a few trips are all wanted.
      picked = new Set(trips.length <= (photos ? 3 : 1) ? trips : []);
      const range = dateRange(history);
      for (const key of ['from', 'to']) {
        form.elements[key].min = range.from;
        form.elements[key].max = range.to;
        form.elements[key].value = (trips[0] || range)[key];
      }
      newDays = false;
      drawTrips();
      count();
      say('file', '');
      say('pick', !trips.length ? "We didn't spot a big trip, so pick your days." : left ? `${left} ${left === 1 ? "photo doesn't" : "photos don't"} say where or when, so we left ${left === 1 ? 'it' : 'them'} out.` : '');
      go('pick');
    } catch (e) {
      if (mine !== turn) return;
      if (!(e instanceof TimelineError)) console.error(e);
      say('file', e.code === 'noPlace' ? NO_PLACE[device()] : e instanceof TimelineError ? e.message : photos ? 'Something went wrong with these photos. Please try other ones.' : "Something went wrong with this file. Please export your Timeline again and choose the new file.", true);
    }
  }

  function reset() {
    turn++;
    history = null;
    pictures = [];
    trips = [];
    found = [];
    say('file', '');
    say('pick', '');
    go('file');
  }

  $('[data-do=choose]').onclick = () => input.click();
  $('[data-do=back]').onclick = reset;
  if (onPhotos) $('[data-do=photos]').onclick = onPhotos;
  useButton.onclick = recap ? useRecap : use;
  if (moreButton) moreButton.onclick = () => {
    const from = shown;
    shown += 10;
    drawTrips();
    list.children[from]?.querySelector('input').focus();
  };
  input.onchange = () => {
    if (input.files.length) open([...input.files]);
    input.value = ''; // so the same file can be chosen again
  };
  drop.ondragover = (e) => {
    e.preventDefault();
    drop.classList.add('tli-over');
  };
  drop.ondragleave = () => drop.classList.remove('tli-over');
  drop.ondrop = (e) => {
    e.preventDefault();
    drop.classList.remove('tli-over');
    if (e.dataTransfer.files.length) open([...e.dataTransfer.files]);
  };
  if (form) form.oninput = () => (newDays = true);
  if (form) form.onsubmit = (e) => {
    e.preventDefault();
    let [from, to] = [form.elements.from.value, form.elements.to.value];
    if (from > to) [from, to] = [to, from];
    addDays(from, to);
  };

  return { open, reset };
}
