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

Match at least three bubbles to pop them for 30 points each. Bubbles cut loose from the ceiling are worth 60 each. Banking off a wall adds another 50%. Each ordinary match charges the pearl, with extra charge for banks and drops. A pearl clears the largest adjacent color group, even a lone bubble.

**Fever** starts on your fifth consecutive match in Classic or practice. The meter under Combo fills with each hit. Keep matching to raise the multiplier from ×5 to ×8. A miss resets it to ×1. Take as long as you like to aim. Daily retains its ×5 cap.

Misses fill the tide meter. When it fills, a new row pushes the board toward the dashed line. Later levels introduce double rows and tides that arrive after a fixed number of shots. Finish before the first tide for three stars. Clearing a level also pays a bonus for efficiency.

Classic runs start with nine columns on narrow screens and fifteen on wide screens. Rotating or resizing preserves the current puzzle. Restart from the pause menu to play the same opening on the same board size. Board generation and the shot queue are deterministic for the same sequence of moves.

## Profile and rewards

Tap the score or open `/?profile` to see your rank, XP and ten achievements. Each badge unlocks a title and a cosmetic. In **Styles**, choose a bubble finish, launcher, particle effect and title independently. Your choices leave aim, collision, shot order and scores unchanged.

| Action | XP |
| --- | ---: |
| Make a match in Classic or Daily | 2 |
| Bank that shot | +3 |
| Earn a new Classic star | 40 |
| Earn a new skill star | 60 |
| Clear the Daily for the first time that day | 50 |

Eight ranks run from Reef Rookie to Reef Legend. Existing local records count toward progress. When earlier versions have no total match count, the game uses the larger of successful bank shots and best streak as a starting point. The longest Daily streak supplies the initial Daily clear count. A win against the Kraken in Classic unlocks Kraken Slayer.

## Install and resume

Load the game online over HTTPS or localhost. Go to **My profile → Settings** and wait for **Ready for offline play**. Select **Install Bubble Popper** when offered, or use the browser's install menu. In Safari on iPhone or iPad, use **Share → Add to Home Screen**. Fullscreen and optional haptic feedback appear on supported devices.

The app caches the game, font and artwork. You can play offline, including the Daily puzzle using your device's UTC date. Shared scores need a connection. Reconnect before saving a score and submit Daily scores before the UTC day changes.

After each settled shot, swap or mode change, the browser saves your run. Reopening the game rebuilds the board from those moves, including suspended runs, without awarding progress again. A shot interrupted in flight returns to the last settled position. Expired Daily games give way to the paused run beneath them. Preferences, records and runs live in browser storage on that device. Clearing site data removes them.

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

### Boss battles

At levels 5, 10, 15, 20 and 25, drop all the gold anchors to defeat the boss. You can leave other bubbles behind. Gold outlines preview which anchors a shot will drop. Each drop resets the boss's attack countdown, even on the last shot before an attack.

Clawdia and Baron Puff push down a row with Surge. Queen Bloom and Frostfin use Frost to freeze a bubble. The Kraken combines both attacks in Maelstrom. The tide meter still fills on misses. Try a boss directly by picking its portrait on the map.

## Skill challenges

Select **Skills** or open `/?skills`. Each challenge has a fixed board, launch position and shot sequence across devices. The puzzles use a shot budget instead of tides or pearls. Swap with **Next** and retry with **↻**. A red × warns that firing will break a rule.

| Challenge | Objective | Shots | Three-star par |
| --- | --- | ---: | ---: |
| Bank Shot Academy | Bounce every shot off a wall and clear the board. | 5 | 3 |
| Precision Dive | Cut the narrow supports and clear the formation. | 5 | 3 |
| Chain Reaction | Activate all three special bubbles in one shot. | 3 | 1 |
| Rescue Mission | Drop both fish while keeping both heart bubbles attached. | 4 | 2 |

Finish at or under par for three stars. Each extra shot costs a star. Your best ratings are saved locally, separately from Classic stars and leaderboard scores. **Back to Classic** returns to the paused run.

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

When releasing changes to cached files, increment the version in `sw.js` and the matching asset query versions in `index.html`. Add any new offline assets to the worker's file list. The next worker takes over once all tabs and installed app windows using the previous version close.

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
