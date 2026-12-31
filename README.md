# Is My Workout Working?

**Try it:** https://app.isitworking.workers.dev

An independent companion app for [Hevy](https://www.hevyapp.com). It answers two questions from what you already log: **is my workout working, and what do I lift next?** Not made or endorsed by Hevy.

## Is my workout working?

Your body weight alone can't tell muscle from fat. Your lifts, your body weight and **your waist** together can say a lot more. The app puts the three side by side and gives one plain answer and **one thing to change**:

| Lifts | Waist | Answer |
|---|---|---|
| Up | The same | Yes: the best everyday sign of muscle |
| Up | Smaller | Yes: stronger while losing fat, even if the scale does not move |
| Up | Bigger | Yes, but part of the new weight is fat. Fine on purpose; if not, eat a little less |
| Steady | Smaller, or weight going down slowly | Yes: you keep your muscle |
| Steady or down | Weight going down fast | Eat a little more, or lose it more slowly |
| Several drop at once | | You look tired: take an easy week |

**No waist numbers?** One question replaces them for now: compared with 2 months ago, are your trousers looser, the same, or tighter?

**When it is not working, it says why**, from your own log: fewer workouts than before, or a muscle whose lift does not move and gets too few sets ("Your back gets only 3 sets a week. Make it 6."). It also shows what the answer would have been 4 weeks ago, and what changed since.

The example has two made-up lifters: one it works for, and one who is stuck.

**How often is it wrong?** Measured on made-up lifters with known progress (`node tests/sim.js`): someone who gains nothing is told "Yes" in 1 to 3% of cases, 7% with very uneven days. Real progress of 4% a month is found every time, 2% a month in 60 to 77%. When it can't tell, it says "Holding" and how much can be chance.

It says "too early" when there is too little to go on, ignores changes smaller than the measuring error, and does not count a sudden jump on a lift as strength: that is usually another machine. All in [`web/working.js`](web/working.js).

## Your next weights

- **Your last workout next to your next one** for every lift, one card per routine, with the reason, the exact sets it used, and what the data can't tell.
- **Only the routines you use now.** One you last did over 4 weeks before your latest workout moves to a closed list at the bottom.
- **Back after a break:** lighter with fewer sets, then step by step to your normal weight.
- **It proposes a better rep range** when one weight step is too big for yours.
- **Send to Hevy, and Undo.** Tick the weights (and a new rep target, if you picked one), see old and new side by side, and save them in your routine. If you like, with warm-up sets for your first push, pull and leg lift. Nothing changes in Hevy unless you press Send.
- **No database.** No AI, no ads, no tracking.

## The rules

| What you did | Next time |
|---|---|
| Every set at your top weight, as many as your routine has, reached the top of the range | One step up |
| The same, and you already raised it in your routine | Your number, not ours |
| Some sets are still under it | Same weight, add reps |
| First set under the range, once | Same weight: one off day proves nothing |
| First set under the range, twice in a row at the same weight | About 10% lighter |
| The same, but the next lighter weight is over a quarter less, or the range is only our guess and the weight is new to you | Same weight, add reps |
| One rep short in a range that starts at 10 or more | Not counted as a miss |
| Twice in a row far under your own target (15 to 30, and you do 9) | It asks which reps you want, before it says go lighter |
| Low reps after a jump of more than 10%, or after 21 days off | Same weight |
| More weight earned, but 21 or more days ago | Repeat the old weight first |
| 10 days or more without any training | 5 to 30% lighter by the length of the break, then back in steps |

All in [`web/engine.js`](web/engine.js): plain arithmetic on your own workouts, never compared with other people's. Bodyweight, timed, cardio and assisted exercises are not covered.

## Your data

The server is one small Cloudflare Worker ([`src/worker.js`](src/worker.js)). Your Hevy connection sits in an encrypted cookie in your own browser. Workouts, routines, body weight and waist pass through to the page and are not stored; notes, photo links and profile details are dropped on the way. Settings, measurements you type in and the old weights for Undo stay in your browser. Permissions: `read-workout`, `read-exercise` (which muscles an exercise trains), `read-body-measurement` (body weight and waist only), `modify-routine` (reads the rep ranges, saves the weights and rep targets you send) and `read-profile` (for kg or lbs).

Hevy replaces a whole routine on every save. So the Worker reads it fresh, stops if it changed since you looked, changes only the weights and rep targets you ticked, saves, reads it back and compares everything ([`web/routine.js`](web/routine.js)).

## Run it

Needs Node 22 or newer. The demo and tests use a made-up Hevy, so no account or key is needed.

```
npm install
npm test
npm run demo
node tests/browser-check.js
```

To deploy your own: create an OAuth app at [developers.hevy.com](https://developers.hevy.com) with the redirect address `https://<your address>/oauth/callback`, set the secrets named in `wrangler.toml` with `npx wrangler secret put`, then `npm run deploy`. The variable `SEND` in `wrangler.toml` turns sending on or off.
