// Small quality-of-life details: streak milestones, streak-protection banner,
// "next / previous mistake" buttons in Analyse and nicer empty states.
// Everything is injected from here, so index.html does not need to change.
import * as fx from "./src/fx.js";
import { toast } from "./src/toast.js";

const safe = (fn) => {
  try {
    return fn();
  } catch {
    return undefined;
  }
};
const store = {
  get: (k) => safe(() => localStorage.getItem(k)),
  set: (k, v) => safe(() => localStorage.setItem(k, v)),
};

// ------------------------------------------------------------ empty states
// Returns HTML. A button with data-es-go="page" jumps to that page (handled below).
export function emptyState({ img = "wN", title, text, go, label }) {
  return `<div class="empty-state">
    <img src="./assets/pieces/${img}.png" alt="" width="56" height="56" />
    <strong>${title}</strong>
    <p>${text}</p>
    ${go ? `<button type="button" class="empty-state-btn" data-es-go="${go}">${label}</button>` : ""}
  </div>`;
}

// ------------------------------------------------------------ streak milestones
const MILESTONES = [3, 7, 14, 30, 50, 100, 200, 365];
const MS_KEY = "azurite-streak-ms";

export function checkStreakMilestone(summary) {
  if (!summary || summary.today < summary.goal) return; // streak only counts once today's goal is met
  const n = summary.streak;
  if (!MILESTONES.includes(n)) return;
  if (Number(store.get(MS_KEY)) >= n) return; // already celebrated
  store.set(MS_KEY, String(n));
  document.querySelector(".mc-banner")?.remove();
  const el = document.createElement("div");
  el.className = "mc-banner streak-ms";
  el.setAttribute("role", "status");
  el.innerHTML = `<div class="mc-crown">${n}</div>
    <div class="mc-text"><strong>${n}-day streak!</strong>
    <span class="mc-name">You hit your daily goal ${n} days in a row.</span>
    <small>${n >= 30 ? "That is real discipline." : "Keep it going, come back tomorrow."}</small></div>
    <button type="button" class="mc-x" aria-label="Close">×</button>`;
  const close = () => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 380);
  };
  el.querySelector(".mc-x").addEventListener("click", close);
  document.body.appendChild(el);
  safe(() => fx.confetti?.({ count: n >= 30 ? 140 : 80 }));
  setTimeout(close, 6500);
}

// ------------------------------------------------------------ streak protection
// Shows on the home page in the evening when a running streak would break at midnight.
const DISMISS_KEY = "azurite-streak-warn";
const WARN_FROM_HOUR = 18;

export function renderStreakWarning(summary, go) {
  const host = document.getElementById("home-review");
  document.getElementById("streak-warn")?.remove();
  if (!host || !summary) return;
  const left = summary.goal - summary.today;
  if (summary.streak < 2 || left <= 0) return;
  if (new Date().getHours() < WARN_FROM_HOUR) return;
  const today = new Date().toDateString();
  if (store.get(DISMISS_KEY) === today) return;

  const el = document.createElement("div");
  el.id = "streak-warn";
  el.className = "streak-warn";
  el.innerHTML = `<div class="sw-text"><strong>Your ${summary.streak}-day streak ends tonight</strong>
    <span>${left} more puzzle${left === 1 ? "" : "s"} to keep it alive.</span></div>
    <button type="button" class="sw-go">Solve puzzles</button>
    <button type="button" class="sw-x" aria-label="Dismiss">×</button>`;
  el.querySelector(".sw-go").addEventListener("click", () => go("puzzles"));
  el.querySelector(".sw-x").addEventListener("click", () => {
    store.set(DISMISS_KEY, today);
    el.remove();
  });
  host.before(el);
}

// ------------------------------------------------------------ next / previous mistake
const BAD = new Set(["inaccuracy", "mistake", "blunder"]);

// api: { getClasses(): string[], getPly(): number, goTo(ply): void }
export function initMistakeNav(api) {
  const undo = document.getElementById("analyse-btn-undo");
  const row = undo?.parentElement;
  if (!row || document.getElementById("analyse-btn-prev-mistake")) return;

  const mk = (id, text) => {
    const b = document.createElement("button");
    b.type = "button";
    b.id = id;
    b.className = "mistake-nav-btn";
    b.textContent = text;
    return b;
  };
  const prev = mk("analyse-btn-prev-mistake", "Prev mistake");
  const next = mk("analyse-btn-next-mistake", "Next mistake");
  row.after(
    Object.assign(document.createElement("div"), {
      className: "buttons analyse-mistake-buttons",
    }),
  );
  const wrap = row.nextElementSibling;
  wrap.append(prev, next);

  const find = (dir) => {
    const classes = api.getClasses() || [];
    const from = api.getPly();
    for (let p = from + dir; p >= 1 && p < classes.length; p += dir) {
      if (BAD.has(classes[p])) return p;
    }
    return null;
  };
  const go = (dir) => {
    const classes = api.getClasses() || [];
    if (!classes.some(Boolean)) {
      toast({
        title: "Run the game review first",
        text: "Inaccuracies, mistakes and blunders show up once the analysis has finished.",
        kind: "info",
      });
      return;
    }
    const p = find(dir);
    if (p == null) {
      toast({
        title: dir > 0 ? "No more mistakes" : "No earlier mistakes",
        kind: "info",
      });
      return;
    }
    api.goTo(p);
  };
  prev.addEventListener("click", () => go(-1));
  next.addEventListener("click", () => go(1));
}

// ------------------------------------------------------------ global
export function initPolish() {
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-es-go]");
    if (!b) return;
    const page = b.dataset.esGo;
    document.querySelector(`[data-go="${page}"]`)?.click() ||
      document.querySelector(`.nav-link[href="#${page}"]`)?.click();
  });
}
