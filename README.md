# DAX or Die + HTML to Text

The site's home page is the DAX or Die game (below). Skyline Swing is at `/swing.html`, and the HTML to Text tool is at `/html-to-text.html`.

## HTML to Text

Upload an HTML file and get its source code as plain text you can copy, paste or download.
Every upload is saved to a history you can open from any PC, protected by a password.

Hosted on Netlify: the page is in `public/`, the API is a Netlify Function
(`netlify/functions/files.mjs`), and files are stored in Netlify Blobs.

## Deploy to Netlify

1. In Netlify, choose **Add new site → Import an existing project** and pick this GitHub repository.
   The settings in `netlify.toml` are picked up automatically (no build command needed).
2. Go to **Site configuration → Environment variables** and add `APP_PASSWORD` with a strong password.
3. Trigger a redeploy (**Deploys → Trigger deploy**) so the function sees the password.
4. Open `/html-to-text.html`, enter the password, and start uploading.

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

## DAX or Die (Power BI hangman game)

Open the site's home page. Take a selfie (or upload a photo), then answer
60 shuffled multiple-choice Power BI questions. Every wrong answer knocks a bar out of the bar chart
you're standing on; five wrong answers and you hang, with absurd causes of death popping up.

- Sound effects are generated in the browser (no audio files); the 🔊 button mutes them.
- Scores go to a shared leaderboard (`/api/scores`, Netlify Function `netlify/functions/scores.mjs`,
  stored in the `dax-or-die-scores` Netlify Blobs store). It needs no password; the top 200 are kept.
- Your photo stays in your browser. Only a small 72×72 thumbnail is saved with your score.
- Questions and death messages are the `QUESTIONS` and `DEATHS` lists in `public/index.html`.
- Scores are worked out in the browser, so a determined player could fake one.

## Skyline Swing (web-swinging game)

Open `/swing.html`. Swing around a 3D city at sunset with an original web-slinging hero.

- **Free roam:** collect 60 gold tokens. **Ring race:** fly through 12 rings in order; times go to a
  shared leaderboard (`/api/race-times`, Netlify Function `netlify/functions/race-times.mjs`,
  Netlify Blobs store `skyline-race-times`).
- The city and race course come from a fixed random seed, so everyone races the same course.
- Mouse and keyboard on a computer, on-screen stick and buttons on a phone.
- 3D graphics use three.js r128 (MIT licence), served from `public/vendor/`.
