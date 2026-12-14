// Precache one complete release. Keep existing clients on their matching engine
// until they close so a replay never switches rules halfway through a game.
const version = 14;
const prefix = "bubble-popper-";
const cacheName = prefix + version;
const files = [
  "./",
  "manifest.webmanifest",
  ...["styles.css", "engine.js", "records.js", "profile.js", "game.js"].map((file) => file + "?v=" + version),
  ...["reef", "ruins", "gardens", "glacier", "abyss"].flatMap((name) => [
    "assets/" + name + ".webp",
    "assets/" + name + "-tall.webp"
  ]),
  ...["crab", "puffer", "jelly", "narwhal", "kraken", "icon"].map((name) => "assets/" + name + ".svg"),
  "assets/icon-180.png",
  "assets/icon-192.png",
  "assets/icon-512.png",
  "assets/logo.webp",
  "assets/shell.webp",
  "assets/nunito.ttf"
];
const root = new URL("./", self.location.href);
const urls = new Set(files.map((file) => new URL(file, root).href));
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(files)));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
      }
      await self.clients.claim();
    })()
  );
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== root.origin) return;
  const shell =
    request.mode === "navigate" &&
    (url.pathname === root.pathname || url.pathname === root.pathname + "index.html");
  if (!shell && !urls.has(url.href)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      return (await cache.match(shell ? root.href : request)) || fetch(request);
    })()
  );
});
