# HTML to Text

Upload an HTML file and get its source code as plain text you can copy, paste or download.
Every upload is saved to a history you can open from any PC, protected by a password.

Hosted on Netlify: the page is in `public/`, the API is a Netlify Function
(`netlify/functions/files.mjs`), and files are stored in Netlify Blobs.

## Deploy to Netlify

1. In Netlify, choose **Add new site → Import an existing project** and pick this GitHub repository.
   The settings in `netlify.toml` are picked up automatically (no build command needed).
2. Go to **Site configuration → Environment variables** and add `APP_PASSWORD` with a strong password.
3. Trigger a redeploy (**Deploys → Trigger deploy**) so the function sees the password.
4. Open the site, enter the password, and start uploading.

Netlify Blobs needs no setup; it is enabled automatically for the site.

## Run locally

```sh
npm install
APP_PASSWORD=secret npm run dev   # http://localhost:8888
```

The local server keeps files in memory only, so history is lost when it stops.

## Limits

- Files up to 5 MB each.
- One shared password; anyone who has it can see and delete the history.

## Paintball Pop-Up game

`public/paintball/` is a small browser game: a face pops up from behind tires, barrels and
crates (or runs between them) and you tag it with paint. Open `public/paintball/index.html`
through any static server, or visit `/paintball/` on the deployed Netlify site.
To use a different target, replace `public/paintball/face.png` with a cut-out face PNG (transparent background).

## Paintball Arena (first-person, Red vs Blue)

`public/fps/` is a first-person team paintball game for computers, played in 2-minute rounds.
Open `/fps/` on the deployed site, create a room, and send the link to friends.

- Players connect **directly to the host's browser** (WebRTC). Netlify only does matchmaking through
  the function at `/api/fps` (`netlify/functions/fps.mjs`, logic in `lib/fps-signal.mjs`), which stores
  connection offers in Netlify Blobs. The host must keep their tab open during play.
- Some strict networks (certain work/school Wi-Fi or mobile carriers) block direct connections; a player on
  one of those may fail to join. Switching to another network or a phone hotspot usually fixes it.
- Players pick a face (two presets in `public/fps/faces/`, or upload their own photo, which stays in the game).
- Three.js is vendored in `public/fps/vendor/`, so nothing loads from outside the site.
- Test locally with `PORT=8888 node test/dev-server.mjs` and open `http://localhost:8888/fps/` in two browser windows.
