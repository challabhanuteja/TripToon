// Saves the film as an MP4, one frame at a time, right in the browser.
// First it fetches the whole map for the trip, then it draws. If this computer is too slow
// to finish in time, it starts over with a smaller picture instead of making people wait.
import { soundtrack } from './sound.js';
import { counts, waiting } from './tiles.js';

const LEVELS = [
  { side: 1080, fps: 30, cost: 1 },
  { side: 720, fps: 30, cost: 0.5 },
  { side: 720, fps: 24, cost: 0.4 },
  { side: 540, fps: 24, cost: 0.24 },
  { side: 540, fps: 15, cost: 0.1, map: 0.7 },     // only for computers without a working graphics card
];
// What people can pick themselves. These never change size on their own.
export const QUALITIES = { 540: { side: 540, fps: 30, cost: 0.28 }, 720: LEVELS[1], 1080: LEVELS[0] };
const GOAL = 80;                 // seconds for the whole save
const LIMIT = 108;               // the slowest computers may use this much
const MAP_WAIT = 25;             // of which at most this long fetching the map
const LATE = 10;                 // and at most this long waiting for late pieces while drawing

export const TOO_LONG = 120;       // seconds; past this, people are warned

// How long a save would take, from how fast this computer drew the last one (see `speed` below).
export const guess = (film, quality, speed) => 10 + film.duration * QUALITIES[quality].fps * QUALITIES[quality].cost * speed;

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
    for (let t = 0; t < film.duration && now() < end; t += 0.2) {
      signal?.throwIfAborted();
      stage.aim(film.at(t).cam);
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
    const patience = { left: LATE };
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
    const { width, height } = stage.canvas, bitrate = Math.round(9e6 * (side / 1080) ** 1.5);
    const codec = await mb.getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width, height, bitrate });
    if (!codec) throw new Error('no-encoder');
    output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
    const source = new mb.CanvasSource(stage.canvas, { codec, bitrate, keyFrameInterval: 2 });
    output.addVideoTrack(source, { frameRate: fps });
    const voice = audio && new mb.AudioBufferSource({ codec: 'aac', bitrate: 128000 });
    if (voice) output.addAudioTrack(voice);
    await output.start();
    if (voice) { await voice.add(audio); voice.close(); }
    const total = Math.round(film.duration * fps), t0 = now();
    const last = place === LEVELS.length - 1;
    let waited = 0, check = 3, skip = 1, slow = null;
    for (let i = 0; i < total; i++) {
      signal?.throwIfAborted();
      const t = i / fps, f = film.at(t), still = f.still !== undefined ? f.still : f.scene === 'stop' ? f.stop : f.scene === 'end' ? -1 : null;
      // The very end doesn't move at all, and a computer that is far too slow repeats some pictures.
      const same = i > 0 && ((f.scene === 'end' && f.since > 1.2) || i % skip !== 0);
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
        stage.draw(film, t, { aimed: true, hold: ready || (still !== null && stage.settled()) ? still : null });
      }
      await source.add(t, 1 / fps);
      await breathe();
      const spent = now() - t0, left = (spent - waited) / (i + 1) * (total - i - 1);
      if (spent - waited > check) {
        check += 7;
        const room = Math.max(15, (last ? LIMIT : GOAL) - (now() - started));
        if (fixed) slow = now() - started + left > TOO_LONG ? now() - started + left : null;
        else if (left > room * 1.1) {
          if (last) skip = Math.min(3, skip + 1);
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
    return { blob: new Blob([output.target.buffer], { type: 'video/mp4' }), codec, speed };
  } catch (e) {
    if (output && !['finalized', 'canceled'].includes(output.state)) await output.cancel().catch(() => {});
    throw e;
  }
}
