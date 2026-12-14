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

Classic runs start with nine columns on narrow screens and fifteen on wide screens. Rotating or resizing preserves the current puzzle. Restart from the pause menu to play the same opening on the same board size. Board generation and the shot queue are deterministic for the same sequence of moves.

## Dive map

Tap the level number, choose **Dive map** from the pause menu or open `/?map`. Practice any of the first 25 levels while your Classic run stays paused. **Back to Classic** restores that run in the same tab. Practice starts each level with a fresh score and leaves records and rankings unchanged.

| Classic levels | World | Tactic |
| --- | --- | --- |
| 1–5 | Coral Reef | From level 3, match a burst by color to pop its neighbors. |
| 6–10 | Sunken Ruins | Cut the connections above rocks to drop them. |
| 11–15 | Jellyfish Gardens | Match a bolt to sweep its row. A burst can set off a bolt of another color. |
| 16–20 | Glacial Deep | Pop beside ice or sweep through it to thaw the bubble. Match its color on a later shot. |
| 21 onward | The Abyss | Combine bursts and bolts to cut away supports and thaw ice. |

The aiming guide outlines bubbles that will pop in white and bubbles that will thaw in dashed cyan. Rocks resist both attacks. Classic continues beyond level 25. The map stores your best Classic star rating for each of the first 25 levels on this browser, for a total of 75 stars.

## Daily challenge

Select the gold calendar or open `/?daily`. Your Classic run pauses while you play. The daily puzzle resets at midnight UTC. Everyone gets the same 11-column board, launch position and seeded sequence of colors. Swaps, earned pearls and eliminated colors can change the bubbles you see.

Clear the board in 30 shots or fewer. Each unused shot adds 100 points to the normal clear bonus. Retry as often as you like. A clear counts once per day toward your streak. Share your result via the device share sheet or copy it to the clipboard. The trophy opens the Classic and Daily rankings and **My records**. Records and streaks are local to the browser.

## Score verification

Select **Save score** after a Classic game over or a Daily clear. Python sends the recorded angles and swaps to a bounded Node.js process running the same engine as the browser. Classic also records the launcher height for each shot so rotations replay correctly. The server requires a complete replay and a matching score. It rejects expired daily entries. A classic replay can contain up to 5,000 shots.

SQLite keeps the best verified result per browser for Classic and for each UTC day. Earlier scores remain available under **Classic → View earlier scores**. The first server start creates the new table automatically in the same database. Player IDs are randomly generated in local storage. Replay verification checks legal moves and scoring. It cannot prove who played or prevent automated play or multiple browser identities.

## Tests

Run `node --test tests/*.test.js` and `python3 -m unittest discover -s tests`. The tests use built-in libraries and a temporary database.

## Run

Use Python 3.10+ and Node.js 18+ on the server. Docker includes both runtimes. Local gameplay also works offline by opening `index.html`, with shared rankings disabled.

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
