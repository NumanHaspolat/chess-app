// Performance mode ("lite"): switches off the expensive visual effects (blurs, shadows under
// every piece, endless decorative animations) and lightens live engine analysis.
// Auto = on for touch devices (phones, tablets) and when the browser asks to save data.
// The player can force it On/Off in Profile -> Settings -> Engine.
const KEY = "azurite-perf";

function read() {
  try {
    const v = localStorage.getItem(KEY);
    return v === "on" || v === "off" ? v : "auto";
  } catch {
    return "auto";
  }
}

function autoLite() {
  const touch = window.matchMedia?.("(pointer: coarse)").matches;
  const saveData = navigator.connection?.saveData;
  return !!(touch || saveData);
}

let mode = read();
export const isLite = () =>
  mode === "on" ? true : mode === "off" ? false : autoLite();

function apply() {
  document.documentElement.classList.toggle("lite", isLite());
}

export function initPerfMode() {
  apply();
  const anchor = document
    .getElementById("setting-live-depth")
    ?.closest(".profile-settings-card");
  if (!anchor || document.getElementById("setting-perf")) return;
  const row = document.createElement("div");
  row.className = "settings-row";
  row.innerHTML = `<label for="setting-perf">Performance mode (no blur or shadows, lighter analysis)</label>
    <select id="setting-perf">
      <option value="auto">Auto (on for phones and tablets)</option>
      <option value="on">Always on</option>
      <option value="off">Off</option>
    </select>`;
  anchor.appendChild(row);
  const sel = row.querySelector("select");
  sel.value = mode;
  sel.addEventListener("change", () => {
    mode = sel.value;
    try {
      if (mode === "auto") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, mode);
    } catch {}
    apply();
  });
}
