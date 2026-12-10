// Leaderboard card: "Online" (rating per speed, default) and "Puzzle" (puzzle rating) in one card.
//
// Online data (public read; written by online.js after a rated game, see firestore.rules):
//   ratingBoard/{bullet|blitz|rapid|classical}/players/{uid}   { name, photo, rating, games, t }   (only 5+ games)
//
// Puzzle leaderboard (Firebase Auth + Firestore). Ranked by puzzle rating.
//
// Data (public read, owner write; see firestore.rules):
//   leaderboard/{uid}        { name, nameLower, photo, rating, solved, t }
//   usernames/{nameLower}    { uid, t }      (makes nicknames unique)
// The player name is chosen when the account is created (src/account-ui.js + src/cloud.js); this file only reads it.
// Only players who sign in AND press Join appear. Real name and e-mail are never stored here.
// UI: a card on the home page (top 5 + your rank), a button on the Puzzles page, and a full list (top 50) in a dialog.
import { onCloudChange, getNick, nickFailed } from "./src/cloud.js";
import { track } from "./src/progress.js";
import {
  initializeApp,
  getApps,
  getApp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  setDoc,
  getDocs,
  query,
  orderBy,
  limit,
  where,
  getCountFromServer,
  writeBatch,
  updateDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyA6_DciBK8zMr55PY2O0jHtuEumcf-TDj4",
  authDomain: "chess-numan.firebaseapp.com",
  projectId: "chess-numan",
  storageBucket: "chess-numan.firebasestorage.app",
  messagingSenderId: "805045246482",
  appId: "1:805045246482:web:07e8fb1fb42b65026256cb",
};

const MIN_R = 400,
  MAX_R = 3500,
  STEP = 300;
const TTL = 60_000;
const HOME_N = 5; // rows on the home card
const FIRST = 10; // rows the full list opens with
const PAGE = 10; // "Show more" adds this many
const MAX_LIST = 100; // the list never goes beyond this

let db = null,
  auth = null,
  me = null,
  mine = null,
  mineLoaded = false;
let getRating = () => 1500,
  getSolved = () => 0;
let cloudState = "";
let caches = {}; // list cache per board
let rankCache = {}; // rank cache per board + rating
let onMineCache = {}; // my rating per speed
const SPEEDS = [
  ["bullet", "Bullet"],
  ["blitz", "Blitz"],
  ["rapid", "Rapid"],
  ["classical", "Classic"],
];
const PLACEMENT = 5; // rated games before a rating shows on the board
let view = { tab: "online", speed: "blitz" }; // the online board is the default
const speedLabel = (id) => SPEEDS.find((x) => x[0] === id)?.[1] || id;
const isOnline = () => view.tab === "online";
// a board = which list to read (the current tab, or an explicit one)
const board = (tab = view.tab, speed = view.speed) =>
  tab === "online"
    ? {
        key: `on-${speed}`,
        col: () => collection(db, "ratingBoard", speed, "players"),
      }
    : { key: "puzzle", col: () => collection(db, "leaderboard") };
const PUZZLE = board("puzzle");

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const clampR = (r) =>
  Math.max(MIN_R, Math.min(MAX_R, Math.round(Number(r) || 1500)));

function ensure() {
  if (db) return;
  const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  db = getFirestore(app);
  auth = getAuth(app);
}

// ------------------------------------------------------------ data
async function fetchTop(n, b = board()) {
  const key = b.key;
  const cache = caches[key];
  if (
    cache?.rows &&
    Date.now() - cache.t < TTL &&
    (cache.rows.length >= n || cache.full)
  )
    return cache.rows;
  const snap = await getDocs(
    query(b.col(), orderBy("rating", "desc"), limit(n)),
  );
  caches[key] = {
    t: Date.now(),
    rows: snap.docs.map((d) => ({ uid: d.id, ...d.data() })),
    full: snap.size < n,
  };
  return caches[key].rows;
}

async function fetchRank(rating, b = board()) {
  const key = `${b.key}:${rating}`;
  const hit = rankCache[key];
  if (hit && Date.now() - hit.t < TTL) return hit.rank;
  const c = await getCountFromServer(
    query(b.col(), where("rating", ">", rating)),
  );
  rankCache[key] = { t: Date.now(), rank: c.data().count + 1 };
  return rankCache[key].rank;
}

function invalidate() {
  caches = {};
  rankCache = {};
}
function invalidateOnline() {
  for (const k of Object.keys(caches))
    if (k.startsWith("on-")) delete caches[k];
  for (const k of Object.keys(rankCache))
    if (k.startsWith("on-")) delete rankCache[k];
  onMineCache = {};
}

// My online rating for one speed (ratings/{uid}/cats/{speed}). If I have a settled rating but no board entry yet
// (games played before the board existed), the entry is created here; the rules only accept a copy of my own rating.
async function loadOnMine(speed) {
  if (!me) return null;
  const hit = onMineCache[speed];
  if (hit && Date.now() - hit.t < TTL) return hit.v;
  let v = null;
  try {
    const s = await getDoc(doc(db, "ratings", me.uid, "cats", speed));
    if (s.exists()) {
      const d = s.data();
      v = {
        rating: d.rating,
        games: d.games || 0,
        name: d.name || getNick() || "",
        photo: me.photoURL || "",
      };
      if (v.games >= PLACEMENT) {
        const bref = doc(db, "ratingBoard", speed, "players", me.uid);
        const b = await getDoc(bref);
        if (
          !b.exists() ||
          b.data().rating !== v.rating ||
          b.data().games !== v.games
        ) {
          const ph =
            /^https:\/\//.test(v.photo) && v.photo.length <= 400 ? v.photo : "";
          try {
            await setDoc(bref, {
              name: String(v.name).slice(0, 24),
              photo: ph,
              rating: v.rating,
              games: v.games,
              t: serverTimestamp(),
            });
            delete caches[`on-${speed}`];
          } catch (e) {
            console.warn("[leaderboard] board sync failed", e?.code || e);
          }
        }
      }
    }
  } catch (e) {
    console.warn("[leaderboard] could not load my online rating", e?.code || e);
  }
  onMineCache[speed] = { t: Date.now(), v };
  return v;
}

async function loadMine() {
  mine = null;
  mineLoaded = false;
  if (!me) return;
  try {
    const s = await getDoc(doc(db, "leaderboard", me.uid));
    mine = s.exists() ? s.data() : null;
    mineLoaded = true;
  } catch {
    mine = null;
  }
}

// ------------------------------------------------------------ pushing the score
let pushTimer = null,
  pushing = false;
export function lbPush() {
  if (!mine || !me) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(doPush, 4000);
}

let waitTries = 0;
async function doPush() {
  if (pushing || !mine || !me) return;
  // Never push while the account data is still loading (the local rating could be stale).
  if (cloudState !== "synced") {
    if (cloudState !== "error" && waitTries++ < 15)
      pushTimer = setTimeout(doPush, 3000);
    return;
  }
  waitTries = 0;
  pushing = true;
  try {
    const target = clampR(getRating());
    const ref = doc(db, "leaderboard", me.uid);
    let guard = 0;
    while (guard++ < 20) {
      const cur = mine.rating;
      const next = cur + Math.max(-STEP, Math.min(STEP, target - cur));
      const solved = Math.max(
        mine.solved || 0,
        Math.min(Number(getSolved()) || 0, (mine.solved || 0) + 500),
      );
      if (next === cur && solved === (mine.solved || 0)) break;
      await updateDoc(ref, {
        rating: next,
        solved,
        photo: me.photoURL || "",
        t: serverTimestamp(),
      });
      mine = { ...mine, rating: next, solved };
      invalidate();
      if (next === target) break;
      await new Promise((r) => setTimeout(r, 2600)); // rules allow one write every 2 seconds
    }
    refreshAll();
  } catch (e) {
    console.warn("[leaderboard] push failed", e?.code || e);
  } finally {
    pushing = false;
  }
}

// ------------------------------------------------------------ join / leave
async function join() {
  const nick = getNick();
  if (!me || !nick) throw new Error("Choose a name first.");
  const lower = nick.toLowerCase();
  const batch = writeBatch(db);
  batch.set(doc(db, "leaderboard", me.uid), {
    name: nick,
    nameLower: lower,
    photo: me.photoURL || "",
    rating: clampR(getRating()),
    solved: Math.max(0, Number(getSolved()) || 0),
    t: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (e) {
    throw new Error("Could not join. Check your connection.");
  }
  invalidate();
  await loadMine();
  refreshAll();
}

// Everyone who is signed in and has a name appears on the board automatically (no Join button).
let autoJoining = false;
async function autoJoin() {
  if (autoJoining || !me || !getNick() || mine || !mineLoaded || nickFailed())
    return;
  if (cloudState !== "synced") return; // wait until the real rating is loaded from the account
  autoJoining = true;
  try {
    await join();
  } catch (e) {
    console.warn("[leaderboard] auto join failed", e?.message || e);
  } finally {
    autoJoining = false;
  }
}

// Leaving removes the entry only. The nickname stays reserved for the account.
async function leave() {
  if (!mine || !me) return;
  await writeBatch(db)
    .delete(doc(db, "leaderboard", me.uid))
    .commit();
  mine = null;
  invalidate();
  refreshAll();
}

// ------------------------------------------------------------ achievements
// Tell the achievement system about the best rank seen (only reports improvements).
let bestNoted = Infinity;
function noteRank(rank) {
  const r = Number(rank);
  if (!Number.isFinite(r) || r < 1 || r >= bestNoted) return;
  bestNoted = r;
  try {
    track("rank", { rank: r });
  } catch {}
}
// Secret: polish the trophy (7 quick clicks on a leaderboard trophy icon).
let trophyClicks = [];
document.addEventListener("click", (e) => {
  const trophy = e.target.closest?.(".lb-trophy");
  if (!trophy) return;
  // small hop, like the pieces on the home page
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    trophy.animate(
      [
        { transform: "translateY(0) scale(1)" },
        { transform: "translateY(-8px) scale(1.12) rotate(-5deg)" },
        { transform: "translateY(0) scale(1)" },
      ],
      { duration: 320, easing: "cubic-bezier(.2,.9,.3,1.3)" },
    );
  const now = Date.now();
  trophyClicks = trophyClicks.filter((t) => now - t < 3000).concat(now);
  if (trophyClicks.length >= 7) {
    trophyClicks = [];
    try {
      track("egg", { id: "trophy" });
    } catch {}
  }
});

// ------------------------------------------------------------ small view helpers
function avatar(row) {
  const ini = esc((row.name || "?").trim().charAt(0).toUpperCase());
  const hue = [...(row.name || "?")].reduce(
    (h, c) => (h * 31 + c.charCodeAt(0)) % 360,
    0,
  );
  const img =
    row.photo && /^https:\/\//.test(row.photo)
      ? `<img src="${esc(row.photo)}" alt="" referrerpolicy="no-referrer" loading="lazy" />`
      : "";
  return `<span class="lb-av" style="--h:${hue}">${ini}${img}</span>`;
}
function wireAvatars(root) {
  root
    .querySelectorAll(".lb-av img")
    .forEach((im) =>
      im.addEventListener("error", () => im.remove(), { once: true }),
    );
}
// ---- tiny pixel icons (drawn from ASCII art so they stay crisp and take no image requests)
function pixelSvg(art, cls) {
  const rows = art
    .trim()
    .split("\n")
    .map((r) => r.trim());
  let d = "";
  rows.forEach((row, y) => {
    for (const m of row.matchAll(/X+/g))
      d += `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`;
  });
  return `<svg class="${cls}" viewBox="0 0 ${rows[0].length} ${rows.length}" aria-hidden="true" shape-rendering="crispEdges"><path d="${d}" fill="currentColor"/></svg>`;
}
const CROWN = pixelSvg(
  `X...X...X
XX.XXX.XX
XXXXXXXXX
XXXXXXXXX
XXXXXXXXX`,
  "lb-crown-svg",
);
const TROPHY = pixelSvg(
  `.XXXXXXXX.
XXXXXXXXXX
X.XXXXXX.X
X.XXXXXX.X
.XXXXXXXX.
...XXXX...
....XX....
....XX....
..XXXXXX..
..XXXXXX..`,
  "lb-trophy-svg",
);
const metaText = (r) =>
  r.games != null
    ? `${Number(r.games) || 0} games`
    : `${Number(r.solved) || 0} solved`;
const pct = (v, max) => Math.max(6, Math.min(100, (v / (max || v || 1)) * 100));

function rowHtml(r, i, isMe, max) {
  const lead = i === 0;
  const av = lead
    ? `<span class="lb-crownwrap"><span class="lb-crown">${CROWN}</span>${avatar(r)}</span>`
    : avatar(r);
  return `<li class="lb-row pf-link r${i + 1}${isMe ? " me" : ""}" data-profile="${esc(r.uid)}" data-pname="${esc(r.name)}" style="--i:${Math.min(i, 12)};--w:${pct(r.rating, max).toFixed(1)}%"><i class="lb-bar"></i><span class="lb-rank">${i + 1}</span>${av}
    <span class="lb-who"><span class="lb-name">${esc(r.name)}${isMe ? " <em>you</em>" : ""}</span><span class="lb-meta">${esc(metaText(r))}</span></span><strong class="lb-score">${r.rating}</strong></li>`;
}

function podiumHtml(rows) {
  const order = [1, 0, 2]; // silver, gold, bronze: gold stands in the middle
  return `<div class="lb-podium">${order
    .map((k) => {
      const r = rows[k];
      const isMe = me && r.uid === me.uid;
      return `<div class="lb-pod pf-link p${k + 1}${isMe ? " me" : ""}" data-profile="${esc(r.uid)}" data-pname="${esc(r.name)}" style="--i:${k}">
        <div class="lb-pod-av">${k === 0 ? `<span class="lb-crown">${CROWN}</span>` : ""}<span class="lb-ring"></span>${avatar(r)}</div>
        <span class="lb-pod-name">${esc(r.name)}${isMe ? " <em>you</em>" : ""}</span>
        <strong class="lb-score">${r.rating}</strong>
        <span class="lb-meta">${esc(metaText(r))}</span>
        <div class="lb-pod-bar"><b>${k + 1}</b></div>
      </div>`;
    })
    .join("")}</div>`;
}

// Numbers count up quickly when a list appears (skipped for reduced motion).
function countUp(root) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const els = [...root.querySelectorAll(".lb-score")].slice(0, 16);
  const t0 = performance.now();
  const D = 650;
  const targets = els.map((el) => Number(el.textContent) || 0);
  const tick = (t) => {
    const k = Math.min(1, (t - t0) / D);
    const e = 1 - Math.pow(1 - k, 3);
    els.forEach((el, i) => {
      el.textContent = Math.round(targets[i] * e);
    });
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// One friendly line that tells the player what to do next.
function hintFor(rows, idx, my = mine) {
  if (!my) return "";
  if (idx === 0) return "You are in the lead. Defend your spot!";
  if (idx > 0 && rows) {
    const above = rows[idx - 1];
    const n = Math.max(1, above.rating - my.rating + 1);
    return `${n} point${n === 1 ? "" : "s"} to pass ${esc(above.name)}`;
  }
  return isOnline() ? "" : "Solve puzzles to climb the board.";
}

// ---- the switch: Online | Puzzle, and the four speeds under it
function switchHtml() {
  const tab = (id, label) =>
    `<button type="button" role="tab" aria-selected="${view.tab === id}" class="lb-tab${view.tab === id ? " on" : ""}" data-lb="tab" data-v="${id}">${label}</button>`;
  const speeds = isOnline()
    ? `<div class="lb-speeds">${SPEEDS.map(([id, l]) => `<button type="button" class="lb-sp cat-${id}${id === view.speed ? " on" : ""}" data-lb="speed" data-v="${id}">${l}</button>`).join("")}</div>`
    : "";
  return `<div class="lb-switch"><div class="lb-tabs" role="tablist">${tab("online", "Online")}${tab("puzzle", "Puzzle")}</div>${speeds}</div>`;
}
const titleText = () =>
  isOnline() ? "Online leaderboard" : "Puzzle leaderboard";
const tagText = () =>
  isOnline() ? "Players with 5+ rated games" : "Ranked by puzzle rating";
const emptyText = () =>
  isOnline()
    ? "No one is on this board yet. Play 5 rated games to be the first!"
    : "No one is on the board yet. Solve a puzzle to be the first!";

// The player's own line on the online board: a rank, or how many rated games are still needed.
async function onlineMeHtml(rows, b) {
  if (!me)
    return `<div class="lb-cta"><span>Sign in to get an online rating and a place on this board.</span><button type="button" class="lb-btn" data-lb="signin">Sign in</button></div>`;
  const speed = b.key.slice(3);
  const m = await loadOnMine(speed);
  const played = m?.games || 0;
  if (!m || played < PLACEMENT) {
    const left = PLACEMENT - played;
    return `<div class="lb-cta"><span>${left === 1 ? "1 more rated game to get a rank" : `${left} more rated games to get a rank`}</span><button type="button" class="lb-btn" data-lb="play">Play</button></div>`;
  }
  const idx = rows ? rows.findIndex((r) => r.uid === me.uid) : -1;
  let rank = idx >= 0 ? idx + 1 : "–";
  if (idx < 0) {
    try {
      rank = await fetchRank(m.rating, b);
    } catch {}
  }
  const last = rows?.length ? rows[rows.length - 1].rating : m.rating;
  const progress =
    idx === 0
      ? 100
      : idx > 0
        ? Math.min(100, (m.rating / rows[idx - 1].rating) * 100)
        : Math.min(100, (m.rating / (last || 1)) * 100);
  return `<div class="lb-me" style="--w:${progress.toFixed(1)}%"><span class="lb-myrank">#${rank}</span>${avatar(m)}
    <span class="lb-who"><span class="lb-name">${esc(m.name)} <em>you</em></span><span class="lb-meta">${esc(hintFor(rows, idx, m) || metaText(m))}</span></span><strong class="lb-score">${m.rating}</strong><i class="lb-prog"></i></div>`;
}

// The player's own card: rank, name, rating and the next goal.
async function myRankHtml(rows) {
  if (!me)
    return `<div class="lb-cta"><span>Sign in to appear on the leaderboard with your name and puzzle rating.</span><button type="button" class="lb-btn" data-lb="signin">Sign in</button></div>`;
  if (!mine)
    return `<div class="lb-cta"><span>Adding you to the leaderboard…</span></div>`;
  const idx = rows ? rows.findIndex((r) => r.uid === me.uid) : -1;
  let rank = idx >= 0 ? idx + 1 : "–";
  if (idx < 0) {
    try {
      rank = await fetchRank(mine.rating, PUZZLE);
    } catch {}
  }
  const progress =
    idx === 0
      ? 100
      : idx > 0 && rows
        ? Math.min(100, (mine.rating / rows[idx - 1].rating) * 100)
        : 0;
  noteRank(rank);
  return `<div class="lb-me" style="--w:${progress.toFixed(1)}%"><span class="lb-myrank">#${rank}</span>${avatar(mine)}
    <span class="lb-who"><span class="lb-name">${esc(mine.name)} <em>you</em></span><span class="lb-meta">${esc(hintFor(rows, idx) || metaText(mine))}</span></span><strong class="lb-score">${mine.rating}</strong><i class="lb-prog"></i></div>`;
}

// Opens the site's own sign-in window (src/account-ui.js). The name is asked there, and the
// player is added to the board automatically once the account has a name.
function openSignIn() {
  const m = document.getElementById("account-modal");
  if (m) {
    closeModal();
    m.hidden = false;
  }
}

// ------------------------------------------------------------ home card
let homeAnimated = false;
let homeSeq = 0;
async function renderHomeCard() {
  const host = document.getElementById("home-lb");
  if (!host) return;
  const seq = ++homeSeq;
  const b = board();
  const online = isOnline();
  try {
    ensure();
    if (online && me) await loadOnMine(b.key.slice(3)); // may add my own entry first
    const rows = (await fetchTop(HOME_N, b)).slice(0, HOME_N);
    const idx = me ? rows.findIndex((r) => r.uid === me.uid) : -1;
    const inTop = idx >= 0;
    if (!online && inTop) noteRank(idx + 1);
    const max = rows[0]?.rating || 1;
    let foot;
    if (online) {
      const m = inTop ? await loadOnMine(b.key.slice(3)) : null;
      const hint = m ? hintFor(rows, idx, m) : "";
      foot = inTop
        ? hint
          ? `<p class="lb-hint">${hint}</p>`
          : ""
        : await onlineMeHtml(rows, b);
    } else {
      const hint = inTop ? hintFor(rows, idx) : "";
      foot = inTop
        ? hint
          ? `<p class="lb-hint">${hint}</p>`
          : ""
        : await myRankHtml(rows);
    }
    if (seq !== homeSeq) return; // the player switched tabs meanwhile
    host.innerHTML = `<div class="lb-card-head"><span class="lb-trophy">${TROPHY}</span><div class="lb-head-text"><h3>${titleText()}</h3><p class="lb-tag">${tagText()}</p></div>
        <button type="button" class="lb-link" data-lb="open">See all</button></div>
      ${switchHtml()}
      ${
        rows.length
          ? `<ol class="lb-list">${rows.map((r, i) => rowHtml(r, i, me && r.uid === me.uid, max)).join("")}</ol>`
          : `<p class="lb-empty">${emptyText()}</p>`
      }
      ${foot}`;
    wireAvatars(host);
    if (!homeAnimated && rows.length) {
      homeAnimated = true;
      countUp(host);
    }
  } catch {
    if (seq === homeSeq) host.innerHTML = "";
  }
}

function mountHome() {
  if (document.getElementById("home-lb")) return;
  const anchor = document.getElementById("home-review");
  if (!anchor) return;
  const el = document.createElement("div");
  el.id = "home-lb";
  el.className = "lb-card";
  anchor.after(el);
  el.addEventListener("click", onClick);
}

// The second line of the Puzzles-page button shows the player's current rank.
function updatePuzzleBtn() {
  const sub = document.querySelector("#puzzle-lb-btn [data-lb-sub]");
  if (!sub) return;
  if (!me) {
    sub.textContent = "Sign in to get a rank";
    return;
  }
  if (!mine) {
    sub.textContent = "See who is on top";
    return;
  }
  fetchRank(mine.rating, PUZZLE)
    .then((r) => {
      noteRank(r);
      sub.textContent = `You are #${r} · see top players`;
    })
    .catch(() => {});
}

function mountPuzzleButton() {
  if (document.getElementById("puzzle-lb-btn")) return;
  const chip = document.querySelector(".puzzle-daily-chip");
  if (!chip) return;
  const b = document.createElement("button");
  b.type = "button";
  b.id = "puzzle-lb-btn";
  b.className = "lb-open-btn";
  b.dataset.lb = "open";
  b.innerHTML = `<span class="lb-trophy">${TROPHY}</span><span class="lb-open-text"><strong>Leaderboard</strong><small data-lb-sub>See who is on top</small></span><span class="lb-open-go" aria-hidden="true">›</span>`;
  updatePuzzleBtn();
  chip.before(b);
  b.addEventListener("click", onClick);
}

// ------------------------------------------------------------ dialog
let modal = null;
function closeModal() {
  modal?.remove();
  modal = null;
}

function ensureModal() {
  if (modal) {
    modal.style.zIndex = String((window.__cxZ = (window.__cxZ || 5000) + 1));
    return modal;
  }
  modal = document.createElement("div");
  modal.className = "lb-overlay";
  modal.innerHTML = `<div class="lb-dialog" role="dialog" aria-modal="true" aria-label="Leaderboard">
    <button type="button" class="lb-x" aria-label="Close">×</button>
    <div class="lb-body"></div></div>`;
  modal.style.zIndex = String(
    (window.__cxZ = Math.max(window.__cxZ || 5000, 5000) + 1),
  );
  document.body.appendChild(modal);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });
  modal.querySelector(".lb-x").addEventListener("click", () => closeModal());
  modal.addEventListener("click", onClick);
  return modal;
}

let dlg = { rows: [], shown: FIRST };

function paintDialog(animate = false) {
  const box = modal?.querySelector(".lb-full");
  if (!box) return;
  const keep = box.scrollTop;
  const { rows } = dlg;
  const n = rows.length;
  const shown = Math.min(dlg.shown, n);
  const usePodium = n >= 3;
  const start = usePodium ? 3 : 0;
  const list = rows
    .slice(start, shown)
    .map((r, i) =>
      rowHtml(r, i + start, me && r.uid === me.uid, rows[0]?.rating),
    )
    .join("");
  const more =
    shown < n
      ? `<button type="button" class="lb-more" data-lb="more">Show ${Math.min(PAGE, n - shown)} more</button>`
      : n >= MAX_LIST
        ? `<p class="lb-end">${isOnline() ? `That is the top ${MAX_LIST}. Keep playing to climb!` : `That is the top ${MAX_LIST}. Keep solving to climb!`}</p>`
        : "";
  box.innerHTML = `${usePodium ? podiumHtml(rows) : ""}${list ? `<ol class="lb-list lb-rest">${list}</ol>` : ""}${more}`;
  wireAvatars(box);
  box.scrollTop = keep;
  if (animate) countUp(box);
}

let listSeq = 0;
async function openList() {
  const m = ensureModal();
  const body = m.querySelector(".lb-body");
  const seq = ++listSeq;
  const b = board();
  const online = isOnline();
  body.innerHTML = `<h2>${titleText()}</h2><p class="lb-sub">${tagText()}</p>${switchHtml()}<p class="lb-empty">Loading…</p>`;
  try {
    ensure();
    if (online && me) await loadOnMine(b.key.slice(3));
    const rows = await fetchTop(MAX_LIST, b);
    if (!modal || seq !== listSeq) return;
    dlg = { rows, shown: FIRST };
    const count =
      rows.length >= MAX_LIST
        ? `top ${MAX_LIST}`
        : `${rows.length} player${rows.length === 1 ? "" : "s"}`;
    const foot = online ? await onlineMeHtml(rows, b) : await myRankHtml(rows);
    if (!modal || seq !== listSeq) return;
    body.innerHTML = `<h2>${titleText()}</h2><p class="lb-sub">${tagText()} · ${count}</p>${switchHtml()}
      ${rows.length ? '<div class="lb-full"></div>' : `<p class="lb-empty">${emptyText()}</p>`}
      <div class="lb-foot">${foot}</div>`;
    if (rows.length) paintDialog(true);
  } catch {
    if (seq === listSeq)
      body.innerHTML = `<h2>${titleText()}</h2>${switchHtml()}<p class="lb-empty">The leaderboard is unavailable right now. Try again later.</p>`;
  }
}

async function startJoin() {
  if (!me) return openSignIn(); // the account window asks for the name, then the player is added automatically
  autoJoin();
}

async function onClick(e) {
  const b = e.target.closest?.("[data-lb]");
  if (!b) return;
  const a = b.dataset.lb;
  if (a === "open") openList();
  else if (a === "tab" || a === "speed") {
    if (a === "tab") view.tab = b.dataset.v === "puzzle" ? "puzzle" : "online";
    else if (SPEEDS.some((x) => x[0] === b.dataset.v)) view.speed = b.dataset.v;
    homeAnimated = false; // numbers count up again on the new list
    renderHomeCard();
    if (modal) openList();
  } else if (a === "play") {
    closeModal();
    document.querySelector(".home-card-online")?.click();
  } else if (a === "more") {
    dlg.shown = Math.min(MAX_LIST, dlg.shown + PAGE);
    paintDialog();
  } else if (a === "signin") openSignIn();
  else if (a === "join") startJoin();
  else if (a === "leave") {
    if (
      confirm(
        "Remove yourself from the leaderboard? Your nickname stays yours.",
      )
    ) {
      try {
        await leave();
        await openList();
      } catch {
        alert("Could not leave right now. Try again.");
      }
    }
  }
}

function refreshAll() {
  renderHomeCard();
  updatePuzzleBtn();
  if (modal) openList();
}
export function refreshLeaderboard() {
  invalidateOnline(); // new rated games may have been played since the last visit
  renderHomeCard();
  updatePuzzleBtn();
}

// ------------------------------------------------------------ init
export function initLeaderboard(opts = {}) {
  if (opts.getRating) getRating = opts.getRating;
  if (opts.getSolved) getSolved = opts.getSolved;
  mountHome();
  mountPuzzleButton();
  try {
    onCloudChange((st) => {
      cloudState = st.state;
      if (st.state === "synced") {
        lbPush();
        autoJoin();
      }
    });
  } catch {}
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modal) closeModal();
  });
  try {
    ensure();
    onAuthStateChanged(auth, async (u) => {
      me = u || null;
      invalidateOnline();
      await loadMine();
      if (mine) lbPush();
      refreshAll();
      autoJoin(); // joins as soon as the account has a name (the name window is in account-ui.js)
    });
  } catch (e) {
    console.warn("[leaderboard] init failed", e);
  }
}
