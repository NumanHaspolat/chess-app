// In-game chat for the two players of an online game.
// Messages live in games/{id}/chat/{msgId} = { uid, name, text, t } (see firestore.rules); only the two players can read or write.
// A round button sits in the corner; it opens a bottom sheet on phones and a small window on bigger screens.
import {
  collection,
  addDoc,
  query,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const QUICK = ["gg", "Good luck!", "Thanks!", "Nice move", "Oops", "Rematch?"];
const MAX_LEN = 200;
const MAX_MINE = 60; // per game, so nobody can flood the other player
const MIN_GAP = 800; // ms between two messages

// api: getDb(), getUid(), gameId(), active() (am I a player of a running or finished game, page open),
//      oppName(), myName()
export function initChat(api) {
  let btn = null;
  let sheet = null;
  let list = null;
  let input = null;
  let badge = null;
  let peek = null;
  let title = null;
  let rep = null;
  let gid = null;
  let unsub = null;
  let msgs = [];
  let open = false;
  let seen = 0;
  let lastSend = 0;
  let peekTimer = null;
  let ready = false; // the first snapshot only fills the list, it does not pop a preview

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  function build() {
    if (btn) return;
    btn = el("button", "oc-btn");
    btn.type = "button";
    btn.id = "ol-chat-btn";
    btn.hidden = true;
    btn.setAttribute("aria-label", "Open chat");
    btn.innerHTML =
      '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg>';
    badge = el("span", "oc-badge");
    badge.hidden = true;
    peek = el("span", "oc-peek");
    peek.hidden = true;
    btn.append(badge, peek);

    sheet = el("div", "oc-sheet");
    sheet.id = "ol-chat";
    sheet.hidden = true;
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-label", "Chat");
    const head = el("div", "oc-head");
    title = el("b", "oc-title", "Chat");
    const x = el("button", "oc-x", "×");
    x.type = "button";
    x.setAttribute("aria-label", "Close chat");
    rep = el("button", "oc-rep", "⚑ Report");
    rep.type = "button";
    head.append(title, rep, x);
    list = el("div", "oc-list");
    const quick = el("div", "oc-quick");
    for (const q of QUICK) {
      const b = el("button", "oc-chip", q);
      b.type = "button";
      b.dataset.q = q;
      quick.append(b);
    }
    const form = el("form", "oc-form");
    input = el("input");
    input.type = "text";
    input.maxLength = MAX_LEN;
    input.placeholder = "Message…";
    input.autocomplete = "off";
    input.setAttribute("aria-label", "Message");
    const go = el("button", "oc-send", "Send");
    go.type = "submit";
    form.append(input, go);
    sheet.append(head, list, quick, form);
    document.body.append(sheet, btn);

    btn.addEventListener("click", () => toggle(!open));
    x.addEventListener("click", () => toggle(false));
    quick.addEventListener("click", (e) => {
      const q = e.target.closest("[data-q]");
      if (q) send(q.dataset.q);
    });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const v = input.value;
      input.value = "";
      send(v);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && open) toggle(false);
    });
    // keep the sheet above the on-screen keyboard
    const vv = window.visualViewport;
    if (vv) {
      const fit = () =>
        document.documentElement.style.setProperty("--oc-vh", `${vv.height}px`);
      vv.addEventListener("resize", fit);
      fit();
    }
  }

  function toggle(v) {
    open = !!v && !!gid;
    if (!sheet) return;
    sheet.hidden = !open;
    btn.classList.toggle("on", open);
    if (open) {
      seen = msgs.length;
      paint();
      updateBadge();
      peek.hidden = true;
      // on phones focusing straight away would hide the messages behind the keyboard
      if (!matchMedia("(pointer: coarse)").matches) input.focus();
    }
  }

  function updateBadge() {
    const me = api.getUid();
    const n = open ? 0 : msgs.slice(seen).filter((m) => m.uid !== me).length;
    badge.hidden = !n;
    badge.textContent = n > 9 ? "9+" : String(n);
    btn.classList.toggle("unread", n > 0);
  }

  const clock = (t) => {
    const d = new Date(t);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };

  function paint() {
    if (!list) return;
    const me = api.getUid();
    const stick =
      list.scrollHeight - list.scrollTop - list.clientHeight < 80 || open;
    list.replaceChildren();
    if (!msgs.length) {
      list.append(
        el(
          "p",
          "oc-empty",
          "Say hello. Only you and your opponent see this chat.",
        ),
      );
    }
    for (const m of msgs) {
      const mine = m.uid === me;
      const row = el("div", `oc-row${mine ? " me" : ""}`);
      const bub = el("div", "oc-bub");
      bub.append(
        el("span", "oc-text", m.text),
        el("small", "oc-time", clock(m.t)),
      );
      row.append(bub);
      list.append(row);
    }
    if (stick) list.scrollTop = list.scrollHeight;
  }

  function subscribe(id) {
    const db = api.getDb();
    if (!db) return;
    ready = false;
    unsub = onSnapshot(
      query(
        collection(db, "games", id, "chat"),
        orderBy("t", "asc"),
        limit(150),
      ),
      (snap) => {
        const prev = msgs.length;
        msgs = snap.docs.map((d) => {
          const v = d.data({ serverTimestamps: "estimate" });
          return {
            id: d.id,
            uid: String(v.uid || ""),
            text: String(v.text || ""),
            t: v.t?.toMillis?.() || Date.now(),
          };
        });
        if (open) seen = msgs.length;
        paint();
        updateBadge();
        const last = msgs[msgs.length - 1];
        if (
          ready &&
          !open &&
          last &&
          msgs.length > prev &&
          last.uid !== api.getUid()
        ) {
          peek.textContent =
            last.text.length > 40 ? `${last.text.slice(0, 40)}…` : last.text;
          peek.hidden = false;
          clearTimeout(peekTimer);
          peekTimer = setTimeout(() => (peek.hidden = true), 4500);
        }
        ready = true;
      },
      (e) => console.warn("[chat] listen failed", e?.code || e),
    );
  }

  async function send(raw) {
    const text = String(raw || "")
      .trim()
      .slice(0, MAX_LEN);
    if (!text || !gid) return;
    const me = api.getUid();
    const now = Date.now();
    if (now - lastSend < MIN_GAP) return;
    if (msgs.filter((m) => m.uid === me).length >= MAX_MINE) {
      paintNote("Message limit for this game reached.");
      return;
    }
    lastSend = now;
    try {
      await addDoc(collection(api.getDb(), "games", gid, "chat"), {
        uid: me,
        name: String(api.myName() || "Player").slice(0, 24),
        text,
        t: serverTimestamp(),
      });
    } catch (e) {
      console.warn("[chat] send failed", e?.code || e);
      paintNote(
        e?.code === "permission-denied"
          ? "Chat is not enabled yet (publish the latest Firestore rules)."
          : "Could not send. Try again.",
      );
    }
  }
  function paintNote(t) {
    if (!list) return;
    list.querySelector(".oc-note")?.remove();
    list.append(el("p", "oc-note", t));
    list.scrollTop = list.scrollHeight;
  }

  function teardown() {
    unsub?.();
    unsub = null;
    gid = null;
    msgs = [];
    seen = 0;
    open = false;
    if (btn) {
      btn.hidden = true;
      sheet.hidden = true;
      peek.hidden = true;
      badge.hidden = true;
    }
  }

  // called by the online page whenever its state may have changed
  function sync() {
    const id = api.active() ? api.gameId() : null;
    if (!id) {
      if (gid) teardown();
      return;
    }
    build();
    btn.hidden = false;
    if (id !== gid) {
      unsub?.();
      gid = id;
      msgs = [];
      seen = 0;
      open = false;
      sheet.hidden = true;
      paint();
      updateBadge();
      subscribe(id);
    }
    title.textContent = `Chat with ${api.oppName() || "opponent"}`;
    rep.dataset.report = api.oppUid?.() || "";
    rep.dataset.rname = api.oppName() || "";
    rep.dataset.rgame = id;
    rep.hidden = !rep.dataset.report;
  }

  return { sync, open: () => toggle(true) };
}
