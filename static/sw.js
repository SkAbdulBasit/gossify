// Gossify Minimal Service Worker (enables PWA Install without caching live API/WS data)
const CACHE_NAME = "gossify-shell-v1";

self.addEventListener("install", (event) => {
    self.skipWaiting();
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        )
    );
    self.clients.claim();
});

// Always go straight to network for live chat, API, and WebSockets
self.addEventListener("fetch", (event) => {
    const req = event.request;
    if (req.method !== "GET") return;
    event.respondWith(
        fetch(req).catch(() => caches.match(req))
    );
});
