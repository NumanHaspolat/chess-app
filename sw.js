// Chexel service worker: offline support.
// Strategy:
//  - App shell (html/js/css/json): network first, but always REVALIDATED with the server
//    (cache: "no-cache"), so a changed file is never served from the browser's HTTP cache.
//    Offline: falls back to the copy saved from the last visit.
//  - Audio, images, pieces, Stockfish: cache first (fast, works offline).
//  - CDN (chess.js, Firebase SDK, fonts): cache first, refreshed in the background.
//
// HOW TO RELEASE: whenever you add or rename a file, add it to CORE below and bump VERSION.
// A new VERSION deletes the old cache, so nobody is stuck on stale files.
const VERSION = "chexel-v13";
const CORE = [
  "./",
  "./index.html",
  "./style.css",
  "./main.js",
  "./manifest.webmanifest",
  // root modules
  "./card-fx.js",
  "./feedback.js",
  "./chat.js",
  "./bottom-nav.js",
  "./celebrate.js",
  "./stats.js",
  "./help.js",
  "./mastery.js",
  "./popup-x.js",
  "./roadmap.js",
  "./study-review.js",
  "./perf-lite.js",
  "./polish.js",
  "./online.js",
  "./games.js",
  "./profile-view.js",
  "./public-profile.js",
  "./games.css",
  "./online.css",
  "./leaderboard.js",
  // src modules
  "./src/account-ui.js",
  "./src/arrows.js",
  "./src/backup.js",
  "./src/bot-book.js",
  "./src/bot.js",
  "./src/cloud.js",
  "./src/daily.js",
  "./src/drill.js",
  "./src/engine-pool.js",
  "./src/eval-cache.js",
  "./src/extras.js",
  "./src/fx.js",
  "./src/i18n.js",
  "./src/i18n-tr.js",
  "./src/nav-groups.js",
  "./src/tr/ui.js",
  "./src/tr/help.js",
  "./src/tr/account.js",
  "./src/tr/game.js",
  "./src/tr/extras.js",
  "./src/tr/online.js",
  "./src/library.js",
  "./src/opening-progress.js",
  "./src/opening-trainer.js",
  "./src/openings.js",
  "./src/pgn.js",
  "./src/qr.js",
  "./src/pieces.js",
  "./src/profile.js",
  "./src/progress.js",
  "./src/puzzle-openings.js",
  "./src/repertoire.js",
  "./src/review.js",
  "./src/settings.js",
  "./src/srs.js",
  "./src/toast.js",
  // icons, pieces, sounds, engine
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/flame.png",
  "./assets/pieces/wP.png",
  "./assets/pieces/wN.png",
  "./assets/pieces/wB.png",
  "./assets/pieces/wR.png",
  "./assets/pieces/wQ.png",
  "./assets/pieces/wK.png",
  "./assets/pieces/bP.png",
  "./assets/pieces/bN.png",
  "./assets/pieces/bB.png",
  "./assets/pieces/bR.png",
  "./assets/pieces/bQ.png",
  "./assets/pieces/bK.png",
  "./assets/stockfish/stockfish-19-lite-single.js",
  "./assets/audio/move.wav",
  "./assets/audio/capture.wav",
  "./assets/audio/check.wav",
  "./assets/audio/castle.wav",
  "./assets/audio/gameover.wav",
  "./assets/audio/promote.wav",
  "./assets/audio/brilliant-sound.wav",
  // CDN
  "https://cdn.jsdelivr.net/npm/chess.js@1.0.0/+esm",
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js",
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js",
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      // one missing file must not break the whole install
      .then((cache) =>
        Promise.allSettled(
          CORE.map((url) => cache.add(new Request(url, { cache: "reload" }))),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

const isShell = (url) =>
  /\.(html|js|css|json|webmanifest)$/.test(url.pathname) ||
  url.pathname.endsWith("/");
const isCdn = (url) =>
  /(^|\.)cdn\.jsdelivr\.net$|fonts\.googleapis\.com$|fonts\.gstatic\.com$/.test(
    url.hostname,
  ) ||
  (url.hostname === "www.gstatic.com" &&
    url.pathname.startsWith("/firebasejs/"));

async function putIfOk(request, response) {
  // partial (206) answers and errors are never cached
  if (response && response.ok && response.status === 200) {
    const cache = await caches.open(VERSION);
    cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.headers.has("range")) return;

  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;

  // Vercel's own endpoints (analytics) are none of our business
  if (sameOrigin && url.pathname.startsWith("/_vercel/")) return;

  if (sameOrigin && isShell(url)) {
    // network first, revalidated; offline -> last saved copy
    event.respondWith(
      fetch(request, { cache: "no-cache" })
        .then((res) => putIfOk(request, res))
        .catch(() =>
          caches
            .match(request)
            .then((hit) => hit || caches.match("./index.html")),
        ),
    );
    return;
  }

  if (sameOrigin) {
    // images, sounds, engine: cache first
    event.respondWith(
      caches
        .match(request)
        .then(
          (hit) => hit || fetch(request).then((res) => putIfOk(request, res)),
        ),
    );
    return;
  }

  if (isCdn(url)) {
    // CDN: cache first, refresh in the background
    event.respondWith(
      caches.match(request).then((hit) => {
        const network = fetch(request)
          .then((res) => putIfOk(request, res))
          .catch(() => hit);
        return hit || network;
      }),
    );
  }
});
