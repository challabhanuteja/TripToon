// Stands in for the Stage while the map and 3D libraries download, so the page can be used at once.
// It remembers the last picture that was asked for, and shows it when the real Stage is there.
import { SHAPES } from './film.js';

export class StageLater {
  constructor(canvas, host, look = 'light') {
    this.look = look;
    this.real = null;
    this.size = SHAPES.tall; this.ratio = 1;
    this.wanted = null;                          // the last thing to draw: a function of the real Stage
    this.onmap = null;
    canvas.parentElement.classList.add('waiting');
    this.loaded = this.load(canvas, host);
    this.ready = this.loaded.then(real => real.ready);
    this.loaded.catch(e => console.error(e));
    this.ready.then(() => canvas.parentElement.classList.remove('waiting'), () => {});
  }
  async load(canvas, host) {
    // Asked for together, so the big files don't wait for each other.
    const get = () => Promise.all([import('./stage.js'), import('../vendor/maplibre-gl.mjs'), import('../vendor/three.min.mjs')]);
    const [{ Stage }, maplibregl] = await get();
    const real = new Stage(canvas, host, this.look);
    this.maplibregl = maplibregl;
    real.ratio = 0;                              // forces the first resize
    real.resize(this.size, this.ratio);
    real.onmap = () => this.onmap?.();
    await real.ready;
    real.setLook(this.look);                     // someone may have changed it while the map loaded
    this.real = real;
    this.wanted?.(real);
    return real;
  }
  do(job) { this.wanted = job; if (this.real) job(this.real); }
  resize(size, ratio) { this.size = size; this.ratio = ratio; this.real?.resize(size, ratio); }
  setLook(look) { this.look = look; this.real?.setLook(look); }
  draw(film, t) { this.do(real => real.draw(film, t)); }
  blank() { this.do(real => real.blank()); }
}
