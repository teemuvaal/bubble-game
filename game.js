(() => {
  "use strict";
  const { Board, LINE, STEP, MARGIN, PEARL, clamp } = BubbleGame;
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
    ["Pearl", "#ffffff", "#ffddfe", "#9aefff", "#8273ea", "#ffffff"]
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
  function sprite([, light, base, mid, dark, rim]) {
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
    return image;
  }
  const sprites = palette.map(sprite);
  function bubble(g, x, y, radius, color) {
    const side = radius * 1.045;
    g.drawImage(sprites[color], x - side, y - side, side * 2, side * 2);
    if ($("symbols").checked || color === PEARL) {
      g.font = "900 " + radius * 1.02 + "px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = "#081554bd";
      g.fillText(symbols[color], x, y + radius * 0.09);
    }
  }

  function resize() {
    const { width: w, height: h } = canvas.getBoundingClientRect();
    if (!w || !h) return;
    const dpr = Math.min(2, Math.max(w < 1600 ? 1.5 : 1, window.devicePixelRatio || 1));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const pad = Math.min(14, h * 0.018);
    const scale = Math.min((w - 2 * pad) / (board.cols * 2 + 0.55), (h - pad) / (LINE + 5.8));
    const size = clamp(scale, Math.min(18, h / 19), w / 14);
    const top = pad;
    board.origin.y = (h - size * 2.26 - top) / scale;
    Object.assign(view, { w, h, dpr, scale, size, top, left: w / 2 - board.cols * scale });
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
    $("level").textContent = board.level;
    $("score").textContent = format(board.score);
    $("score").classList.toggle("long", board.score >= 100000);
    $("combo").textContent = "×" + board.multiplier;
    $("combo").classList.toggle("hot", board.multiplier > 1);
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
  function notice(text, seconds = 1.4) {
    $("notice").textContent = text;
    noticeTime = seconds;
  }
  function start(next = false) {
    if (next) {
      board.level++;
      board.startLevel();
    } else {
      board = new Board(canvas.clientWidth / canvas.clientHeight < 1 ? 9 : 15);
    }
    aim = -Math.PI / 2;
    flight = null;
    effects = [];
    rise = kick = endDelay = 0;
    notice("");
    if (board.config.upsideDown) notice("Topsy-turvy\nShoot down this round", 2.4);
    if (board.config.mirror) notice("Mirror lake\nAim left to shoot right", 2.4);
    if (board.level === 10) notice("Topsy-turvy warmup\nA gentler tide", 2);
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
    ctx.strokeStyle = "#adf8ff99";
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
        bubble(ctx, x, y + dy, 0.997, color);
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
      circle(ctx, p.x, p.y, 0.132, "#ffffffec");
    }
    for (const p of path.slice(1, -1)) {
      circle(ctx, p.x, p.y, 0.44, "#ffffff40");
      circle(ctx, p.x, p.y, 0.23, color[1], "white", 0.075);
    }
    circle(ctx, spot.x, spot.y, 0.94, color[2] + "59", pops.length ? "#fff" : "#ffffffbc", 0.075);
    if (pops.length) {
      ctx.save();
      ctx.globalAlpha = 0.68;
      for (const p of pops) circle(ctx, p.x, p.y, 0.97, null, "#ffffec", 0.063);
      ctx.restore();
    }
  }

  function drawLauncher() {
    const { x, y } = board.origin;
    const k = view.size / view.scale;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k, k);
    if (shell.naturalWidth) ctx.drawImage(shell, -2.62, -1.62 + kick * 0.22, 5.24, 3.38);
    if (!flight) {
      circle(ctx, 0, 0.02, 1.26, "#2e1059aa", "#fff5d5", 0.065);
      bubble(ctx, 0, 0, 1.2, board.current);
    }
    ctx.restore();
  }

  function sparks(p, color, n) {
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
        age: 0
      });
    }
  }
  function impact(shot) {
    const { drops, points, rows, earned, bonus: extra } = board.resolve(shot);
    guide = flight = null;
    for (const p of shot.pops) {
      sparks(p, p.color, 8);
      if (!reduced.matches) effects.push({ ...p, kind: "ring", age: 0, life: 0.27 });
    }
    if (!reduced.matches) {
      for (const p of drops)
        effects.push({ ...p, kind: "drop", vx: Math.random() * 6 - 3, vy: -2, age: 0, life: 0.76 });
    }
    if (points) {
      const pitch = 420 + board.multiplier * 60;
      for (let i = 0; i < Math.min(shot.pops.length, 6); i++)
        tone(pitch * 1.12 ** i, pitch * 1.65 ** (1 + i / 6), i * 0.032, 0.135);
      if (drops.length) tone(1020, 220, 0.12, 0.32);
      const note = [
        shot.bank && "Bank!",
        drops.length && drops.length + " dropped",
        "+" + format(points)
      ].filter(Boolean);
      effects.push({
        x: clamp(shot.spot.x, 5, board.cols * 2 - 5),
        y: Math.max(3, shot.spot.y + 1),
        text: note.join("  "),
        kind: "label",
        age: 0,
        life: 0.86
      });
    } else tone(230, 110);
    if (rows) {
      rise = reduced.matches ? 0 : rows;
      tone(280, 90, 0, 0.5);
      notice(rows === 1 ? "Tide rising!" : "Double tide!");
    } else if (earned) {
      notice("Pearl ready!");
      tone(660, 1320, 0.23, 0.26);
    }
    if (board.over || board.cleared) {
      endDelay = reduced.matches ? 0.15 : 0.85;
      bonus = extra;
      const melody = board.over ? [330, 247, 165] : [523, 659, 784, 1047];
      melody.forEach((f, i) => tone(f, f, 0.19 + i * 0.1, 0.33));
    }
    hud();
  }

  function drawEffects() {
    ctx.save();
    for (const p of effects) {
      const t = p.age,
        remaining = 1 - t / p.life;
      ctx.globalAlpha = Math.min(1, remaining * 2);
      if (p.kind === "label") {
        ctx.save();
        ctx.translate(p.x, p.y - (reduced.matches ? 0 : 1.85 * t));
        if (board.config.upsideDown) ctx.rotate(Math.PI);
        ctx.font = "1000 1.03px Nunito, sans-serif";
        ctx.lineWidth = 0.22;
        ctx.lineJoin = "round";
        ctx.textAlign = "center";
        ctx.strokeStyle = "#062357";
        ctx.strokeText(p.text, 0, 0, 10);
        ctx.fillStyle = "#fff185";
        ctx.fillText(p.text, 0, 0, 10);
        ctx.restore();
      } else if (p.kind === "ring") {
        circle(ctx, p.x, p.y, 1.55 - remaining * 0.87, null, palette[p.color][1], 0.13 * remaining);
      } else {
        const x = p.x + p.vx * t,
          y = p.y + p.vy * t + (p.kind === "drop" ? 33 : 11) * t * t;
        if (p.kind === "drop") bubble(ctx, x, y, 0.96, p.color);
        else circle(ctx, x, y, 0.16 * remaining, p.color);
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
    unlockAudio();
    flight = { ...(guide ?? board.trace(aim)), d: 0, segment: 1 };
    kick = reduced.matches ? 0 : 1;
    tone(210, 590);
  }

  function swap() {
    if (!ready()) return;
    unlockAudio();
    board.swap();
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

  function openPanel(kind) {
    if (panel || endDelay > 0) return;
    panel = kind;
    keys.clear();
    pointer = null;
    const final = kind === "over" || kind === "clear";
    const scores = kind === "over" || kind === "scores";
    const names = {
      over: "Game over",
      clear: "Level " + board.level + " clear!",
      pause: "Paused",
      help: "How to play",
      scores: "High scores"
    };
    $("title").textContent = names[kind];
    $("summary").textContent = "";
    $("close").hidden = final;
    $("stars").hidden = kind !== "clear";
    $("rules").hidden = kind !== "help";
    $("tideRule").textContent =
      "Each miss fills a tide bubble. A full meter adds " +
      (board.tideRows === 1 ? "one row" : "two rows") +
      ". Keep the bubbles above the dashed line." +
      (board.config.undertow ? " A deep tide adds a row every " + board.config.undertow + " shots." : "");
    $("leaderboard").hidden = !scores;
    $("scoreForm").hidden = kind !== "over" || !board.score || location.protocol === "file:";
    $("saveScore").disabled = false;
    $("scoreStatus").textContent = "";
    if (kind === "clear") {
      const stars = Math.max(1, 3 - board.tides);
      $("stars").replaceChildren();
      $("stars").setAttribute("aria-label", stars + " out of 3 stars");
      for (let i = 0; i < 3; i++) {
        const star = document.createElement("span");
        star.textContent = "★";
        if (i < stars) star.className = "earned";
        $("stars").append(star);
      }
      const tides = board.tides === 1 ? "1 tide" : board.tides + " tides";
      $("summary").textContent =
        board.moves + " shots · " + tides + "\n+" + format(bonus) + " bonus · Score " + format(board.score);
    } else if (kind === "pause" || kind === "over") {
      $("summary").textContent =
        "Level " +
        board.level +
        " · " +
        format(board.score) +
        " points\n" +
        board.shots +
        " shots · Best streak " +
        board.bestStreak;
    }
    $("primary").textContent = kind === "over" ? "Play again" : kind === "clear" ? "Next level" : "Resume";
    $("restart").hidden = kind !== "pause";
    if (scores) loadHighscores();
    dialog.showModal();
    dialog.scrollTop = 0;
    $("primary").focus({ preventScroll: true });
  }
  function closePanel() {
    panel = null;
    dialog.close();
    canvas.focus({ preventScroll: true });
  }

  async function loadHighscores() {
    const list = $("highscores"),
      run = board;
    list.textContent = "Loading scores…";
    try {
      if (location.protocol === "file:") throw new Error();
      const response = await fetch("/api/highscores?limit=5");
      if (!response.ok) throw new Error();
      const { scores } = await response.json();
      if (run !== board) return;
      list.textContent = scores.length ? "" : "No scores yet";
      scores.forEach(({ name, score, level }, i) => {
        const row = document.createElement("li");
        const rank = document.createElement("em"),
          player = document.createElement("strong"),
          detail = document.createElement("small");
        rank.textContent = i + 1;
        player.textContent = name;
        detail.textContent = "L" + level;
        row.append(rank, player, detail, format(score));
        list.append(row);
      });
    } catch {
      if (board === run) list.textContent = "Shared scores are offline.";
    }
  }
  $("scoreForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const run = board;
    const save = $("saveScore"),
      status = $("scoreStatus");
    if (save.disabled || !run.over || !run.score) return;
    save.disabled = true;
    const name = $("playerName").value.trim() || "Anonymous";
    status.textContent = "Saving…";
    try {
      const result = await fetch("/api/highscores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          score: run.score,
          level: run.level,
          clears: run.level - 1,
          shots: run.shots
        })
      });
      if (!result.ok) throw new Error();
      const saved = await result.json();
      if (board !== run) return;
      write("bugglePlayerName", saved.name);
      $("playerName").value = saved.name;
      $("scoreForm").hidden = true;
      status.textContent = "Score saved!";
      loadHighscores();
    } catch {
      if (board !== run) return;
      status.textContent = "Couldn’t save. Try again.";
      save.disabled = false;
    }
  });
  $("pause").onclick = () => openPanel("pause");
  $("scores").onclick = () => openPanel("scores");
  $("help").onclick = $("pearl").onclick = () => openPanel("help");
  $("symbols").onchange = () => {
    dirty = true;
    write("bubbleShapes", $("symbols").checked ? "on" : "off");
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
    if (panel === "clear" || panel === "over") start(panel === "clear");
    closePanel();
  };
  $("restart").onclick = () => {
    start();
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
  start();
  new ResizeObserver(resize).observe(canvas);
  requestAnimationFrame(loop);
})();
