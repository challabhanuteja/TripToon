// The "choose your file, pick your trip" steps, ready to put on any page:
//
//   import { mountImporter } from './importer-ui.js';
//   const importer = mountImporter(element, { onTrip: (trip, info) => { ... } });
//
// onTrip gets one finished trip, even when several were picked, and
// info = { from, to, size, namesMissing, count }, where count is how many trips are in it.
// importer.open(file) reads a file you already have, importer.reset() goes back to the start.

import { loadPlaces } from './places.js';
import { readTimeline } from './timeline-background.js';
import { TimelineError } from './timeline-read.js';
import { buildTrips, dateRange, suggestTrips } from './timeline-trip.js';

const HTML = `
<section class="tli-step" data-step="file">
  <h2 tabindex="-1">Use my Google Timeline</h2>
  <div class="tli-drop">
    <button type="button" class="tli-main" data-do="choose">Choose Timeline file</button>
    <input type="file" accept=".json,.zip,application/json,application/zip" multiple hidden>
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
  </details>
</section>
<section class="tli-step" data-step="pick" hidden>
  <h2 tabindex="-1">Which trips?</h2>
  <p>Pick one, or as many as you like for one video.</p>
  <fieldset class="tli-sizes"><legend>How many stops?</legend>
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
  </form>
  <button type="button" class="tli-plain" data-do="back">Choose another file</button>
  <div class="tli-go"><p class="tli-says" role="status"></p><button type="button" class="tli-main" data-do="use"></button></div>
</section>`;

const AT_ONCE = 5;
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

export function mountImporter(element, { onTrip }) {
  addStyles();
  const root = document.createElement('div');
  root.className = 'tli';
  root.innerHTML = HTML;
  element.replaceChildren(root);

  const $ = (s) => root.querySelector(s);
  const steps = { file: $('[data-step=file]'), pick: $('[data-step=pick]') };
  const input = $('input[type=file]');
  const drop = $('.tli-drop');
  const list = $('.tli-trips');
  const form = $('form');
  const useButton = $('[data-do=use]');
  const sizes = [...root.querySelectorAll('.tli-sizes input')];
  const group = `tli-size-${copies++}`;
  sizes.forEach((r) => (r.name = group));

  let history = null;
  let places = null;
  let trips = [];
  let picked = new Set();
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

  function drawTrips() {
    list.replaceChildren(
      ...trips.slice(0, shown).map((t) => {
        const li = document.createElement('li');
        const label = document.createElement('label');
        const box = document.createElement('input');
        const name = document.createElement('b');
        const days = document.createElement('span');
        box.type = 'checkbox';
        box.checked = picked.has(t);
        box.onchange = () => {
          box.checked ? picked.add(t) : picked.delete(t);
          count();
        };
        name.textContent = t.name;
        days.textContent = showDays(t.from, t.to);
        label.append(box, name, days);
        li.append(label);
        return li;
      }),
    );
    $('[data-do=more]').hidden = trips.length <= shown;
  }

  function count() {
    say('pick', '');
    const n = picked.size;
    useButton.disabled = !n;
    useButton.textContent = n > 1 ? `Use ${n} trips` : n ? 'Use this trip' : 'Pick a trip first';
  }

  function use() {
    if (newDays) {
      newDays = false; // say it once, then do as asked
      say('pick', 'You changed the days. Press Add these days to use them, or press the yellow button again to go on without them.');
      return;
    }
    const size = sizes.find((r) => r.checked).value;
    const { trip, ...info } = buildTrips(history, places, [...picked], { size });
    if (trip.stops.length < 2) {
      say('pick', 'You stayed in one place on those days. Try more days.', true);
      return;
    }
    say('pick', '');
    onTrip(trip, { size, ...info });
  }

  // Days someone chose themselves become one more trip in the list, already picked.
  function addDays(from, to) {
    const { trip } = buildTrips(history, places, [{ from, to }]);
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
    say('file', 'Reading your file. Big files can take a minute.');
    await new Promise((r) => setTimeout(r, 30)); // let the message appear first
    loadPlaces().catch(() => {}); // meanwhile; a problem is reported below
    try {
      const read = await readTimeline(files);
      const towns = await loadPlaces().catch(() => {
        throw new TimelineError('offline', "We couldn't load the list of towns. Check your internet, then try again.");
      });
      if (mine !== turn) return;
      [history, places, shown] = [read, towns, AT_ONCE];
      await new Promise((r) => setTimeout(r)); // a breath between two bigger jobs
      if (mine !== turn) return;
      trips = suggestTrips(history, places);
      picked = new Set(trips.length === 1 ? trips : []);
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
      say('pick', trips.length ? '' : "We didn't spot a big trip, so pick your days.");
      go('pick');
    } catch (e) {
      if (mine !== turn) return;
      if (!(e instanceof TimelineError)) console.error(e);
      say('file', e instanceof TimelineError ? e.message : "Something went wrong with this file. Please export your Timeline again and choose the new file.", true);
    }
  }

  function reset() {
    turn++;
    history = null;
    trips = [];
    say('file', '');
    say('pick', '');
    go('file');
  }

  $('[data-do=choose]').onclick = () => input.click();
  $('[data-do=back]').onclick = reset;
  useButton.onclick = use;
  $('[data-do=more]').onclick = () => {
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
  form.oninput = () => (newDays = true);
  form.onsubmit = (e) => {
    e.preventDefault();
    let [from, to] = [form.elements.from.value, form.elements.to.value];
    if (from > to) [from, to] = [to, from];
    addDays(from, to);
  };

  return { open, reset };
}
