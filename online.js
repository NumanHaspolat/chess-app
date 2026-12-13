// Online play: two people, one link. Friendly games (no rating) with Lichess-style time controls.
//
// How it works
//  - Players sign in to a SECOND Firebase app ("online") anonymously, so this never touches the
//    normal account / cloud sync. A guest only needs a display name.
//  - One Firestore document per game: games/{id}. It holds the player names, the time control, the
//    move list (UCI strings), both clocks and the result. Both browsers listen to it live.
//  - The board is the normal Explorer board (all board features, premoves, arrows ...). main.js only
//    calls the small API returned by initOnline(); the legality of every move is checked by chess.js.
//  - Clocks: each player's browser measures its own thinking time and writes the remaining time with the move.
import { getNick, currentUser } from "./src/cloud.js";
import { ratingChipsHtml, mountStats, analysisSummary } from "./stats.js";
import { qrSvg } from "./src/qr.js";
import { initGames } from "./games.js";
import { initProfileView } from "./profile-view.js";
import { initFriends, refreshFriends } from "./friends.js";
import { initChat } from "./chat.js";
import { initReport } from "./report.js";
import { confetti, checkPeak } from "./celebrate.js";
import { initPublicProfile } from "./public-profile.js";
import { toast } from "./src/toast.js";
import {
  initializeApp,
  getApps,
  getApp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInAnonymously,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  orderBy,
  startAfter,
  onSnapshot,
  runTransaction,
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

const DRAW_COOLDOWN = 45000; // ms between two draw offers from the same player
const TAKEBACK_COOLDOWN = 30000;
const LAST_KEY = "chexel-online-last"; // not synced to the account on purpose
const NAME_KEY = "chexel-online-name";
const PREF_KEY = "chexel-online-prefs";

// Lichess-style presets: [minutes, increment seconds]
const PRESETS = [
  {
    group: "Bullet",
    list: [
      [1, 0],
      [2, 1],
    ],
  },
  {
    group: "Blitz",
    list: [
      [3, 0],
      [3, 2],
      [5, 0],
      [5, 3],
    ],
  },
  {
    group: "Rapid",
    list: [
      [10, 0],
      [10, 5],
      [15, 10],
    ],
  },
  {
    group: "Classic",
    list: [
      [30, 0],
      [30, 20],
    ],
  },
];

const MIN_LADDER = [1, 2, 3, 4, 5, 7, 10, 15, 20, 25, 30, 45, 60, 90, 120];
const INC_LADDER = [0, 1, 2, 3, 5, 7, 10, 15, 20, 30, 45, 60];
const nearest = (arr, v) =>
  arr.reduce((b, x, i) => (Math.abs(x - v) < Math.abs(arr[b] - v) ? i : b), 0);

let ctx = null;
let chatApi = null;
let db = null;
let auth = null;
let uid = null;
let authReady = null;
let panel = null;
let overlay = null;
let pageOpen = false;
let saved = null; // explorer board saved while the online page is open
let timer = null;

// S = everything about the game I am looking at
let S = freshState();
function freshState() {
  return {
    phase: "lobby", // lobby | join | waiting | playing | over
    id: null,
    doc: null,
    me: null, // "w" | "b" | null (spectator)
    moves: [],
    clk: { w: 0, b: 0 },
    turnStartAt: 0, // performance.now() when the side to move started thinking
    premoves: [],
    unsub: null,
    rmUnsub: null, // watching the rematch game I created until the opponent joins it
    claimTimer: null,
    shownResult: false,
    pending: null, // join info loaded from a link
    searchStart: 0, // Date.now() when a quick-match search began
    hb: null, // heartbeat interval keeping my open seek alive
    switching: false, // joining another seeker's game (tie-break)
    lastOfferAt: 0,
    applying: false, // writing my new rating
    ratingErr: false,
    histSaved: false, // the finished game was copied to my history
  };
}

const $ = (id) => document.getElementById(id);
// attributes that make a player clickable (opens the profile sheet). Guests have no profile.
const profAttr = (p) =>
  p && p.uid && !p.guest
    ? ` data-profile="${String(p.uid).replace(/[^A-Za-z0-9_-]/g, "")}" data-pname="${String(p.name || "").replace(/[<>"&']/g, "")}"`
    : "";
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const readJson = (k, d) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? d;
  } catch {
    return d;
  }
};
const writeStr = (k, v) => {
  try {
    localStorage.setItem(k, v);
  } catch {}
};

// ------------------------------------------------------------------ firebase
// A signed-in player uses the site's own Firebase login (so the rating belongs to the real account);
// a guest gets an anonymous login on a separate app.
let idMode = null; // identity in use
let idWant = null; // identity that was asked for (the account login may not be ready yet)
const realUser = () => {
  try {
    return currentUser() || null;
  } catch {
    return null;
  }
};
function ensure() {
  const want = realUser() ? "account" : "anon";
  if (db && idWant === want) return;
  if (db && S.id && S.phase !== "lobby") return; // never swap identity in the middle of a game
  if (db) {
    watchOpen(false);
    MYR = freshRatings(false);
  }
  let app =
    want === "account" ? getApps().find((a) => a.name === "[DEFAULT]") : null;
  idWant = want;
  idMode = app ? "account" : "anon";
  if (!app)
    app =
      getApps().find((a) => a.name === "online") ||
      initializeApp(firebaseConfig, "online");
  db = getFirestore(app);
  auth = getAuth(app);
  uid = null;
  const a = auth;
  authReady = new Promise((resolve, reject) => {
    onAuthStateChanged(a, (u) => {
      if (u && a === auth) {
        uid = u.uid;
        resolve(u);
      }
    });
    if (!a.currentUser && idMode === "anon") signInAnonymously(a).catch(reject);
  });
}
async function ready() {
  ensure();
  await authReady;
  return uid;
}
const gameRef = (id) => doc(db, "games", id);

function newId() {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789"; // no look-alike characters
  const buf = new Uint8Array(8);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => abc[b % abc.length]).join("");
}

// ------------------------------------------------------------------ names & time control helpers
// profile picture of a signed-in player (Google photo); guests get a coloured initial instead
function myPhoto() {
  try {
    const u = currentUser();
    const p = u?.photoURL || "";
    return /^https:\/\//.test(p) && p.length <= 300 ? p : "";
  } catch {
    return "";
  }
}
const AV_COLORS = [
  "#e07a5f",
  "#3d8bfd",
  "#2ea87e",
  "#b86bd6",
  "#d9a441",
  "#e0597a",
  "#4bb3c4",
  "#7c8cf0",
];
function avatarHtml(p, cls = "") {
  const name = p?.name || "?";
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const initial = esc(p?.initial || [...name.trim()][0]?.toUpperCase() || "?");
  const bg = AV_COLORS[h % AV_COLORS.length];
  const img = /^https:\/\//.test(p?.photo || "")
    ? `<img src="${esc(p.photo)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()" />`
    : "";
  return `<span class="ol-av ${cls}" style="--av:${bg}"><b>${initial}</b>${img}</span>`;
}

function myName() {
  const u = realUser();
  if (!u) return { name: "", guest: true };
  let n = "";
  try {
    n = getNick() || "";
  } catch {}
  n =
    n || cleanName(u.displayName || (u.email || "").split("@")[0]) || "Player";
  return { name: n, guest: false };
}
function guestName() {
  let n = "";
  try {
    n = localStorage.getItem(NAME_KEY) || "";
  } catch {}
  if (!n) {
    n = `Guest${Math.floor(1000 + Math.random() * 9000)}`;
    writeStr(NAME_KEY, n);
  }
  return n;
}
function cleanName(s) {
  return String(s || "")
    .replace(/[\u0000-\u001f<>]/g, "")
    .trim()
    .slice(0, 16);
}
function tcLabel(tc) {
  if (!tc) return "";
  const m = tc.base / 60;
  const base = Number.isInteger(m) ? m : (tc.base / 60).toFixed(1);
  return `${base}+${tc.inc}`;
}
function tcCategory(tc) {
  const total = tc.base + tc.inc * 40;
  if (total < 180) return "Bullet";
  if (total < 480) return "Blitz";
  if (total < 1500) return "Rapid";
  return "Classic";
}
// internal id of a speed (used in Firestore paths, rules and CSS classes): "classical" stays for the long one
const catId = (tc) => {
  const c = tcCategory(tc).toLowerCase();
  return c === "classic" ? "classical" : c;
};
function fmtClock(ms) {
  ms = Math.max(0, ms);
  if (ms < 10000) {
    const t = Math.floor(ms / 100);
    return `0:${String(Math.floor(t / 10)).padStart(2, "0")}.${t % 10}`;
  }
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h
    ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
    : `${m}:${String(sec).padStart(2, "0")}`;
}
const colorName = (c) => (c === "w" ? "White" : "Black");
const other = (c) => (c === "w" ? "b" : "w");
const msOf = (t) => (t?.toMillis ? t.toMillis() : Number(t) || Date.now());
// Matchmaking key: same key = may be paired. A future rated mode just adds "rated" here (and a rating window).
const matchKey = (tc, rated = false) =>
  `${tc.base}+${tc.inc}|${rated ? "rated" : "casual"}`;
const SEEK_FRESH = 150000; // a seek older than this is treated as gone
const SEEK_BEAT = 30000;
const linkFor = (id) => `${location.origin}${location.pathname}#online/${id}`;

// ------------------------------------------------------------------ board helpers
function uciOf(m) {
  return m.from + m.to + (m.promotion || "");
}
function rebuildBoard() {
  const g = ctx.game;
  g.reset();
  for (const u of S.moves) {
    try {
      g.move({
        from: u.slice(0, 2),
        to: u.slice(2, 4),
        promotion: u[4] || undefined,
      });
    } catch {
      break;
    }
  }
  ctx.setOrientation(S.me || "w");
  ctx.resetView();
  ctx.update(false);
}
function resultOf(g) {
  if (g.isCheckmate())
    return { result: g.turn() === "w" ? "0-1" : "1-0", reason: "checkmate" };
  if (g.isStalemate()) return { result: "1/2-1/2", reason: "stalemate" };
  if (g.isInsufficientMaterial())
    return { result: "1/2-1/2", reason: "insufficient" };
  if (g.isThreefoldRepetition())
    return { result: "1/2-1/2", reason: "repetition" };
  if (g.isDraw()) return { result: "1/2-1/2", reason: "fifty" };
  return null;
}

// ------------------------------------------------------------------ public API for main.js
function onPage() {
  return pageOpen;
}
function canMove() {
  return (
    pageOpen &&
    S.phase === "playing" &&
    !!S.me &&
    S.doc?.status === "active" &&
    ctx.game.turn() === S.me &&
    !ctx.game.isGameOver()
  );
}
function premoveCtx() {
  if (!pageOpen || S.phase !== "playing" || !S.me || S.doc?.status !== "active")
    return null;
  if (ctx.game.turn() === S.me) return null;
  return { list: S.premoves, color: S.me };
}
function premoveRaw() {
  return pageOpen && S.phase === "playing" ? S.premoves : null;
}

// Called by main.js after the LOCAL player made a move on the board.
function afterMove(move) {
  if (!pageOpen || S.phase !== "playing" || !S.me || !move) return;
  const g = ctx.game;
  const mover = move.color;
  const uci = uciOf(move);
  const now = performance.now();
  const inc = (S.doc.tc?.inc || 0) * 1000;
  const myMovesBefore = S.moves.filter(
    (_, i) => i % 2 === (mover === "w" ? 0 : 1),
  ).length;
  let rem = S.clk[mover] - (now - S.turnStartAt);
  rem = Math.max(0, rem);
  if (myMovesBefore >= 1) rem += inc; // no increment on a side's first move
  S.clk = { ...S.clk, [mover]: Math.round(rem) };
  S.moves = [...S.moves, uci];
  S.turnStartAt = now;

  const ct = (S.doc.ct || []).slice(0, S.moves.length - 1);
  while (ct.length < S.moves.length - 1) ct.push(null);
  ct.push(S.clk[mover]); // my remaining time (ms) after this move

  const patch = {
    moves: S.moves,
    clk: S.clk,
    lastAt: serverTimestamp(),
    drawOffer: null,
    tbOffer: null,
    ct,
  };
  const res = resultOf(g);
  if (res)
    Object.assign(patch, {
      status: "over",
      result: res.result,
      reason: res.reason,
    });
  write(patch);
  paintStatus();
}

// strips: add the player names and the clocks around the board
// before a game exists the cards still show: "you" at the bottom, "opponent" on top, and the chosen time on both clocks
function previewPlayers() {
  const me = myName();
  const nm = me.guest ? cleanName($("ol-name")?.value) || guestName() : me.name;
  return {
    me: { name: nm, guest: me.guest, photo: myPhoto(), ...myR(prefs()) },
    opp: {
      name: "Opponent",
      guest: false,
      photo: "",
      ghost: true,
      initial: "?",
    },
  };
}
function paintPreview() {
  const info = $("ol-rated-info");
  if (info) info.innerHTML = ratedInfo(prefs());
  const rt = document.querySelector("#play [data-you-rt]");
  if (rt && !myName().guest)
    rt.textContent = ratingTag({ ...myR(prefs()), guest: false });
  const t = fmtClock(prefs().base * 1000);
  document.querySelectorAll("#play .ol-clock.pre").forEach((el) => {
    if (el.textContent !== t) el.textContent = t;
  });
}
function decoratePreview(topEl, bottomEl, topColor, bottomColor) {
  const { me, opp } = previewPlayers();
  const add = (el, p, color, you) => {
    if (!el) return;
    const wrap = document.createElement("span");
    wrap.className = "ol-who";
    wrap.innerHTML = `${avatarHtml(p, p.ghost ? "ghost" : "")}<span class="strip-name ol-name"><b${you ? " data-you-name" : ""}>${esc(p.name)}</b><small>${you ? `${p.guest ? '<em class="ol-guest">guest</em> ' : ""}<em class="ol-rt" data-you-rt>${esc(ratingTag(p))}</em>` : "Waiting for a game"}</small></span>`;
    el.prepend(wrap);
    const clock = document.createElement("span");
    clock.className = "ol-clock pre";
    clock.dataset.olClock = color;
    el.appendChild(clock);
  };
  add(topEl, opp, topColor, false);
  add(bottomEl, me, bottomColor, true);
  paintPreview();
}

function decorateStrips(topEl, bottomEl, topColor, bottomColor) {
  if (!pageOpen) return;
  if (!S.doc) return decoratePreview(topEl, bottomEl, topColor, bottomColor);
  const add = (el, color) => {
    if (!el) return;
    const p = S.doc.players?.[color];
    const wrap = document.createElement("span");
    wrap.className = "ol-who";
    if (profAttr(p)) {
      wrap.classList.add("pf-link");
      wrap.dataset.profile = p.uid;
      wrap.dataset.pname = p.name || "";
    }
    wrap.innerHTML = `${avatarHtml(p)}<span class="strip-name ol-name"><b>${esc(p?.name || "Waiting…")}</b><small>${p?.guest ? '<em class="ol-guest">guest</em> ' : ""}<em class="ol-rt"${rtAttr(p)}>${esc(ratingTag(shownRating(p)))}</em></small></span>`;
    el.prepend(wrap);
    const clock = document.createElement("span");
    clock.className = "ol-clock";
    clock.dataset.olClock = color;
    clock.textContent = fmtClock(liveClock(color));
    el.appendChild(clock);
  };
  add(topEl, topColor);
  add(bottomEl, bottomColor);
  tick();
}

// ------------------------------------------------------------------ writing
async function write(patch) {
  if (!S.id) return;
  try {
    await ready();
    await updateDoc(gameRef(S.id), patch);
  } catch (e) {
    console.warn("[online] write failed", e?.code || e);
    toast({
      title: "Connection problem",
      text: "Your last action may not have reached your opponent.",
      kind: "info",
    });
  }
}

// ------------------------------------------------------------------ clocks
function sideToMove() {
  return S.moves.length % 2 === 0 ? "w" : "b";
}
function liveClock(color) {
  if (!S.doc) return 0;
  if (S.doc.status !== "active") return S.clk[color];
  if (color !== sideToMove()) return S.clk[color];
  return S.clk[color] - (performance.now() - S.turnStartAt);
}
function drawWait() {
  return S.lastOfferAt
    ? Math.max(0, DRAW_COOLDOWN - (Date.now() - S.lastOfferAt))
    : 0;
}

function tbState() {
  const d = S.doc;
  const mine = !!d?.tbOffer && d.tbOffer.by === uid;
  const myN = S.moves.filter((_, i) => i % 2 === (S.me === "w" ? 0 : 1)).length;
  const wait = S.lastTbAt
    ? Math.max(0, TAKEBACK_COOLDOWN - (Date.now() - S.lastTbAt))
    : 0;
  const label = mine
    ? "Take back requested"
    : wait > 0
      ? `Take back (${Math.ceil(wait / 1000)}s)`
      : "Take back";
  return { mine, wait, off: mine || myN < 1 || wait > 0, label };
}

function tick() {
  if (!S.doc) return;
  const st = $("ol-search-t");
  if (st && S.searchStart) {
    const sec = Math.floor((Date.now() - S.searchStart) / 1000);
    st.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  }
  document.querySelectorAll("[data-ol-clock]").forEach((el) => {
    const c = el.dataset.olClock;
    const v = liveClock(c);
    el.textContent = fmtClock(v);
    el.classList.toggle("low", v < 20000 && S.doc.status === "active");
    el.classList.toggle(
      "running",
      S.doc.status === "active" && sideToMove() === c,
    );
  });
  const db_ = panel?.querySelector('[data-ol="draw"]');
  if (db_ && S.doc.drawOffer !== S.me) {
    const w = drawWait();
    const label = w > 0 ? `Offer draw (${Math.ceil(w / 1000)}s)` : "Offer draw";
    db_.disabled = w > 0;
    if (db_.dataset.src !== label) {
      db_.dataset.src = label;
      db_.textContent = label;
    }
  }
  const tb_ = panel?.querySelector('[data-ol="takeback"]');
  if (tb_) {
    const t = tbState();
    tb_.disabled = t.off;
    if (tb_.dataset.src !== t.label) {
      tb_.dataset.src = t.label;
      tb_.textContent = t.label;
    }
  }
  if (S.doc.status === "active" && S.moves.length >= 0) {
    const stm = sideToMove();
    if (liveClock(stm) <= 0 && !S.claimTimer && S.me) {
      const mine = S.me === stm;
      S.claimTimer = setTimeout(
        () => {
          S.claimTimer = null;
          if (S.doc?.status !== "active" || liveClock(sideToMove()) > 0) return;
          const loser = sideToMove();
          write({
            status: "over",
            result: loser === "w" ? "0-1" : "1-0",
            reason: "timeout",
            drawOffer: null,
          });
        },
        mine ? 0 : 1500,
      );
    }
  }
}
function startTimer() {
  clearInterval(timer);
  timer = setInterval(tick, 100);
}
function stopTimer() {
  clearInterval(timer);
  timer = null;
}

// ------------------------------------------------------------------ snapshot handling
function onSnap(snap) {
  if (!snap.exists()) {
    toast({
      title: "Game not found",
      text: "This invite link is not valid any more.",
      kind: "info",
    });
    resetToLobby();
    return;
  }
  const d = snap.data();
  const prev = S.doc;
  const prevLen = S.moves.length;
  S.doc = d;
  const moves = Array.isArray(d.moves) ? d.moves : [];
  if (prev?.tbOffer?.by === uid && !d.tbOffer && moves.length === prevLen)
    toast({ title: "Take back declined", text: "", kind: "info" });
  if (moves.length < prevLen) S.premoves = [];

  // who am I?
  S.me =
    d.players?.w?.uid === uid ? "w" : d.players?.b?.uid === uid ? "b" : null;

  // phase
  let phase = S.phase;
  if (d.status === "waiting") phase = S.me ? "waiting" : "join";
  else if (d.status === "active") phase = "playing";
  else phase = "over";
  const phaseChanged = phase !== S.phase;
  S.phase = phase;

  // quick-match: keep my seek alive while I wait, remove it once the game started or ended
  if (phase === "waiting" && d.seek && d.host === uid) {
    if (!S.searchStart) S.searchStart = Date.now();
    startBeat();
  } else if (S.hb || (d.seek && d.host === uid && prev?.status === "waiting")) {
    stopBeat();
    dropSeek(S.id);
  }

  // clocks: new data from the server
  const clkChanged =
    !prev ||
    moves.length !== prevLen ||
    phaseChanged ||
    d.status !== prev.status;
  if (d.clk) {
    if (clkChanged || !S.turnStartAt) {
      S.clk = { w: d.clk.w, b: d.clk.b };
      let elapsed = 0;
      if (!prev && d.status === "active" && d.lastAt?.toMillis) {
        // first look at a running game (reload / spectator): subtract the time that already passed
        elapsed = Math.max(0, Date.now() - d.lastAt.toMillis());
        elapsed = Math.min(elapsed, S.clk[moves.length % 2 === 0 ? "w" : "b"]);
      }
      S.turnStartAt = performance.now() - elapsed;
    }
  }

  // moves
  if (pageOpen) {
    const g = ctx.game;
    const have = g.history().length;
    if (
      moves.length > have &&
      have === S.moves.length &&
      moves.slice(0, have).every((m, i) => m === S.moves[i])
    ) {
      // append the new move(s) one by one so the board animates and plays its sound
      for (let i = have; i < moves.length; i++) {
        const u = moves[i];
        const ok = g
          .moves({ verbose: true })
          .some((m) => m.from === u.slice(0, 2) && m.to === u.slice(2, 4));
        if (!ok) {
          S.moves = moves;
          rebuildBoard();
          break;
        }
        ctx.playRemote(u.slice(0, 2), u.slice(2, 4), u[4] || "q");
      }
      S.moves = moves.slice();
      S.premoves.length && ctx.runPremove(S.premoves);
    } else if (moves.length !== have || moves.join() !== S.moves.join()) {
      S.moves = moves.slice();
      rebuildBoard();
    } else {
      S.moves = moves.slice();
    }
  } else {
    S.moves = moves.slice();
  }

  if (S.me) writeStr(LAST_KEY, S.id);
  if (S.me && !resumeUnsub) watchResume();

  if (pageOpen) {
    if (!prev || (phaseChanged && phase === "playing")) {
      S.premoves = [];
      rebuildBoard();
    }
    if (phase === "playing" && (phaseChanged || !prev)) startTimer();
    if (phase === "waiting" && d.seek && !timer) startTimer();
    if (phase === "over" && !S.shownResult) {
      S.shownResult = true;
      S.premoves = [];
      showResult();
    }
    // refresh names in the strips only when they changed: a full re-render here would cancel the move animation
    const nk = `${d.players?.w?.name}|${d.players?.b?.name}|${d.status}`;
    if (d.status === "active" && nk !== S.namesKey) {
      S.namesKey = nk;
      ctx.update(false);
    }
    renderPanel();
    paintStatus();
    if (phase === "over") {
      applyRating();
      paintRating();
      animateRatings();
      paintRematch();
      // the opponent asks for a rematch: bring the pop-up back, so nobody has to scroll
      if (
        S.me &&
        d.rematch &&
        d.rematch.by !== S.me &&
        !prev?.rematch &&
        overlay
      )
        overlay.hidden = false;
    }
    // phones and tablets stack the page: take the player to the join card, then to the board
    if (phaseChanged && matchMedia("(max-width: 1050px)").matches) {
      if (phase === "join")
        setTimeout(
          () => panel.scrollIntoView({ behavior: "smooth", block: "start" }),
          250,
        );
      else if (phase === "playing" && S.me)
        setTimeout(() => {
          const el = document.querySelector("#play .board-wrap");
          if (el) {
            el.style.scrollMarginTop = "64px";
            el.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        }, 250);
    }
  }
  if (d.status === "over") {
    saveHistory(d);
    stopTimerSoon();
  }
}
function stopTimerSoon() {
  // keep the displayed clocks, stop counting
  tick();
}

// ------------------------------------------------------------------ status line under the board
function paintStatus() {
  if (!pageOpen || !ctx.statusEl) return;
  if (S.phase === "lobby") {
    ctx.statusEl.textContent = "Create a game and send the link to a friend.";
    return;
  }
  if (S.phase === "waiting") {
    ctx.statusEl.textContent = "Waiting for your opponent…";
    return;
  }
  if (S.phase === "join") {
    ctx.statusEl.textContent = "You were invited to a game.";
    return;
  }
  if (S.phase === "over") {
    ctx.statusEl.textContent = resultText();
    return;
  }
  if (ctx.getViewPly() !== null) return; // main.js shows "Viewing move ..."
  const g = ctx.game;
  const turn = g.turn();
  if (!S.me) ctx.statusEl.textContent = `${colorName(turn)} to move`;
  else
    ctx.statusEl.textContent = turn === S.me ? "Your move" : "Opponent's move…";
}

// ------------------------------------------------------------------ result
function resultText() {
  const d = S.doc;
  if (!d) return "";
  const r = d.result;
  const reason = d.reason;
  if (reason === "aborted") return "Game aborted.";
  if (reason === "cancelled") return "Game cancelled.";
  const winner = r === "1-0" ? "w" : r === "0-1" ? "b" : null;
  const wname = d.players?.[winner]?.name;
  const how =
    reason === "checkmate"
      ? "Checkmate"
      : reason === "resign"
        ? `${colorName(other(winner))} resigned`
        : reason === "timeout"
          ? `${colorName(other(winner))} ran out of time`
          : reason === "agreed"
            ? "Draw agreed"
            : reason === "stalemate"
              ? "Draw by stalemate"
              : reason === "repetition"
                ? "Draw by repetition"
                : reason === "insufficient"
                  ? "Draw — insufficient material"
                  : reason === "fifty"
                    ? "Draw (50-move rule)"
                    : "Game over";
  if (!winner) return how + ".";
  return `${how} — ${wname ? esc2(wname) : colorName(winner)} wins.`;
}
const esc2 = (s) => String(s);

// ---- mini report: accuracy, brilliant and blunder counts of both players, shown under the result
const MINI_KEYS = [
  "brilliant",
  "great",
  "excellent",
  "best",
  "good",
  "inaccuracy",
  "mistake",
  "blunder",
];
function miniCol(label, s, mine) {
  const n = MINI_KEYS.reduce((a, k) => a + (s[k] || 0), 0) || 1;
  const pos = s.brilliant + s.great + s.excellent + s.best + s.good;
  const seg = (v, c) =>
    v
      ? `<i class="${c}" style="width:${((v / n) * 100).toFixed(1)}%"></i>`
      : "";
  const acc = s.accuracy == null ? "--" : `${s.accuracy.toFixed(1)}%`;
  return `<div class="ol-mini-col${mine ? " me" : ""}">
    <small class="ol-mini-name">${esc(label)}</small>
    <strong>${acc}</strong><span>accuracy</span>
    <div class="ol-mini-ratio">
      <span class="ol-mini-badge" title="Brilliant moves"><img src="./assets/badges/brilliant.png" alt="Brilliant" /><b class="bril">${s.brilliant}</b></span>
      <em class="ol-mini-sep">-</em>
      <span class="ol-mini-badge" title="Blunders"><img src="./assets/badges/blunder.png" alt="Blunder" /><b class="blun">${s.blunder}</b></span>
    </div>
    <span class="ol-mini-cap">move quality</span>
    <div class="ol-mini-bar" title="Good moves ${pos} · Inaccuracies ${s.inaccuracy} · Mistakes ${s.mistake} · Blunders ${s.blunder}">${seg(pos, "g")}${seg(s.inaccuracy, "y")}${seg(s.mistake, "o")}${seg(s.blunder, "r")}</div>
  </div>`;
}
const MINI_FAIL = `<div class="ol-mini-load">Could not check this game. <button type="button" class="fr-link" data-ol-retry>Try again</button></div>`;
async function miniReport() {
  const box = overlay?.querySelector(".ol-mini");
  const d = S.doc;
  if (!box) return;
  const id = S.id;
  if (
    !d ||
    d.status !== "over" ||
    !ctx.review ||
    (d.moves?.length || 0) < 6 ||
    d.reason === "aborted" ||
    d.reason === "cancelled"
  ) {
    box.hidden = true;
    return;
  }
  if (box.dataset.id === id) return;
  box.dataset.id = id;
  box.hidden = false;
  box.innerHTML = `<div class="ol-mini-load"><i></i> Checking the game…</div>`;
  try {
    const ch = new ctx.Chess();
    const san = [];
    for (const u of d.moves.slice(0, 400)) {
      const m = ch.move({
        from: u.slice(0, 2),
        to: u.slice(2, 4),
        promotion: u[4],
      });
      if (!m) break;
      san.push(m.san);
    }
    const r = await ctx.review(san);
    if (S.id !== id || !overlay?.contains(box)) {
      console.warn("[mini report] result ignored", {
        sameGame: S.id === id,
        boxInDom: !!overlay?.contains(box),
      });
      return;
    }
    if (!r) {
      console.warn(
        "[mini report] review returned nothing (cancelled or engine failed)",
      );
      box.dataset.id = "";
      box.innerHTML = MINI_FAIL;
      return;
    }
    const nm = (c) => d.players?.[c]?.name || (c === "w" ? "White" : "Black");
    const order = S.me ? [S.me, other(S.me)] : ["w", "b"];
    box.innerHTML = `<div class="ol-mini-cols">${order
      .map((c) =>
        miniCol(
          S.me ? (c === S.me ? "You" : nm(c)) : nm(c),
          r.summary[c],
          S.me === c,
        ),
      )
      .join("")}</div>
      <div class="ol-mini-legend">
        <span><i class="g"></i>Good</span><span><i class="y"></i>Inaccuracy</span><span><i class="o"></i>Mistake</span><span><i class="r"></i>Blunder</span>
      </div>`;
  } catch (e) {
    console.warn("[online] mini report failed", e);
    box.dataset.id = "";
    box.innerHTML = MINI_FAIL;
  }
}
document.addEventListener("click", (e) => {
  if (e.target.closest?.("[data-ol-retry]")) miniReport();
});

function showResult() {
  const d = S.doc;
  if (!d || !overlay) return;
  if (d.reason === "aborted" || d.reason === "cancelled") return;
  const winner = d.result === "1-0" ? "w" : d.result === "0-1" ? "b" : null;
  let outcome = "d";
  if (S.me && winner) outcome = winner === S.me ? "w" : "l";
  const title = !winner
    ? "Draw"
    : !S.me
      ? `${colorName(winner)} wins`
      : outcome === "w"
        ? "You win!"
        : "You lost";
  overlay.querySelector(".ol-r-title").textContent = title;
  overlay.querySelector(".ol-r-text").textContent = resultText();
  const card = overlay.querySelector(".bot-result-card");
  card.className = `drill-complete-card bot-result-card ${outcome === "w" ? "win" : outcome === "l" ? "loss" : "draw"}`;
  const icon = overlay.querySelector(".ol-r-icon");
  icon.innerHTML = "";
  const kings = !winner ? ["w", "b"] : [winner];
  for (const c of kings) icon.appendChild(ctx.createPieceEl(c, "k"));
  overlay.querySelector('[data-ol="rematch"]').hidden = !S.me;
  paintRematch();
  paintRating();
  setTimeout(() => {
    if (S.phase === "over" && pageOpen) overlay.hidden = false;
    if (outcome === "w" && S.confettiId !== S.id) {
      S.confettiId = S.id;
      confetti({ count: 110 });
    }
  }, 700);
  miniReport();
}

// ------------------------------------------------------------------ rating
// Every account starts at 1500 and is "provisional" (shown as 1500?) for its first 5 rated games.
// The swing of a game between equal players shrinks with every game played: 200, 140, 80, 50, 30, 15, then 10.
// Against a stronger opponent the winner gets more and the loser loses less (and the other way round).
const SWING = [200, 140, 80, 50, 30, 15, 10];
const PLACEMENT = 5;
const R_FLOOR = 100;
// one rating per speed: bullet, blitz, rapid, classical
const CATS = ["bullet", "blitz", "rapid", "classical"];
const freshRatings = (loaded) => ({
  loaded,
  ...Object.fromEntries(CATS.map((c) => [c, { rating: 1500, games: 0 }])),
});
let MYR = freshRatings(false);
const catOf = (tc) => catId(tc);
const myR = (tc) => MYR[catOf(tc)];
const ratingRef = (id, cat) => doc(db, "ratings", id, "cats", cat);
// public board entry (only players with a settled rating): ratingBoard/{speed}/players/{uid}
const boardRef = (id, cat) => doc(db, "ratingBoard", cat, "players", id);
const RATING_GAP = 0.135;
function eloDelta(my, opp, score) {
  const games = my.games || 0;
  const base = SWING[Math.min(games, SWING.length - 1)]; // 200, 140, 80, 50, 30, 15, then 10
  const diff = (opp.rating ?? 1500) - my.rating;
  const s = Math.max(-0.5, Math.min(0.5, (diff / 100) * RATING_GAP));
  // a draw against a stronger / weaker player counts a bit more once the rating is settled
  const drawK = games < PLACEMENT ? 1 : 1.5;
  return Math.round(
    score === 1
      ? base * (1 + s)
      : score === 0
        ? -base * (1 - s)
        : base * s * drawK,
  );
}
// text next to a name: guests and players still in placement show "1500?"
function ratingTag(p) {
  if (!p || p.guest) return "1500?";
  const r = p.rating ?? 1500;
  return (p.games ?? 0) < PLACEMENT ? `${r}?` : String(r);
}
// rating shown next to a name: after a rated game it is the new rating (the animation below counts up to it)
function shownRating(p) {
  const a = S.doc?.status === "over" && p?.uid ? S.doc.applied?.[p.uid] : null;
  return a ? { ...p, rating: a.r, games: (p.games ?? 0) + 1 } : p;
}
const rtAttr = (p) => (p?.uid ? ` data-rt-uid="${esc(p.uid)}"` : "");
// finished rated game: the rating next to each name counts to the new value and shows +/- for a moment
const RT_SEEN = new Set();
function animateRatings() {
  const d = S.doc;
  if (!d || d.status !== "over") return;
  for (const c of ["w", "b"]) {
    const p = d.players?.[c];
    const a = p?.uid && !p.guest ? d.applied?.[p.uid] : null;
    if (!a) continue;
    const key = `${S.id}:${p.uid}`;
    if (RT_SEEN.has(key)) continue;
    RT_SEEN.add(key);
    playRt(p, a);
  }
}
function playRt(p, a) {
  const from = a.r - a.d;
  const q = (p.games ?? 0) + 1 < PLACEMENT ? "?" : "";
  document
    .querySelectorAll(`#play [data-rt-uid="${CSS.escape(p.uid)}"]`)
    .forEach((el) => {
      const t0 = performance.now();
      const step = (t) => {
        const k = Math.min(1, (t - t0) / 900);
        const e = 1 - Math.pow(1 - k, 3);
        el.textContent = `${Math.round(from + (a.r - from) * e)}${q}`;
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      const chip = document.createElement("em");
      chip.textContent = `${a.d >= 0 ? "+" : "−"}${Math.abs(a.d)}`;
      chip.style.cssText = `font-style:normal;font-weight:700;margin-left:6px;display:inline-block;color:${a.d >= 0 ? "#7fe09a" : "#ff8a80"}`;
      el.after(chip);
      chip.animate(
        [
          { opacity: 0, transform: "translateY(6px)" },
          { opacity: 1, transform: "translateY(0)", offset: 0.15 },
          { opacity: 1, transform: "translateY(0)", offset: 0.75 },
          { opacity: 0, transform: "translateY(-6px)" },
        ],
        { duration: 2600, easing: "ease-out" },
      ).onfinish = () => chip.remove();
    });
}
const gameMode = (d) =>
  d?.rated && !d.players?.w?.guest && !d.players?.b?.guest ? "Rated" : "Casual";
// a game counts for the rating only if it is rated, both players have accounts and both moved
function isRatedGame(d) {
  return !!(
    d &&
    d.rated === true &&
    d.players?.w &&
    d.players?.b &&
    !d.players.w.guest &&
    !d.players.b.guest &&
    (d.moves?.length || 0) >= 2 &&
    d.status === "over" &&
    d.reason !== "aborted" &&
    d.reason !== "cancelled"
  );
}
async function loadMyRating(force = false) {
  if (myName().guest) {
    MYR = freshRatings(true);
    return MYR;
  }
  if (MYR.loaded && !force) return MYR;
  try {
    await ready();
    const snap = await getDocs(collection(db, "ratings", uid, "cats"));
    const next = freshRatings(true);
    snap.forEach((d) => {
      if (CATS.includes(d.id))
        next[d.id] = { rating: d.data().rating, games: d.data().games || 0 };
    });
    MYR = next;
  } catch (e) {
    console.warn("[online] could not load the rating", e?.code || e);
  }
  return MYR;
}
// the entry written into the game for me
async function myEntry({ name, guest }, tc) {
  if (!guest) await loadMyRating();
  const r = myR(tc);
  return {
    uid,
    name,
    guest,
    rating: guest ? null : r.rating,
    games: guest ? null : r.games,
    photo: myPhoto(),
  };
}
// after a rated game: write my new rating and mark the game as applied, in one transaction
async function applyRating() {
  const d = S.doc;
  if (!S.me || !isRatedGame(d) || d.applied?.[uid] || S.applying) return;
  S.applying = true;
  const id = S.id;
  const me = S.me;
  let gained = null;
  try {
    await ready();
    await runTransaction(db, async (tx) => {
      const gs = await tx.get(gameRef(id));
      const g = gs.data();
      if (!g || g.applied?.[uid] || !isRatedGame(g)) return;
      const cat = catOf(g.tc);
      const rs = await tx.get(ratingRef(uid, cat));
      const cur = rs.exists()
        ? { rating: rs.data().rating, games: rs.data().games || 0 }
        : { rating: 1500, games: 0 };
      const opp = g.players[other(me)];
      const score =
        g.result === "1/2-1/2"
          ? 0.5
          : (g.result === "1-0") === (me === "w")
            ? 1
            : 0;
      let next =
        cur.rating + eloDelta(cur, { rating: opp.rating ?? 1500 }, score);
      next = Math.max(R_FLOOR, next);
      const delta = next - cur.rating;
      gained = { cat, rating: next, games: cur.games + 1 };
      const nm = g.players[me].name;
      tx.set(ratingRef(uid, cat), {
        rating: next,
        games: cur.games + 1,
        lastGame: id,
        name: nm,
        t: serverTimestamp(),
      });
      if (cur.games + 1 >= PLACEMENT)
        tx.set(boardRef(uid, cat), {
          name: nm,
          photo: myPhoto(),
          rating: next,
          games: cur.games + 1,
          t: serverTimestamp(),
        });
      tx.update(gameRef(id), { [`applied.${uid}`]: { d: delta, r: next } });
    });
    await loadMyRating(true);
    if (
      gained &&
      gained.games >= PLACEMENT &&
      checkPeak(gained.cat, gained.rating)
    ) {
      S.peak = id;
      confetti({ count: 220, power: 1.15 });
      toast({
        title: "New peak!",
        text: `Your highest ${gained.cat === "classical" ? "Classic" : gained.cat} rating: ${gained.rating}`,
        kind: "info",
      });
    }
  } catch (e) {
    console.warn("[online] rating update failed", e?.code || e);
    S.ratingErr = true;
  } finally {
    S.applying = false;
    paintRating();
  }
}
// "+37 → 1537" for the finished game (or why there is no change)
function ratingLineText() {
  const d = S.doc;
  if (!d || d.status !== "over" || !S.me) return "";
  if (d.reason === "aborted" || d.reason === "cancelled") return "";
  const a = d.applied?.[uid];
  if (a)
    return `${a.d >= 0 ? "+" : "−"}${Math.abs(a.d)} → ${a.r}${S.peak === S.id && a.d > 0 ? " · New peak!" : ""}`;
  if (isRatedGame(d))
    return S.ratingErr ? "Rating could not be saved" : "Updating rating…";
  if (d.rated && (d.moves?.length || 0) < 2)
    return "Too short to count for the rating";
  if (d.rated && (d.players?.w?.guest || d.players?.b?.guest))
    return "A guest played: no rating change";
  return "Casual game: no rating change";
}
function paintRating() {
  const t = ratingLineText();
  const el = overlay?.querySelector(".ol-r-rating");
  if (el) {
    el.textContent = t;
    el.hidden = !t;
    el.className = `ol-r-rating${t.startsWith("+") ? " up" : t.startsWith("−") ? " down" : ""}`;
  }
  const pe = $("ol-rating-line");
  if (pe) {
    pe.textContent = t;
    pe.hidden = !t;
    pe.className = `ol-rating-line${t.startsWith("+") ? " up" : t.startsWith("−") ? " down" : ""}`;
  }
}

// ------------------------------------------------------------------ actions
async function createGame({
  name,
  guest,
  base,
  inc,
  color,
  seek = false,
  rated = false,
  series = null,
}) {
  await ready();
  const entry = await myEntry({ name, guest }, { base, inc });
  const id = newId();
  const me = color === "r" ? (Math.random() < 0.5 ? "w" : "b") : color;
  const ms = base * 1000;
  await setDoc(gameRef(id), {
    v: 2,
    mode: rated && !guest ? "rated" : "casual",
    rated: !!rated && !guest,
    seek,
    status: "waiting",
    host: uid,
    createdAt: serverTimestamp(),
    tc: { base, inc },
    players: { [me]: entry },
    moves: [],
    clk: { w: ms, b: ms },
    drawOffer: null,
    result: null,
    reason: null,
    rematch: null,
    series,
  });
  return id;
}

async function createInviteGame(o = {}) {
  const p = prefs();
  const nm = readName();
  const base = o.base ?? p.base;
  const inc = o.inc ?? p.inc;
  const color = o.color ?? p.color;
  const rated = (o.rated ?? wantRated()) && !nm.guest;
  const id = await createGame({ ...nm, base, inc, color, rated });
  history.replaceState(null, "", `#online/${id}`);
  ctx.showPage("online");
  listen(id);
  return { id, base, inc, rated };
}

async function joinGame(id, { name, guest }) {
  await ready();
  if (!guest) await loadMyRating();
  await runTransaction(db, async (tx) => {
    const s = await tx.get(gameRef(id));
    if (!s.exists()) throw new Error("Game not found.");
    const d = s.data();
    if (d.status !== "waiting")
      throw new Error("This game has already started.");
    const free = d.players?.w ? "b" : "w";
    if (d.players?.[free]) throw new Error("This game is full.");
    if (d.players?.[other(free)]?.uid === uid)
      throw new Error("You cannot join your own game.");
    tx.update(gameRef(id), {
      [`players.${free}`]: {
        uid,
        name,
        guest,
        rating: guest ? null : myR(d.tc).rating,
        games: guest ? null : myR(d.tc).games,
        photo: myPhoto(),
      },
      status: "active",
      startedAt: serverTimestamp(),
      lastAt: serverTimestamp(),
    });
  });
}

// ------------------------------------------------------------------ matchmaking (open seeks)
// A "seek" is a public note "I wait in game X with this time control": seeks/{gameId}.
// Quick match = look for a fresh seek with the same key and join its game; if there is none, publish my own.
// No server code is needed: joining is the same transaction as joining by link, so a rating or a
// Cloud-Function matcher can replace this later without touching the game itself.
let OPEN = []; // fresh seeks of other players
let OPEN_ERR = ""; // why the list cannot load (usually: Firestore rules not published)
let openUnsub = null;
const seekRef = (id) => doc(db, "seeks", id);
const seekFresh = (s) => Date.now() - msOf(s.createdAt) < SEEK_FRESH;

const wantRated = () => !myName().guest && prefs().rated !== false;

async function publishSeek(id, { name, guest, base, inc, rated = false }) {
  await setDoc(seekRef(id), {
    gameId: id,
    uid,
    name,
    guest,
    tc: { base, inc },
    tcKey: matchKey({ base, inc }, rated),
    rated: !!rated,
    rating: guest ? null : myR({ base, inc }).rating,
    games: guest ? null : myR({ base, inc }).games,
    createdAt: serverTimestamp(),
  });
}
async function dropSeek(id) {
  if (!id || !db) return;
  try {
    await deleteDoc(seekRef(id));
  } catch {}
}
function stopBeat() {
  clearInterval(S.hb);
  S.hb = null;
}
function startBeat() {
  if (S.hb || !S.id) return;
  const id = S.id;
  S.hb = setInterval(() => {
    updateDoc(seekRef(id), { createdAt: serverTimestamp() }).catch(() => {});
  }, SEEK_BEAT);
}

async function quickMatch(nm) {
  const p = prefs();
  const { base, inc } = p;
  await ready();
  const rated = wantRated();
  if (rated) await loadMyRating();
  const key = matchKey({ base, inc }, rated);
  let list = [];
  try {
    const snap = await getDocs(
      query(collection(db, "seeks"), where("tcKey", "==", key), limit(15)),
    );
    snap.forEach((d) => list.push(d.data()));
  } catch (e) {
    console.warn("[online] seek query failed", e?.code || e);
  }
  list = list.filter((x) => x.uid !== uid && seekFresh(x));
  // rated: closest rating first (then the longest waiting); casual: the longest waiting
  list.sort(
    (a, b) =>
      (rated
        ? Math.abs((a.rating ?? 1500) - myR({ base, inc }).rating) -
          Math.abs((b.rating ?? 1500) - myR({ base, inc }).rating)
        : 0) || msOf(a.createdAt) - msOf(b.createdAt),
  );
  for (const c of list) {
    try {
      await joinGame(c.gameId, nm);
      history.replaceState(null, "", `#online/${c.gameId}`);
      listen(c.gameId);
      return;
    } catch {
      /* taken meanwhile: try the next one */
    }
  }
  const id = await createGame({
    ...nm,
    base,
    inc,
    color: "r",
    seek: true,
    rated,
  });
  try {
    await publishSeek(id, { ...nm, base, inc, rated });
  } catch (e) {
    console.warn("[online] could not publish the seek", e?.code || e);
    toast({
      title: "Others cannot see your search",
      text: "Publish the new Firestore rules (seeks) so open games work. You can still invite a friend.",
      kind: "info",
    });
  }
  S.searchStart = Date.now();
  history.replaceState(null, "", `#online/${id}`);
  listen(id);
}

async function joinOpen(gameId) {
  const nm = readName();
  try {
    await joinGame(gameId, nm);
    history.replaceState(null, "", `#online/${gameId}`);
    listen(gameId);
  } catch (e) {
    OPEN = OPEN.filter((x) => x.gameId !== gameId);
    paintOpen();
    toast({
      title: "That game is gone",
      text: "Somebody was faster. Pick another one.",
      kind: "info",
    });
  }
}

// two players searching at the same moment would never meet: the one with the larger game id joins the other
function tieBreak() {
  if (S.phase !== "waiting" || !S.doc?.seek || S.switching || !S.id) return;
  const key = matchKey(S.doc.tc, !!S.doc.rated);
  const c = OPEN.filter((x) => x.tcKey === key && x.gameId < S.id).sort(
    (a, b) => msOf(a.createdAt) - msOf(b.createdAt),
  )[0];
  if (!c) return;
  S.switching = true;
  const mine = S.id;
  joinGame(c.gameId, readName())
    .then(async () => {
      await dropSeek(mine);
      await updateDoc(gameRef(mine), {
        status: "over",
        result: "*",
        reason: "cancelled",
      }).catch(() => {});
      history.replaceState(null, "", `#online/${c.gameId}`);
      resetBoardForNew();
      listen(c.gameId);
    })
    .catch(() => {
      S.switching = false;
    });
}

function watchOpen(want) {
  if (want && !openUnsub) {
    ensure();
    openUnsub = onSnapshot(
      query(collection(db, "seeks"), limit(40)),
      (snap) => {
        const out = [];
        snap.forEach((d) => out.push(d.data()));
        OPEN_ERR = "";
        OPEN = out.filter((x) => x.uid !== uid && seekFresh(x));
        paintOpen();
        tieBreak();
      },
      (e) => {
        console.warn("[online] open games list failed", e?.code || e);
        OPEN_ERR = e?.code || "error";
        OPEN = [];
        paintOpen();
      },
    );
  } else if (!want && openUnsub) {
    openUnsub();
    openUnsub = null;
    OPEN = [];
  }
}

function openRows() {
  const rows = OPEN.slice()
    .sort((a, b) => msOf(b.createdAt) - msOf(a.createdAt))
    .slice(0, 12);
  if (OPEN_ERR)
    return `<p class="ol-empty">The list could not be loaded (${esc(OPEN_ERR)}). Publish the updated Firestore rules.</p>`;
  if (!rows.length)
    return `<p class="ol-empty">No open games right now. Hit “Find opponent” and wait here, or invite a friend.</p>`;
  return rows
    .map(
      (r) =>
        `<button type="button" class="ol-row cat-${catId(r.tc)}" data-seek="${esc(r.gameId)}">
          <span class="ol-row-name"><span${profAttr(r) ? ` class="pf-link"${profAttr(r)}` : ""}>${esc(r.name)}</span> <em class="ol-rt">${esc(ratingTag(r))}</em>${r.rated ? ' <em class="ol-rated">rated</em>' : ""}</span>
          <b>${esc(tcLabel(r.tc))}</b><small>${tcCategory(r.tc)}</small></button>`,
    )
    .join("");
}
function paintOpen() {
  const el = $("ol-open");
  if (el) el.innerHTML = openRows();
}

function listen(id) {
  S.unsub?.();
  S.id = id;
  S.shownResult = false;
  ensure();
  S.unsub = onSnapshot(gameRef(id), onSnap, (e) => {
    console.warn("[online] listen failed", e?.code || e);
    toast({
      title: "Could not open the game",
      text: "Check your connection and the link.",
      kind: "info",
    });
    resetToLobby();
  });
}

function resetToLobby() {
  S.unsub?.();
  S.rmUnsub?.();
  if (S.doc?.seek && S.doc.status === "waiting" && S.doc.host === uid)
    dropSeek(S.id);
  stopBeat();
  clearTimeout(S.claimTimer);
  stopTimer();
  paintOffer(null);
  S = freshState();
  try {
    localStorage.removeItem(LAST_KEY);
  } catch {}
  if (overlay) overlay.hidden = true;
  if (pageOpen) {
    if (/^#online\//.test(location.hash))
      history.replaceState(null, "", "#online");
    ctx.game.reset();
    ctx.setOrientation("w");
    ctx.resetView();
    ctx.clearSelection();
    ctx.update(false);
    renderPanel();
    paintStatus();
  }
}

// ------------------------------------------------------------------ panel UI
function prefs() {
  const p = {
    base: 300,
    inc: 0,
    color: "r",
    custom: false,
    rated: true,
    ...readJson(PREF_KEY, {}),
  };
  if (!(p.base >= 30)) p.base = 300; // old saves stored minutes
  return p;
}
function savePrefs(p) {
  writeStr(PREF_KEY, JSON.stringify(p));
}

function renderPanel() {
  if (!panel) return;
  chatApi?.sync();
  panel.hidden = !pageOpen;
  if (!pageOpen) return watchOpen(false);
  const d = S.doc;
  watchOpen(S.phase === "lobby" || (S.phase === "waiting" && !!d?.seek));
  if (S.phase !== "playing" && S.phase !== "over") paintOffer(null);
  if (S.phase === "over") paintOffer(null);
  if (S.phase === "lobby") return renderLobby();
  if (S.phase === "join") return renderJoin();
  if (S.phase === "waiting") return renderWaiting();
  if (S.phase === "playing" || S.phase === "over") return renderGame(d);
}

function nameField(idPrefix = "ol") {
  const { name, guest } = myName();
  if (!guest)
    return `<p class="ol-as"><span>Playing as</span> <strong>${esc(name)}</strong></p>`;
  return `<label for="${idPrefix}-name">Your name</label>
    <input id="${idPrefix}-name" type="text" maxlength="16" autocomplete="off" value="${esc(guestName())}" />
    <p class="ol-hint">No account needed. Sign in to play with your player name.</p>`;
}
function readName(idPrefix = "ol") {
  const { name, guest } = myName();
  if (!guest) return { name, guest: false };
  const v = cleanName($(`${idPrefix}-name`)?.value) || guestName();
  writeStr(NAME_KEY, v);
  return { name: v, guest: true };
}

// the player's rating for the chosen speed + all four speeds
function ratedInfo(p) {
  const cat = catOf(p);
  const cur = MYR[cat];
  const left = Math.max(0, PLACEMENT - (cur.games || 0));
  const name = tcCategory(p);
  const sub =
    left > 0
      ? `Placement: ${left} more rated ${left === 1 ? "game" : "games"} until your rating is final. Early games move it a lot.`
      : "Rated games change your rating.";
  const all = CATS.map(
    (c) =>
      `<span class="ol-r4 cat-${c}${c === cat ? " on" : ""}"><small>${c === "classical" ? "Classic" : c[0].toUpperCase() + c.slice(1)}</small><b>${esc(ratingTag({ rating: MYR[c].rating, games: MYR[c].games, guest: false }))}</b></span>`,
  ).join("");
  return `<div class="ol-rated-head"><span>${name} rating</span><em class="ol-rt big">${esc(ratingTag({ rating: cur.rating, games: cur.games, guest: false }))}</em></div>
    <div class="ol-r4s">${all}</div><p>${sub}</p>`;
}
function ratedBlock(p) {
  const guest = myName().guest;
  if (guest)
    return `<div class="ol-rated-box"><div class="ol-rated-head"><span>Casual</span><em class="ol-rt">1500?</em></div>
      <p>Guests play casual games. Sign in to play rated and get a rating.</p></div>`;
  const rated = p.rated !== false;
  return `<label>Game type</label>
    <div class="ol-seg ol-rated-seg">
      <button type="button" class="${rated ? "on" : ""}" data-rated="1">Rated</button>
      <button type="button" class="${rated ? "" : "on"}" data-rated="0">Casual</button>
    </div>
    <div class="ol-rated-box" id="ol-rated-info">${ratedInfo(p)}</div>`;
}

function renderLobby() {
  const p = prefs();
  const mode = p.mode === "friend" ? "friend" : "quick";
  const isPreset = (m, i) => p.base === m * 60 && p.inc === i;
  const anyPreset = PRESETS.some((g) =>
    g.list.some(([m, i]) => isPreset(m, i)),
  );
  const custom = p.custom || !anyPreset;
  const tiles = PRESETS.flatMap((g) => g.list.map(([m, i]) => [m, i, g.group]))
    .map(
      ([m, i, g]) =>
        `<button type="button" class="ol-tile cat-${g === "Classic" ? "classical" : g.toLowerCase()}${!custom && isPreset(m, i) ? " on" : ""}" data-tc="${m}|${i}"><b>${m}+${i}</b><small>${g}</small></button>`,
    )
    .join("");
  const mi = nearest(MIN_LADDER, Math.round(p.base / 60));
  const ii = nearest(INC_LADDER, p.inc);
  const cur = { base: p.base, inc: p.inc };
  const colors =
    mode === "friend"
      ? `<label>You play</label>
    <div class="ol-seg">
      ${[
        ["w", "White", "sw-w"],
        ["r", "Random", "sw-r"],
        ["b", "Black", "sw-b"],
      ]
        .map(
          ([k, t, c]) =>
            `<button type="button" class="${p.color === k ? "on" : ""}" data-color="${k}"><i class="${c}"></i>${t}</button>`,
        )
        .join("")}
    </div>`
      : "";
  const action =
    mode === "friend"
      ? `<button type="button" id="ol-create" class="bot-primary">Create game</button>
    <p id="ol-msg" class="ol-msg" role="status"></p>
    <div class="ol-or"><span>or join with a link</span></div>
    <div class="ol-join-row"><input id="ol-link" type="text" placeholder="Paste an invite link" autocomplete="off" /><button type="button" id="ol-link-go">Join</button></div>`
      : `<button type="button" id="ol-quick" class="bot-primary">Find opponent</button>
    <p id="ol-msg" class="ol-msg" role="status"></p>
    <div class="ol-or"><span>Open games</span></div>
    <div id="ol-open" class="ol-open">${openRows()}</div>
    <div class="ol-or"><span>or join with a link</span></div>
    <div class="ol-join-row"><input id="ol-link" type="text" placeholder="Paste an invite link" autocomplete="off" /><button type="button" id="ol-link-go">Join</button></div>`;
  panel.innerHTML = `<h2>Play online</h2>
    <div class="ol-tabs" role="tablist">
      <button type="button" role="tab" class="${mode === "quick" ? "on" : ""}" data-mode="quick">Quick match</button>
      <button type="button" role="tab" class="${mode === "friend" ? "on" : ""}" data-mode="friend">Play a friend</button>
    </div>
    <p class="ol-lead">${mode === "quick" ? "Get paired with whoever is looking for the same time control." : "Create a game and send your friend the link or the QR code."}</p>
    ${nameField()}
    <label>Time control</label>
    <div class="ol-sum"><strong id="ol-sum-t">${p.base / 60}+${p.inc}</strong><span id="ol-sum-c">${tcCategory(cur)}</span></div>
    <div class="ol-grid">${tiles}
      <button type="button" class="ol-tile cat-custom${custom ? " on" : ""}" data-tc="custom"><b>⚙</b><small>Custom</small></button>
    </div>
    <div class="ol-slide" ${custom ? "" : "hidden"}>
      <div class="ol-slide-row"><span>Minutes per side</span><output id="ol-min-v">${MIN_LADDER[mi]}</output></div>
      <input id="ol-min" type="range" min="0" max="${MIN_LADDER.length - 1}" step="1" value="${mi}" aria-label="Minutes per side" />
      <div class="ol-slide-row"><span>Increment (seconds)</span><output id="ol-inc-v">${INC_LADDER[ii]}</output></div>
      <input id="ol-inc" type="range" min="0" max="${INC_LADDER.length - 1}" step="1" value="${ii}" aria-label="Increment in seconds" />
    </div>
    ${ratedBlock(p)}
    ${colors}
    ${action}
    <div data-friends-compact></div>`;
  paintPreview();
  refreshFriends();
}

function renderJoin() {
  const d = S.doc;
  const host = d.players?.w || d.players?.b;
  const hostColor = d.players?.w ? "w" : "b";
  panel.innerHTML = `<h2>${esc(host?.name || "A player")} invited you</h2>
    <p class="ol-lead"><b>${esc(tcLabel(d.tc))}</b> · <span>${tcCategory(d.tc)}</span> · <span>${d.rated ? "Rated" : "Casual"}</span> <em class="ol-rt">${esc(ratingTag(host))}</em><br /><span>Your colour:</span> <b>${colorName(other(hostColor))}</b></p>
    ${d.rated && myName().guest ? '<p class="ol-rated-box">This game is rated. As a guest you play it as a casual game. Sign in to play rated.</p>' : ""}
    ${nameField()}
    <button type="button" id="ol-join" class="bot-primary">Join game</button>
    <p id="ol-msg" class="ol-msg" role="status"></p>
    <button type="button" id="ol-leave" class="ol-link-btn">Not now</button>`;
}

function renderWaiting() {
  const d = S.doc;
  const url = linkFor(S.id);
  let qr = "";
  try {
    qr = qrSvg(url, { size: 190, dark: "#0a1b22", light: "#ffffff" });
  } catch {}
  const canShare = typeof navigator.share === "function";
  const text = encodeURIComponent("Play chess with me on Chexel");
  const enc = encodeURIComponent(url);
  const invite = `<div class="ol-link-row"><input id="ol-url" type="text" readonly value="${esc(url)}" /><button type="button" id="ol-copy">Copy</button>${canShare ? '<button type="button" id="ol-share">Share</button>' : ""}</div>
    <div class="ol-share-row">
      <a class="ol-btn" target="_blank" rel="noopener" href="https://wa.me/?text=${text}%20${enc}">WhatsApp</a>
      <a class="ol-btn" target="_blank" rel="noopener" href="https://t.me/share/url?url=${enc}&text=${text}">Telegram</a>
    </div>
    <div class="ol-qr">${qr}<small>Or scan with a phone</small></div>`;
  const meta = `<p class="ol-meta"><b>${esc(tcLabel(d.tc))}</b> · <span>${tcCategory(d.tc)}</span> · <span>${gameMode(d)}</span></p>`;
  if (d.seek) {
    panel.innerHTML = `<h2>Searching for an opponent…</h2>
      <div class="ol-radar" aria-hidden="true"><i></i><i></i><i></i><b class="ol-pair"><u></u><u></u></b></div>
      <p class="ol-search-time"><span id="ol-search-t">0:00</span></p>
      ${meta}
      <p class="ol-lead">You will be paired automatically with the next player who wants ${esc(tcLabel(d.tc))}. Keep this page open.</p>
      <details class="ol-invite"><summary>Invite a friend instead</summary>${invite}</details>
      <button type="button" id="ol-cancel" class="ol-danger">Cancel search</button>`;
    return;
  }
  panel.innerHTML = `<h2>Waiting for your opponent…</h2>
    <p class="ol-lead">Send this link to a friend. The game starts as soon as they open it.</p>
    ${invite}
    <p class="ol-meta"><b>${esc(tcLabel(d.tc))}</b> · <span>${tcCategory(d.tc)}</span> · <span>Your colour:</span> <b>${colorName(S.me)}</b></p>
    <button type="button" id="ol-cancel" class="ol-danger">Cancel game</button>`;
}

// small notice on the board itself, so nobody has to scroll to answer a draw offer
function paintOffer(name, kind = "draw") {
  const wrap = document.querySelector("#play .board-row");
  if (!wrap) return;
  let pop = wrap.querySelector(".ol-pop");
  if (!name) {
    pop?.remove();
    return;
  }
  if (!pop) {
    pop = document.createElement("div");
    pop.className = "ol-pop";
    pop.setAttribute("role", "alert");
    pop.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (b?.dataset.ol) action(b.dataset.ol);
    });
    wrap.appendChild(pop);
  }
  const yes = kind === "tb" ? "tbaccept" : "accept";
  const no = kind === "tb" ? "tbdecline" : "decline";
  pop.innerHTML = `<span><b>${esc(name)}</b> <span>${kind === "tb" ? "asks to take back a move" : "offers a draw"}</span></span><button type="button" data-ol="${yes}" aria-label="Accept">✓</button><button type="button" data-ol="${no}" aria-label="Decline">✕</button>`;
}

// One source for the rematch button, so the result pop-up and the side panel always say the same.

// score against this opponent over a chain of rematches (half a point for a draw)
function seriesOf(d) {
  const w = d.players?.w?.uid;
  const b = d.players?.b?.uid;
  if (!w || !b) return null;
  const s = { ...(d.series || {}) };
  if (d.status === "over" && ["1-0", "0-1", "1/2-1/2"].includes(d.result)) {
    const dr = d.result === "1/2-1/2";
    s[w] = (s[w] || 0) + (dr ? 0.5 : d.result === "1-0" ? 1 : 0);
    s[b] = (s[b] || 0) + (dr ? 0.5 : d.result === "0-1" ? 1 : 0);
  }
  return s;
}
function seriesText(d) {
  if (!d?.series || !S.me) return "";
  const s = seriesOf(d);
  const me = d.players?.[S.me]?.uid;
  const op = d.players?.[other(S.me)]?.uid;
  const f = (x) => {
    const n = Math.floor(x || 0);
    return x % 1 ? (n ? `${n}½` : "½") : String(n);
  };
  return `${f(s?.[me])}–${f(s?.[op])}`;
}
function rematchUi(d) {
  if (!S.me || !d) return null;
  const opp = d.players?.[other(S.me)]?.name || "Opponent";
  if (d.rematch && d.rematch.by !== S.me)
    return {
      text: "Accept rematch",
      pulse: true,
      off: false,
      note: `${opp} wants a rematch`,
    };
  if (d.rematch)
    return {
      text: "Rematch 1/2",
      pulse: false,
      off: true,
      note: `Waiting for ${opp}…`,
    };
  return {
    text: "Rematch",
    pulse: false,
    off: false,
    note: d.series ? `Series ${seriesText(d)}` : "",
  };
}
function paintRematch() {
  if (!overlay || !S.doc || S.phase !== "over") return;
  const u = rematchUi(S.doc);
  const b = overlay.querySelector('[data-ol="rematch"]');
  if (b && u) {
    b.textContent = u.text;
    b.disabled = u.off;
    b.classList.toggle("ol-pulse", u.pulse);
  }
  const n = overlay.querySelector(".ol-r-rm");
  if (n) {
    n.textContent = u?.note || "";
    n.hidden = !u?.note;
  }
}
// I offered a rematch: stay on the result until the opponent joins the new game, then follow
function watchRematch(id) {
  S.rmUnsub?.();
  S.rmUnsub = onSnapshot(
    gameRef(id),
    (snap) => {
      const g = snap.data();
      if (!g || g.status === "waiting") return;
      S.rmUnsub?.();
      S.rmUnsub = null;
      if (g.status !== "active") return;
      history.replaceState(null, "", `#online/${id}`);
      resetBoardForNew();
      listen(id);
    },
    () => {},
  );
}

function renderGame(d) {
  const over = S.phase === "over";
  const opp = S.me ? d.players?.[other(S.me)] : null;
  const early = S.moves.length < 2;
  const offerFromOpp = !over && S.me && d.drawOffer && d.drawOffer !== S.me;
  const offerMine = !over && S.me && d.drawOffer === S.me;
  const tbFromOpp = !over && S.me && d.tbOffer && d.tbOffer.by !== uid;
  const tb = tbState();
  const turn = S.moves.length % 2 === 0 ? "w" : "b";
  const card = (c, label) => {
    const p = d.players?.[c];
    const live = !over && d.status === "active" && turn === c;
    return `<div class="ol-pcard${live ? " turn" : ""}${label === "you" ? " me" : ""}${profAttr(p) ? " pf-link" : ""}"${profAttr(p)}>
      ${avatarHtml(p, "sm")}
      <span class="ol-pname">${esc(p?.name || "…")}${p?.guest ? ' <em class="ol-guest">guest</em>' : ""} <em class="ol-rt"${rtAttr(p)}>${esc(ratingTag(shownRating(p)))}</em></span>
      <span class="ol-pwho">${label === "you" ? "You" : label === "opp" ? "Opponent" : colorName(c)}</span>
    </div>`;
  };
  const head = S.me
    ? `<div class="ol-players">${card(other(S.me), "opp")}${card(S.me, "you")}</div>`
    : `<div class="ol-players">${card("w", "")}${card("b", "")}</div>`;
  let actions = "";
  if (S.me && !over) {
    actions = `<div class="learn-controls ol-actions">
      ${early ? '<button type="button" data-ol="abort">Abort</button>' : `<button type="button" data-ol="draw" ${offerMine ? "disabled" : ""}>${offerMine ? "Draw offered" : "Offer draw"}</button>`}
      <button type="button" data-ol="takeback" ${tb.off ? "disabled" : ""}>${tb.label}</button><button type="button" data-ol="resign">Resign</button></div>`;
  }
  if (over) {
    const ru = rematchUi(d);
    actions = `<div class="learn-controls ol-actions">
      ${ru ? `<button type="button" data-ol="rematch" class="${ru.pulse ? "ol-pulse" : ""}" ${ru.off ? "disabled" : ""}>${ru.text}</button>` : ""}
      <button type="button" data-ol="analyse">Analyse</button>
      <button type="button" data-ol="new">New game</button></div>`;
  }
  paintOffer(
    offerFromOpp || tbFromOpp ? opp?.name || "Opponent" : null,
    offerFromOpp ? "draw" : "tb",
  );
  panel.innerHTML = `${head}
    <p class="ol-chips"><span class="ol-chip2">${esc(tcLabel(d.tc))}</span><span class="ol-chip2 cat-${catId(d.tc)}">${tcCategory(d.tc)}</span><span class="ol-chip2 ${gameMode(d) === "Rated" ? "rated" : ""}">${gameMode(d)}</span>${seriesText(d) ? `<span class="ol-chip2 series">Series ${seriesText(d)}</span>` : ""}${S.me ? "" : '<span class="ol-chip2">Spectating</span>'}</p>
    <p class="ol-result">${over ? esc(resultText()) : ""}</p>
    ${actions}
    ${!over ? '<p class="ol-hint">Premoves work: move while your opponent is thinking (enable in Settings).</p>' : ""}
    ${S.me && opp?.uid ? `<p class="ol-report"><button type="button" class="rp-link" data-report="${esc(opp.uid)}" data-rname="${esc(opp.name || "")}" data-rgame="${esc(S.id)}">⚑ Report opponent</button></p>` : ""}`;
}

// ------------------------------------------------------------------ events
async function handleClick(e) {
  const t = e.target.closest("button");
  if (!t) return;
  const msg = $("ol-msg");
  const say = (m) => {
    if (msg) msg.textContent = m;
  };
  try {
    if (t.dataset.mode) {
      savePrefs({ ...prefs(), mode: t.dataset.mode });
      renderLobby();
    } else if (t.id === "ol-quick") {
      const nm = readName();
      t.disabled = true;
      say("Looking for an opponent…");
      try {
        await quickMatch(nm);
      } catch (err) {
        say(err.message || "Could not start the search.");
      } finally {
        t.disabled = false;
      }
    } else if (t.dataset.rated) {
      savePrefs({ ...prefs(), rated: t.dataset.rated === "1" });
      renderLobby();
    } else if (t.dataset.seek) {
      await joinOpen(t.dataset.seek);
    } else if (t.dataset.tc) {
      if (t.dataset.tc === "custom") savePrefs({ ...prefs(), custom: true });
      else {
        const [m, i] = t.dataset.tc.split("|").map(Number);
        savePrefs({ ...prefs(), base: m * 60, inc: i, custom: false });
      }
      renderLobby();
    } else if (t.dataset.color) {
      savePrefs({ ...prefs(), color: t.dataset.color });
      renderLobby();
    } else if (t.id === "ol-create") {
      const p = prefs();
      const { base, inc } = p;
      const nm = readName();
      t.disabled = true;
      say("Creating…");
      try {
        const id = await createGame({
          ...nm,
          base,
          inc,
          color: p.color,
          rated: wantRated(),
        });
        history.replaceState(null, "", `#online/${id}`);
        listen(id);
      } finally {
        t.disabled = false;
      }
    } else if (t.id === "ol-link-go") {
      const m = /([a-z0-9]{8})\s*$/i.exec($("ol-link")?.value.trim() || "");
      if (!m) return say("That does not look like an invite link.");
      history.replaceState(null, "", `#online/${m[1].toLowerCase()}`);
      listen(m[1].toLowerCase());
    } else if (t.id === "ol-join") {
      const nm = readName();
      t.disabled = true;
      try {
        await joinGame(S.id, nm);
      } catch (err) {
        t.disabled = false;
        say(err.message || "Could not join.");
      }
    } else if (t.id === "ol-leave") {
      resetToLobby();
    } else if (t.id === "ol-copy") {
      try {
        await navigator.clipboard.writeText($("ol-url").value);
      } catch {
        $("ol-url").select();
        document.execCommand?.("copy");
      }
      t.textContent = "Copied!";
      setTimeout(() => (t.textContent = "Copy"), 1500);
    } else if (t.id === "ol-share") {
      navigator
        .share({
          title: "Chexel",
          text: "Play chess with me on Chexel",
          url: $("ol-url").value,
        })
        .catch(() => {});
    } else if (t.id === "ol-cancel") {
      stopBeat();
      await dropSeek(S.id);
      await write({ status: "over", result: "*", reason: "cancelled" });
      resetToLobby();
    } else if (t.dataset.ol) {
      await action(t.dataset.ol);
    }
  } catch (err) {
    console.warn("[online]", err);
    say(err.message || "Something went wrong.");
  }
}

async function action(a) {
  const d = S.doc;
  if (!d) return;
  if (a === "resign") {
    if (!confirm("Resign this game?")) return;
    write({
      status: "over",
      result: S.me === "w" ? "0-1" : "1-0",
      reason: "resign",
      drawOffer: null,
    });
  } else if (a === "abort") {
    write({ status: "over", result: "*", reason: "aborted" });
  } else if (a === "draw") {
    const wait = drawWait();
    if (wait > 0) {
      toast({
        title: "Too soon",
        text: `You can offer another draw in ${Math.ceil(wait / 1000)}s.`,
        kind: "info",
      });
      return;
    }
    S.lastOfferAt = Date.now();
    write({ drawOffer: S.me });
  } else if (a === "accept") {
    write({
      status: "over",
      result: "1/2-1/2",
      reason: "agreed",
      drawOffer: null,
    });
  } else if (a === "decline") {
    write({ drawOffer: null });
  } else if (a === "takeback") {
    const t = tbState();
    if (t.mine || t.off) {
      if (t.wait > 0)
        toast({
          title: "Too soon",
          text: `You can ask again in ${Math.ceil(t.wait / 1000)}s.`,
          kind: "info",
        });
      return;
    }
    const n = S.moves.length;
    const to = sideToMove() === S.me ? n - 2 : n - 1; // back to my turn
    if (to < 0) return;
    S.lastTbAt = Date.now();
    write({ tbOffer: { by: uid, color: S.me, to } });
    if (matchMedia("(max-width: 1050px)").matches) {
      const bw = document.querySelector("#play .board-wrap");
      if (bw) {
        bw.style.scrollMarginTop = "64px";
        bw.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
  } else if (a === "tbaccept") {
    const o = d.tbOffer;
    const n = S.moves.length;
    if (!o || o.by === uid || o.to >= n || n - o.to > 2) return;
    write({
      moves: S.moves.slice(0, o.to),
      ct: (d.ct || []).slice(0, o.to),
      clk: {
        w: Math.round(Math.max(0, liveClock("w"))),
        b: Math.round(Math.max(0, liveClock("b"))),
      },
      lastAt: serverTimestamp(),
      tbOffer: null,
      drawOffer: null,
    });
  } else if (a === "tbdecline") {
    write({ tbOffer: null });
  } else if (a === "new") {
    resetToLobby();
  } else if (a === "analyse") {
    analyse();
  } else if (a === "rematch") {
    if (d.rematch && d.rematch.by !== S.me) {
      overlay.hidden = true;
      const id = d.rematch.id;
      const nm = { name: d.players[S.me].name, guest: !!d.players[S.me].guest };
      await joinGame(id, nm);
      history.replaceState(null, "", `#online/${id}`);
      resetBoardForNew();
      listen(id);
    } else if (!d.rematch) {
      const p = d.players[S.me];
      const color = other(S.me);
      const id = await createGame({
        name: p.name,
        guest: !!p.guest,
        base: d.tc.base,
        inc: d.tc.inc,
        color,
        rated: !!d.rated,
        series: seriesOf(d),
      });
      await write({ rematch: { by: S.me, id } });
      watchRematch(id); // stay here showing "Rematch 1/2" until the opponent accepts
    }
  }
}
function resetBoardForNew() {
  stopBeat();
  clearTimeout(S.claimTimer);
  S.unsub?.();
  S.rmUnsub?.();
  S = freshState();
  if (overlay) overlay.hidden = true;
}

// ------------------------------------------------------------------ game history (Profile > Games)
// gameHistory/{uid}/games/{gameId}: one small record per finished game of a signed-in player (private to that player).
const histCol = () => collection(db, "gameHistory", uid, "games");
async function histList(after, n = 30) {
  if (!realUser()) return { guest: true, rows: [], more: false, last: null };
  await ready();
  const parts = [orderBy("t", "desc")];
  if (after) parts.push(startAfter(after));
  parts.push(limit(n));
  const snap = await getDocs(query(histCol(), ...parts));
  return {
    rows: snap.docs.map((x) => {
      const v = x.data();
      return { id: x.id, ...v, t: v.t?.toMillis?.() || 0 };
    }),
    last: snap.docs[snap.docs.length - 1] || null,
    more: snap.size === n,
  };
}
async function histDelete(id) {
  await ready();
  await deleteDoc(doc(db, "gameHistory", uid, "games", id));
}
// called on every snapshot of a finished game; saves once. A rated game waits until its rating result is known.
function saveHistory(d) {
  if (S.histSaved || !S.me || d.status !== "over") return;
  if (d.reason === "aborted" || d.reason === "cancelled") return;
  if (!["1-0", "0-1", "1/2-1/2"].includes(d.result)) return;
  const me = d.players?.[S.me];
  if (!me || me.guest || (d.moves?.length || 0) < 2) return;
  if (isRatedGame(d) && !d.applied?.[uid] && !S.ratingErr) return;
  S.histSaved = true;
  const a = d.applied?.[uid];
  const w = d.players.w || {};
  const b = d.players.b || {};
  const int = (v) => (Number.isInteger(v) ? v : null);
  setDoc(doc(db, "gameHistory", uid, "games", S.id), {
    t: serverTimestamp(),
    color: S.me,
    result: d.result,
    reason: String(d.reason || "").slice(0, 20),
    base: d.tc.base,
    inc: d.tc.inc,
    rated: isRatedGame(d),
    cat: catId(d.tc),
    wName: String(w.name || "White").slice(0, 24),
    bName: String(b.name || "Black").slice(0, 24),
    wUid: w.guest ? null : String(w.uid || "").slice(0, 40) || null,
    bUid: b.guest ? null : String(b.uid || "").slice(0, 40) || null,
    wRating: w.guest ? null : int(w.rating),
    bRating: b.guest ? null : int(b.rating),
    moves: d.moves.slice(0, 600),
    ct: (Array.isArray(d.ct) ? d.ct : [])
      .slice(0, 600)
      .map((v) => (Number.isFinite(v) ? Math.round(v) : null)),
    delta: a ? int(a.d) : null,
    after: a ? int(a.r) : null,
  }).catch((e) => console.warn("[online] history not saved", e?.code || e));
}

function clkTag(ms) {
  const t = Math.max(0, Math.round(ms / 100));
  const s = Math.floor(t / 10);
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}.${t % 10}`;
}
function analyse() {
  const d = S.doc;
  if (!d || !S.moves.length) return;
  const copy = new ctx.Chess();
  for (let i = 0; i < S.moves.length; i++) {
    const u = S.moves[i];
    try {
      copy.move({
        from: u.slice(0, 2),
        to: u.slice(2, 4),
        promotion: u[4] || undefined,
      });
      if (Number.isFinite(d.ct?.[i]))
        copy.setComment?.(`[%clk ${clkTag(d.ct[i])}]`);
    } catch {
      break;
    }
  }
  const white = d.players?.w?.name || "White";
  const black = d.players?.b?.name || "Black";
  copy.setHeader("Event", "Chexel online");
  copy.setHeader("White", white);
  copy.setHeader("Black", black);
  if (d.tc) copy.setHeader("TimeControl", `${d.tc.base}+${d.tc.inc}`);
  if (d.result && d.result !== "*") copy.setHeader("Result", d.result);
  const you = S.me ? d.players[S.me].name : "";
  ctx.analyse(copy.pgn(), S.me || "w", white, black, you);
}

// ------------------------------------------------------------------ page enter / leave
async function enter() {
  if (pageOpen) {
    renderPanel();
    return;
  }
  pageOpen = true;
  saved = { pgn: ctx.game.pgn(), orientation: ctx.getOrientation() };
  ctx.game.reset();
  ctx.resetView();
  ctx.clearSelection();
  panel.hidden = false;
  document.querySelector("#play")?.classList.add("online-on");
  loadMyRating().then(() => {
    if (pageOpen && S.phase === "lobby") {
      ctx.update(false);
      renderPanel();
    }
  });

  const m = /^#online\/([a-z0-9]{8})/i.exec(location.hash);
  const id = m ? m[1].toLowerCase() : S.id || readLast();
  if (S.id && S.doc && (!m || m[1].toLowerCase() === S.id)) {
    // coming back to a game that is still open
    rebuildBoard();
    if (S.phase === "playing") startTimer();
  } else if (id) {
    try {
      await ready();
      const snap = await getDoc(gameRef(id));
      if (snap.exists()) {
        const d = snap.data();
        const mine = d.players?.w?.uid === uid || d.players?.b?.uid === uid;
        if (m) {
          // an invite link: open it. A finished game is shown without the result pop-up.
          history.replaceState(null, "", `#online/${id}`);
          listen(id);
          if (d.status === "over") S.shownResult = true;
        } else if (mine && d.status !== "over") {
          listen(id); // my game is still running: pick it up again
        } else {
          // the last game is finished: nothing to show, start from the lobby
          try {
            localStorage.removeItem(LAST_KEY);
          } catch {}
        }
      }
    } catch (e) {
      console.warn("[online] open failed", e?.code || e);
    }
  }
  ctx.update(false);
  renderPanel();
  paintStatus();
}
function readLast() {
  try {
    return localStorage.getItem(LAST_KEY) || "";
  } catch {
    return "";
  }
}

// "Game in progress" card: shown on any page while one of my games is still running and my clock has time left
let resumeUnsub = null;
let resumeTick = null;
let resumeDoc = null;
let resumeId = "";
let resumeClosing = false;

// open a game page by id (a finished game settles my rating there, without the result pop-up)
function goToGame(id) {
  const el = document.getElementById("ol-resume");
  if (el) el.hidden = true;
  if (id) history.replaceState(null, "", `#online/${id}`);
  ctx.showPage("online");
}
// my game ran out of time while nobody had it open: whoever opens the site first closes it
async function closeIfTimedOut(id, d) {
  if (resumeClosing || !id || d.status !== "active" || !d.lastAt?.toMillis)
    return false;
  const mover = (d.moves?.length || 0) % 2 === 0 ? "w" : "b";
  const left = (d.clk?.[mover] ?? 1) - (Date.now() - d.lastAt.toMillis());
  if (left > -3000) return false; // 3 s of grace for clock differences
  resumeClosing = true;
  try {
    await updateDoc(gameRef(id), {
      status: "over",
      result: mover === "w" ? "0-1" : "1-0",
      reason: "timeout",
      drawOffer: null,
    });
    return true;
  } catch (e) {
    resumeClosing = false;
    console.warn("[online] timeout close failed", e?.code || e);
    return false;
  }
}

function resumeEl() {
  let el = document.getElementById("ol-resume");
  if (el) return el;
  el = document.createElement("div");
  el.id = "ol-resume";
  el.hidden = true;
  el.setAttribute("role", "alert");
  el.innerHTML = `<div class="ol-resume-txt"><b>Game in progress</b><small></small></div><button type="button">Reconnect</button>`;
  el.querySelector("button").addEventListener("click", () =>
    goToGame(resumeId),
  );
  document.body.appendChild(el);
  return el;
}
function paintResume() {
  const el = resumeEl();
  const d = resumeDoc;
  const mineColor =
    d?.players?.w?.uid === uid ? "w" : d?.players?.b?.uid === uid ? "b" : null;
  if (!d || pageOpen || !uid || !mineColor) {
    el.hidden = true;
    return;
  }
  // finished while I was away and my rating has not been applied yet
  if (d.status === "over") {
    const unsettled =
      d.rated &&
      ["1-0", "0-1", "1/2-1/2"].includes(d.result) &&
      (d.moves?.length || 0) >= 2 &&
      !d.applied?.[uid];
    if (!unsettled) {
      el.hidden = true;
      return;
    }
    el.querySelector("b").textContent = "Game finished";
    el.querySelector("small").textContent = "Your rating result is waiting";
    el.querySelector("button").textContent = "View result";
    el.hidden = false;
    return;
  }
  if (d.status !== "active") {
    el.hidden = true;
    return;
  }
  // clock already ran out: close it, then take the player to the result
  closeIfTimedOut(resumeId, d).then((closed) => {
    if (!closed) return;
    toast({ title: "Game ended on time", text: "", kind: "info" });
    goToGame(resumeId);
  });
  const mover = (d.moves?.length || 0) % 2 === 0 ? "w" : "b";
  let left = d.clk?.[mineColor] ?? 0;
  if (mover === mineColor && d.lastAt?.toMillis)
    left -= Math.max(0, Date.now() - d.lastAt.toMillis());
  if (left <= 0) {
    el.hidden = true; // time is up, the closing above takes over
    return;
  }
  const opp =
    d.players?.[mineColor === "w" ? "b" : "w"]?.name || "your opponent";
  el.querySelector("b").textContent = "Game in progress";
  el.querySelector("button").textContent = "Reconnect";
  el.querySelector("small").textContent =
    `vs ${opp} · ${mover === mineColor ? "your move" : "their move"} · ${fmtClock(left)} left`;
  el.hidden = false;
}
async function watchResume() {
  try {
    const id = readLast();
    if (!id) return;
    resumeId = id;
    await ready();
    resumeUnsub?.();
    resumeUnsub = onSnapshot(
      gameRef(id),
      (snap) => {
        resumeDoc = snap.exists() ? snap.data() : null;
        if (!resumeDoc || resumeDoc.status === "over") {
          resumeUnsub?.();
          resumeUnsub = null;
          clearInterval(resumeTick);
          resumeTick = null;
        }
        paintResume();
      },
      () => {},
    );
    clearInterval(resumeTick);
    resumeTick = setInterval(paintResume, 1000);
  } catch (e) {
    console.warn("[online] resume check failed", e?.code || e);
  }
}

function leave() {
  if (!pageOpen) return;
  pageOpen = false;
  paintOffer(null);
  watchOpen(false);
  if (S.doc?.seek && S.doc.status === "waiting" && S.doc.host === uid) {
    // do not let a search keep running while nobody is looking at the board
    dropSeek(S.id);
    write({ status: "over", result: "*", reason: "cancelled" });
    resetToLobby();
  }
  if (S.phase === "over") resetToLobby(); // a finished game is not kept for later
  if (overlay) overlay.hidden = true;
  panel.hidden = true;
  chatApi?.sync();
  document.querySelector("#play")?.classList.remove("online-on");
  ctx.game.reset();
  if (saved?.pgn) {
    try {
      ctx.game.loadPgn(saved.pgn);
    } catch {}
  }
  if (saved) ctx.setOrientation(saved.orientation);
  saved = null;
  ctx.resetView();
  ctx.clearSelection();
  ctx.update(false);
}

// ------------------------------------------------------------------ init
export function initOnline(c) {
  ctx = c;
  const host = document.querySelector("#play .learn-section");
  if (!host || panel) return null;
  panel = document.createElement("div");
  panel.id = "online-panel";
  panel.className = "learn-panel online-panel";
  panel.hidden = true;
  host.prepend(panel);
  panel.addEventListener("click", handleClick);
  try {
    initProfileView({
      Chess: c.Chess,
      analyse: (pgn, orient, white, black, you) =>
        c.analyse(pgn, orient, white, black, you),
      openingOf: c.openingOf,
    });

    try {
      const profileEl = document.getElementById("profile");
      const ratingsEl = document.getElementById("profile-online-ratings");
      const statsRoot = document.getElementById("stats-root");
      const statsPane = document.querySelector('[data-pane="stats"]');
      const ownStats = statsRoot
        ? mountStats(statsRoot, {
            own: true,
            Chess: c.Chess,
            openingOf: c.openingOf,
            analysis: () => analysisSummary(),
            load: async () => (await histList(null, 200)).rows,
          })
        : null;
      const paintOwnRatings = async () => {
        if (!ratingsEl) return;
        if (!realUser()) {
          ratingsEl.hidden = true;
          return;
        }
        try {
          await ready();
          const snap = await getDocs(collection(db, "ratings", uid, "cats"));
          const R = {};
          snap.forEach((x) => (R[x.id] = x.data()));
          ratingsEl.innerHTML = ratingChipsHtml(R);
          ratingsEl.hidden = false;
        } catch (e) {
          ratingsEl.hidden = true;
          console.warn("[profile] ratings not loaded", e?.code || e);
        }
      };
      const refresh = () => {
        if (profileEl && !profileEl.hidden) paintOwnRatings();
        if (statsPane && !statsPane.hidden && statsPane.offsetParent !== null)
          ownStats?.load();
      };
      for (const el of [profileEl, statsPane])
        if (el)
          new MutationObserver(refresh).observe(el, {
            attributes: true,
            attributeFilter: ["hidden"],
          });
      refresh();
    } catch (e) {
      console.warn("[stats] init failed", e);
    }
    initPublicProfile();
  } catch (e) {
    console.warn("[profile] init failed", e);
  }
  try {
    initGames({
      list: histList,
      remove: histDelete,
      signedIn: () => !!realUser(),
      Chess: c.Chess,
      analyse: (pgn, orient, white, black, you) =>
        c.analyse(pgn, orient, white, black, you),
      play: () => {
        c.showPage("online");
        history.replaceState(null, "", "#online");
      },
    });
  } catch (e) {
    console.warn("[games] init failed", e);
  }
  try {
    initFriends({
      getDb: () => db,
      ready,
      signedIn: () => !!realUser(),
      myName: () => myName().name,
      busy: () => S.phase === "playing",
      createInvite: createInviteGame,
      prefs: () => prefs(),
      openGame: (id) => {
        location.hash = `#online/${id}`;
      },
      openFriends: () =>
        document
          .querySelector('#profile .profile-tab[data-tab="friends"]')
          ?.click(),
    });
  } catch (e) {
    console.warn("[friends] init failed", e);
  }
  try {
    chatApi = initChat({
      getDb: () => db,
      getUid: () => uid,
      gameId: () => S.id,
      active: () =>
        pageOpen &&
        !!S.me &&
        !!S.id &&
        (S.phase === "playing" || S.phase === "over"),
      oppName: () => S.doc?.players?.[other(S.me)]?.name || "opponent",
      oppUid: () => S.doc?.players?.[other(S.me)]?.uid || "",
      myName: () => S.doc?.players?.[S.me]?.name || "Player",
    });
  } catch (e) {
    console.warn("[chat] init failed", e);
  }
  try {
    initReport({
      getDb: () => db,
      ready,
      signedIn: () => !!realUser(),
      myName: () => readName().name,
    });
  } catch (e) {
    console.warn("[report] init failed", e);
  }
  // profile hero: show the account photo (Google) instead of the level glyph
  try {
    const hero = document.getElementById("profile-hero");
    const heroPhoto = () => {
      const av = hero?.querySelector(".ph-avatar");
      const url = myPhoto();
      if (!av || !url || av.querySelector(".ph-photo")) return;
      const img = new Image();
      img.className = "ph-photo";
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.onerror = () => img.remove();
      img.src = url;
      av.insertBefore(img, av.firstChild);
    };
    if (hero) {
      new MutationObserver(heroPhoto).observe(hero, {
        childList: true,
        subtree: true,
      });
      window.addEventListener("hashchange", () => setTimeout(heroPhoto, 300));
      setTimeout(heroPhoto, 1500);
    }
  } catch (e) {
    console.warn("[hero photo] failed", e);
  }
  // custom time control: remember it and un-highlight the presets
  panel.addEventListener("input", (e) => {
    if (e.target.id === "ol-name") {
      const v = cleanName(e.target.value);
      if (v) writeStr(NAME_KEY, v);
      document
        .querySelectorAll("#play [data-you-name]")
        .forEach((b) => (b.textContent = v || guestName()));
      return;
    }
    if (e.target.id !== "ol-min" && e.target.id !== "ol-inc") return;
    const min = MIN_LADDER[Number($("ol-min").value)] ?? 5;
    const inc = INC_LADDER[Number($("ol-inc").value)] ?? 0;
    savePrefs({ ...prefs(), base: min * 60, inc, custom: true });
    $("ol-min-v").textContent = min;
    $("ol-inc-v").textContent = inc;
    $("ol-sum-t").textContent = `${min}+${inc}`;
    $("ol-sum-c").textContent = tcCategory({ base: min * 60, inc });
    paintPreview();
  });

  // result card on the board
  const wrap = document.querySelector("#play .board-wrap");
  overlay = document.createElement("div");
  overlay.className = "drill-complete-overlay bot-result-overlay";
  overlay.hidden = true;
  overlay.style.background = "rgba(0, 0, 0, 0.20)"; // light dim: the ratings next to the names stay easy to see
  overlay.innerHTML = `<div class="drill-complete-card bot-result-card"><div class="bot-result-icon ol-r-icon"></div>
    <h2 class="ol-r-title"></h2><p class="ol-r-text"></p><p class="ol-r-rating" hidden></p><p class="ol-r-rm ol-rating-line" hidden></p><div class="ol-mini" hidden></div>
    <div class="drill-complete-buttons"><button type="button" data-ol="rematch">Rematch</button><button type="button" data-ol="analyse">Analyse</button><button type="button" data-ol="close">Close</button></div></div>`;
  wrap?.appendChild(overlay);
  overlay.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.ol === "close") overlay.hidden = true;
    else if (b.dataset.ol) action(b.dataset.ol);
  });

  // connection lost / back: tell the player, because the clock keeps running for them
  window.addEventListener("offline", () => {
    if (pageOpen && S.id)
      toast({
        title: "Connection lost",
        text: "Reconnecting… your clock keeps running.",
        kind: "info",
      });
  });
  window.addEventListener("online", () => {
    if (pageOpen && S.id)
      toast({ title: "Back online", text: "", kind: "info" });
  });

  setTimeout(watchResume, 1200);

  // an invite link opened while the site is already loaded
  window.addEventListener("hashchange", () => {
    const m = /^#online\/([a-z0-9]{8})/i.exec(location.hash);
    if (!m) return;
    const id = m[1].toLowerCase();
    if (id === S.id) return;
    ctx.showPage("online");
    if (pageOpen) {
      resetBoardForNew();
      ctx.game.reset();
      listen(id);
    }
  });

  return {
    onPage,
    enter,
    leave,
    canMove,
    premoveCtx,
    premoveRaw,
    afterMove,
    decorateStrips,
    paintStatus,
  };
}
