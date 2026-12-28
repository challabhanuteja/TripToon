// Saves the film as an MP4, one frame at a time, right in the browser.
// First it fetches the whole map for the trip, then it draws. If this computer is too slow
// to finish in time, it starts over with a smaller picture instead of making people wait.
import { photosReady } from './photos.js';
import { soundtrack } from './sound.js';
import { counts, waiting } from './tiles.js';

const LEVELS = [
  { side: 1080, fps: 30, cost: 1 },
  { side: 720, fps: 30, cost: 0.5 },
  { side: 720, fps: 24, cost: 0.4 },
  { side: 540, fps: 24, cost: 0.24 },
  { side: 540, fps: 15, cost: 0.3, map: 0.7 },     // cost: small pictures hardly save time there. Only for computers without a working graphics card
];
// What people can pick themselves. These never change size on their own.
export const QUALITIES = { 540: { side: 540, fps: 30, cost: 0.28 }, 720: LEVELS[1], 1080: LEVELS[0] };
const GOAL = 80;                 // seconds for the whole save
const LIMIT = 108;               // the slowest computers may use this much
const MAP_WAIT = 25;             // of which at most this long fetching the map
const LATE = 10;                 // and at most this long waiting for late pieces while drawing, for every minute of film
const BIGGEST = 1.2e9;           // bits in the picture of one video, so a long one still fits in a phone's memory and in a chat

export const TOO_LONG = 120;       // seconds; past this, people are warned

// How long a save would take, from how fast this computer drew the last one (see `speed` below).
// Auto may go down to its quickest level.
export const guess = (film, quality, speed) => { const { fps, cost } = QUALITIES[quality] || LEVELS.at(-1); return 10 + film.duration * fps * cost * speed; };

export const canSave = () => 'VideoEncoder' in window;
// Some browsers have the encoder but can't make any video with it.
export async function canEncode() {
  if (!canSave()) return false;
  for (const codec of ['avc1.640028', 'avc1.420028', 'hev1.1.6.L120.90', 'vp09.00.40.08', 'av01.0.08M.08']) {
    const answer = await VideoEncoder.isConfigSupported({ codec, width: 1080, height: 1920, bitrate: 9e6 }).catch(() => null);
    if (answer?.supported) return true;
  }
  return false;
}
const now = () => performance.now() / 1000;
// Lets the page breathe. Unlike setTimeout, this keeps its pace when the tab is in the background.
const breathe = () => new Promise(r => { const m = new MessageChannel(); m.port1.onmessage = () => { m.port1.close(); r(); }; m.port2.postMessage(0); });

// Runs through the film with a tiny picture, so the map asks for every piece it will need.
async function fetchMap(stage, film, { onProgress, signal }) {
  const end = now() + MAP_WAIT, before = counts().finished, old = waiting(), first = counts().wanted;
  stage.map.setPixelRatio(0.1);
  try {
    let was = null;
    for (let t = 0; t < film.duration && now() < end; t += 0.2) {
      signal?.throwIfAborted();
      // Looks again only once the camera has moved a good bit, which saves a lot in a long film.
      const { cam } = film.at(t);
      if (was && Math.abs(cam.zoom - was.zoom) < 0.3 && Math.hypot(cam.x - was.x, cam.y - was.y) * 512 * 2 ** cam.zoom < film.size[0] / 5) continue;
      was = cam;
      stage.aim(cam);
      await breathe();
    }
    while (waiting() && now() < end) {
      signal?.throwIfAborted();
      const c = counts();
      onProgress?.({ step: 'map', part: Math.min(1, (c.finished - before) / Math.max(1, c.wanted - first + old)) });
      await new Promise(r => setTimeout(r, 100));
    }
  } finally { stage.map.setPixelRatio(stage.ratio); }
}

// Collects the finished video piece by piece. Only the start stays in memory, because it is filled in last.
// The browser may keep the rest on disk, so a long video doesn't need all of a phone's memory.
function collector() {
  const HEAD = 4 << 20, head = new Uint8Array(HEAD), rest = [];
  let end = 0;
  const target = new WritableStream({
    write({ data, position }) {
      if (position < HEAD) { head.set(data.subarray(0, HEAD - position), position); }
      const later = data.subarray(Math.max(0, HEAD - position));
      if (later.length) {
        if (Math.max(position, HEAD) !== Math.max(end, HEAD)) throw new Error('The video was written out of order');
        rest.push(new Blob([later]));
      }
      end = Math.max(end, position + data.length);
    },
  });
  return { target, blob: () => new Blob([head.subarray(0, Math.min(end, HEAD)), ...rest], { type: 'video/mp4' }) };
}

// The sound for the whole film. If anything goes wrong here, people still get their video, without sound.
async function prepareSound(mb, film) {
  try {
    // AAC plays everywhere. Firefox and Chrome on Linux can't make it themselves, so they get a bundled encoder.
    if (!await mb.canEncodeAudio('aac')) (await import('../vendor/mediabunny-aac-encoder.min.mjs')).registerAacEncoder();
    if (await mb.canEncodeAudio('aac')) return await soundtrack(film);
  } catch (e) { console.warn('Saving without sound', e); }
  return null;
}

// quality: 'auto', or one of QUALITIES. sound: false saves a silent video.
export async function saveVideo(stage, film, { onProgress, signal, quality = 'auto', sound = true }) {
  const mb = await import('../vendor/mediabunny.min.mjs');
  const wasRatio = stage.ratio, started = now();
  // Keeps the screen on. Switching to another app ends that, so ask again when the page is back.
  let lock = null, over = false;
  const stayOn = async () => {
    if (document.hidden) return;
    const next = await navigator.wakeLock?.request('screen').catch(() => null);
    if (over) next?.release(); else if (next) lock = next;
  };
  await stayOn();
  document.addEventListener('visibilitychange', stayOn);
  try {
    onProgress?.({ step: 'map', part: 0 });
    // The sound never holds up the video for longer than the map does.
    const giveUp = new Promise(r => { setTimeout(r, MAP_WAIT * 1000, null); signal?.addEventListener('abort', () => r(null), { once: true }); });
    let [audio] = await Promise.all([sound ? Promise.race([prepareSound(mb, film), giveUp]) : null, fetchMap(stage, film, { onProgress, signal })]);
    let level = QUALITIES[quality] || LEVELS[0];
    const patience = { left: LATE * Math.max(1, film.duration / 60) };
    for (;;) {
      let r;
      try { r = await attempt(mb, stage, film, level, { onProgress, signal, started, patience, audio, fixed: Boolean(QUALITIES[quality]) }); }
      catch (e) {
        // A silent video is better than none.
        if (!audio || signal?.aborted || e.message === 'no-encoder') throw e;
        console.warn('Trying again without sound', e);
        audio = null;
        continue;
      }
      if (r.blob) return { ...r, silent: sound && !audio, side: level.side, seconds: now() - started };
      level = r.next;
    }
  } finally {
    over = true;
    document.removeEventListener('visibilitychange', stayOn);
    lock?.release?.();
    stage.map.setPixelRatio(wasRatio); stage.held = null;
    stage.resize(film.size, wasRatio);
  }
}

async function attempt(mb, stage, film, level, { onProgress, signal, started, patience, audio, fixed }) {
  const { side, fps } = level, place = LEVELS.indexOf(level);
  let output = null;
  try {
    stage.resize(film.size, side / Math.min(...film.size));
    stage.held = null;
    if (level.map) stage.map.setPixelRatio(stage.ratio * level.map);
    const { width, height } = stage.canvas, bitrate = Math.round(Math.min(9e6 * (side / 1080) ** 1.5, BIGGEST / film.duration));
    const codec = await mb.getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width, height, bitrate });
    if (!codec) throw new Error('no-encoder');
    const total = Math.round(film.duration * fps), file = collector();
    output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'reserve' }), target: new mb.StreamTarget(file.target, { chunked: true, chunkSize: 4 << 20 }) });
    const source = new mb.CanvasSource(stage.canvas, { codec, bitrate, keyFrameInterval: 2 });
    output.addVideoTrack(source, { frameRate: fps, maximumPacketCount: total + 10 });
    const voice = audio && new mb.AudioBufferSource({ codec: 'aac', bitrate: 128000 });
    if (voice) output.addAudioTrack(voice, { maximumPacketCount: Math.ceil(audio.length / 1024) + 50 });
    await output.start();
    if (voice) { await voice.add(audio); voice.close(); }
    const t0 = now();
    const last = place === LEVELS.length - 1;
    let waited = 0, check = 3, skip = 1, slow = null, mark = { i: 0, busy: 0 };
    for (let i = 0; i < total; i++) {
      signal?.throwIfAborted();
      const t = i / fps, f = film.at(t), still = f.still !== undefined ? f.still : f.scene === 'stop' ? f.stop : f.scene === 'end' ? -1 : null;
      // The very end doesn't move at all, and a computer that is far too slow repeats some pictures.
      const same = i > 0 && ((f.scene === 'end' && f.since > (film.calm || 1.2)) || i % skip !== 0);
      if (!same) {
        const ready = still !== null && still === stage.held;
        if (!ready) {
          stage.aim(f.cam);
          if (patience.left > 0 && !stage.settled()) {
            const a = now();
            await stage.settle(Math.min(patience.left, i ? 1.5 : 5) * 1000, signal);
            patience.left -= now() - a; waited += now() - a;
          }
        }
        await photosReady(film, t);
        stage.draw(film, t, { aimed: true, hold: ready || (still !== null && stage.settled()) ? still : null });
      }
      await source.add(t, 1 / fps);
      await breathe();
      const spent = now() - t0, left = (spent - waited) / (i + 1) * (total - i - 1);
      if (spent - waited > check) {
        check += 7;
        const room = Math.max(15, (last ? LIMIT : GOAL) - (now() - started));
        // Once the quickest way is in use, only its own pace says how long this will take.
        const recent = now() - started + (spent - waited - mark.busy) / (i + 1 - mark.i) * (total - i - 1);
        if (fixed) slow = now() - started + left > TOO_LONG ? now() - started + left : null;
        else if (skip === 3) slow = recent > TOO_LONG ? recent : null;
        mark = { i: i + 1, busy: spent - waited };
        if (!fixed && left > room * 1.1) {
          if (last) skip = left > room * 2 ? 3 : Math.min(3, skip + 1);
          else {
            let to = LEVELS.findIndex((l, n) => n > place && l.cost / level.cost * left * total / (total - i) < room);
            if (to < 0) to = LEVELS.length - 1;
            // Starting over only pays off early on.
            if (i < total * 0.35) { await output.cancel(); return { next: LEVELS[to] }; }
          }
        }
      }
      if (i % 5 === 0) onProgress?.({ step: 'draw', part: (i + 1) / total, left: spent > 4 ? left : null, slow });
    }
    await output.finalize();
    // Seconds this computer needs for one full-size frame.
    const speed = (now() - t0 - waited) / total / level.cost;
    return { blob: file.blob(), codec, speed };
  } catch (e) {
    if (output && !['finalized', 'canceled'].includes(output.state)) await output.cancel().catch(() => {});
    throw e;
  }
}
