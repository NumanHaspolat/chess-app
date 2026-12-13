// Report a player (chat, cheating, leaving games, name/picture, other) and a small admin queue.
//   reports/{from_against_gameId} = { from, fromName, against, againstName, gameId, reason, note, t, status: "open" }
//   admins/{uid}                  = anything: create it by hand in the Firebase console to make someone an admin
// Anything with data-report="<uid>" (+ data-rname, optional data-rgame) opens the report window.
import { toast } from "./src/toast.js";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  getDocs,
  collection,
  query,
  orderBy,
  limit,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const REASONS = [
  ["chat", "Abusive chat or name-calling"],
  ["cheat", "Cheating (engine help)"],
  ["leave", "Leaving or stalling games"],
  ["name", "Inappropriate name or picture"],
  ["other", "Something else"],
];
const REASON_LABEL = Object.fromEntries(REASONS);

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const clip = (s, n) =>
  String(s || "")
    .replace(/[<>]/g, "")
    .slice(0, n);
const dayKey = () =>
  `d${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`;
const ago = (ms) => {
  const m = Math.max(1, Math.round((Date.now() - ms) / 60000));
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
};

// api: getDb(), ready() -> uid, signedIn(), myName()
export function initReport(api) {
  let modal = null;
  let sending = false;
  let adminFor = null; // uid the admin check ran for
  let isAdmin = false;
  let adminLoaded = false;

  // ------------------------------------------------------------ report window
  function close() {
    modal?.remove();
    modal = null;
  }
  function open(against, name, gameId) {
    close();
    modal = document.createElement("div");
    modal.id = "rp-modal";
    modal.style.zIndex = String(
      (window.__cxZ = Math.max(window.__cxZ || 5000, 5000) + 1),
    );
    modal.innerHTML = `<div class="rp-card" role="dialog" aria-label="Report player">
      <button type="button" class="rp-x" data-rp="close" aria-label="Close">×</button>
      <h3>Report ${esc(name || "player")}</h3>
      <p class="rp-sub">Tell us what happened. A person looks at every report.</p>
      <div class="rp-reasons">${REASONS.map(
        ([k, t], i) =>
          `<label class="rp-opt"><input type="radio" name="rp-reason" value="${k}" ${i === 0 ? "checked" : ""} /><span>${esc(t)}</span></label>`,
      ).join("")}</div>
      <textarea class="rp-note" maxlength="300" rows="3" placeholder="Details (optional)"></textarea>
      <p class="rp-msg" role="status"></p>
      <button type="button" class="fr-go wide" data-rp="send">Send report</button>
    </div>`;
    document.body.appendChild(modal);
    modal.dataset.against = against;
    modal.dataset.name = name || "";
    modal.dataset.game = gameId || "";
  }
  async function send() {
    if (!modal || sending) return;
    const msg = modal.querySelector(".rp-msg");
    const against = modal.dataset.against;
    const name = modal.dataset.name;
    const gid = clip(modal.dataset.game, 24) || dayKey();
    const reason =
      modal.querySelector('input[name="rp-reason"]:checked')?.value || "other";
    const note = clip(modal.querySelector(".rp-note").value.trim(), 300);
    sending = true;
    msg.textContent = "Sending…";
    try {
      const uid = await api.ready();
      const db = api.getDb();
      if (!uid || !db) throw new Error("no account");
      if (uid === against) {
        msg.textContent = "That is you.";
        return;
      }
      await setDoc(doc(db, "reports", `${uid}_${against}_${gid}`), {
        from: uid,
        fromName: clip(api.myName(), 24) || "Player",
        against,
        againstName: clip(name, 24),
        gameId: gid,
        reason,
        note,
        t: serverTimestamp(),
        status: "open",
      });
      close();
      toast({
        title: "Report sent",
        text: "Thank you, we will take a look.",
        kind: "info",
      });
    } catch (e) {
      console.warn("[report] failed", e?.code || e);
      if (modal)
        msg.textContent =
          e?.code === "permission-denied"
            ? "You already reported this player for this game, or the rules are not published yet."
            : "Could not send. Try again in a moment.";
    } finally {
      sending = false;
    }
  }

  document.addEventListener(
    "click",
    (e) => {
      const t = e.target.closest?.("[data-report]");
      if (t) {
        e.preventDefault();
        e.stopPropagation();
        open(t.dataset.report, t.dataset.rname, t.dataset.rgame);
        return;
      }
      const a = e.target.closest?.("[data-rp]");
      if (a?.dataset.rp === "close") close();
      else if (a?.dataset.rp === "send") send();
      else if (modal && e.target === modal) close();
    },
    true,
  );
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modal) close();
  });

  // ------------------------------------------------------------ admin queue
  // The Admin tab only exists for accounts that have a document in admins/{uid}.
  async function checkAdmin() {
    if (!api.signedIn()) {
      adminFor = null;
      return setAdmin(false);
    }
    try {
      const uid = await api.ready();
      if (!uid || uid === adminFor) return;
      adminFor = uid;
      const s = await getDoc(doc(api.getDb(), "admins", uid));
      setAdmin(s.exists());
    } catch {
      setAdmin(false);
    }
  }
  function setAdmin(v) {
    isAdmin = v;
    if (!v) adminLoaded = false;
    document
      .querySelectorAll("[data-admin-tab]")
      .forEach((b) => (b.hidden = !v));
  }
  async function loadReports(force) {
    const root = document.getElementById("admin-root");
    if (!root || !isAdmin) return;
    if (adminLoaded && !force) return;
    root.innerHTML = `<div class="gm-skel"><i></i><i></i><i></i></div>`;
    try {
      const snap = await getDocs(
        query(
          collection(api.getDb(), "reports"),
          orderBy("t", "desc"),
          limit(100),
        ),
      );
      adminLoaded = true;
      const rows = snap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
        t: d.data().t?.toMillis?.() || 0,
      }));
      const open = rows.filter((r) => r.status === "open");
      const counts = {};
      for (const r of rows) counts[r.against] = (counts[r.against] || 0) + 1;
      const card = (
        r,
      ) => `<div class="rp-row ${r.status}" data-rid="${esc(r.id)}">
        <div class="rp-top"><span class="rp-reason ${esc(r.reason)}">${esc(REASON_LABEL[r.reason] || r.reason)}</span><small>${ago(r.t)}</small></div>
        <p><b class="pf-link" data-profile="${esc(r.against)}" data-pname="${esc(r.againstName)}">${esc(r.againstName || r.against)}</b>
          <em>reported by ${esc(r.fromName || "?")}</em>${counts[r.against] > 1 ? `<span class="rp-count">${counts[r.against]} reports</span>` : ""}</p>
        ${r.note ? `<blockquote>${esc(r.note)}</blockquote>` : ""}
        <small class="rp-game">${r.gameId?.startsWith("d") ? "no game" : `game ${esc(r.gameId)}`}</small>
        ${r.status === "open" ? `<div class="rp-acts"><button type="button" data-ra="resolved">Resolved</button><button type="button" data-ra="dismissed">Dismiss</button></div>` : `<small class="rp-done">${esc(r.status)}</small>`}
      </div>`;
      root.innerHTML = `<div class="rp-head"><b>${open.length} open</b><button type="button" class="fr-link" data-ra="refresh">Refresh</button></div>
        ${open.length ? open.map(card).join("") : `<div class="fr-empty"><strong>No open reports</strong></div>`}
        ${
          rows.length > open.length
            ? `<h4 class="rp-old">Handled</h4>${rows
                .filter((r) => r.status !== "open")
                .slice(0, 20)
                .map(card)
                .join("")}`
            : ""
        }`;
    } catch (e) {
      console.warn("[admin] load failed", e?.code || e);
      root.innerHTML = `<div class="gm-empty"><strong>Could not load reports</strong><p>${esc(e?.code || "")}</p></div>`;
    }
  }
  document.addEventListener("click", async (e) => {
    const b = e.target.closest?.("[data-ra]");
    if (!b || !isAdmin) return;
    if (b.dataset.ra === "refresh") return loadReports(true);
    const id = b.closest("[data-rid]")?.dataset.rid;
    if (!id) return;
    b.disabled = true;
    try {
      await updateDoc(doc(api.getDb(), "reports", id), {
        status: b.dataset.ra,
        handledBy: adminFor,
        handledAt: serverTimestamp(),
      });
      loadReports(true);
    } catch (err) {
      console.warn("[admin] update failed", err?.code || err);
      b.disabled = false;
    }
  });
  // load when the Admin tab is opened
  document.addEventListener("click", (e) => {
    if (e.target.closest?.('[data-tab="admin"]'))
      setTimeout(() => loadReports(false), 50);
  });

  setInterval(checkAdmin, 5000);
  checkAdmin();
  return { open };
}
