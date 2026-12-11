// Small celebration helpers: confetti burst and "new peak" detection. No dependencies.
const reduced = () => {
  try {
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
};

const COLORS = [
  "#ffb35c",
  "#2ea87e",
  "#3d8bfd",
  "#e0597a",
  "#d9a441",
  "#b86bd6",
  "#ffffff",
];

// confetti({ count, power }): bursts from the lower middle of the screen, cleans itself up after ~3.5 s
export function confetti({ count = 120, power = 1 } = {}) {
  if (reduced() || typeof document === "undefined") return;
  const cv = document.createElement("canvas");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = (cv.width = innerWidth * dpr);
  const H = (cv.height = innerHeight * dpr);
  cv.style.cssText =
    "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9500";
  document.body.appendChild(cv);
  const g = cv.getContext("2d");
  const ps = Array.from({ length: count }, () => {
    const side = Math.random() < 0.5 ? -1 : 1;
    const a = -Math.PI / 2 + side * (0.15 + Math.random() * 0.7);
    const v = (9 + Math.random() * 11) * dpr * power;
    return {
      x: W / 2 + side * W * 0.18 * Math.random(),
      y: H * 0.8,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      w: (5 + Math.random() * 6) * dpr,
      h: (3 + Math.random() * 5) * dpr,
      r: Math.random() * 6.28,
      vr: (Math.random() - 0.5) * 0.4,
      c: COLORS[(Math.random() * COLORS.length) | 0],
    };
  });
  const t0 = performance.now();
  (function frame(now) {
    const t = now - t0;
    g.clearRect(0, 0, W, H);
    const fade = t > 2600 ? Math.max(0, 1 - (t - 2600) / 900) : 1;
    for (const p of ps) {
      p.vy += 0.38 * dpr;
      p.vx *= 0.992;
      p.x += p.vx;
      p.y += p.vy;
      p.r += p.vr;
      g.save();
      g.globalAlpha = fade;
      g.translate(p.x, p.y);
      g.rotate(p.r);
      g.fillStyle = p.c;
      g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      g.restore();
    }
    if (t < 3500) requestAnimationFrame(frame);
    else cv.remove();
  })(t0);
}

// true when `rating` is higher than every rating stored before for this key (the very first value is only stored)
export function checkPeak(key, rating) {
  const k = `cx-peak-${key}`;
  let prev = 0;
  try {
    prev = parseInt(localStorage.getItem(k) || "0", 10) || 0;
  } catch {}
  if (rating > prev) {
    try {
      localStorage.setItem(k, String(rating));
    } catch {}
    return prev > 0;
  }
  return false;
}
