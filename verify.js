// The server supplies the UTC date. Only player inputs cross the trust boundary.
const { Board, replay, DAILY_COLS, DAILY_SHOTS } = require("./engine.js");

function verify({ day, cols, moves }) {
  if (day ? cols !== DAILY_COLS : ![9, 15].includes(cols)) return null;
  if (!Array.isArray(moves) || !moves.length || moves.length > (day ? DAILY_SHOTS : 5000)) return null;
  const board = new Board(cols, day);
  if (replay(board, moves) === null) return null;
  if (!(day ? board.cleared : board.over) || !board.score) return null;
  const { score, level, shots, accuracy, bestStreak, stars } = board;
  return { score, level, shots, accuracy, bestStreak, stars, clears: day ? 1 : level - 1 };
}

if (require.main === module) {
  const request = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  process.stdout.write(JSON.stringify(verify(request)));
}
module.exports = verify;
