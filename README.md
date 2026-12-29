<p align="center">
  <a href="https://challabhanuteja.github.io/TripToon/"><img src="images/icon.svg" width="72" alt=""></a>
</p>
<h1 align="center">TripToon</h1>
<p align="center">Turn your trip into a cartoon map video, right in your browser.<br>Free. No sign-up, nothing to install.</p>
<p align="center"><b><a href="https://challabhanuteja.github.io/TripToon/">Make your video</a></b></p>
<p align="center">
  <img src="images/demo.webp" width="320" alt="A train, a motorbike, a boat and a plane take turns following a made-up trip around South India, and the video ends on the whole route">
</p>
<p align="center"><sub>A made-up trip, shown at double speed. Map © OpenStreetMap, OpenMapTiles, OpenFreeMap.</sub></p>

## How to use it

1. **Add your places.** Type a name, pick a spot on the map, or open your Google Maps Timeline file.
   No Timeline? Press "Use my photos" and pick a photo or two from each place.
2. **Pick how you travelled.** Car, motorbike, bicycle, auto rickshaw, bus, train, plane, boat or on foot.
3. **Press "Make my video".** You get an MP4 to post wherever you like: tall, square or wide.
   Every vehicle has its own sound, and the speaker button turns sound off.

**Trip from your photos:** phones save where and when each photo was taken, and TripToon turns that into places in
the right order, with a photo at each. On an iPhone, tap Options in the photo list and turn on Location. Android hides
photo places from websites, so put the photos in a zip first (Files by Google > select > Compress). The page shows the steps.
Photos sent through chat apps have usually lost their place.

**Photos:** tap the camera next to a place and pick up to three photos. They pop up in the video when you
get there. iPhone photos (HEIC) work too. In a year recap they show smaller. A short video with many photos
shows fewer of them.

**Year recap:** open your whole Timeline file, untick any trip you want to leave out, and get your year in
one minute. It ends with a card: how many trips, places and kilometres, what you used most, and your
traveller type, such as "Coast Hopper" or "Rail Rover". Under "Video options" you can let all trips set off together.

**Distance:** each time you reach a place, the video shows how far you came, such as "+126 km". It is the
road distance where your trip follows roads. In the year recap it adds up for each trip.

**Dark look:** the moon or sun button at the top changes the page, which otherwise follows your device.
The video has its own choice, "Video colours" under "Video options", and is light until you change it.

**Length:** slide it from 30 seconds to 5 minutes under "Video options". In a longer video the camera
rides closer to the vehicle. The page shows the length you will really get, because a very short trip
can't fill 5 minutes. Longer videos take longer to save.

Not sure where to start? Press "See an example" on the page. You can rename or remove
any place at any time. Drag its red dot to change the order, or press + between two places to add one there. TripToon works best in an up-to-date Chrome or Edge on a computer.

If you like it, a star helps other people find it.

## Want to help?

Everyone is welcome, with or without code.

- [Report something broken](https://github.com/challabhanuteja/TripToon/issues/new?template=bug.yml)
- [Suggest an idea](https://github.com/challabhanuteja/TripToon/issues/new?template=idea.yml)
- [Change something yourself](CONTRIBUTING.md): the guide takes you through it step by step

Issues are public, so please never attach your real Timeline file.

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

## Check it before you push

A push to `main` goes straight to the live site, so run this first. It takes about a minute, goes
through the whole app in a real browser and needs no internet:

```bash
npm install --no-save playwright && npx playwright install chromium   # once
node tools/check.mjs                                                  # add --quick to skip saving a video
node tools/check.mjs https://challabhanuteja.github.io/TripToon/      # the live site
```

## Put your own website name in the video

Edit the three lines at the top of [`config.js`](config.js). `CODE_URL` is where "See the code" leads. `SITE_URL` is the small sign-off at the
end of every video. The title, picture and links shown when your page is shared are at the top of
[`index.html`](index.html).

## What is where

| File | Job |
|---|---|
| `js/app.js` | The page: list of places, pop-ups, player |
| `js/film.js` | The film as a pure function of time: camera, vehicle, scenes |
| `js/recap.js` | The film of a whole year, used when a trip has `recap` |
| `js/year-card.js` | The card at the end of a recap: the numbers of the year, and the rules for the traveller type |
| `js/stage.js` | Draws one frame |
| `js/stage-later.js` | Lets the page work while the map and 3D libraries still load |
| `js/vehicles.js` | The nine 3D vehicles, built from shapes in code. After changing one, run `tools/make-pictures.mjs` |
| `js/vehicle-list.js` | Names and button pictures of the vehicles |
| `js/routes.js` | Roads, flight paths and curves |
| `js/sea.js` | Finds a way over the sea for boats |
| `js/search.js` | Online place search |
| `js/look.js` | The colours of the video, light and dark. Whatever draws in the video takes them from `stage.look` |
| `js/mapstyle.js` | The layers of the map. After changing its look, run `tools/make-pictures.mjs` |
| `js/photos.js` | Makes photos small, keeps them in the browser and draws them |
| `js/sound.js` | The sound of each vehicle, for the preview and the video. Some are made in code; the recordings in `sounds/` are public domain |
| `js/exporter.js` | Saves the MP4 frame by frame with WebCodecs |
| `images/` | Icon, share picture and the demo above |
| `timeline-importer/` | Google Maps Timeline importer, trips from photos, offline town search, trip editing |

A trip is `{ title, stops: [{ id, name, lat, lng, arrive?, depart? }], legs: [{ from, to, vehicle }] }`. A stop can also have `photos`, a list of ids of pictures kept in the browser.
Vehicles: `car`, `bike` (motorbike), `bicycle`, `auto`, `bus`, `train`, `plane`, `boat`, `walk`.

## Privacy

The Timeline file is read in the browser and is never uploaded or kept. The trip made from it is remembered
in that browser only, until "Start again" is pressed or another trip replaces it. For a Timeline trip that includes when each
place was visited and which place is home (as its town). Choices such as length, quality and colours are remembered there too. A welcome says this on the first visit, and "Your privacy" on the page
opens it again. Its text is in `js/app.js`; keep it true when you change what the site does.

Photos you use to build a trip are read in the browser as well, and their exact places are not kept: like in a Timeline
trip, places move to the middle of their town, or a bit away on a trip inside one town.

Photos stay in that browser too, as small copies without hidden details such as where they were taken.
Removed photos are deleted about a minute later, or when the page is opened again.

What goes out: requests for map pieces (the first ones as soon as the page opens, later ones around the route), the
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
Mediabunny (MPL-2.0) with its AAC sound encoder (MPL-2.0, contains FFmpeg code under LGPL 2.1 or later), libheif (LGPL-3.0) for opening iPhone photos, [source](https://github.com/catdad-experiments/libheif-js), Baloo 2 font (SIL OFL 1.1), Natural Earth data (public domain),
GeoNames town list (CC BY 4.0). Licence texts are in `vendor/` and `fonts/`.
