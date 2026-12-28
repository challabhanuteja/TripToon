# Help make TripToon better

Thank you for being here! You don't have to write code to help, and small changes are welcome.

> **Keep your own trips private.** Everything on GitHub is public. Never attach or commit your real
> Google Timeline file, because it shows where you live and everywhere you have been. Use the made-up
> files in [`timeline-importer/samples/`](timeline-importer/samples) instead.

## Without code

- **Something broken?** [Report it](https://github.com/challabhanuteja/TripToon/issues/new?template=bug.yml).
- **Have an idea?** [Suggest it](https://github.com/challabhanuteja/TripToon/issues/new?template=idea.yml).
- **Have a phone?** Make a video on it and report anything odd. Real iPhones and Android phones help most.

## With code

It is plain JavaScript with no build step. You need [Node.js](https://nodejs.org) 22 or newer and Git.

For anything bigger than a small fix, please [suggest it](https://github.com/challabhanuteja/TripToon/issues/new?template=idea.yml)
first, so you don't spend time on something that won't fit.

1. **Fork** the repository with the button at the top right on GitHub. Then get your copy and make a branch:

   ```bash
   git clone https://github.com/YOUR-NAME/TripToon.git
   cd TripToon
   git switch -c my-change
   ```

2. **Start it**, and open the address it prints:

   ```bash
   npx serve
   ```

3. **Make your change.** The README says [what is where](README.md#what-is-where).

4. **Check it.** This goes through the whole app in a real browser, then tests the Timeline importer:

   ```bash
   npm install --no-save playwright && npx playwright install chromium   # only the first time
   node tools/check.mjs
   node --test
   ```

5. **Send it.** Commit, push your branch, and open a pull request. Say what changed and why. If it changes how
   something looks, add a picture or a short video of a made-up trip.

Bhanu, who runs TripToon, looks at every pull request before it goes in, so an answer can take a while.
Once a change is merged it goes straight to the [live site](https://challabhanuteja.github.io/TripToon/),
which is why step 4 matters.

## What fits TripToon

- **Simple first.** A child should be able to use it. One good default beats three new settings.
- **Private.** Timeline files and photos never leave the browser. The page only talks to the map, road and search
  services listed in the [README](README.md#free-services-and-their-rules), and those get no more than they need.
- **Free.** No accounts, no keys and no paid services.
- **Quick.** The page opens fast and a video saves fast, also on a slow phone. Keep new files small.
- **Free to share.** Only add sounds, pictures and code whose licence allows it, and say where they come from.
  Sounds must be public domain (CC0), so nobody has to credit them in their video.

Be kind and patient with each other. Everyone was new once.

By sending a change, you agree to share it under the project's [MIT licence](LICENSE).
