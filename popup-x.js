// Every result popup (line / part / train complete, review-your-mistakes, puzzle solved, drill
// complete, game result) gets a ✕ in its top-right corner. Where the popup already has a
// "Close"/"Stop" button the ✕ simply presses it, so the app state stays consistent; otherwise
// it just hides the popup. Esc does the same for the popup on screen.
const CLOSE_VIA = {
  "bot-result-overlay": "bot-result-close",
  "puzzle-complete-overlay": "puzzle-btn-close",
  "drill-complete-overlay": "btn-drill-stop",
};

function dismiss(overlay) {
  const via =
    CLOSE_VIA[overlay.id] && document.getElementById(CLOSE_VIA[overlay.id]);
  if (via) via.click();
  else overlay.hidden = true;
}

export function initPopupClose() {
  document.querySelectorAll(".drill-complete-overlay").forEach((ov) => {
    const card = ov.querySelector(".drill-complete-card");
    if (!card || card.querySelector(".popup-x")) return;
    const x = document.createElement("button");
    x.type = "button";
    x.className = "popup-x";
    x.setAttribute("aria-label", "Close");
    x.textContent = "×";
    x.addEventListener("click", (e) => {
      e.stopPropagation();
      dismiss(ov);
    });
    card.prepend(x);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (document.querySelector(".hp-overlay:not([hidden])")) return; // the guide handles its own Esc
    const open = [...document.querySelectorAll(".drill-complete-overlay")].find(
      (o) => !o.hidden,
    );
    if (open) dismiss(open);
  });
}
