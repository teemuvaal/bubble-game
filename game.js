(() => {
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const scoreEl = document.getElementById("score");
  const streakEl = document.getElementById("streak");
  const levelEl = document.getElementById("level");
  const tideEl = document.getElementById("tide");
  const moodEl = document.getElementById("mood");
  const nextBubbleEl = document.getElementById("nextBubble");
  const nextLabelEl = document.getElementById("nextLabel");
  const pauseButton = document.getElementById("pause");
  const restartButton = document.getElementById("restart");
  const messageEl = document.getElementById("message");
  const messageTitleEl = document.getElementById("messageTitle");
  const messageTextEl = document.getElementById("messageText");
  const leaderboardEl = document.querySelector(".leaderboard");
  const highscoresEl = document.getElementById("highscores");
  const scoreFormEl = document.getElementById("scoreForm");
  const playerNameEl = document.getElementById("playerName");
  const saveScoreEl = document.getElementById("saveScore");
  const toggleScoresEl = document.getElementById("toggleScores");
  const refreshScoresEl = document.getElementById("refreshScores");
  const scoreStatusEl = document.getElementById("scoreStatus");

  const COLORS = [
    { id: "coral", name: "coral", base: "#ff4c4c", dark: "#ac151d", light: "#fff0ed" },
    { id: "sun", name: "sun", base: "#ffe957", dark: "#c49a00", light: "#fffbd5" },
    { id: "lagoon", name: "lagoon", base: "#24d5cf", dark: "#008c94", light: "#e4fffb" },
    { id: "leaf", name: "leaf", base: "#2ddc51", dark: "#118e2e", light: "#e8ffe8" },
    { id: "violet", name: "violet", base: "#cf45df", dark: "#8e1495", light: "#fee8ff" },
    { id: "blue", name: "blue", base: "#2556f2", dark: "#1028a9", light: "#ebefff" }
  ];

  const PEARL = {
    id: "pearl",
    name: "pearl",
    base: "#f8fbff",
    dark: "#91a7bc",
    light: "#ffffff"
  };

  const state = {
    dpr: 1,
    width: 1,
    height: 1,
    radius: 24,
    cols: 14,
    maxRows: 13,
    rowHeight: 42,
    left: 40,
    right: 1,
    top: 96,
    bottom: 1,
    shooter: { x: 0, y: 0 },
    pointer: { x: 0, y: 0 },
    aim: -Math.PI / 2,
    grid: [],
    current: null,
    next: null,
    projectile: null,
    particles: [],
    floaters: [],
    score: 0,
    streak: 0,
    level: 1,
    clears: 0,
    misses: 0,
    shots: 0,
    shotsThisLevel: 0,
    tideLimit: 7,
    tideCarry: 0,
    tidesThisLevel: 0,
    totalTides: 0,
    bestSubmitted: 0,
    paused: false,
    ended: false,
    transitioning: false,
    messageTimer: 0,
    lastTime: 0,
    waveTime: 0
  };

  const rand = (min, max) => min + Math.random() * (max - min);
  const choice = (items) => items[Math.floor(Math.random() * items.length)];
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const hasScoreServer = () => window.location.protocol !== "file:";
  const AIM_MARGIN = 0.12;
  const oddityRepeats = (level, firstLevel) => level >= firstLevel && (level - firstLevel) % 13 === 0;

  function levelOddity(level = state.level) {
    if (oddityRepeats(level, 10)) {
      return {
        mood: "upside down",
        title: "Topsy-turvy",
        text: `level ${level}`,
        upsideDown: true
      };
    }
    if (oddityRepeats(level, 14)) {
      return {
        mood: "mirror lake",
        title: "Mirror lake",
        text: "left feels right",
        mirrorAim: true
      };
    }
    return {};
  }

  function levelConfig(level) {
    const pressure = Math.max(0, level - 1);
    const baseRows = state.width < 620 ? 5 : 6;
    const rowBonus = Math.min(2, Math.floor(pressure / 3));
    const tideFloor = level >= 20 ? 3 : 4;
    return {
      startingRows: Math.min(baseRows + rowBonus, state.width < 620 ? 7 : 8),
      paletteSize: Math.round(clamp(4 + Math.floor(pressure / 2), 4, COLORS.length)),
      tideLimit: Math.round(clamp(8 - Math.floor(pressure / 3), tideFloor, 8)),
      tideCarry: Math.round(clamp(Math.floor((pressure - 3) / 5), 0, 2)),
      swellEvery: pressure < 5 ? 0 : Math.round(clamp(7 - Math.floor(pressure / 4), 3, 7)),
      undertowEvery: pressure < 19 ? 0 : Math.round(clamp(10 - Math.floor((pressure - 19) / 3), 5, 10)),
      pearlEvery: Math.round(clamp(8 - Math.floor(pressure / 5), 6, 8))
    };
  }

  function startingRowsForLevel(level = state.level) {
    const rows = levelConfig(level).startingRows;
    const oddity = levelOddity(level);
    const isShortMobile = state.width < 760 && state.height < 560;

    if (oddity.upsideDown && isShortMobile) {
      const rowCap = state.height < 320 ? 3 : state.height < 360 ? 4 : 5;
      return Math.min(rows, rowCap);
    }
    return rows;
  }

  function emptyGrid() {
    return Array.from({ length: state.maxRows }, () => Array(state.cols).fill(null));
  }

  function setupBoard() {
    state.grid = emptyGrid();
    const config = levelConfig(state.level);
    const startingRows = startingRowsForLevel();
    state.tideLimit = config.tideLimit;
    state.tideCarry = config.tideCarry;
    state.tidesThisLevel = 0;
    state.shotsThisLevel = 0;

    for (let row = 0; row < startingRows; row += 1) {
      for (let col = 0; col < state.cols; col += 1) {
        if (row % 2 === 1 && col === state.cols - 1 && state.width < 620) continue;
        const paletteSize = row < 2 ? Math.max(4, config.paletteSize - 1) : config.paletteSize;
        const palette = COLORS.slice(0, paletteSize);
        state.grid[row][col] = {
          color: choice(palette).id,
          wobble: rand(0, Math.PI * 2),
          born: performance.now()
        };
      }
    }
  }

  function resetGame() {
    state.score = 0;
    state.streak = 0;
    state.level = 1;
    state.clears = 0;
    state.misses = 0;
    state.shots = 0;
    state.shotsThisLevel = 0;
    state.tideCarry = 0;
    state.tidesThisLevel = 0;
    state.totalTides = 0;
    state.bestSubmitted = 0;
    state.projectile = null;
    state.particles = [];
    state.floaters = [];
    state.paused = false;
    state.ended = false;
    state.transitioning = false;
    delete leaderboardEl.dataset.touched;
    syncScoresPanel();
    pauseButton.textContent = "Pause";
    setupBoard();
    state.current = randomShot();
    state.next = randomShot();
    showMessage("Ready", "quiet round", 1600);
    updateHud();
  }

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    state.dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    state.width = Math.max(320, rect.width);
    state.height = Math.max(280, rect.height);

    canvas.width = Math.floor(state.width * state.dpr);
    canvas.height = Math.floor(state.height * state.dpr);
    canvas.style.width = `${state.width}px`;
    canvas.style.height = `${state.height}px`;
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);

    const isMobile = state.width < 760;
    const isShortMobile = isMobile && state.height < 560;
    const oddity = levelOddity();
    state.cols = state.width < 430 ? 8 : state.width < 620 ? 9 : state.width < 760 ? 11 : 14;
    state.maxRows = state.height < 480 ? 10 : state.height < 650 ? 12 : 13;
    const horizontalPadding = clamp(state.width * 0.045, 18, 46);
    const widthRadius = (state.width - horizontalPadding * 2) / (state.cols * 2 + 1);
    const topReserve = oddity.upsideDown && isShortMobile
      ? clamp(state.height * 0.25, 84, 104)
      : isMobile
        ? (isShortMobile ? 130 : 138)
        : 94;
    const baseShooterReserve = isMobile ? (isShortMobile ? 62 : 74) : clamp(state.height * 0.085, 54, 78);
    const upsideShooterReserve = isMobile
      ? (isShortMobile ? clamp(state.height * 0.32, 120, 132) : clamp(state.height * 0.18, 150, 176))
      : 122;
    const shooterReserve = oddity.upsideDown ? Math.max(baseShooterReserve, upsideShooterReserve) : baseShooterReserve;
    const bottom = state.height - shooterReserve;
    const levelRows = startingRowsForLevel();
    const visibleRows = Math.max(levelRows, oddity.upsideDown && isShortMobile ? levelRows : isShortMobile ? 5 : 7);
    const aimReserve = isShortMobile ? 44 : 70;
    const heightRadius = (bottom - topReserve - aimReserve) / (2 + (visibleRows - 1) * 1.74);
    const minRadius = oddity.upsideDown && isShortMobile ? 9 : isShortMobile ? 12 : 16;
    state.radius = clamp(Math.min(widthRadius, heightRadius), minRadius, 30);
    state.rowHeight = state.radius * 1.74;
    const gridWidth = state.cols * state.radius * 2 + state.radius;
    state.left = (state.width - gridWidth) / 2;
    state.right = state.left + gridWidth;
    state.top = topReserve;
    state.bottom = bottom;
    state.shooter.x = state.width / 2;
    state.shooter.y = state.bottom;
    state.pointer.x = state.shooter.x;
    state.pointer.y = state.shooter.y - 180;

    if (!state.grid.length || state.grid.length !== state.maxRows || state.grid[0].length !== state.cols) {
      resetGame();
    }
  }

  function colorById(id) {
    return COLORS.find((color) => color.id === id) || PEARL;
  }

  function activeColorIds() {
    const ids = new Set();
    forEachBubble((bubble) => ids.add(bubble.color));
    return ids.size ? [...ids] : COLORS.map((color) => color.id);
  }

  function randomShot() {
    if ((state.shots + 1) % levelConfig(state.level).pearlEvery === 0) return { color: "pearl", pearl: true };
    return { color: choice(activeColorIds()), pearl: false };
  }

  function nextTideRows() {
    const config = levelConfig(state.level);
    if (!config.swellEvery) return 1;
    return (state.tidesThisLevel + 1) % config.swellEvery === 0 ? 2 : 1;
  }

  function forEachBubble(callback) {
    for (let row = 0; row < state.grid.length; row += 1) {
      for (let col = 0; col < state.grid[row].length; col += 1) {
        const bubble = state.grid[row][col];
        if (bubble) callback(bubble, row, col);
      }
    }
  }

  function cellCenter(row, col) {
    return {
      x: state.left + state.radius + col * state.radius * 2 + (row % 2 ? state.radius : 0),
      y: state.top + state.radius + row * state.rowHeight
    };
  }

  function inBounds(row, col) {
    return row >= 0 && row < state.maxRows && col >= 0 && col < state.cols;
  }

  function neighbors(row, col) {
    const parity = row % 2;
    const offsets = parity
      ? [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, 0], [1, 1]]
      : [[0, -1], [0, 1], [-1, -1], [-1, 0], [1, -1], [1, 0]];
    return offsets
      .map(([dr, dc]) => [row + dr, col + dc])
      .filter(([r, c]) => inBounds(r, c));
  }

  function nearestOpenCell(x, y) {
    let best = null;
    let bestDistance = Infinity;

    for (let row = 0; row < state.maxRows; row += 1) {
      for (let col = 0; col < state.cols; col += 1) {
        if (state.grid[row][col]) continue;
        const center = cellCenter(row, col);
        if (center.x < state.left + state.radius * 0.5 || center.x > state.right - state.radius * 0.5) continue;
        const distance = Math.hypot(center.x - x, center.y - y);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = { row, col, distance };
        }
      }
    }

    return best;
  }

  function choosePearlColor(row, col) {
    const neighborColors = neighbors(row, col)
      .map(([r, c]) => state.grid[r][c])
      .filter(Boolean)
      .map((bubble) => bubble.color);

    if (!neighborColors.length) return choice(activeColorIds());

    let best = neighborColors[0];
    let bestScore = -1;
    for (const color of new Set(neighborColors)) {
      const test = clusterFrom(row, col, color, { pretend: true });
      const sameNeighbors = neighborColors.filter((id) => id === color).length;
      const score = test.length * 3 + sameNeighbors;
      if (score > bestScore) {
        best = color;
        bestScore = score;
      }
    }
    return best;
  }

  function clusterFrom(row, col, color, options = {}) {
    const visited = new Set();
    const stack = [[row, col]];
    const cluster = [];

    while (stack.length) {
      const [r, c] = stack.pop();
      const key = `${r}:${c}`;
      if (visited.has(key) || !inBounds(r, c)) continue;
      visited.add(key);

      const bubble = options.pretend && r === row && c === col ? { color } : state.grid[r][c];
      if (!bubble || bubble.color !== color) continue;

      cluster.push({ row: r, col: c, bubble });
      for (const next of neighbors(r, c)) stack.push(next);
    }

    return cluster;
  }

  function attachedBubbles() {
    const visited = new Set();
    const stack = [];

    for (let col = 0; col < state.cols; col += 1) {
      if (state.grid[0][col]) stack.push([0, col]);
    }

    while (stack.length) {
      const [row, col] = stack.pop();
      const key = `${row}:${col}`;
      if (visited.has(key)) continue;
      visited.add(key);

      for (const [nextRow, nextCol] of neighbors(row, col)) {
        if (state.grid[nextRow][nextCol]) stack.push([nextRow, nextCol]);
      }
    }

    return visited;
  }

  function removeCluster(cluster, source = "pop") {
    for (const item of cluster) {
      const center = cellCenter(item.row, item.col);
      burst(center.x, center.y, item.bubble.color, source === "drop" ? 8 : 14);
      state.grid[item.row][item.col] = null;
    }
  }

  function dropLooseBubbles() {
    const attached = attachedBubbles();
    const loose = [];

    forEachBubble((bubble, row, col) => {
      if (!attached.has(`${row}:${col}`)) loose.push({ bubble, row, col });
    });

    for (const item of loose) {
      const center = cellCenter(item.row, item.col);
      state.floaters.push({
        x: center.x,
        y: center.y,
        vx: rand(-28, 28),
        vy: rand(45, 105),
        radius: state.radius,
        color: item.bubble.color,
        life: 1
      });
      state.grid[item.row][item.col] = null;
    }

    return loose.length;
  }

  function attachProjectile() {
    const projectile = state.projectile;
    const spot = nearestOpenCell(projectile.x, projectile.y);
    if (!spot) {
      endGame();
      return;
    }

    const bubble = {
      color: projectile.pearl ? choosePearlColor(spot.row, spot.col) : projectile.color,
      wobble: rand(0, Math.PI * 2),
      born: performance.now()
    };

    state.grid[spot.row][spot.col] = bubble;
    state.projectile = null;
    settleShot(spot.row, spot.col, bubble);
  }

  function settleShot(row, col, bubble) {
    const cluster = clusterFrom(row, col, bubble.color);
    let popped = 0;
    let dropped = 0;
    let tideRose = false;
    const levelMultiplier = 1 + Math.min(0.75, (state.level - 1) * 0.055);

    if (cluster.length >= 3) {
      removeCluster(cluster);
      popped = cluster.length;
      dropped = dropLooseBubbles();
      state.streak += 1;
      state.score += Math.round((popped * 30 + dropped * 45 + Math.max(0, state.streak - 1) * 25) * levelMultiplier);

      if (popped >= 5 || dropped >= 3) {
        showMessage("Nice drift", `${popped + dropped} cleared`, 1200);
      }
    } else {
      state.streak = 0;
      state.misses += 1;
      if (state.misses >= state.tideLimit) {
        const rows = nextTideRows();
        addTideRows(rows);
        state.tidesThisLevel += 1;
        state.totalTides += 1;
        tideRose = true;
        state.misses = Math.min(state.tideCarry, state.tideLimit - 1);
        showMessage(rows > 1 ? "Tide swell" : "Soft tide", rows > 1 ? `${rows} rows rising` : "new row", 1150);
      }
    }

    state.current = state.next;
    state.shots += 1;
    state.shotsThisLevel += 1;
    state.next = randomShot();

    if (isBoardClear()) {
      advanceLevel();
      updateHud();
      return;
    }

    maybeAddDeepTide(tideRose);
    if (isDangerReached()) endGame();
    updateHud();
  }

  function maybeAddDeepTide(tideRose) {
    const config = levelConfig(state.level);
    if (!config.undertowEvery || tideRose || state.shotsThisLevel === 0) return false;
    if (state.shotsThisLevel % config.undertowEvery !== 0) return false;

    addTideRows(1);
    state.tidesThisLevel += 1;
    state.totalTides += 1;
    showMessage("Deep tide", "row rising", 1150);
    return true;
  }

  function levelClearBonus() {
    const calmBonus = state.level * 360;
    const tideBonus = Math.max(0, state.tideLimit - state.misses) * 45;
    const resultBonus = Math.max(0, 4 - state.tidesThisLevel) * (90 + state.level * 18);
    const efficiencyBonus = Math.max(0, 36 - state.shotsThisLevel) * 9;
    return calmBonus + tideBonus + resultBonus + efficiencyBonus;
  }

  function advanceLevel() {
    const clearedLevel = state.level;
    const bonus = levelClearBonus();
    state.score += bonus;
    state.clears += 1;
    state.level += 1;
    state.misses = 0;
    state.tidesThisLevel = 0;
    const config = levelConfig(state.level);
    state.tideLimit = config.tideLimit;
    state.tideCarry = config.tideCarry;
    state.transitioning = true;
    showMessage(`Level ${clearedLevel} clear`, `+${bonus} calm bonus`, 1800);

    setTimeout(() => {
      if (state.ended) return;
      resize();
      setupBoard();
      state.current = randomShot();
      state.next = randomShot();
      state.transitioning = false;
      const oddity = levelOddity();
      showMessage(oddity.title || `Level ${state.level}`, oddity.text || "fresh drift", oddity.title ? 1700 : 1200);
      updateHud();
    }, 700);
  }

  function makeTideRow() {
    const palette = activeColorIds();
    return Array.from({ length: state.cols }, () => ({
      color: choice(palette),
      wobble: rand(0, Math.PI * 2),
      born: performance.now()
    }));
  }

  function addTideRows(rows = 1) {
    for (let count = 0; count < rows; count += 1) {
      state.grid.pop();
      state.grid.unshift(makeTideRow());
    }

    state.floaters.push(...makeTideMotes(rows));
  }

  function makeTideMotes(rows = 1) {
    return Array.from({ length: 12 + rows * 8 }, () => ({
      x: rand(state.left + state.radius, state.right - state.radius),
      y: state.top + rand(-18 - rows * 10, 8),
      vx: rand(-10, 10),
      vy: rand(30, 70 + rows * 12),
      radius: rand(2, 5),
      color: choice(COLORS).id,
      mote: true,
      life: rand(0.5, 0.9)
    }));
  }

  function isBoardClear() {
    let count = 0;
    forEachBubble(() => {
      count += 1;
    });
    return count === 0;
  }

  function isDangerReached() {
    for (let row = state.maxRows - 2; row < state.maxRows; row += 1) {
      for (let col = 0; col < state.cols; col += 1) {
        if (state.grid[row] && state.grid[row][col]) return true;
      }
    }
    return false;
  }

  function endGame() {
    state.ended = true;
    state.transitioning = false;
    state.projectile = null;
    delete leaderboardEl.dataset.touched;
    showMessage("Stillness reached", "save when ready", 999999);
    syncScoresPanel();
    loadHighscores();
    updateHud();
  }

  function updateHud() {
    scoreEl.textContent = state.score.toLocaleString();
    streakEl.textContent = String(state.streak);
    levelEl.textContent = String(state.level);
    const swellMark = nextTideRows() > 1 ? "+" : "";
    const config = levelConfig(state.level);
    const oddity = levelOddity();
    const deepTideIn = config.undertowEvery ? config.undertowEvery - (state.shotsThisLevel % config.undertowEvery) : Infinity;
    tideEl.textContent = `${state.misses}/${state.tideLimit}${swellMark}`;
    moodEl.textContent = state.paused
      ? "resting"
      : state.ended
        ? "settled"
        : state.transitioning
          ? "rising"
          : state.misses >= state.tideLimit - 1
            ? "tide near"
            : deepTideIn <= 2
              ? "deep tide"
              : oddity.mood || (state.streak > 1 ? "flowing" : "drift easy");

    const color = colorById(state.next?.color || "lagoon");
    nextBubbleEl.style.background = bubbleCss(color);
    nextLabelEl.textContent = state.next?.pearl ? "pearl" : color.name;
    saveScoreEl.disabled = !state.ended || state.score <= 0 || state.score <= state.bestSubmitted;
  }

  function bubbleCss(color) {
    return `
      radial-gradient(circle at 31% 25%, rgba(255,255,255,0.94) 0 16%, transparent 17%),
      radial-gradient(circle at 65% 72%, rgba(0,0,0,0.16) 0 24%, transparent 25%),
      linear-gradient(135deg, ${color.light} 0%, ${color.base} 38%, ${color.dark} 100%)
    `;
  }

  function showMessage(title, text, duration) {
    messageTitleEl.textContent = title;
    messageTextEl.textContent = text;
    messageEl.classList.add("is-visible");
    state.messageTimer = duration;
  }

  function setScoreStatus(text) {
    scoreStatusEl.textContent = text;
  }

  function storedPlayerName() {
    try {
      return window.localStorage.getItem("bugglePlayerName") || "";
    } catch (_error) {
      return "";
    }
  }

  function rememberPlayerName(name) {
    try {
      window.localStorage.setItem("bugglePlayerName", name);
    } catch (_error) {
      // Local storage can be blocked in private contexts.
    }
  }

  function cleanPlayerName(name) {
    return name.replace(/[^a-z0-9 _-]/gi, "").trim().slice(0, 16) || "Anonymous";
  }

  function renderHighscores(scores) {
    highscoresEl.replaceChildren();

    if (!scores.length) {
      const empty = document.createElement("li");
      empty.className = "empty-score";
      const label = document.createElement("strong");
      label.textContent = hasScoreServer() ? "No scores yet" : "Server off";
      empty.append(label);
      highscoresEl.append(empty);
      return;
    }

    for (const [index, score] of scores.entries()) {
      const item = document.createElement("li");
      const rank = document.createElement("em");
      const name = document.createElement("strong");
      const detail = document.createElement("small");

      rank.textContent = String(index + 1);
      name.textContent = score.name;
      detail.textContent = `${Number(score.score).toLocaleString()} L${score.level}`;

      item.append(rank, name, detail);
      highscoresEl.append(item);
    }
  }

  async function loadHighscores() {
    if (!hasScoreServer()) {
      renderHighscores([]);
      setScoreStatus("server off");
      return;
    }

    try {
      const response = await fetch("/api/highscores?limit=5");
      if (!response.ok) throw new Error("Score server failed");
      const data = await response.json();
      renderHighscores(data.scores || []);
      setScoreStatus(data.scores?.length ? "synced" : "empty board");
    } catch (_error) {
      renderHighscores([]);
      setScoreStatus("server off");
    }
  }

  async function submitScore(event) {
    event.preventDefault();
    if (!state.ended) {
      setScoreStatus("game over first");
      return;
    }
    if (state.score <= 0) {
      setScoreStatus("score first");
      return;
    }
    if (!hasScoreServer()) {
      setScoreStatus("server off");
      return;
    }

    const name = cleanPlayerName(playerNameEl.value);
    playerNameEl.value = name;
    rememberPlayerName(name);
    saveScoreEl.disabled = true;
    setScoreStatus("saving");

    try {
      const response = await fetch("/api/highscores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          score: state.score,
          level: state.level,
          clears: state.clears,
          shots: state.shots
        })
      });
      if (!response.ok) throw new Error("Save failed");
      state.bestSubmitted = state.score;
      setScoreStatus("saved");
      await loadHighscores();
    } catch (_error) {
      saveScoreEl.disabled = false;
      setScoreStatus("save failed");
    }
  }

  function syncScoresPanel() {
    leaderboardEl.classList.toggle("is-visible", state.ended);
    if (!state.ended) {
      leaderboardEl.classList.remove("is-open");
      toggleScoresEl.textContent = "Scores";
      return;
    }

    const isMobile = window.matchMedia("(max-width: 760px)").matches;
    if (!isMobile || !leaderboardEl.dataset.touched) {
      leaderboardEl.classList.add("is-open");
    }
    toggleScoresEl.textContent = leaderboardEl.classList.contains("is-open") ? "Close" : "Scores";
  }

  function shoot() {
    if (state.projectile || state.paused || state.ended || state.transitioning) return;

    state.projectile = {
      x: state.shooter.x,
      y: state.shooter.y - state.radius * 1.28,
      vx: Math.cos(state.aim) * 760,
      vy: Math.sin(state.aim) * 760,
      color: state.current.color,
      pearl: state.current.pearl,
      spin: 0
    };
  }

  function updateAim(x, y) {
    state.pointer.x = x;
    state.pointer.y = y;
    const target = aimTargetForPoint(x, y);
    const angle = Math.atan2(target.y - state.shooter.y, target.x - state.shooter.x);
    state.aim = clamp(angle, -Math.PI + AIM_MARGIN, -AIM_MARGIN);
  }

  function inputPointToWorld(point) {
    const oddity = levelOddity();
    let x = point.x;
    let y = point.y;
    if (oddity.upsideDown) {
      x = state.width - x;
      y = state.height - y;
    }
    return { x, y };
  }

  function aimTargetForPoint(x, y) {
    const oddity = levelOddity();
    return {
      x: oddity.mirrorAim ? state.width - x : x,
      y
    };
  }

  function pointerPosition(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top
    };
  }

  function handlePointerMove(event) {
    const point = inputPointToWorld(pointerPosition(event));
    updateAim(point.x, point.y);
  }

  function handlePointerDown(event) {
    const point = inputPointToWorld(pointerPosition(event));
    updateAim(point.x, point.y);
    shoot();
  }

  function update(dt) {
    if (state.paused) return;

    state.waveTime += dt;

    if (state.messageTimer > 0) {
      state.messageTimer -= dt * 1000;
      if (state.messageTimer <= 0 && !state.ended) messageEl.classList.remove("is-visible");
    }

    updateProjectile(dt);
    updateParticles(dt);
  }

  function updateProjectile(dt) {
    const p = state.projectile;
    if (!p) return;

    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.spin += dt * 4;

    const wallLeft = state.left + state.radius;
    const wallRight = state.right - state.radius;
    if (p.x <= wallLeft) {
      p.x = wallLeft;
      p.vx = Math.abs(p.vx);
      wallPing(p.x, p.y);
    }
    if (p.x >= wallRight) {
      p.x = wallRight;
      p.vx = -Math.abs(p.vx);
      wallPing(p.x, p.y);
    }

    if (p.y <= state.top + state.radius * 0.25) {
      attachProjectile();
      return;
    }

    let collided = false;
    forEachBubble((_bubble, row, col) => {
      if (collided) return;
      const center = cellCenter(row, col);
      if (Math.hypot(center.x - p.x, center.y - p.y) <= state.radius * 1.86) {
        collided = true;
      }
    });

    if (collided) attachProjectile();
  }

  function updateParticles(dt) {
    state.particles = state.particles.filter((particle) => {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 18 * dt;
      particle.life -= dt * 1.9;
      return particle.life > 0;
    });

    state.floaters = state.floaters.filter((bubble) => {
      bubble.x += bubble.vx * dt;
      bubble.y += bubble.vy * dt;
      bubble.vy += bubble.mote ? 22 * dt : 170 * dt;
      bubble.life -= dt * (bubble.mote ? 0.8 : 0.55);
      return bubble.life > 0 && bubble.y < state.height + state.radius * 3;
    });
  }

  function burst(x, y, colorId, count) {
    const color = colorById(colorId);
    for (let index = 0; index < count; index += 1) {
      const angle = rand(0, Math.PI * 2);
      const speed = rand(42, 155);
      state.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: rand(2.4, 5.8),
        color: color.base,
        life: rand(0.35, 0.85)
      });
    }
  }

  function wallPing(x, y) {
    for (let index = 0; index < 5; index += 1) {
      state.particles.push({
        x,
        y,
        vx: rand(-18, 18),
        vy: rand(-38, 18),
        size: rand(2, 4),
        color: "rgba(255,255,255,0.86)",
        life: rand(0.22, 0.45)
      });
    }
  }

  function render() {
    ctx.clearRect(0, 0, state.width, state.height);
    drawBackground();
    withWorldRender(() => {
      drawPlayBounds();
      drawAimPath();
      drawGrid();
      drawFloaters();
      drawProjectile();
      drawShooter();
      drawParticles();
    });
    if (state.paused) drawVeil("Paused");
    if (state.ended) drawVeil("");
  }

  function withWorldRender(draw) {
    const oddity = levelOddity();
    ctx.save();
    if (oddity.upsideDown) {
      ctx.translate(state.width, state.height);
      ctx.rotate(Math.PI);
    }
    draw();
    ctx.restore();
  }

  function drawBackground() {
    const sky = ctx.createLinearGradient(0, 0, state.width, state.height);
    sky.addColorStop(0, "#f8f3e6");
    sky.addColorStop(0.42, "#dceefa");
    sky.addColorStop(0.72, "#e6f2e8");
    sky.addColorStop(1, "#f7dfef");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, state.width, state.height);

    ctx.save();
    ctx.globalAlpha = 0.22;
    for (let band = 0; band < 4; band += 1) {
      ctx.beginPath();
      const yBase = state.height * (0.18 + band * 0.18);
      ctx.moveTo(0, yBase);
      for (let x = 0; x <= state.width; x += 44) {
        const y = yBase + Math.sin(x * 0.012 + state.waveTime * (0.45 + band * 0.12)) * (16 + band * 3);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(state.width, state.height);
      ctx.lineTo(0, state.height);
      const wash = ctx.createLinearGradient(0, yBase, state.width, state.height);
      wash.addColorStop(0, band % 2 ? "rgba(255,255,255,0.5)" : "rgba(102,190,210,0.28)");
      wash.addColorStop(1, band % 2 ? "rgba(244,168,208,0.32)" : "rgba(255,233,109,0.24)");
      ctx.fillStyle = wash;
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPlayBounds() {
    ctx.save();
    ctx.strokeStyle = "rgba(66, 84, 128, 0.18)";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    const bottom = state.shooter.y - state.radius * 2.5;
    roundedRect(state.left - state.radius * 0.45, state.top - state.radius * 0.85, state.right - state.left + state.radius * 0.9, bottom - state.top + state.radius, 24);
    ctx.stroke();
    ctx.restore();
  }

  function drawGrid() {
    forEachBubble((bubble, row, col) => {
      const center = cellCenter(row, col);
      const wobble = Math.sin(state.waveTime * 1.4 + bubble.wobble) * 0.7;
      drawBubble(center.x, center.y + wobble, state.radius, bubble.color);
    });
  }

  function drawAimPath() {
    if (state.projectile || state.paused || state.ended || state.transitioning) return;

    const dots = predictPath();
    ctx.save();
    for (let index = 0; index < dots.length; index += 1) {
      const dot = dots[index];
      const alpha = 0.68 * (1 - index / (dots.length + 2));
      const size = clamp(state.radius * (0.14 + index * 0.005), 3, 6);
      ctx.globalAlpha = alpha;
      drawBubble(dot.x, dot.y, size, state.current.color, true);
    }
    ctx.restore();
  }

  function predictPath() {
    const dots = [];
    const pos = {
      x: state.shooter.x,
      y: state.shooter.y - state.radius * 1.6
    };
    const vel = {
      x: Math.cos(state.aim),
      y: Math.sin(state.aim)
    };
    const step = state.radius * 0.54;
    let traveled = 0;
    let nextDot = state.radius * 0.9;
    const wallLeft = state.left + state.radius;
    const wallRight = state.right - state.radius;

    for (let index = 0; index < 900; index += 1) {
      pos.x += vel.x * step;
      pos.y += vel.y * step;
      traveled += step;

      if (pos.x <= wallLeft) {
        pos.x = wallLeft;
        vel.x = Math.abs(vel.x);
      }
      if (pos.x >= wallRight) {
        pos.x = wallRight;
        vel.x = -Math.abs(vel.x);
      }

      if (traveled >= nextDot) {
        dots.push({ x: pos.x, y: pos.y });
        nextDot += state.radius * 1.05;
      }

      if (pos.y <= state.top + state.radius * 0.5 || aimHitsBubble(pos.x, pos.y)) break;
      if (dots.length >= 24) break;
    }

    return dots;
  }

  function aimHitsBubble(x, y) {
    let hit = false;
    forEachBubble((_bubble, row, col) => {
      if (hit) return;
      const center = cellCenter(row, col);
      if (Math.hypot(center.x - x, center.y - y) <= state.radius * 1.86) hit = true;
    });
    return hit;
  }

  function drawProjectile() {
    if (!state.projectile) return;
    drawBubble(state.projectile.x, state.projectile.y, state.radius, state.projectile.color);
  }

  function drawShooter() {
    const current = state.current || { color: "lagoon" };
    const baseRadius = state.radius * 1.2;
    const x = state.shooter.x;
    const y = state.shooter.y;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(state.aim + Math.PI / 2);
    ctx.fillStyle = "rgba(38,48,66,0.18)";
    roundedRect(-state.radius * 0.18, -state.radius * 1.92, state.radius * 0.36, state.radius * 1.5, state.radius * 0.18);
    ctx.fill();
    ctx.restore();

    drawBubble(x, y, baseRadius, current.color);

    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.arc(x, y, baseRadius + 8 + Math.sin(state.waveTime * 1.8) * 2, 0, Math.PI * 2);
    ctx.strokeStyle = colorById(current.color).base;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  function drawFloaters() {
    for (const bubble of state.floaters) {
      ctx.save();
      ctx.globalAlpha = clamp(bubble.life, 0, 1);
      if (bubble.mote) {
        ctx.fillStyle = colorById(bubble.color).base;
        ctx.beginPath();
        ctx.arc(bubble.x, bubble.y, bubble.radius, 0, Math.PI * 2);
        ctx.fill();
      } else {
        drawBubble(bubble.x, bubble.y, bubble.radius, bubble.color);
      }
      ctx.restore();
    }
  }

  function drawParticles() {
    ctx.save();
    for (const particle of state.particles) {
      ctx.globalAlpha = clamp(particle.life, 0, 1);
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawBubble(x, y, radius, colorId, simple = false) {
    const color = colorById(colorId);
    ctx.save();

    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    const gradient = ctx.createRadialGradient(
      x - radius * 0.38,
      y - radius * 0.42,
      radius * 0.08,
      x + radius * 0.2,
      y + radius * 0.28,
      radius * 1.1
    );
    gradient.addColorStop(0, color.light);
    gradient.addColorStop(0.22, color.base);
    gradient.addColorStop(1, color.dark);
    ctx.fillStyle = gradient;
    ctx.fill();

    if (!simple) {
      ctx.globalAlpha = 0.34;
      ctx.beginPath();
      ctx.arc(x + radius * 0.26, y + radius * 0.28, radius * 0.72, 0.1, Math.PI * 0.95);
      ctx.strokeStyle = "rgba(0,0,0,0.36)";
      ctx.lineWidth = Math.max(1.4, radius * 0.09);
      ctx.stroke();

      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.ellipse(x - radius * 0.34, y - radius * 0.38, radius * 0.27, radius * 0.16, -0.65, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,0.78)";
      ctx.fill();
    }

    if (colorId === "pearl") {
      ctx.globalAlpha = 0.78;
      ctx.strokeStyle = "rgba(111, 150, 184, 0.6)";
      ctx.lineWidth = Math.max(1.2, radius * 0.08);
      ctx.beginPath();
      ctx.arc(x, y, radius * 0.82, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawVeil(text) {
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.fillRect(0, 0, state.width, state.height);
    if (text) {
      ctx.fillStyle = "rgba(38,48,66,0.7)";
      ctx.font = "700 34px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(text, state.width / 2, state.height / 2);
    }
    ctx.restore();
  }

  function roundedRect(x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  }

  function loop(time) {
    const dt = Math.min(0.033, (time - state.lastTime) / 1000 || 0);
    state.lastTime = time;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  canvas.addEventListener("pointermove", handlePointerMove);
  canvas.addEventListener("pointerdown", handlePointerDown);

  pauseButton.addEventListener("click", () => {
    if (state.ended) return;
    state.paused = !state.paused;
    pauseButton.textContent = state.paused ? "Resume" : "Pause";
    if (state.paused) {
      showMessage("Paused", "rest easy", 999999);
    } else {
      messageEl.classList.remove("is-visible");
      state.messageTimer = 0;
    }
    updateHud();
  });

  restartButton.addEventListener("click", resetGame);
  toggleScoresEl.addEventListener("click", () => {
    if (!state.ended) return;
    leaderboardEl.dataset.touched = "true";
    leaderboardEl.classList.toggle("is-open");
    syncScoresPanel();
  });
  refreshScoresEl.addEventListener("click", loadHighscores);
  scoreFormEl.addEventListener("submit", submitScore);
  window.addEventListener("resize", () => {
    resize();
    syncScoresPanel();
  });

  playerNameEl.value = storedPlayerName();
  renderHighscores([]);
  syncScoresPanel();
  resize();
  updateAim(state.pointer.x, state.pointer.y);
  loadHighscores();
  requestAnimationFrame(loop);
})();
