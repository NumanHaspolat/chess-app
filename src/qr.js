// Tiny QR code generator (byte mode, error correction L, versions 1-10 = up to 271 bytes).
// qrSvg(text, {size, dark, light}) returns an SVG string. No dependencies.
// Layout: [ecc codewords per block, blocks in group 1, data per block g1, blocks in group 2, data per block g2]
const VER = [
  null,
  [7, 1, 19, 0, 0],
  [10, 1, 34, 0, 0],
  [15, 1, 55, 0, 0],
  [20, 1, 80, 0, 0],
  [26, 1, 108, 0, 0],
  [18, 2, 68, 0, 0],
  [20, 2, 78, 0, 0],
  [24, 2, 97, 0, 0],
  [30, 2, 116, 0, 0],
  [18, 2, 68, 2, 69],
];
const ALIGN = [
  null,
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

// ---- Reed-Solomon over GF(256)
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
const gmul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function rsGenerator(deg) {
  let g = [1];
  for (let i = 0; i < deg; i++) {
    const next = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) {
      next[j] ^= g[j];
      next[j + 1] ^= gmul(g[j], EXP[i]);
    }
    g = next;
  }
  return g; // highest degree first, leading 1
}
function rsRemainder(data, deg) {
  const gen = rsGenerator(deg);
  const res = new Array(deg).fill(0);
  for (const b of data) {
    const factor = b ^ res.shift();
    res.push(0);
    if (factor)
      for (let i = 0; i < deg; i++) res[i] ^= gmul(gen[i + 1], factor);
  }
  return res;
}

// ---- bit helpers
function pushBits(bits, val, len) {
  for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
}

function encodeData(bytes, ver) {
  const [ecc, b1, d1, b2, d2] = VER[ver];
  const capacity = b1 * d1 + b2 * d2;
  const bits = [];
  pushBits(bits, 0b0100, 4); // byte mode
  pushBits(bits, bytes.length, ver < 10 ? 8 : 16);
  for (const b of bytes) pushBits(bits, b, 8);
  const maxBits = capacity * 8;
  pushBits(bits, 0, Math.min(4, maxBits - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    data.push(v);
  }
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11)
    data.push(pad);
  // split into blocks, add ECC, interleave
  const blocks = [];
  let pos = 0;
  for (let i = 0; i < b1 + b2; i++) {
    const n = i < b1 ? d1 : d2;
    const chunk = data.slice(pos, pos + n);
    pos += n;
    blocks.push({ data: chunk, ecc: rsRemainder(chunk, ecc) });
  }
  const out = [];
  const maxLen = Math.max(d1, d2);
  for (let i = 0; i < maxLen; i++)
    for (const b of blocks) if (i < b.data.length) out.push(b.data[i]);
  for (let i = 0; i < ecc; i++) for (const b of blocks) out.push(b.ecc[i]);
  return out;
}

// ---- matrix
function makeMatrix(ver) {
  const n = ver * 4 + 17;
  const m = Array.from({ length: n }, () => new Array(n).fill(0));
  const fn = Array.from({ length: n }, () => new Array(n).fill(false)); // function modules
  const set = (x, y, dark) => {
    if (x < 0 || y < 0 || x >= n || y >= n) return;
    m[y][x] = dark ? 1 : 0;
    fn[y][x] = true;
  };
  // finder patterns + separators
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, d !== 2 && d !== 4);
      }
  };
  finder(3, 3);
  finder(n - 4, 3);
  finder(3, n - 4);
  // timing
  for (let i = 8; i < n - 8; i++) {
    set(i, 6, i % 2 === 0);
    set(6, i, i % 2 === 0);
  }
  // alignment
  const al = ALIGN[ver];
  for (const cy of al)
    for (const cx of al) {
      if (
        (cx === 6 && cy === 6) ||
        (cx === 6 && cy === n - 7) ||
        (cx === n - 7 && cy === 6)
      )
        continue;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++)
          set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  // reserve format area (filled later) + dark module
  for (let i = 0; i < 9; i++) {
    fn[8][i] = true;
    fn[i][8] = true;
  }
  for (let i = 0; i < 8; i++) {
    fn[8][n - 1 - i] = true;
    fn[n - 1 - i][8] = true;
  }
  set(8, n - 8, true);
  // version info
  if (ver >= 7) {
    let rem = ver;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (ver << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = (bits >>> i) & 1;
      const a = n - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, bit);
      set(b, a, bit);
    }
  }
  return { n, m, fn };
}

function placeData(mx, codewords) {
  const { n, m, fn } = mx;
  const bits = [];
  for (const c of codewords) pushBits(bits, c, 8);
  let i = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? n - 1 - vert : vert;
        if (!fn[y][x] && i < bits.length) m[y][x] = bits[i++];
      }
    }
  }
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x, y) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function drawFormat(m, n, mask) {
  const data = (0b01 << 3) | mask; // error correction L = 01
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  const bit = (i) => (bits >>> i) & 1;
  for (let i = 0; i <= 5; i++) m[i][8] = bit(i);
  m[7][8] = bit(6);
  m[8][8] = bit(7);
  m[8][7] = bit(8);
  for (let i = 9; i < 15; i++) m[8][14 - i] = bit(i);
  for (let i = 0; i < 8; i++) m[8][n - 1 - i] = bit(i);
  for (let i = 8; i < 15; i++) m[n - 15 + i][8] = bit(i);
  m[n - 8][8] = 1;
}

function penalty(m, n) {
  let score = 0;
  const run = (get) => {
    for (let a = 0; a < n; a++) {
      let len = 1;
      for (let b = 1; b < n; b++) {
        if (get(a, b) === get(a, b - 1)) {
          len++;
          if (len === 5) score += 3;
          else if (len > 5) score++;
        } else len = 1;
      }
    }
  };
  run((r, c) => m[r][c]);
  run((c, r) => m[r][c]);
  for (let y = 0; y < n - 1; y++)
    for (let x = 0; x < n - 1; x++) {
      const v = m[y][x];
      if (v === m[y][x + 1] && v === m[y + 1][x] && v === m[y + 1][x + 1])
        score += 3;
    }
  const pat = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const pat2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  const scan = (get) => {
    for (let a = 0; a < n; a++)
      for (let b = 0; b <= n - 11; b++) {
        let p1 = true;
        let p2 = true;
        for (let k = 0; k < 11; k++) {
          const v = get(a, b + k);
          if (v !== pat[k]) p1 = false;
          if (v !== pat2[k]) p2 = false;
        }
        if (p1) score += 40;
        if (p2) score += 40;
      }
  };
  scan((r, c) => m[r][c]);
  scan((c, r) => m[r][c]);
  let dark = 0;
  for (const row of m) for (const v of row) dark += v;
  score += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return score;
}

export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(String(text))];
  let ver = 0;
  for (let v = 1; v <= 10; v++) {
    const [, b1, d1, b2, d2] = VER[v];
    const cap = b1 * d1 + b2 * d2;
    const lenBits = v < 10 ? 8 : 16;
    if (Math.ceil((4 + lenBits + bytes.length * 8) / 8) <= cap) {
      ver = v;
      break;
    }
  }
  if (!ver) throw new Error("QR: text too long");
  const code = encodeData(bytes, ver);
  let best = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const mx = makeMatrix(ver);
    placeData(mx, code);
    const { n, m, fn } = mx;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        if (!fn[y][x] && MASKS[mask](x, y)) m[y][x] ^= 1;
    drawFormat(m, n, mask);
    const s = penalty(m, n);
    if (s < bestScore) {
      bestScore = s;
      best = m;
    }
  }
  return best;
}

export function qrSvg(
  text,
  { size = 220, dark = "#000", light = "#fff", quiet = 3 } = {},
) {
  const m = qrMatrix(text);
  const n = m.length;
  const total = n + quiet * 2;
  let d = "";
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (m[y][x]) {
        let w = 1;
        while (x + w < n && m[y][x + w]) w++;
        d += `M${x + quiet} ${y + quiet}h${w}v1h-${w}z`;
        x += w - 1;
      }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${size}" height="${size}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${total}" height="${total}" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`;
}
