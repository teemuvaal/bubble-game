// Device-local achievements. The shared leaderboard verifies scores separately.
const BubbleRecords = (() => {
  const defaults = {
    matches: 0,
    dailyClears: 0,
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
      const saved = JSON.parse(raw);
      const records = { ...defaults, ...saved };
      for (const [key, value] of Object.entries(defaults)) {
        if (typeof value === "number" && (!Number.isSafeInteger(records[key]) || records[key] < 0))
          records[key] = 0;
      }
      for (const key of ["stars", "skills"]) {
        if (!records[key] || typeof records[key] !== "object" || Array.isArray(records[key]))
          delete records[key];
      }
      // Older versions only counted successful banks and the longest streaks.
      records.matches = Math.max(records.matches, records.bankHits, records.streak);
      records.dailyClears = Math.max(records.dailyClears, records.longestDaily);
      return records;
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
    if (shot.pops?.length) records.matches++;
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
        if (board.level === 25 && board.boss) records.kraken = true;
      }
      if (!board.misses && !board.tides) records.perfect++;
      if (board.day && board.day >= records.lastDay) {
        if (board.day !== records.lastDay) {
          records.dailyClears++;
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
  const ranks = [
    [0, "Reef Rookie"],
    [25, "Bubble Scout"],
    [100, "Coral Diver"],
    [250, "Tide Rider"],
    [600, "Pearl Hunter"],
    [1250, "Deep Explorer"],
    [2500, "Ocean Guardian"],
    [5000, "Reef Legend"]
  ];

  function profile(r) {
    const stars = (map, keys) =>
      keys.reduce((sum, key) => sum + Math.max(0, Math.min(3, Number(map?.[key]) || 0)), 0);
    const classic = stars(
      r.stars,
      Array.from({ length: 25 }, (_, i) => i + 1)
    );
    const skill = stars(r.skills, ["bank", "precision", "chain", "rescue"]);
    const xp = 2 * r.matches + 3 * r.bankHits + 40 * classic + 60 * skill + 50 * r.dailyClears;
    const rank = ranks.filter(([min]) => min <= xp).length;
    const [base, name] = ranks[rank - 1];
    const next = ranks[rank];
    const medals = [
      ["pop", "First Splash", "Make a match", r.biggest > 0 ? 1 : 0, 1, "bubbles", "Ripple"],
      ["fever", "Hot Streak", "Match 5 shots in a row", r.streak, 5, "sparks", "Starfall"],
      ["scout", "Treasure Seeker", "Collect 3 Classic stars", classic, 3, "launcher", "Sun Crown"],
      ["perfect", "Sharpshooter", "Clear without a miss or tide", r.perfect, 1, "bubbles", "Crystal"],
      ["skill", "Puzzle Pro", "Collect 6 skill stars", skill, 6, "sparks", "Sea Foam"],
      ["daily", "Daybreak", "Clear Daily 3 days in a row", r.longestDaily, 3, "launcher", "Manta"],
      ["bank", "Bank Master", "Match 50 bank shots", r.bankHits, 50, "sparks", "Prism"],
      ["combo", "Unstoppable", "Match 15 shots in a row", r.streak, 15, "bubbles", "Nova"],
      ["kraken", "Kraken Slayer", "Defeat the Kraken in Classic", r.kraken ? 1 : 0, 1, "launcher", "Abyss"],
      ["stars", "Perfectionist", "Collect all 75 Classic stars", classic, 75, "bubbles", "Royal"]
    ].map(([id, title, goal, value, target, slot, reward]) => ({
      id,
      title,
      goal,
      value: Math.min(value, target),
      target,
      slot,
      reward,
      earned: value >= target
    }));
    return { xp, rank, name, base, next, medals, classic, skill };
  }

  function outfit(progress, raw) {
    let saved;
    try {
      saved = JSON.parse(raw);
    } catch {
      saved = null;
    }
    const equipped = { bubbles: "", launcher: "", sparks: "", title: "" };
    for (const m of progress.medals) {
      if (!m.earned) continue;
      if (saved?.[m.slot] === m.id) equipped[m.slot] = m.id;
      if (saved?.title === m.id) equipped.title = m.id;
    }
    return equipped;
  }
  return { load, update, streak, shareText, profile, outfit };
})();
if (typeof module !== "undefined") module.exports = BubbleRecords;
