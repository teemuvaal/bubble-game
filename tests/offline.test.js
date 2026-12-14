const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const origin = "https://example.test/";
const absolute = (file) => new URL(file, origin).href;

function offlineApp() {
  const handlers = {};
  const files = new Set();
  const cache = {
    addAll(paths) {
      for (const file of paths) files.add(absolute(file));
    },
    match(request) {
      const url = typeof request === "string" ? request : request.url;
      return files.has(url) ? url : null;
    }
  };
  vm.runInNewContext(read("sw.js"), {
    URL,
    self: {
      location: { href: absolute("sw.js") },
      addEventListener(type, handler) {
        handlers[type] = handler;
      }
    },
    caches: { open: async () => cache },
    fetch: () => {
      throw new Error("Unexpected network fallback");
    }
  });
  return {
    files,
    install() {
      let work;
      handlers.install({
        waitUntil(task) {
          work = task;
        }
      });
      return work;
    },
    request(file, mode = "cors", method = "GET") {
      let response;
      handlers.fetch({
        request: { url: absolute(file), mode, method },
        respondWith(task) {
          response = task;
        }
      });
      return response;
    }
  };
}

test("the offline release includes every linked script, icon, font and game asset", async () => {
  const app = offlineApp();
  await app.install();
  for (const [, file] of read("index.html").matchAll(/(?:src|href)="([^"]+)"/g)) {
    assert.ok(app.files.has(absolute(file)), file);
  }
  for (const file of fs.readdirSync(path.join(root, "assets"))) {
    if (/\.(webp|svg|ttf|png)$/.test(file)) assert.ok(app.files.has(absolute("assets/" + file)), file);
  }
  for (const url of app.files) {
    const file = new URL(url).pathname.slice(1) || "index.html";
    assert.ok(fs.existsSync(path.join(root, file)), file);
    assert.ok(!file.startsWith("api/"));
  }
});

test("offline navigation loads the app for shortcuts and leaves live scores to the network", async () => {
  const app = offlineApp();
  await app.install();
  for (const { url } of JSON.parse(read("manifest.webmanifest")).shortcuts) {
    assert.equal(await app.request(url, "navigate"), origin);
  }
  assert.equal(await app.request("index.html?map", "navigate"), origin);
  assert.equal(await app.request("assets/shell.webp"), absolute("assets/shell.webp"));
  for (const file of ["api/daily", "api/highscores?mode=classic", "verify.js", "https://other.example/"]) {
    assert.equal(app.request(file), undefined);
    assert.equal(app.request(file, "navigate"), undefined);
  }
  assert.equal(app.request("api/highscores", "cors", "POST"), undefined);
});
