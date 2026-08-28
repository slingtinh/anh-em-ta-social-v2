const CACHE_PREFIX = "internal-social-v2-";
const LEGACY_CACHE_PREFIXES = [CACHE_PREFIX, ["digi", "one-social-v2-"].join("")];
const CACHE_NAME = `${CACHE_PREFIX}runtime-10`;
const APP_SHELL = [
  "./manifest.webmanifest",
  "./icon.svg",
  "./styles.css",
  "./feed-v2.css",
  "./chat-v2.css",
  "./chat-tools-v2.css",
  "./chat-reply-v2.css",
  "./media-v2.css",
  "./surfaces-v2.css",
  "./runtime-fixes.css"
];

const JS_MODULES = [
  "auth-guard.js", "api.js", "app.js", "chat.js", "chat-shortcuts.js", "chat-reply.js",
  "mention-notifications.js", "media-hub.js", "media-room.js", "media-sync.js",
  "karaoke-sync.js", "game-hub.js", "media-policy.js", "presence.js",
  "company-pulse.js", "shell-polish.js", "search.js", "pwa.js", "surfaces.js",
  "router.js", "enhancements.js", "media.js", "store.js", "supabase.js", "ui.js",
  "config.js", "security-data.js"
].map((file) => `./js/${file}`);
const VENDORED_RUNTIME = ["./vendor/supabase-2.112.4.js"];

const STATIC_ASSET_PATHS = new Set(
  [...APP_SHELL, ...JS_MODULES, ...VENDORED_RUNTIME]
    .map((asset) => new URL(asset, self.registration.scope).pathname)
);

function isStaticAssetRequest(request, url) {
  if (url.search || request.headers.has("Authorization")) return false;
  return STATIC_ASSET_PATHS.has(url.pathname);
}

function responseMayBeCached(response) {
  const cacheControl = response.headers.get("Cache-Control") || "";
  return response.ok
    && response.type === "basic"
    && !/(?:private|no-store)/i.test(cacheControl)
    && !response.headers.has("Set-Cookie");
}

self.addEventListener("install", (event) => {
  // A security update must not be held hostage by one transient asset fetch.
  // Activate immediately; allowlisted static assets are cached individually
  // after successful runtime responses below.
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => LEGACY_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix)) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") event.waitUntil(self.skipWaiting());
  if (event.data?.type === "GET_VERSION") {
    const version = { type: "SOCIAL_V2_SW_VERSION", cacheName: CACHE_NAME };
    if (event.ports?.[0]) event.ports[0].postMessage(version);
    else event.source?.postMessage(version);
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Never touch cross-origin Supabase/API/Storage responses. This is the main
  // privacy boundary preventing authenticated JSON or media from entering the
  // service-worker cache.
  if (url.origin !== self.location.origin) return;

  // This worker is intentionally scoped to /v2/. Never cache or intercept V13.
  if (!url.pathname.includes("/v2/")) return;

  // Navigation is network-only. In particular, never serve a cached login page
  // or an older form implementation after an auth/security release.
  if (request.mode === "navigate") {
    event.respondWith(fetch(request, { cache: "no-store" }));
    return;
  }

  // Cache only exact, version-controlled shell/module paths. Same-origin APIs,
  // arbitrary images/downloads and any authorized request bypass this worker.
  if (!isStaticAssetRequest(request, url)) return;

  event.respondWith(
    fetch(request, { cache: "no-store" })
      .then((response) => {
        if (responseMayBeCached(response)) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
