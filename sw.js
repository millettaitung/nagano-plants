const CACHE_NAME = "plants-v5";
const SCENE_KEYS = [
  "cliff",
  "multi_alpine",
  "meadow",
  "forest",
  "shrub",
  "wetland",
  "rocky_slope",
  "peak",
  "coast"
];
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css?v=1.4",
  "./app.js?v=1.4",
  "./manifest.json",
  "./data/plants.json",
  "./data/mountains.json",
  "./data/japan_geo.json",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  ...SCENE_KEYS.map((k) => `./assets/scenes/scene_${k}.webp`),
  ...Array.from({ length: 27 }, (_, i) => `./assets/images/${String(i + 1).padStart(2, "0")}.webp`)
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  const isSameOrigin = url.origin === self.location.origin;
  const isCodeOrData =
    isSameOrigin &&
    (event.request.mode === "navigate" ||
      /\.(html|css|js|json)$/i.test(url.pathname) ||
      url.pathname.endsWith("/"));

  if (isCodeOrData) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return res;
        })
        .catch(() => caches.match(event.request).then((c) => c || caches.match("./index.html")))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request)
        .then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return res;
        })
        .catch(() => caches.match("./index.html"));
    })
  );
});
