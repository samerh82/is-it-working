# Add Weight or Stay

**Try it:** https://app.addweightorstay.workers.dev

An independent companion app for [Hevy](https://www.hevyapp.com). It reads the workouts you already log and shows, lift by lift, whether to **add weight, stay or go lighter**, with the reason. Not made or endorsed by Hevy.

- **Why?** on every lift: the rule, the exact sets it used, and what the data can't tell.
- **It says when it doesn't know.** One session, or an assisted lift: no number.
- **It proposes a rep range** for each lift from what you train for (strength, powerbuilding or hypertrophy), the kind of lift and how big one weight step is, with the reason. The range you set in your Hevy routine, or here, always comes first.
- **Send to Hevy, and Undo.** Tick the weights, see old and new side by side, and save them in your routine. Undo puts the old ones back. Nothing changes in Hevy unless you press Send.
- **No database.** No AI, no ads, no tracking.

## The rules

| What you did | Next time |
|---|---|
| Every set at your top weight reached the top of the range | One step up |
| Some sets are still under it | Same weight, add reps |
| First set under the range, once | Same weight: one off day proves nothing |
| First set under the range, twice in a row at the same weight | About 10% lighter |
| Low reps after a jump of more than 10%, or after 21 days off | Same weight |
| More weight earned, but 21 or more days ago | Repeat the old weight first |

All in [`public/engine.js`](public/engine.js): plain arithmetic on your own workouts, never compared with other people's. Bodyweight, timed, cardio and assisted exercises are not covered.

## Your data

The server is one small Cloudflare Worker ([`src/worker.js`](src/worker.js)). Your Hevy connection sits in an encrypted cookie in your own browser. Workouts and routines pass through to the page and are not stored; notes, photo links and profile details are dropped on the way. Settings and the old weights for Undo stay in your browser. Permissions: `read-workout`, `modify-routine` (reads the rep ranges, saves the weights you send) and `read-profile` (for kg or lbs).

Hevy replaces a whole routine on every save. So the Worker reads it fresh, stops if it changed since you looked, changes only the weights, saves, reads it back and compares everything ([`public/routine.js`](public/routine.js)).

## Run it

Needs Node 22 or newer. The demo and tests use a made-up Hevy, so no account or key is needed.

```
npm install
npm test
npm run demo
node tests/browser-check.js
```

To deploy your own: create an OAuth app at [developers.hevy.com](https://developers.hevy.com) with the redirect address `https://<your address>/oauth/callback`, set the secrets named in `wrangler.toml` with `npx wrangler secret put`, then `npm run deploy`. Sending is off until the variable `SEND` is `on`.
