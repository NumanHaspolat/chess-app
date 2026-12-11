// Bottom navigation bar for phones (CSS only shows it on narrow screens).
// It does not route by itself: it clicks the real navigation links, so pages open exactly like from the top menu.
const ITEMS = [
  { id: "home", label: "Home", img: "wR", href: null, pages: ["home"] },
  {
    id: "online",
    label: "Play",
    img: "wQ",
    href: "#online",
    pages: ["online", "bot", "play"],
  },
  {
    id: "analyse",
    label: "Analyse",
    img: "wB",
    href: "#analyse",
    pages: ["analyse"],
  },
  {
    id: "puzzles",
    label: "Puzzles",
    img: "wN",
    href: "#puzzles",
    pages: ["puzzles"],
  },
  {
    id: "profile",
    label: "Profile",
    img: "wK",
    href: "#profile",
    pages: ["profile"],
  },
];

function currentPage() {
  const a = document.querySelector(".nav-link.active");
  if (a) return (a.getAttribute("href") || "").slice(1);
  const home = document.getElementById("home");
  if (home && !home.hidden) return "home";
  return "";
}

function init() {
  if (document.getElementById("bottom-nav")) return;
  const nav = document.createElement("nav");
  nav.id = "bottom-nav";
  nav.className = "bottom-nav";
  nav.setAttribute("aria-label", "Main");
  for (const it of ITEMS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "bn-item";
    b.dataset.bn = it.id;
    b.innerHTML = `<img src="./assets/pieces/${it.img}.png" alt="" /><span>${it.label}</span>`;
    nav.append(b);
  }
  document.body.append(nav);

  nav.addEventListener("click", (e) => {
    const b = e.target.closest("[data-bn]");
    if (!b) return;
    const it = ITEMS.find((x) => x.id === b.dataset.bn);
    if (!it) return;
    if (it.href)
      document.querySelector(`.nav-link[href="${it.href}"]`)?.click();
    else document.querySelector(".nav-brand")?.click();
    scrollTo({ top: 0, behavior: "smooth" });
  });

  const paint = () => {
    const p = currentPage();
    nav.querySelectorAll("[data-bn]").forEach((b) => {
      const it = ITEMS.find((x) => x.id === b.dataset.bn);
      b.classList.toggle("on", it.pages.includes(p));
    });
  };
  const watch = (node, opts) =>
    node && new MutationObserver(paint).observe(node, opts);
  watch(document.querySelector(".nav-links"), {
    attributes: true,
    subtree: true,
    attributeFilter: ["class"],
  });
  watch(document.getElementById("home"), {
    attributes: true,
    attributeFilter: ["hidden"],
  });
  window.addEventListener("hashchange", paint);
  paint();

  // the keyboard covers the bar: hide it while someone types
  const typing = (t) => t?.matches?.("input, textarea, select");
  document.addEventListener(
    "focusin",
    (e) => typing(e.target) && document.body.classList.add("kbd"),
  );
  document.addEventListener("focusout", () =>
    document.body.classList.remove("kbd"),
  );
}

if (document.readyState === "loading")
  document.addEventListener("DOMContentLoaded", init);
else init();
