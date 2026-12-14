// Device-only presentation and preferences. Neither cosmetics nor XP enter a replay.
const BubbleProfile = (() => {
  const $ = (id) => document.getElementById(id);
  const sections = ["medals", "styles", "settings"];
  const slots = { bubbles: "Bubbles", launcher: "Launcher", sparks: "Particles", title: "Title" };
  const symbols = {
    pop: "✦",
    fever: "ϟ",
    scout: "★",
    perfect: "◎",
    skill: "◆",
    daily: "☀",
    bank: "↗",
    combo: "∞",
    kraken: "⚓",
    stars: "♛"
  };
  const element = (tag, text) => {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  };

  function create({ records, read, write, preview, redraw }) {
    let stats = BubbleRecords.profile(records);
    const equipped = BubbleRecords.outfit(stats, read("bubbleOutfit"));
    const title = () => stats.medals.find((m) => m.id === equipped.title)?.title || stats.name;
    let timer;
    function update() {
      const previous = stats;
      stats = BubbleRecords.profile(records);
      const unlocked = stats.medals.filter((m, i) => m.earned && !previous.medals[i].earned);
      const messages = unlocked.map((m) => m.title + " · " + m.reward);
      if (stats.rank > previous.rank) messages.unshift("Rank " + stats.rank + " · " + stats.name);
      if (messages.length) {
        const toast = $("rewardToast");
        toast.textContent = "★ " + messages[0] + (messages.length > 1 ? "  +" + (messages.length - 1) : "");
        toast.hidden = false;
        $("profileButton").classList.add("rewardReady");
        clearTimeout(timer);
        timer = setTimeout(() => (toast.hidden = true), 2700);
      }
      return messages;
    }
    function rank() {
      $("rankSeal").textContent = stats.rank;
      $("rankName").textContent = ($("playerName").value.trim() || "Diver") + " · " + title();
      $("playerTitle").textContent =
        "Rank " +
        stats.rank +
        (equipped.title ? " · " + stats.name : "") +
        " · " +
        stats.xp.toLocaleString() +
        " XP";
      $("xpMeter").max = stats.next ? stats.next[0] - stats.base : 1;
      $("xpMeter").value = stats.next ? stats.xp - stats.base : 1;
      $("rankGoal").textContent = stats.next
        ? (stats.next[0] - stats.xp).toLocaleString() + " XP to " + stats.next[1]
        : "Highest rank reached";
    }
    function medals() {
      const list = $("medalList");
      list.replaceChildren();
      $("earnedCount").textContent =
        stats.medals.filter((m) => m.earned).length +
        " / " +
        stats.medals.length +
        " badges · " +
        stats.classic +
        " Classic stars · " +
        stats.skill +
        " skill stars";
      for (const m of stats.medals) {
        const item = document.createElement("article");
        item.classList.toggle("earned", m.earned);
        const info = document.createElement("div");
        info.append(
          element("strong", m.title),
          element("span", m.goal),
          element("small", m.reward + " · " + slots[m.slot])
        );
        const stamp = element("i", symbols[m.id]);
        stamp.setAttribute("aria-hidden", "true");
        item.append(stamp, info, element("b", m.earned ? "✓" : m.value + " / " + m.target));
        list.append(item);
      }
    }
    function styles() {
      const list = $("styleList");
      list.replaceChildren();
      for (const [slot, label] of Object.entries(slots)) {
        const row = document.createElement("div");
        const choices = stats.medals.filter((m) => (slot === "title" ? m.earned : m.slot === slot));
        list.append(element("h3", label), row);
        if (slot === "title") {
          const select = document.createElement("select");
          select.setAttribute("aria-label", "Player title");
          select.add(new Option("Use rank · " + stats.name, ""));
          for (const m of choices) select.add(new Option(m.title, m.id));
          select.value = equipped.title;
          select.onchange = () => equip(slot, select.value);
          row.append(select);
          continue;
        }
        for (const m of [{ id: "", reward: "Original", earned: true }, ...choices]) {
          const option = document.createElement("button");
          const canvas = document.createElement("canvas");
          canvas.width = 144;
          canvas.height = 92;
          preview(canvas, slot, m.id);
          option.append(canvas, element("span", m.reward));
          option.setAttribute("aria-pressed", m.id === equipped[slot]);
          option.disabled = !m.earned;
          if (!m.earned) {
            option.append(element("small", m.title));
            option.title = m.goal;
          }
          option.onclick = () => {
            equip(slot, m.id);
            for (const other of row.children) other.setAttribute("aria-pressed", other === option);
          };
          row.append(option);
        }
      }
    }
    function equip(slot, id) {
      equipped[slot] = id;
      write("bubbleOutfit", JSON.stringify(equipped));
      rank();
      redraw();
    }
    function open(section = "medals") {
      $("profileButton").classList.remove("rewardReady");
      for (const button of $("profileTabs").children)
        button.setAttribute("aria-pressed", button.dataset.section === section);
      for (const id of sections) $(id).hidden = id !== section;
      $("rankCard").hidden = section !== "medals";
      rank();
      if (section === "medals") medals();
      if (section === "styles") styles();
      if (section === "settings") $("nickname").value = $("playerName").value;
      $("profileBody").scrollTop = 0;
    }
    for (const button of $("profileTabs").children) button.onclick = () => open(button.dataset.section);
    $("nickname").oninput = () => {
      $("playerName").value = $("nickname").value;
      write("bugglePlayerName", $("nickname").value.trim());
    };
    $("vibrateRow").hidden = typeof navigator.vibrate !== "function";
    $("vibrate").checked = read("bubbleHaptics") === "on";
    function vibrate(ms) {
      if ($("vibrate").checked && document.visibilityState === "visible") navigator.vibrate?.(ms);
    }
    $("vibrate").onchange = () => {
      write("bubbleHaptics", $("vibrate").checked ? "on" : "off");
      vibrate(18);
    };
    setupApp();
    return { open, update, equipped, title, vibrate };
  }

  function setupApp() {
    const fullscreen = $("fullscreen");
    fullscreen.hidden = !document.fullscreenEnabled;
    document.addEventListener("fullscreenchange", () => {
      fullscreen.textContent = document.fullscreenElement ? "Exit fullscreen" : "Enter fullscreen";
    });
    fullscreen.onclick = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch {
        fullscreen.textContent = "Fullscreen unavailable";
      }
    };
    const status = $("offlineStatus"),
      install = $("install"),
      hint = $("installHint");
    if (!isSecureContext || location.protocol === "file:" || !("serviceWorker" in navigator)) {
      status.textContent = "Open the game over HTTPS in a supported browser to install it and play offline.";
      return;
    }
    let prompt;
    const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    function installInfo(installed = false) {
      install.hidden = installed || !prompt;
      hint.textContent = installed
        ? "Installed on this device."
        : prompt
          ? ""
          : /iPhone|iPad|iPod/.test(navigator.userAgent) ||
              (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
            ? "In Safari, choose Share → Add to Home Screen."
            : "Look for Install app or Add to Home screen in your browser menu.";
    }
    installInfo(standalone);
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      prompt = event;
      installInfo();
    });
    install.onclick = async () => {
      if (!prompt) return;
      const event = prompt;
      prompt = null;
      install.hidden = true;
      try {
        await event.prompt();
        installInfo((await event.userChoice).outcome === "accepted");
      } catch {
        installInfo();
      }
    };
    window.addEventListener("appinstalled", () => installInfo(true));
    const failed = () => (status.textContent = "Offline setup failed. Reconnect and reload to try again.");
    navigator.serviceWorker
      .register("./sw.js")
      .then((registration) => {
        const worker = registration.installing;
        if (worker && !registration.active)
          worker.addEventListener("statechange", () => {
            if (worker.state === "redundant") failed();
          });
        return navigator.serviceWorker.ready;
      })
      .then(() => {
        status.textContent = "Ready for offline play.";
      })
      .catch(failed);
  }

  return { create };
})();
