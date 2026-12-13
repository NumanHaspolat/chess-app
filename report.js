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
  deleteDoc,
  getDocs,
  collection,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  writeBatch,
  Timestamp,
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
      const bansSnap = await getDocs(collection(api.getDb(), "bans")).catch(
        () => null,
      );
      const bans = [];
      bansSnap?.forEach((d) => {
        const v = d.data();
        const until = v.until?.toMillis?.() || 0;
        if (until > Date.now())
          bans.push({ uid: d.id, name: v.name, reason: v.reason, until });
      });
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
      ) => `<div class="rp-row ${r.status}" data-rid="${esc(r.id)}" data-against="${esc(r.against)}" data-aname="${esc(r.againstName)}">
        <div class="rp-top"><span class="rp-reason ${esc(r.reason)}">${esc(REASON_LABEL[r.reason] || r.reason)}</span><small>${ago(r.t)}</small></div>
        <p><b class="pf-link" data-profile="${esc(r.against)}" data-pname="${esc(r.againstName)}">${esc(r.againstName || r.against)}</b>
          <em>reported by ${esc(r.fromName || "?")}</em>${counts[r.against] > 1 ? `<span class="rp-count">${counts[r.against]} reports</span>` : ""}</p>
        ${r.note ? `<blockquote>${esc(r.note)}</blockquote>` : ""}
        <small class="rp-game">${r.gameId?.startsWith("d") ? "no game" : `game ${esc(r.gameId)}`}</small>
        ${
          r.status === "open"
            ? `<div class="rp-acts"><button type="button" data-ra="resolved">Resolved</button><button type="button" data-ra="dismissed">Dismiss</button></div>
          <div class="rp-mod"><button type="button" data-rm="warn">Warn</button><button type="button" data-rm="ban1">Ban 1 day</button><button type="button" data-rm="ban7">Ban 7 days</button><button type="button" data-rm="ban0">Ban forever</button></div>`
            : `<small class="rp-done">${esc(r.status)}</small>`
        }
      </div>`;
      const banRow = (
        b,
      ) => `<div class="rp-row ban" data-against="${esc(b.uid)}" data-aname="${esc(b.name)}">
        <div class="rp-top"><span class="rp-reason">Banned</span><small>until ${esc(b.until > Date.UTC(2090, 0, 1) ? "forever" : new Date(b.until).toLocaleString())}</small></div>
        <p><b class="pf-link" data-profile="${esc(b.uid)}" data-pname="${esc(b.name)}">${esc(b.name || b.uid)}</b></p>
        ${b.reason ? `<blockquote>${esc(b.reason)}</blockquote>` : ""}
        <div class="rp-acts"><button type="button" data-rm="unban">Unban</button></div></div>`;
      root.innerHTML = `${bans.length ? `<h4 class="rp-old">Active bans (${bans.length})</h4>${bans.map(banRow).join("")}` : ""}
        <div class="rp-head"><b>${open.length} open</b><button type="button" class="fr-link" data-ra="refresh">Refresh</button></div>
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

  // ------------------------------------------------------------ moderation (admin): warn, ban, unban
  async function moderate(kind, row) {
    const against = row.dataset.against;
    const name = row.dataset.aname || against;
    const rid = row.dataset.rid;
    const db = api.getDb();
    const t = serverTimestamp();
    if (kind === "unban") {
      if (!confirm(`Lift the ban of ${name}?`)) return;
      const b = writeBatch(db);
      b.delete(doc(db, "bans", against));
      b.set(doc(collection(db, "notices", against, "list")), {
        type: "unban",
        text: "Your suspension was lifted.",
        t,
        by: adminFor,
        read: false,
      });
      await b.commit();
      return loadReports(true);
    }
    const days = { ban1: 1, ban7: 7, ban0: 0 }[kind];
    const label =
      kind === "warn" ? "warning" : days ? `${days}-day ban` : "permanent ban";
    const text = window.prompt(
      `${label} for ${name}\nMessage the player will see:`,
      kind === "warn" ? "" : "Repeated violations of the rules.",
    );
    if (text === null) return;
    const msg = clip(text.trim(), 300);
    if (kind === "warn" && !msg) return;
    const b = writeBatch(db);
    b.set(doc(collection(db, "notices", against, "list")), {
      type: kind === "warn" ? "warn" : "ban",
      text: msg || "Your account has been suspended.",
      t,
      by: adminFor,
      read: false,
    });
    if (kind !== "warn") {
      const until = Timestamp.fromMillis(
        days ? Date.now() + days * 864e5 : Date.UTC(2100, 0, 1),
      );
      b.set(doc(db, "bans", against), {
        until,
        reason: msg,
        name: clip(name, 24),
        by: adminFor,
        t,
      });
    }
    if (rid)
      b.update(doc(db, "reports", rid), {
        status: "resolved",
        handledBy: adminFor,
        handledAt: t,
      });
    await b.commit();
    toast({
      title: kind === "warn" ? "Warning sent" : "Player banned",
      text: name,
      kind: "info",
    });
    loadReports(true);
  }
  document.addEventListener("click", async (e) => {
    const b = e.target.closest?.("[data-rm]");
    if (!b || !isAdmin) return;
    const row = b.closest("[data-against]");
    if (!row) return;
    b.disabled = true;
    try {
      await moderate(b.dataset.rm, row);
    } catch (err) {
      console.warn("[admin] moderation failed", err?.code || err);
      toast({
        title: "That did not work",
        text: err?.code || "Try again.",
        kind: "info",
      });
    } finally {
      b.disabled = false;
    }
  });

  // ------------------------------------------------------------ what the player sees: messages from moderators and a ban banner
  let mineFor = null;
  const mineUnsubs = [];
  let notices = [];
  let banTimer = null;
  function paintBan(ban) {
    clearTimeout(banTimer);
    let el = document.getElementById("mod-ban");
    const until = ban?.until?.toMillis?.() || 0;
    if (!ban || until <= Date.now()) {
      el?.remove();
      window.__cxBan = null;
      return;
    }
    window.__cxBan = { until, reason: ban.reason || "" };
    if (!el) {
      el = document.createElement("div");
      el.id = "mod-ban";
      document.body.appendChild(el);
    }
    const forever = until > Date.UTC(2090, 0, 1);
    el.innerHTML = `<b>Your account is suspended${forever ? "" : ` until ${esc(new Date(until).toLocaleString())}`}.</b>
      <span>${esc(ban.reason || "You cannot play online, chat or send requests for now.")}</span>`;
    el.style.zIndex = String(
      (window.__cxZ = Math.max(window.__cxZ || 5000, 5000) + 1),
    );
    if (!forever)
      banTimer = setTimeout(
        () => paintBan(null),
        Math.min(until - Date.now() + 500, 2 ** 31 - 1),
      );
  }
  function paintNotice() {
    let el = document.getElementById("mod-notice");
    const n = [...notices].sort((a, b) => a.t - b.t)[0];
    if (!n) return el?.remove();
    if (!el) {
      el = document.createElement("div");
      el.id = "mod-notice";
      document.body.appendChild(el);
    }
    const head =
      n.type === "warn"
        ? "Warning from the moderators"
        : n.type === "ban"
          ? "Your account was suspended"
          : "Good news";
    el.dataset.id = n.id;
    el.innerHTML = `<div class="rp-card" role="alertdialog" aria-label="${esc(head)}">
      <h3>${esc(head)}</h3>
      <p class="mod-text">${esc(n.text)}</p>
      <button type="button" class="fr-go wide" data-mod="ok">OK</button>
    </div>`;
    el.style.zIndex = String(
      (window.__cxZ = Math.max(window.__cxZ || 5000, 5000) + 1),
    );
  }
  document.addEventListener("click", async (e) => {
    if (!e.target.closest?.('[data-mod="ok"]')) return;
    const el = document.getElementById("mod-notice");
    const id = el?.dataset.id;
    if (!id || !mineFor) return;
    notices = notices.filter((n) => n.id !== id);
    paintNotice();
    try {
      await updateDoc(doc(api.getDb(), "notices", mineFor, "list", id), {
        read: true,
      });
    } catch (err) {
      console.warn("[mod] mark read failed", err?.code || err);
    }
  });
  async function watchMine() {
    if (!api.signedIn()) {
      if (mineFor) {
        mineUnsubs.splice(0).forEach((u) => u());
        mineFor = null;
        notices = [];
        paintBan(null);
        paintNotice();
      }
      return;
    }
    try {
      const uid = await api.ready();
      if (!uid || uid === mineFor) return;
      mineUnsubs.splice(0).forEach((u) => u());
      mineFor = uid;
      const db = api.getDb();
      mineUnsubs.push(
        onSnapshot(
          doc(db, "bans", uid),
          (s) => paintBan(s.exists() ? s.data() : null),
          () => {},
        ),
        onSnapshot(
          query(
            collection(db, "notices", uid, "list"),
            where("read", "==", false),
          ),
          (snap) => {
            notices = snap.docs.map((d) => ({
              id: d.id,
              ...d.data(),
              t: d.data().t?.toMillis?.() || 0,
            }));
            paintNotice();
          },
          () => {},
        ),
      );
    } catch {}
  }

  setInterval(() => {
    checkAdmin();
    watchMine();
  }, 5000);
  checkAdmin();
  watchMine();
  return { open };
}
