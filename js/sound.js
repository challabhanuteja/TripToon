// The sound of every vehicle. Most are made from maths, right here. The ones people know best
// by ear are short real recordings, in sounds/ (sounds/README.md says where they come from).
// The preview and the saved video use the same Mixer, so they sound the same.

const RATE = 44100, TAU = Math.PI * 2;

// ---------- building blocks ----------
// Loops must join up without a click. Every wave fits a whole number of times into
// its loop, and filters run around the loop twice so the end flows into the start.
const seconds = s => new Float32Array(Math.round(s * RATE));
function random(seed) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const noise = (length, seed = 1) => { const r = random(seed); return seconds(length).map(() => r() * 2 - 1); };
function filter(type, x, freq, q = 0.7, rate = RATE) {
  const w = TAU * freq / rate, c = Math.cos(w), a = Math.sin(w) / (2 * q), a0 = 1 + a;
  const [b0, b1, b2] = type === 'low' ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : type === 'high' ? [(1 + c) / 2, -1 - c, (1 + c) / 2] : [a, 0, -a];
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < x.length; i++) {
      const v = (b0 * x[i] + b1 * x1 + b2 * x2 + 2 * c * y1 - (1 - a) * y2) / a0;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
    }
  }
  return y;
}
const low = (x, f, q) => filter('low', x, f, q), high = (x, f, q) => filter('high', x, f, q), band = (x, f, q) => filter('band', x, f, q);
/** Adds sounds together: mix([sound, loudness], ...). Each one is first brought to the same loudness. */
function mix(...parts) {
  const out = new Float32Array(Math.max(...parts.map(([x]) => x.length)));
  for (const [x, gain] of parts) {
    const k = gain / Math.max(1e-6, Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length));
    for (let i = 0; i < x.length; i++) out[i] += x[i] * k;
  }
  return out;
}
/** Adds a short sound at a moment of a loop, running on past the end into the start. */
function put(loop, at, length, sound) {
  const start = Math.round(at * RATE), n = Math.round(length * RATE);
  for (let i = 0; i < n; i++) loop[(start + i) % loop.length] += sound(i / RATE);
}
/** An engine: `beats` little bangs around the loop. `uneven` makes it lumpy, `weak` softens every second bang, `grit` adds hiss to each bang. */
function engine(length, beats, { fade, grit = 0.3, uneven = 0.15, swing = 0, weak = 1, seed = 7 }) {
  const x = seconds(length), r = random(seed);
  for (let b = 0; b < beats; b++) {
    const loud = (1 + (r() * 2 - 1) * uneven) * (b % 2 ? weak : 1), late = b % 2 ? swing : 0;
    put(x, (b + late) * length / beats, fade * 6, t => loud * Math.exp(-t / fade) * (1 - Math.exp(-t / 0.0007)) * (1 - grit + grit * (r() * 2 - 1)));
  }
  return high(x, 40);
}
/** A horn: a few notes together, each with its overtones. */
function horn(length, notes, { bright = 0.6, beeps = [[0, length]], attack = 0.02, wobble = 0 }) {
  const x = seconds(length);
  for (const [from, till] of beeps) {
    for (let i = Math.round(from * RATE); i < Math.min(x.length, till * RATE); i++) {
      const t = i / RATE, shape = Math.min(1, (t - from) / attack, (till - t) / (attack * 2.5));
      for (const f of notes) for (let h = 1; h <= 9; h++) x[i] += shape * bright ** (h - 1) * Math.sin(TAU * f * h * t + wobble * Math.sin(TAU * 5 * t));
    }
  }
  return x;
}

// ---------- the nine vehicles ----------
// `loop` plays while it moves. `hello` plays once as it sets off, `bye` as it stops.
// `files` are recordings that take the place of a made-up loop or hello.
// `rate` is the loop's speed when it starts and at full speed, so engines rev up.
// Phone speakers can't play deep sounds, so every engine also has a middle part.
export const SOUNDS = {
  car: {
    rate: [0.72, 1.1], loud: 0.8,
    loop: () => { const e = engine(2, 176, { fade: 0.0022, grit: 0.1, uneven: 0.08 }), air = noise(2, 3); return mix([band(e, 210, 0.8), 0.8], [band(e, 760, 1), 0.6], [band(air, 850, 0.6), 0.4]); },
    hello: () => horn(0.5, [415, 523], { beeps: [[0, 0.13], [0.21, 0.42]], attack: 0.008 }),
  },
  bike: {                                       // a single-cylinder engine ticking over, then revving up
    rate: [0.85, 1.4], loud: 1.1,
    files: { loop: () => new URL('../sounds/motorbike.wav', import.meta.url) },
  },
  auto: {                                       // an auto rickshaw on the street, and its horn
    rate: [0.8, 1.3], loud: 0.9, call: 0.7,
    files: { loop: () => new URL('../sounds/auto.wav', import.meta.url), hello: () => new URL('../sounds/auto-horn.wav', import.meta.url) },
  },
  bus: {                                        // a big diesel: rumble, clatter and a little whistle
    rate: [0.66, 1.05], loud: 0.95,
    loop: () => {
      const e = engine(2, 74, { fade: 0.005, grit: 0.35, uneven: 0.2, seed: 5 }), whistle = seconds(2).map((_, i) => Math.sin(TAU * 1450 * i / RATE));
      return mix([band(e, 110, 0.9), 0.6], [band(e, 390, 1), 0.9], [band(e, 1900, 1.4), 0.25], [whistle, 0.1]);
    },
    hello: () => horn(0.75, [233, 294], { bright: 0.7, beeps: [[0, 0.22], [0.32, 0.7]], attack: 0.03 }),
    bye: () => high(noise(0.45, 37), 2200).map((v, i) => { const t = i / RATE; return v * Math.min(1, t / 0.012) * Math.exp(-t / 0.11) * (1 - t / 0.45); }),   // the air brake: pssht
  },
  train: {                                      // clickety-clack over the rail joints
    rate: [0.7, 1.05], loud: 1,
    loop: () => {
      const r = random(21), clack = seconds(2.4);
      for (const start of [0, 1.2]) for (const [at, loud] of [[0, 1], [0.15, 0.8], [0.52, 0.9], [0.67, 0.7]]) put(clack, start + at, 0.16, t => loud * ((r() * 2 - 1) * Math.exp(-t / 0.012) + 0.7 * Math.sin(TAU * 330 * t) * Math.exp(-t / 0.03) + 0.6 * Math.sin(TAU * 125 * t) * Math.exp(-t / 0.045)));
      const roll = noise(2.4, 9);
      return mix([high(low(clack, 3000), 160), 1], [band(roll, 160, 0.7), 0.25], [band(roll, 620, 0.8), 0.25]);
    },
    hello: () => horn(1.25, [311, 370, 466], { bright: 0.62, beeps: [[0, 0.35], [0.45, 1.2]], attack: 0.05 }),
  },
  plane: {                                      // a rush of air and a thin jet whine
    rate: [0.6, 1], loud: 0.85,
    loop: () => {
      const air = noise(3, 13), whine = seconds(3).map((_, i) => { const t = i / RATE; return Math.sin(TAU * 1240 * t) + 0.6 * Math.sin(TAU * 1861 * t) + 0.3 * Math.sin(TAU * 2480 * t); });
      return mix([band(air, 200, 0.6), 0.6], [band(air, 700, 0.6), 0.9], [band(air, 2000, 0.7), 0.25], [whine, 0.14]);
    },
  },
  boat: {                                       // putt-putt, with water washing past
    rate: [0.75, 1], loud: 0.95,
    loop: () => {
      const e = engine(4, 44, { fade: 0.009, grit: 0.3, uneven: 0.2, seed: 17 }), water = noise(4, 19);
      const wash = band(water, 1100, 0.5).map((v, i) => v * (0.3 + 0.7 * Math.sin(Math.PI * 3 * i / (4 * RATE)) ** 2));
      return mix([band(e, 190, 1.3), 0.9], [band(e, 430, 1.6), 0.5], [wash, 0.8]);
    },
    hello: () => horn(1.2, [147], { bright: 0.85, beeps: [[0, 1.15]], attack: 0.09 }),
  },
  bicycle: {                                    // the tick-tick of the back wheel, and a breeze
    rate: [0.6, 1], loud: 0.45, call: 0.6,
    loop: () => {
      const r = random(23), ticks = seconds(2);
      for (let k = 0; k < 28; k++) { const loud = 0.75 + r() * 0.25; put(ticks, k * 2 / 28, 0.03, t => loud * (Math.sin(TAU * 2900 * t) + 0.7 * Math.sin(TAU * 4700 * t) + 0.5 * (r() * 2 - 1)) * Math.exp(-t / 0.0035)); }
      return mix([ticks, 1], [band(noise(2, 29), 600, 0.5), 0.3]);
    },
    hello: () => {                              // ring-ring
      const x = seconds(1.3);
      for (const start of [0, 0.36]) for (let k = 0; k < 7; k++) for (const [f, loud, fade] of [[2130, 1, 0.22], [3480, 0.5, 0.12], [5350, 0.25, 0.07]]) put(x, start + k * 0.034, 0.5, t => loud * Math.sin(TAU * f * t) * Math.exp(-t / fade) * (1 - t / 0.5) * Math.min(1, t / 0.003));
      return x;
    },
  },
  walk: {                                       // real shoes on a hard floor
    rate: [0.95, 1], loud: 0.8,
    files: { loop: () => new URL('../sounds/footsteps.wav', import.meta.url) },
  },
};

// ---------- playing ----------
const made = new Map(), files = new Map();
const has = kind => Object.keys(SOUNDS[kind].files || {}).every(part => files.has(`${kind} ${part}`));
/** Fetches the recordings these vehicles need. A vehicle without its recording stays silent, and it is tried again next time. */
export async function load(kinds) {
  await Promise.all([...new Set(kinds)].flatMap(kind => Object.entries(SOUNDS[kind]?.files || {}).map(async ([part, url]) => {
    const key = `${kind} ${part}`;
    if (files.has(key)) return;
    try {
      const reply = await fetch(url());
      if (!reply.ok) throw new Error(`${reply.status}`);
      // The files are plain 16-bit, one channel, with the usual 44 bytes in front.
      const bytes = await reply.arrayBuffer();
      files.set(key, { rate: new DataView(bytes).getUint32(24, true), x: Float32Array.from(new Int16Array(bytes, 44), v => v / 32768) });
    } catch (e) { console.warn(`No sound for ${key}`, e); }
  })));
}
const PARTS = ['loop', 'hello', 'bye'], owns = (kind, part) => Boolean(SOUNDS[kind][part] || SOUNDS[kind].files?.[part]);
/** The finished samples of a loop, hello or bye and their rate, made the first time they are needed. */
export function samples(kind, part) {
  const key = `${kind} ${part}`;
  if (!made.has(key)) {
    const sound = SOUNDS[kind], { x, rate } = files.get(key) || { x: sound[part](), rate: RATE }, level = 0.085 * (part === 'loop' ? sound.loud : part === 'bye' ? 0.5 : sound.call ?? 1);
    // Set the loudness by what a phone speaker can play.
    const heard = filter('high', x, 300, 0.7, rate), strength = Math.sqrt(heard.reduce((s, v) => s + v * v, 0) / heard.length);
    const all = Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length), k = level / (strength * 0.7 + all * 0.3);
    made.set(key, { rate, x: x.map(v => Math.tanh(v * k)) });
  }
  return made.get(key);
}

/** Turns "this vehicle, moving this fast" into sound. Works live and for a whole film at once. */
class Mixer {
  constructor(ctx) {
    this.ctx = ctx; this.voices = new Map(); this.said = new Map(); this.kind = null;
    this.out = new DynamicsCompressorNode(ctx, { threshold: -10, knee: 8, ratio: 8, attack: 0.004, release: 0.15 });
    this.out.connect(ctx.destination);
  }
  source(kind, part) {
    const { x, rate } = samples(kind, part), buffer = new AudioBuffer({ length: x.length, sampleRate: rate });
    buffer.copyToChannel(x, 0);
    return new AudioBufferSourceNode(this.ctx, { buffer, loop: part === 'loop' });
  }
  voice(kind, when) {
    if (!this.voices.has(kind)) {
      const source = this.source(kind, 'loop'), gain = new GainNode(this.ctx, { gain: 0 });
      source.connect(gain).connect(this.out);
      source.start(when);
      this.voices.set(kind, { source, gain, level: 0 });
    }
    return this.voices.get(kind);
  }
  /** Tells the mixer what the vehicle is doing at a moment (`when` is in the context's own time). */
  follow(vehicle, when) {
    const kind = vehicle?.moving > 0.001 && vehicle.scale > 0 && SOUNDS[vehicle.kind] && has(vehicle.kind) ? vehicle.kind : null;
    if (kind !== this.kind) {
      if (this.kind) {
        this.set(this.voices.get(this.kind), 0, when);
        if (vehicle && owns(this.kind, 'bye')) this.once(this.kind, 'bye', when);
      }
      // Say hello when setting off, but not when someone presses Play halfway.
      if (kind && vehicle.moving < 0.6 && owns(kind, 'hello')) this.once(kind, 'hello', when);
      this.kind = kind;
    }
    if (!kind) return;
    const voice = this.voice(kind, when), [slow, fast] = SOUNDS[kind].rate;
    if (this.set(voice, vehicle.moving ** 0.6, when)) voice.source.playbackRate.setTargetAtTime(slow + (fast - slow) * vehicle.moving, when, 0.06);
  }
  set(voice, level, when) {
    if (Math.abs(voice.level - level) < 0.004 && (level > 0 || !voice.level)) return false;
    voice.level = level;
    voice.gain.gain.setTargetAtTime(level, when, 0.035);
    return true;
  }
  /** Plays a horn, bell or brake. A year recap has many short rides, so each one keeps quiet for a while after. */
  once(kind, part, when) {
    const key = `${kind} ${part}`;
    if (when - (this.said.get(key) ?? -Infinity) < 6 || when - (this.said.get('any') ?? -Infinity) < 2.5) return;
    this.said.set(key, when).set('any', when);
    this.hush(when); this.short = this.source(kind, part); this.short.connect(this.out); this.short.start(when);
  }
  hush(when) { this.short?.stop(when); this.short = null; }
  stop(when) { this.follow(null, when); this.hush(when); this.said.clear(); }
}

/** Sound for the preview. Browsers only allow sound after a tap, so call start() from one. */
export class LiveSound {
  /** `kinds` are the vehicles that will be needed. They are made one by one, so nothing stutters later. */
  start(kinds) {
    if (!this.mixer) {
      if (!('AudioContext' in window)) return;
      // Without this, an iPhone with its silent switch on plays nothing.
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* older iPhones */ }
      try { this.mixer = new Mixer(new AudioContext()); } catch { return; }         // no sound on this device: play the picture
    }
    this.mixer.ctx.resume().catch(() => {});
    load(kinds).then(() => [...new Set(kinds)].filter(k => SOUNDS[k] && has(k)).forEach((k, i) => setTimeout(() => PARTS.filter(part => owns(k, part)).forEach(part => samples(k, part)), 60 * (i + 1))));
  }
  follow(vehicle) { if (this.mixer?.ctx.state === 'running') this.mixer.follow(vehicle, this.mixer.ctx.currentTime); }
  stop() { this.mixer?.stop(this.mixer.ctx.currentTime); }
}

/** The sound of a whole film, for the saved video. */
export async function soundtrack(film) {
  await load(film.trip.legs.map(l => l.vehicle));
  const rate = 48000, ctx = new OfflineAudioContext(2, Math.ceil(film.duration * rate), rate), mixer = new Mixer(ctx);
  for (let n = 0; n < film.duration * 30; n++) mixer.follow(film.at(n / 30).vehicle, n / 30);
  return ctx.startRendering();
}
