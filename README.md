# Golfle

One hole of golf a day, at sunset in Miami. **[Play today's hole](https://ramseskamanda.github.io/golfle/)**

Everyone gets the same hole each day, built from the date. Your first round counts; after that it's practice. Share your card when you hole out.

## How to play

- **Aim:** drag sideways (or ← →).
- **Swing:** pull down and let go (or hold Space). Pull past 100% to overswing for a few more yards and a slice. Max it out and you'll shank it.
- **Shape the shot:** tap the shape line, or hold A (draw), D (fade), W (high) or S (low) as you swing.
- **Clubs:** tap the club line (or ↑ ↓). Each club shows its usual carry; the lie, the wind and the shape do the rest.

## How it's made

Hand-written JavaScript on a 320×180 canvas: no dependencies, no build step, no images, fonts or sound files.

- **The view:** each screen row of ground is one distance from the camera, so the course renders row by row, about 1 ms a frame. The sky, the bay and the city across it are drawn too.
- **The golfer:** capsules posed in 3D and lit from behind by the sunset, so the backswing follows your finger smoothly.
- **The ball:** a fixed 1/120 s step using only arithmetic and square roots, which every engine rounds the same way, so a shot replays identically anywhere. A round in progress is saved as its inputs and replayed on reload.
- **The hole:** generated from the day's number. Every layout is checked for fairness before it's used.
- **Sounds:** synthesised as they play.
- **The README card:** [`tools/card.mjs`](tools/card.mjs) draws today's hole with the same code and packs it into a small animated SVG, about 15 KB. A GitHub Action in [ramseskamanda/ramseskamanda](https://github.com/ramseskamanda/ramseskamanda) runs it every day at midnight UTC.

## Run it locally

ES modules need a server, not `file://`:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.
