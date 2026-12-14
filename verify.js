// The server supplies the UTC date. Only player inputs cross the trust boundary.
const { Board, AIM_STEPS, aimAngle, DAILY_COLS, DAILY_SHOTS } = require("./engine.js");

function verify({ day, cols, moves }) {
  if (day ? cols !== DAILY_COLS : ![9, 15].includes(cols)) return null;
  if (!Array.isArray(moves) || !moves.length || moves.length > (day ? DAILY_SHOTS : 5000)) return null;
  const board = new Board(cols, day);
  for (const move of moves) {
    if (board.over || (day && board.cleared)) return null;
    if (board.cleared) {
      board.level++;
      board.startLevel();
    }
    if (!Array.isArray(move) || move.length !== (day ? 2 : 3) || !move.every(Number.isSafeInteger))
      return null;
    const [code, swap, height] = move;
    if (Math.abs(code) > AIM_STEPS || (swap !== 0 && swap !== 1)) return null;
    if (!day) {
      if (height < 20000 || height > 100000) return null;
      board.origin.y = height / 1000;
    }
    if (swap) board.swap();
    board.resolve(board.trace(aimAngle(code)));
  }
  if (!(day ? board.cleared : board.over) || !board.score) return null;
  const { score, level, shots, accuracy, bestStreak, stars } = board;
  return { score, level, shots, accuracy, bestStreak, stars, clears: day ? 1 : level - 1 };
}

if (require.main === module) {
  const request = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  process.stdout.write(JSON.stringify(verify(request)));
}
module.exports = verify;
