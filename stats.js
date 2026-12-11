// Account statistics for Chexel: the four online rating chips and a detailed "Stats" pane.
// Used by my own Profile (new Stats tab) and by the profile sheet of other players.
//  - game stats are computed from the player's gameHistory records (last 200 games), no engine needed
//  - mistake stats come from games the player analysed: main.js calls saveGameAnalysis() after a review,
//    public-profile.js publishes analysisSummary() inside profiles/{uid}.stats.analysis so others can see it
const SPEEDS = [
  ["bullet", "Bullet"],
  ["blitz", "Blitz"],
  ["rapid", "Rapid"],
  ["classical", "Classic"],
];
const PLACEMENT = 5;
const KEY = "cx-game-an";
const KEEP = 300;
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

// ---------------------------------------------------------------- rating chips
export function ratingChipsHtml(R) {
  return SPEEDS.map(([id, label]) => {
    const r = R?.[id];
    const tag = r
      ? `${r.rating}${(r.games || 0) < PLACEMENT ? "?" : ""}`
      : "1500?";
    return `<span class="pf-r cat-${id}"><small>${label}</small><b>${tag}</b></span>`;
  }).join("");
}

// ---------------------------------------------------------------- analysis storage (mistake stats)
const CLASSES = [
  ["brilliant", "Brilliant", "#26c9c3"],
  ["great", "Great", "#3fa7f3"],
  ["best", "Best", "#7fd35a"],
  ["excellent", "Excellent", "#96bc4b"],
  ["good", "Good", "#a8b0a0"],
  ["inaccuracy", "Inaccuracy", "#f7c631"],
  ["mistake", "Mistake", "#e68f2d"],
  ["blunder", "Blunder", "#ca3431"],
];
const PHASES = [
  ["o", "Opening"],
  ["m", "Middlegame"],
  ["e", "Endgame"],
];
const VAL = { n: 3, b: 3, r: 5, q: 9 };

// o = opening (first 10 moves), e = endgame (little material left), m = everything between
export function phaseKey(fen) {
  try {
    const [place, , , , , full] = String(fen).split(" ");
    if (Number(full) <= 10) return "o";
    let npm = 0;
    for (const ch of place) npm += VAL[ch.toLowerCase()] || 0;
    return npm <= 24 ? "e" : "m";
  } catch {
    return "m";
  }
}

export function readLocalAnalysis() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

// plies: [{ color, cls, acc (0-100), fen (position before the move) }]; only the moves of `colour` count
export function saveGameAnalysis(sig, plies, colour, accuracy) {
  try {
    const mine = plies.filter((p) => p.color === colour);
    if (!mine.length || !Number.isFinite(accuracy)) return;
    const k = {};
    const ph = { o: [0, 0], m: [0, 0], e: [0, 0] };
    for (const p of mine) {
      k[p.cls] = (k[p.cls] || 0) + 1;
      const f = phaseKey(p.fen);
      ph[f][0]++;
      ph[f][1] += Number.isFinite(p.acc) ? p.acc : 0;
    }
    let h = 5381;
    const text = `${colour}|${sig}`;
    for (let i = 0; i < text.length; i++)
      h = ((h << 5) + h + text.charCodeAt(i)) | 0;
    const map = readLocalAnalysis();
    map[h] = { t: Date.now(), c: colour, n: mine.length, acc: accuracy, k, ph };
    const keys = Object.keys(map);
    if (keys.length > KEEP)
      keys
        .sort((a, b) => (map[a].t || 0) - (map[b].t || 0))
        .slice(0, keys.length - KEEP)
        .forEach((x) => delete map[x]);
    localStorage.setItem(KEY, JSON.stringify(map));
    window.dispatchEvent(new Event("cxess:progress")); // lets public-profile.js refresh the public summary
  } catch {}
}

// small summary that is safe to publish: totals over the analysed games
export function analysisSummary(map = readLocalAnalysis()) {
  const list = Object.values(map || {})
    .filter((e) => e && Number.isFinite(e.acc))
    .sort((a, b) => (b.t || 0) - (a.t || 0))
    .slice(0, KEEP);
  if (!list.length) return null;
  const k = {};
  const ph = { o: [0, 0], m: [0, 0], e: [0, 0] };
  let acc = 0;
  let moves = 0;
  for (const e of list) {
    acc += e.acc;
    moves += e.n || 0;
    for (const [c] of CLASSES) k[c] = (k[c] || 0) + (e.k?.[c] || 0);
    for (const p of ["o", "m", "e"]) {
      ph[p][0] += e.ph?.[p]?.[0] || 0;
      ph[p][1] += e.ph?.[p]?.[1] || 0;
    }
  }
  const out = {
    n: list.length,
    acc: Math.round((acc / list.length) * 10) / 10,
    moves,
    k,
    ph: {},
  };
  for (const p of ["o", "m", "e"])
    out.ph[p] = [
      ph[p][0],
      ph[p][0] ? Math.round((ph[p][1] / ph[p][0]) * 10) / 10 : null,
    ];
  return out;
}

// ---------------------------------------------------------------- game stats from gameHistory rows
const outcome = (r) =>
  r.result === "1/2-1/2"
    ? "d"
    : (r.result === "1-0") === (r.color === "w")
      ? "w"
      : "l";
const score = (w, d, n) => (n ? Math.round(((w + d / 2) / n) * 100) : 0);
const tone = (p) => (p >= 60 ? "good" : p >= 45 ? "mid" : "bad");
const tally = () => ({ w: 0, d: 0, l: 0, n: 0 });
const add = (t, o) => {
  t[o]++;
  t.n++;
};

function openingFamily(r, openingOf, Chess, cache) {
  const key = (r.moves || []).slice(0, 14).join(",");
  if (cache.has(key)) return cache.get(key);
  let fam = null;
  try {
    if (openingOf && Chess) {
      const c = new Chess();
      const san = [];
      for (const u of (r.moves || []).slice(0, 14)) {
        const m = c.move({
          from: u.slice(0, 2),
          to: u.slice(2, 4),
          promotion: u[4] || undefined,
        });
        san.push(m.san);
      }
      let name = null;
      for (let n = san.length; n >= 2 && !name; n--)
        name = openingOf(san.slice(0, n))?.name || null;
      if (name) fam = name.split(":")[0].split(",")[0].trim();
    }
  } catch {}
  cache.set(key, fam);
  return fam;
}

export function computeStats(rows, { openingOf, Chess } = {}) {
  const all = tally();
  const byColor = { w: tally(), b: tally() };
  const bySpeed = {};
  const wins = {};
  const losses = {};
  const ops = { w: new Map(), b: new Map() };
  const cache = new Map();
  const chrono = [...rows].sort((a, b) => (a.t || 0) - (b.t || 0));
  let plies = 0;
  let oppSum = 0;
  let oppN = 0;
  let bestWin = null;
  let run = 0;
  let bestRun = 0;
  const DAYS = 14;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = new Array(DAYS).fill(0);

  for (const r of chrono) {
    const o = outcome(r);
    add(all, o);
    add(byColor[r.color === "b" ? "b" : "w"], o);
    const cat = r.cat || "blitz";
    const s = (bySpeed[cat] ||= { ...tally(), peak: 0, low: 1e9, now: null });
    add(s, o);
    if (r.rated && Number.isInteger(r.after)) {
      s.peak = Math.max(s.peak, r.after);
      s.low = Math.min(s.low, r.after);
      s.now = r.after;
    }
    plies += Math.ceil((r.moves?.length || 0) / 2);
    const opp = r.color === "w" ? r.bRating : r.wRating;
    if (Number.isInteger(opp)) {
      oppSum += opp;
      oppN++;
      if (o === "w" && (!bestWin || opp > bestWin.rating))
        bestWin = {
          rating: opp,
          name: r.color === "w" ? r.bName : r.wName,
        };
    }
    const why =
      r.reason === "checkmate" ||
      r.reason === "resign" ||
      r.reason === "timeout"
        ? r.reason
        : "other";
    if (o === "w") wins[why] = (wins[why] || 0) + 1;
    if (o === "l") losses[why] = (losses[why] || 0) + 1;
    run = o === "w" ? run + 1 : 0;
    bestRun = Math.max(bestRun, run);

    const fam = openingFamily(r, openingOf, Chess, cache);
    const m = ops[r.color === "b" ? "b" : "w"];
    const key = fam || "Other lines";
    if (!m.has(key)) m.set(key, { name: key, named: !!fam, ...tally() });
    add(m.get(key), o);

    if (r.t) {
      const d = new Date(r.t);
      d.setHours(0, 0, 0, 0);
      const ago = Math.round((today - d) / 864e5);
      if (ago >= 0 && ago < DAYS) days[DAYS - 1 - ago]++;
    }
  }
  // current streak: how many of the newest games share the same result
  let streak = { o: "", n: 0 };
  for (let i = chrono.length - 1; i >= 0; i--) {
    const o = outcome(chrono[i]);
    if (!streak.o) streak = { o, n: 1 };
    else if (o === streak.o) streak.n++;
    else break;
  }
  const list = (m) =>
    [...m.values()].sort((a, b) => b.n - a.n || b.w - a.w).slice(0, 6);
  const named = [...ops.w.values(), ...ops.b.values()].filter(
    (x) => x.named && x.n >= 3,
  );
  const scored = (x) => ({ ...x, score: score(x.w, x.d, x.n) });
  const ranked = named.map(scored).sort((a, b) => b.score - a.score);
  return {
    all,
    byColor,
    bySpeed,
    wins,
    losses,
    plies,
    avgMoves: all.n ? Math.round(plies / all.n) : 0,
    avgOpp: oppN ? Math.round(oppSum / oppN) : null,
    bestWin,
    bestRun,
    streak,
    days,
    openings: { w: list(ops.w), b: list(ops.b) },
    bestOpening: ranked[0] || null,
    worstOpening: ranked.length > 1 ? ranked[ranked.length - 1] : null,
  };
}

// ---------------------------------------------------------------- html
const bar = (w, d, l) => {
  const n = w + d + l || 1;
  const p = (x) => ((x / n) * 100).toFixed(1);
  return `<div class="gm-bar" aria-hidden="true"><b class="w" style="width:${p(w)}%"></b><b class="d" style="width:${p(d)}%"></b><b class="l" style="width:${p(l)}%"></b></div>`;
};
const tile = (label, value, sub = "", cls = "") =>
  `<div class="st-tile ${cls}"><span>${label}</span><strong>${value}</strong>${sub ? `<small>${sub}</small>` : ""}</div>`;

function endingsHtml(title, map, color) {
  const labels = {
    checkmate: "Checkmate",
    resign: "Resignation",
    timeout: "On time",
    other: "Other",
  };
  const total = Object.values(map).reduce((a, b) => a + b, 0);
  if (!total) return "";
  const shade = { checkmate: 1, resign: 0.7, timeout: 0.45, other: 0.25 };
  const parts = Object.keys(labels)
    .filter((k) => map[k])
    .map(
      (k) =>
        `<i style="width:${((map[k] / total) * 100).toFixed(1)}%;opacity:${shade[k]}" title="${labels[k]}"></i>`,
    )
    .join("");
  const legend = Object.keys(labels)
    .filter((k) => map[k])
    .map((k) => `<span>${labels[k]} <b>${map[k]}</b></span>`)
    .join("");
  return `<div class="st-end"><h5>${title} <em>${total}</em></h5><div class="st-stack ${color}">${parts}</div><div class="st-leg">${legend}</div></div>`;
}

function openingRows(list) {
  if (!list.length)
    return `<p class="st-none">No games with this colour yet.</p>`;
  return list
    .map((o) => {
      const p = score(o.w, o.d, o.n);
      return `<div class="st-op"><div class="st-op-h"><b>${esc(o.name)}</b><span class="st-sc ${tone(p)}">${p}%</span></div>
      ${bar(o.w, o.d, o.l)}<small>${o.n} ${o.n === 1 ? "game" : "games"} · ${o.w}W ${o.d}D ${o.l}L</small></div>`;
    })
    .join("");
}

function analysisHtml(a, own) {
  if (!a || !a.n)
    return `<section class="st-card"><h4>Mistake analysis</h4><p class="st-none">${
      own
        ? "Analyse your games on the Analyse page and your mistakes will be broken down here."
        : "This player has not analysed any of their games yet."
    }</p></section>`;
  const k = a.k || {};
  const per = (c) => ((k[c] || 0) / a.n).toFixed(1);
  const segs = CLASSES.filter(([c]) => k[c])
    .map(
      ([c, label, col]) =>
        `<i style="width:${(((k[c] || 0) / (a.moves || 1)) * 100).toFixed(2)}%;background:${col}" title="${label}: ${k[c]}"></i>`,
    )
    .join("");
  const leg = CLASSES.filter(([c]) => k[c])
    .map(
      ([c, label, col]) =>
        `<span><i style="background:${col}"></i>${label} <b>${k[c]}</b></span>`,
    )
    .join("");
  const ph = PHASES.map(([id, label]) => ({
    id,
    label,
    n: a.ph?.[id]?.[0] || 0,
    acc: a.ph?.[id]?.[1],
  }));
  const usable = ph.filter((p) => p.n >= 8 && Number.isFinite(p.acc));
  const weakest =
    usable.length > 1 ? usable.reduce((m, p) => (p.acc < m.acc ? p : m)) : null;
  const phases = ph
    .map(
      (p) =>
        `<div class="st-ph${weakest?.id === p.id ? " weak" : ""}"><span>${p.label}</span><div class="st-track"><i style="width:${Number.isFinite(p.acc) ? p.acc : 0}%"></i></div><b>${Number.isFinite(p.acc) ? p.acc.toFixed(0) + "%" : "–"}</b></div>`,
    )
    .join("");
  const tip = weakest
    ? `<p class="st-tip">Most of the accuracy is lost in the <b>${weakest.label.toLowerCase()}</b> (${weakest.acc.toFixed(0)}%).</p>`
    : "";
  return `<section class="st-card"><h4>Mistake analysis <em>${a.n} analysed ${a.n === 1 ? "game" : "games"}</em></h4>
    <div class="st-tiles">${tile("Average accuracy", `${a.acc.toFixed(1)}%`)}${tile("Blunders / game", per("blunder"), "", Number(per("blunder")) >= 1 ? "bad" : "")}${tile("Mistakes / game", per("mistake"))}${tile("Brilliant moves", k.brilliant || 0, "", k.brilliant ? "good" : "")}</div>
    <h5>Accuracy by phase</h5><div class="st-phases">${phases}</div>${tip}
    <h5>Every analysed move</h5><div class="st-stack classes">${segs}</div><div class="st-leg">${leg}</div></section>`;
}

export function statsHtml(
  rows,
  analysis,
  { own = false, openingOf, Chess } = {},
) {
  if (!rows.length)
    return `<div class="gm-empty"><strong>No games yet</strong><p>${
      own
        ? "Play online games and your results, openings and rating trends will show up here."
        : "This player has no saved online games yet."
    }</p></div>${analysisHtml(analysis, own)}`;
  const s = computeStats(rows, { openingOf, Chess });
  const A = s.all;
  const sc = score(A.w, A.d, A.n);
  const speeds = SPEEDS.filter(([id]) => s.bySpeed[id])
    .map(([id, label]) => {
      const x = s.bySpeed[id];
      const p = score(x.w, x.d, x.n);
      return `<div class="st-sp cat-${id}"><span class="st-sp-n">${label}</span>${bar(x.w, x.d, x.l)}<span class="st-sp-g">${x.n} games</span><b class="st-sc ${tone(p)}">${p}%</b>${x.peak ? `<small>peak ${x.peak}${x.now ? ` · now ${x.now}` : ""}</small>` : "<small>unrated</small>"}</div>`;
    })
    .join("");
  const side = (c, label) => {
    const t = s.byColor[c];
    const p = score(t.w, t.d, t.n);
    return `<div class="st-side"><span class="st-dot ${c}"></span><div><small>As ${label}</small><strong class="${t.n ? tone(p) : ""}">${t.n ? p + "%" : "–"}</strong><em>${t.w}W ${t.d}D ${t.l}L</em></div></div>`;
  };
  const max = Math.max(1, ...s.days);
  const act = s.days
    .map(
      (n, i) =>
        `<i style="height:${n ? Math.max(8, (n / max) * 100) : 3}%" class="${n ? "on" : ""}" title="${n} ${n === 1 ? "game" : "games"}"></i>`,
    )
    .join("");
  const hl = [];
  if (s.bestOpening && s.bestOpening.score >= 50)
    hl.push(
      `<span class="good">Strongest: <b>${esc(s.bestOpening.name)}</b> ${s.bestOpening.score}% in ${s.bestOpening.n} games</span>`,
    );
  if (s.worstOpening && s.worstOpening.score < 50)
    hl.push(
      `<span class="bad">Needs work: <b>${esc(s.worstOpening.name)}</b> ${s.worstOpening.score}% in ${s.worstOpening.n} games</span>`,
    );
  if (s.bestWin)
    hl.push(
      `<span>Best win: <b>${esc(s.bestWin.name)}</b> (${s.bestWin.rating})</span>`,
    );
  const streak = s.streak.n
    ? `${s.streak.n} ${s.streak.o === "w" ? "W" : s.streak.o === "l" ? "L" : "D"}`
    : "–";
  return `
    <div class="st-tiles">
      ${tile("Games", A.n, `last ${rows.length} loaded`)}
      ${tile("Score", `${sc}%`, `${A.w}W ${A.d}D ${A.l}L`, tone(sc))}
      ${tile("Best win streak", s.bestRun)}
      ${tile("Current streak", streak, "", s.streak.o === "w" ? "good" : s.streak.o === "l" ? "bad" : "")}
      ${tile("Avg game length", `${s.avgMoves} moves`)}
      ${tile("Avg opponent", s.avgOpp ?? "–")}
    </div>
    ${hl.length ? `<div class="st-hl">${hl.join("")}</div>` : ""}
    <section class="st-card"><h4>By colour</h4><div class="st-sides">${side("w", "White")}${side("b", "Black")}</div></section>
    <section class="st-card"><h4>By speed</h4><div class="st-speeds">${speeds}</div></section>
    <section class="st-card"><h4>How games end</h4>${endingsHtml("Wins", s.wins, "w") || ""}${endingsHtml("Losses", s.losses, "l") || ""}${!Object.keys(s.wins).length && !Object.keys(s.losses).length ? '<p class="st-none">Only draws so far.</p>' : ""}</section>
    <section class="st-card"><h4>Openings as White</h4>${openingRows(s.openings.w)}</section>
    <section class="st-card"><h4>Openings as Black</h4>${openingRows(s.openings.b)}</section>
    ${analysisHtml(analysis, own)}
    <section class="st-card"><h4>Last 14 days</h4><div class="st-act">${act}</div></section>`;
}

// ---------------------------------------------------------------- mount
// load(): async () => rows (newest first, up to 200); analysis: object | () => object | null
export function mountStats(
  root,
  { load, analysis, own = false, openingOf, Chess },
) {
  let rows = null;
  let at = 0; // when the games were loaded: a reopened tab reuses them for two minutes
  let busy = false;
  let an = typeof analysis === "function" ? null : (analysis ?? null);
  const getAn = () => (typeof analysis === "function" ? analysis() : an);
  const paint = () => {
    root.innerHTML = statsHtml(rows || [], getAn(), { own, openingOf, Chess });
  };
  async function run(force = false) {
    if (busy || (rows && !force && Date.now() - at < 120000)) {
      if (rows) paint();
      return;
    }
    busy = true;
    root.innerHTML = `<div class="gm-skel"><i></i><i></i><i></i></div>`;
    try {
      rows = await load();
      at = Date.now();
      paint();
    } catch (e) {
      console.warn("[stats] load failed", e?.code || e);
      root.innerHTML = `<div class="gm-empty"><strong>Stats unavailable</strong><p>They could not be loaded right now.</p></div>`;
    } finally {
      busy = false;
    }
  }
  return {
    load: (force) => run(force),
    setAnalysis: (a) => {
      an = a;
      if (rows) paint();
    },
  };
}
