// Friends: requests (with approval), online status and game invites.
//
// Firestore (see firestore.rules):
//   friends/{me}/list/{other}  { status: "outgoing" | "incoming" | "accepted", name, t }   one document per side
//   presence/{uid}             { t, s: "online" | "playing" }   heartbeat, readable only by accepted friends
//   invites/{to}               { from, name, gameId, base, inc, rated, t }   the latest invite for a player
// Names, photos and levels come from the public profiles/{uid} summary; "name" in a friends document is only a fallback.
//
// UI it fills in (all by data attributes, so any page can host a slot):
//   #friends-root          the full panel (Profile > Friends tab)
//   [data-friends-compact] a small "friends online" card (Play online lobby)
//   [data-fr-slot]         the add friend / request / friends button in a profile sheet
//   [data-fr-dot]          red counter for pending requests
//   #fr-invite             the floating "X invites you" card (created here)
import { toast } from "./src/toast.js";
import {
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  collection,
  onSnapshot,
  writeBatch,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const BEAT = 60000; // presence heartbeat
const FRESH = 150000; // a heartbeat younger than this means "online"
const INVITE_LIFE = 120000; // an invite can be answered for two minutes
const MAX_FRIENDS = 100;

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const clip = (s) =>
  String(s || "Player")
    .replace(/[<>]/g, "")
    .slice(0, 24);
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
function avatar(name, photo, state = "") {
  let h = 0;
  for (const ch of name || "?") h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const img = /^https:\/\//.test(photo || "")
    ? `<img src="${esc(photo)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()" />`
    : "";
  return `<span class="fr-av" style="--av:${AV[h % AV.length]}"><b>${esc([...(name || "?").trim()][0]?.toUpperCase() || "?")}</b>${img}${state ? `<i class="fr-dotst ${state}"></i>` : ""}</span>`;
}
function ago(ms) {
  const m = Math.max(1, Math.round((Date.now() - ms) / 60000));
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}
const tcText = (base, inc) =>
  `${base % 60 === 0 ? base / 60 : (base / 60).toFixed(1)}+${inc}`;

let current = null;
export const refreshFriends = () => current?.refresh();
// placeholder for the add friend button in a profile sheet; call refreshFriends() after inserting it
export const friendSlot = (uid, name) =>
  `<span class="fr-slot" data-fr-slot="${esc(uid)}" data-fr-name="${esc(name || "")}"></span>`;

// api: getDb(), ready() -> uid, signedIn(), myName(), busy() (am I in a running game),
//      createInvite() -> { id, base, inc, rated } (opens a waiting game), openGame(id), openFriends()
export function initFriends(api) {
  let db = null;
  let uid = null;
  let started = false;
  let firstList = true;
  let list = new Map(); // other uid -> { status, name, t }
  const info = new Map(); // uid -> public profile summary (or {} when none)
  const pres = new Map(); // uid -> { t, s }
  const presUnsubs = new Map();
  const unsubs = [];
  let beatTimer = null;
  let tickTimer = null;
  let invite = null;
  let inviteTimer = null;
  let lastInviteT = 0;
  const busy = new Set();
  let formMsg = "";

  // ------------------------------------------------------------ state helpers
  const rel = (o) => list.get(o)?.status || "none";
  const nameOf = (o) => info.get(o)?.name || list.get(o)?.name || "Player";
  const friends = () =>
    [...list.entries()]
      .filter(([, v]) => v.status === "accepted")
      .map(([k]) => k);
  const incoming = () =>
    [...list.entries()]
      .filter(([, v]) => v.status === "incoming")
      .map(([k]) => k);
  const outgoing = () =>
    [...list.entries()]
      .filter(([, v]) => v.status === "outgoing")
      .map(([k]) => k);
  function statusOf(o) {
    const p = pres.get(o);
    if (p && Date.now() - p.t < FRESH)
      return p.s === "playing"
        ? { state: "playing", text: "In a game" }
        : { state: "online", text: "Online" };
    return { state: "off", text: p ? `Last seen ${ago(p.t)}` : "Offline" };
  }
  const rank = (s) => (s === "online" ? 0 : s === "playing" ? 1 : 2);

  // ------------------------------------------------------------ lifecycle
  async function start() {
    if (started || !api.signedIn()) return;
    started = true;
    try {
      uid = await api.ready();
      db = api.getDb();
      if (!uid || !db || !api.signedIn()) throw new Error("no account");
    } catch {
      started = false;
      return;
    }
    firstList = true;
    unsubs.push(
      onSnapshot(collection(db, "friends", uid, "list"), onList, (e) =>
        console.warn("[friends] list failed", e?.code || e),
      ),
      onSnapshot(doc(db, "invites", uid), onInvite, () => {}),
    );
    beat();
    beatTimer = setInterval(beat, BEAT);
    tickTimer = setInterval(paint, 30000); // "online" turns into "last seen" without any new data
    paint();
  }
  function stop() {
    if (!started) return;
    started = false;
    unsubs.splice(0).forEach((u) => u());
    presUnsubs.forEach((u) => u());
    presUnsubs.clear();
    clearInterval(beatTimer);
    clearInterval(tickTimer);
    list = new Map();
    pres.clear();
    invite = null;
    paint();
  }
  function beat() {
    if (!db || !uid || document.hidden) return;
    setDoc(doc(db, "presence", uid), {
      t: serverTimestamp(),
      s: api.busy?.() ? "playing" : "online",
    }).catch(() => {});
  }

  function onList(snap) {
    const next = new Map();
    snap.forEach((d) => next.set(d.id, d.data()));
    const fresh = [...next.entries()].filter(
      ([k, v]) => v.status === "incoming" && !list.has(k),
    );
    const accepted = [...next.entries()].filter(
      ([k, v]) => v.status === "accepted" && list.get(k)?.status === "outgoing",
    );
    list = next;
    if (firstList) {
      firstList = false;
      if (fresh.length)
        toast({
          title:
            fresh.length === 1
              ? "Friend request"
              : `${fresh.length} friend requests`,
          text: "Open Profile > Friends to answer.",
          kind: "info",
        });
    } else {
      for (const [k, v] of fresh)
        toast({
          title: "Friend request",
          text: `${info.get(k)?.name || v.name || "A player"} wants to be your friend.`,
          kind: "info",
        });
      for (const [k] of accepted)
        toast({
          title: "Request accepted",
          text: `${nameOf(k)} is now your friend.`,
          kind: "info",
        });
    }
    syncPresence();
    for (const k of next.keys()) loadInfo(k);
    paint();
  }
  function syncPresence() {
    const want = new Set(friends());
    for (const [k, u] of presUnsubs)
      if (!want.has(k)) {
        u();
        presUnsubs.delete(k);
        pres.delete(k);
      }
    for (const k of want) {
      if (presUnsubs.has(k)) continue;
      presUnsubs.set(
        k,
        onSnapshot(
          doc(db, "presence", k),
          (s) => {
            if (!s.exists()) pres.delete(k);
            else {
              const v = s.data();
              pres.set(k, { t: v.t?.toMillis?.() || Date.now(), s: v.s });
            }
            paint();
          },
          () => {},
        ),
      );
    }
  }
  async function loadInfo(k) {
    if (info.has(k)) return;
    info.set(k, {});
    try {
      const s = await getDoc(doc(db, "profiles", k));
      if (s.exists()) info.set(k, s.data());
      paint();
    } catch {
      info.delete(k);
    }
  }

  // ------------------------------------------------------------ actions
  async function guard(key, fn) {
    if (busy.has(key)) return;
    busy.add(key);
    try {
      await fn();
    } catch (e) {
      console.warn("[friends] action failed", e?.code || e);
      toast({
        title: "That did not work",
        text:
          e?.code === "permission-denied"
            ? "Publish the latest Firestore rules."
            : "Try again in a moment.",
        kind: "info",
      });
    } finally {
      busy.delete(key);
      paint();
    }
  }
  const needAccount = () => {
    if (started && uid) return false;
    toast({
      title: "Sign in first",
      text: "Friends need a Chexel account.",
      kind: "info",
    });
    return true;
  };
  function request(o, name) {
    if (needAccount() || !o || o === uid) return;
    const r = rel(o);
    if (r === "incoming") return accept(o);
    if (r === "accepted" || r === "outgoing") return;
    if (list.size >= MAX_FRIENDS) {
      toast({
        title: "Friend list full",
        text: `You can have up to ${MAX_FRIENDS} friends and requests.`,
        kind: "info",
      });
      return;
    }
    return guard(`req:${o}`, async () => {
      const b = writeBatch(db);
      const t = serverTimestamp();
      b.set(doc(db, "friends", uid, "list", o), {
        status: "outgoing",
        name: clip(name),
        t,
      });
      b.set(doc(db, "friends", o, "list", uid), {
        status: "incoming",
        name: clip(api.myName()),
        t,
      });
      await b.commit();
      toast({
        title: "Request sent",
        text: `${name || "They"} can accept it from their profile.`,
        kind: "info",
      });
    });
  }
  function accept(o) {
    if (needAccount()) return;
    return guard(`acc:${o}`, async () => {
      const b = writeBatch(db);
      const t = serverTimestamp();
      b.update(doc(db, "friends", uid, "list", o), { status: "accepted", t });
      b.update(doc(db, "friends", o, "list", uid), { status: "accepted", t });
      await b.commit();
    });
  }
  function drop(o) {
    if (needAccount()) return;
    return guard(`del:${o}`, async () => {
      const b = writeBatch(db);
      b.delete(doc(db, "friends", uid, "list", o));
      b.delete(doc(db, "friends", o, "list", uid));
      await b.commit();
    });
  }
  async function addByName(raw) {
    if (needAccount()) return;
    const name = String(raw || "")
      .trim()
      .replace(/^@/, "");
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) {
      formMsg = "Enter a player name (3-16 letters, numbers or _).";
      return paint();
    }
    await guard("find", async () => {
      const s = await getDoc(doc(db, "usernames", name.toLowerCase()));
      if (!s.exists()) {
        formMsg = "No player with that name.";
        return;
      }
      const o = s.data().uid;
      if (o === uid) formMsg = "That is you.";
      else if (rel(o) === "accepted")
        formMsg = `${name} is already your friend.`;
      else if (rel(o) === "outgoing") formMsg = "You already sent a request.";
      else {
        formMsg = "";
        await request(o, name);
      }
    });
  }
  // ------------------------------------------------------------ invite picker (time control, rated, colour)
  const PRESETS = [
    [60, 0],
    [120, 1],
    [180, 0],
    [180, 2],
    [300, 0],
    [600, 0],
    [900, 10],
    [1800, 0],
  ];
  const catName = (b, i) => {
    const t = b + 40 * i;
    return t < 180
      ? "Bullet"
      : t < 480
        ? "Blitz"
        : t < 1500
          ? "Rapid"
          : "Classic";
  };
  let pick = null;
  function openPicker(o) {
    if (needAccount()) return;
    if (statusOf(o).state === "off") {
      toast({
        title: "Offline",
        text: `${nameOf(o)} is not online right now.`,
        kind: "info",
      });
      return;
    }
    const p = api.prefs?.() || {};
    pick = {
      o,
      base: p.base >= 30 ? p.base : 300,
      inc: p.inc >= 0 ? p.inc : 0,
      rated: p.rated !== false,
      color: p.color || "r",
    };
    paintPicker();
  }
  function closePicker() {
    pick = null;
    paintPicker();
  }
  function paintPicker() {
    let el = document.getElementById("fr-pick");
    if (!pick) return el?.remove();
    if (!el) {
      el = document.createElement("div");
      el.id = "fr-pick";
      document.body.appendChild(el);
    }
    el.style.zIndex = String(
      (window.__cxZ = Math.max(window.__cxZ || 5000, 5000) + 1),
    );
    const tiles = PRESETS.map(
      ([b, i]) =>
        `<button type="button" class="fr-tile${pick.base === b && pick.inc === i ? " on" : ""}" data-fr="tc" data-b="${b}" data-i="${i}"><b>${b / 60}+${i}</b><small>${catName(b, i)}</small></button>`,
    ).join("");
    const seg = (key, items) =>
      `<div class="fr-seg">${items.map(([v, t]) => `<button type="button" class="${String(pick[key]) === String(v) ? "on" : ""}" data-fr="set" data-k="${key}" data-v="${v}">${t}</button>`).join("")}</div>`;
    el.innerHTML = `<div class="fr-pick-card" role="dialog" aria-label="Invite to a game">
      <button type="button" class="fr-x" data-fr="pick-close" aria-label="Close">×</button>
      <h3>Invite ${esc(nameOf(pick.o))}</h3>
      <label>Time control</label>
      <div class="fr-tiles">${tiles}</div>
      <label>Game type</label>
      ${seg("rated", [
        [1, "Rated"],
        [0, "Casual"],
      ])}
      <label>You play</label>
      ${seg("color", [
        ["w", "White"],
        ["r", "Random"],
        ["b", "Black"],
      ])}
      <button type="button" class="fr-go wide" data-fr="send">Send invite · ${pick.base / 60}+${pick.inc}</button>
    </div>`;
  }

  function sendInvite(o, opts) {
    if (needAccount()) return;
    if (statusOf(o).state === "off") {
      toast({
        title: "Offline",
        text: `${nameOf(o)} is not online right now.`,
        kind: "info",
      });
      return;
    }
    return guard(`inv:${o}`, async () => {
      const g = await api.createInvite(opts); // opens a waiting game (uses the lobby's time control)
      if (!g) return;
      await setDoc(doc(db, "invites", o), {
        from: uid,
        name: clip(api.myName()),
        gameId: g.id,
        base: g.base,
        inc: g.inc,
        rated: !!g.rated,
        t: serverTimestamp(),
      });
      toast({
        title: "Invite sent",
        text: `Waiting for ${nameOf(o)}…`,
        kind: "info",
      });
    });
  }

  // ------------------------------------------------------------ incoming invite card
  let gameUnsub = null;
  function watchInviteGame() {
    gameUnsub?.();
    gameUnsub = null;
    if (!invite || !db) return;
    const gid = invite.gameId;
    gameUnsub = onSnapshot(
      doc(db, "games", gid),
      (s) => {
        if (!invite || invite.gameId !== gid) return;
        if (!s.exists() || s.data().status !== "waiting") {
          invite = null;
          paintInvite();
          deleteDoc(doc(db, "invites", uid)).catch(() => {});
        }
      },
      () => {},
    );
  }
  function onInvite(snap) {
    if (!snap.exists()) {
      gameUnsub?.();
      invite = null;
      return paintInvite();
    }
    const v = snap.data();
    invite = { ...v, t: v.t?.toMillis?.() || Date.now() };
    paintInvite();
    watchInviteGame();
    if (invite.t !== lastInviteT && Date.now() - invite.t < INVITE_LIFE) {
      lastInviteT = invite.t;
      toast({
        title: "Game invite",
        text: `${nameOf(invite.from) !== "Player" ? nameOf(invite.from) : invite.name} invites you to play.`,
        kind: "info",
      });
    }
  }
  function inviteEl() {
    let el = document.getElementById("fr-invite");
    if (el) return el;
    el = document.createElement("div");
    el.id = "fr-invite";
    el.hidden = true;
    el.setAttribute("role", "alert");
    document.body.appendChild(el);
    return el;
  }
  function paintInvite() {
    const el = inviteEl();
    clearTimeout(inviteTimer);
    const ok =
      invite &&
      list.get(invite.from)?.status === "accepted" &&
      Date.now() - invite.t < INVITE_LIFE;
    if (!ok) {
      el.hidden = true;
      return;
    }
    const who =
      nameOf(invite.from) !== "Player" ? nameOf(invite.from) : invite.name;
    el.innerHTML = `${avatar(who, info.get(invite.from)?.photo)}
      <div class="fr-inv-txt"><b>${esc(who)} invites you</b><small>${esc(tcText(invite.base, invite.inc))} · ${invite.rated ? "Rated" : "Casual"}</small></div>
      <button type="button" class="fr-play" data-fr="play">Play</button>
      <button type="button" class="fr-no" data-fr="nope" aria-label="Decline">×</button>`;
    el.style.zIndex = String(
      (window.__cxZ = Math.max(window.__cxZ || 5000, 5000) + 1),
    );
    el.hidden = false;
    inviteTimer = setTimeout(
      paintInvite,
      Math.max(500, INVITE_LIFE - (Date.now() - invite.t) + 100),
    );
  }
  function answerInvite(play) {
    const v = invite;
    invite = null;
    paintInvite();
    closePicker();
    if (!v || !db) return;
    deleteDoc(doc(db, "invites", uid)).catch(() => {});
    if (!play) return;
    if (api.busy?.()) {
      toast({
        title: "Finish your game first",
        text: "Then open the invite again from your friend's profile.",
        kind: "info",
      });
      return;
    }
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    api.openGame(v.gameId);
  }

  // ------------------------------------------------------------ views
  function row(o, { compact = false } = {}) {
    const p = info.get(o) || {};
    const name = nameOf(o);
    const st = statusOf(o);
    const sub = p.level
      ? `Level ${p.level}${p.title ? ` · ${esc(p.title)}` : ""}`
      : "";
    const can = st.state === "online";
    const inv = `<button type="button" class="fr-inv${can ? " live" : ""}" data-fr="invite" data-uid="${esc(o)}" ${can ? "" : "disabled"} title="${can ? "Invite to a game" : "Only online friends can be invited"}">Invite</button>`;
    return `<div class="fr-card ${st.state}" data-fr-uid="${esc(o)}">
      ${avatar(name, p.photo, st.state)}
      <div class="fr-who"><b class="pf-link" data-profile="${esc(o)}" data-pname="${esc(name)}">${esc(name)}</b>
        <small class="fr-st ${st.state}">${esc(st.text)}${!compact && sub ? ` · ${sub}` : ""}</small></div>
      <div class="fr-acts">${inv}${compact ? "" : `<button type="button" class="fr-x" data-fr="remove" data-uid="${esc(o)}" aria-label="Remove friend" title="Remove friend">×</button>`}</div>
    </div>`;
  }
  function requestRow(o) {
    const p = info.get(o) || {};
    const name = nameOf(o);
    return `<div class="fr-card req" data-fr-uid="${esc(o)}">
      ${avatar(name, p.photo)}
      <div class="fr-who"><b class="pf-link" data-profile="${esc(o)}" data-pname="${esc(name)}">${esc(name)}</b><small class="fr-st">wants to be your friend</small></div>
      <div class="fr-acts"><button type="button" class="fr-yes" data-fr="accept" data-uid="${esc(o)}">Accept</button><button type="button" class="fr-x" data-fr="decline" data-uid="${esc(o)}" aria-label="Decline">×</button></div>
    </div>`;
  }
  function sentRow(o) {
    const p = info.get(o) || {};
    const name = nameOf(o);
    return `<div class="fr-card sent" data-fr-uid="${esc(o)}">
      ${avatar(name, p.photo)}
      <div class="fr-who"><b class="pf-link" data-profile="${esc(o)}" data-pname="${esc(name)}">${esc(name)}</b><small class="fr-st">request sent</small></div>
      <div class="fr-acts"><button type="button" class="fr-x txt" data-fr="cancel" data-uid="${esc(o)}">Cancel</button></div>
    </div>`;
  }
  function fullHtml() {
    if (!api.signedIn())
      return `<div class="gm-empty"><strong>Friends</strong><p>Sign in to add friends, see who is online and invite them to a game.</p></div>`;
    if (!started) return `<div class="gm-skel"><i></i><i></i><i></i></div>`;
    const inc = incoming();
    const out = outgoing();
    const fr = friends().sort(
      (a, b) =>
        rank(statusOf(a).state) - rank(statusOf(b).state) ||
        nameOf(a).localeCompare(nameOf(b)),
    );
    const on = fr.filter((o) => statusOf(o).state === "online").length;
    return `<form class="fr-add" autocomplete="off">
        <input type="text" name="n" maxlength="17" placeholder="Add a friend by player name" aria-label="Player name" />
        <button type="submit" class="fr-go">Add friend</button>
        <p class="fr-msg" role="status">${esc(formMsg)}</p>
      </form>
      ${inc.length ? `<section class="fr-sec"><h4>Requests <em>${inc.length}</em></h4>${inc.map(requestRow).join("")}</section>` : ""}
      <section class="fr-sec"><h4>Friends <em>${fr.length ? `${on} online` : ""}</em></h4>
        ${fr.length ? fr.map((o) => row(o)).join("") : `<div class="fr-empty"><strong>No friends yet</strong><p>Add a friend by name above, or open any player's profile and tap <b>Add friend</b>.</p></div>`}
      </section>
      ${out.length ? `<section class="fr-sec"><h4>Sent requests</h4>${out.map(sentRow).join("")}</section>` : ""}`;
  }
  function compactHtml() {
    if (!api.signedIn())
      return `<div class="fr-compact"><div class="fr-ch"><b>Friends</b></div><p class="fr-hint">Sign in to add friends and invite them to a game.</p></div>`;
    if (!started) return "";
    const on = friends()
      .filter((o) => statusOf(o).state === "online")
      .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    const nInc = incoming().length;
    return `<div class="fr-compact">
      <div class="fr-ch"><b>Friends</b><span>${on.length} online</span>${nInc ? `<button type="button" class="fr-link hot" data-fr="open">${nInc} ${nInc === 1 ? "request" : "requests"}</button>` : `<button type="button" class="fr-link" data-fr="open">All</button>`}</div>
      ${
        on.length
          ? on
              .slice(0, 4)
              .map((o) => row(o, { compact: true }))
              .join("")
          : `<p class="fr-hint">${friends().length ? "No friends online right now." : "Add friends from their profile to invite them here."}</p>`
      }
    </div>`;
  }
  function slotHtml(o, name) {
    const core = slotCore(o, name);
    if (!core) return "";
    return `${core}<button type="button" class="fr-btn rp" data-report="${esc(o)}" data-rname="${esc(name || nameOf(o))}">⚑ Report</button>`;
  }
  function slotCore(o, name) {
    if (!api.signedIn() || !started || !uid || o === uid) return "";
    const r = rel(o);
    const n = esc(name || nameOf(o));
    if (r === "accepted") {
      const st = statusOf(o);
      return `<span class="fr-pill ${st.state}"><i></i>${esc(st.text)}</span><button type="button" class="fr-btn on" data-fr="remove" data-uid="${esc(o)}">✓ Friends</button>`;
    }
    if (r === "incoming")
      return `<button type="button" class="fr-btn yes" data-fr="accept" data-uid="${esc(o)}">Accept request</button><button type="button" class="fr-btn" data-fr="decline" data-uid="${esc(o)}">Decline</button>`;
    if (r === "outgoing")
      return `<button type="button" class="fr-btn sent" data-fr="cancel" data-uid="${esc(o)}">Request sent · Cancel</button>`;
    return `<button type="button" class="fr-btn add" data-fr="add" data-uid="${esc(o)}" data-name="${n}">＋ Add friend</button>`;
  }

  function paint() {
    const root = document.getElementById("friends-root");
    if (root) {
      // do not wipe the text field while someone is typing
      const typing = root.querySelector(".fr-add input:focus");
      if (!typing) root.innerHTML = fullHtml();
      else {
        const m = root.querySelector(".fr-msg");
        if (m) m.textContent = formMsg;
      }
    }
    document
      .querySelectorAll("[data-friends-compact]")
      .forEach((el) => (el.innerHTML = compactHtml()));
    document.querySelectorAll("[data-fr-slot]").forEach((el) => {
      el.innerHTML = slotHtml(el.dataset.frSlot, el.dataset.frName);
    });
    const n = incoming().length;
    document.querySelectorAll("[data-fr-dot]").forEach((el) => {
      el.hidden = !n;
      el.textContent = n > 9 ? "9+" : String(n);
    });
    paintInvite();
  }

  // ------------------------------------------------------------ events
  document.addEventListener("click", (e) => {
    if (e.target.id === "fr-pick") return closePicker();
    const b = e.target.closest?.("[data-fr]");
    if (!b) return;
    e.preventDefault();
    const a = b.dataset.fr;
    const o = b.dataset.uid;
    if (a === "add") request(o, b.dataset.name);
    else if (a === "accept") accept(o);
    else if (a === "decline" || a === "cancel") drop(o);
    else if (a === "remove") {
      if (confirm(`Remove ${nameOf(o)} from your friends?`)) drop(o);
    } else if (a === "invite") openPicker(o);
    else if (a === "pick-close") closePicker();
    else if (a === "tc") {
      pick.base = +b.dataset.b;
      pick.inc = +b.dataset.i;
      paintPicker();
    } else if (a === "set") {
      pick[b.dataset.k] =
        b.dataset.k === "rated" ? b.dataset.v === "1" : b.dataset.v;
      paintPicker();
    } else if (a === "send") {
      const v = pick;
      closePicker();
      sendInvite(v.o, {
        base: v.base,
        inc: v.inc,
        rated: v.rated,
        color: v.color,
      });
    } else if (a === "play") answerInvite(true);
    else if (a === "nope") answerInvite(false);
    else if (a === "open") api.openFriends?.();
  });
  document.addEventListener("submit", (e) => {
    const f = e.target.closest?.(".fr-add");
    if (!f) return;
    e.preventDefault();
    const input = f.querySelector("input");
    const v = input.value;
    input.value = "";
    addByName(v);
  });
  window.addEventListener("hashchange", closePicker);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) beat();
  });
  setInterval(() => {
    if (api.signedIn() && !started) start();
    else if (!api.signedIn() && started) stop();
  }, 3000);

  current = { refresh: paint, start };
  start();
  paint();
  return current;
}
