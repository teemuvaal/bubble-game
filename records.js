// Device-local achievements. The shared leaderboard verifies scores separately.
const BubbleRecords = (() => {
  const defaults = {
    score: 0,
    level: 0,
    streak: 0,
    biggest: 0,
    bankHits: 0,
    bankShots: 0,
    perfect: 0,
    lastDay: "",
    dailyStreak: 0,
    longestDaily: 0,
    bestDaily: null
  };

  function load(raw) {
    try {
      return { ...defaults, ...JSON.parse(raw) };
    } catch {
      return { ...defaults };
    }
  }

  function streak(records, day) {
    return Date.parse(day) - Date.parse(records.lastDay) <= 86400000 ? records.dailyStreak : 0;
  }

  // Called exactly once per settled shot, including the final one.
  function update(records, board, shot) {
    const badges = [];
    if (board.skill && board.cleared) {
      records.skills ??= {};
      const { id } = board.skill;
      if (board.stars > (records.skills[id] || 0)) {
        records.skills[id] = board.stars;
        badges.push("New best · " + "★".repeat(board.stars));
      }
    }
    if (board.practice) return badges;
    function improve(key, value, label) {
      if (value <= records[key]) return;
      if (records[key] && label) badges.push(label);
      records[key] = value;
    }
    if (!board.day) {
      const previous = records.score;
      improve("score", board.score);
      if (board.previousBest && previous === board.previousBest && board.score > previous) {
        badges.push("New high score");
      }
      improve("level", board.level + Number(board.cleared));
    }
    improve("streak", board.streak, board.streak >= 4 ? "Best streak · " + board.streak : "");
    improve("biggest", board.biggest, "Biggest clear · " + board.biggest);
    if (shot.bank) {
      records.bankShots++;
      if (shot.pops.length) records.bankHits++;
    }
    if (board.cleared) {
      if (!board.day && board.level <= 25) {
        records.stars ??= {};
        records.stars[board.level] = Math.max(records.stars[board.level] || 0, board.stars);
      }
      if (!board.misses && !board.tides) records.perfect++;
      if (board.day && board.day >= records.lastDay) {
        if (board.day !== records.lastDay) {
          records.dailyStreak = streak(records, board.day) + 1;
          records.longestDaily = Math.max(records.longestDaily, records.dailyStreak);
          records.lastDay = board.day;
          records.bestDaily = null;
        }
        if (
          !records.bestDaily ||
          board.score > records.bestDaily.score ||
          (board.score === records.bestDaily.score && board.shots < records.bestDaily.shots)
        ) {
          if (records.bestDaily) badges.push("New daily best");
          const { day, score, shots, accuracy, bestStreak, stars } = board;
          records.bestDaily = { day, score, shots, accuracy, bestStreak, stars };
        }
      }
    }
    return badges;
  }

  function shareText({ day, score, shots, accuracy, bestStreak, stars }) {
    return [
      "🫧 Bubble Popper · Daily " + day,
      "⭐".repeat(stars) + "  " + score.toLocaleString() + " points",
      shots + " shots · " + accuracy + "% accuracy",
      "🔥 " + bestStreak + " consecutive matches"
    ].join("\n");
  }
  return { load, update, streak, shareText };
})();
if (typeof module !== "undefined") module.exports = BubbleRecords;
