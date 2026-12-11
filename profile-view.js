// Look at another player's profile: a full-screen sheet with Games, Openings, Puzzles and Achievements.
// Anything with data-profile="<uid>" opens it (player cards, leaderboard rows, game history, open games).
// Data: profiles/{uid} (public summary, see public-profile.js), ratings/{uid}/cats/* and gameHistory/{uid}/games/*.
// Settings and private data are never part of it.
import { createGames } from "./games.js";
import { ALL_BADGES } from "./src/progress.js";
import { ratingChipsHtml, mountStats } from "./stats.js";
import { friendSlot, refreshFriends } from "./friends.js";
import {
  initializeApp,
  getApps,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getFirestore,
  doc,
  getDoc,
  getDocs,
  collection,
  query,
  orderBy,
  startAfter,
  limit,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyA6_DciBK8zMr55PY2O0jHtuEumcf-TDj4",
  authDomain: "chess-numan.firebaseapp.com",
  projectId: "chess-numan",
  storageBucket: "chess-numan.firebasestorage.app",
  messagingSenderId: "805045246482",
  appId: "1:805045246482:web:07e8fb1fb42b65026256cb",
};
const SPEEDS = [
  ["bullet", "Bullet"],
  ["blitz", "Blitz"],
  ["rapid", "Rapid"],
  ["classical", "Classic"],
];
const PLACEMENT = 5;
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const AV = [
  "#e07a5f",
  "#3d8bfd",
  "#2ea87e",
  "#b86bd6",
  "#d9a441",
  "#e0597a",
  "#4bb3c4",
  "#7c8cf0",
];

let db = null;
function ensureDb() {
  if (db) return db;
  const app =
    getApps().find((a) => a.name === "[DEFAULT]") ||
    initializeApp(firebaseConfig);
  db = getFirestore(app);
  return db;
}

function avatar(name, photo, cls = "") {
  let h = 0;
  for (const ch of name || "?") h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const img = /^https:\/\//.test(photo || "")
    ? `<img src="${esc(photo)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()" />`
    : "";
  return `<span class="pf-av ${cls}" style="--av:${AV[h % AV.length]}"><b>${esc([...(name || "?").trim()][0]?.toUpperCase() || "?")}</b>${img}</span>`;
}

export function initProfileView(api) {
  let overlay = null;
  let games = null;
  let token = 0;

  function close() {
    token++;
    overlay?.remove();
    overlay = null;
    games = null;
    document.documentElement.classList.remove("pf-lock");
  }

  // ---- panes
  const stat = (label, value, cls = "") =>
    `<div class="pf-stat"><span>${label}</span><strong class="${cls}">${value}</strong></div>`;
  const empty = (t, p) =>
    `<div class="gm-empty"><strong>${t}</strong><p>${p}</p></div>`;
  const noSummary = () =>
    empty(
      "Nothing to show yet",
      "This player's summary appears after they open Chexel with the latest version.",
    );

  function openingsPane(p) {
    const list = p.openings || [];
    if (!list.length)
      return empty(
        "No openings yet",
        "This player has not studied an opening yet.",
      );
    const mastered = list.reduce((a, o) => a + (o.m || 0), 0);
    const trains = list.reduce((a, o) => a + (o.t || 0), 0);
    return `<div class="pf-stats">${stat("Studied openings", list.length)}${stat("Mastered variations", mastered)}${stat("Trainings", trains)}</div>
      <div class="pf-ops">${list
        .map(
          (
            o,
          ) => `<div class="pf-op"><div class="pf-op-h"><b>${esc(o.n)}</b><strong>${o.p}%</strong></div>
          <div class="pf-track"><i style="width:${Math.max(2, o.p)}%"></i></div>
          <small>${o.m || 0} of ${o.v || 0} variations mastered</small></div>`,
        )
        .join("")}</div>`;
  }

  function puzzlesPane(p) {
    const z = p.puzzle;
    if (!z) return noSummary();
    const rate = z.played ? Math.round((z.solved / z.played) * 100) + "%" : "–";
    const hist = (z.hist || []).filter((v) => v > 0);
    let spark = "";
    if (hist.length > 1) {
      const lo = Math.min(...hist),
        hi = Math.max(...hist),
        span = Math.max(1, hi - lo);
      const pts = hist
        .map(
          (v, i) =>
            `${((i / (hist.length - 1)) * 300).toFixed(1)},${(70 - ((v - lo) / span) * 60).toFixed(1)}`,
        )
        .join(" ");
      spark = `<div class="pf-card"><h4>Rating history</h4><svg viewBox="0 0 300 80" preserveAspectRatio="none" class="pf-spark"><polyline points="${pts}" fill="none" stroke="var(--accent-strong)" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>
        <div class="pf-range"><span>${lo}</span><span>${hi}</span></div></div>`;
    }
    const L = {
      beginner: "Beginner",
      easy: "Easy",
      medium: "Medium",
      hard: "Hard",
      expert: "Master",
    };
    const levels = Object.entries(L)
      .map(([k, label]) => {
        const [pl, so] = z.levels?.[k] || [0, 0];
        const pc = pl ? Math.round((so / pl) * 100) : 0;
        return `<div class="pf-lv"><span>${label}</span><div class="pf-track"><i style="width:${pc}%"></i></div><small>${so} / ${pl}</small></div>`;
      })
      .join("");
    return `<div class="pf-stats">${stat("Puzzle rating", z.rating)}${stat("Best rating", z.best)}${stat("Solved", `${z.solved} / ${z.played}`)}${stat("Success rate", rate)}${stat("Current streak", z.streak)}${stat("Best streak", z.bestStreak)}</div>
      ${spark}<div class="pf-card"><h4>By difficulty</h4>${levels}</div>`;
  }

  function achievementsPane(p) {
    const have = new Set(p.badges || []);
    if (!have.size)
      return empty("No achievements yet", "Nothing unlocked so far.");
    const groups = new Map();
    for (const b of ALL_BADGES) {
      if (!groups.has(b.series)) groups.set(b.series, []);
      groups.get(b.series).push(b);
    }
    const cards = [];
    for (const [title, tiers] of groups) {
      tiers.sort((a, b) => a.tier - b.tier);
      const got = tiers.filter((t) => have.has(t.id));
      if (!got.length) continue;
      const last = got[got.length - 1];
      const pips =
        tiers.length > 1
          ? `<div class="ach-tiers">${tiers.map((t) => `<i class="${have.has(t.id) ? "on" : ""}"></i>`).join("")}</div>`
          : "";
      cards.push(`<div class="ach-card cat-${tiers[0].cat} got${got.length === tiers.length ? " complete" : ""}">
        <div class="ach-icon">${esc(tiers[0].glyph)}</div>
        <div class="ach-text"><strong>${esc(tiers[0].hidden ? last.name : title)}</strong>
        <span class="ach-tier">${esc(last.name)}${tiers.length > 1 ? ` · tier ${got.length}/${tiers.length}` : ""}</span>${pips}
        <span class="ach-desc">${esc(last.desc)}</span></div></div>`);
    }
    return `<p class="pf-sum">${have.size} / ${ALL_BADGES.length} unlocked</p><div class="ach-list">${cards.join("")}</div>`;
  }

  // ---- open
  async function open(uid, nameHint = "") {
    if (!uid) return;
    close();
    const my = ++token;
    const d = ensureDb();
    overlay = document.createElement("div");
    overlay.className = "pf-overlay";
    overlay.innerHTML = `<div class="pf-sheet" role="dialog" aria-modal="true" aria-label="Player profile">
      <button type="button" class="pf-x" aria-label="Close">×</button>
      <div class="pf-head">${avatar(nameHint, "", "big")}<div class="pf-id"><h2>${esc(nameHint || "Player")}</h2><p class="pf-sub">Loading…</p></div></div>
      <div class="pf-rt"></div>
      <div class="pf-chips"></div>
      <div class="pf-tabs" role="tablist">
        <button type="button" class="pf-tab on" data-pf="games">Games</button>
        <button type="button" class="pf-tab" data-pf="stats">Stats</button>
        <button type="button" class="pf-tab" data-pf="openings">Openings</button>
        <button type="button" class="pf-tab" data-pf="puzzles">Puzzles</button>
        <button type="button" class="pf-tab" data-pf="achievements">★ Achievements</button>
      </div>
      <div class="pf-pane" data-pf-pane="games"></div>
      <div class="pf-pane" data-pf-pane="stats" hidden></div>
      <div class="pf-pane" data-pf-pane="openings" hidden></div>
      <div class="pf-pane" data-pf-pane="puzzles" hidden></div>
      <div class="pf-pane" data-pf-pane="achievements" hidden></div>
    </div>`;
    overlay.style.zIndex = String(
      (window.__cxZ = Math.max(window.__cxZ || 5000, 5000) + 1),
    );
    document.body.appendChild(overlay);
    document.documentElement.classList.add("pf-lock");
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay || e.target.closest(".pf-x")) return close();
      const t = e.target.closest(".pf-tab");
      if (!t) return;
      overlay
        .querySelectorAll(".pf-tab")
        .forEach((b) => b.classList.toggle("on", b === t));
      overlay
        .querySelectorAll(".pf-pane")
        .forEach((p) => (p.hidden = p.dataset.pfPane !== t.dataset.pf));
      if (t.dataset.pf === "stats") stats.load();
      t.scrollIntoView({
        inline: "center",
        block: "nearest",
        behavior: "smooth",
      });
    });

    // games (readonly list of that player's finished online games)
    const gRoot = overlay.querySelector('[data-pf-pane="games"]');
    const gApi = {
      Chess: api.Chess,
      list: async (after, n = 30) => {
        const parts = [orderBy("t", "desc")];
        if (after) parts.push(startAfter(after));
        parts.push(limit(n));
        const snap = await getDocs(
          query(collection(d, "gameHistory", uid, "games"), ...parts),
        );
        return {
          rows: snap.docs.map((x) => {
            const v = x.data();
            return { id: x.id, ...v, t: v.t?.toMillis?.() || 0 };
          }),
          last: snap.docs[snap.docs.length - 1] || null,
          more: snap.size === n,
        };
      },
      analyse: (pgn, orient, white, black) => {
        close();
        api.analyse(pgn, orient, white, black, "");
      },
    };
    games = createGames(gRoot, gApi, { readonly: true });
    games.load();
    const stats = mountStats(overlay.querySelector('[data-pf-pane="stats"]'), {
      Chess: api.Chess,
      openingOf: api.openingOf,
      analysis: null,
      load: async () => (await gApi.list(null, 200)).rows,
    });

    // summary + ratings
    try {
      const [ps, rs] = await Promise.all([
        getDoc(doc(d, "profiles", uid)).catch(() => null),
        getDocs(collection(d, "ratings", uid, "cats")).catch(() => null),
      ]);
      if (my !== token || !overlay) return;
      const p = ps?.exists() ? ps.data() : null;
      const R = {};
      rs?.forEach((x) => (R[x.id] = x.data()));
      const name = p?.name || nameHint || Object.values(R)[0]?.name || "Player";
      overlay.querySelector(".pf-head").innerHTML =
        `${avatar(name, p?.photo, "big")}<div class="pf-id"><h2>${esc(name)}</h2>
        <p class="pf-sub">${p ? `<span class="pf-lvl">Level ${p.level}</span> · ${esc(p.title || "")} · ${p.xp} XP` : "No profile summary yet"}</p></div>`;
      {
        const pf = overlay.querySelector(".pf-head .pf-id");
        if (pf)
          pf.insertAdjacentHTML(
            "beforeend",
            `<div class="fr-row">${friendSlot(uid, name)}</div>`,
          );
        refreshFriends();
      }
      overlay.querySelector(".pf-rt").innerHTML = ratingChipsHtml(R);
      stats.setAnalysis(p?.stats?.analysis || null);
      const st = p?.stats;
      overlay.querySelector(".pf-chips").innerHTML = st
        ? `<span class="pf-chip brill"><b>!!</b> ${st.brilliant || 0} brilliant moves</span>`
        : p
          ? `<span class="pf-chip">!! Brilliant count appears after this player opens Chexel again</span>`
          : "";
      overlay.querySelector('[data-pf-pane="openings"]').innerHTML = p
        ? openingsPane(p)
        : noSummary();
      overlay.querySelector('[data-pf-pane="puzzles"]').innerHTML = p
        ? puzzlesPane(p)
        : noSummary();
      overlay.querySelector('[data-pf-pane="achievements"]').innerHTML = p
        ? achievementsPane(p)
        : noSummary();
    } catch (e) {
      console.warn("[profile-view] load failed", e?.code || e);
      const s = overlay?.querySelector(".pf-sub");
      if (s) s.textContent = "Could not load this profile.";
    }
  }

  // Any element with data-profile opens the sheet. Runs before other handlers (a name inside a button must not also trigger the button).
  document.addEventListener(
    "click",
    (e) => {
      const el = e.target.closest?.("[data-profile]");
      if (!el || el.closest(".pf-head")) return;
      const uid = el.dataset.profile;
      if (!uid) return;
      e.preventDefault();
      e.stopPropagation();
      open(uid, el.dataset.pname || "");
    },
    true,
  );
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && overlay) close();
  });
  return { open, close };
}
