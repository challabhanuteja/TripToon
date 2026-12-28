// Makes the pictures in data/ that the page shows before the map and 3D libraries have loaded:
// one per vehicle, and the calm map of the world, light and dark. Run it again after changing a vehicle or the map style.
// Usage: npx serve, then: npm install --no-save playwright && node tools/make-pictures.mjs http://localhost:3000
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const data = resolve(dirname(fileURLToPath(import.meta.url)), '../data');
const save = (name, url) => writeFileSync(join(data, name), Buffer.from(url.split(',')[1], 'base64'));
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ ignoreHTTPSErrors: true });
await page.goto(process.argv[2]);
const { vehicles, world } = await page.evaluate(async () => {
  const stage = await window.mapAnimator.loaded, shrink = async (source, w, h, quality) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(source, 0, 0, w, h);
    return c.toDataURL('image/webp', quality);
  };
  const vehicles = {};
  for (const [id, url] of Object.entries(stage.vehicles.thumbnails())) {
    const img = new Image(); img.src = url; await img.decode();
    vehicles[id] = await shrink(img, 192, 192, 0.85);
  }
  const world = {};
  for (const look of ['light', 'dark']) {
    stage.setLook(look);
    stage.resize([540, 960], 1); stage.blank(); await stage.settle(20000); stage.blank();
    world[look] = await shrink(stage.canvas, 540, 960, 0.6);
  }
  return { vehicles, world };
});
mkdirSync(join(data, 'vehicles'), { recursive: true });
for (const [id, url] of Object.entries(vehicles)) save(`vehicles/${id}.webp`, url);
save('world.webp', world.light);
save('world-dark.webp', world.dark);
await browser.close();
