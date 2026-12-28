// Packs the whole site into one .html file that opens with a double-click, no web server needed.
// Usage: npm install --no-save esbuild && node tools/make-single-file.mjs triptoon.html
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), out = resolve(process.argv[2] || 'triptoon.html');
const TYPES = { '.json': 'application/json', '.csv': 'text/csv', '.css': 'text/css', '.woff2': 'font/woff2', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mjs': 'text/javascript', '.wav': 'audio/wav' };
const inline = file => `data:${TYPES[extname(file)]};base64,${readFileSync(file).toString('base64')}`;
const css = file => readFileSync(file, 'utf8').replace(/url\(((?:fonts|data)\/[^)]+)\)/g, (_, f) => `url(${inline(join(root, f))})`);

// The background file reader has to be one file of its own.
const reader = await build({ entryPoints: [join(root, 'timeline-importer/timeline-worker.js')], bundle: true, format: 'esm', minifyWhitespace: true, write: false, logLevel: 'error',
  plugins: [{ name: 'no-towns', setup(b) { b.onLoad({ filter: /places\.js$/ }, ({ path }) => ({ contents: readFileSync(path, 'utf8').replace(/import\.meta\.url/g, "'https://unused.invalid/'"), loader: 'js' })); } }] });
const readerUrl = `data:text/javascript;base64,${Buffer.from(reader.outputFiles[0].contents).toString('base64')}`;

const embed = { name: 'embed', setup(b) {
  b.onLoad({ filter: /[\\/](js|timeline-importer)[\\/][^\\/]+\.js$/ }, ({ path }) => {
    let code = readFileSync(path, 'utf8');
    code = code.replace(/new URL\((['"])([^'"]+)\1, import\.meta\.url\)/g, (_, q, f) => `new URL(${JSON.stringify(f.endsWith('timeline-worker.js') ? readerUrl : inline(join(dirname(path), f)))})`);
    if (path.endsWith('mapstyle.js')) {
      const files = Object.fromEntries(['ocean.json', 'borders.json'].map(f => [f, inline(join(root, 'data', f))]));
      code = code.replace(/const data = .*;/, `const data = name => (${JSON.stringify(files)})[name];`);
    }
    if (path.endsWith(join('js', 'stage.js'))) code += `\nmaplibregl.setWorkerUrl(${JSON.stringify(inline(join(root, 'vendor/maplibre-gl-worker.mjs')))});\n`;
    if (/import\.meta/.test(code)) throw new Error(`Not embedded: ${path}`);
    return { contents: code, loader: 'js' };
  });
} };
const result = await build({ entryPoints: [join(root, 'js/app.js')], bundle: true, format: 'esm', minifyWhitespace: true, write: false, plugins: [embed], legalComments: 'inline', logLevel: 'error' });
const code = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
let html = readFileSync(join(root, 'index.html'), 'utf8').replace(/<link rel="(?:module)?preload".*\n/g, '');
const swap = (from, to) => { if (!html.includes(from)) throw new Error(`Missing in index.html: ${from}`); html = html.replace(from, () => to); };
swap('<link rel="stylesheet" href="vendor/maplibre-gl.css">', `<style>${css(join(root, 'vendor/maplibre-gl.css'))}</style>`);
swap('<link rel="stylesheet" href="style.css">', `<style>${css(join(root, 'style.css'))}</style>`);
swap('href="images/icon.svg"', `href="${inline(join(root, 'images/icon.svg'))}"`);
swap('<script type="module" src="js/app.js"></script>', `<script type="module">${code}</script>`);
writeFileSync(out, html);
console.log(out, `${(html.length / 1e6).toFixed(1)} MB`);
