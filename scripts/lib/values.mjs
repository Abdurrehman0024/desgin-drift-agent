// Value normalisation and comparison with tolerances. Returns equal=null when
// the two values cannot be compared honestly (e.g. line-height ratio vs px).
import { deltaE, parseColor, toHex } from './color.mjs';

const WEIGHTS = {
  thin: 100, hairline: 100, extralight: 200, ultralight: 200, light: 300,
  regular: 400, normal: 400, book: 400, medium: 500, semibold: 600, demibold: 600,
  bold: 700, extrabold: 800, ultrabold: 800, black: 900, heavy: 900,
};

const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export function parseWeight(v) {
  const s = String(v).trim().toLowerCase();
  if (/^\d{3}$/.test(s)) return Number(s);
  return WEIGHTS[s.replace(/italic|oblique/g, '').replace(/[\s_-]+/g, '')] ?? null;
}

export function parseDimension(v, remBase = 16) {
  const m = String(v).trim().toLowerCase().match(/^(-?\d*\.?\d+)(px|rem)?$/);
  if (!m) return null;
  return m[2] === 'rem' ? parseFloat(m[1]) * remBase : parseFloat(m[1]);
}

function parseDimList(v, remBase) {
  const parts = String(v).trim().split(/\s+/);
  if (parts.length < 2) return null;
  const nums = parts.map((p) => parseDimension(p, remBase));
  return nums.every((n) => n != null) ? nums : null;
}

function parseLineHeight(v, remBase) {
  const s = String(v).trim().toLowerCase();
  if (s.endsWith('%')) return { unit: 'ratio', v: parseFloat(s) / 100 };
  if (s.endsWith('rem')) return { unit: 'px', v: parseFloat(s) * remBase };
  if (s.endsWith('px')) return { unit: 'px', v: parseFloat(s) };
  const n = Number(s);
  if (Number.isNaN(n)) return null;
  return n <= 4 ? { unit: 'ratio', v: n } : { unit: 'px', v: n };
}

const fmtLH = (x) => (x.unit === 'px' ? `${round(x.v)}px` : `${round(x.v, 3)}`);
const firstFamily = (s) => s.split(',')[0].replace(/["']/g, '').trim().toLowerCase();
const normStr = (s) => String(s).trim().replace(/\s+/g, ' ').toLowerCase();

function result(type, equal, figma, code, delta, extra = {}) {
  return { type, equal, figma, code, delta, ...extra };
}

export function compareValues(property, figmaRaw, codeRaw, tol) {
  const prop = String(property || '').toLowerCase();
  const f = String(figmaRaw ?? '').trim();
  const c = String(codeRaw ?? '').trim();

  if (/weight/.test(prop)) {
    const fw = parseWeight(f), cw = parseWeight(c);
    if (fw != null && cw != null) return result('font-weight', fw === cw, fw, cw, Math.abs(fw - cw));
  }

  const fc = parseColor(f), cc = parseColor(c);
  if (fc && cc) {
    const dE = deltaE(fc, cc);
    const dA = Math.abs(fc.a - cc.a);
    return result('color', dE <= tol.colorDeltaE && dA <= tol.alpha, toHex(fc), toHex(cc), round(dE), { alphaDelta: round(dA, 3) });
  }

  if (/line-?height|leading/.test(prop)) {
    const fl = parseLineHeight(f, tol.remBase), cl = parseLineHeight(c, tol.remBase);
    if (fl && cl) {
      if (fl.unit !== cl.unit) {
        return result('line-height', null, fmtLH(fl), fmtLH(cl), null, { note: 'ratio vs px: needs the font size to compare' });
      }
      const d = Math.abs(fl.v - cl.v);
      return result('line-height', d <= (fl.unit === 'px' ? tol.px : tol.ratio), fmtLH(fl), fmtLH(cl), round(d, 3));
    }
  }

  const fd = parseDimension(f, tol.remBase), cd = parseDimension(c, tol.remBase);
  if (fd != null && cd != null) {
    const d = Math.abs(fd - cd);
    return result('dimension', d <= tol.px, `${round(fd)}px`, `${round(cd)}px`, round(d));
  }

  const fl = parseDimList(f, tol.remBase), cl = parseDimList(c, tol.remBase);
  if (fl && cl && fl.length === cl.length) {
    const d = Math.max(...fl.map((n, i) => Math.abs(n - cl[i])));
    const fmt = (xs) => xs.map((n) => `${round(n)}px`).join(' ');
    return result('dimension-list', d <= tol.px, fmt(fl), fmt(cl), round(d));
  }

  if (/family|font/.test(prop)) {
    return result('font-family', firstFamily(f) === firstFamily(c), firstFamily(f), firstFamily(c), null);
  }

  if (!f || !c) return result('missing', false, f || null, c || null, null);
  if (c.includes('var(')) return result('unresolved', null, normStr(f), normStr(c), null, { note: 'code value still references an unresolved var()' });
  return result('string', normStr(f) === normStr(c), normStr(f), normStr(c), null);
}

export function severityOf(cmp, kind) {
  if (kind === 'token-missing') return 'low';
  if (cmp?.equal === null) return 'review';
  if (cmp?.type === 'color') return cmp.delta >= 10 || cmp.alphaDelta >= 0.2 ? 'high' : 'medium';
  if (cmp?.type?.startsWith('dimension')) return cmp.delta >= 4 ? 'high' : 'medium';
  if (cmp?.type === 'font-weight' || cmp?.type === 'font-family') return 'high';
  return 'medium';
}
