// Account + cloud sync (Firebase Auth + Firestore).
//
// What is synced: every localStorage key that starts with "azurite" or "cxess",
// except caches and temporary state (see isSyncKey). Each key is one Firestore
// document: users/{uid}/kv/{encodedKey} = { v: <string>, t: <ms timestamp> }.
// Conflict rule: per key, the newest write wins. A key that was never written
// on this device since sync existed counts as "old", so the account's copy wins.
// When data from the cloud changes this device, the page reloads once so the
// app picks it up.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  getDoc,
  writeBatch,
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

const META_KEY = "azurite-sync-meta"; // { key: lastLocalWriteMs } (never synced)
const OWNER_KEY = "azurite-sync-owner"; // uid whose data is on this device (never synced: the key contains "sync")
const MAX_VALUE = 900_000; // Firestore documents are limited to 1 MB

export function isSyncKey(key) {
  if (!/^(azurite|cxess)/i.test(key)) return false;
  if (key === META_KEY) return false;
  // caches / temporary state stay on this device
  return !/(eval|cache|bot-game|profile-tab|sync)/i.test(key);
}

let app, auth, db;
let user = null;
let applyingRemote = false;
let syncing = false;
const dirty = new Set();
let timer = null;
const listeners = new Set();
let status = { state: "signed-out", message: "" };

const rawGet = Storage.prototype.getItem;
const rawSet = Storage.prototype.setItem;
const rawRemove = Storage.prototype.removeItem;

function readMeta() {
  try {
    return JSON.parse(rawGet.call(localStorage, META_KEY)) || {};
  } catch {
    return {};
  }
}
function writeMeta(meta) {
  try {
    rawSet.call(localStorage, META_KEY, JSON.stringify(meta));
  } catch {}
}
function touch(key) {
  const meta = readMeta();
  meta[key] = Date.now();
  writeMeta(meta);
}

// Removes this device's copy of the account data (used on sign-out, or when another account signs in).
// Uses the raw storage calls so nothing is marked "changed" and nothing is uploaded.
function wipeLocal() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && isSyncKey(k)) keys.push(k);
  }
  keys.forEach((k) => rawRemove.call(localStorage, k));
  rawRemove.call(localStorage, META_KEY);
  rawRemove.call(localStorage, OWNER_KEY);
  dirty.clear();
}

function setStatus(state, message = "") {
  status = { state, message };
  listeners.forEach((fn) => fn(status, user));
}
export function onCloudChange(fn) {
  listeners.add(fn);
  fn(status, user);
}

// ---------------------------------------------------------------- player name
// Chosen when the account is created (or right after the first Google sign-in) and unique:
//   usernames/{lowercase}        { uid, t }   reserves the name
//   users/{uid}/meta/profile     { name, t }  the account's own copy
// It also becomes the account's display name, so every screen shows it instead of the e-mail / Google name.
export const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;
let nick = null;
let nickLoaded = false;
let nickFail = false; // could not read the name (offline): do not force the name window
let nameBusy = false; // sign-up in progress: the name is being saved
export const getNick = () => nick;
export const nickFailed = () => nickFail;
export const nickReady = () => nickLoaded && !nameBusy;

const emit = () => listeners.forEach((fn) => fn(status, user));

async function loadNick() {
  const u = auth?.currentUser;
  if (!u) return;
  nickFail = false;
  try {
    const s = await getDoc(doc(db, "users", u.uid, "meta", "profile"));
    if (s.exists() && s.data().name) nick = s.data().name;
    if (!nick) {
      // players who joined the leaderboard before this existed
      const lb = await getDoc(doc(db, "leaderboard", u.uid));
      if (lb.exists() && lb.data().name) nick = lb.data().name;
    }
  } catch {
    nickFail = true;
  }
  nickLoaded = true;
  if (nick && u.displayName !== nick) {
    try {
      await updateProfile(u, { displayName: nick });
    } catch {}
  }
  emit();
}

// Resolves with the name once it is known (or after a few seconds).
export function whenNickReady() {
  return new Promise((resolve) => {
    const t = setInterval(() => {
      if (nickReady()) {
        clearInterval(t);
        resolve(nick);
      }
    }, 100);
    setTimeout(() => {
      clearInterval(t);
      resolve(nick);
    }, 5000);
  });
}

// Returns an error message, or null when the name is valid and free.
export async function checkName(raw) {
  const name = String(raw || "").trim();
  if (!NAME_RE.test(name))
    return "Use 3 to 16 letters, numbers or underscores.";
  try {
    const s = await getDoc(doc(db, "usernames", name.toLowerCase()));
    if (s.exists() && s.data().uid !== auth?.currentUser?.uid)
      return "That name is taken. Try another one.";
  } catch {
    /* offline: the database rules still reject a taken name */
  }
  return null;
}

export async function saveName(raw) {
  const u = auth?.currentUser;
  if (!u) throw new Error("Sign in first.");
  const err = await checkName(raw);
  if (err) throw new Error(err);
  const name = String(raw).trim();
  const lower = name.toLowerCase();
  const own = (await getDoc(doc(db, "usernames", lower))).exists(); // already reserved by this account
  const batch = writeBatch(db);
  if (!own)
    batch.set(doc(db, "usernames", lower), {
      uid: u.uid,
      t: serverTimestamp(),
    });
  batch.set(doc(db, "users", u.uid, "meta", "profile"), {
    name,
    t: Date.now(),
  });
  try {
    await batch.commit();
  } catch (e) {
    throw new Error(
      e?.code === "permission-denied"
        ? "That name is taken or not allowed."
        : "Could not save the name. Check your connection.",
    );
  }
  nick = name;
  nickFail = false;
  try {
    await updateProfile(u, { displayName: name });
  } catch {}
  emit(); // the account panel and the leaderboard pick the name up
}

const docId = (key) => encodeURIComponent(key);
const kv = (uid) => collection(db, "users", uid, "kv");

// Track local writes so they can be pushed later.
function hookStorage() {
  Storage.prototype.setItem = function (key, value) {
    rawSet.call(this, key, value);
    if (this === localStorage && !applyingRemote && isSyncKey(String(key))) {
      touch(String(key));
      dirty.add(String(key));
      schedulePush();
    }
  };
  Storage.prototype.removeItem = function (key) {
    rawRemove.call(this, key);
    if (this === localStorage && !applyingRemote && isSyncKey(String(key))) {
      touch(String(key));
      dirty.add(String(key));
      schedulePush();
    }
  };
}

function schedulePush() {
  if (!user) return;
  clearTimeout(timer);
  timer = setTimeout(pushDirty, 2000);
}

async function pushDirty() {
  if (!user || syncing || !dirty.size) return;
  const keys = [...dirty];
  dirty.clear();
  const meta = readMeta();
  try {
    for (const key of keys) {
      const value = rawGet.call(localStorage, key);
      const ref = doc(db, "users", user.uid, "kv", docId(key));
      if (value === null) await deleteDoc(ref);
      else if (value.length <= MAX_VALUE)
        await setDoc(ref, { k: key, v: value, t: meta[key] || Date.now() });
    }
    setStatus("synced", "All changes saved to your account.");
  } catch (e) {
    keys.forEach((k) => dirty.add(k));
    setStatus("error", `Sync failed: ${e.message}`);
  }
}

// Called after login: merge this device with the account.
async function fullSync() {
  if (!user) return;
  syncing = true;
  setStatus("syncing", "Syncing…");
  try {
    const snap = await getDocs(kv(user.uid));
    const cloud = {};
    snap.forEach((d) => {
      const x = d.data();
      if (x && typeof x.k === "string") cloud[x.k] = x;
    });

    const meta = readMeta();
    const localKeys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (isSyncKey(k)) localKeys.push(k);
    }

    let changedLocal = false;
    const toUpload = [];
    const all = new Set([...localKeys, ...Object.keys(cloud)]);

    for (const key of all) {
      if (!isSyncKey(key)) continue;
      const c = cloud[key];
      const lv = rawGet.call(localStorage, key);
      const lt = meta[key] || 0;
      if (c && lv !== null && c.v === lv) continue;
      if (c && (lv === null || (c.t || 0) > lt)) {
        applyingRemote = true;
        try {
          rawSet.call(localStorage, key, c.v);
        } finally {
          applyingRemote = false;
        }
        meta[key] = c.t || Date.now();
        changedLocal = true;
      } else if (lv !== null) {
        toUpload.push(key);
        if (!lt) meta[key] = Date.now();
      }
    }
    writeMeta(meta);
    toUpload.forEach((k) => dirty.add(k));
    syncing = false;
    await pushDirty();

    if (changedLocal) {
      setStatus("synced", "Loaded your data from the account. Reloading…");
      setTimeout(() => location.reload(), 600);
    } else {
      setStatus("synced", "Your data is up to date.");
    }
  } catch (e) {
    syncing = false;
    setStatus("error", `Sync failed: ${e.message}`);
  }
}

const ERRORS = {
  "auth/invalid-credential": "Wrong e-mail or password.",
  "auth/user-not-found": "No account with this e-mail.",
  "auth/wrong-password": "Wrong password.",
  "auth/email-already-in-use": "This e-mail already has an account.",
  "auth/weak-password": "Password must be at least 6 characters.",
  "auth/invalid-email": "Invalid e-mail address.",
  "auth/popup-closed-by-user": "Sign-in window was closed.",
  "auth/unauthorized-domain":
    "This website address is not allowed yet. Add it under Firebase → Authentication → Settings → Authorized domains.",
  "auth/too-many-requests": "Too many attempts. Try again later.",
  "auth/operation-not-allowed":
    "This sign-in method is not enabled. Firebase → Authentication → Sign-in method: turn on Google and Email/Password.",
  "auth/network-request-failed": "Network error. Check your connection.",
  "auth/popup-blocked":
    "The browser blocked the sign-in window. Allow pop-ups for this site.",
  "auth/api-key-not-valid.-please-pass-a-valid-api-key.":
    "Invalid Firebase API key.",
};
const nice = (e) => {
  if (ERRORS[e.code]) return ERRORS[e.code];
  if (location.hostname === "127.0.0.1" || location.protocol === "file:")
    return `Open the site as http://localhost:PORT instead of ${location.host || "a file"}; Firebase does not accept this address. (${e.code || e.message})`;
  return `${e.code || ""} ${e.message}`.trim();
};

export async function signInGoogle() {
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (e) {
    setStatus("error", nice(e));
  }
}
export async function signInEmail(email, password) {
  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (e) {
    setStatus("error", nice(e));
  }
}
// The sign-up window passes the chosen name; the account and the name are created together.
// Returns true when the account was created.
export async function signUpEmail(email, password, name) {
  if (name !== undefined) {
    const err = await checkName(name);
    if (err) {
      setStatus("error", err);
      return false;
    }
  }
  nameBusy = true;
  try {
    await createUserWithEmailAndPassword(auth, email, password);
  } catch (e) {
    nameBusy = false;
    setStatus("error", nice(e));
    return false;
  }
  if (name) {
    try {
      await saveName(name);
    } catch (e) {
      // e.g. someone took the name a second ago: the account exists, the name window opens again
      setStatus("error", `Account created. ${e.message}`);
    }
  }
  nameBusy = false;
  emit();
  return true;
}
export async function resetPassword(email) {
  try {
    await sendPasswordResetEmail(auth, email);
    setStatus("signed-out", "Password reset e-mail sent.");
  } catch (e) {
    setStatus("error", nice(e));
  }
}
export async function logOut() {
  await pushDirty();
  // Only throw the local copy away when it is safely in the account.
  if (
    dirty.size &&
    !confirm(
      "Some of your latest progress could not be saved to your account. Sign out anyway and lose it?",
    )
  )
    return;
  await signOut(auth);
  wipeLocal();
  location.reload(); // start again from a clean, signed-out state
}
export const currentUser = () => user;

export function initCloud() {
  try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
  } catch (e) {
    setStatus("error", `Cloud unavailable: ${e.message}`);
    return;
  }
  hookStorage();
  onAuthStateChanged(auth, (u) => {
    user = u;
    if (u) {
      // Data left on this device by a different account must never mix into this one.
      const owner = rawGet.call(localStorage, OWNER_KEY);
      if (owner && owner !== u.uid) wipeLocal();
      rawSet.call(localStorage, OWNER_KEY, u.uid);
      fullSync();
      loadNick();
    } else {
      nick = null;
      nickLoaded = false;
      nickFail = false;
      setStatus("signed-out", "");
    }
  });
  window.addEventListener("online", () => {
    if (user) pushDirty();
  });
  window.addEventListener("beforeunload", () => {
    if (user && dirty.size) pushDirty();
  });
}
