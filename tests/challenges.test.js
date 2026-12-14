const test = require("node:test");
const assert = require("node:assert/strict");
const { Board, skills, bosses, aimAngle, ROCK } = require("../engine");
const records = require("../records");
const verify = require("../verify");

const solutions = {
  bank: [6350, -6700, 4400],
  precision: [-600, -5700, 5300],
  chain: [-2900],
  rescue: [3200, -1700]
};

function shoot(b, code) {
  return b.resolve(b.trace(aimAngle(code)));
}

test("all skill boards have reproducible three-star solutions on both screen shapes", () => {
  const progress = records.load(null);
  for (const skill of skills) {
    const b = new Board(9, "", skill);
    assert.deepEqual(b, new Board(15, "", skill));
    assert.equal(
      b.connected(
        b.grid[0].map((_, c) => [0, c]),
        (v) => v !== null
      ).length,
      b.cells().length
    );
    if (skill.id === "chain") b.swap();
    for (const code of solutions[skill.id]) {
      assert.ok(!b.over && !b.cleared);
      const shot = b.trace(aimAngle(code));
      if (skill.id === "bank") assert.ok(shot.bank);
      if (skill.id === "chain") assert.equal(shot.triggers.length, 3);
      b.resolve(shot);
      records.update(progress, b, shot);
    }
    assert.ok(b.cleared && !b.over);
    assert.equal(b.stars, 3);
    if (skill.id === "rescue") {
      assert.equal(b.targets, 0);
      assert.equal(b.specials.flat().filter((kind) => kind === "heart").length, 2);
    }
  }
  assert.deepEqual(progress, {
    ...records.load(null),
    skills: { bank: 3, precision: 3, chain: 3, rescue: 3 }
  });
});

test("danger previews fail bank and rescue challenges without awarding the shot", () => {
  const bank = new Board(9, "", skills[0]);
  const rescue = new Board(9, "", skills[3]);
  shoot(rescue, 3200);
  rescue.swap();
  for (const [board, code] of [
    [bank, 0],
    [rescue, -7100]
  ]) {
    const shot = board.trace(aimAngle(code));
    assert.ok(shot.fault);
    const score = board.score;
    const before = JSON.stringify(board.grid);
    board.resolve(shot);
    assert.ok(board.over && !board.cleared);
    assert.equal(board.failure, shot.fault);
    assert.equal(board.score, score);
    assert.equal(JSON.stringify(board.grid), before);
  }
});

test("skill budgets are finite, with one star lost per extra shot and best ratings retained", () => {
  const b = new Board(9, "", skills[2]);
  const progress = records.load(null);
  for (let i = 0; i < 3; i++) {
    assert.ok(!b.over);
    shoot(b, -10000);
  }
  assert.ok(b.over && !b.cleared);
  assert.equal(b.shotsLeft, 0);
  assert.equal(b.stars, 0);
  for (const shots of [2, 3]) {
    const attempt = new Board(9, "", skills[2]);
    shoot(attempt, -10000);
    if (shots === 3) {
      // Save the pink shot for the final chain.
      attempt.swap();
      shoot(attempt, -10000);
    }
    const shot = attempt.trace(aimAngle(-2900));
    assert.equal(shot.triggers.length, 3);
    attempt.resolve(shot);
    assert.equal(attempt.stars, 4 - shots);
    records.update(progress, attempt, shot);
    assert.equal(progress.skills.chain, 2);
  }
});

test("Fever raises match scores up to ×8, a miss resets it, Daily keeps ×5", () => {
  const b = new Board(9);
  b.streak = 4;
  assert.ok(!b.fever);
  const five = shoot(b, 0);
  assert.ok(b.fever);
  assert.equal(five.points, 210 * 5);
  for (const streak of [5, 7, 9]) {
    const hot = new Board(9);
    hot.streak = streak;
    assert.equal(shoot(hot, 0).points, 210 * Math.min(8, streak + 1));
  }
  const miss = new Board(9);
  miss.streak = 7;
  miss.current = 5;
  shoot(miss, 0);
  assert.ok(!miss.fever);
  assert.equal(miss.multiplier, 1);
  const daily = new Board(9, "2026-12-14");
  daily.streak = 9;
  assert.equal(daily.multiplier, 5);
  assert.ok(!daily.fever);
});

function encounter(cols, level) {
  const b = new Board(cols);
  b.level = level;
  b.startLevel();
  b.origin.y = cols === 9 ? 30 : 21.5;
  return b;
}

test("boss attacks arrive on the advertised shot and only move or freeze legal cells", () => {
  for (const level of [5, 10, 15, 20, 25]) {
    const b = encounter(9, level);
    const ice = () => b.specials.flat().filter((k) => k === "ice").length;
    const before = ice();
    b.attackIn = 1;
    const result = shoot(b, 0);
    assert.equal(result.attack, b.boss.attack);
    assert.equal(result.rows, Number(level !== 15 && level !== 20));
    assert.equal(ice(), before + Number(level >= 15));
    assert.equal(b.attackIn, b.attackInterval);
    assert.equal(b.targets, b.boss.hp);
    assert.ok(
      b
        .cells()
        .filter((p) => b.specials[p.r][p.c] === "anchor")
        .every((p) => p.color === ROCK)
    );
  }
  assert.ok(!encounter(15, 30).boss);
});

// Sample the same aim codes a player can use. Prioritize severing anchors,
// then drops, matches and setup shots beside a bubble of the same color.
function bestShot(b) {
  let best;
  for (const swap of [0, 1]) {
    if (swap) b.swap();
    for (let code = -10000; code <= 10000; code += 400) {
      const s = b.trace(aimAngle(code));
      const value = s.pops.length
        ? s.pops.length +
          2 * s.drops.length +
          10 * s.drops.filter((p) => p.mark === "anchor").length +
          Number(s.bank) / 10
        : b.neighbors(s.spot.r, s.spot.c).filter(([r, c]) => b.grid[r][c] === b.current).length -
          0.3 * s.spot.r;
      if (!best || value > best.value || (value === best.value && Math.abs(code) < Math.abs(best.code)))
        best = { code, swap, value };
    }
  }
  if (!best.swap) b.swap();
  return b.trace(aimAngle(best.code));
}

test("all five bosses can be beaten by cutting supports on narrow and wide boards", () => {
  for (const cols of [9, 15])
    for (const [i, boss] of bosses.entries()) {
      const b = encounter(cols, (i + 1) * 5);
      assert.equal(b.targets, boss.hp);
      while (!b.cleared && !b.over && b.moves < 60) {
        const before = b.targets;
        const shot = bestShot(b);
        const preview = shot.drops.filter((p) => p.mark === "anchor").length;
        const result = b.resolve(shot);
        assert.equal(result.damage, preview);
        assert.equal(b.targets, before - preview);
        if (preview && !b.cleared) {
          assert.equal(b.attackIn, b.attackInterval);
          assert.equal(result.attack, "");
        }
      }
      assert.ok(b.cleared && !b.over, boss.name + " on " + cols + " columns");
      assert.equal(b.targets, 0);
    }
});

test("server replay agrees on Fever and a boss victory across Classic levels", () => {
  const b = new Board(9);
  b.origin.y = 30;
  while (b.level <= 5 && !b.over && b.shots < 300) {
    b.resolve(bestShot(b));
    if (b.cleared) {
      b.level++;
      b.startLevel();
    }
  }
  assert.equal(b.level, 6);
  for (let i = 0; !b.over && i < 30; i++) shoot(b, 0);
  const result = verify({ cols: b.cols, moves: b.history });
  assert.equal(result.clears, 5);
  assert.equal(result.score, b.score);
});
