# Timeline importer

Turns a Google Maps Timeline export into a short, editable trip, fully in the browser.
Plain ES modules, no build step, no dependencies. The user's file is never uploaded.

Run the tests with `node --test`.

| File | What it does |
| --- | --- |
| `importer-ui.js`, `importer.css` | `mountImporter(element, { onTrip })`: choose a file, then pick one or more trips, or your own days |
| `timeline-read.js` | `readTimeline(files)`: reads Android, iPhone and older Takeout files, and Takeout zips |
| `photo-read.js` | For people without Timeline. `readPhotos(files)` turns photos, zips of photos and Google Photos Takeout zips into the same history, `suggestPhotoTrips(history, places)` finds the trips in it. `mountImporter(element, { onTrip, photos: true })` shows it |
| `timeline-trip.js` | `suggestTrips(history, places)` finds trips away from home, `buildTrips(...)` joins the chosen ones into one |
| `timeline-privacy.js` | Finds the places that must not be shown exactly, such as home and work |
| `recap.js` | `buildRecap(history, places, ranges, { year })` joins a year of trips into one with chapters. `mountImporter(element, { onTrip, recap: true })` shows it |
| `trip.js` | Edits a trip: add, remove, move, rename or merge stops, change vehicles |
| `timeline-background.js`, `timeline-worker.js` | The same `readTimeline`, run in the background so the page never freezes |
| `places.js`, `places.csv` | Finds towns by name or position, offline. `places-big.csv` has just the bigger towns, to answer typing at once |
| `tools/other-names.csv` | Other names people type, such as Calicut for Kozhikode. `tools/famous-places.csv` has famous small places, such as Kedarnath. After a change, run `tools/add-names.mjs` and `tools/build-big-places.mjs` |
| `samples/` | Made-up files, written by `tools/make-samples.mjs` |

## Good to know

- Phone exports have no place names, so stops are named after the nearest town.
  Parts of a big city, such as Kukatpally in Hyderabad, count as the city unless the whole trip is inside it.
- Videos are shared in public, so home, work and every place without a name (it could be a friend's house)
  are never shown where they really are. On trips over 30 km they go to the middle of their town. On shorter
  trips each gets a spot of its own, about 300 m to 3 km away. Google often doesn't label home and work, so
  everything within 2 km of a labelled one, long or repeated stays, and the first and last stop count as private
  too. Street addresses are never used as names. See `timeline-privacy.js`.
- Several trips are joined in date order. If one starts where the last ended, they share that stop.
  Otherwise a leg is added, by plane when it is over 500 km.
- Google has no auto rickshaw type. Those rides come in as `car`, and people can change them.
- Photos: iPhones only pass on where a photo was taken when Location is turned on under Options in the photo
  list (iOS 17 and later). Android takes it out of photos given to a website, so people put them in a zip first.
  Nobody has checked this on every phone, so say so if yours is different. The time is always there.
- Files over about 480 MB can't be opened by a browser in one go.
- Google does not document these formats, so they may change.

## Credits

- Town names: [GeoNames](https://www.geonames.org), CC BY 4.0, by way of the npm packages
  `all-the-cities` (MIT) and `cities.json` (CC BY 4.0).
- Older Takeout format: [Location History Format](https://github.com/CarlosBergillos/LocationHistoryFormat) (MIT) was used as a reference.
