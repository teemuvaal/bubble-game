const test = require("node:test");
const assert = require("node:assert/strict");
const { Board, DAILY_COLS, DAILY_SHOTS, aimAngle } = require("../engine");
const verify = require("../verify");
const records = require("../records");
const fixture = require("./daily.json");

test("daily board and color bag are shared across viewports and change at UTC midnight", () => {
  const a = new Board(9, fixture.day),
    b = new Board(15, fixture.day);
  assert.deepEqual(a, b);
  assert.equal(a.cols, DAILY_COLS);
  const next = new Board(15, "2026-12-15");
  assert.notDeepEqual(a.grid, next.grid);
  assert.notDeepEqual(a.queue, next.queue);
  assert.equal(new Set(a.queue.slice(0, 5)).size, 5);
});

test("a daily clear is reproducible and has server-calculated accuracy, streak, bonus and stars", () => {
  const result = verify(fixture);
  assert.deepEqual(result, {
    score: fixture.score,
    level: 1,
    shots: 15,
    accuracy: 93,
    bestStreak: 13,
    stars: 3,
    clears: 1
  });
  assert.equal(verify({ ...fixture, cols: 15 }), null);
  assert.equal(verify({ ...fixture, moves: fixture.moves.slice(0, -1) }), null);
  assert.equal(verify({ ...fixture, moves: [...fixture.moves, [0, 0]] }), null);
  assert.equal(verify({ ...fixture, moves: [[0, 0, 21138], ...fixture.moves.slice(1)] }), null);
});

test("a daily puzzle ends at the shot limit unless the last shot clears it", () => {
  const board = new Board(9, fixture.day);
  board.shots = DAILY_SHOTS - 1;
  board.resolve(board.trace(aimAngle(0)));
  assert.equal(board.shotsLeft, 0);
  assert.equal(board.over, true);
  const win = new Board(9, fixture.day);
  win.grid.forEach((row) => row.fill(null));
  win.grid[0][4] = win.grid[0][5] = win.current;
  win.shots = DAILY_SHOTS - 1;
  win.resolve(win.trace(aimAngle(0)));
  assert.equal(win.over, false);
  assert.equal(win.cleared, true);
});

test("classic replay records the launch position before a resize and rejects invalid moves", () => {
  const board = new Board(9);
  while (!board.over) {
    board.origin.y = board.shots % 2 ? 34.321 : 21.234;
    const shot = board.trace(aimAngle(0));
    board.origin.y = 42;
    board.resolve(shot);
  }
  const replay = { cols: 9, day: "", moves: board.history };
  assert.equal(verify(replay).score, board.score);
  for (const bad of [
    [0, 2, 21138],
    [0, 0, 0],
    [0, 0, 100001],
    [10001, 0, 21400],
    [0.2, 0, 21400],
    [0, 0],
    null
  ]) {
    assert.equal(verify({ ...replay, moves: [bad, ...replay.moves.slice(1)] }), null);
  }
});

test("records survive reloads, count successful banks and keep only the best daily result", () => {
  const board = new Board(9, fixture.day);
  const r = records.load(null);
  for (const [code, swap] of fixture.moves) {
    if (swap) board.swap();
    const shot = board.trace(aimAngle(code));
    board.resolve(shot);
    records.update(r, board, shot);
  }
  const restored = records.load(JSON.stringify(r));
  assert.equal(restored.bankShots, 15);
  assert.equal(restored.bankHits, 14);
  assert.equal(restored.streak, 13);
  assert.equal(restored.biggest, 10);
  assert.equal(restored.score, 0);
  assert.equal(restored.bestDaily.score, fixture.score);
  assert.match(records.shareText(restored.bestDaily), /15 shots · 93% accuracy/);
  board.score--;
  records.update(restored, board, {});
  assert.equal(restored.bestDaily.score, fixture.score);
  assert.equal(restored.dailyStreak, 1);
  board.day = "2026-12-15";
  records.update(restored, board, {});
  assert.equal(restored.dailyStreak, 2);
  assert.equal(records.streak(restored, "2026-12-16"), 2);
  assert.equal(records.streak(restored, "2026-12-17"), 0);
  board.day = "2026-12-17";
  records.update(restored, board, {});
  assert.equal(restored.dailyStreak, 1);
  assert.equal(restored.longestDaily, 2);
});
