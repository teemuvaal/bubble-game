// One unit is a bubble radius. Grid topology and shot resolution are independent
// of the canvas, pixel density, animation timing and particle randomness.
const BubbleGame = (() => {
  const STEP = Math.sqrt(3);
  const DANGER = 10;
  const LINE = (DANGER - 1) * STEP + 2.35;
  const PEARL = 6;
  const ROCK = 7;
  const worldIndex = (level) => Math.min(4, Math.floor((level - 1) / 5));
  const MARGIN = 0.26;
  const DAILY_COLS = 11;
  const DAILY_Y = 23.5;
  const DAILY_SHOTS = 30;
  const AIM_STEPS = 10000;
  const AIM_UNIT = (Math.PI / 2 - MARGIN) / AIM_STEPS;
  const aimCode = (angle) => clamp(Math.round((angle + Math.PI / 2) / AIM_UNIT), -AIM_STEPS, AIM_STEPS);
  const aimAngle = (code) => -Math.PI / 2 + code * AIM_UNIT;
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

  function levelConfig(level) {
    const pressure = level - 1;
    const warmup = level === 10;
    return {
      rows: warmup ? 5 : Math.min(8, 6 + Math.floor(pressure / 3)),
      colors: level < 4 || warmup ? 5 : 6,
      limit: warmup ? 7 : Math.max(level >= 20 ? 3 : 4, 8 - Math.floor(pressure / 3)),
      carry: warmup ? 0 : clamp(Math.floor((pressure - 3) / 5), 0, level >= 20 ? 1 : 2),
      swell: pressure < 5 || warmup ? 0 : Math.max(3, 7 - Math.floor(pressure / 4)),
      undertow: level < 20 ? 0 : Math.max(5, 10 - Math.floor((level - 20) / 3)),
      charge: warmup ? 6 : Math.max(6, 8 - Math.floor(pressure / 5)),
      upsideDown: level > 10 && (level - 10) % 13 === 0,
      mirror: level >= 14 && (level - 14) % 13 === 0
    };
  }

  // The first puzzle has open lanes, bridges and several possible first moves.
  const opening = [
    "001122334422110",
    "04411200331144",
    "244330011004332",
    "22330044003322",
    "11.22.444.22.11",
    ".1....44....1."
  ];
  const narrowOpening = ["001122334", "04411334", "244330011", "22334411", "11.444.22", ".1..4.2."];

  class Board {
    constructor(cols = 15, day = "") {
      this.day = day;
      this.cols = day ? DAILY_COLS : cols;
      this.origin = { x: this.cols, y: day ? DAILY_Y : LINE + 3.2 };
      this.level = 1;
      this.score = this.shots = this.charge = this.streak = this.bestStreak = 0;
      this.hits = this.biggest = this.bankShots = this.bankHits = this.perfect = 0;
      this.history = [];
      this.swapped = false;
      this.startLevel();
    }

    startLevel() {
      const savedPearl = this.next === PEARL;
      this.config = levelConfig(this.level);
      this.offset = this.tides = this.misses = this.moves = 0;
      this.over = this.cleared = false;
      this.seed = Math.imul(this.level, 0x9e3779b1) >>> 0;
      if (this.day) {
        this.seed = Math.imul(Date.parse(this.day) / 86400000, 0x9e3779b1) >>> 0;
        this.formation = this.seed % 4;
      } else {
        this.formation = this.level % 4;
      }
      const introductory = !this.day && this.level === 1;
      this.grid = [];
      if (introductory) {
        this.grid = (this.cols === 9 ? narrowOpening : opening).map((line) =>
          Array.from(line, (c) => (c === "." ? null : Number(c)))
        );
      } else {
        const palette = Array.from({ length: this.config.colors }, (_, i) => i);
        for (let r = 0; r < this.config.rows; r++) {
          const row = this.makeRow(r, palette);
          for (let c = 0; c < row.length; c++) {
            if (!this.inFormation(r, c)) row[c] = null;
          }
          this.grid.push(row);
        }
      }
      while (this.grid.length <= DANGER) this.grid.push(this.makeRow(this.grid.length, [null]));
      this.specials = this.grid.map((row) => row.map(() => null));
      if (!this.day && this.level >= 3) this.placeSpecials();
      this.current = introductory ? 4 : this.pick();
      this.next = introductory ? 2 : this.pick(this.current);
      if (this.day) {
        // Draw the same balanced sequence regardless of tide RNG or screen size.
        this.queue = [];
        while (this.queue.length < DAILY_SHOTS + 2) {
          const bag = Array.from({ length: this.config.colors }, (_, i) => i);
          while (bag.length) this.queue.push(bag.splice(Math.floor(this.random() * bag.length), 1)[0]);
        }
        this.current = this.queue[0];
        this.next = this.queue[1];
      }
      if (savedPearl) this.next = PEARL;
      this.awardPearl();
    }

    // Keep obstacles off the ceiling so removing supports can always drop them.
    // Nearest occupied slots maintain the pattern on both board widths.
    placeSpecials() {
      const world = worldIndex(this.level);
      const bottom = this.config.rows - 1;
      const candidates = this.cells().filter((cell) => cell.r > 0);
      const place = (kind, row, fraction) => {
        const distance = (cell) => Math.abs(cell.r - row) * 3 + Math.abs(cell.x - this.cols * 2 * fraction);
        candidates.sort((a, b) => distance(a) - distance(b));
        const cell = candidates.shift();
        if (!cell) return;
        const { r, c } = cell;
        if (kind === "rock") this.grid[r][c] = ROCK;
        else this.specials[r][c] = kind;
        return cell;
      };
      const left = this.level % 2 ? 0.3 : 0.7;
      place("burst", bottom - 1, left);
      if (world === 1 || world === 4) {
        place("rock", bottom - 2, 1 - left);
        place("rock", bottom, 0.5);
        if (this.cols > 9) place("rock", 2, left);
      }
      if (world >= 2) {
        const bolt = place("bolt", bottom - 2, world === 4 ? 0.5 : 1 - left);
        // A burst just below the bolt gives a second way to sweep the row.
        if (world === 4 || this.level % 3 === 0) {
          place("burst", bolt.r + 1, bolt.x / (this.cols * 2));
        }
      }
      if (world >= 3) {
        place("ice", bottom, 1 - left);
        place("ice", 2, 0.5);
        if (this.cols > 9) place("ice", bottom - 2, left);
      }
    }

    // Expand a successful match without changing the board. The guide, effects
    // and replay all consume this same plan, even when two specials overlap.
    expandMatch(pops) {
      const thaw = new Map(),
        triggers = [];
      const seen = new Set(pops.map((p) => p.r * this.cols + p.c));
      const affect = (r, c, blast) => {
        const color = this.grid[r][c];
        const key = r * this.cols + c;
        if (color === null || color === ROCK || seen.has(key)) return;
        if (this.specials[r][c] === "ice") {
          thaw.set(key, { r, c, color, ...this.center(r, c) });
        } else if (blast) {
          seen.add(key);
          pops.push({ r, c, color, ...this.center(r, c) });
        }
      };
      // Appending to the work list lets further bursts and bolts chain once each.
      for (const cell of pops) {
        const { r, c } = cell;
        const kind = this.specials[r][c];
        if (kind) triggers.push({ ...cell, kind });
        for (const [i, j] of this.neighbors(r, c)) affect(i, j, kind === "burst");
        if (kind === "bolt") this.grid[r].forEach((_, j) => affect(r, j, true));
      }
      return { triggers, thaw: [...thaw.values()] };
    }

    inFormation(r, c) {
      if (r < 2) return true;
      const x = Math.abs(this.center(r, c).x - this.cols);
      const depth = this.config.rows - r;
      switch (this.formation) {
        case 2: // Split the bottom into two arms.
          return x >= r - 2;
        case 3: // Narrow the support for the lower clusters.
          return depth !== 3 || c % 4 < 2;
        case 0: // Open lanes along both walls.
          return x <= this.cols - r + 1;
        default:
          return (c + this.level) % 5 >= 3 - depth;
      }
    }

    awardPearl() {
      if (this.charge < this.config.charge || this.current === PEARL || this.next === PEARL) return false;
      this.charge -= this.config.charge;
      this.next = this.current;
      this.current = PEARL;
      return true;
    }

    random() {
      this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
      return this.seed / 4294967296;
    }

    makeRow(r, palette) {
      const row = [];
      for (let c = 0; c < this.cols - this.parity(r); c++) {
        const pair = c > 0 && row[c - 1] !== row[c - 2] && this.random() < 0.34;
        row.push(pair ? row[c - 1] : palette[Math.floor(this.random() * palette.length)]);
      }
      return row;
    }

    parity(r) {
      return (r + this.offset) % 2;
    }
    center(r, c) {
      return { x: 1 + c * 2 + this.parity(r), y: 1 + r * STEP };
    }

    cells() {
      const cells = [];
      this.grid.forEach((row, r) =>
        row.forEach((color, c) => {
          if (color !== null) cells.push({ r, c, color, ...this.center(r, c) });
        })
      );
      return cells;
    }

    neighbors(r, c) {
      const x = c + this.parity(r);
      return [
        [r, c - 1],
        [r, c + 1],
        [r - 1, x - 1],
        [r - 1, x],
        [r + 1, x - 1],
        [r + 1, x]
      ].filter(([i, j]) => this.grid[i]?.[j] !== undefined);
    }

    connected(starts, accept) {
      const seen = new Set();
      const result = [];
      const todo = starts.slice();
      while (todo.length) {
        const [r, c] = todo.pop();
        const key = r * this.cols + c;
        if (seen.has(key) || !accept(this.grid[r][c], r, c)) continue;
        seen.add(key);
        result.push({ r, c, color: this.grid[r][c], ...this.center(r, c) });
        todo.push(...this.neighbors(r, c));
      }
      return result;
    }

    // Favor the exposed face, avoid repeating a color when there is a choice.
    pick(exclude) {
      const face = new Set();
      const active = new Set();
      for (const { r, c, color } of this.cells()) {
        if (color === ROCK) continue;
        active.add(color);
        if (this.neighbors(r, c).some(([i, j]) => i >= r && this.grid[i][j] === null)) face.add(color);
      }
      const choices = [...face].filter((color) => color !== exclude);
      const pool = choices.length ? choices : [...active].filter((color) => color !== exclude);
      return pool.length ? pool[Math.floor(this.random() * pool.length)] : exclude;
    }

    swap() {
      [this.current, this.next] = [this.next, this.current];
      this.swapped = !this.swapped;
    }

    get shotsLeft() {
      return DAILY_SHOTS - this.shots;
    }
    get accuracy() {
      return this.shots ? Math.round((100 * this.hits) / this.shots) : 0;
    }
    get stars() {
      return this.cleared ? Math.max(1, 3 - this.tides) : 0;
    }

    // Ray/circle intersection yields one polyline used for both aim and flight.
    trace(angle) {
      let { x, y } = this.origin;
      const code = aimCode(angle);
      // Round out platform-specific differences in the last bits of Math.cos.
      let dx = Math.round(Math.cos(aimAngle(code)) * 1e10) / 1e10;
      const dy = -Math.sqrt(1 - dx * dx);
      const path = [{ x, y, distance: 0 }];
      const cells = this.cells();
      let distance = 0;
      let hit;
      while (y > 1) {
        const wall = dx > 0 ? this.cols * 2 - 1 : 1;
        const toWall = dx === 0 ? Infinity : (wall - x) / dx;
        const toTop = (1 - y) / dy;
        let length = Math.min(toWall, toTop);
        for (const cell of cells) {
          const u = cell.x - x,
            v = cell.y - y;
          const along = u * dx + v * dy;
          const cross = u * dy - v * dx;
          const disc = 1.89 ** 2 - cross * cross;
          if (along <= 0 || disc < 0) continue;
          const t = along - Math.sqrt(disc);
          if (t >= 0 && t <= length) {
            length = t;
            hit = cell;
          }
        }
        x += dx * length;
        y += dy * length;
        distance += length;
        path.push({ x, y, distance });
        if (hit || toTop <= toWall) break;
        x = wall;
        dx = -dx;
      }
      const candidates = hit ? this.neighbors(hit.r, hit.c) : this.grid[0].map((_, c) => [0, c]);
      let spot,
        nearest = Infinity;
      for (const [r, c] of candidates) {
        if (this.grid[r][c] !== null) continue;
        const p = this.center(r, c);
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < nearest) {
          nearest = d;
          spot = { r, c, ...p };
        }
      }
      if (!spot) throw new Error("No open landing cell");
      const { r, c } = spot;
      const pearl = this.current === PEARL;
      const colors = pearl ? new Set(this.neighbors(r, c).map(([i, j]) => this.grid[i][j])) : [this.current];
      let group = [],
        color = this.current;
      for (const id of colors) {
        if (id === null || id === ROCK) continue;
        const matches = this.connected(
          this.neighbors(r, c),
          (value, i, j) => value === id && this.specials[i][j] !== "ice"
        );
        if (matches.length > group.length) {
          group = matches;
          color = id;
        }
      }
      // A pearl can also finish a lone bubble or burst by itself at the ceiling.
      const pops = pearl || group.length >= 2 ? [...group, { ...spot, color }] : [];
      const { triggers, thaw } = this.expandMatch(pops);
      const input = [code, Number(this.swapped)];
      if (!this.day) input.push(Math.round(this.origin.y * 1000));
      return { path, distance, spot, pops, bank: path.length > 2, pearl, input, triggers, thaw };
    }

    get tideRows() {
      return this.config.swell && (this.tides + 1) % this.config.swell === 0 ? 2 : 1;
    }

    get deepIn() {
      const n = this.config.undertow;
      return n ? n - (this.moves % n) : Infinity;
    }

    rise(rows) {
      const palette = [
        ...new Set(
          this.cells()
            .map((cell) => cell.color)
            .filter((color) => color !== ROCK)
        )
      ];
      for (let i = 0; i < rows; i++) {
        // Changing the origin parity preserves all existing x positions and links.
        this.offset ^= 1;
        this.grid.unshift(this.makeRow(0, palette));
        this.specials.unshift(this.grid[0].map(() => null));
        this.specials.pop();
        if (this.grid.pop().some((color) => color !== null)) this.over = true;
      }
      this.tides++;
    }

    get multiplier() {
      return clamp(this.streak, 1, 5);
    }

    resolve({ spot, pops, bank, pearl, input, thaw }) {
      const { r, c } = spot;
      this.history.push(input);
      this.swapped = false;
      if (bank) this.bankShots++;
      this.shots++;
      this.moves++;
      const deep = this.config.undertow > 0 && this.moves % this.config.undertow === 0;
      let drops = [],
        points = 0,
        rows = 0,
        earned = false,
        bonus = 0;
      if (pops.length) {
        for (const cell of thaw) this.specials[cell.r][cell.c] = null;
        for (const cell of pops) this.grid[cell.r][cell.c] = this.specials[cell.r][cell.c] = null;
        const top = this.grid[0].map((_, j) => [0, j]);
        const attached = this.connected(top, (value) => value !== null);
        const keys = new Set(attached.map((cell) => cell.r * this.cols + cell.c));
        drops = this.cells().filter((cell) => !keys.has(cell.r * this.cols + cell.c));
        for (const cell of drops) this.grid[cell.r][cell.c] = this.specials[cell.r][cell.c] = null;
        this.hits++;
        if (bank) this.bankHits++;
        this.biggest = Math.max(this.biggest, pops.length + drops.length);
        this.streak++;
        this.bestStreak = Math.max(this.streak, this.bestStreak);
        points = (pops.length * 30 + drops.length * 60) * this.multiplier * (bank ? 1.5 : 1);
        this.score += points;
        if (!pearl) this.charge += 1 + Number(bank) + Number(drops.length > 0);
      } else {
        this.grid[r][c] = this.current;
        this.streak = 0;
        if (++this.misses >= this.config.limit) {
          rows = this.tideRows;
          this.misses = this.config.carry;
        }
      }

      if (!this.cells().length) {
        this.cleared = true;
        if (!this.tides && !this.misses) this.perfect++;
        bonus =
          this.level * 360 +
          (this.config.limit - this.misses) * 45 +
          Math.max(0, 4 - this.tides) * (90 + this.level * 18) +
          Math.max(0, 36 - this.moves) * 9;
        if (this.day) bonus += this.shotsLeft * 100;
        this.score += bonus;
      } else {
        if (deep && !rows) rows = 1;
        if (rows) this.rise(rows);
        if (this.grid[DANGER].some((value) => value !== null)) this.over = true;
        if (this.day && !this.shotsLeft) this.over = true;
        const active = new Set(
          this.cells()
            .map((cell) => cell.color)
            .filter((color) => color !== ROCK)
        );
        this.current = this.next === PEARL || active.has(this.next) ? this.next : this.pick();
        // Once a color disappears, skip to the next surviving color in the bag.
        this.next = this.day
          ? (this.queue.slice(this.shots + 1).find((id) => active.has(id) && id !== this.current) ??
            this.pick(this.current))
          : this.pick(this.current);
        earned = this.awardPearl();
      }
      return { points, drops, rows, earned, bonus };
    }
  }

  return {
    Board,
    LINE,
    STEP,
    MARGIN,
    PEARL,
    ROCK,
    worldIndex,
    clamp,
    levelConfig,
    DAILY_SHOTS,
    DAILY_COLS,
    AIM_STEPS,
    aimAngle
  };
})();
if (typeof module !== "undefined") module.exports = BubbleGame;
