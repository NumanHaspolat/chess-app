// Puzzle leaderboard (Firebase Auth + Firestore). Ranked by puzzle rating.
//
// Data (public read, owner write; see firestore.rules):
//   leaderboard/{uid}        { name, nameLower, photo, rating, solved, t }
//   usernames/{nameLower}    { uid, t }      (makes nicknames unique)
// The nickname is asked once after sign-in / sign-up (users/{uid}/meta/profile) and reserved in usernames/.
// Only players who sign in AND press Join appear. Real name and e-mail are never stored here.
// UI: a card on the home page (top 5 + your rank), a button on the Puzzles page, and a full list (top 50) in a dialog.
import { onCloudChange } from "./src/cloud.js";
import { track } from "./src/progress.js";
import {
  initializeApp,
  getApps,
  getApp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  updateProfile,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  orderBy,
  limit,
  where,
  getCountFromServer,
  writeBatch,
  updateDoc,
  serverTimestamp,
  setDoc,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyA6_DciBK8zMr55PY2O0jHtuEumcf-TDj4",
  authDomain: "chess-numan.firebaseapp.com",
  projectId: "chess-numan",
  storageBucket: "chess-numan.firebasestorage.app",
  messagingSenderId: "805045246482",
  appId: "1:805045246482:web:07e8fb1fb42b65026256cb",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/;
const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;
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
  nick = null;
let getRating = () => 1500,
  getSolved = () => 0;
const PEND_KEY = "azurite-pending-nick";
let cloudState = "";
let cache = { t: 0, rows: null, full: false };
let rankCache = { t: 0, rating: null, rank: null };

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
async function fetchTop(n) {
  if (
    cache.rows &&
    Date.now() - cache.t < TTL &&
    (cache.rows.length >= n || cache.full)
  )
    return cache.rows;
  const snap = await getDocs(
    query(collection(db, "leaderboard"), orderBy("rating", "desc"), limit(n)),
  );
  cache = {
    t: Date.now(),
    rows: snap.docs.map((d) => ({ uid: d.id, ...d.data() })),
    full: snap.size < n,
  };
  return cache.rows;
}

async function fetchRank(rating) {
  if (rankCache.rating === rating && Date.now() - rankCache.t < TTL)
    return rankCache.rank;
  const c = await getCountFromServer(
    query(collection(db, "leaderboard"), where("rating", ">", rating)),
  );
  rankCache = { t: Date.now(), rating, rank: c.data().count + 1 };
  return rankCache.rank;
}

function invalidate() {
  cache = { t: 0, rows: null, full: false };
  rankCache = { t: 0, rating: null, rank: null };
}

async function loadMine() {
  mine = null;
  if (!me) return;
  try {
    const s = await getDoc(doc(db, "leaderboard", me.uid));
    mine = s.exists() ? s.data() : null;
  } catch {
    mine = null;
  }
}

let nickLoadFailed = false;
async function loadNick() {
  nick = null;
  nickLoadFailed = false;
  if (!me) return;
  try {
    const s = await getDoc(doc(db, "users", me.uid, "meta", "profile"));
    nick = s.exists() ? s.data().name || null : null;
  } catch {
    nick = null;
    nickLoadFailed = true; // offline / error: do not force the name form
  }
  if (!nick && mine?.name) nick = mine.name;
}

// ------------------------------------------------------------ show the chosen name in the profile
// The profile must show the name the player chose, never the one that comes from the e-mail / Google.
function applyNickToProfile() {
  if (!me || !nick) return;
  const nameEl = document.getElementById("account-name");
  if (nameEl && nameEl.textContent !== nick) nameEl.textContent = nick;
  const av = document.getElementById("account-avatar");
  if (
    av &&
    !av.querySelector("img") &&
    av.textContent !== nick[0].toUpperCase()
  )
    av.textContent = nick[0].toUpperCase();
}
let profileObserver = null;
function watchProfile() {
  if (profileObserver) return;
  const nameEl = document.getElementById("account-name");
  if (!nameEl) return;
  // account-ui.js may rewrite the name (from Google / e-mail): put the chosen one back.
  profileObserver = new MutationObserver(() => applyNickToProfile());
  profileObserver.observe(nameEl, {
    childList: true,
    characterData: true,
    subtree: true,
  });
}

async function saveNick(nameRaw) {
  const name = nameRaw.trim();
  if (!NAME_RE.test(name))
    throw new Error("Use 3 to 16 letters, numbers or underscores.");
  const lower = name.toLowerCase();
  const taken = await getDoc(doc(db, "usernames", lower));
  const mineAlready = taken.exists() && taken.data().uid === me.uid;
  if (taken.exists() && !mineAlready)
    throw new Error("That name is taken. Try another one.");
  const batch = writeBatch(db);
  if (!mineAlready)
    batch.set(doc(db, "usernames", lower), {
      uid: me.uid,
      t: serverTimestamp(),
    });
  batch.set(doc(db, "users", me.uid, "meta", "profile"), {
    name,
    t: Date.now(),
  });
  try {
    await batch.commit();
  } catch (e) {
    throw new Error(
      e?.code === "permission-denied"
        ? "That name is taken or not allowed."
        : "Could not save. Check your connection.",
    );
  }
  nick = name;
  try {
    await updateProfile(me, { displayName: name });
  } catch {}
  applyNickToProfile();
  autoJoin();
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
  if (autoJoining || !me || !nick || mine || nickLoadFailed) return;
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
const metaText = (r) => `${Number(r.solved) || 0} solved`;
const pct = (v, max) => Math.max(6, Math.min(100, (v / (max || v || 1)) * 100));

function rowHtml(r, i, isMe, max) {
  const lead = i === 0;
  const av = lead
    ? `<span class="lb-crownwrap"><span class="lb-crown">${CROWN}</span>${avatar(r)}</span>`
    : avatar(r);
  return `<li class="lb-row r${i + 1}${isMe ? " me" : ""}" style="--i:${Math.min(i, 12)};--w:${pct(r.rating, max).toFixed(1)}%"><i class="lb-bar"></i><span class="lb-rank">${i + 1}</span>${av}
    <span class="lb-who"><span class="lb-name">${esc(r.name)}${isMe ? " <em>you</em>" : ""}</span><span class="lb-meta">${esc(metaText(r))}</span></span><strong class="lb-score">${r.rating}</strong></li>`;
}

function podiumHtml(rows) {
  const order = [1, 0, 2]; // silver, gold, bronze: gold stands in the middle
  return `<div class="lb-podium">${order
    .map((k) => {
      const r = rows[k];
      const isMe = me && r.uid === me.uid;
      return `<div class="lb-pod p${k + 1}${isMe ? " me" : ""}" style="--i:${k}">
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
function hintFor(rows, idx) {
  if (!mine) return "";
  if (idx === 0) return "You are in the lead. Defend your spot!";
  if (idx > 0 && rows) {
    const above = rows[idx - 1];
    const n = Math.max(1, above.rating - mine.rating + 1);
    return `${n} point${n === 1 ? "" : "s"} to pass ${esc(above.name)}`;
  }
  return "Solve puzzles to climb the board.";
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
      rank = await fetchRank(mine.rating);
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

// "Join" while signed out: open the site's own sign-in window, then continue to the nickname step.
let pendingJoinAt = 0;
function openSignIn() {
  pendingJoinAt = Date.now();
  const m = document.getElementById("account-modal");
  if (m) {
    closeModal();
    m.hidden = false;
  }
}

// ------------------------------------------------------------ home card
let homeAnimated = false;
async function renderHomeCard() {
  const host = document.getElementById("home-lb");
  if (!host) return;
  try {
    ensure();
    const rows = (await fetchTop(HOME_N)).slice(0, HOME_N);
    const inTop = me && rows.some((r) => r.uid === me.uid);
    const idx = me ? rows.findIndex((r) => r.uid === me.uid) : -1;
    if (idx >= 0) noteRank(idx + 1);
    const hint = inTop ? hintFor(rows, idx) : "";
    const max = rows[0]?.rating || 1;
    host.innerHTML = `<div class="lb-card-head"><span class="lb-trophy">${TROPHY}</span><div class="lb-head-text"><h3>Puzzle leaderboard</h3><p class="lb-tag">Ranked by puzzle rating</p></div>
        <button type="button" class="lb-link" data-lb="open">See all</button></div>
      ${
        rows.length
          ? `<ol class="lb-list">${rows.map((r, i) => rowHtml(r, i, me && r.uid === me.uid, max)).join("")}</ol>`
          : `<p class="lb-empty">No one is on the board yet. Solve a puzzle to be the first!</p>`
      }
      ${inTop ? (hint ? `<p class="lb-hint">${hint}</p>` : "") : await myRankHtml(rows)}`;
    wireAvatars(host);
    if (!homeAnimated && rows.length) {
      homeAnimated = true;
      countUp(host);
    }
  } catch {
    host.innerHTML = "";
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
  fetchRank(mine.rating)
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
// While a signed-in player has no name yet, the name window cannot be dismissed.
const nameRequired = () => !!(me && !nick && !nickLoadFailed);
function closeModal(force = false) {
  if (!force && nameRequired() && modal?.querySelector(".lb-form")) return;
  modal?.remove();
  modal = null;
}

function ensureModal() {
  if (modal) return modal;
  modal = document.createElement("div");
  modal.className = "lb-overlay";
  modal.innerHTML = `<div class="lb-dialog" role="dialog" aria-modal="true" aria-label="Puzzle leaderboard">
    <button type="button" class="lb-x" aria-label="Close">×</button>
    <div class="lb-body"></div></div>`;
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
        ? `<p class="lb-end">That is the top ${MAX_LIST}. Keep solving to climb!</p>`
        : "";
  box.innerHTML = `${usePodium ? podiumHtml(rows) : ""}${list ? `<ol class="lb-list lb-rest">${list}</ol>` : ""}${more}`;
  wireAvatars(box);
  box.scrollTop = keep;
  if (animate) countUp(box);
}

async function openList() {
  const m = ensureModal();
  const body = m.querySelector(".lb-body");
  body.innerHTML = `<h2>Puzzle leaderboard</h2><p class="lb-sub">Ranked by puzzle rating</p><p class="lb-empty">Loading…</p>`;
  try {
    ensure();
    const rows = await fetchTop(MAX_LIST);
    if (!modal || modal.querySelector(".lb-form")) return; // a form is open: do not overwrite it
    dlg = { rows, shown: FIRST };
    const count =
      rows.length >= MAX_LIST
        ? `top ${MAX_LIST}`
        : `${rows.length} player${rows.length === 1 ? "" : "s"}`;
    body.innerHTML = `<h2>Puzzle leaderboard</h2><p class="lb-sub">Ranked by puzzle rating · ${count}</p>
      ${rows.length ? '<div class="lb-full"></div>' : `<p class="lb-empty">No one is on the board yet. Solve a puzzle to be the first!</p>`}
      <div class="lb-foot">${await myRankHtml(rows)}</div>`;
    if (rows.length) paintDialog(true);
  } catch {
    body.innerHTML = `<h2>Puzzle leaderboard</h2><p class="lb-empty">The leaderboard is unavailable right now. Try again later.</p>`;
  }
}

// Nickname step. Shown right after sign-in / sign-up, and again if someone presses Join without a name.
function showNickForm({ then = null, skippable = true } = {}) {
  const m = ensureModal();
  m.querySelector(".lb-body").innerHTML = `<h2>Choose your name</h2>
    <p class="lb-sub">This is the name other players see. It is unique, 3 to 16 letters, numbers or underscores. Your real name and e-mail stay private.</p>
    <form class="lb-form" novalidate>
      <label for="lb-name">Name</label>
      <input id="lb-name" maxlength="16" autocomplete="off" placeholder="e.g. Numan_TR" />
      <div class="lb-err" role="alert"></div>
      <div class="lb-actions">${skippable ? '<button type="button" class="lb-btn ghost" data-lb="skip">Not now</button>' : ""}
      <button type="submit" class="lb-btn">Save</button></div>
    </form>`;
  const xBtn = m.querySelector(".lb-x");
  if (xBtn) xBtn.style.display = skippable ? "" : "none";
  const form = m.querySelector(".lb-form");
  const input = form.querySelector("input");
  const err = form.querySelector(".lb-err");
  input.focus();
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    const btn = form.querySelector("[type=submit]");
    btn.disabled = true;
    try {
      await saveNick(input.value);
      if (then === "join") {
        await join();
        await openList();
      } else {
        closeModal(true);
        refreshAll();
      }
    } catch (ex) {
      err.textContent = ex.message;
      btn.disabled = false;
    }
  });
}

async function startJoin() {
  if (!me) return openSignIn();
  if (!nick) return showNickForm({ then: "join" });
  ensureModal().querySelector(".lb-body").innerHTML =
    `<p class="lb-empty">Joining…</p>`;
  try {
    await join();
    await openList();
  } catch (ex) {
    ensureModal().querySelector(".lb-body").innerHTML =
      `<h2>Puzzle leaderboard</h2><p class="lb-empty">${esc(ex.message)}</p>`;
  }
}

async function onClick(e) {
  const b = e.target.closest?.("[data-lb]");
  if (!b) return;
  const a = b.dataset.lb;
  if (a === "open") openList();
  else if (a === "more") {
    dlg.shown = Math.min(MAX_LIST, dlg.shown + PAGE);
    paintDialog();
  } else if (a === "signin") openSignIn();
  else if (a === "join") startJoin();
  else if (a === "skip") {
    try {
      sessionStorage.setItem("azurite-nick-asked", "1");
    } catch {}
    closeModal();
  } else if (a === "leave") {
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
  if (modal && !modal.querySelector(".lb-form")) openList();
}
export function refreshLeaderboard() {
  renderHomeCard();
  updatePuzzleBtn();
}

// ------------------------------------------------------------ name step of "Create account"
// Pressing "Create account" closes the sign-in window and opens the same "Choose your name" window.
// After a valid, free name the account is created with the e-mail and password already typed.
let awaitingSignup = false;
function initSignupName() {
  const btn = document.getElementById("account-signup");
  const email = document.getElementById("account-email");
  const pass = document.getElementById("account-password");
  if (!btn || !email || btn.dataset.lbNameStep) return;
  btn.dataset.lbNameStep = "1";
  const msg = document.getElementById("account-message");
  const say = (t, st = "error") => {
    if (msg) {
      msg.textContent = t;
      msg.dataset.state = st;
    }
  };
  const accountModal = () => document.getElementById("account-modal");
  const setPend = (v) => {
    try {
      sessionStorage.setItem(PEND_KEY, v);
    } catch {}
  };
  let bypass = false;

  function reopenAccount(text) {
    closeModal(true);
    const m = accountModal();
    if (m) m.hidden = false;
    if (text) say(text);
  }

  function showSignupName() {
    const m = ensureModal();
    const xBtn = m.querySelector(".lb-x");
    if (xBtn) xBtn.style.display = "none";
    m.querySelector(".lb-body").innerHTML = `<h2>Choose your name</h2>
      <p class="lb-sub">This is the name other players see. It is unique, 3 to 16 letters, numbers or underscores. Your real name and e-mail stay private.</p>
      <form class="lb-form" novalidate>
        <label for="lb-name">Name</label>
        <input id="lb-name" maxlength="16" autocomplete="off" placeholder="e.g. Numan_TR" />
        <div class="lb-err" role="alert"></div>
        <div class="lb-actions"><button type="button" class="lb-btn ghost" data-lb-back>Back</button>
        <button type="submit" class="lb-btn">Create account</button></div>
      </form>`;
    const form = m.querySelector(".lb-form");
    const input = form.querySelector("input");
    const err = form.querySelector(".lb-err");
    input.focus();
    form
      .querySelector("[data-lb-back]")
      .addEventListener("click", () => reopenAccount(""));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      err.textContent = "";
      const name = input.value.trim();
      if (!NAME_RE.test(name)) {
        err.textContent = "Use 3 to 16 letters, numbers or underscores.";
        return;
      }
      const sbtn = form.querySelector("[type=submit]");
      sbtn.disabled = true;
      try {
        ensure();
        const taken = await getDoc(doc(db, "usernames", name.toLowerCase()));
        if (taken.exists()) {
          err.textContent = "That name is taken. Try another one.";
          sbtn.disabled = false;
          return;
        }
      } catch {
        /* offline: the check is repeated after sign-up */
      }
      setPend(name);
      awaitingSignup = true;
      closeModal(true);
      bypass = true;
      btn.click(); // creates the account with the typed e-mail and password
    });
  }

  btn.addEventListener(
    "click",
    (e) => {
      if (bypass) {
        bypass = false;
        return;
      } // let the normal sign-up run
      e.stopImmediatePropagation();
      const em = email.value.trim();
      if (!em) {
        say("Enter your e-mail address.");
        email.focus();
        return;
      }
      if (!EMAIL_RE.test(em) || em.length > 254) {
        say(
          "That e-mail address does not look right. Example: name@example.com",
        );
        email.focus();
        return;
      }
      if (!pass?.value) {
        say("Enter a password.");
        pass?.focus();
        return;
      }
      if (pass.value.length < 6) {
        say("Password must be at least 6 characters.");
        return;
      }
      const m = accountModal();
      if (m) m.hidden = true;
      showSignupName();
    },
    true,
  );

  // If creating the account fails (e-mail already used, ...), go back to the sign-in window with the reason.
  try {
    onCloudChange((st) => {
      if (!awaitingSignup) return;
      if (st.state === "error") {
        awaitingSignup = false;
        try {
          sessionStorage.removeItem(PEND_KEY);
        } catch {}
        reopenAccount(st.message || "Could not create the account.");
      } else if (st.state === "synced" || st.state === "syncing") {
        awaitingSignup = false;
      }
    });
  } catch {}

  // Google: ask for the name right after sign-in (see onAuthStateChanged below).
}

// ------------------------------------------------------------ init
export function initLeaderboard(opts = {}) {
  if (opts.getRating) getRating = opts.getRating;
  if (opts.getSolved) getSolved = opts.getSolved;
  mountHome();
  mountPuzzleButton();
  initSignupName();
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
      await loadMine();
      await loadNick();
      if (mine) lbPush();
      refreshAll();
      if (!me) return;
      watchProfile();
      // keep the account's display name equal to the chosen name
      if (nick && me.displayName !== nick) {
        try {
          await updateProfile(me, { displayName: nick });
        } catch {}
      }
      applyNickToProfile();
      autoJoin();
      const joining = pendingJoinAt && Date.now() - pendingJoinAt < 10 * 60_000;
      pendingJoinAt = 0;
      if (!nick) {
        // 1) A name typed into the sign-up form (or before "Continue with Google") is saved automatically.
        let pend = null;
        try {
          pend = sessionStorage.getItem(PEND_KEY);
          sessionStorage.removeItem(PEND_KEY);
        } catch {}
        if (pend) {
          try {
            await saveNick(pend);
            refreshAll();
            if (joining) startJoin();
            return;
          } catch {
            /* taken in the meantime: ask again below */
          }
        }
        // 2) Otherwise ask (Google sign-in, or accounts made before names existed).
        //    Every account must choose a name: it cannot be skipped.
        if (!nickLoadFailed)
          showNickForm({ then: joining ? "join" : null, skippable: false });
      } else {
        try {
          sessionStorage.removeItem(PEND_KEY);
        } catch {}
        if (joining && !mine) startJoin();
      }
    });
  } catch (e) {
    console.warn("[leaderboard] init failed", e);
  }
}
