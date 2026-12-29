// Reads Google Maps Timeline exports into one simple shape. Everything stays on the device.
//
// Formats understood:
//   android  Timeline.json          { semanticSegments: [...] }           Android phone export
//   iphone   location-history.json  [ { visit | activity | timelinePath } ]  iPhone export
//   takeout  2023_MAY.json          { timelineObjects: [...] }            older Google Takeout
//   records  Records.json           { locations: [...] }                  older Google Takeout, raw points
//   A Takeout .zip holding any of these also works.
//
// Result ("history"):
//   { formats, visits: [Visit], moves: [Move] }
//   Visit { lat, lng, start, end, offset, name, kind, at?, hide? }   start/end: ms since 1970,
//         offset: minutes from UTC or null, kind: 'home' | 'work' | null,
//         at: one position for all visits to a place without a name,
//         hide: set when the exact place must not be shown (see timeline-privacy.js)
//   Move  { start, end, vehicle, meters, from, to }      vehicle: null when unknown

import { distanceKm } from './places.js';
import { markPrivate } from './timeline-privacy.js';

/** An error whose message can be shown to the user as it is. */
export class TimelineError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'TimelineError';
    this.code = code;
  }
}

const MESSAGES = {
  empty: 'This file is empty. Please export your Timeline again and choose the new file.',
  broken: 'This file looks cut off or damaged. Please export your Timeline again and choose the new file.',
  notJson: "This isn't a Timeline file. Look for a file called Timeline.json or location-history.json.",
  unknown: "We can't find a Timeline in this file. Look for a file called Timeline.json or location-history.json.",
  settings: "This file only has settings in it, not your travels. Look for a file called Timeline.json or location-history.json.",
  savedPlaces: 'This is your list of saved places, not your travels. Look for a file called Timeline.json or location-history.json.',
  noTravel: 'This Timeline file has no places in it. Timeline may have been turned off. You can add your places yourself instead.',
  tooBig: 'This file is too big for the browser to open. Try exporting your Timeline from your phone instead.',
  badZip: "We can't open this zip file. Please unzip it first, then choose the Timeline file inside.",
};
const fail = (code) => new TimelineError(code, MESSAGES[code]);

const MB = 1024 * 1024;
const MAX_TEXT = 480 * MB; // browsers can't hold a longer piece of text

/** Google's activity names, mapped to our vehicles. */
const ACTIVITIES = {
  car: 'IN_PASSENGER_VEHICLE IN_CAR IN_TAXI IN_VEHICLE IN_ROAD_VEHICLE IN_FOUR_WHEELER_VEHICLE DRIVE DRIVING',
  bike: 'MOTORCYCLING IN_TWO_WHEELER_VEHICLE MOTORCYCLE',
  bicycle: 'CYCLING ON_BICYCLE CYCLE',
  auto: 'IN_AUTO_RICKSHAW AUTO_RICKSHAW',
  bus: 'IN_BUS BUS',
  train: 'IN_TRAIN IN_SUBWAY IN_TRAM IN_RAIL_VEHICLE IN_FUNICULAR IN_CABLECAR IN_GONDOLA_LIFT TRAIN SUBWAY TRAM',
  plane: 'FLYING IN_FLIGHT',
  boat: 'IN_FERRY BOATING SAILING KAYAKING ROWING FERRY',
  walk: 'WALKING ON_FOOT RUNNING HIKING WALKING_NORDIC IN_WHEELCHAIR WALK',
};
const VEHICLE_OF = {};
for (const [vehicle, names] of Object.entries(ACTIVITIES)) for (const n of names.split(' ')) VEHICLE_OF[n] = vehicle;
// iPhone files write "in passenger vehicle" where Android writes "IN_PASSENGER_VEHICLE".
const vehicleOf = (type) => VEHICLE_OF[String(type || '').trim().toUpperCase().replace(/[\s-]+/g, '_')] || null;

function kindOf(type) {
  const t = String(type || '').toUpperCase();
  return /HOME/.test(t) ? 'home' : /WORK/.test(t) ? 'work' : null;
}

/** Reads a position in any of the ways Google has written it. */
export function readPoint(v) {
  if (!v) return null;
  let lat;
  let lng;
  if (typeof v === 'string') {
    // "12.97°, 77.59°" or "geo:12.97,77.59"
    const m = v.match(/(-?\d+(?:\.\d+)?)\s*°?\s*,\s*(-?\d+(?:\.\d+)?)/);
    if (!m) return null;
    [lat, lng] = [+m[1], +m[2]];
  } else if (typeof v === 'object') {
    if (v.latLng) return readPoint(v.latLng);
    lat = v.latitudeE7 ?? v.latE7;
    lng = v.longitudeE7 ?? v.lngE7;
    if (lat == null || lng == null) return null;
    // Some old files have numbers that wrapped around.
    if (lat > 900000000) lat -= 4294967296;
    if (lng > 1800000000) lng -= 4294967296;
    lat /= 1e7;
    lng /= 1e7;
  }
  const good = Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
  return good ? { lat, lng } : null;
}

const time = (v) => {
  const t = typeof v === 'number' ? v : /^\d{10,}$/.test(v || '') ? +v : Date.parse(v);
  return t > 0 && t < 4e12 ? t : null; // 1970 to 2096
};
const listOf = (v) => (Array.isArray(v) ? v : []);

function offsetOf(text, minutes) {
  if (Number.isFinite(minutes)) return minutes;
  const m = /([+-])(\d\d):?(\d\d)$/.exec(typeof text === 'string' ? text : '');
  return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) : null;
}

// Takeout calls a house by its street address. That must never end up in a video, so only the
// names of real places are kept: "Cubbon Park", but not "221B Rose Villa".
function nameOf(name, address) {
  name = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : '';
  if (!name || name.length > 80 || !/\p{L}/u.test(name)) return null;
  const start = String(address || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const isAddress =
    start.startsWith(name.toLowerCase()) ||
    /^(?:(?:flat|plot|door|house|villa|apartment|apt|unit|room|h|d)\b[\s.]*)?(?:no\b[\s.:]*)?#?\d+[\p{L}\d]{0,2}(?:[\s,/-]|$)/iu.test(name) || // "Flat 12, Rose Villa"
    /\p{L}[\s,]+\d+\s?\p{L}?$/u.test(name); // "Hauptstrasse 5"
  return isAddress ? null : name;
}

// ---- The formats -------------------------------------------------------------------------

function readPhone(items, frequentPlaces, out) {
  for (const p of listOf(frequentPlaces)) {
    const point = readPoint(p?.placeLocation);
    const kind = kindOf(p?.label);
    if (point && kind) out.known.push({ ...point, kind });
  }
  for (const s of items) {
    if (!s || typeof s !== 'object') continue;
    const start = time(s.startTime);
    if (start == null) continue;
    const end = Math.max(start, time(s.endTime) ?? start);
    if (s.visit) {
      // Level 1 is a shop inside a mall, or similar. The mall itself is enough.
      if (+s.visit.hierarchyLevel > 0) continue;
      const best = s.visit.topCandidate || {};
      const point = readPoint(best.placeLocation);
      if (point) {
        out.visits.push({
          ...point, start, end,
          offset: offsetOf(s.startTime, s.startTimeTimezoneUtcOffsetMinutes),
          name: nameOf(best.name),
          kind: kindOf(best.semanticType),
        });
      }
    } else if (s.activity) {
      out.moves.push({
        start, end,
        vehicle: vehicleOf(s.activity.topCandidate?.type),
        meters: +s.activity.distanceMeters || 0,
        from: readPoint(s.activity.start),
        to: readPoint(s.activity.end),
      });
    } else if (Array.isArray(s.timelinePath)) {
      for (const p of s.timelinePath) {
        const point = readPoint(p?.point);
        const t = p?.time ? time(p.time) : start + (+p?.durationMinutesOffsetFromStartTime || 0) * 60000;
        if (point && t != null) out.points.push({ ...point, t, offset: offsetOf(p.time || s.startTime) });
      }
    }
  }
}

function readRawSignals(items, out) {
  for (const s of listOf(items)) {
    const p = s?.position;
    const point = p && readPoint(p.LatLng || p.latLng);
    const t = p && time(p.timestamp);
    if (point && t != null) out.points.push({ ...point, t, offset: offsetOf(p.timestamp) });
  }
}

function readTakeout(items, out) {
  for (const o of items) {
    const v = o?.placeVisit;
    const a = o?.activitySegment;
    const d = (v || a)?.duration || {};
    const start = time(d.startTimestamp ?? d.startTimestampMs);
    if (start == null) continue;
    const end = Math.max(start, time(d.endTimestamp ?? d.endTimestampMs) ?? start);
    if (v) {
      const loc = readPoint(v.location) ? v.location : listOf(v.otherCandidateLocations).find(readPoint);
      const point = readPoint(loc);
      if (point) {
        out.visits.push({ ...point, start, end, offset: null, name: nameOf(loc.name, loc.address), kind: kindOf(loc.semanticType) });
      }
    } else {
      out.moves.push({
        start, end,
        vehicle: vehicleOf(a.activityType) || vehicleOf(a.waypointPath?.travelMode),
        meters: +(a.distance ?? a.waypointPath?.distanceMeters) || 0,
        from: readPoint(a.startLocation),
        to: readPoint(a.endLocation),
      });
    }
  }
}

function readRecords(items, out) {
  for (const r of items) {
    const point = readPoint(r);
    const t = time(r?.timestamp ?? r?.timestampMs);
    if (point && t != null && !(r.accuracy > 1000)) out.points.push({ ...point, t, offset: null });
  }
}

/** Adds one parsed JSON file to `out`. Returns the format name, or throws a TimelineError. */
function readJson(data, out) {
  if (Array.isArray(data)) {
    if (!data.length) throw fail('noTravel');
    if (data.some((d) => d && (d.visit || d.activity || d.timelinePath))) {
      readPhone(data, null, out);
      return 'iphone';
    }
    throw fail('unknown');
  }
  if (!data || typeof data !== 'object') throw fail('unknown');
  if (Array.isArray(data.semanticSegments) || Array.isArray(data.rawSignals)) {
    readPhone(data.semanticSegments || [], data.userLocationProfile?.frequentPlaces, out);
    readRawSignals(data.rawSignals, out);
    return 'android';
  }
  if (Array.isArray(data.timelineObjects)) {
    readTakeout(data.timelineObjects, out);
    return 'takeout';
  }
  if (Array.isArray(data.locations)) {
    readRecords(data.locations, out);
    return 'records';
  }
  if (data.type === 'FeatureCollection') {
    const isSaved = data.features?.some((f) => /google/i.test(f?.properties?.google_maps_url || f?.properties?.['Google Maps URL'] || ''));
    throw fail(isSaved ? 'savedPlaces' : 'unknown');
  }
  if (data.deviceSettings || data.timelineEdits || data.createdTime) throw fail('settings');
  throw fail('unknown');
}

// ---- Tidying up --------------------------------------------------------------------------

// Raw points have no visits, so find them: staying within 200 m for 10 minutes or more.
function visitsFromPoints(points) {
  const visits = [];
  let group = null;
  const close = () => {
    if (group && group.end - group.start >= 10 * 60000) {
      visits.push({ lat: group.lat, lng: group.lng, start: group.start, end: group.end, offset: group.offset, name: null, kind: null });
    }
  };
  for (const p of points) {
    if (group && distanceKm(group, p) < 0.2) {
      group.n++;
      group.lat += (p.lat - group.lat) / group.n;
      const east = ((p.lng - group.lng + 540) % 360) - 180; // the short way, also across the date line
      group.lng = ((group.lng + east / group.n + 540) % 360) - 180;
      group.end = p.t;
    } else {
      close();
      group = { lat: p.lat, lng: p.lng, start: p.t, end: p.t, offset: p.offset, n: 1 };
    }
  }
  close();
  return visits;
}

// With no visits and no points, the ends of each journey are the places.
function visitsFromMoves(moves) {
  const visits = [];
  moves.forEach((m, i) => {
    const next = moves[i + 1];
    const base = { offset: null, name: null, kind: null };
    if (i === 0 && m.from) visits.push({ ...m.from, start: m.start, end: m.start, ...base });
    if (m.to) visits.push({ ...m.to, start: m.end, end: Math.max(m.end, next ? next.start : m.end), ...base });
  });
  return visits;
}

const DAY = 24 * 3600000;
const byStart = (a, b) => a.start - b.start;
function unique(list) {
  const seen = new Set();
  return list.filter((x) => {
    const at = x.from || x.to || x;
    const key = `${x.start}|${x.end}|${at.lat?.toFixed(3)}|${at.lng?.toFixed(3)}`;
    return !seen.has(key) && seen.add(key);
  });
}

function finish(out, formats) {
  const moves = unique(out.moves.sort(byStart));
  let visits = unique(out.visits.sort(byStart));
  // Before the visits may be replaced below: these labels say which places are private.
  const known = [...out.known, ...visits.filter((v) => v.kind)].map(({ lat, lng, kind }) => ({ lat, lng, kind }));
  const found = visitsFromPoints(out.points.sort((a, b) => a.t - b.t));
  if (visits.length < 2) {
    if (found.length > visits.length) visits = found;
    if (visits.length < 2 && moves.length) visits = visitsFromMoves(moves);
  } else if (found.length) {
    // Raw points say less than visits, so only use them for the days that have no visits.
    const busy = new Set();
    for (const v of visits) for (let d = Math.floor(v.start / DAY) - 1; d <= Math.floor(v.end / DAY) + 1; d++) busy.add(d);
    const extra = found.filter((v) => !busy.has(Math.floor(v.start / DAY)) && !busy.has(Math.floor(v.end / DAY)));
    if (extra.length) visits = [...visits, ...extra].sort(byStart);
  }
  if (!visits.length) throw fail('noTravel');
  // Years of visits to one home are one place.
  const labels = [];
  for (const k of known) if (!labels.some((l) => l.kind === k.kind && distanceKm(l, k) < 0.1)) labels.push(k);
  // A visit right next to home is home too, even when Google did not say so.
  for (const v of visits) if (!v.kind) v.kind = labels.find((l) => distanceKm(l, v) < 0.2)?.kind || null;
  markPrivate(visits, labels);
  return { formats: [...new Set(formats)], visits, moves };
}

// ---- Files and zips ----------------------------------------------------------------------

function parseText(text) {
  const t = text.replace(/^\uFEFF/, '').trim();
  if (!t) throw fail('empty');
  if (t[0] !== '{' && t[0] !== '[') throw fail('notJson');
  try {
    return JSON.parse(t);
  } catch {
    throw fail('broken');
  }
}

/** What is in a zip: { name, method, packed, size, at }[]. */
export async function listZip(file) {
  const tailAt = Math.max(0, file.size - 65557);
  const tail = new DataView(await file.slice(tailAt).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw fail('badZip');
  const size = tail.getUint32(end + 12, true);
  const at = tail.getUint32(end + 16, true);
  if (at === 0xffffffff || at + size > file.size) throw fail('badZip');
  const dir = new DataView(await file.slice(at, at + size).arrayBuffer());
  const entries = [];
  for (let p = 0; p + 46 <= dir.byteLength && dir.getUint32(p, true) === 0x02014b50; ) {
    const nameLength = dir.getUint16(p + 28, true);
    if (p + 46 + nameLength > dir.byteLength) throw fail('badZip');
    entries.push({
      name: new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nameLength)),
      method: dir.getUint16(p + 10, true),
      packed: dir.getUint32(p + 20, true),
      size: dir.getUint32(p + 24, true),
      at: dir.getUint32(p + 42, true),
    });
    p += 46 + nameLength + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  return entries;
}

/** One file out of a zip, or only its first `most` bytes. */
export async function openEntry(file, entry, most = Infinity) {
  const head = new DataView(await file.slice(entry.at, entry.at + 30).arrayBuffer());
  if (head.byteLength < 30) throw fail('badZip');
  const from = entry.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const body = file.slice(from, from + entry.packed);
  if (entry.method === 0) return most < body.size ? body.slice(0, most) : body;
  if (entry.method !== 8) throw fail('badZip');
  try {
    const open = body.stream().pipeThrough(new DecompressionStream('deflate-raw'));
    if (most >= entry.size) return await new Response(open).blob();
    const parts = [];
    let size = 0;
    for (const reader = open.getReader(); size < most; ) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      size += value.length;
      if (size >= most) await reader.cancel();
    }
    return new Blob(parts);
  } catch {
    throw fail('badZip');
  }
}

async function unzip(file, entry) {
  if (entry.size > MAX_TEXT) throw fail('tooBig');
  return (await openEntry(file, entry)).text();
}

/** Gives the text of each useful file, or the error it had. `isEmpty` says if nothing was found so far. */
async function* textsIn(file, isEmpty) {
  const start = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (start[0] !== 0x50 || start[1] !== 0x4b) {
    if (file.size > MAX_TEXT) throw fail('tooBig');
    yield { text: await file.text() };
    return;
  }
  const json = (await listZip(file)).filter((e) => /\.json$/i.test(e.name) && e.size > 2);
  const isRaw = (e) => /(^|\/)Records\.json$/i.test(e.name) || e.size > 100 * MB;
  const monthly = json.filter((e) => /(^|\/)\d{4}_\p{L}+\.json$/iu.test(e.name));
  const phone = json.filter((e) => /timeline\.json$|location-history\.json$/i.test(e.name));
  // The monthly files say much more than the raw points, so use those when they are there.
  const wanted = monthly.length || phone.length ? [...monthly, ...phone] : json.some(isRaw) ? json.filter(isRaw) : json.slice(0, 200);
  if (!wanted.length) throw fail('unknown');
  const read = (e) => unzip(file, e).then((text) => ({ text }), (error) => ({ error }));
  for (const e of wanted) yield await read(e);
  if (isEmpty()) for (const e of json) if (isRaw(e) && !wanted.includes(e)) yield await read(e);
}

/**
 * Reads one or more chosen files.
 * @param {File | Blob | Iterable<File | Blob>} files
 * @returns {Promise<History>} rejects with a TimelineError when nothing useful is found
 */
export async function readTimeline(files) {
  const out = { visits: [], moves: [], points: [], known: [] };
  const formats = [];
  let problem = null;
  for (const file of files instanceof Blob ? [files] : files) {
    try {
      const had = out.visits.length + out.moves.length;
      for await (const { text, error } of textsIn(file, () => out.visits.length + out.moves.length === had)) {
        try {
          if (error) throw error;
          formats.push(readJson(parseText(text), out));
        } catch (e) {
          problem ??= e; // one bad file among good ones is fine
        }
      }
    } catch (e) {
      problem ??= e;
    }
  }
  if (!formats.length) {
    throw problem instanceof TimelineError ? problem : problem instanceof RangeError ? fail('tooBig') : fail(problem ? 'broken' : 'empty');
  }
  return finish(out, formats);
}
