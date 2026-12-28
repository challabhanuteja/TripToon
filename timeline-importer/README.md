# Timeline importer

Turns a Google Maps Timeline export into a short, editable trip, fully in the browser.
Plain ES modules, no build step, no dependencies. The user's file is never uploaded.

Run the tests with `node --test`.

| File | What it does |
| --- | --- |
| `importer-ui.js`, `importer.css` | `mountImporter(element, { onTrip })`: choose a file, then pick one or more trips, or your own days |
| `timeline-read.js` | `readTimeline(files)`: reads Android, iPhone and older Takeout files, and Takeout zips |
| `timeline-trip.js` | `suggestTrips(history, places)` finds trips away from home, `buildTrips(...)` joins the chosen ones into one |
| `recap.js` | `buildRecap(history, places, ranges, { year })` joins a year of trips into one with chapters. `mountImporter(element, { onTrip, recap: true })` shows it |
| `trip.js` | Edits a trip: add, remove, move, rename or merge stops, change vehicles |
| `timeline-background.js`, `timeline-worker.js` | The same `readTimeline`, run in the background so the page never freezes |
| `places.js`, `places.csv` | Finds towns by name or position, offline. `places-big.csv` has just the bigger towns, to answer typing at once |
| `samples/` | Made-up files, written by `tools/make-samples.mjs` |

## Good to know

- Phone exports have no place names, so stops are named after the nearest town.
  Parts of a big city, such as Kukatpally in Hyderabad, count as the city unless the whole trip is inside it.
- Home and work are moved to the town centre (or rounded to about 1 km on trips under 30 km),
  because the videos are shared in public.
- Several trips are joined in date order. If one starts where the last ended, they share that stop.
  Otherwise a leg is added, by plane when it is over 500 km.
- Google has no auto rickshaw type. Those rides come in as `car`, and people can change them.
- Files over about 480 MB can't be opened by a browser in one go.
- Google does not document these formats, so they may change.

## Credits

- Town names: [GeoNames](https://www.geonames.org), CC BY 4.0, by way of the npm packages
  `all-the-cities` (MIT) and `cities.json` (CC BY 4.0).
- Older Takeout format: [Location History Format](https://github.com/CarlosBergillos/LocationHistoryFormat) (MIT) was used as a reference.
