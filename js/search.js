// Online search, for small places the bundled town list doesn't have.
// Both services are free and meant for light use, so this only runs when someone
// presses "Search online", never while they type, and at most once a second.
import { BACKUP_SEARCH_URL, SEARCH_URL } from '../config.js';

let free = 0;
const get = async url => {
  const r = await fetch(url, { signal: AbortSignal.timeout(7000) });
  if (!r.ok) throw new Error(`Search answered ${r.status}`);
  return r.json();
};
async function main(q) {
  const list = await get(`${SEARCH_URL}?format=jsonv2&addressdetails=1&accept-language=en&limit=6&q=${q}`);
  return list.map(p => ({ name: p.name || p.display_name.split(',')[0], region: p.address?.city || p.address?.state, country: p.address?.country, lat: +p.lat, lng: +p.lon }));
}
async function backup(q) {
  const { features } = await get(`${BACKUP_SEARCH_URL}?limit=6&lang=en&q=${q}`);
  return features.map(f => ({ name: f.properties.name || f.properties.street || 'My place', region: f.properties.city || f.properties.state, country: f.properties.country, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }));
}
export async function searchOnline(text) {
  const wait = free - Date.now(), q = encodeURIComponent(text);
  free = Math.max(Date.now(), free) + 1000;
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  try { return await main(q); } catch { return backup(q); }
}
