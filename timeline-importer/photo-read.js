// Turns people's own photos into the same "history" that a Timeline file gives (see timeline-read.js),
// for everyone who has Timeline turned off. Only the hidden notes of a photo are read here: when and where
// it was taken. Everything stays on the device.
//
// Understood: JPEG and HEIC photos, zips of them, and Google Takeout zips of Google Photos, where place
// and time are in a small .json file next to each photo.
//
// Phones are careful with places. iPhones only pass them on when "Location" is turned on under "Options"
// in the photo list. Android takes them out of photos given to a website, but not out of a zip.

import { distanceKm } from './places.js';
import { listZip, openEntry, TimelineError } from './timeline-read.js';
import { markPrivate } from './timeline-privacy.js';
import { endDay, nameTrip, offsetAt, startDay } from './timeline-trip.js';

const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const HEAD = 256 * 1024; // the notes of a JPEG are in its first part

const good = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(Math.abs(lat) < 1e-4 && Math.abs(lng) < 1e-4);
const viewOf = async (blob, from, to) => new DataView(await blob.slice(from, to).arrayBuffer());
const text = (view, at, length) => {
  let s = '';
  for (let i = 0; i < length && at + i < view.byteLength; i++) s += String.fromCharCode(view.getUint8(at + i));
  return s;
};

// ---- One photo ---------------------------------------------------------------------------

/** Reads the notes (EXIF) that start at `base`. Broken numbers are skipped, never guessed. */
function readNotes(view, base) {
  const little = view.getUint16(base) === 0x4949;
  if (view.getUint16(base + 2, little) !== 42) return {};
  const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8];
  const table = (offset) => {
    const at = base + offset;
    const tags = new Map();
    if (!offset || at + 2 > view.byteLength) return tags;
    const n = view.getUint16(at, little);
    for (let i = 0; i < n && at + 14 + i * 12 <= view.byteLength; i++) {
      const e = at + 2 + i * 12;
      const type = view.getUint16(e + 2, little);
      const count = view.getUint32(e + 4, little);
      const size = (SIZE[type] || 1) * count;
      const from = size <= 4 ? e + 8 : base + view.getUint32(e + 8, little);
      if (from + size <= view.byteLength) tags.set(view.getUint16(e, little), { type, count, from });
    }
    return tags;
  };
  const words = (t) => (t?.type === 2 ? text(view, t.from, t.count).replace(/\0.*$/s, '').trim() : '');
  const number = (t) => (t?.type === 4 ? view.getUint32(t.from, little) : 0);
  const parts = (t) => (t?.type === 5 ? Array.from({ length: Math.min(3, t.count) }, (_, i) => view.getUint32(t.from + i * 8, little) / view.getUint32(t.from + i * 8 + 4, little)) : []);

  const main = table(view.getUint32(base + 4, little));
  const photo = table(number(main.get(0x8769)));
  const gps = table(number(main.get(0x8825)));
  const degrees = (value, side, minus) => {
    const [d, m = 0, s = 0] = parts(value);
    // Some cameras leave the seconds as 0 divided by 0.
    return (d + (m || 0) / 60 + (s || 0) / 3600) * (words(side).toUpperCase() === minus ? -1 : 1);
  };
  const lat = degrees(gps.get(2), gps.get(1), 'S');
  const lng = degrees(gps.get(4), gps.get(3), 'W');
  const found = good(lat, lng) ? { lat, lng } : {};

  const clock = /^(\d{4}):(\d\d):(\d\d)[ T](\d\d):(\d\d):(\d\d)/;
  const taken = clock.exec(words(photo.get(0x9003))) || clock.exec(words(photo.get(0x9004))) || clock.exec(words(main.get(0x0132)));
  const zone = /^([+-])(\d\d):?(\d\d)$/.exec(words(photo.get(0x9011)) || words(photo.get(0x9010)));
  const day = /^(\d{4}):(\d\d):(\d\d)$/.exec(words(gps.get(29)));
  if (taken) {
    const [, y, mo, d, h, mi, s] = taken.map(Number);
    const local = Date.UTC(y, mo - 1, d, h, mi, s);
    if (y > 1970) {
      found.local = local;
      if (zone) found.offset = (zone[1] === '-' ? -1 : 1) * (+zone[2] * 60 + +zone[3]);
    }
  } else if (day) {
    const [h = 12, mi = 0, s = 0] = parts(gps.get(7));
    found.time = Date.UTC(+day[1], day[2] - 1, +day[3], h || 0, mi || 0, s || 0);
  }
  return found;
}

async function readJpeg(blob) {
  let view = await viewOf(blob, 0, HEAD);
  for (let at = 2; at + 10 <= view.byteLength; ) {
    if (view.getUint8(at) !== 0xff) break;
    const mark = view.getUint8(at + 1);
    if (mark === 0xff) { at++; continue; } // filler
    if (mark === 0xda || mark === 0xd9) break; // the picture itself starts
    const size = view.getUint16(at + 2);
    if (mark === 0xe1 && text(view, at + 4, 6) === 'Exif\0\0') return readNotes(await viewOf(blob, at + 10, at + 2 + size), 0);
    at += 2 + size;
  }
  return {};
}

// A HEIC file is made of boxes. "meta" lists what is inside, and one of those things is the notes.
async function readHeic(blob) {
  const whole = (view, at, bytes) => (bytes === 8 ? Number(view.getBigUint64(at)) : bytes === 4 ? view.getUint32(at) : bytes === 2 ? view.getUint16(at) : 0);
  let meta = null;
  for (let at = 0, n = 0; at + 16 <= blob.size && n < 20; n++) {
    const head = await viewOf(blob, at, at + 16);
    let size = head.getUint32(0);
    if (size === 1) size = Number(head.getBigUint64(8));
    if (size === 0) size = blob.size - at;
    if (size < 8) return {};
    if (text(head, 4, 4) === 'meta') {
      if (size < 32 * 1024 * 1024) meta = await viewOf(blob, at + 12, at + size);
      break;
    }
    at += size;
  }
  if (!meta) return {};
  let id = null;
  let places = null;
  for (let at = 0; at + 8 <= meta.byteLength; ) {
    const size = meta.getUint32(at);
    const name = text(meta, at + 4, 4);
    if (size < 8) break;
    if (name === 'iloc') places = at + 8;
    if (name === 'iinf') {
      const end = Math.min(at + size, meta.byteLength);
      for (let p = at + 12 + (meta.getUint8(at + 8) ? 4 : 2); p + 20 <= end; ) {
        const long = meta.getUint8(p + 8) === 3; // the version decides how long the id is
        if (text(meta, p + (long ? 18 : 16), 4) === 'Exif') id = long ? meta.getUint32(p + 12) : meta.getUint16(p + 12);
        const next = meta.getUint32(p);
        if (next < 8) break;
        p += next;
      }
    }
    at += size;
  }
  if (id === null || places === null) return {};
  const version = meta.getUint8(places);
  const sizes = meta.getUint16(places + 4);
  const [offsetSize, lengthSize, baseSize, indexSize] = [sizes >> 12, (sizes >> 8) & 15, (sizes >> 4) & 15, version ? sizes & 15 : 0];
  const idSize = version < 2 ? 2 : 4;
  let p = places + 6;
  const count = whole(meta, p, idSize);
  p += idSize;
  for (let i = 0; i < count; i++) {
    const item = whole(meta, p, idSize);
    p += idSize;
    const inside = version ? meta.getUint16(p) & 15 : 0; // 0: a position in the file
    p += (version ? 2 : 0) + 2;
    const start = whole(meta, p, baseSize);
    p += baseSize;
    const pieces = meta.getUint16(p);
    p += 2;
    if (item === id) {
      if (inside) return {};
      const at = start + whole(meta, p + indexSize, offsetSize);
      const length = whole(meta, p + indexSize + offsetSize, lengthSize);
      const view = await viewOf(blob, at, at + Math.min(length, HEAD));
      return readNotes(view, 4 + view.getUint32(0));
    }
    p += pieces * (indexSize + offsetSize + lengthSize);
  }
  return {};
}

/** When and where one photo was taken, as far as the file says: { lat?, lng?, time? | local?, offset? }. */
export async function readPhoto(blob) {
  try {
    const head = await viewOf(blob, 0, 12);
    if (head.byteLength < 12) return {};
    if (head.getUint16(0) === 0xffd8) return await readJpeg(blob);
    if (text(head, 4, 4) === 'ftyp') return await readHeic(blob);
  } catch { /* cut off, or strange inside: like a photo that says nothing */ }
  return {};
}

// ---- Files and zips ----------------------------------------------------------------------

const PICTURE = /\.(jpe?g|heic|heif)$/i;

// Google Takeout writes "IMG_1.jpg.json", and since 2024 "IMG_1.jpg.supplemental-metadata.json", often cut short.
// The name of the photo is inside.
function readNote(json) {
  let d;
  try { d = JSON.parse(json); } catch { return null; }
  if (typeof d?.title !== 'string' || !d.photoTakenTime) return null;
  const spot = [d.geoData, d.geoDataExif].find((g) => good(g?.latitude, g?.longitude));
  const time = +d.photoTakenTime.timestamp * 1000;
  return { title: d.title, ...(spot && { lat: spot.latitude, lng: spot.longitude }), ...(time > 0 && { time }) };
}

async function* photosInZip(file) {
  // Macs add a small "._" twin to each file.
  const all = (await listZip(file)).filter((e) => e.size && !/(^|\/)(__MACOSX\/|\._)/.test(e.name));
  const pictures = all.filter((e) => PICTURE.test(e.name));
  const notes = new Map();
  const folder = (name) => name.slice(0, name.lastIndexOf('/') + 1);
  for (const e of all) {
    if (!/\.json$/i.test(e.name) || e.size > 100000) continue;
    const note = readNote(await openEntry(file, e).then((b) => b.text()).catch(() => ''));
    if (!note) continue;
    let name = folder(e.name) + note.title;
    while (notes.has(name)) name += ' '; // two photos with one name: only the first finds its picture
    notes.set(name, note);
  }
  const total = pictures.length;
  for (const e of pictures) {
    const { title: _, ...note } = notes.get(e.name) || {};
    notes.delete(e.name);
    let found = note;
    if (note.lat === undefined || note.time === undefined) {
      const part = await openEntry(file, e, /jpe?g$/i.test(e.name) ? HEAD : Infinity).catch(() => null);
      const own = part ? await readPhoto(part) : {};
      found = { ...own, ...note };
    }
    yield { found, total, open: () => openEntry(file, e) };
  }
  // Notes without their photo still say where someone was. It may be a video, or in the next zip of a big Takeout.
  for (const { title: _, ...found } of notes.values()) if (found.lat !== undefined) yield { found, total, open: null };
}

/**
 * Reads the chosen photos and zips.
 * @param {Iterable<File | Blob>} files
 * @param {(done: number, total: number) => void} onProgress
 * @returns {Promise<{ history, photos: { open }[], left: number }>} `left`: photos without a place or a date.
 *   Every visit has `shots`, the numbers of its photos in `photos`. open() gives the picture, or is null
 */
export async function readPhotos(files, onProgress = () => {}) {
  const list = [...files];
  const photos = [];
  let [done, places, dates, problem] = [0, 0, 0, null];
  const add = ({ found, open }) => {
    done++;
    const time = found.time ?? found.local;
    if (found.lat !== undefined) places++;
    if (time !== undefined) dates++;
    if (found.lat === undefined || time === undefined) return;
    // A photo often has the time on the clock there, without saying which time zone that is.
    const offset = found.offset ?? offsetAt({ lat: found.lat, lng: found.lng, start: time });
    photos.push({ lat: found.lat, lng: found.lng, offset, time: found.time ?? found.local - offset * MINUTE, open });
  };
  for (const file of list) {
    const head = await viewOf(file, 0, 4);
    if (head.byteLength === 4 && head.getUint32(0) === 0x504b0304) {
      try {
        let n = 0;
        for await (const p of photosInZip(file)) {
          add(p);
          if (++n % 10 === 0) onProgress(n, p.total);
        }
      } catch (e) {
        problem ??= e;
      }
    } else {
      add({ found: await readPhoto(file), open: async () => file });
      if (done % 10 === 0) onProgress(done, list.length);
    }
  }
  if (!photos.length) {
    if (!done && problem) throw problem;
    if (!done) throw new TimelineError('noPhotos', "We didn't find any photos in this zip.");
    throw new TimelineError(places ? 'noDate' : 'noPlace', places ? "These photos don't say when they were taken, so we can't put them in order." : "These photos don't say where they were taken.");
  }
  photos.sort((a, b) => a.time - b.time);
  return { history: historyOf(photos), photos: photos.map(({ open }) => ({ open })), left: done - photos.length };
}

// ---- From photos to visits ---------------------------------------------------------------

const midnight = (t, offset) => Math.floor((t + offset * MINUTE) / DAY) * DAY - offset * MINUTE;

function historyOf(photos) {
  const visits = [];
  photos.forEach((p, i) => {
    const last = visits.at(-1);
    if (last && distanceKm(last, p) < 0.2 && p.time - last.end < 5 * HOUR && midnight(p.time, p.offset) === midnight(last.end, last.offset)) {
      last.end = p.time;
      last.shots.push(i);
    } else visits.push({ lat: p.lat, lng: p.lng, start: p.time, end: p.time, offset: p.offset, name: null, kind: null, shots: [i] });
  });
  // One photo is one moment, but people were there a bit longer. Never into the next day, or towards the next place by much.
  const real = visits.map(({ start, end }) => ({ start, end }));
  visits.forEach((v, i) => {
    const pad = (gap) => Math.min(45 * MINUTE, gap / 4);
    v.start = Math.max(midnight(v.start, v.offset), v.start - pad(i ? real[i].start - real[i - 1].end : Infinity));
    v.end = Math.min(midnight(v.end, v.offset) + DAY - 1000, v.end + pad(i + 1 < real.length ? real[i + 1].start - real[i].end : Infinity));
  });
  // Photos don't say how someone travelled. Far away soon after means a plane, and the rest is guessed in trip.js.
  const moves = [];
  for (let i = 1; i < visits.length; i++) {
    const km = distanceKm(visits[i - 1], visits[i]);
    const hours = (real[i].start - real[i - 1].end) / HOUR;
    if (km > 700 || (km > 300 && km / hours > 80)) moves.push({ start: visits[i - 1].end, end: visits[i].start, vehicle: 'plane', meters: km * 1000, from: visits[i - 1], to: visits[i] });
  }
  const home = findHome(visits);
  if (home) for (const v of visits) if (distanceKm(v, home) < 1) v.kind = 'home';
  markPrivate(visits, home ? [home] : []);
  return { formats: ['photos'], visits, moves, home };
}

// Someone who gives us their whole photo library has pictures from home in it too. Home is the area with
// photos in the most weeks, and there the spot with photos on the most days. Holiday photos alone have none.
function findHome(visits) {
  const areas = new Map();
  for (const v of visits) {
    const key = `${Math.round(v.lat * 5)},${Math.round(v.lng * 5)}`;
    if (!areas.has(key)) areas.set(key, { weeks: new Set(), visits: [] });
    const a = areas.get(key);
    a.weeks.add(Math.floor(v.start / (7 * DAY)));
    a.visits.push(v);
  }
  const [area] = [...areas.values()].sort((a, b) => b.weeks.size - a.weeks.size);
  if (!area || area.weeks.size < 4) return null;
  const spots = [];
  for (const v of area.visits) {
    let spot = spots.find((s) => distanceKm(s, v) < 0.3);
    if (!spot) spots.push((spot = { lat: v.lat, lng: v.lng, kind: 'home', days: new Set() }));
    spot.days.add(startDay(v));
  }
  const { lat, lng } = spots.sort((a, b) => b.days.size - a.days.size)[0];
  return { lat, lng, kind: 'home' };
}

/**
 * The trips in a history made of photos, newest first. Four days without a photo end a trip, and so does being home.
 * @returns {{ name, from, to, days }[]}
 */
export function suggestPhotoTrips(history, places) {
  const { home, visits } = history;
  const isAway = (v) => !home || distanceKm(v, home) > 60;
  const all = visits.some(isAway) ? isAway : () => true; // only photos from around home: a day out is a trip too
  const runs = [];
  let run = null;
  for (const v of visits) {
    if (!all(v)) run = null;
    else if (run && v.start - run.at(-1).end < 4 * DAY) run.push(v);
    else runs.push((run = [v]));
  }
  const trips = runs.map((r) => {
    const [from, to] = [startDay(r[0]), endDay(r.at(-1))];
    return { name: nameTrip(r, places, home || r[0]), from, to, days: Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1 };
  });
  return trips.reverse();
}
