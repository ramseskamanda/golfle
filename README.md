# Golfle

One hole of golf a day, at sunset in Miami. **[Play today's hole](https://ramseskamanda.github.io/golfle/)**

Everyone gets the same hole each day, built from the date. **On Sundays the hole is real:** one hole from a course somewhere in the world, drawn from OpenStreetMap. It might be yours. Your first round counts; after that it's practice. When you hole out, share your score as text or as a picture of the finished hole, and keep a streak going.

## How to play

- **Aim:** drag sideways (or ← →).
- **Swing:** pull down and let go (or hold Space). Pull past 100% to overswing for a few more yards and a slice. Max it out and you'll shank it.
- **Shape the shot:** tap the shape line, or hold A (draw), D (fade), W (high) or S (stinger: starts low and climbs late) as you swing.
- **Clubs:** tap the club line (or ↑ ↓). Each club shows its usual carry; the lie, the wind and the shape do the rest.
- **Read the map.** Most holes dogleg where the drives land, with trouble through the corner and trees guarding the inside, often hiding the flag. Cut the corner high, bend a shot round it, or lay up.

The icons at the top open how to play, your stats (streaks, average, score chart, the countdown to the next hole) and a menu with sound, high-contrast share squares and the archive of past holes.

## How it's made

Hand-written JavaScript on a 320×180 canvas: no dependencies, no build step, no images, fonts or sound files.

- **The view:** each screen row of ground is one distance from the camera, so the course renders row by row in 1–3 ms a frame. The sky, the bay and the city across it are drawn too. The game picks its own pixel grid to fill any window, landscape or portrait, with whole device pixels per game pixel.
- **The golfer:** capsules posed in 3D and lit from behind by the sunset, so the backswing follows your finger smoothly.
- **The ball:** a fixed 1/120 s step using only arithmetic and square roots, which every engine rounds the same way, so a shot replays identically anywhere. A round in progress is saved as its inputs and replayed on reload.
- **The hole:** generated from the day's number: doglegs, groves of broad trees, ponds, creeks, bunkers, the bay. Every layout is checked for fairness before it's used: a clear tee shot, somewhere to lay up short of each corner and an open way home.
- **Sounds:** synthesised as they play.
- **The README card:** [`tools/card.mjs`](tools/card.mjs) draws today's hole with the same code and packs it into a small animated SVG, about 15 KB. A GitHub Action in [ramseskamanda/ramseskamanda](https://github.com/ramseskamanda/ramseskamanda) runs it every day at midnight UTC.

## Sunday holes and their data

[`tools/real.mjs`](tools/real.mjs) imports them. It looks in a few dozen cities for public courses with at least nine mapped holes, skipping courses tagged private and a short list of famous championship venues. It converts the most interesting holes to Golfle's format: tee, fairways, green, pin, bunkers, water and trees, turned to play into the sunset. They're saved in [`js/real/`](js/real/): a small index plus one file per hole, so a Sunday downloads only its own. The index is only ever appended to, so each past Sunday keeps its hole.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database Licence](https://opendatacommons.org/licenses/odbl/). The hole data in `js/real/` is shared under the same licence. Golfle is not affiliated with any of the courses.

## Run it locally

ES modules need a server, not `file://`:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.
