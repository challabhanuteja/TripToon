// People's own photos: made small, kept in this browser, and drawn as little cards.
// A stop only holds the ids of its photos. The pictures themselves never leave the device.
import { clamp, lerp, smooth } from './geo.js';

export const MOST = 3;                          // photos for one place
const SIDE = 1000;                              // longest side of a kept photo, enough for a 1080p video
const DECODED = 8;                              // how many opened pictures stay in memory

// ---------- keeping them ----------
const memory = new Map();                       // when the browser can't store files, they last until the page closes
let opening = null;
const database = () => (opening ??= new Promise((done, fail) => {
  const ask = indexedDB.open('triptoon', 1);
  ask.onupgradeneeded = () => ask.result.createObjectStore('photos');
  ask.onsuccess = () => done(ask.result);
  ask.onerror = ask.onblocked = () => fail(ask.error || new Error('blocked'));
}));
async function store(mode, job) {
  const db = await database();
  return new Promise((done, fail) => {
    const deal = db.transaction('photos', mode), ask = job(deal.objectStore('photos'));
    deal.oncomplete = () => done(ask.result);
    deal.onerror = deal.onabort = () => fail(deal.error);
  });
}
// Kept as plain bytes, because Safari can't keep files in a private window.
const read = async id => memory.get(id) || store('readonly', s => s.get(id)).then(b => b && new Blob([b], { type: 'image/jpeg' })).catch(() => null);
/** Throws away photos that no place uses any more. */
export async function tidyPhotos(used) {
  try { for (const id of await store('readonly', s => s.getAllKeys())) if (!used.has(id)) await store('readwrite', s => s.delete(id)); } catch { /* nothing kept */ }
}

// ---------- reading a file ----------
// iPhone photos (HEIC) open by themselves only in Safari. Other browsers get a decoder, fetched when it is needed.
// It works in the background, so the page doesn't freeze, and its memory is free again afterwards.
const heicWorker = `onmessage = async ({ data: { url, file, side } }) => {
  try {
    const lib = (await import(url)).default(), all = new lib.HeifDecoder().decode(new Uint8Array(file)), image = all.find(i => i.is_primary?.()) || all[0];
    const w = image.get_width(), h = image.get_height(), full = new Uint8ClampedArray(w * h * 4);
    await new Promise((done, fail) => image.display({ data: full, width: w, height: h }, r => (r ? done() : fail(new Error('heic')))));
    const n = Math.max(1, Math.floor(Math.max(w, h) / side)), W = Math.floor(w / n), H = Math.floor(h / n), data = n > 1 ? new Uint8ClampedArray(W * H * 4) : full;
    if (n > 1) for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0;
      for (let j = 0; j < n; j++) for (let i = 0, p = ((y * n + j) * w + x * n) * 4; i < n; i++, p += 4) { r += full[p]; g += full[p + 1]; b += full[p + 2]; }
      data[o++] = r / n / n; data[o++] = g / n / n; data[o++] = b / n / n; data[o++] = 255;
    }
    postMessage({ data, W, H }, [data.buffer]);
  } catch (e) { postMessage({ error: String(e) }); }
};`;
async function openHeic(blob) {
  const file = await blob.arrayBuffer();
  // iPhones use richer colours than most screens. Without this, they come out a little dull.
  const rich = /D\0?i\0?s\0?p\0?l\0?a\0?y\0? \0?P\0?3/.test(new TextDecoder('latin1').decode(file.slice(0, 20000)));
  const url = URL.createObjectURL(new Blob([heicWorker], { type: 'text/javascript' })), worker = new Worker(url, { type: 'module' });
  try {
    const { data, W, H, error } = await new Promise((done, fail) => {
      worker.onmessage = e => done(e.data); worker.onerror = () => fail(new Error('heic'));
      worker.postMessage({ url: new URL('../vendor/libheif.mjs', import.meta.url).href, file, side: SIDE }, [file]);
    });
    if (error) throw new Error(error);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    c.getContext('2d').putImageData(new ImageData(data, W, H, rich ? { colorSpace: 'display-p3' } : {}), 0, 0);
    return c;
  } finally { worker.terminate(); URL.revokeObjectURL(url); }
}
async function openWithImage(file) {
  const url = URL.createObjectURL(file), img = new Image();
  try { img.src = url; await img.decode(); return img; } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
const isHeic = async file => /^ftyp(hei|hev|mif1|msf1)/.test(new TextDecoder('latin1').decode(await file.slice(4, 12).arrayBuffer()));

let count = 0;
/** Reads a photo of any size, turned the right way up, and keeps a small copy. Gives back its id. */
export async function addPhoto(file) {
  // The small copy is a new picture, so hidden details such as where it was taken are not in it.
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' })
    .catch(() => openWithImage(file))
    .catch(async e => { if (await isHeic(file)) return openHeic(file); throw e; });
  const w = picture.naturalWidth || picture.width, h = picture.naturalHeight || picture.height, k = Math.min(1, SIDE / Math.max(w, h));
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);       // behind see-through pictures
  g.imageSmoothingQuality = 'high'; g.drawImage(picture, 0, 0, c.width, c.height);
  picture.close?.();
  const blob = await new Promise(r => { c.toBlob(r, 'image/jpeg', 0.86); });
  c.width = 0;                                  // iPhones are slow to give this memory back by themselves
  if (!blob) throw new Error('This picture could not be made smaller');
  const id = `p${Date.now().toString(36)}${(count++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const bytes = await blob.arrayBuffer();
  await store('readwrite', s => s.put(bytes, id)).catch(() => memory.set(id, blob));
  return id;
}

// ---------- showing them ----------
const urls = new Map();
/** An address for an <img>. Empty when the photo is gone. */
export function photoUrl(id) {
  if (!urls.has(id)) urls.set(id, read(id).then(b => (b ? URL.createObjectURL(b) : '')));
  return urls.get(id);
}
const open = new Map();                         // id: { picture, ready }, the last used at the end
/** Opens the pictures a film shows at this moment, and soon after it. Resolves when the ones for right now are there. */
export function photosReady(film, t) {
  const now = [];
  for (const { id, from, to } of film.album || []) {
    if (t < from - 2 || t > to) continue;
    let p = open.get(id);
    if (p) open.delete(id);
    else { p = { picture: null, done: false }; p.ready = read(id).then(b => b && createImageBitmap(b)).then(b => { p.picture = b || null; }).catch(() => {}).then(() => { p.done = true; }); }
    open.set(id, p);
    if (t >= from - 0.05 && !p.done) now.push(p.ready);
  }
  for (const [id, p] of open) { if (open.size <= DECODED) break; p.ready.then(() => p.picture?.close()); open.delete(id); }
  return now.length ? Promise.all(now) : null;
}

const pop = t => { t = clamp(t, 0, 1); return t === 0 ? 0 : 1 + 2.1 * (t - 1) ** 3 + 1.1 * (t - 1) ** 2; };
const TILT = [-3, 2.5, -1.5];
let cards = new Map();                          // finished cards at their final size, so each frame only has to place them
function card(id, [w, h], edge, ratio) {
  const picture = open.get(id)?.picture;
  if (!picture) return null;
  const key = `${id} ${Math.round(w * ratio)} ${Math.round(h * ratio)}`;
  if (cards.has(key)) return cards.get(key);
  // Very long or very wide pictures lose a bit at the ends, so they don't become a thin strip.
  const shape = clamp(picture.width / picture.height, 0.7, 1.6), k = Math.min((w - edge * 2) / shape, h - edge * 2), iw = k * shape, ih = k;
  const cut = Math.max(iw / picture.width, ih / picture.height), sw = iw / cut, sh = ih / cut, pad = edge * 1.6;
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = Math.ceil((iw + (edge + pad) * 2) * ratio); c.height = Math.ceil((ih + (edge + pad) * 2) * ratio);
  g.scale(ratio, ratio); g.translate(pad, pad); g.imageSmoothingQuality = 'high';
  g.save(); g.shadowColor = 'rgba(12,37,48,.35)'; g.shadowBlur = edge * 1.2 * ratio; g.shadowOffsetY = edge * 0.4 * ratio;
  g.fillStyle = '#fff'; g.beginPath(); g.roundRect(0, 0, iw + edge * 2, ih + edge * 2, edge * 1.7); g.fill(); g.restore();
  g.beginPath(); g.roundRect(edge, edge, iw, ih, edge); g.clip();
  g.drawImage(picture, (picture.width - sw) / 2, (picture.height - sh) / 2, sw, sh, edge, edge, iw, ih);
  const made = { c, w: c.width / ratio, h: c.height / ratio };
  if (cards.size > 12) cards = new Map([...cards].slice(-6));
  cards.set(key, made);
  return made;
}
/**
 * Draws photos on top of each other in a box, each one jumping out of its place.
 * photos: [{ id, age, left }] in seconds. box: [x, y, w, h] with x and y in the middle. from: the place on the screen.
 */
export function drawPhotos(stage, photos, box, from, k, { edge = 9, tilt = true } = {}) {
  const c = stage.ctx;
  photos.forEach(({ id, age, left }, i) => {
    const show = pop(age / 0.45) * smooth(left / 0.28);
    if (show <= 0.01) return;
    const made = card(id, [box[2], box[3]], edge * k, stage.ratio);
    if (!made) return;
    const fly = Math.min(1, smooth(age / 0.25)) * smooth(left / 0.28), x = lerp(from?.[0] ?? box[0], box[0], fly), y = lerp(from?.[1] ?? box[1], box[1], fly);
    c.save(); c.globalAlpha = clamp(show * 2, 0, 1); c.translate(x, y); if (tilt) c.rotate(TILT[i % 3] * Math.PI / 180); c.scale(show, show);
    c.drawImage(made.c, -made.w / 2, -made.h / 2, made.w, made.h);
    c.restore();
  });
}
/** The photos that show at this moment. */
export const showing = (album, t) => album.filter(p => t >= p.from && t < p.to).map(p => ({ ...p, age: t - p.from, left: p.to - t }));
