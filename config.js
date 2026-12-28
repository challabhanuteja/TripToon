// The site's name, address and code. Change these lines if you host your own copy.
export const SITE_NAME = 'TripToon';
export const SITE_URL = 'challabhanuteja.github.io/TripToon';      // shown at the end of every video
export const CODE_URL = 'https://github.com/challabhanuteja/TripToon';

// Online services. All of them are free and need no key. See README.md for their rules.
export const TILES_URL = 'https://tiles.openfreemap.org/planet';
export const GLYPHS_URL = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
// Two names for the same server, because browsers only open a few connections to each name.
export const RELIEF_URLS = ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png'];
export const SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
export const BACKUP_SEARCH_URL = 'https://photon.komoot.io/api/';
export const ROUTERS = {
  drive: 'https://routing.openstreetmap.de/routed-car/route/v1/driving/',
  cycle: 'https://routing.openstreetmap.de/routed-bike/route/v1/driving/',
  walk: 'https://routing.openstreetmap.de/routed-foot/route/v1/driving/',
};
export const MAP_CREDIT = '© OpenStreetMap · OpenMapTiles · OpenFreeMap';
