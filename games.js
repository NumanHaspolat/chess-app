// Profile > Games: the history of your finished online games.
// Records live in gameHistory/{uid}/games/{gameId} (written by online.js when a game ends, private to the player).
// Everything here is display: filters, stats, a form strip, expandable rows with the move list, Analyse / PGN / Delete.
const SPEEDS = [
  ["bullet", "Bullet"],
  ["blitz", "Blitz"],
  ["rapid", "Rapid"],
  ["classical", "Classic"],
];
const PAGE = 30;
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
const avatar = (name) => {
  let h = 0;
  for (const ch of name || "?") h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `<span class="gm-av" style="--av:${AV[h % AV.length]}">${esc([...(name || "?").trim()][0]?.toUpperCase() || "?")}</span>`;
};

// The list UI. Used for my own Profile > Games tab and (readonly) for other players' profiles.
export function createGames(root, api, opts = {}) {
  const ro = !!opts.readonly;
  let rows = [];
  let last = null;
  let more = false;
  let state = "idle"; // idle | loading | ready | guest | error
  let f = { mode: "all", speed: "all" };
  let open = null;
  let busy = false;

  // ---- helpers
  const mine = (r) => {
    const w = r.color === "w";
    return {
      opp: w ? r.bName : r.wName,
      oppR: w ? r.bRating : r.wRating,
      oppUid: w ? r.bUid : r.wUid,
      myR: w ? r.wRating : r.bRating,
    };
  };
  const outcome = (r) =>
    r.result === "1/2-1/2"
      ? "d"
      : (r.result === "1-0") === (r.color === "w")
        ? "w"
        : "l";
  const reasonText = (r) => {
    const o = outcome(r);
    switch (r.reason) {
      case "checkmate":
        return o === "w" ? "Checkmate: you won" : "Checkmate: you lost";
      case "resign":
        return o === "w" ? "Opponent resigned" : "You resigned";
      case "timeout":
        return o === "w" ? "Opponent ran out of time" : "You ran out of time";
      case "agreed":
        return "Draw agreed";
      case "stalemate":
        return "Stalemate";
      case "repetition":
        return "Draw by repetition";
      case "insufficient":
        return "Insufficient material";
      case "fifty":
        return "50-move rule";
      default:
        return "Game over";
    }
  };
  const tcText = (r) =>
    `${r.base % 60 === 0 ? r.base / 60 : (r.base / 60).toFixed(1)}+${r.inc}`;
  const speedLabel = (id) => SPEEDS.find((s) => s[0] === id)?.[1] || id;
  const when = (ms) => {
    if (!ms) return "";
    const d = new Date(ms);
    const now = new Date();
    const same = d.toDateString() === now.toDateString();
    const y = new Date(now - 864e5).toDateString() === d.toDateString();
    const hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    if (same) return `Today, ${hm}`;
    if (y) return `Yesterday, ${hm}`;
    return (
      d.toLocaleDateString([], {
        day: "numeric",
        month: "short",
        year: d.getFullYear() === now.getFullYear() ? undefined : "numeric",
      }) + `, ${hm}`
    );
  };
  const shown = () =>
    rows.filter(
      (r) =>
        (f.mode === "all" || (f.mode === "rated") === !!r.rated) &&
        (f.speed === "all" || r.cat === f.speed),
    );

  function clkTag(ms) {
    const t = Math.max(0, Math.round(ms / 100));
    const s = Math.floor(t / 10);
    return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}.${t % 10}`;
  }
  function sanList(r, clk = false) {
    try {
      const c = new api.Chess();
      (r.moves || []).forEach((u, i) => {
        c.move({
          from: u.slice(0, 2),
          to: u.slice(2, 4),
          promotion: u[4] || undefined,
        });
        if (clk && Number.isFinite(r.ct?.[i]))
          c.setComment?.(`[%clk ${clkTag(r.ct[i])}]`);
      });
      return c;
    } catch {
      return null;
    }
  }

  function accOf(r) {
    if (ro) return null; // başkasının maçı için sadece kendi analizlerim var
    try {
      const sig = (sanList(r)?.history() || []).join(" ");
      let h = 5381;
      for (let i = 0; i < sig.length; i++)
        h = ((h << 5) + h + sig.charCodeAt(i)) | 0;
      const a = JSON.parse(localStorage.getItem("cx-game-acc") || "{}")[h]?.[
        r.color
      ];
      return typeof a === "number" ? Math.round(a) : null;
    } catch {
      return null;
    }
  }

  function pgnOf(r) {
    const c = sanList(r, true);
    if (!c) return "";
    c.setHeader("Event", `Chexel online ${r.rated ? "rated" : "casual"}`);
    c.setHeader(
      "Date",
      new Date(r.t || Date.now()).toISOString().slice(0, 10).replace(/-/g, "."),
    );
    c.setHeader("White", r.wName || "White");
    c.setHeader("Black", r.bName || "Black");
    if (Number.isInteger(r.wRating)) c.setHeader("WhiteElo", String(r.wRating));
    if (Number.isInteger(r.bRating)) c.setHeader("BlackElo", String(r.bRating));
    c.setHeader("Result", r.result);
    c.setHeader("TimeControl", `${r.base}+${r.inc}`);
    return c.pgn();
  }

  // ---- views
  function statsHtml(list) {
    const n = list.length;
    const w = list.filter((r) => outcome(r) === "w").length;
    const d = list.filter((r) => outcome(r) === "d").length;
    const l = n - w - d;
    const rate = n ? Math.round(((w + d / 2) / n) * 100) : 0;
    const net = list.reduce(
      (a, r) => a + (Number.isInteger(r.delta) ? r.delta : 0),
      0,
    );
    const form = list
      .slice(0, 12)
      .map(
        (r) => `<i class="gm-f ${outcome(r)}" title="${esc(mine(r).opp)}"></i>`,
      )
      .join("");
    const pct = (x) => (n ? (x / n) * 100 : 0).toFixed(1);
    return `<div class="gm-stats">
      <div class="gm-tile"><span>Games</span><strong>${n}</strong></div>
      <div class="gm-tile"><span>Score</span><strong>${n ? rate + "%" : "–"}</strong></div>
      <div class="gm-tile"><span>Rating change</span><strong class="${net > 0 ? "up" : net < 0 ? "down" : ""}">${net > 0 ? "+" : net < 0 ? "−" : ""}${Math.abs(net)}</strong></div>
      <div class="gm-tile wide"><span>Record</span>
        <div class="gm-bar" aria-hidden="true"><b class="w" style="width:${pct(w)}%"></b><b class="d" style="width:${pct(d)}%"></b><b class="l" style="width:${pct(l)}%"></b></div>
        <small><em class="w">${w} wins</em> · <em class="d">${d} draws</em> · <em class="l">${l} losses</em></small></div>
      ${form ? `<div class="gm-tile wide"><span>Last games</span><div class="gm-form">${form}</div></div>` : ""}
    </div>`;
  }

  const CAT_COLOR = {
    bullet: "#ff6b3d",
    blitz: "#ffc928",
    rapid: "#2fb85a",
    classical: "#3fb6f5",
  };
  function graphHtml() {
    const lines = [];
    for (const [id, label] of SPEEDS) {
      if (f.speed !== "all" && f.speed !== id) continue;
      const g = rows
        .filter((r) => r.cat === id && r.rated && Number.isInteger(r.after))
        .sort((a, b) => a.t - b.t);
      if (!g.length) continue;
      const vals = [
        g[0].after - (Number.isInteger(g[0].delta) ? g[0].delta : 0),
      ];
      g.forEach((r) => vals.push(r.after));
      lines.push({ id, label, vals });
    }
    if (!lines.length) return "";
    const all = lines.flatMap((l) => l.vals);
    const lo = Math.min(...all);
    const hi = Math.max(...all);
    const span = Math.max(1, hi - lo);
    const path = (vals) =>
      vals
        .map(
          (v, i) =>
            `${((i / Math.max(1, vals.length - 1)) * 300).toFixed(1)},${(80 - ((v - lo) / span) * 70).toFixed(1)}`,
        )
        .join(" ");
    const svg = lines
      .map(
        (l) =>
          `<polyline points="${path(l.vals)}" fill="none" stroke="${CAT_COLOR[l.id]}" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/>`,
      )
      .join("");
    const leg = lines
      .map((l) => {
        const now = l.vals[l.vals.length - 1];
        const ch = now - l.vals[0];
        return `<span style="--c:${CAT_COLOR[l.id]}"><i></i>${l.label} <b>${now}</b> <em class="${ch > 0 ? "up" : ch < 0 ? "down" : ""}">${ch > 0 ? "+" : ch < 0 ? "−" : ""}${Math.abs(ch)}</em></span>`;
      })
      .join("");
    return `<div class="gm-graph"><h4>Rating history</h4>
      <svg viewBox="0 0 300 90" preserveAspectRatio="none" role="img" aria-label="Rating history">${svg}</svg>
      <div class="gm-range"><span>${lo}</span><span>${hi}</span></div>
      <div class="gm-leg">${leg}</div></div>`;
  }

  function filtersHtml() {
    const chip = (grp, v, label, cls = "") =>
      `<button type="button" class="gm-chip ${cls}${f[grp] === v ? " on" : ""}" data-gm="${grp}" data-v="${v}">${label}</button>`;
    return `<div class="gm-filters">
      <div class="gm-chips">${chip("mode", "all", "All")}${chip("mode", "rated", "Rated")}${chip("mode", "casual", "Casual")}</div>
      <div class="gm-chips">${chip("speed", "all", "Any speed")}${SPEEDS.map(([id, l]) => chip("speed", id, l, `cat-${id}`)).join("")}</div>
    </div>`;
  }
  function rowHtml(r) {
    const o = outcome(r);
    const { opp, oppR, oppUid, myR } = mine(r);
    const link = oppUid
      ? ` data-profile="${esc(oppUid)}" data-pname="${esc(opp)}"`
      : "";
    const delta = Number.isInteger(r.delta)
      ? `<span class="gm-delta ${r.delta > 0 ? "up" : r.delta < 0 ? "down" : ""}">${r.delta >= 0 ? "+" : "−"}${Math.abs(r.delta)}${Number.isInteger(r.after) ? ` <small>→ ${r.after}</small>` : ""}</span>`
      : "";
    const isOpen = open === r.id;
    return `<li class="gm-row ${o}${isOpen ? " open" : ""}" data-id="${esc(r.id)}">
      <button type="button" class="gm-main" data-gm="toggle" aria-expanded="${isOpen}">
        <span class="gm-res ${o}">${o === "w" ? "Win" : o === "l" ? "Loss" : "Draw"}</span>
        ${avatar(opp)}
        <span class="gm-who"><b${link ? ` class="pf-link"${link}` : ""}>${esc(opp)}${Number.isInteger(oppR) ? ` <em>${oppR}</em>` : ""}</b>
          <small>${esc(reasonText(r))}</small></span>
        <span class="gm-meta"><span class="gm-chip2 cat-${esc(r.cat)}">${esc(tcText(r))} · ${esc(speedLabel(r.cat))}</span>
          <small>${r.rated ? "Rated" : "Casual"} · ${Math.ceil((r.moves?.length || 0) / 2)} moves${accOf(r) != null ? ` · <span class="gm-acc">${accOf(r)}%</span>` : ""}</small></span>
        <span class="gm-right">${delta}<small>${esc(when(r.t))}</small></span>
        <span class="gm-chev" aria-hidden="true">›</span>
      </button>
      ${isOpen ? detailHtml(r) : ""}
    </li>`;
  }
  function detailHtml(r) {
    const c = sanList(r);
    const san = c ? c.history() : [];
    let line = "";
    for (let i = 0; i < san.length; i += 2)
      line += `<span class="gm-mv"><i>${i / 2 + 1}.</i> ${esc(san[i])} ${esc(san[i + 1] || "")}</span>`;
    return `<div class="gm-detail">
      <div class="gm-moves">${line || "<em>No moves</em>"}</div>
      <div class="gm-acts">
        <button type="button" class="gm-primary" data-gm="analyse">Analyse game</button>
        <button type="button" data-gm="copy">Copy PGN</button>
        ${ro ? "" : '<button type="button" class="gm-danger" data-gm="delete">Delete</button>'}
      </div>
    </div>`;
  }

  function paint() {
    if (state === "guest" && !ro) {
      root.innerHTML = `<div class="gm-empty"><strong>Your game history</strong><p>Sign in to keep a history of your online games and analyse them later.</p></div>`;
      return;
    }
    if (state === "loading" && !rows.length) {
      root.innerHTML = `<div class="gm-skel"><i></i><i></i><i></i></div>`;
      return;
    }
    if (state === "error") {
      root.innerHTML = `<div class="gm-empty"><strong>History unavailable</strong><p>It could not be loaded. Publish the latest Firestore rules and try again.</p><button type="button" data-gm="retry">Try again</button></div>`;
      return;
    }
    if (!rows.length) {
      root.innerHTML = ro
        ? `<div class="gm-empty"><strong>No games yet</strong><p>This player has no saved online games yet.</p></div>`
        : `<div class="gm-empty"><strong>No games yet</strong><p>Finished online games appear here, with their moves, so you can analyse them.</p><button type="button" class="gm-primary" data-gm="play">Play online</button></div>`;
      return;
    }
    const list = shown();
    root.innerHTML = `${statsHtml(list)}${graphHtml()}${filtersHtml()}
      ${list.length ? `<ul class="gm-list">${list.map(rowHtml).join("")}</ul>` : `<p class="gm-none">No games match these filters.</p>`}
      ${more ? `<button type="button" class="gm-more" data-gm="more">${busy ? "Loading…" : "Show more"}</button>` : ""}`;
  }

  async function load(reset) {
    if (busy) return;
    busy = true;
    if (reset) {
      state = "loading";
      paint();
    }
    try {
      if (!ro && !api.signedIn()) {
        state = "guest";
        rows = [];
        return;
      }
      const res = await api.list(reset ? null : last, PAGE);
      if (res.guest) {
        state = "guest";
        rows = [];
        return;
      }
      rows = reset ? res.rows : rows.concat(res.rows);
      last = res.last;
      more = res.more;
      state = "ready";
    } catch (e) {
      console.warn("[games] load failed", e?.code || e);
      state = "error";
    } finally {
      busy = false;
      paint();
    }
  }

  root.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-gm]");
    if (!b) return;
    const a = b.dataset.gm;
    const row = b.closest(".gm-row");
    const r = row ? rows.find((x) => x.id === row.dataset.id) : null;
    if (a === "mode" || a === "speed") {
      f[a] = b.dataset.v;
      open = null;
      paint();
    } else if (a === "toggle" && r) {
      open = open === r.id ? null : r.id;
      paint();
      if (open)
        root
          .querySelector(".gm-row.open")
          ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } else if (a === "analyse" && r) {
      const pgn = pgnOf(r);
      if (pgn)
        api.analyse(
          pgn,
          r.color,
          r.wName,
          r.bName,
          r.color === "w" ? r.wName : r.bName,
        );
    } else if (a === "copy" && r) {
      try {
        await navigator.clipboard.writeText(pgnOf(r));
        b.textContent = "Copied!";
        setTimeout(() => (b.textContent = "Copy PGN"), 1400);
      } catch {}
    } else if (a === "delete" && r) {
      if (!confirm("Remove this game from your history?")) return;
      try {
        await api.remove(r.id);
        rows = rows.filter((x) => x.id !== r.id);
        open = null;
        paint();
      } catch {
        alert("Could not delete it right now.");
      }
    } else if (a === "more") load(false);
    else if (a === "retry") load(true);
    else if (a === "play") api.play?.();
  });

  return { load: () => load(true) };
}

// my own Profile > Games tab
export function initGames(api) {
  const pane = document.querySelector('[data-pane="games"]');
  const root = pane?.querySelector("#games-root");
  if (!pane || !root) return;
  const g = createGames(root, api);
  // load whenever the tab becomes visible (cheap: one page of 30 small documents)
  const refresh = () => {
    if (!pane.hidden && pane.offsetParent !== null) g.load();
  };
  new MutationObserver(refresh).observe(pane, {
    attributes: true,
    attributeFilter: ["hidden"],
  });
  // keep the active tab visible in the scrollable tab bar (phones)
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.(".profile-tab");
    if (t)
      setTimeout(
        () =>
          t.scrollIntoView({
            inline: "center",
            block: "nearest",
            behavior: "smooth",
          }),
        30,
      );
  });
  refresh();
}
