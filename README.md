# Snake

A polished, dependency-free browser snake game with an editorial arcade look. Eat berries, grow your tail, and try not to bite yourself.

## Run

```bash
npm start
```

Then open <http://127.0.0.1:5173>. Use `PORT=5174 npm start` if that port is busy.

There is no build step and nothing to install. Any static file server pointed at this folder works too.

## Play

- **Steer:** arrow keys or `W A S D`; swipe the board or use the on-screen pad on touch devices.
- **Pause / resume:** `Space` or `P` (the game also pauses when the tab loses focus).
- **New game:** `N`, or the New game button.
- **Sound:** `M`, or the Sound pill in the top bar.

Each berry is worth 10 points and adds one segment. Pace rises every four berries across nine levels. Hitting a wall or your own body ends the run; filling all 21 × 21 cells wins. Your best score and sound preference are saved in `localStorage`.

## Test

```bash
npm test
```

The suite covers the pure game engine in `engine.js`: movement, queued turns, no-reverse and tail-follow rules, wall and self collisions, berry growth, food placement, scoring, level pacing, winning, and restarting.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page structure, HUD, overlay, and touch controls |
| `styles.css` | Responsive styling, motion, and focus states |
| `engine.js` | Pure, framework-free snake rules |
| `game.js` | Canvas rendering, input, sound, persistence, and UI state |
| `server.js` | Tiny Node static server for local play |
| `tests/engine.test.js` | Engine test suite (`node --test`) |
