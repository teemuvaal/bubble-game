const test = require("node:test");
const assert = require("node:assert/strict");
const { Board, LINE, STEP, PEARL, MARGIN, levelConfig } = require("../engine");

const straight = -Math.PI / 2;

test("opening shots repeat without aim previews consuming the queue", () => {
  for (const cols of [9, 15]) {
    const a = new Board(cols),
      b = new Board(cols);
    for (let i = 0; i < 80; i++) a.trace((-Math.PI * i) / 80);
    a.swap();
    a.swap();
    assert.deepEqual(a, b);
    const shot = a.trace(straight);
    assert.ok(shot.pops.length >= 3);
    const result = a.resolve(shot);
    assert.equal(result.points, shot.pops.length * 30);
    assert.equal(a.current, 2);
    b.resolve(b.trace(straight));
    assert.deepEqual(a, b);
  }
});

test("folded path earns bank bonus and resolves the original preview after rotation", () => {
  const b = new Board(15);
  const shot = b.trace(Math.atan2(-10, 28));
  assert.equal(shot.bank, true);
  assert.equal(shot.path[1].x, 29);
  assert.ok(shot.pops.length >= 3);
  b.origin.y = 42;
  const result = b.resolve(shot);
  assert.equal(result.points, shot.pops.length * 45);
  assert.equal(b.charge, 2);
  for (const { r, c } of shot.pops) assert.equal(b.grid[r][c], null);
});

test("cutting the only bridge drops unsupported colors, counts combos and retires colors", () => {
  const b = new Board(9);
  b.grid.forEach((row) => row.fill(null));
  b.grid[0][4] = b.grid[1][4] = b.current = 1;
  b.grid[2][5] = b.next = 2;
  b.grid[0][0] = 3;
  b.streak = 4;
  const shot = b.trace(Math.atan2(1 + STEP * 2 - b.origin.y, 0));
  const result = b.resolve(shot);
  assert.equal(shot.pops.length, 3);
  assert.equal(result.drops.length, 1);
  assert.equal(result.points, (3 * 30 + 60) * 5);
  assert.equal(b.current, 3);
  assert.equal(b.next, 3);
  assert.equal(b.charge, 2);
});

test("miss adds the bubble to the indicated cell, breaks the combo and triggers a tide", () => {
  const b = new Board(15);
  b.current = 2;
  b.streak = 5;
  b.misses = b.config.limit - 1;
  const shot = b.trace(straight);
  assert.equal(shot.pops.length, 0);
  const { r, c, x } = shot.spot;
  const prior = b.cells();
  assert.equal(b.resolve(shot).rows, 1);
  assert.equal(b.grid[r + 1][c], 2);
  assert.equal(b.center(r + 1, c).x, x);
  assert.equal(b.misses, 0);
  assert.equal(b.streak, 0);
  for (const cell of prior) {
    assert.equal(b.grid[cell.r + 1][cell.c], cell.color);
    assert.equal(b.center(cell.r + 1, cell.c).x, cell.x);
  }
});

test("pearl finishes a single bubble and a charge earned at level clear carries over", () => {
  const b = new Board(9);
  b.grid.forEach((row) => row.fill(null));
  b.grid[0][4] = b.grid[0][5] = b.current = 1;
  b.charge = b.config.charge - 1;
  const result = b.resolve(b.trace(straight));
  assert.equal(b.cleared, true);
  assert.ok(result.bonus > 0);
  b.level++;
  b.startLevel();
  assert.equal(b.current, PEARL);
  assert.equal(b.charge, 0);
  b.grid.forEach((row) => row.fill(null));
  b.grid[0][4] = 0;
  b.resolve(b.trace(straight));
  assert.equal(b.cleared, true);
  assert.equal(b.charge, 0);
});

test("the last safe row stays above the line and a nonmatch crossing it ends the run", () => {
  const b = new Board();
  for (let i = 0; i < 4; i++) b.rise(1);
  const last = b.cells().sort((a, b) => b.y - a.y)[0];
  assert.ok(last.y + 1 < LINE);
  b.current = 0;
  const shot = b.trace(straight);
  assert.ok(shot.spot.y + 1 > LINE);
  b.resolve(shot);
  assert.equal(b.over, true);
});

test("warmup and later level modifiers retain their schedule", () => {
  assert.equal(levelConfig(10).upsideDown, false);
  assert.equal(levelConfig(10).limit, 7);
  assert.ok(levelConfig(10).rows < levelConfig(9).rows);
  assert.equal(levelConfig(14).mirror, true);
  assert.equal(levelConfig(23).upsideDown, true);
  assert.equal(levelConfig(27).mirror, true);
  assert.equal(levelConfig(36).upsideDown, true);
});

test("wide and narrow formations are connected with valid landing cells across varied shots", () => {
  let seed = 12;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (const cols of [9, 15]) {
    for (let level = 1; level <= 40; level++) {
      const b = new Board(cols);
      b.level = level;
      b.startLevel();
      const anchors = b.grid[0].map((_, c) => [0, c]);
      assert.equal(b.connected(anchors, (id) => id !== null).length, b.cells().length);
      for (let move = 0; move < 45 && !b.over && !b.cleared; move++) {
        b.origin.y = LINE + 3 + rand() * 40;
        if (rand() < 0.5) b.swap();
        const shot = b.trace(-MARGIN - rand() * (Math.PI - 2 * MARGIN));
        const { r, c, x, y } = shot.spot;
        assert.equal(b.grid[r][c], null);
        const end = shot.path.at(-1);
        assert.ok(Math.hypot(end.x - x, end.y - y) < 1.1);
        assert.ok(r === 0 || b.neighbors(r, c).some(([i, j]) => b.grid[i][j] !== null));
        b.resolve(shot);
        if (!b.over && !b.cleared) {
          const colors = new Set([PEARL, ...b.cells().map((cell) => cell.color)]);
          assert.ok(colors.has(b.current) && colors.has(b.next));
        }
      }
    }
  }
});
