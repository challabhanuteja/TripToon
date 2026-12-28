// The sound of every vehicle: short public domain recordings, in sounds/ (sounds/README.md
// says where they come from).
// The preview and the saved video use the same Mixer, so they sound the same.

/** Lets only the part of a sound above a pitch through. */
function high(x, freq, rate) {
  const w = Math.PI * 2 * freq / rate, c = Math.cos(w), a = Math.sin(w) / 1.4, y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = ((1 + c) / 2 * (x[i] - 2 * x1 + x2) + 2 * c * y1 - (1 - a) * y2) / (1 + a);
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

// ---------- the nine vehicles ----------
// `loop` plays while it moves. `hello` plays once as it sets off, `bye` as it stops.
// `rate` is the loop's speed when it starts and at full speed, so engines rev up.
// `loud` is for the loop, `call` for the horn or bell.
export const SOUNDS = {
  car: {                                      // a car driving along, and its horn
    rate: [0.75, 1.15], loud: 0.9, call: 0.8,
    loop: () => new URL('../sounds/car.wav', import.meta.url),
    hello: () => new URL('../sounds/car-horn.wav', import.meta.url),
  },
  bike: {                                       // a single-cylinder engine ticking over, then revving up
    rate: [0.85, 1.4], loud: 1.1,
    loop: () => new URL('../sounds/motorbike.wav', import.meta.url),
  },
  auto: {                                       // an auto rickshaw on the street, and its horn
    rate: [0.8, 1.3], loud: 0.9, call: 0.7,
    loop: () => new URL('../sounds/auto.wav', import.meta.url),
    hello: () => new URL('../sounds/auto-horn.wav', import.meta.url),
  },
  bus: {                                      // a big diesel, an Indian bus's musical horn, and the air brake
    rate: [0.9, 1.5], loud: 0.9, call: 0.75,
    loop: () => new URL('../sounds/bus.wav', import.meta.url),
    hello: () => new URL('../sounds/bus-horn.wav', import.meta.url),
    bye: () => new URL('../sounds/bus-brake.wav', import.meta.url),
  },
  train: {                                    // clickety-clack over the rail joints, and a horn
    rate: [0.75, 1.15], loud: 1,
    loop: () => new URL('../sounds/train.wav', import.meta.url),
    hello: () => new URL('../sounds/train-horn.wav', import.meta.url),
  },
  plane: {                                    // the roar of a jet taking off
    rate: [0.7, 1.05], loud: 0.85,
    loop: () => new URL('../sounds/plane.wav', import.meta.url),
  },
  boat: {                                     // a motorboat on a river, and a ship's horn
    rate: [0.75, 1.1], loud: 0.95,
    loop: () => new URL('../sounds/boat.wav', import.meta.url),
    hello: () => new URL('../sounds/boat-horn.wav', import.meta.url),
  },
  bicycle: {                                  // the tick-tick of the back wheel, and a bell
    rate: [0.65, 1], loud: 0.55, call: 0.6,
    loop: () => new URL('../sounds/bicycle.wav', import.meta.url),
    hello: () => new URL('../sounds/bicycle-bell.wav', import.meta.url),
  },
  walk: {                                       // real shoes on a hard floor
    rate: [0.95, 1], loud: 0.8,
    loop: () => new URL('../sounds/footsteps.wav', import.meta.url),
  },
};

// ---------- playing ----------
const made = new Map(), files = new Map();
const PARTS = ['loop', 'hello', 'bye'], parts = kind => PARTS.filter(part => SOUNDS[kind]?.[part]);
const has = kind => parts(kind).every(part => files.has(`${kind} ${part}`));
/** Fetches the recordings these vehicles need. A vehicle without its recording stays silent, and it is tried again next time. */
export async function load(kinds) {
  await Promise.all([...new Set(kinds)].flatMap(kind => parts(kind).map(async part => {
    const key = `${kind} ${part}`;
    if (files.has(key)) return;
    try {
      const reply = await fetch(SOUNDS[kind][part]());
      if (!reply.ok) throw new Error(`${reply.status}`);
      // The files are plain 16-bit, one channel, with the usual 44 bytes in front.
      const bytes = await reply.arrayBuffer();
      files.set(key, { rate: new DataView(bytes).getUint32(24, true), x: Float32Array.from(new Int16Array(bytes, 44), v => v / 32768) });
    } catch (e) { console.warn(`No sound for ${key}`, e); }
  })));
}
/** The finished samples of a loop, hello or bye and their rate, made the first time they are needed. */
export function samples(kind, part) {
  const key = `${kind} ${part}`;
  if (!made.has(key)) {
    const sound = SOUNDS[kind], { x, rate } = files.get(key), level = 0.085 * (part === 'loop' ? sound.loud : part === 'bye' ? 0.5 : sound.call ?? 1);
    // Set the loudness by what a phone speaker can play.
    const heard = high(x, 300, rate), strength = Math.sqrt(heard.reduce((s, v) => s + v * v, 0) / heard.length);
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
        if (vehicle && SOUNDS[this.kind].bye) this.once(this.kind, 'bye', when);
      }
      // Say hello when setting off, but not when someone presses Play halfway.
      if (kind && vehicle.moving < 0.6 && SOUNDS[kind].hello) this.once(kind, 'hello', when);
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
    load(kinds).then(() => [...new Set(kinds)].filter(k => SOUNDS[k] && has(k)).forEach((k, i) => setTimeout(() => parts(k).forEach(part => samples(k, part)), 60 * (i + 1))));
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
