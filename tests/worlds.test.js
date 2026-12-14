const test = require("node:test");
const assert = require("node:assert/strict");
const { Board, ROCK, PEARL, aimAngle, worldIndex } = require("../engine");
const verify = require("../verify");
const records = require("../records");
const straight = -Math.PI / 2;

function emptyBoard() {
  const b = new Board(9);
  b.grid.forEach((row) => row.fill(null));
  return b;
}

test("Classic introduces specials in stages and keeps the daily board plain", () => {
  assert.equal(worldIndex(40), 4);
  assert.ok(new Board(9, "2026-12-14").specials.flat().every((kind) => !kind));
  for (const cols of [9, 15]) {
    const b = new Board(cols);
    for (let level = 1; level <= 25; level++) {
      b.level = level;
      b.startLevel();
      const kinds = b.specials.flat();
      const rocks = b.cells().filter((p) => p.color === ROCK && b.specials[p.r][p.c] !== "anchor");
      assert.equal(kinds.includes("burst"), level >= 3);
      assert.equal(kinds.includes("bolt"), level >= 11);
      assert.equal(kinds.includes("ice"), level >= 16);
      assert.equal(rocks.length > 0, (level >= 6 && level <= 10) || level >= 21);
      assert.ok(rocks.every((p) => p.r > 0));
      assert.ok(b.current !== ROCK && b.next !== ROCK);
      if (level >= 21) {
        const bolt = b.cells().find((p) => b.specials[p.r][p.c] === "bolt");
        assert.ok(b.neighbors(bolt.r, bolt.c).some(([r, c]) => b.specials[r][c] === "burst"));
      }
    }
  }
});

test("preview chains into another color once, thaws ice and drops unsupported rocks", () => {
  const b = emptyBoard();
  b.grid[0] = [1, 2, 3, 1, 1, 2, 2, 2, 3];
  b.specials[0][4] = "burst";
  b.specials[0][5] = "bolt";
  b.specials[0][7] = "ice";
  b.grid[1][0] = ROCK;
  b.current = 1;
  const before = JSON.stringify(b);
  const shot = b.trace(straight);
  assert.deepEqual(b.trace(straight), shot);
  assert.equal(JSON.stringify(b), before);
  assert.deepEqual(
    shot.triggers.map((p) => p.kind),
    ["burst", "bolt"]
  );
  assert.deepEqual(
    shot.thaw.map((p) => p.c),
    [7]
  );
  assert.equal(shot.pops.length, 9);
  assert.equal(new Set(shot.pops.map((p) => p.r * b.cols + p.c)).size, 9);
  const result = b.resolve(shot);
  assert.equal(result.points, 330);
  assert.deepEqual(
    result.drops.map((p) => p.color),
    [ROCK]
  );
  assert.deepEqual(
    b.cells().map((p) => p.color),
    [2]
  );
  assert.ok(b.specials.flat().every((kind) => !kind));
});

test("ice blocks a match until a neighboring pop, including a pearl, thaws it", () => {
  const b = emptyBoard();
  b.grid[0][3] = b.grid[0][4] = b.current = 1;
  b.specials[0][4] = "ice";
  assert.equal(b.trace(straight).pops.length, 0);
  b.current = PEARL;
  const shot = b.trace(straight);
  assert.equal(shot.thaw.length, 1);
  b.resolve(shot);
  assert.equal(b.grid[0][4], 1);
  assert.equal(b.specials[0][4], null);
  b.current = 1;
  b.resolve(b.trace(straight));
  assert.equal(b.trace(straight).pops.length, 3);
});

test("tides preserve markers and never grow or load new rocks", () => {
  const b = emptyBoard();
  b.grid[0][3] = 2;
  b.grid[1][3] = ROCK;
  b.specials[0][3] = "ice";
  const { x } = b.center(0, 3);
  b.rise(1);
  assert.ok(b.grid[0].every((color) => color === 2));
  assert.ok(b.specials[0].every((kind) => !kind));
  assert.equal(b.center(1, 3).x, x);
  assert.equal(b.specials[1][3], "ice");
  assert.equal(b.pick(), 2);
});

test("the server can replay a Classic run through its first burst", () => {
  const b = new Board(9);
  b.origin.y = 30;
  // Recorded aim codes for the opening two boards and a level 3 burst.
  const codes = [
    -9706, -5588, 5588, -9706, -9412, -8824, -9706, -10000, -10000, -9706, -9118, -10000, -8824, 7647, -7941,
    -8529, -8235, -8824, -6765, -9706, -5000, -10000, -10000, -9706, -9706, -7353, -10000
  ];
  let shot;
  for (const [i, code] of codes.entries()) {
    if (b.cleared) {
      b.level++;
      b.startLevel();
    }
    if ([1, 14, 20, 26].includes(i)) b.swap();
    shot = b.trace(aimAngle(code));
    b.resolve(shot);
  }
  assert.equal(shot.triggers[0].kind, "burst");
  for (let i = 0; i < 10 && !b.over; i++) b.resolve(b.trace(straight));
  assert.ok(b.over);
  const replay = verify({ cols: b.cols, moves: b.history });
  assert.equal(replay.level, 3);
  assert.equal(replay.score, b.score);
});

test("only Classic saves the best star rating and practice leaves records intact", () => {
  const progress = records.load(null);
  const b = new Board();
  b.level = 12;
  b.cleared = true;
  const shot = { bank: true, pops: [{}] };
  b.practice = true;
  assert.deepEqual(records.update(progress, b, shot), []);
  assert.deepEqual(progress, records.load(null));
  b.practice = false;
  for (const tides of [1, 0, 2]) {
    b.tides = tides;
    records.update(progress, b, shot);
  }
  assert.deepEqual(records.load(JSON.stringify(progress)).stars, { 12: 3 });
});
