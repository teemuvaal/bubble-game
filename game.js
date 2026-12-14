(() => {
  "use strict";
  const { Board, LINE, STEP, MARGIN, PEARL, ROCK, FEVER, skills, bosses, worldIndex, clamp } = BubbleGame;
  const $ = (id) => document.getElementById(id);
  const canvas = $("game");
  const ctx = canvas.getContext("2d");
  const dialog = document.querySelector("dialog");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const shell = new Image();
  shell.src = "assets/shell.webp";
  const tau = Math.PI * 2;
  const format = (value) => value.toLocaleString();
  const palette = [
    ["Pink", "#ffaece", "#ff397f", "#dc0648", "#880345", "#ff759f"],
    ["Blue", "#a3faff", "#1dbfff", "#0060e8", "#102493", "#21eeff"],
    ["Gold", "#fffccb", "#ffeb39", "#ff9d00", "#c64802", "#fff13b"],
    ["Green", "#dcff9e", "#69ef40", "#08b759", "#016749", "#87ff54"],
    ["Purple", "#f0b5ff", "#c056ff", "#8223ea", "#480b9c", "#e685ff"],
    ["Orange", "#ffd5aa", "#ff9336", "#f4410d", "#ac1720", "#ffaf40"],
    ["Pearl", "#ffffff", "#ffddfe", "#9aefff", "#8273ea", "#ffffff"],
    ["Rock", "#e7f2ff", "#a3b4ca", "#596e95", "#28345c", "#91b7d4"]
  ];
  const worlds = [
    { name: "Coral Reef", art: "reef", hint: "Bursts pop nearby bubbles from level 3." },
    { name: "Sunken Ruins", art: "ruins", hint: "Cut the supports to drop rocks." },
    { name: "Jellyfish Gardens", art: "gardens", hint: "Match a bolt to sweep its row." },
    { name: "Glacial Deep", art: "glacier", hint: "Pop beside ice to thaw it." },
    { name: "The Abyss", art: "abyss", hint: "Chain bursts and bolts around rocks and ice." }
  ];
  const symbols = ["♥", "◆", "★", "●", "▲", "✚", "✦"];
  const view = {};
  let board, aim, guide, flight, pointer, panel, audio;
  let effects = [],
    last = 0,
    rise = 0,
    kick = 0,
    endDelay = 0;
  let dirty = true;
  shell.onload = () => {
    dirty = true;
  };
  let bonus = 0,
    noticeTime = 0;
  const keys = new Set();
  const records = BubbleRecords.load(read("bubbleRecords"));
  const player =
    read("bubblePlayer") ||
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join(
      ""
    );
  write("bubblePlayer", player);
  const suspended = [];
  function saveRun() {
    if (!suspended.length && !board.shots && !board.swapped) {
      write("bubbleRun", "null");
      return;
    }
    const runs = [...suspended, { board, aim }].map((run) => BubbleGame.checkpoint(run.board, run.aim));
    write("bubbleRun", JSON.stringify({ version: 1, runs }));
  }

  function resumeRun() {
    const runs = BubbleGame.recover(read("bubbleRun"), today());
    if (!runs.length) return false;
    ({ board, aim, bonus } = runs.pop());
    for (const run of runs) {
      suspended.push({ ...run, flight: null, effects: [], rise: 0, kick: 0, lastBadges: [] });
    }
    showWorld();
    resize();
    hud();
    return !!(board.shots || board.swapped || board.practice || board.day);
  }
  let shareResult,
    listRequest = 0,
    lastBadges = [];
  let dayOffset = 0;
  const today = () => new Date(Date.now() + dayOffset).toISOString().slice(0, 10);
  const dateLabel = (day) =>
    new Date(day).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
  async function syncDay() {
    if (location.protocol === "file:") return;
    try {
      const response = await fetch("/api/daily", { cache: "no-store" });
      if (!response.ok) return;
      const { day } = await response.json();
      const clock = Date.parse(response.headers.get("Date"));
      dayOffset = Number.isFinite(clock)
        ? clock - Date.now()
        : Date.parse(day) - Date.parse(new Date().toISOString().slice(0, 10));
      $("daily").classList.toggle("done", records.lastDay === today());
      if (panel === "daily") showChallenge();
    } catch {
      /* Local UTC still allows offline practice. */
    }
  }

  function read(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  function write(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* Optional preferences. */
    }
  }
  let sound = read("bubbleSound") !== "off";
  $("symbols").checked = read("bubbleShapes") === "on";
  $("sound").setAttribute("aria-pressed", sound);
  $("playerName").value = read("bugglePlayerName") || "";

  function unlockAudio() {
    if (!sound || !window.AudioContext) return;
    try {
      audio ??= new AudioContext();
      if (audio.state === "suspended") audio.resume().catch(() => {});
    } catch {
      audio = null;
    }
  }
  function tone(start, end, delay = 0, duration = 0.12, volume = 0.055) {
    if (!audio || !sound || audio.state !== "running") return;
    const at = audio.currentTime + delay;
    const osc = audio.createOscillator(),
      gain = audio.createGain();
    osc.frequency.setValueAtTime(start, at);
    osc.frequency.exponentialRampToValueAtTime(end, at + duration);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.009);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + duration);
  }

  function circle(g, x, y, radius, fill, stroke, width) {
    g.beginPath();
    g.arc(x, y, radius, 0, tau);
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = width;
      g.stroke();
    }
  }

  // Pre-render the layers of glass once. A full board is then just sprite blits.
  function sprite([, light, base, mid, dark, rim], finish) {
    const image = document.createElement("canvas");
    image.width = image.height = 192;
    const g = image.getContext("2d");
    g.translate(96, 96);
    g.scale(91, 91);
    const gradient = g.createRadialGradient(-0.36, -0.55, 0.02, 0, 0.04, 1.08);
    [light, base, mid, dark, rim].forEach((color, i) =>
      gradient.addColorStop([0, 0.42, 0.71, 0.88, 1][i], color)
    );
    circle(g, 0, 0, 0.99, gradient, "#061454a6", 0.028);
    g.save();
    g.scale(1, 0.58);
    const glow = g.createRadialGradient(0.1, 1, 0, 0.1, 1, 0.71);
    glow.addColorStop(0, rim);
    glow.addColorStop(1, rim + "00");
    g.globalCompositeOperation = "screen";
    g.globalAlpha = 0.67;
    circle(g, 0.1, 1, 0.71, glow);
    g.restore();
    g.lineCap = "round";
    function arc(radius, start, end, width, color) {
      g.beginPath();
      g.arc(0, 0, radius, start, end);
      g.strokeStyle = color;
      g.lineWidth = width;
      g.stroke();
    }
    arc(0.94, 3.13, 5.85, 0.042, "#ffffff70");
    arc(0.864, 0.48, 1.65, 0.05, rim);
    arc(0.86, 0.86, 1.19, 0.035, "#ffffffcb");
    g.beginPath();
    g.ellipse(-0.366, -0.557, 0.294, 0.158, -0.52, 0, tau);
    g.fillStyle = "#fffffff2";
    g.fill();
    circle(g, -0.68, -0.243, 0.078, "#ffffffdc");
    circle(g, 0.42, 0.63, 0.048, "#ffffffbf");
    if (finish === "pop") {
      for (const size of [0.74, 0.85]) circle(g, 0, 0, size, null, "#d4ffffc9", 0.044);
      circle(g, 0.54, -0.54, 0.085, "#fff");
    } else if (finish === "perfect") {
      for (let i = 0; i < 8; i++) {
        g.rotate(tau / 8);
        g.fillStyle = i % 2 ? "#ffffff50" : "#18124524";
        g.fill(new Path2D("M0 -.98L.693 -.693L.37 -.37L0 -.52Z"));
      }
      circle(g, 0, 0, 0.54, null, "#ffffff85", 0.035);
    } else if (finish === "combo") {
      g.fillStyle = "#fffed6";
      for (const [x, y, size] of [
        [0.46, -0.48, 0.21],
        [-0.47, 0.38, 0.16],
        [0.27, 0.62, 0.11]
      ]) {
        g.save();
        g.translate(x, y);
        g.scale(size, size);
        g.fill(new Path2D("M0 -1Q.12 -.1 1 0Q.12 .1 0 1Q-.12 .1 -1 0Q-.12 -.1 0 -1"));
        g.restore();
      }
      arc(0.86, 0.2, 2.4, 0.065, "#fbdfff");
    } else if (finish === "stars") {
      circle(g, 0, 0, 0.91, null, "#ffdd52", 0.105);
      for (let i = 0; i < 12; i++) {
        g.rotate(tau / 12);
        circle(g, 0, 0.78, 0.055, "#fff3a1");
      }
    }
    return image;
  }
  const finishes = new Map();
  function sprites(id) {
    if (!finishes.has(id))
      finishes.set(
        id,
        palette.map((color) => sprite(color, id))
      );
    return finishes.get(id);
  }
  const stone = new Path2D("M-.98 -.11L-.58 -.82L.22 -.98L.86 -.54L.98 .27L.45 .89L-.41 .95L-.9 .5Z");
  const facets = [
    ["#ccdef3", "M-.98 -.11L-.58 -.82L.22 -.98L.52 -.44L-.41 -.26Z"],
    ["#829ab9", "M-.41 -.26L.52 -.44L.62 .22L.03 .58L-.55 .33Z"],
    ["#577092", "M-.98 -.11L-.41 -.26L-.55 .33L-.41 .95L-.9 .5Z"],
    ["#475978", "M.52 -.44L.86 -.54L.98 .27L.62 .22Z"],
    ["#303f62", "M.16 -.36L-.04 -.07L.18 .01L-.22 .47L-.07 .1L-.28 -.03Z"]
  ].map(([fill, path]) => [fill, new Path2D(path)]);
  const icons = {
    bolt: new Path2D("M.04 -.8L-.53 .12H-.08L-.26 .8L.58 -.19H.12L.46 -.8Z"),
    burst: new Path2D(
      "M0 -.84L.21 -.42L.6 -.6L.42 -.21L.84 0L.42 .21L.6 .6L.21 .42L0 .84L-.21 .42L-.6 .6L-.42 .21L-.84 0L-.42 -.21L-.6 -.6L-.21 -.42Z"
    ),
    ice: new Path2D("M0 0V-.73M-.19 -.57L0 -.39L.19 -.57"),
    anchor: new Path2D(
      "M0 -.3V.73M-.37 -.18H.37M-.73 .16Q0 1.24 .73 .16M-.78 .48L-.73 .16L-.45 .24M.78 .48L.73 .16L.45 .24"
    ),
    heart: new Path2D("M0 .74C-1.6 -.35 -.48 -1.16 0 -.49C.48 -1.16 1.6 -.35 0 .74Z"),
    fish: new Path2D("M-.43 0Q.18 -1 .85 0Q.18 1 -.43 0L-.8 .48V-.48Z")
  };
  const crystal = new Path2D("M0 -1.05L.91 -.52V.52L0 1.05L-.91 .52V-.52Z");
  function mark(g, x, y, radius, kind, compact) {
    g.save();
    g.translate(x, y);
    g.scale(radius, radius);
    g.lineJoin = g.lineCap = "round";
    if (kind === "anchor" || kind === "fish") {
      circle(g, 0, 0, 0.92, kind === "anchor" ? "#342360" : "#015088", "#fff18b", 0.12);
      if (kind === "anchor") {
        g.strokeStyle = "#ffcf4c";
        g.lineWidth = 0.16;
        g.stroke(icons.anchor);
        circle(g, 0, -0.52, 0.19, null, "#fff392", 0.15);
      } else {
        g.fillStyle = "#ffb02c";
        g.fill(icons.fish);
        circle(g, 0.43, -0.04, 0.115, "#210c57");
      }
      g.restore();
      return;
    }
    if (kind === "ice") {
      g.fillStyle = "#a5faff48";
      g.fill(crystal);
      g.strokeStyle = "#caffff";
      g.lineWidth = 0.11;
      g.stroke(crystal);
    }
    if (compact) {
      g.translate(0.49, 0.43);
      g.scale(0.6, 0.6);
      circle(g, 0, 0, 0.92, "#053469");
    } else g.scale(0.79, 0.79);
    const icon = icons[kind];
    if (kind === "ice") {
      for (const [color, width] of [
        ["#114383", 0.23],
        ["white", 0.115]
      ]) {
        g.strokeStyle = color;
        g.lineWidth = width;
        for (let i = 0; i < 6; i++) {
          g.stroke(icon);
          g.rotate(tau / 6);
        }
      }
    } else {
      g.strokeStyle = "#231559";
      g.lineWidth = 0.2;
      g.stroke(icon);
      g.fillStyle = kind === "heart" ? "#ff487c" : kind === "bolt" ? "#fff368" : "#fffce2";
      g.fill(icon);
    }
    g.restore();
  }
  function bubble(g, x, y, radius, color) {
    if (color === ROCK) {
      g.save();
      g.translate(x, y);
      g.scale(radius, radius);
      g.fillStyle = "#28395d";
      g.fill(stone);
      for (const [fill, path] of facets) {
        g.fillStyle = fill;
        g.fill(path);
      }
      g.lineWidth = 0.07;
      g.strokeStyle = "#b3d5ee";
      g.stroke(stone);
      g.restore();
      return;
    }
    const side = radius * 1.045;
    const finish = color === PEARL ? "" : profile.equipped.bubbles;
    g.drawImage(sprites(finish)[color], x - side, y - side, side * 2, side * 2);
    if ($("symbols").checked || color === PEARL) {
      g.font = "900 " + radius * 1.02 + "px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = "#081554bd";
      g.fillText(symbols[color], x, y + radius * 0.09);
    }
  }

  function showLegend() {
    const legend = $("legend");
    legend.replaceChildren();
    for (const [kind, color, tip] of [
      ["burst", 0, "Burst pops all its neighbors."],
      ["rock", ROCK, "Drop rocks by cutting them loose."],
      ["bolt", 4, "Bolt sweeps a whole row."],
      ["ice", 1, "Pop beside ice to thaw it, then match its color."]
    ]) {
      const sample = document.createElement("canvas");
      sample.width = sample.height = 80;
      const g = sample.getContext("2d");
      bubble(g, 40, 40, 35, color);
      if (color !== ROCK) mark(g, 40, 40, 35, kind, $("symbols").checked);
      const hint = document.createElement("span");
      hint.textContent = tip;
      legend.append(sample, hint);
    }
  }

  function resize() {
    const { width: w, height: h } = canvas.getBoundingClientRect();
    if (!w || !h) return;
    const dpr = Math.min(2, Math.max(w < 1600 ? 1.5 : 1, window.devicePixelRatio || 1));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const pad = Math.min(14, h * 0.018);
    const height = board.day || board.skill ? board.origin.y + 2.8 : LINE + 5.8;
    const scale = Math.min((w - 2 * pad) / (board.cols * 2 + 0.55), (h - pad) / height);
    const size = clamp(scale, Math.min(18, h / 19), w / 14);
    let top = pad;
    if (board.day || board.skill) {
      const spare = h - pad - board.origin.y * scale - size * 2.26;
      top += Math.max(0, spare * 0.47);
      $("dayBadge").hidden = !board.day || top < 45;
      $("dayBadge").style.setProperty("--badge-y", top * 0.48 + "px");
      if (board.day) $("dayBadge").textContent = "Daily challenge · " + dateLabel(board.day);
    } else {
      $("dayBadge").hidden = true;
      board.origin.y = Math.round(clamp((h - size * 2.26 - top) / scale, 20, 100) * 1000) / 1000;
    }
    Object.assign(view, { w, h, dpr, scale, size, top, left: w / 2 - board.cols * scale });
    $("world").hidden = !!board.day || view.left < 245;
    $("notice").style.top = board.config.upsideDown ? "31%" : "69%";
    const dock = $("dock");
    dock.style.top =
      (board.config.upsideDown ? h - (top + board.origin.y * scale) : top + board.origin.y * scale) + "px";
    dock.style.setProperty("--size", size + "px");
    guide = null;
    dirty = true;
    pointer = null;
  }

  function refreshDock() {
    for (const id of ["swap", "pearl"]) {
      const g = $(id).querySelector("canvas").getContext("2d");
      g.clearRect(0, 0, 180, 180);
      circle(g, 90, 90, 81, "#031f58ad", "#8cedff9c", 4);
      if (id === "swap") {
        bubble(g, 90, 90, 66, board.next);
        $("swap").setAttribute("aria-label", "Swap with " + palette[board.next][0]);
      } else {
        const ready = board.current === PEARL || board.next === PEARL;
        const max = board.config.charge;
        for (let i = 0; i < max; i++) {
          const start = (i * tau) / max - Math.PI / 2;
          g.beginPath();
          g.arc(90, 90, 78, start + 0.04, start + tau / max - 0.04);
          g.lineWidth = 13;
          g.strokeStyle = ready || i < board.charge ? "#fff48c" : "#71cfff88";
          g.stroke();
        }
        bubble(g, 90, 90, 53, PEARL);
        $("pearl").setAttribute(
          "aria-label",
          ready ? "Pearl ready" : "Pearl charge " + board.charge + " of " + max
        );
      }
    }
  }
  function hud() {
    $("daily").setAttribute("aria-pressed", Boolean(board.day));
    $("daily").classList.toggle("done", records.lastDay === today());
    $("levelLabel").textContent =
      board.day || board.skill ? "Shots left" : board.practice ? "Practice" : "Level";
    $("level").textContent = board.day || board.skill ? board.shotsLeft : board.level;
    $("level").style.color =
      (board.day && board.shotsLeft <= 5) || (board.skill && board.shotsLeft <= 1) ? "#ffac7b" : "";
    $("score").textContent = format(board.score);
    $("profileButton").setAttribute("aria-label", "Score " + format(board.score) + " · My profile");
    $("score").classList.toggle("long", board.score >= 100000);
    $("combo").textContent = "×" + board.multiplier;
    $("combo").classList.toggle("hot", board.multiplier > 1);
    $("comboLabel").textContent = board.fever ? "Fever" : "Combo";
    $("heat").hidden = !!board.day || !!board.skill;
    $("heat").style.setProperty("--charge", 100 * Math.min(board.streak / FEVER, 1) + "%");
    document.querySelector("main").classList.toggle("fever", board.fever);
    if (board.boss) {
      const left = board.targets;
      $("objective").textContent = left
        ? "Drop " + left + (left === 1 ? " anchor" : " anchors")
        : "Defeated!";
      $("health").replaceChildren();
      for (let i = 0; i < board.boss.hp; i++) {
        const segment = document.createElement("i");
        if (i < left) segment.className = "live";
        $("health").append(segment);
      }
      $("attack").textContent = board.boss.attack + " in " + board.attackIn;
      $("attack").classList.toggle("urgent", board.attackIn <= 2);
    }
    const tide = $("tide");
    tide.replaceChildren();
    for (let i = 0; i < board.config.limit; i++) {
      const pip = document.createElement("i");
      if (i < board.misses) pip.className = "filled";
      tide.append(pip);
    }
    tide.setAttribute("aria-valuemax", board.config.limit);
    tide.setAttribute("aria-valuenow", board.misses);
    $("pressure").classList.toggle("warning", board.misses + 1 >= board.config.limit || board.deepIn <= 2);
    $("tideLabel").textContent =
      board.deepIn <= 2 ? "Deep in " + board.deepIn : board.tideRows > 1 ? "Tide +2" : "Tide";
    refreshDock();
  }
  function showWorld() {
    const world = worlds[board.skill?.world ?? worldIndex(board.level)];
    $("mission").hidden = !(board.skill || board.boss);
    $("enemy").hidden = $("bossStatus").hidden = !board.boss;
    $("retry").hidden = !board.skill;
    $("pearl").hidden = !!board.skill;
    $("skills").hidden = !!board.day;
    $("pressure").hidden = !!board.skill;
    $("skillPar").hidden = !board.skill;
    if (board.skill) {
      $("missionName").textContent = board.skill.name;
      $("objective").textContent = board.skill.goal;
      $("par").textContent = board.skill.par;
    }
    if (board.boss) {
      $("enemy").src = "assets/" + board.boss.art + ".svg";
      $("missionName").textContent = board.boss.name;
    }
    const main = document.querySelector("main");
    main.style.setProperty("--scene", "url(assets/" + world.art + ".webp)");
    main.style.setProperty("--portrait", "url(assets/" + world.art + "-tall.webp)");
    $("worldName").textContent = world.name;
    $("worldLabel").textContent = board.skill
      ? "Skill challenges"
      : board.practice
        ? "Practice · Dive map"
        : "Dive map";
    $("levelMenu").title = board.day ? "Daily challenge" : "Dive map · " + world.name;
    $("levelMenu").classList.toggle("hasMap", !board.day);
  }

  function showMap(skillView = false) {
    $("worldTab").setAttribute("aria-pressed", !skillView);
    $("skillTab").setAttribute("aria-pressed", skillView);
    $("worldList").hidden = skillView;
    $("skillList").hidden = !skillView;
    $("mapView").scrollTop = 0;
    if (skillView) return showSkills();
    $("mapIntro").textContent = "Pick a level to practice. Face a boss every five levels.";
    const list = $("worldList");
    list.replaceChildren();
    let total = 0;
    worlds.forEach(({ name, art, hint }, i) => {
      const card = document.createElement("section");
      card.style.setProperty("--cover", "url(assets/" + art + ".webp)");
      const title = document.createElement("h3");
      title.textContent = name;
      const tip = document.createElement("span");
      tip.textContent = hint;
      const buttons = document.createElement("div");
      for (let j = 1; j <= 5; j++) {
        const n = i * 5 + j;
        const best = clamp(Number(records.stars?.[n]) || 0, 0, 3);
        total += best;
        const button = document.createElement("button");
        button.textContent = n;
        button.setAttribute("aria-label", "Practice level " + n + " · " + name + " · " + best + " stars");
        if (n === board.level && !board.skill) button.setAttribute("aria-current", "step");
        if (j === 5) {
          const icon = document.createElement("img");
          icon.src = "assets/" + bosses[i].art + ".svg";
          icon.alt = "";
          button.append(icon);
          button.title = "Boss · " + bosses[i].name;
          button.setAttribute("aria-label", button.getAttribute("aria-label") + " · " + button.title);
        }
        const rating = document.createElement("small");
        rating.textContent = "★".repeat(best);
        button.append(rating);
        button.onclick = () => {
          if (!board.practice) suspendRun();
          start(false, "", n);
          closePanel();
        };
        buttons.append(button);
      }
      card.append(title, tip, buttons);
      list.append(card);
    });
    $("starCount").textContent = "★ " + total + " / 75 collected in Classic · Practice is unranked";
  }

  function showSkills() {
    $("mapIntro").textContent = "Finish at or under par for three stars. Classic stays paused.";
    const list = $("skillList");
    list.replaceChildren();
    let total = 0;
    for (const skill of skills) {
      const card = document.createElement("button");
      card.style.setProperty("--cover", "url(assets/" + worlds[skill.world].art + ".webp)");
      const pic = document.createElement("canvas");
      pic.width = 288;
      pic.height = 128;
      const g = pic.getContext("2d");
      g.scale(16, 16);
      const demo = new Board(9, "", skill);
      for (const { x, y, r, c, color } of demo.cells()) {
        const kind = demo.specials[r][c];
        bubble(g, x, y, 1, color);
        if (kind) mark(g, x, y, 1, kind, false);
      }
      const name = document.createElement("strong"),
        goal = document.createElement("span"),
        rating = document.createElement("small");
      name.textContent = skill.name;
      goal.textContent = skill.goal;
      const best = clamp(Number(records.skills?.[skill.id]) || 0, 0, 3);
      total += best;
      rating.textContent =
        "★".repeat(best) + "☆".repeat(3 - best) + "   ·   " + skill.limit + " shots   ·   Par " + skill.par;
      card.setAttribute(
        "aria-label",
        skill.name +
          ". " +
          skill.goal +
          ". " +
          skill.limit +
          " shots. Par " +
          skill.par +
          ". " +
          best +
          " stars."
      );
      card.append(pic, name, goal, rating);
      card.onclick = () => {
        if (!board.practice) suspendRun();
        start(false, "", 0, skill);
        closePanel();
      };
      list.append(card);
    }
    $("starCount").textContent =
      "★ " + total + " / " + skills.length * 3 + " skill stars · Saved on this device";
  }
  function notice(text, seconds = 1.4) {
    $("notice").textContent = text;
    noticeTime = seconds;
  }
  function start(next = false, day = "", practiceLevel = 0, skill = null) {
    if (next) {
      board.level++;
      board.startLevel();
    } else {
      board = new Board(canvas.clientWidth / canvas.clientHeight < 1 ? 9 : 15, day, skill);
      if (practiceLevel) {
        board.practice = true;
        board.level = practiceLevel;
        board.startLevel();
      }
      board.previousBest = records.score;
    }
    aim = -Math.PI / 2;
    flight = null;
    effects = [];
    lastBadges = [];
    rise = kick = endDelay = 0;
    notice("");
    showWorld();
    if (
      !skill &&
      (board.practice || (board.level > 1 && worldIndex(board.level - 1) !== worldIndex(board.level)))
    ) {
      const world = worlds[worldIndex(board.level)];
      notice(world.name + "\n" + world.hint, 2.4);
    }
    if (board.level === 3) notice("Burst bubbles\nMatch the marked color to pop its neighbors.", 2.5);
    if (board.config.upsideDown) notice("Topsy-turvy\nShoot down this round", 2.4);
    if (board.config.mirror) notice("Mirror lake\nAim left to shoot right", 2.4);
    if (board.boss) notice("Cut the supports above gold anchors\nEach drop resets the attack", 2.5);
    resize();
    hud();
  }

  function drawField() {
    const { cols, grid } = board;
    const width = cols * 2;
    const risk = grid[9].some((x) => x !== null);
    const border = ctx.createLinearGradient(0, 0, 0, LINE);
    border.addColorStop(0, "#023c7c75");
    border.addColorStop(0.85, "#012a6a55");
    border.addColorStop(1, "#00245e16");
    ctx.beginPath();
    ctx.roundRect(-0.2, -0.18, width + 0.4, LINE + 0.18, [0.9, 0.9, 0.28, 0.28]);
    ctx.fillStyle = border;
    ctx.fill();
    ctx.save();
    ctx.lineWidth = 0.075;
    ctx.strokeStyle = board.fever ? "#ffd46b" : "#adf8ff99";
    ctx.beginPath();
    ctx.moveTo(-0.2, LINE);
    ctx.arcTo(-0.2, -0.18, width, -0.18, 0.92);
    ctx.arcTo(width + 0.2, -0.18, width + 0.2, LINE, 0.92);
    ctx.lineTo(width + 0.2, LINE);
    ctx.stroke();
    ctx.strokeStyle = risk ? "#ff8c77" : "#a8f4ff9e";
    ctx.setLineDash([0.3, 0.28]);
    ctx.beginPath();
    ctx.moveTo(0, LINE);
    ctx.lineTo(width, LINE);
    ctx.stroke();
    for (const side of [0, width]) {
      ctx.save();
      ctx.translate(side, LINE);
      if (side) ctx.scale(-1, 1);
      ctx.beginPath();
      ctx.moveTo(-0.39, -0.27);
      ctx.lineTo(0.18, 0);
      ctx.lineTo(-0.39, 0.27);
      ctx.fillStyle = risk ? "#ff7966" : "#b5fbff";
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    const dy = -STEP * rise;
    ctx.save();
    ctx.beginPath();
    ctx.rect(-0.1, -0.12, width + 0.2, LINE + 2);
    ctx.clip();
    grid.forEach((row, r) =>
      row.forEach((color, c) => {
        if (color === null) return;
        const { x, y } = board.center(r, c);
        const kind = board.specials[r][c];
        if (kind !== "anchor" && kind !== "fish") {
          bubble(ctx, x, y + dy, 0.997, color);
          if (board.fever && color !== ROCK) circle(ctx, x, y + dy, 0.97, null, "#ffdf818c", 0.06);
        }
        if (kind) mark(ctx, x, y + dy, 1, kind, $("symbols").checked);
      })
    );
    ctx.restore();
  }

  function along(path, d) {
    let i = 1;
    while (path[i + 1] && path[i].distance < d) i++;
    const a = path[i - 1],
      b = path[i];
    const t = clamp((d - a.distance) / (b.distance - a.distance), 0, 1);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }
  function drawGuide() {
    guide ??= board.trace(aim);
    const { path, distance, spot, pops } = guide;
    const color = palette[board.current];
    for (let d = 2.3; d < distance - 1.15; d += 0.74) {
      const p = along(path, d);
      if (Math.hypot(p.x - spot.x, p.y - spot.y) < 1.27) continue;
      circle(ctx, p.x, p.y, 0.132, board.fever ? "#ffd553" : "#ffffffec");
    }
    for (const p of path.slice(1, -1)) {
      circle(ctx, p.x, p.y, 0.44, "#ffffff40");
      circle(ctx, p.x, p.y, 0.23, color[1], "white", 0.075);
    }
    if (guide.fault) {
      circle(ctx, spot.x, spot.y, 0.95, "#ff436c70", "#ff6677", 0.15);
      ctx.beginPath();
      ctx.moveTo(spot.x - 0.35, spot.y - 0.35);
      ctx.lineTo(spot.x + 0.35, spot.y + 0.35);
      ctx.moveTo(spot.x - 0.35, spot.y + 0.35);
      ctx.lineTo(spot.x + 0.35, spot.y - 0.35);
      ctx.strokeStyle = "white";
      ctx.lineWidth = 0.14;
      ctx.stroke();
      return;
    }
    circle(ctx, spot.x, spot.y, 0.94, color[2] + "59", pops.length ? "#fff" : "#ffffffbc", 0.075);
    if (pops.length) {
      for (const p of guide.drops)
        if (p.mark === "anchor" || p.mark === "fish") circle(ctx, p.x, p.y, 1.08, null, "#ffdb3b", 0.14);
      ctx.save();
      ctx.globalAlpha = 0.68;
      for (const p of pops) circle(ctx, p.x, p.y, 0.97, null, "#ffffec", 0.063);
      ctx.setLineDash([0.22, 0.13]);
      for (const p of guide.thaw) circle(ctx, p.x, p.y, 1.08, null, "#6fffff", 0.13);
      ctx.restore();
    }
  }

  const wings = {
    scout: new Path2D("M0 1.53Q-1.6 1.7 -2.72 -.95L-1.48 -.35L-1.69 -1.6L-.7 -.79L0 -1.69Z"),
    daily: new Path2D("M0 -1.35C-1.3 -1.24 -1.9 -1.42 -3.13 -.53C-1.8 -.62 -2.8 1.2 -1.26 1.08L0 1.6Z"),
    kraken: new Path2D(
      "M0 -1.38C-1.6 -1.6 -2.04 .64 -2.41 -.41Q-2.58 -.87 -2 -.93C-3.54 -1.6 -3.03 .65 -2.02 .55Q-2.65 1.14 -2.79 .69Q-2.8 1.78 -1.31 1.23L0 1.62Z"
    )
  };
  function launcher(g, id) {
    if (!id) {
      if (shell.naturalWidth) g.drawImage(shell, -2.62, -1.62, 5.24, 3.38);
      return;
    }
    const [top, middle, base] = {
      scout: ["#ffffb3", "#ffac20", "#b13a0b"],
      daily: ["#c0fffd", "#29cefa", "#093795"],
      kraken: ["#ffc0ff", "#b74bff", "#431077"]
    }[id];
    const gradient = g.createLinearGradient(0, -1.44, 0, 1.66);
    gradient.addColorStop(0, top);
    gradient.addColorStop(0.52, middle);
    gradient.addColorStop(1, base);
    g.save();
    g.lineJoin = "round";
    for (let i = 0; i < 2; i++) {
      g.scale(-1, 1);
      g.lineWidth = 0.11;
      g.strokeStyle = top;
      g.fillStyle = gradient;
      g.fill(wings[id]);
      g.stroke(wings[id]);
      for (let j = 0; j < 3; j++) circle(g, -1.3 - 0.22 * j, 0.84 - 0.26 * j, 0.082, top);
    }
    circle(g, 0, 0, 1.42, gradient, top, 0.06);
    circle(g, 0, 1.34, 0.23, "#38f0ff", top, 0.09);
    g.restore();
  }
  const starParticle = new Path2D("M0 -1L.24 -.31L.98 0L.24 .31L0 1L-.24 .31L-.98 0L-.24 -.31Z");
  function particle(g, id, x, y, size, color, age) {
    if (!id) return circle(g, x, y, size, color);
    if (id === "skill") return circle(g, x, y, size * 1.6, "#97edff66", "#ceffff", size * 0.32);
    g.save();
    g.translate(x, y);
    g.scale(size, size);
    g.rotate(age * 8);
    if (id === "fever") {
      g.scale(2, 2);
      g.fillStyle = "#fff38d";
      g.fill(starParticle);
    } else {
      g.fillStyle = ["#ff699f", "#6efcff", "#ffed6b", "#8dff8d"][Math.floor(Math.abs(x * 7 + y)) % 4];
      g.fillRect(-0.85, -1.6, 1.7, 3.2);
    }
    g.restore();
  }
  function preview(sample, slot, id) {
    const g = sample.getContext("2d");
    g.translate(72, 46);
    g.scale(22, 22);
    if (slot === "launcher") {
      launcher(g, id);
      g.drawImage(sprites(profile.equipped.bubbles)[0], -1.23, -1.23, 2.46, 2.46);
    } else if (slot === "bubbles") {
      g.drawImage(sprites(id)[1], -0.36, -1.5, 3.15, 3.15);
      g.drawImage(sprites(id)[0], -2.82, -1.7, 3.4, 3.4);
    } else {
      for (let i = 0; i < 11; i++)
        particle(
          g,
          id,
          Math.cos(i * 2.4) * 2.22,
          Math.sin(i * 2.4) * (i % 2 ? 0.75 : 1.55),
          0.26,
          i % 2 ? "#fff" : "#66edff",
          i
        );
    }
  }
  const profile = BubbleProfile.create({
    records,
    read,
    write,
    preview,
    redraw() {
      dirty = true;
      refreshDock();
    }
  });

  function drawLauncher() {
    const { x, y } = board.origin;
    const k = view.size / view.scale;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k, k);
    if (board.fever) {
      const glow = ctx.createRadialGradient(0, 0, 0.7, 0, 0, 3.8);
      glow.addColorStop(0, "#fffabc");
      glow.addColorStop(0.52, "#ff8728bf");
      glow.addColorStop(1, "#ff445000");
      circle(ctx, 0, 0, 3.8, glow);
    }
    ctx.save();
    ctx.translate(0, kick * 0.22);
    launcher(ctx, profile.equipped.launcher);
    ctx.restore();
    if (!flight) {
      circle(ctx, 0, 0.02, 1.26, "#2e1059aa", "#fff5d5", 0.065);
      bubble(ctx, 0, 0, 1.2, board.current);
    }
    ctx.restore();
  }

  function sparks(p, color, n, delay = 0) {
    if (reduced.matches) return;
    for (let i = 0; i < n; i++) {
      const angle = (tau * i) / n + Math.random() * 0.5;
      const speed = 3 + Math.random() * 6;
      effects.push({
        ...p,
        kind: "spark",
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color: i % 2 ? "#ffffff" : palette[color][1],
        life: 0.25 + Math.random() * 0.28,
        age: -delay
      });
    }
  }
  function impact(shot) {
    const { drops, points, rows, earned, bonus: extra, damage, attack } = board.resolve(shot);
    lastBadges = BubbleRecords.update(records, board, shot);
    if (!board.practice || (board.skill && board.cleared)) {
      write("bubbleRecords", JSON.stringify(records));
      const unlocked = profile.update();
      if (unlocked.length) {
        if (board.cleared || board.over) lastBadges.unshift(...unlocked);
        tone(784, 1175, 0.18, 0.26);
      }
    }
    saveRun();
    if (points) profile.vibrate(board.cleared ? 38 : damage ? 28 : 12);
    guide = flight = null;
    const huge = !shot.fault && shot.pops.length + drops.length >= 10;
    const dramatic = huge && !reduced.matches;
    for (const p of shot.pops) {
      if (reduced.matches || shot.fault) break;
      const delay = Math.min(0.25, Math.hypot(p.x - shot.spot.x, p.y - shot.spot.y) * (huge ? 0.027 : 0.016));
      sparks(p, p.color, 8, delay);
      effects.push({ ...p, kind: "ring", age: -delay, life: 0.27 });
    }
    if (!reduced.matches && !shot.fault) {
      for (const action of shot.triggers) effects.push({ ...action, age: 0, life: 0.42 });
      for (const p of shot.thaw) sparks(p, PEARL, 14);
      for (const p of drops)
        effects.push({
          ...p,
          kind: "drop",
          vx: Math.random() * 6 - 3,
          vy: -2,
          age: -0.12,
          life: dramatic ? 1.12 : 0.76
        });
      if (points) {
        $("score").animate([{ scale: 1 }, { scale: 1.16 }, { scale: 1 }], { duration: 230 });
        if (board.multiplier > 1)
          $("combo").animate([{ scale: 1 }, { scale: 1.32, color: "#fff" }, { scale: 1 }], { duration: 350 });
      }
      if (dramatic)
        canvas.animate(
          [{ translate: "0" }, { translate: "0 2px" }, { translate: "0 -1px" }, { translate: "0" }],
          { duration: 165 }
        );
    }
    if (points) {
      const notes = [262, 294, 330, 392, 440, 523, 587, 659, 784, 880, 1047, 1175, 1319, 1568];
      if (board.fever) {
        sparks(board.origin, 2, 18);
        tone(330, 660, 0.06, 0.22, 0.04);
        if (board.streak === FEVER) [659, 880, 1319].forEach((n, i) => tone(n, n, 0.18 + 0.07 * i, 0.3));
      }
      for (let i = 0; i < Math.min(shot.pops.length, 7); i++) {
        const pitch = notes[board.multiplier - 1 + i];
        tone(pitch * 0.8, pitch, i * (dramatic ? 0.052 : 0.033), 0.18);
      }
      if (huge) [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.24 + i * 0.045, 0.4, 0.035));
      if (drops.length) tone(1020, 220, 0.12, 0.32);
      if (shot.thaw.length) tone(1280, 1900, 0.1, 0.18);
      if (shot.triggers.some((p) => p.kind === "bolt")) tone(1320, 150, 0.04, 0.32);
      if (shot.triggers.some((p) => p.kind === "burst")) tone(160, 600, 0, 0.25);
      const action = { burst: "Burst", bolt: "Bolt" }[shot.triggers[0]?.kind];
      const note = [
        shot.triggers.length > 1 ? "Chain ×" + shot.triggers.length : action,
        shot.thaw.length && shot.thaw.length + " thawed",
        shot.pops.length + " popped",
        drops.length && drops.length + " dropped",
        shot.bank && "Bank +50%",
        board.multiplier > 1 && (board.fever ? "Fever ×" : "×") + board.multiplier
      ].filter(Boolean);
      effects = effects.filter((p) => p.kind !== "label");
      effects.push({
        x: clamp(shot.spot.x, 7, board.cols * 2 - 7),
        y: Math.max(3, shot.spot.y + 1),
        text: "+" + format(points),
        detail: note.join(" · "),
        huge,
        kind: "label",
        age: 0,
        life: 1.12
      });
    } else tone(230, 110);
    if (rows) {
      rise = reduced.matches ? 0 : rows;
      tone(280, 90, 0, 0.5);
      notice(rows === 1 ? "Tide rising!" : "Double tide!");
    } else if (earned) {
      notice("Pearl ready!");
      tone(660, 1320, 0.23, 0.26);
    } else if (lastBadges.length && !board.over && !board.cleared) {
      notice(lastBadges[0], 0.95);
    }
    if (damage || attack) {
      notice(damage ? "Boss hit! −" + damage : attack + "!", 1);
      tone(damage ? 260 : 175, damage ? 900 : 60, 0.04, 0.32);
      if (!reduced.matches)
        $("enemy").animate(
          [
            { transform: "scale(1)" },
            { transform: damage ? "scale(.7) rotate(-12deg)" : "scale(1.3)" },
            { transform: "scale(1)" }
          ],
          { duration: 380 }
        );
    } else if (board.fever && board.streak === FEVER) notice("FEVER!  ×5", 1);
    if (board.over || board.cleared) {
      endDelay = reduced.matches ? 0.15 : dramatic ? 1.25 : 0.85;
      bonus = extra;
      const melody = board.over ? [330, 247, 165] : [523, 659, 784, 1047];
      melody.forEach((f, i) => tone(f, f, 0.19 + i * 0.1, 0.33));
    }
    hud();
  }

  function drawEffects() {
    ctx.save();
    for (const p of effects) {
      if (p.age < 0) {
        if (p.kind === "ring" || p.kind === "drop") {
          ctx.globalAlpha = 1;
          if (p.mark === "fish" || p.mark === "anchor") mark(ctx, p.x, p.y, 1, p.mark, false);
          else bubble(ctx, p.x, p.y, 0.997, p.color);
        }
        continue;
      }
      const remaining = 1 - p.age / p.life;
      const t = p.kind === "drop" ? (0.76 * p.age) / p.life : p.age;
      ctx.globalAlpha = Math.min(1, remaining * 2);
      if (p.kind === "label") {
        ctx.save();
        ctx.translate(p.x, p.y - (reduced.matches ? 0 : 1.85 * t));
        if (board.config.upsideDown) ctx.rotate(Math.PI);
        ctx.font = "1000 " + (p.huge ? 1.55 : 1.18) + "px Nunito, sans-serif";
        ctx.lineWidth = 0.22;
        ctx.lineJoin = "round";
        ctx.textAlign = "center";
        ctx.strokeStyle = "#062357";
        ctx.strokeText(p.text, 0, 0, 10);
        ctx.fillStyle = "#fff185";
        ctx.fillText(p.text, 0, 0, 10);
        ctx.font = "1000 .74px Nunito, sans-serif";
        ctx.fillStyle = "#f4ffff";
        ctx.strokeText(p.detail, 0, 1.08, 14);
        ctx.fillText(p.detail, 0, 1.08, 14);
        ctx.restore();
      } else if (p.kind === "burst") {
        circle(ctx, p.x, p.y, 1 + 2.7 * (1 - remaining ** 2), null, "#ffef87", 0.27 * remaining);
      } else if (p.kind === "bolt") {
        ctx.beginPath();
        ctx.moveTo(0, p.y);
        for (let x = 0.5; x <= board.cols * 2; x += 0.5) ctx.lineTo(x, p.y + Math.sin(17 * x + 36 * t) * 0.2);
        ctx.lineWidth = 0.42 * remaining;
        ctx.strokeStyle = "#60dfff";
        ctx.stroke();
        ctx.lineWidth = 0.17 * remaining;
        ctx.strokeStyle = "#fffec6";
        ctx.stroke();
      } else if (p.kind === "ring") {
        circle(ctx, p.x, p.y, 1.55 - remaining * 0.87, null, palette[p.color][1], 0.13 * remaining);
      } else {
        const x = p.x + p.vx * t,
          y = p.y + p.vy * t + (p.kind === "drop" ? 33 : 11) * t * t;
        if (p.kind === "drop" && (p.mark === "fish" || p.mark === "anchor"))
          mark(ctx, x, y, 0.96, p.mark, false);
        else if (p.kind === "drop") bubble(ctx, x, y, 0.96, p.color);
        else particle(ctx, profile.equipped.sparks, x, y, 0.16 * remaining, p.color, t);
      }
    }
    ctx.restore();
  }
  function render() {
    const { dpr, scale, top, left, w, h } = view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, w, h);
    if (board.config.upsideDown) {
      ctx.translate(w, h);
      ctx.rotate(Math.PI);
    }
    ctx.translate(left, top);
    ctx.scale(scale, scale);
    drawField();
    if (!flight && !endDelay && !rise && !board.over && !board.cleared) drawGuide();
    drawLauncher();
    if (flight) {
      const { path, d } = flight;
      for (let i = 3; i > 0; i--) {
        const p = along(path, d - i * 0.33);
        circle(ctx, p.x, p.y, 1 - i * 0.15, palette[board.current][1] + "60");
      }
      const p = along(path, d);
      bubble(ctx, p.x, p.y, 1, board.current);
    }
    drawEffects();
  }

  function ready() {
    return !panel && !flight && !endDelay && !rise && !board.over && !board.cleared;
  }

  function setAim(angle) {
    aim = clamp(angle, -Math.PI + MARGIN, -MARGIN);
    guide = null;
    dirty = true;
  }

  function fire() {
    if (!ready()) return;
    if (!board.moves) notice("");
    unlockAudio();
    flight = { ...(guide ?? board.trace(aim)), d: 0, segment: 1 };
    kick = reduced.matches ? 0 : 1;
    tone(210, 590);
  }

  function swap() {
    if (!ready()) return;
    unlockAudio();
    board.swap();
    saveRun();
    guide = null;
    dirty = true;
    refreshDock();
    tone(340, 620);
    if (!reduced.matches)
      $("swap")
        .querySelector("svg")
        .animate([{ transform: "rotate(0)" }, { transform: "rotate(180deg)" }], { duration: 210 });
  }

  function point(event) {
    const rect = canvas.getBoundingClientRect();
    let x = event.clientX - rect.left,
      y = event.clientY - rect.top;
    if (board.config.upsideDown) {
      x = view.w - x;
      y = view.h - y;
    }
    x -= view.w / 2;
    y -= view.top + board.origin.y * view.scale;
    const valid =
      y < -view.size * 0.55 &&
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (valid) setAim(Math.atan2(y, board.config.mirror ? -x : x));
    return valid;
  }
  canvas.addEventListener("pointerdown", (event) => {
    if (!ready() || !event.isPrimary || event.button !== 0) return;
    unlockAudio();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    pointer = event.pointerId;
    point(event);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (ready() && (event.pointerId === pointer || (pointer === null && event.pointerType === "mouse")))
      point(event);
  });
  canvas.addEventListener("pointerup", (event) => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    if (ready() && point(event)) fire();
  });
  canvas.addEventListener("lostpointercapture", (event) => {
    if (pointer === event.pointerId) pointer = null;
  });
  canvas.addEventListener("pointercancel", () => {
    pointer = null;
  });
  window.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || panel) return;
    if (event.code === "KeyP" || event.code === "Escape") {
      event.preventDefault();
      if (!event.repeat) openPanel("pause");
      return;
    }
    if (event.code === "Space" && event.target.closest("button")) return;
    if (!["ArrowLeft", "ArrowRight", "KeyS", "Space"].includes(event.code)) return;
    event.preventDefault();
    if (event.repeat || !ready()) return;
    if (event.code === "KeyS") swap();
    else if (event.code === "Space") fire();
    else {
      keys.add(event.code);
      if (event.shiftKey) keys.add("Shift");
      adjustAim(0.012);
    }
  });
  window.addEventListener("keyup", (event) => {
    keys.delete(event.code);
    if (!event.shiftKey) keys.delete("Shift");
  });
  function adjustAim(dt) {
    const direction = Number(keys.has("ArrowRight")) - Number(keys.has("ArrowLeft"));
    if (!direction) return;
    const flip = board.config.upsideDown !== board.config.mirror;
    setAim(aim + direction * (flip ? -1 : 1) * dt * (keys.has("Shift") ? 0.21 : 1.7));
  }

  function update(dt) {
    if (effects.length || flight || rise || endDelay) dirty = true;
    if (noticeTime > 0 && (noticeTime -= dt) <= 0) notice("");
    kick = Math.max(0, kick - dt * 6);
    rise = Math.max(0, rise - dt * 4);
    if (effects.length) effects = effects.filter((p) => (p.age += dt) < p.life);
    if (endDelay > 0 && (endDelay -= dt) <= 0) {
      endDelay = 0;
      openPanel(board.over ? "over" : "clear");
    }
    if (ready()) adjustAim(dt);
    if (!flight) return;
    flight.d += dt * Math.max(44, flight.distance / 0.67);
    while (flight.segment < flight.path.length - 1 && flight.d >= flight.path[flight.segment].distance) {
      sparks(flight.path[flight.segment++], board.current, 6);
      tone(650, 980, 0, 0.085);
    }
    if (flight.d >= flight.distance) impact(flight);
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!panel) update(dt);
    if (dirty) {
      render();
      dirty = false;
    }
    requestAnimationFrame(loop);
  }

  function showChallenge() {
    const day = today();
    const best = records.bestDaily?.day === day ? records.bestDaily : null;
    $("dayDate").textContent = dateLabel(day) + " · One shared board";
    $("dailyBest").textContent = best ? format(best.score) : "—";
    const count = BubbleRecords.streak(records, day);
    $("dailyStreak").textContent = count + (count === 1 ? " day" : " days");
    $("primary").textContent = board.day === day ? "Resume daily" : best ? "Play again" : "Play daily";
    setShare(best);
  }

  function setShare(result) {
    shareResult = result;
    $("shareBox").hidden = !result;
    $("shareStatus").textContent = "";
    $("shareText").hidden = true;
  }

  $("share").onclick = async () => {
    const url = location.protocol === "https:" ? "\n" + location.origin + location.pathname + "?daily" : "";
    const text = BubbleRecords.shareText(shareResult) + url;
    try {
      if (navigator.share) {
        await navigator.share({ text });
        return;
      }
      await navigator.clipboard.writeText(text);
      $("shareStatus").textContent = "Result copied!";
    } catch (error) {
      if (error.name === "AbortError") return;
      $("shareText").hidden = false;
      $("shareText").value = text;
      $("shareText").select();
    }
  };

  function showRecords() {
    const list = $("recordList");
    list.replaceChildren();
    const banks = records.bankShots
      ? Math.round((records.bankHits * 100) / records.bankShots) +
        "% (" +
        records.bankHits +
        "/" +
        records.bankShots +
        ")"
      : "—";
    for (const [name, value] of [
      ["Classic high score", format(records.score)],
      ["Highest level", records.level || "—"],
      ["Longest combo", records.streak],
      ["Biggest clear", records.biggest],
      ["Bank accuracy", banks],
      ["No-miss clears", records.perfect],
      ["Daily streak", BubbleRecords.streak(records, today())],
      ["Best daily streak", records.longestDaily]
    ]) {
      const row = document.createElement("div"),
        key = document.createElement("dt"),
        stat = document.createElement("dd");
      key.textContent = name;
      stat.textContent = value;
      row.append(key, stat);
      list.append(row);
    }
  }

  function openPanel(kind, skillView = !!board.skill) {
    if (panel || endDelay > 0) return;
    panel = kind;
    dialog.dataset.view = kind;
    keys.clear();
    pointer = null;
    const final = kind === "over" || kind === "clear";
    const daily = Boolean(board.day);
    const dailyEnd = daily && final;
    const canSubmit = dailyEnd ? board.cleared : !board.practice && kind === "over" && board.score > 0;
    const names = {
      over: daily ? "Try again!" : "Game over",
      clear: daily ? "Daily clear!" : "Level " + board.level + " clear!",
      pause: daily ? "Daily paused" : board.practice ? "Practice paused" : "Paused",
      map: "Dive map",
      profile: "My profile",
      help: "How to play",
      scores: "Scoreboard",
      daily: "Daily challenge"
    };
    if (board.skill) {
      names.clear = "Challenge clear!";
      names.over = "Try again!";
      names.pause = "Challenge paused";
    }
    if (board.boss) names.clear = board.boss.name + " defeated!";
    $("title").textContent = names[kind];
    $("summary").textContent = "";
    $("close").hidden = final;
    $("stars").hidden = kind !== "clear";
    $("rules").hidden = kind !== "help";
    $("profile").hidden = kind !== "profile";
    if (kind === "profile") profile.open();
    $("openProfile").hidden = kind !== "pause" && !(kind === "clear" && !daily);
    $("openProfile").textContent = $("profileButton").classList.contains("rewardReady")
      ? "★ New rewards"
      : "My profile";
    if (kind === "help") showLegend();
    $("mapTabs").hidden = $("mapView").hidden = kind !== "map";
    if (kind === "map") showMap(skillView);
    $("openMap").textContent = board.skill ? "Challenges" : "Dive map";
    $("openMap").hidden = daily || !(kind === "pause" || (board.practice && final));
    const destination = $("destination");
    destination.hidden = kind !== "clear" || daily || worldIndex(board.level) === worldIndex(board.level + 1);
    if (!destination.hidden) {
      const { art, name, hint } = worlds[worldIndex(board.level + 1)];
      destination.style.setProperty("--cover", "url(assets/" + art + ".webp)");
      destination.textContent = "Next · " + name + "\n" + hint;
    }
    $("tideRule").textContent =
      "Each miss fills a tide bubble. A full meter adds " +
      (board.tideRows === 1 ? "one row" : "two rows") +
      ". Keep the bubbles above the dashed line." +
      (board.config.undertow ? " A deep tide adds a row every " + board.config.undertow + " shots." : "");
    $("leaderboard").hidden = true;
    $("tabs").hidden = kind !== "scores";
    $("records").hidden = true;
    $("challenge").hidden = kind !== "daily";
    $("achievement").hidden = !final;
    $("achievement").textContent = "";
    $("scoreForm").hidden = !canSubmit || location.protocol === "file:";
    $("saveScore").disabled = false;
    $("scoreStatus").textContent = "";
    setShare(dailyEnd && board.cleared ? board : null);
    if (kind === "clear") {
      $("stars").replaceChildren();
      $("stars").setAttribute("aria-label", board.stars + " out of 3 stars");
      for (let i = 0; i < 3; i++) {
        const star = document.createElement("span");
        star.textContent = "★";
        if (i < board.stars) star.className = "earned";
        $("stars").append(star);
      }
      const tides = board.tides === 1 ? "1 tide" : board.tides + " tides";
      $("summary").textContent =
        board.moves +
        " shots · " +
        (daily ? board.accuracy + "% accuracy" : tides) +
        "\n+" +
        format(bonus) +
        " bonus · Score " +
        format(board.score);
    } else if (kind === "pause" || kind === "over") {
      const prefix = daily
        ? board.over
          ? board.shotsLeft
            ? "Below the line"
            : "Out of shots"
          : dateLabel(board.day)
        : "Level " + board.level;
      $("summary").textContent =
        prefix +
        " · " +
        format(board.score) +
        " points\n" +
        board.shots +
        (board.shots === 1 ? " shot · Best streak " : " shots · Best streak ") +
        board.bestStreak;
    }
    if (board.skill && (final || kind === "pause")) {
      $("summary").textContent =
        board.skill.name +
        "\n" +
        (board.failure ||
          (board.cleared
            ? board.shots + " / " + board.skill.limit + " shots · Par " + board.skill.par
            : board.skill.goal));
    }
    const awards = [...lastBadges];
    if (profile.equipped.title && final) awards.unshift(profile.title());
    if (board.boss && board.cleared) awards.push("All " + board.boss.hp + " anchors dropped");
    if (board.practice && !board.skill) awards.push("Practice · " + worlds[worldIndex(board.level)].name);
    if (board.cleared && !board.misses && !board.tides && !board.skill) awards.push("Perfect clear!");
    if (daily && board.cleared) awards.push(records.dailyStreak + "-day streak");
    if (
      !daily &&
      !board.practice &&
      board.previousBest &&
      board.score > board.previousBest &&
      !awards.includes("New high score")
    )
      awards.push("New high score");
    $("achievement").textContent = awards.join(" · ");
    $("primary").textContent = dailyEnd
      ? "Try again"
      : kind === "over"
        ? "Play again"
        : kind === "clear"
          ? "Next level"
          : "Resume";
    if (board.practice && final && (board.over || board.level === 25))
      $("primary").textContent = "Retry level";
    if (board.skill && final)
      $("primary").textContent = board.cleared
        ? board.skill === skills.at(-1)
          ? "Play from start"
          : "Next challenge"
        : "Retry";
    if ((kind === "map" || kind === "profile") && (board.cleared || board.over))
      $("primary").textContent = "Back to results";
    $("restart").hidden = kind !== "pause" && !(board.skill && kind === "clear");
    $("restart").textContent = daily
      ? "Restart daily"
      : board.skill
        ? "Retry"
        : board.practice
          ? "Retry level"
          : "Restart run";
    $("classic").hidden = !(
      dailyEnd ||
      (daily && (kind === "daily" || kind === "pause")) ||
      (board.practice && (kind === "pause" || kind === "map" || final))
    );
    const previous = suspended.at(-1)?.board;
    $("classic").textContent = previous?.skill
      ? "Back to challenge"
      : previous?.practice
        ? "Back to practice"
        : "Back to Classic";
    if (kind === "daily") {
      showChallenge();
      syncDay();
    }
    if (kind === "scores" || kind === "daily" || dailyEnd || (kind === "over" && !board.practice)) {
      scoreView(daily || kind === "daily" ? "daily" : "classic");
    }
    dialog.showModal();
    $("primary").focus({ preventScroll: true });
    dialog.scrollTop = 0;
    if (kind === "map" && !skillView) {
      $("mapView").scrollTop = 0;
      const current = $("worldList").querySelector("[aria-current]");
      current?.closest("section").scrollIntoView({ block: "nearest" });
    }
  }
  function closePanel() {
    const backToResult = (panel === "map" || panel === "profile") && (board.cleared || board.over);
    listRequest++;
    panel = null;
    dialog.close();
    saveRun();
    if (backToResult) return openPanel(board.cleared ? "clear" : "over");
    canvas.focus({ preventScroll: true });
  }
  function scoreView(mode) {
    for (const button of $("tabs").children) button.setAttribute("aria-pressed", button.dataset.tab === mode);
    $("records").hidden = mode !== "records";
    $("leaderboard").hidden = mode === "records";
    $("archive").hidden = panel !== "scores" || !["classic", "archive"].includes(mode);
    $("archive").textContent = mode === "archive" ? "Back to verified scores" : "View earlier scores";
    $("archive").onclick = () => scoreView(mode === "archive" ? "classic" : "archive");
    listRequest++;
    if (mode === "records") showRecords();
    else loadHighscores(mode);
  }
  for (const button of $("tabs").children) button.onclick = () => scoreView(button.dataset.tab);

  async function loadHighscores(mode) {
    const list = $("highscores"),
      request = ++listRequest;
    $("listTitle").textContent = {
      daily: "Today’s best",
      classic: "Classic · Verified",
      archive: "Earlier scores · Unverified"
    }[mode];
    list.textContent = "Loading scores…";
    try {
      if (location.protocol === "file:") throw new Error();
      const response = await fetch("/api/highscores?mode=" + mode + "&limit=5");
      if (!response.ok) throw new Error();
      const { scores, day } = await response.json();
      if (request !== listRequest) return;
      if (day) $("listTitle").textContent = "Daily leaders · " + dateLabel(day);
      list.textContent = scores.length ? "" : "No scores yet";
      scores.forEach(({ name, score, level, shots, rank }, i) => {
        const row = document.createElement("li");
        const place = document.createElement("em"),
          player = document.createElement("strong"),
          detail = document.createElement("small");
        place.textContent = rank ?? i + 1;
        player.textContent = name;
        detail.textContent = day ? shots + " shots" : "L" + level;
        row.append(place, player, detail, format(score));
        list.append(row);
      });
    } catch {
      if (request === listRequest) list.textContent = "Shared scores are offline.";
    }
  }
  $("scoreForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const run = board;
    const save = $("saveScore"),
      status = $("scoreStatus");
    if (save.disabled || $("scoreForm").hidden) return;
    save.disabled = true;
    const name = $("playerName").value.trim() || "Anonymous";
    status.textContent = "Checking replay…";
    try {
      const result = await fetch("/api/highscores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          player,
          day: run.day,
          score: run.score,
          cols: run.cols,
          moves: run.history
        })
      });
      const saved = await result.json();
      if (board !== run) return;
      if (!result.ok) {
        status.textContent = saved.error || "Couldn’t save. Try again.";
        save.disabled = false;
        return;
      }
      write("bugglePlayerName", saved.name);
      $("playerName").value = saved.name;
      $("scoreForm").hidden = true;
      status.textContent =
        (saved.improved ? "Score verified! " : "Your best stands. ") +
        "#" +
        saved.rank +
        " · " +
        format(saved.best) +
        " points";
      loadHighscores(run.day ? "daily" : "classic");
    } catch {
      if (board !== run) return;
      status.textContent = "Couldn’t save. Try again.";
      save.disabled = false;
    }
  });
  function suspendRun() {
    suspended.push({ board, aim, flight, effects, rise, kick, lastBadges });
  }
  $("daily").onclick = () => openPanel("daily");
  $("profileButton").onclick = () => openPanel("profile");
  $("recordProfile").onclick = $("openProfile").onclick = () => {
    closePanel();
    openPanel("profile");
  };
  $("skills").onclick = () => openPanel("map", true);
  $("skillTab").onclick = () => showMap(true);
  $("worldTab").onclick = () => showMap(false);
  $("levelMenu").onclick = $("world").onclick = () => openPanel(board.day ? "daily" : "map");
  $("openMap").onclick = () => {
    closePanel();
    openPanel("map");
  };
  $("classic").onclick = () => {
    ({ board, aim, flight, effects, rise, kick, lastBadges } = suspended.pop());
    notice("");
    showWorld();
    resize();
    hud();
    closePanel();
  };
  $("pause").onclick = () => openPanel("pause");
  $("scores").onclick = () => openPanel("scores");
  $("help").onclick = $("pearl").onclick = () => openPanel("help");
  $("symbols").onchange = () => {
    dirty = true;
    write("bubbleShapes", $("symbols").checked ? "on" : "off");
    showLegend();
    refreshDock();
  };
  $("swap").onclick = () => {
    swap();
    canvas.focus({ preventScroll: true });
  };
  $("sound").onclick = () => {
    sound = !sound;
    write("bubbleSound", sound ? "on" : "off");
    $("sound").setAttribute("aria-pressed", sound);
    unlockAudio();
    tone(460, 740);
    canvas.focus({ preventScroll: true });
  };
  $("close").onclick = closePanel;
  $("primary").onclick = () => {
    if (panel === "daily" && board.day !== today()) {
      if (!board.day) suspendRun();
      start(false, today());
    } else if (panel === "clear" || panel === "over") {
      if (board.day) start(false, today());
      else if (board.skill)
        start(
          false,
          "",
          0,
          board.cleared ? skills[(skills.indexOf(board.skill) + 1) % skills.length] : board.skill
        );
      else if (board.practice) start(false, "", board.level + Number(board.cleared && board.level < 25));
      else start(panel === "clear");
    }
    closePanel();
  };
  $("retry").onclick = () => {
    start(false, "", 0, board.skill);
    saveRun();
    canvas.focus({ preventScroll: true });
  };
  $("restart").onclick = () => {
    start(false, board.day ? today() : "", board.practice && !board.skill ? board.level : 0, board.skill);
    closePanel();
  };
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    if (!$("close").hidden) closePanel();
  });
  dialog.addEventListener("keydown", (event) => {
    if (panel === "pause" && event.code === "KeyP" && !event.repeat) {
      event.stopPropagation();
      closePanel();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && (board.shots || flight)) openPanel("pause");
  });
  window.addEventListener("blur", () => {
    keys.clear();
    pointer = null;
  });
  const resumed = resumeRun();
  if (!board) start();
  const params = new URLSearchParams(location.search);
  if (board.cleared || board.over) openPanel(board.cleared ? "clear" : "over");
  else if (params.has("daily") && !board.day) openPanel("daily");
  else {
    if (params.has("profile")) openPanel("profile");
    else if (!board.day && params.has("skills") && !board.skill) openPanel("map", true);
    else if (!board.day && params.has("map") && !board.practice) openPanel("map");
    else if (resumed) {
      openPanel("pause");
      $("title").textContent = "Welcome back!";
      $("primary").textContent =
        "Resume " +
        (board.day ? "Daily" : board.skill ? "challenge" : board.practice ? "practice" : "Classic");
    }
    syncDay();
  }
  new ResizeObserver(resize).observe(canvas);
  requestAnimationFrame(loop);
})();
