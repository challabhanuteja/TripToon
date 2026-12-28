# TripToon

**Open it: <https://challabhanuteja.github.io/TripToon/>**

Works best in an up-to-date Chrome or Edge on a computer.

Turn a trip into an animated map video, right in your browser. Add places by hand or open your
Google Maps Timeline file, pick how you travelled, and save an MP4 for Reels, Shorts or YouTube.
No account, no key, no server.

## Run it

It is a plain static site with no build step. It needs a web server, because browsers block
modules opened straight from disk:

```bash
npx serve        # or: python3 -m http.server
```

To host your own copy on GitHub Pages, fork this repository and choose
**Settings > Pages > Deploy from a branch**, then `main` and `/ (root)`. Run the importer's tests with
`cd timeline-importer && node --test`.

To pack everything into one HTML file that opens with a double-click, run
`npm install --no-save esbuild && node tools/make-single-file.mjs triptoon.html`.

## Put your own website name in the video

Edit the two lines at the top of [`config.js`](config.js). `SITE_URL` is the small sign-off at the
end of every video.

## What is where

| File | Job |
|---|---|
| `js/app.js` | The page: list of places, pop-ups, player |
| `js/film.js` | The film as a pure function of time: camera, vehicle, scenes |
| `js/recap.js` | The one minute film of a whole year, used when a trip has `recap` |
| `js/stage.js` | Draws one frame |
| `js/vehicles.js` | The nine 3D vehicles, built from shapes in code |
| `js/routes.js` | Roads, flight paths and curves |
| `js/search.js` | Online place search |
| `js/mapstyle.js` | Map colours |
| `js/exporter.js` | Saves the MP4 frame by frame with WebCodecs |
| `timeline-importer/` | Google Maps Timeline importer, offline town search, trip editing |

A trip is `{ title, stops: [{ id, name, lat, lng, arrive?, depart? }], legs: [{ from, to, vehicle }] }`.
Vehicles: `car`, `bike` (motorbike), `bicycle`, `auto`, `bus`, `train`, `plane`, `boat`, `walk`.

## Privacy

Trips stay in the browser. What goes out: requests for map pieces around the route, the
start and end of each road leg (to find the road), and the words you search for only when you choose
"Search online".

## Free services, and their rules

| What | Service | Rules |
|---|---|---|
| Map | [OpenFreeMap](https://openfreemap.org) | No key or request limit, commercial use allowed, credit required |
| Hills | [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) | [Credit required](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| Roads | [FOSSGIS OSRM](https://routing.openstreetmap.de/about.html) | At most one request a second, no heavy use |
| Online search | [Nominatim](https://operations.osmfoundation.org/policies/nominatim/), then [Photon](https://github.com/komoot/photon) as backup | Light use only, and Nominatim bans searching while typing, so it runs only on request |

If the site gets busy, run your own road and search servers and change the addresses in `config.js`.
Without them the app still works: legs become gentle curves and search uses the bundled town list.
Keep the map credit in the page and in the video: the licences ask for it.

Country borders are Natural Earth's version drawn from India's point of view. To use another
version, replace `data/borders.json`.

## Licences

This project's own code is [MIT](LICENSE). Bundled: MapLibre GL JS (BSD-3-Clause), three.js (MIT),
Mediabunny (MPL-2.0), Baloo 2 font (SIL OFL 1.1), Natural Earth data (public domain),
GeoNames town list (CC BY 4.0). Licence texts are in `vendor/` and `fonts/`.
