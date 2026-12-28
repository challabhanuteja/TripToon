// How the map looks. Bundled sea and country borders keep it readable
// even before (or without) the detailed online tiles.
import { GLYPHS_URL, RELIEF_URLS, TILES_URL } from '../config.js';
import { LOOKS } from './look.js';

const data = name => new URL(`../data/${name}`, import.meta.url).href;
const zoomed = (...stops) => ['interpolate', ['linear'], ['zoom'], ...stops];
const wide = (z0, w0, z1, w1) => ['interpolate', ['exponential', 1.5], ['zoom'], z0, w0, z1, w1];

// look: 'light' or 'dark'. Only colours differ, so the map can switch without loading anything again.
export function mapStyle(look = 'light') {
  const C = LOOKS[look].map;
  const tile = (id, type, layer, rest) => ({ id, type, source: 'tiles', 'source-layer': layer, ...rest });
  const classes = (...names) => ['match', ['get', 'class'], names, true, false];
  const round = { 'line-cap': 'round', 'line-join': 'round' };
  const name = ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']];
  const label = (id, filter, minzoom, maxzoom, size, extra = {}) => tile(id, 'symbol', 'place', {
    filter, minzoom, maxzoom,
    layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': size, 'text-max-width': 8, 'text-padding': 26, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 20], ...extra },
    paint: { 'text-color': C.text, 'text-halo-color': C.land, 'text-halo-width': 1.4, 'text-opacity': 0.8 },
  });
  return {
    version: 8,
    transition: { duration: 0, delay: 0 },
    glyphs: GLYPHS_URL,
    sources: {
      ocean: { type: 'geojson', data: data('ocean.json'), tolerance: 0.2 },
      borders: { type: 'geojson', data: data('borders.json'), tolerance: 0.2 },
      tiles: { type: 'vector', url: TILES_URL },
      relief: { type: 'raster-dem', tiles: RELIEF_URLS, encoding: 'terrarium', tileSize: 512, maxzoom: 11 },
    },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': C.land } },
      tile('wood', 'fill', 'landcover', { filter: classes('wood', 'grass', 'farmland'), paint: { 'fill-color': C.wood, 'fill-opacity': 0.65, 'fill-antialias': false } }),
      tile('ice', 'fill', 'landcover', { filter: classes('ice'), paint: { 'fill-color': C.ice, 'fill-antialias': false } }),
      tile('town', 'fill', 'landuse', { filter: classes('residential', 'commercial', 'industrial', 'suburb', 'neighbourhood'), paint: { 'fill-color': C.town, 'fill-antialias': false } }),
      { id: 'relief', type: 'hillshade', source: 'relief', paint: { 'hillshade-exaggeration': zoomed(1, 0.2, 6, 0.42, 11, 0.3), 'hillshade-shadow-color': C.hillDark, 'hillshade-highlight-color': C.hillLight, 'hillshade-accent-color': C.hillEdge } },
      { id: 'ocean', type: 'fill', source: 'ocean', maxzoom: 6, paint: { 'fill-color': C.sea } },
      tile('water', 'fill', 'water', { paint: { 'fill-color': C.sea } }),
      tile('river', 'line', 'waterway', { minzoom: 7, filter: classes('river'), paint: { 'line-color': C.sea, 'line-width': zoomed(7, 0.6, 13, 4) } }),
      tile('rail', 'line', 'transportation', { minzoom: 9, filter: classes('rail'), paint: { 'line-color': C.rail, 'line-width': zoomed(9, 0.6, 14, 2) } }),
      tile('street', 'line', 'transportation', { minzoom: 10.5, filter: classes('secondary', 'tertiary', 'minor'), layout: round, paint: { 'line-color': C.road, 'line-width': wide(10.5, 0.4, 14, 5) } }),
      tile('road-edge', 'line', 'transportation', { minzoom: 6, filter: classes('motorway', 'trunk', 'primary'), layout: round, paint: { 'line-color': C.edge, 'line-width': wide(6, 1, 14, 10) } }),
      tile('road', 'line', 'transportation', { minzoom: 6, filter: classes('motorway', 'trunk', 'primary'), layout: round, paint: { 'line-color': C.road, 'line-width': wide(6, 0.5, 14, 7.5) } }),
      { id: 'borders', type: 'line', source: 'borders', layout: { 'line-join': 'round' }, paint: { 'line-color': C.border, 'line-width': zoomed(1, 0.6, 6, 1.6, 10, 2), 'line-opacity': zoomed(8, 0.9, 11, 0) } },
      label('town-name', classes('town'), 11.5, 15, 13),
      // Only the bigger cities, so the map stays calm.
      label('city-name', ['all', classes('city'), ['<=', ['coalesce', ['get', 'rank'], 20], ['step', ['zoom'], 5, 7, 8, 9, 20]]], 4.6, 14, zoomed(5, 12, 10, 17)),
      label('country-name', classes('country'), 1.5, 5.2, zoomed(2, 10, 5, 15), { 'text-transform': 'uppercase', 'text-letter-spacing': 0.1, 'text-max-width': 6 }),
    ],
  };
}
// If the online tiles can't be reached, the bundled sea covers every zoom.
export function useBundledSea(map) { if (map.getLayer('ocean')) map.setLayerZoomRange('ocean', 0, 24); }
