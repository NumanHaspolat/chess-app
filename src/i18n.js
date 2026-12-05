// Language support (English / Türkçe) without touching the rest of the code.
//
// How it works: the site is written in English. When Turkish is selected, every piece of text that
// appears on the page (also text added later by other scripts) is looked up in src/i18n-tr.js and
// replaced. English is always the fallback, so a missing translation just stays English.
// Dictionary keys may contain {name} placeholders ("Level {n}" -> "Seviye {n}").
//
// The default language is English; Turkish is used only after it is chosen in Profile → Settings.
// Debug: in Turkish mode, window.__i18nMissing() prints the texts that were not translated yet.
const KEY = "azurite-lang";
const ATTRS = ["placeholder", "title", "aria-label", "alt"];
const SKIP = "script,style,textarea,[data-no-i18n],.board,.moves";

let lang = "en";
let exact = new Map();
let patterns = []; // { re, out, head }
let ready = false;
const cache = new Map();
const missing = new Set();
const nodeState = new WeakMap(); // text node / element -> { orig, out } / { attr: {orig,out} }
let observer = null;
let queue = new Set();
let scheduled = false;
const listeners = new Set();

const safeGet = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

export function getLang() {
  return lang;
}

function detect() {
  // English unless the player chose Turkish in Settings.
  return safeGet() === "tr" ? "tr" : "en";
}

// ---------------------------------------------------------------- dictionary
function compile(dict) {
  exact = new Map();
  patterns = [];
  cache.clear();
  for (const [k, v] of Object.entries(dict)) {
    if (!/\{\w+\}/.test(k)) {
      exact.set(k, v);
      continue;
    }
    const names = [];
    let src = "";
    let last = 0;
    k.replace(/\{(\w+)\}/g, (m, name, idx) => {
      src += esc(k.slice(last, idx)) + "(.+?)";
      names.push(name);
      last = idx + m.length;
      return m;
    });
    src += esc(k.slice(last));
    const head = k.indexOf("{") > 0 ? k.slice(0, k.indexOf("{")) : "";
    patterns.push({
      re: new RegExp("^" + src + "$", "s"),
      names,
      out: v,
      head,
      len: k.length,
    });
  }
  // longer (more specific) patterns first
  patterns.sort((a, b) => b.len - a.len);
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function tr(text, depth = 0) {
  if (!text) return text;
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  const core = m[2].replace(/\s+/g, " ");
  if (!core || !/[A-Za-z]{2}/.test(core)) return text;
  let out = cache.get(core);
  if (out === undefined) {
    out = exact.get(core);
    if (out === undefined && depth < 3) {
      for (const p of patterns) {
        if (p.head && !core.startsWith(p.head)) continue;
        const r = p.re.exec(core);
        if (!r) continue;
        const vals = {};
        p.names.forEach((n, i) => (vals[n] = tr(r[i + 1], depth + 1)));
        out = p.out.replace(/\{(\w+)\}/g, (_, n) => vals[n] ?? "");
        break;
      }
    }
    if (out === undefined) out = null;
    if (cache.size > 4000) cache.clear();
    cache.set(core, out);
  }
  if (out === null) {
    if (/[A-Za-z]{3}/.test(core) && !/^[\d\s.,:;%+\-–—/()·×#]*$/.test(core))
      missing.add(core);
    return text;
  }
  return m[1] + out + m[3];
}

// ---------------------------------------------------------------- DOM
function skipped(el) {
  return !el || !!el.closest?.(SKIP);
}

function doText(node) {
  const st = nodeState.get(node);
  if (st && node.data === st.out) return; // our own output
  const orig = node.data;
  if (lang !== "tr") {
    nodeState.delete(node);
    return;
  }
  if (skipped(node.parentElement)) return;
  const out = tr(orig);
  if (out !== orig) {
    nodeState.set(node, { orig, out });
    node.data = out;
  } else nodeState.delete(node);
}

function doAttrs(el) {
  if (el.nodeType !== 1 || skipped(el)) return;
  let st = nodeState.get(el);
  for (const a of ATTRS) {
    if (!el.hasAttribute(a)) continue;
    const cur = el.getAttribute(a);
    if (st?.[a] && cur === st[a].out) continue;
    if (lang !== "tr") continue;
    const out = tr(cur);
    if (out !== cur) {
      st = st || {};
      st[a] = { orig: cur, out };
      el.setAttribute(a, out);
    }
  }
  if (st) nodeState.set(el, st);
}

function walk(root) {
  if (root.nodeType === 3) return doText(root);
  if (root.nodeType !== 1) return;
  if (skipped(root)) return;
  doAttrs(root);
  const w = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    {
      acceptNode(n) {
        if (n.nodeType === 1 && n.matches(SKIP))
          return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    },
  );
  let n = w.nextNode();
  while (n) {
    if (n.nodeType === 3) doText(n);
    else doAttrs(n);
    n = w.nextNode();
  }
}

function restore(root) {
  const w = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
  );
  let n = w.currentNode;
  while (n) {
    const st = nodeState.get(n);
    if (st) {
      if (n.nodeType === 3) {
        if (n.data === st.out) n.data = st.orig;
      } else {
        for (const a of ATTRS)
          if (st[a] && n.getAttribute(a) === st[a].out)
            n.setAttribute(a, st[a].orig);
      }
      nodeState.delete(n);
    }
    n = w.nextNode();
  }
}

function flush() {
  scheduled = false;
  if (!ready) return;
  const items = [...queue];
  queue = new Set();
  observer?.disconnect();
  try {
    for (const n of items) if (n.isConnected) walk(n);
  } finally {
    observe();
  }
}
function enqueue(n) {
  queue.add(n);
  if (!scheduled) {
    scheduled = true;
    requestAnimationFrame(flush);
  }
}

function observe() {
  if (!observer) {
    observer = new MutationObserver((recs) => {
      if (lang !== "tr") return;
      for (const r of recs) {
        if (r.type === "childList")
          r.addedNodes.forEach(
            (n) => (n.nodeType === 1 || n.nodeType === 3) && enqueue(n),
          );
        else if (r.type === "characterData") enqueue(r.target);
        else if (r.type === "attributes") enqueue(r.target);
      }
    });
  }
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRS,
  });
}

// ---------------------------------------------------------------- public API
// For strings built in JS (rarely needed: the DOM translator already covers visible text).
export function t(text, vars) {
  let s = lang === "tr" ? tr(String(text)) : String(text);
  if (vars)
    s = s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : `{${k}}`));
  return s;
}
export function onLangChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function setLang(next, { save = true } = {}) {
  next = next === "tr" ? "tr" : "en";
  if (save) {
    try {
      localStorage.setItem(KEY, next);
    } catch {}
  }
  if (next === "tr" && !exact.size) {
    try {
      const mod = await import("./i18n-tr.js");
      compile(mod.default);
    } catch (e) {
      console.warn("[i18n] dictionary failed to load", e);
      next = "en";
    }
  }
  lang = next;
  document.documentElement.lang = lang;
  observer?.disconnect();
  if (lang === "tr") walk(document.body);
  else restore(document.body);
  retitle();
  observe();
  syncPicker();
  listeners.forEach((fn) => fn(lang));
}

let origTitle = "";
function retitle() {
  if (!origTitle) origTitle = document.title;
  document.title = lang === "tr" ? tr(origTitle) : origTitle;
}

// ---------------------------------------------------------------- native dialogs
for (const name of ["alert", "confirm", "prompt"]) {
  const orig = window[name]?.bind(window);
  if (!orig) continue;
  window[name] = (msg, ...rest) =>
    orig(lang === "tr" ? tr(String(msg ?? "")) : msg, ...rest);
}

// ---------------------------------------------------------------- language picker (Profile -> Settings)
function syncPicker() {
  const s = document.getElementById("setting-language");
  if (s && s.value !== lang) s.value = lang;
}
function mountPicker() {
  const pane = document.querySelector('.profile-pane[data-pane="settings"]');
  if (!pane || document.getElementById("setting-language")) return;
  const sec = document.createElement("div");
  sec.className = "profile-progress-section";
  sec.innerHTML = `<h2>Language</h2>
    <div class="profile-settings-card"><div class="settings-row">
      <label for="setting-language">Language</label>
      <select id="setting-language" data-no-i18n><option value="en">English</option><option value="tr">Türkçe</option></select>
    </div></div>`;
  pane.prepend(sec);
  const sel = sec.querySelector("select");
  sel.value = lang;
  sel.addEventListener("change", () => setLang(sel.value));
  if (lang === "tr") walk(sec);
}

// other tabs / cloud sync can change the saved language
window.addEventListener("storage", (e) => {
  if (
    e.key === KEY &&
    (e.newValue === "tr" || e.newValue === "en") &&
    e.newValue !== lang
  )
    setLang(e.newValue, { save: false });
});

window.__i18nMissing = () => {
  const l = [...missing].sort();
  console.log(l.join("\n"));
  return l;
};

// ---------------------------------------------------------------- boot
export async function initI18n() {
  if (ready) return;
  ready = true;
  mountPicker();
  observe();
  await setLang(detect(), { save: false });
}
if (document.readyState === "loading")
  document.addEventListener("DOMContentLoaded", initI18n);
else initI18n();
