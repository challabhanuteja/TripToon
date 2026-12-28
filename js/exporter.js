// Saves the film as an MP4, one frame at a time, right in the browser.
// Because frames are drawn and not screen-recorded, slow computers still get a smooth video.
const FPS = 30, SHORT_SIDE = 1080;

export const canSave = () => 'VideoEncoder' in window;

export async function saveVideo(stage, film, { onProgress, signal }) {
  const mb = await import('../vendor/mediabunny.min.mjs');
  const wasRatio = stage.ratio, ratio = SHORT_SIDE / Math.min(...film.size);
  let lock = null, output = null;
  try {
    lock = await navigator.wakeLock?.request('screen').catch(() => null);
    stage.resize(film.size, ratio);
    const { width, height } = stage.canvas, bitrate = 9e6;
    const codec = await mb.getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width, height, bitrate });
    if (!codec) throw new Error('no-encoder');
    output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
    const source = new mb.CanvasSource(stage.canvas, { codec, bitrate, keyFrameInterval: 2 });
    output.addVideoTrack(source, { frameRate: FPS });
    await output.start();
    const total = Math.round(film.duration * FPS);
    let misses = 0;
    for (let i = 0; i < total; i++) {
      signal?.throwIfAborted();
      const t = i / FPS;
      stage.aim(film.at(t).cam);
      // Wait for the map, but stop insisting if the internet has gone.
      misses = await stage.settle(misses > 4 ? 60 : 6000) ? 0 : misses + 1;
      stage.draw(film, t, { aimed: true });
      await source.add(t, 1 / FPS);
      onProgress?.((i + 1) / total);
      if (i % 3 === 0) await new Promise(r => { const m = new MessageChannel(); m.port1.onmessage = r; m.port2.postMessage(0); });
    }
    await output.finalize();
    return { blob: new Blob([output.target.buffer], { type: 'video/mp4' }), codec };
  } catch (e) {
    if (output && output.state !== 'finalized') await output.cancel().catch(() => {});
    throw e;
  } finally {
    lock?.release?.();
    stage.resize(film.size, wasRatio);
  }
}
