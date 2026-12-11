// Service worker for the Beurs Shop host app.
// - App shell and Next.js static assets: cached, so the till starts even on a bad connection.
// - /api/catalogue: network first, cached copy as fallback (the tablet also keeps it in localStorage).
// - Product images (cdn.quinbook.com), fonts and the QR decoder (/zxing/*.wasm): cache first.
// - Every other /api/* call (quote, sales): network only. A sale never runs on cached data.

// The cache names follow the build: the page registers /sw.js?v=<commit sha>, so every deploy
// installs a new worker and drops the old caches (2026-12-10; before, a fixed VERSION string had
// to be bumped by hand).
const VERSION = new URL(self.location.href).searchParams.get("v") || "dev";
const SHELL = `shell-${VERSION}`;
const STATIC = `static-${VERSION}`;
const IMAGES = `images-${VERSION}`;
const DATA = `data-${VERSION}`;
const KEEP = [SHELL, STATIC, IMAGES, DATA];
const MAX_IMAGES = 300;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(["/", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/logo-mark.png", "/zxing/zxing_reader.wasm"]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    // no-store: never take the page from the HTTP cache; the cached copy is only for offline.
    const res = await fetch(request, { cache: "no-store" });
    if (res.ok) cache.put(fallbackUrl || request, res.clone());
    return res;
  } catch (e) {
    const hit = await cache.match(fallbackUrl || request);
    if (hit) return hit;
    throw e;
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  // Opaque (no-cors) image responses have status 0 but are still usable from cache.
  if (res.ok || res.type === "opaque") {
    await cache.put(request, res.clone());
    if (cacheName === IMAGES) trim(IMAGES, MAX_IMAGES);
  }
  return res;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, SHELL, "/"));
    return;
  }
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith("/_next/static/")) return event.respondWith(cacheFirst(request, STATIC));
    // QR decoder (ZXing wasm): precached at install, so scanning works without a connection.
    if (url.pathname.startsWith("/zxing/")) return event.respondWith(cacheFirst(request, SHELL));
    if (url.pathname === "/api/catalogue") return event.respondWith(networkFirst(request, DATA));
    return; // other API calls and files: straight to the network
  }
  // Only Quinbook product photos; other images go straight to the browser.
  if (url.hostname === "cdn.quinbook.com") {
    return event.respondWith(cacheFirst(request, IMAGES));
  }
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    return event.respondWith(cacheFirst(request, STATIC));
  }
});
