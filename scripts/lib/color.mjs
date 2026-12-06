// Colour parsing (hex, rgb, hsl, bare shadcn hsl channels, oklch) and CIE76 delta E.

const clamp01 = (x) => Math.min(1, Math.max(0, x));

function pct(p, scale = 1) {
  return p.endsWith('%') ? (parseFloat(p) / 100) * scale : parseFloat(p);
}

export function parseColor(input) {
  if (typeof input !== 'string') return null;
  const s = input.trim().toLowerCase();

  let m = s.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i) => parseInt(h.slice(i, i + 2), 16) / 255;
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) : 1 };
  }

  // shadcn v3 style bare channels: "222.2 84% 4.9%"
  m = s.match(/^(-?[\d.]+)\s+([\d.]+)%\s+([\d.]+)%(?:\s*\/\s*([\d.]+%?))?$/);
  if (m) {
    return { ...hslToRgb(parseFloat(m[1]), parseFloat(m[2]) / 100, parseFloat(m[3]) / 100), a: m[4] ? pct(m[4]) : 1 };
  }

  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (s === 'white') return { r: 1, g: 1, b: 1, a: 1 };
  if (s === 'black') return { r: 0, g: 0, b: 0, a: 1 };

  m = s.match(/^(rgba?|hsla?|oklch)\((.*)\)$/);
  if (!m || m[2].includes('var(')) return null;
  const fn = m[1];
  const parts = m[2].replace(/[,/]/g, ' ').split(/\s+/).filter(Boolean);
  if (parts.length < 3) return null;
  const a = parts[3] !== undefined ? pct(parts[3]) : 1;

  if (fn.startsWith('rgb')) {
    const ch = (p) => (p.endsWith('%') ? parseFloat(p) / 100 : parseFloat(p) / 255);
    return { r: ch(parts[0]), g: ch(parts[1]), b: ch(parts[2]), a };
  }
  if (fn.startsWith('hsl')) {
    const sl = (p) => (p.endsWith('%') ? parseFloat(p) / 100 : parseFloat(p) > 1 ? parseFloat(p) / 100 : parseFloat(p));
    return { ...hslToRgb(parseFloat(parts[0]), sl(parts[1]), sl(parts[2])), a };
  }
  const L = pct(parts[0]);
  const C = parts[1].endsWith('%') ? parseFloat(parts[1]) * 0.004 : parseFloat(parts[1]);
  return { ...oklchToRgb(L, C, parseFloat(parts[2]) || 0), a };
}

function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return { r: f(0), g: f(8), b: f(4) };
}

function oklchToRgb(L, C, H) {
  const hr = (H * Math.PI) / 180;
  const A = C * Math.cos(hr);
  const B = C * Math.sin(hr);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const enc = (x) => clamp01(x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
  return {
    r: enc(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: enc(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: enc(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  };
}

function toLab({ r, g, b }) {
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  return { L: 116 * f(Y) - 16, a: 500 * (f(X) - f(Y)), b: 200 * (f(Y) - f(Z)) };
}

export function deltaE(c1, c2) {
  const a = toLab(c1), b = toLab(c2);
  return Math.hypot(a.L - b.L, a.a - b.a, a.b - b.b);
}

export function toHex(c) {
  const h = (x) => Math.round(clamp01(x) * 255).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}${c.a < 1 ? h(c.a) : ''}`;
}
