// Runs through the whole app in a real browser: add places, change, undo, import a Timeline, save a video.
// Run it before every push to main, because a push goes straight to the live site.
//
//   node tools/check.mjs                 this folder, without internet (the online services are faked)
//   node tools/check.mjs --quick         the same, without saving a video
//   node tools/check.mjs <address>       a site that is already online, with the real services
//
// Needs Playwright with Chromium: npm install --no-save playwright && npx playwright install chromium
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { photo } from '../timeline-importer/test/make-photos.mjs';
import { zip } from '../timeline-importer/test/zip.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2), quick = args.includes('--quick'), online = args.find(a => /^https?:/.test(a));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.csv': 'text/csv', '.woff2': 'font/woff2' };
// The only other computers the page may talk to. Add a new one here only on purpose, and to the README's Privacy part.
const ALLOWED = ['tiles.openfreemap.org', 's3.amazonaws.com', 'elevation-tiles-prod.s3.amazonaws.com', 'nominatim.openstreetmap.org', 'photon.komoot.io', 'routing.openstreetmap.de'];

let server = null, address = online;
if (!online) {
  server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = join(root, path.endsWith('/') ? `${path}index.html` : path);
    if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  address = `http://127.0.0.1:${server.address().port}/`;
}
const home = new URL(address).host;

const browser = await chromium.launch();
const must = (ok, message) => { if (!ok) throw new Error(message); };
const until = async (test, message, timeout = 15000) => {
  const end = Date.now() + timeout;
  while (!(await test())) { must(Date.now() < end, message); await new Promise(r => setTimeout(r, 100)); }
};
let failed = 0, roadDelay = 0;

// A fresh browser window of its own, with everything the steps need.
async function visit(options = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, ...options });
  page.setDefaultTimeout(10000);
  const problems = [], sent = [];
  page.on('pageerror', e => problems.push(`Error on the page: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|AJAXError|Failed to fetch/.test(m.text())) problems.push(`Error in the console: ${m.text()}`); });
  page.on('response', r => { if (new URL(r.url()).host === home && r.status() >= 400) problems.push(`Missing file: ${r.url()}`); });
  page.on('request', r => {
    const url = new URL(r.url());
    if (!/^https?:$/.test(url.protocol)) return;
    sent.push({ host: url.host, url: r.url() });
    if (url.host !== home && !ALLOWED.includes(url.host)) problems.push(`The page contacted a new address: ${url.host}`);
    if (r.method() !== 'GET') problems.push(`The page sent data out: ${r.method()} ${r.url()}`);
  });
  if (!online) await page.route(url => url.host !== home && /^https?:$/.test(url.protocol), async route => {
    const url = new URL(route.request().url()), headers = { 'access-control-allow-origin': '*' };
    if (url.host === 'routing.openstreetmap.de') {
      if (roadDelay) await new Promise(r => setTimeout(r, roadDelay));
      const [a, b] = url.pathname.split('/').pop().split(';').map(p => p.split(',').map(Number)), middle = [(a[0] + b[0]) / 2 + 0.05, (a[1] + b[1]) / 2];
      return route.fulfill({ headers, json: { routes: [{ distance: Math.hypot(a[0] - b[0], a[1] - b[1]) * 130e3, geometry: { coordinates: [a, middle, b] } }] } });
    }
    if (url.host === 'nominatim.openstreetmap.org') return route.fulfill({ headers, json: [{ name: 'Tiny Village', address: { country: 'India' }, lat: '15.1', lon: '75.1' }] });
    return route.abort('internetdisconnected');
  });

  const trip = () => page.evaluate(() => window.mapAnimator.getTrip());
  // How many clearly different colours the picture has. A blank or black picture has very few.
  const colours = () => page.evaluate(() => {
    const film = document.getElementById('film'), c = document.createElement('canvas');
    c.width = 90; c.height = 160;
    const g = c.getContext('2d');
    g.drawImage(film, 0, 0, 90, 160);
    const d = g.getImageData(0, 0, 90, 160).data, seen = new Set();
    for (let i = 0; i < d.length; i += 4) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
    return seen.size;
  });

  async function step(name, run) {
    const from = Date.now(), old = problems.length;
    let error = null;
    try { await run(); } catch (e) { error = e; }
    const bad = [...(error ? [error.message.split('\n').filter(l => !/Call log/.test(l)).slice(0, 3).join(' ')] : []), ...problems.slice(old)];
    if (bad.length) {
      failed++;
      await page.evaluate(() => document.getElementById('dialog')?.close()).catch(() => {});   // so the next step starts clean
    }
    console.log(`${bad.length ? 'FAILED' : 'ok    '} ${name} (${((Date.now() - from) / 1000).toFixed(1)} s)${bad.map(b => `\n         ${b}`).join('')}`);
  }
  await step('The page opens', async () => {
    await page.goto(address, { timeout: 30000 });
    await page.waitForFunction(() => window.mapAnimator, null, { timeout: 30000 });
    await page.evaluate(() => window.mapAnimator.stage.ready);
  });
  await step('The privacy welcome shows on a first visit, and closes', async () => {
    must(await page.locator('#dialog').evaluate(d => d.open), 'The welcome did not show');
    must(/Your trips stay yours/.test(await page.locator('#dialog').innerText()), 'The welcome has the wrong text');
    await page.keyboard.press('Enter');          // the button has the keyboard already
    must(!(await page.locator('#dialog').evaluate(d => d.open)), 'The welcome did not close');
  });
  return { page, sent, trip, colours, step };
}

async function editing() {
  const { page, sent, trip, colours, step } = await visit();
  const slide = seconds => page.locator('#length').fill(String(seconds));
  await step('Add places by typing', async () => {
    for (const name of ['Pune', 'Mumbai', 'Panaji']) {
      const before = (await trip()).stops.length;
      await page.fill('#find', name);
      await page.locator('#found [role=option]', { hasText: name }).first().waitFor();
      await page.press('#find', 'Enter');
      await until(async () => (await trip()).stops.length === before + 1, `${name} was not added`);
    }
    must((await trip()).stops.map(s => s.name).join() === 'Pune,Mumbai,Panaji', 'The places are wrong or in the wrong order');
  });
  await step('Search online', async () => {
    await page.fill('#find', 'Tiny Village Goa');
    await page.locator('#found [role=option]', { hasText: 'Search online' }).click();
    await until(async () => !/Searching/.test(await page.locator('#found').innerText()), 'Online search never finished');
    if (!online) must(/Tiny Village/.test(await page.locator('#found').innerText()), 'Online results did not show');
    await page.press('#find', 'Escape');
    await page.fill('#find', '');
  });
  await step('Change a vehicle', async () => {
    await page.locator('.ride').first().click();
    await page.locator('#dialog').getByText('Train', { exact: true }).click();
    must((await trip()).legs[0].vehicle === 'train', 'The vehicle did not change');
  });
  await step('Rename, remove and undo', async () => {
    await page.locator('.stop .name').first().click();
    await page.locator('#dialog .field input').fill('Grandma’s house');
    await page.locator('#dialog .field input').press('Enter');
    must((await trip()).stops[0].name === 'Grandma’s house', 'The new name was not kept');
    await page.locator('.stop .icon').nth(1).click();
    must((await trip()).stops.length === 2, 'The place was not removed');
    await page.locator('#toast button').click();
    must((await trip()).stops.length === 3, 'Undo did not bring the place back');
  });
  await step('The trip is still there after a reload', async () => {
    const before = JSON.stringify(await trip());
    await page.reload();
    await page.waitForFunction(() => window.mapAnimator?.film);
    await page.evaluate(() => window.mapAnimator.loaded.then(() => true));      // the map comes after the page
    must(JSON.stringify(await trip()) === before, 'The trip changed');
  });
  await step('The privacy welcome shows once, and “Your privacy” opens it again', async () => {
    must(!(await page.locator('#dialog').evaluate(d => d.open)), 'The welcome came back on the second visit');
    await page.click('#privacy');
    must(/Your trips stay yours/.test(await page.locator('#dialog').innerText()), 'The link does not open the text');
    must(await page.evaluate(() => [...document.querySelectorAll('.welcome a, #code')].filter(a => a.href.startsWith('https://github.com/')).length) === 2, 'A link to the code is missing');
    await page.keyboard.press('Escape');
    must(await page.evaluate(() => !document.getElementById('dialog').open && document.activeElement.id === 'privacy'), 'Closing it should lead back to the link');
  });
  await step('Every part of the film draws', async () => {
    const bad = await page.evaluate(() => {
      const { film, seek } = window.mapAnimator, bad = [];
      for (let i = 0; i <= 12; i++) { seek(film.duration * i / 12); const c = film.at(film.duration * i / 12).cam; if (![c.x, c.y, c.zoom].every(Number.isFinite)) bad.push(i); }
      seek(film.duration * 0.5);
      return bad;
    });
    must(!bad.length, 'The camera got lost');
    must(await colours() > 5, 'The picture is blank');
  });
  await step('The distance shows at each place', async () => {
    const bad = await page.evaluate(() => {
      const { film, seek } = window.mapAnimator, said = [], own = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (s, ...rest) { said.push(s); return own.call(this, s, ...rest); };
      try {
        return film.scenes.filter(s => s.type === 'stop' && s.i).filter(s => {
          said.length = 0; seek(s.start + s.length / 2);
          return !said.join('').includes(`+${Math.round(film.legs[s.i - 1].km).toLocaleString('en-IN')} km`);
        }).map(s => film.trip.stops[s.i].name);
      } finally { CanvasRenderingContext2D.prototype.fillText = own; }
    });
    must(!bad.length, `No distance at ${bad.join(', ')}`);
  });
  await step('A round trip with its middle place removed', async () => {
    const before = await page.evaluate(() => {
      const { getTrip, setTrip } = window.mapAnimator, was = getTrip(), delhi = { name: 'Delhi', lat: 28.6448, lng: 77.2167 };
      setTrip({ title: 'There and back', stops: [{ ...delhi, id: 'r0' }, { id: 'r1', name: 'Goa', lat: 15.4989, lng: 73.8278 }, { ...delhi, id: 'r2' }], legs: [{ from: 'r0', to: 'r1', vehicle: 'plane' }, { from: 'r1', to: 'r2', vehicle: 'plane' }] });
      return was;
    });
    await page.click('button[aria-label="Remove Goa"]');
    const bad = await page.evaluate(() => {
      const { film } = window.mapAnimator, bad = [];
      for (let t = 0; t <= film.duration; t += 0.1) { const f = film.at(t), v = f.vehicle; if (![f.cam.x, f.cam.y, f.cam.zoom, ...(v ? [v.x, v.y, v.heading, v.up] : [])].every(Number.isFinite)) bad.push(t); }
      return { bad: bad.length, stops: film.trip.stops.length };
    });
    await page.evaluate(was => window.mapAnimator.setTrip(was), before);
    must(bad.stops === 2, 'The middle place is still there');
    must(!bad.bad, 'The camera got lost');
  });
  await step('Add photos, see them in the video, remove one and undo', async () => {
    // A sideways phone photo: red on the left and blue on the right, once it is turned the right way up.
    const photo = await page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 1600; c.height = 1200;
      const g = c.getContext('2d'); g.fillStyle = '#e02020'; g.fillRect(0, 0, 1600, 1200); g.fillStyle = '#2040e0'; g.fillRect(0, 0, 1600, 600);
      const jpeg = new Uint8Array(await (await new Promise(r => { c.toBlob(r, 'image/jpeg'); })).arrayBuffer());
      const turned = [0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
      return [...jpeg.slice(0, 2), ...turned, ...jpeg.slice(2)];
    });
    const file = name => ({ name, mimeType: 'image/jpeg', buffer: Buffer.from(photo) }), photos = async () => (await trip()).stops[1].photos?.length || 0, before = await page.evaluate(() => window.mapAnimator.film.duration);
    const pick = async files => { const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.photo').nth(1).click()]); await chooser.setFiles(files); };
    await pick([{ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('hello') }]);
    await page.getByText('That picture didn’t open').waitFor();
    await pick(['1.jpg', '2.jpg', '3.jpg', '4.jpg'].map(file));
    await until(async () => await photos() === 3, 'A place should take three photos');
    const sides = await page.evaluate(async () => {
      const { film, getTrip, seek } = window.mapAnimator, p = film.album.find(a => a.stop === 1), { photoUrl } = await import(new URL('js/photos.js', location.href).href), img = new Image();
      img.src = await photoUrl(getTrip().stops[1].photos[0]); await img.decode();
      seek(p.from + 0.9);
      await new Promise(r => setTimeout(r, 500));
      const c = document.getElementById('film'), k = c.width / film.size[0], [x, y] = film.photoBox, g = c.getContext('2d', { willReadFrequently: true }), at = d => [...g.getImageData((x + d) * k, y * k, 1, 1).data];
      return { left: at(-60), right: at(60), tall: img.naturalHeight > img.naturalWidth, longest: Math.max(img.naturalHeight, img.naturalWidth), film: film.duration };
    });
    must(sides.tall && sides.longest <= 1000, 'The photo is not turned the right way up, or not made small');
    must(sides.left[0] > 180 && sides.left[2] < 90 && sides.right[2] > 180 && sides.right[0] < 90, `The photo does not show in the video: ${sides.left} and ${sides.right}`);
    must(sides.film > before + 2, 'The film does not wait for the photos');
    await page.reload();
    await page.waitForFunction(() => window.mapAnimator?.film);
    await page.evaluate(() => window.mapAnimator.loaded.then(() => true));
    must(await photos() === 3, 'The photos were gone after a reload');
    await page.locator('.photo').nth(1).click();
    await until(() => page.locator('#dialog img').nth(2).evaluate(i => i.naturalWidth > 0), 'The kept photos do not open');
    await page.getByRole('button', { name: 'Remove photo 1' }).click();
    must(await photos() === 2, 'The photo was not removed');
    await page.locator('#toast button').click();
    must(await photos() === 3, 'Undo did not bring the photo back');
    await page.evaluate(() => { const { getTrip, setTrip } = window.mapAnimator, t = getTrip(); for (const s of t.stops) delete s.photos; setTrip(t); });
  });
  await step('Play and pause', async () => {
    await page.evaluate(() => window.mapAnimator.seek(0));
    await page.click('#play');
    await until(() => page.evaluate(() => Number(document.getElementById('seek').value) > 5), 'The video does not play');
    await page.click('#play');
  });
  await step('All three shapes', async () => {
    for (const [i, wide] of [[1, 1], [2, 960 / 540], [0, 540 / 960]]) {
      await page.locator('#shapes button').nth(i).click();
      const shape = await page.evaluate(() => { const c = document.getElementById('film'); return c.width / c.height; });
      must(Math.abs(shape - wide) < 0.02, `Shape ${i + 1} has the wrong size`);
    }
  });
  await step('The length slider, from 30 seconds to 5 minutes', async () => {
    const real = () => page.evaluate(() => window.mapAnimator.film.duration), said = () => page.locator('.length output').innerText();
    await page.locator('#options summary').click();
    must(await said() === await page.evaluate(() => `${Math.round(window.mapAnimator.film.duration)} sec`), 'The slider does not start at the real length');
    for (const [seconds, words] of [[30, '30 sec'], [90, '1 min 30 sec'], [300, '5 min']]) {
      await slide(seconds);
      must(Math.abs(await real() - seconds) < 1.5, `Asked for ${seconds} s, got ${await real()} s`);
      must(await said() === words, `The slider says ${await said()}, not ${words}`);
    }
    // A short trip can't fill 5 minutes. People must see the length they will really get.
    const was = await page.evaluate(() => { const { getTrip, setTrip } = window.mapAnimator, t = getTrip(); setTrip({ ...t, stops: t.stops.slice(0, 2), legs: t.legs.slice(0, 1) }); return t; });
    must(await real() < 290, 'A trip with two places should stay shorter');
    must(/longest for this trip/.test(await page.locator('.length p').innerText()), 'Nothing says that the video is shorter');
    await page.evaluate(t => window.mapAnimator.setTrip(t), was);
    // With a finger or mouse, halfway along.
    const box = await page.locator('#length').boundingBox();
    await page.mouse.move(box.x + box.width * 0.9, box.y + 22); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2, box.y + 22, { steps: 5 }); await page.mouse.up();
    must(Math.abs(await real() - 165) < 10, `Dragging to the middle gave ${await real()} s`);
    await slide(60);
    await page.locator('#options summary').click();
  });
  await step('Import a Timeline file, and keep it private', async () => {
    await page.click('#timeline');
    const from = sent.length;
    await page.locator('#dialog input[type=file]').setInputFiles(join(root, 'timeline-importer/samples/takeout-kerala.json'));
    await page.locator('#dialog [data-do=use]:enabled').click();
    await until(async () => (await trip()).stops.length > 2 && !(await page.locator('#dialog').evaluate(d => d.open)), 'The trip did not arrive');
    const t = await trip(), out = sent.slice(from).filter(r => r.host !== home).map(r => decodeURIComponent(r.url));
    must(!out.some(u => t.stops.some(s => u.includes(s.name))), 'A place name from the Timeline left this device');
    await page.locator('#play[aria-label=Pause]').click();
  });
  await step('Year recap: all trips ticked, about a minute, trips can be removed', async () => {
    await page.click('#recap');
    await page.locator('#dialog input[type=file]').setInputFiles(join(root, 'timeline-importer/samples/android-full-year.json'));
    await page.locator('.tli-all input:checked').waitFor();
    await page.locator('.tli-trips li:not(.tli-all) input').first().uncheck();
    await page.locator('#dialog [data-do=use]:enabled').click();
    await page.waitForFunction(() => window.mapAnimator.getTrip().recap && !document.getElementById('dialog').open);
    must(await page.locator('.chapter').count() === 13, 'The list should show 13 trips');
    must(Math.abs(await page.evaluate(() => window.mapAnimator.film.duration) - 60) < 1, 'The recap is not a minute long');
    must(await page.locator('#sound').isEnabled(), 'A new recap should open one by one, with sound');
    await page.locator('#options summary').click();
    await page.getByText('All together', { exact: true }).click();
    await slide(30);
    must(await page.evaluate(() => { const { film } = window.mapAnimator; return Math.abs(film.duration - 30) < 1 && film.at(8).vehicles.length === 13; }), 'The length or "All together" did not change the film');
    must(await page.locator('#sound').getAttribute('aria-pressed') === 'false', 'All together should have no sound');
    await page.getByText('One by one', { exact: true }).click();
    must(await page.locator('#sound').getAttribute('aria-pressed') === 'true', 'The sound should come back');
    await page.locator('#options summary').click();
    await page.locator('.chapter .icon').first().click();
    must(await page.locator('.chapter').count() === 12, 'The trip was not removed');
    await page.locator('#toast button').click();
    must(await page.locator('.chapter').count() === 13, 'Undo did not bring the trip back');
    await page.evaluate(() => window.mapAnimator.seek(30));
    must(await colours() > 5, 'The picture is blank');
  });
  await step('Year card: true numbers, a traveller type, and nothing about home', async () => {
    const card = () => page.evaluate(() => {
      const { film, seek, getTrip } = window.mapAnimator, words = [], g = CanvasRenderingContext2D.prototype, was = g.fillText;
      g.fillText = function (s, ...rest) { words.push(s); return was.call(this, s, ...rest); };
      try { seek(film.duration); } finally { g.fillText = was; }
      return { words, stats: film.stats, type: film.type, km: film.distance, homes: [...new Set(getTrip().stops.filter(s => s.home).map(s => s.name))], play: document.getElementById('bigplay').hidden };
    });
    const a = await card(), trips = await page.locator('.chapter').count();
    must(a.stats.trips === trips && a.words.includes(String(trips)) && a.words.includes(String(a.stats.places)), 'The card does not show the trips and places in the list');
    must(a.words.includes(Math.round(a.km).toLocaleString('en-IN')), 'The kilometres are not those of the film');
    must(a.words.includes(a.type.name) && a.words.includes(a.type.why), 'The traveller type is missing');
    must(a.words.some(w => /^Make your own/.test(w)), 'The "Make your own" line is missing');
    must(a.homes.length && !a.words.some(w => a.homes.some(h => w.includes(h))), 'The card names home');
    must(a.play, 'The big play button covers the card');
    must(await colours() > 5, 'The picture is blank');
    // Someone who corrects car to auto must see it on the card.
    const before = await page.evaluate(() => window.mapAnimator.getTrip());
    await page.evaluate(() => { const { getTrip, setTrip } = window.mapAnimator, t = getTrip(); setTrip({ ...t, legs: t.legs.map(l => ({ ...l, vehicle: 'auto' })) }); });
    const b = await card();
    must(b.words.includes('Auto') && b.stats.top === 'auto', 'The most used vehicle did not follow the change');
    await page.evaluate(t => window.mapAnimator.setTrip(t), before);
  });
  await step('A trip from photos: places in order, a photo at each, and nothing leaves the device', async () => {
    const picture = Buffer.from(await page.evaluate(async () => {
      const c = document.createElement('canvas'), g = c.getContext('2d');
      c.width = 800; c.height = 600; g.fillStyle = '#c33'; g.fillRect(0, 0, 800, 600);
      return [...new Uint8Array(await (await new Promise(r => { c.toBlob(r, 'image/jpeg'); })).arrayBuffer())];
    }));
    const shots = [['2026-02-15 16:00:00', 26.9239, 75.8267], ['2026-02-12 10:00:00', 28.6129, 77.2295], ['2026-02-14 08:00:00', 27.1751, 78.0421]].map(([at, lat, lng], i) => ({ name: `${i}.jpg`, mimeType: 'image/jpeg', buffer: photo(at, { lat, lng, picture }) }));
    const pick = files => page.locator('#dialog input[type=file]').setInputFiles(files), before = await trip();
    await page.click('#timeline');
    await page.locator('#dialog [data-do=photos]').click();
    await pick({ name: 'chat.jpg', mimeType: 'image/jpeg', buffer: picture });
    must(/don't say where/.test(await page.locator('#dialog .tli-bad').innerText()), 'A photo without a place should get a kind message');
    const zipped = { name: 'photos.zip', mimeType: 'application/zip', buffer: Buffer.from(await zip(Object.fromEntries(shots.map(s => [s.name, s.buffer]))).arrayBuffer()) };
    for (const files of [shots, zipped]) {
      if (files === zipped) await page.click('#from-photos');
      const from = sent.length;
      await pick(files);
      await page.locator('#dialog [data-do=use]:enabled').click();
      await until(async () => (await trip()).stops[0]?.name === 'Delhi' && !(await page.locator('#dialog').evaluate(d => d.open)), 'The trip did not arrive');
      const t = await trip(), out = sent.slice(from).filter(r => r.host !== home).map(r => decodeURIComponent(r.url));
      must(t.stops.map(s => s.name).join() === 'Delhi,Agra,Jaipur', `Wrong places: ${t.stops.map(s => s.name)}`);
      must(t.stops.every(s => s.photos?.length === 1 && !s.shots), 'Every place should have one photo');
      must(!out.some(u => /28\.61\d*|77\.22\d*|26\.923|75\.826/.test(u)), 'The exact place of a photo left this device');
      await page.locator('#toast button').click();
      must((await trip()).stops.length === before.stops.length, 'Undo did not bring the old trip back');
    }
  });
  await step('A broken file gets a kind message', async () => {
    await page.click('#timeline');
    await page.locator('#dialog input[type=file]').setInputFiles(join(root, 'timeline-importer/samples/not-a-timeline.json'));
    await page.locator('#dialog .tli-bad').first().waitFor();
    await page.keyboard.press('Escape');
  });
}

// The page follows the device until someone chooses. The video has its own choice, and starts light.
async function dark() {
  const { page, step } = await visit({ colorScheme: 'dark' });
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  // The words that are hard to read on what is behind them. 4.5 is the usual limit.
  const faint = () => page.evaluate(() => {
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rgb = s => { c.clearRect(0, 0, 1, 1); c.fillStyle = s; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data]; };
    const light = p => p.slice(0, 3).map(v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const behind = n => { for (; n; n = n.parentElement) { const p = rgb(getComputedStyle(n).backgroundColor); if (p[3] === 255) return p; } return [255, 255, 255]; };
    const bad = new Set(), scope = document.querySelector('dialog[open]') || document.body;
    for (const n of scope.querySelectorAll('*')) {
      if (!n.checkVisibility({ visibilityProperty: true }) || n.closest('.maplibregl-map, .sr, noscript, video') || n.disabled || ![...n.childNodes].some(t => t.nodeType === 3 && t.data.trim())) continue;
      const a = light(rgb(getComputedStyle(n).color)), b = light(behind(n)), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      const need = parseFloat(getComputedStyle(n).fontSize) >= 24 ? 3 : 4.5;   // big letters need less (WCAG 1.4.3)
      if (ratio < need) bad.add(`${n.textContent.trim().slice(0, 30)} (${ratio.toFixed(1)})`);
    }
    return [...bad];
  });
  const readable = async where => { const bad = await faint(); must(!bad.length, `Hard to read in the dark ${where}: ${bad.join(', ')}`); };
  await step('Dark page: follows the device, can be changed, and is easy to read', async () => {
    must(await theme() === 'dark', 'The page does not follow a dark device');
    await page.evaluate(() => window.mapAnimator.setTrip({ title: 'Dark', stops: [{ id: 'a', name: 'Pune', lat: 18.52, lng: 73.86 }, { id: 'b', name: 'Mumbai', lat: 18.94, lng: 72.84 }], legs: [{ from: 'a', to: 'b', vehicle: 'car' }] }));
    await page.locator('#options summary').click();
    await readable('on the page');
    await page.locator('.ride').click(); await readable('in the list of vehicles'); await page.keyboard.press('Escape');
    await page.locator('.stop .name').first().click(); await readable('when changing a place'); await page.keyboard.press('Escape');
    await page.click('#privacy'); await readable('in the welcome'); await page.keyboard.press('Escape');
    must(await page.locator('#recap').isVisible(), 'The recap button is missing next to a trip');
    const before = await page.evaluate(() => window.mapAnimator.getTrip());
    await page.evaluate(() => window.mapAnimator.setTrip({ title: '', stops: [], legs: [] }));
    await page.locator('#recap-big').waitFor(); await readable('on the recap card');
    await page.click('#by-hand'); must(await page.locator('#find').evaluate(n => n === document.activeElement), 'The recap card does not lead to adding places');
    await page.click('#recap-big'); await page.locator('#dialog input[type=file]').setInputFiles(join(root, 'timeline-importer/samples/android-full-year.json'));
    await page.locator('.tli-all input:checked').waitFor(); await readable('in the list of trips'); await page.keyboard.press('Escape');
    await page.evaluate(t => window.mapAnimator.setTrip(t), before);
    await page.click('#theme'); must(await theme() === 'light', 'The button does not change the page');
    await page.reload(); must(await theme() === 'light', 'The choice was forgotten');
    await page.click('#theme');
    await page.emulateMedia({ colorScheme: 'light' });
    await until(async () => await theme() === 'light', 'After going back, the page should follow the device again');
  });
  await step('Dark video: its own choice, remembered, and the borders stay the same', async () => {
    await page.evaluate(() => window.mapAnimator.loaded.then(() => true));
    // How bright the picture is, and the parts of the map that must not depend on the colours.
    const see = () => page.evaluate(() => {
      const { stage, film, seek } = window.mapAnimator;
      seek(film.duration / 2);
      const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 1;
      g.imageSmoothingQuality = 'high'; g.drawImage(document.getElementById('film'), 0, 0, 1, 1);
      const style = stage.map.getStyle(), line = style.layers.find(l => l.id === 'borders');
      return { bright: g.getImageData(0, 0, 1, 1).data[1], borders: JSON.stringify([style.sources.borders, line.filter, line.layout, line.minzoom, line.maxzoom, line.paint['line-width'], line.paint['line-opacity']]), zooms: JSON.stringify(style.layers.map(l => [l.id, l.minzoom, l.maxzoom])) };
    });
    if (!await page.locator('#options').evaluate(d => d.open)) await page.locator('#options summary').click();
    // Loaded borders are kept as shapes, not as an address. Switching must leave them there.
    await until(() => page.evaluate(() => typeof window.mapAnimator.stage.map.getStyle().sources.borders.data === 'object'), 'The borders did not load');
    const light = await see();
    must(light.bright > 130, 'The video should start light, also on a dark device');
    await page.getByRole('group', { name: 'Video colours' }).getByText('Dark').click();
    const night = await see();
    must(night.bright < 100, 'The video did not turn dark');
    must(night.borders === light.borders, 'The borders are different in the dark');
    must(night.zooms === light.zooms, 'The dark map shows other layers than the light one');
    await page.reload(); await page.evaluate(() => window.mapAnimator.loaded.then(() => true));
    must((await see()).bright < 100, 'The dark video was forgotten');
  });
}

// A long trip on a phone, moved with a finger, and the same with a mouse and the keyboard.
async function order() {
  const { page, trip, step } = await visit({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const names = async () => (await trip()).stops.map(s => s.name).join(), towns = [['A', 28.6, 77.2], ['B', 27.2, 78], ['C', 26.9, 75.8], ['D', 23, 72.6], ['E', 18.9, 72.8], ['F', 18.5, 73.9], ['G', 15.5, 73.8], ['H', 15.3, 76.5]];
  const load = () => page.evaluate(list => window.mapAnimator.setTrip({ title: 'Order', stops: list.map(([name, lat, lng]) => ({ id: name, name, lat, lng })), legs: list.slice(1).map(([name], i) => ({ from: list[i][0], to: name, vehicle: i ? 'car' : 'train' })) }), towns);
  const middle = async name => { const b = await page.locator(`[data-key="move-${name}"]`).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const cdp = await page.context().newCDPSession(page), touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }] });
  const swipe = async (x, y, to) => { await touch('touchStart', x, y); for (let i = 1; i <= 8; i++) await touch('touchMove', x, y + (to - y) * i / 8); };
  await step('Move a place with a finger, and undo', async () => {
    await load();
    await page.locator('[data-key="move-A"]').evaluate(n => { const s = document.querySelector('.stage').getBoundingClientRect().bottom; scrollBy(0, n.getBoundingClientRect().top - s - 60); });
    const [x, y] = await middle('A'), [, second] = await middle('B'), scrolled = await page.evaluate(() => scrollY);
    await swipe(x, y, second); await touch('touchEnd');
    must(await names() === 'B,A,C,D,E,F,G,H', `The order is ${await names()}`);
    must((await trip()).legs[0].vehicle === 'train', 'The vehicles should stay where they are');
    must(await page.evaluate(() => scrollY) === scrolled, 'The page scrolled while a place was dragged');
    must(!(await page.locator('#dialog').evaluate(d => d.open)), 'Dragging opened the pop-up');
    await page.locator('#toast button').click();
    must(await names() === 'A,B,C,D,E,F,G,H', 'Undo did not bring the order back');
  });
  await step('Held at the edge, the list scrolls until the last place', async () => {
    const [x, y] = await middle('A'), edge = await page.locator('.finish').evaluate(n => n.getBoundingClientRect().top - 5);
    await swipe(x, y, edge);
    await until(() => page.evaluate(() => { const a = document.querySelector('.dragged').getBoundingClientRect(), h = document.querySelector('[data-stop=H]').getBoundingClientRect(); return a.top > h.top + 30; }), 'The list did not scroll along');
    await touch('touchEnd');
    must(await names() === 'B,C,D,E,F,G,H,A', `The order is ${await names()}`);
  });
  await step('Keyboard, Escape, and a tap on the dot', async () => {
    await load();
    await page.locator('[data-key="move-C"]').focus();
    await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
    must(await names() === 'C,A,B,D,E,F,G,H', `The arrow keys gave ${await names()}`);
    await load();
    await page.locator('[data-key="move-B"]').scrollIntoViewIfNeeded();
    const [x, y] = await middle('B');
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + 100, { steps: 4 }); await page.keyboard.press('Escape'); await page.mouse.up();
    must(await names() === 'A,B,C,D,E,F,G,H', 'Escape did not stop the move');
    must(!(await page.locator('#dialog').evaluate(d => d.open)), 'Escape should not open the pop-up');
    await page.locator('[data-key="move-B"]').click();
    must(/Go earlier/.test(await page.locator('#dialog').innerText()), 'A tap should open the place');
    await page.keyboard.press('Escape');
  });
  await step('Add a place in the middle, and undo', async () => {
    await page.locator('[data-key="add-B"]').click();
    await page.locator('#dialog input').fill('Pune');
    await page.locator('#between [role=option]', { hasText: 'Pune' }).first().waitFor();
    await page.locator('#dialog input').press('Enter');
    await until(async () => await names() === 'A,Pune,B,C,D,E,F,G,H', 'The place is not in the middle');
    must((await trip()).legs.slice(0, 3).map(l => l.vehicle).join() === 'train,train,car', 'The vehicles are wrong');
    await page.locator('#toast button').click();
    must(await names() === 'A,B,C,D,E,F,G,H', 'Undo did not take the place out');
    await page.locator('[data-key="add-C"]').click();
    await page.locator('#dialog').getByText('Pick on the map').click();
    await page.locator('#dialog .btn.main:enabled').click();
    await until(async () => (await trip()).stops.length === 9, 'The spot on the map was not added');
    must((await trip()).stops[1].name === 'B' && (await trip()).stops[3].name === 'C', 'The spot is not between B and C');
  });
  await step('In a recap, places move and are added inside their own trip', async () => {
    await page.evaluate(() => {
      const at = [['Home', 12.97, 77.59], ['Mysuru', 12.3, 76.65, 'a'], ['Ooty', 11.41, 76.7, 'a'], ['Home', 12.97, 77.59], ['Chennai', 13.08, 80.27, 'b'], ['Home', 12.97, 77.59]];
      const stops = at.map(([name, lat, lng, chapter], i) => ({ id: `s${i}`, name, lat, lng, ...(chapter ? { chapter } : { home: true }) }));
      window.mapAnimator.setTrip({ title: '', stops, legs: stops.slice(1).map((s, i) => ({ from: `s${i}`, to: s.id, vehicle: 'car' })), recap: { year: 2026, chapters: ['a', 'b'].map(id => ({ id, name: `Trip ${id}`, from: '2026-03-01', to: '2026-03-02' })) } });
    });
    await page.locator('.chapter .name').first().click();
    must(await page.locator('.mover').count() === 2, 'Only the places of the trip should move, not home');
    await page.locator('[data-key="move-s1"]').focus();
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
    must(await names() === 'Home,Ooty,Mysuru,Home,Chennai,Home', `The order is ${await names()}`);
    await page.locator('.insert').last().click();
    await page.locator('#dialog input').fill('Hassan');
    await page.locator('#between [role=option]', { hasText: 'Hassan' }).first().waitFor();
    await page.locator('#dialog input').press('Enter');
    await until(async () => await names() === 'Home,Ooty,Mysuru,Hassan,Home,Chennai,Home', 'The place is not in the trip');
    const t = await trip();
    must(t.stops[3].chapter === 'a' && t.recap.chapters.length === 2, 'The place belongs to the wrong trip');
  });
}

// Trips that a browser kept badly must not leave the page dead.
async function damaged() {
  const { page, step } = await visit();
  await step('A damaged saved trip gives a fresh start', async () => {
    const stops = [{ id: 'a', name: 'Pune', lat: 18.52, lng: 73.86 }, { id: 'b', name: 'Mumbai', lat: 18.94, lng: 72.84 }], legs = [{ from: 'a', to: 'b', vehicle: 'car' }];
    for (const bad of [{ trip: { title: '', stops, legs: [null] } }, { trip: { title: '', stops: [null, null], legs } }, { trip: { title: '', stops, legs: [{ vehicle: 'rocket' }] } }, { trip: { title: '', stops, legs, recap: {} } }, { trip: { title: '', stops, legs }, shape: 'constructor' }]) {
      await page.evaluate(b => localStorage.setItem('triptoon-trip', JSON.stringify(b)), bad);
      await page.reload();
      await page.waitForFunction(() => window.mapAnimator, null, { timeout: 5000 }).catch(() => { throw new Error(`The page did not open with ${JSON.stringify(bad).slice(-60)}`); });
      must(await page.locator('#find').isVisible(), 'The search box is missing');
    }
  });
}

async function saving() {
  const { page, step } = await visit();
  if (!online) await step('A save started early still follows the roads', async () => {
    roadDelay = 3000;
    await page.evaluate(() => window.mapAnimator.loaded.then(() => true));
    await page.evaluate(() => window.mapAnimator.setTrip({ title: 'Early', stops: [{ id: 'a', name: 'Nashik', lat: 20, lng: 73.79 }, { id: 'b', name: 'Surat', lat: 21.17, lng: 72.83 }], legs: [{ from: 'a', to: 'b', vehicle: 'car' }] }));
    const points = () => page.evaluate(() => window.mapAnimator.film.legs[0].path.points.length);
    must(await points() > 20, 'The road was there too soon to test this');
    await page.click('#make');
    await until(async () => /Getting the map|%/.test(await page.locator('#dialog').innerText()), 'The save never got past the roads');
    must(await points() < 10, 'The film being saved does not follow the road');
    await page.keyboard.press('Escape');
    await until(() => page.evaluate(() => !document.getElementById('dialog').open), 'The save did not stop');
    roadDelay = 0;
  });
  await step('Stop a save, then save a video', async () => {
    await page.evaluate(() => window.mapAnimator.setTrip({ title: 'Check', stops: [{ id: 'a', name: 'Pune', lat: 18.52, lng: 73.86 }, { id: 'b', name: 'Mumbai', lat: 18.94, lng: 72.84 }], legs: [{ from: 'a', to: 'b', vehicle: 'car' }] }));
    await page.click('#make');
    await page.waitForTimeout(1500);
    await page.keyboard.press('Escape');
    await until(() => page.evaluate(() => !document.getElementById('bigplay').hidden || document.getElementById('dialog').open), 'The page is stuck after stopping a save');
    must(!(await page.locator('#dialog').evaluate(d => d.open)), 'A pop-up stayed open after stopping a save');
    await page.click('#make');
    const video = page.locator('#dialog video');
    await video.waitFor({ timeout: 150000 });
    const made = await video.evaluate(async v => {
      while (v.readyState < 1 && !v.error) await new Promise(r => setTimeout(r, 50));
      const heard = await fetch(v.src).then(r => r.arrayBuffer()).then(b => new OfflineAudioContext(1, 1, 48000).decodeAudioData(b)).then(a => a.getChannelData(0).some(x => Math.abs(x) > 0.05), () => false);
      return { heard, error: v.error?.message, seconds: v.duration, width: v.videoWidth, height: v.videoHeight, film: window.mapAnimator.film.duration };
    });
    must(!made.error, `The saved video does not open: ${made.error}`);
    must(made.heard, 'The saved video has no sound');
    must(Math.abs(made.seconds - made.film) < 0.5, `The video is ${made.seconds} s long, the film is ${made.film} s`);
    must(Math.abs(made.width / made.height - 540 / 960) < 0.01, `The video is ${made.width} x ${made.height}`);
  });
}

// Both at once, so the slow save doesn't hold up the rest.
const started = Date.now();
await Promise.all([editing(), order(), damaged(), dark(), quick ? null : saving()]);
await browser.close();
server?.close();
console.log(failed ? `\n${failed} failed. Please don’t push yet.` : `\nAll good, in ${Math.round((Date.now() - started) / 1000)} s.`);
process.exit(failed ? 1 : 0);
