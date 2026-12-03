// Navbar dropdown groups (desktop). On <=1200px the CSS flattens the groups
// into the hamburger menu, so this only handles open/close behaviour.
export function initNavGroups(onLayout) {
  const groups = [...document.querySelectorAll(".nav-group")];
  if (!groups.length) return;

  const closeAll = (except) =>
    groups.forEach((g) => {
      if (g === except) return;
      g.classList.remove("open");
      g.querySelector(".nav-group-btn")?.setAttribute("aria-expanded", "false");
    });

  groups.forEach((g) => {
    const btn = g.querySelector(".nav-group-btn");
    // mouse devices: dropdown opens on hover only (CSS), click does nothing.
    // touch devices (no hover): tap toggles it.
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (matchMedia("(hover: hover)").matches) return;
      const open = !g.classList.contains("open");
      closeAll(g);
      g.classList.toggle("open", open);
      btn.setAttribute("aria-expanded", String(open));
    });
  });

  // any outside click or any link click closes the dropdowns
  document.addEventListener("click", (e) => {
    if (e.target.closest(".nav-group-btn")) return;
    closeAll();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeAll();
  });

  // keep the sliding underline correct after resize / font load
  let t;
  window.addEventListener("resize", () => {
    clearTimeout(t);
    t = setTimeout(() => onLayout?.(), 80);
  });
  document.fonts?.ready?.then(() => onLayout?.());
}