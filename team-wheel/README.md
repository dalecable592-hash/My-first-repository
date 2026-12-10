# Team Spin Wheel

Each player types their name and spins once to land on team T1 or T2.
The leaderboard is shared: everyone who opens the site sees the same teams.

- Taahir, Rodney and Chris always land on T1; Dale and Shade always land on T2
  (set in `lib/players-handler.mjs`, `FIXED`). Everyone else goes to the smaller team.
- The team is decided on the server, and each name can only spin once.

## Deploy as a new Netlify site

1. In Netlify, choose **Add new site → Import an existing project** and pick this repository
   and the branch with this folder in it.
2. Under **Build settings**, set **Base directory** to `team-wheel`.
   Leave the build command empty; `team-wheel/netlify.toml` sets the rest.
3. Deploy. Then go to **Site configuration → Environment variables**, add `ADMIN_PASSWORD`,
   and redeploy. That password lets you clear the leaderboard from the page.

Netlify Blobs (where the leaderboard is stored) needs no setup.

## Run locally

```sh
cd team-wheel
npm install
ADMIN_PASSWORD=secret npm run dev   # http://localhost:8888
npm test
```
