# Bubble Popper

A browser bubble shooter with repeatable puzzles, wall shots, combos and a shared SQLite leaderboard. The game and artwork run locally with no build step.

## Play

Aim at a group and release to shoot. The ring shows exactly where the bubble will land. On touchscreens, drag to refine your aim or release below the launcher to cancel. Tap **Next** to swap bubbles. The **?** button opens the rules and optional color symbols.

| Keyboard | Action |
| --- | --- |
| Left and right arrows | Aim |
| Shift + arrows | Aim precisely |
| Space | Shoot |
| S | Swap |
| P or Escape | Pause or resume |

Match at least three bubbles to pop them for 30 points each. Bubbles cut loose from the ceiling are worth 60 each. Consecutive matches build a multiplier up to ×5. Banking off a wall adds another 50%. Each ordinary match charges the pearl, with extra charge for banks and drops. A pearl clears the largest adjacent color group, even a lone bubble.

Misses fill the tide meter. When it fills, a new row pushes the board toward the dashed line. Later levels introduce double rows and tides that arrive after a fixed number of shots. Finish before the first tide for three stars. Clearing a level also pays a bonus for efficiency.

Runs start with nine columns on narrow screens and fifteen on wide screens. Rotating or resizing preserves the current puzzle. Restart from the pause menu to play the same opening on the same board size. Board generation and the shot queue are deterministic for the same sequence of moves.

## Tests

With Node.js 18 or newer, run `node --test tests/engine.test.js`. The tests use the built-in test runner and need no package installation.

## Run

```sh
python3 server.py
```

Open `http://127.0.0.1:8000`.

Scores are saved to `data/highscores.sqlite3`. To share the same score board on your local network, run:

```sh
HOST=0.0.0.0 python3 server.py
```

## Docker

Build and run locally:

```sh
docker compose up -d --build
```

The app listens on `127.0.0.1:8000` on the host. Highscores live in the `buggle-data` Docker volume at `/app/data/highscores.sqlite3`.

## VPS With Nginx

The simplest setup is:

1. Point `bubble.teemu.work` at the VPS.
2. Copy this project to the server.
3. Run `docker compose up -d --build`.
4. Add an nginx site that proxies your domain to the app's local port.
5. Reload nginx.

Example nginx reload:

```sh
sudo nginx -t
sudo systemctl reload nginx
```

If port `8000` is already used by another app, change the left side of the `ports` entry in `docker-compose.yml`, for example `"127.0.0.1:8017:8000"`, and point nginx at `http://127.0.0.1:8017`.
