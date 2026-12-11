// Publishes a small public summary of my progress so other players can look at my profile.
//   profiles/{uid} = { name, photo, level, xp, title, badges:[ids], openings:[...], puzzle:{...}, t }
// Everything is read from this device's own saved data (the same keys that sync with the account).
// Settings, e-mail, backups and move-level data are never included. Rules: public read, owner write.
import { onCloudChange, getNick, nickFailed } from "./src/cloud.js";
import { snapshot } from "./src/progress.js";
import { analysisSummary } from "./stats.js";
import {
  initializeApp,
  getApps,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  setDoc,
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

const read = (k, d) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? d;
  } catch {
    return d;
  }
};
const MIN_GAP = 60_000;

let db = null,
  me = null,
  cloud = "",
  last = "",
  lastAt = 0,
  timer = null;

function collect() {
  const snap = snapshot();
  // openings: studied ones only, best first
  const op = read("azurite-opening-progress", {});
  const openings = Object.values(op)
    .filter((o) => o && o.studied)
    .map((o) => {
      const vs = Object.values(o.variations || {});
      const pct = vs.length
        ? vs.reduce((a, v) => a + (v.progress || 0), 0) / vs.length
        : 0;
      return {
        n: String(o.name || "Opening").slice(0, 40),
        p: Math.round(pct),
        v: vs.length,
        m: vs.filter((v) => (v.progress || 0) >= 90).length,
        t: vs.reduce((a, v) => a + (v.trainCount || 0), 0),
      };
    })
    .sort((a, b) => b.p - a.p)
    .slice(0, 40);
  const st = read("azurite-puzzle-stats", {});
  const rating = Number(localStorage.getItem("azurite-puzzle-rating")) || 1500;
  const levels = {};
  for (const [k, v] of Object.entries(st.levels || {}))
    levels[k] = [Number(v.played) || 0, Number(v.solved) || 0];
  return {
    level: Math.max(1, Math.min(500, snap.level | 0)),
    xp: Math.max(0, snap.xp | 0),
    title: snap.title?.name || "Pawn",
    badges: snap.earned.map((b) => b.id).slice(0, 200),
    openings,
    stats: {
      brilliant: Number(snap.counts?.brilliant) || 0,
      reviews: Number(snap.counts?.reviews) || 0,
      accuracy: Number(snap.counts?.bestAccuracy) || 0,
      analysis: analysisSummary() || null,
    },
    puzzle: {
      rating,
      best: Math.max(Number(st.bestRating) || 0, rating),
      played: Number(st.played) || 0,
      solved: Number(st.solved) || 0,
      hinted: Number(st.hinted) || 0,
      streak: Number(st.streak) || 0,
      bestStreak: Number(st.bestStreak) || 0,
      levels,
      hist: (st.ratingHistory || []).slice(-40).map((h) => Number(h.r) || 0),
    },
  };
}

async function push() {
  if (!db || !me || cloud !== "synced" || nickFailed()) return;
  const name = getNick();
  if (!name) return;
  const photo =
    /^https:\/\//.test(me.photoURL || "") && me.photoURL.length <= 400
      ? me.photoURL
      : "";
  const body = { name, photo, ...collect() };
  const key = JSON.stringify(body);
  if (key === last || Date.now() - lastAt < MIN_GAP) {
    if (key !== last) schedule(MIN_GAP);
    return;
  }
  try {
    await setDoc(doc(db, "profiles", me.uid), {
      ...body,
      t: serverTimestamp(),
    });
    last = key;
    lastAt = Date.now();
  } catch (e) {
    console.warn("[profile] public summary not saved", e?.code || e);
  }
}
function schedule(ms = 15_000) {
  clearTimeout(timer);
  timer = setTimeout(push, ms);
}

export function initPublicProfile() {
  try {
    const app =
      getApps().find((a) => a.name === "[DEFAULT]") ||
      initializeApp(firebaseConfig);
    db = getFirestore(app);
    onAuthStateChanged(getAuth(app), (u) => {
      me = u || null;
      last = "";
      if (me) schedule(4000);
    });
    onCloudChange((st) => {
      cloud = st.state;
      if (st.state === "synced") schedule(3000);
    });
    window.addEventListener("cxess:progress", () => schedule());
    window.addEventListener("pagehide", () => {
      clearTimeout(timer);
    });
  } catch (e) {
    console.warn("[profile] init failed", e);
  }
}
