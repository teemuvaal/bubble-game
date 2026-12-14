const test = require("node:test");
const assert = require("node:assert/strict");
const { Board, skills, aimAngle, checkpoint, recover } = require("../engine");
const records = require("../records");
const verify = require("../verify");
const fixture = require("./daily.json");

function shoot(board, code = 0, swap = false) {
  if (swap) board.swap();
  const shot = board.trace(aimAngle(code));
  board.resolve(shot);
  return shot;
}

const save = (...boards) => JSON.stringify({ version: 1, runs: boards.map((b) => checkpoint(b, -1.7)) });
const earned = (r) =>
  records
    .profile(r)
    .medals.filter((m) => m.earned)
    .map((m) => m.title);

test("prior records grant retroactive XP, titles and milestones without inventing a Kraken victory", () => {
  const legacy = {
    bankHits: 50,
    streak: 15,
    perfect: 1,
    biggest: 12,
    longestDaily: 3,
    stars: { 1: 3, 25: 1 }
  };
  const r = records.load(JSON.stringify(legacy));
  assert.equal(records.profile(r).xp, 2 * 50 + 3 * 50 + 4 * 40 + 3 * 50);
  assert.deepEqual(earned(r), [
    "First Splash",
    "Hot Streak",
    "Treasure Seeker",
    "Sharpshooter",
    "Daybreak",
    "Bank Master",
    "Unstoppable"
  ]);
  assert.deepEqual(records.load(JSON.stringify(r)), r);
  const items = records.outfit(
    records.profile(r),
    JSON.stringify({ bubbles: "perfect", title: "combo", launcher: "kraken", sparks: "bogus" })
  );
  assert.deepEqual(items, { bubbles: "perfect", title: "combo", launcher: "", sparks: "" });
  assert.deepEqual(records.outfit(records.profile(r), "{"), {
    bubbles: "",
    title: "",
    launcher: "",
    sparks: ""
  });
});

test("Classic and Daily award match XP, only new stars and distinct Daily clears earn bonuses", () => {
  const r = records.load(null),
    b = new Board(9);
  records.update(r, b, shoot(b));
  assert.equal(records.profile(r).xp, 2);
  assert.deepEqual(earned(r), ["First Splash"]);
  const practice = new Board(9);
  practice.practice = true;
  records.update(r, practice, shoot(practice));
  assert.equal(records.profile(r).xp, 2);
  for (let i = 0; i < 2; i++) {
    const challenge = new Board(9, "", skills[2]);
    records.update(r, challenge, shoot(challenge, -2900, true));
    if (i === 0) assert.equal(records.profile(r).xp, 182);
    const day = new Board(11, fixture.day);
    for (const [code, swap] of fixture.moves) records.update(r, day, shoot(day, code, swap));
    assert.equal(day.score, fixture.score);
    assert.equal(r.dailyClears, 1);
    assert.equal(records.profile(r).xp, 182 + 50 + (i + 1) * (day.hits * 2 + day.bankHits * 3));
  }
});

test("Kraken Slayer requires a Classic boss win, Perfectionist requires every campaign star", () => {
  const r = records.load(null);
  r.stars = Object.fromEntries(Array.from({ length: 24 }, (_, i) => [i + 1, 3]));
  const b = new Board(9);
  b.level = 25;
  b.startLevel();
  b.cleared = true;
  b.practice = true;
  records.update(r, b, {});
  assert.ok(!earned(r).includes("Kraken Slayer"));
  b.practice = false;
  records.update(r, b, {});
  assert.ok(earned(r).includes("Kraken Slayer"));
  assert.ok(earned(r).includes("Perfectionist"));
  assert.equal(records.profile(r).classic, 75);
});

test("Classic, practice and Daily recover in order with swaps, board widths and aim preserved", () => {
  const classic = new Board(15);
  classic.origin.y = 24.675;
  shoot(classic, -4870);
  classic.swap();
  const practice = new Board(9);
  practice.practice = true;
  practice.level = 25;
  practice.startLevel();
  practice.origin.y = 30.25;
  shoot(practice);
  const daily = new Board(11, fixture.day);
  shoot(daily, ...fixture.moves[0]);
  const raw = save(classic, practice, daily);
  const restored = recover(raw, fixture.day);
  assert.equal(restored.length, 3);
  for (const [i, original] of [classic, practice, daily].entries()) {
    const run = restored[i];
    assert.equal(run.aim, -1.7);
    assert.equal(run.board.current, original.current);
    assert.equal(run.board.next, original.next);
    assert.deepEqual(run.board.history, original.history);
    assert.deepEqual(run.board.trace(run.aim), original.trace(run.aim));
    assert.equal(run.board.attackIn, original.attackIn);
  }
  assert.equal(recover(raw, "2099-12-31").length, 2);
  const puzzle = new Board(9, "", skills[3]);
  shoot(puzzle, 3200);
  const [, { board }] = recover(save(classic, puzzle), fixture.day);
  assert.equal(board.skill, skills[3]);
  shoot(board, -1700);
  assert.equal(board.stars, 3);
});

test("reloading a Classic clear, next level and finished run keeps server-replayable moves", () => {
  const b = new Board(9);
  b.origin.y = 21.138;
  for (const [code, swap] of [
    [-9706, 0],
    [-7353, 1],
    [-1765, 0],
    [-9412, 0],
    [-9706, 0],
    [-7647, 1],
    [-9412, 1],
    [-10000, 0],
    [-9706, 0],
    [-9706, 0]
  ])
    shoot(b, code, swap);
  const [clear] = recover(save(b), fixture.day);
  assert.ok(clear.board.cleared && clear.bonus > 0);
  b.level++;
  b.startLevel();
  const [{ board }] = recover(save(b), fixture.day);
  assert.equal(board.level, 2);
  assert.ok(!board.cleared);
  for (let i = 0; i < 10 && !board.over; i++) shoot(board);
  const [finished] = recover(save(board), fixture.day);
  assert.ok(finished.board.over);
  assert.equal(verify({ day: "", cols: 9, moves: finished.board.history }).score, finished.board.score);
});

test("unknown or corrupt saves leave the game playable and keep valid parent boards", () => {
  const b = new Board(9);
  shoot(b);
  for (const raw of [null, "{", JSON.stringify({ version: 2, runs: [] }), save(new Board(11, fixture.day))])
    assert.deepEqual(recover(raw, fixture.day), []);
  const broken = JSON.parse(save(b));
  broken.runs[0].moves[0] = [0, 0, 1];
  assert.deepEqual(recover(JSON.stringify(broken), fixture.day), []);
  const nested = JSON.parse(save(b, new Board(9, "", skills[0])));
  nested.runs[1].skill = "removed";
  assert.equal(recover(JSON.stringify(nested), fixture.day).length, 1);
});
