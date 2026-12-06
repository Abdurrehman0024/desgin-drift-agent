// Minimal CSS custom-property extractor: tracks selector/at-rule context so
// light and dark values stay separate, then resolves var() alias chains.

function lineIndex(s) {
  const starts = [0];
  for (let i = 0; i < s.length; i++) if (s[i] === '\n') starts.push(i + 1);
  return (off) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= off) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
}

export function detectMode(stack) {
  // Strip :not(...) so ":root:not(.dark)" is not read as dark.
  const ctx = stack.join(' ').toLowerCase().replace(/:not\([^)]*\)/g, '');
  if (/\.dark\b|\.theme-dark\b|\[data-(theme|mode)=["']?dark|prefers-color-scheme:\s*dark/.test(ctx)) return 'dark';
  // Breakpoint overrides are their own mode, not a second "default" value.
  if (/@media[^{]*(max-width|width\s*<)|\.mobile\b|\[data-(device|viewport)=["']?mobile/.test(ctx)) return 'mobile';
  if (/@media[^{]*(min-width|width\s*>)/.test(ctx)) return 'wide';
  return 'default';
}

export function parseCssVars(text, file) {
  // Blank out comments but keep offsets so line numbers stay right.
  const src = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  const lineAt = lineIndex(src);
  const out = [];
  const stack = [];
  let buf = '';
  let bufStart = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') {
      stack.push(buf.trim().replace(/\s+/g, ' '));
      buf = '';
      bufStart = i + 1;
    } else if (ch === '}' || ch === ';') {
      const m = buf.match(/^\s*(--[\w-]+)\s*:\s*([\s\S]*?)\s*$/);
      if (m) {
        out.push({
          name: m[1],
          raw: m[2].replace(/\s*!important$/i, ''),
          mode: detectMode(stack),
          context: stack.join(' > ') || '(top level)',
          file,
          line: lineAt(bufStart + buf.indexOf('--')),
        });
      }
      if (ch === '}') stack.pop();
      buf = '';
      bufStart = i + 1;
    } else {
      buf += ch;
    }
  }
  return out;
}

const VAR_RE = /var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g;

export function resolveVars(tokens) {
  const index = new Map();
  for (const t of tokens) index.set(`${t.mode}|${t.name}`, t); // later definition wins
  const resolve = (raw, mode, chain) =>
    raw.replace(VAR_RE, (all, name, fallback) => {
      if (chain.length > 12 || chain.includes(name)) return all;
      const hit = index.get(`${mode}|${name}`) || index.get(`default|${name}`);
      if (hit) return resolve(hit.raw, mode, [...chain, name]);
      return fallback != null ? resolve(fallback.trim(), mode, chain) : all;
    });
  for (const t of tokens) {
    t.resolved = resolve(t.raw, t.mode, [t.name]).trim();
    t.aliasOf = t.raw.match(/^var\(\s*(--[\w-]+)/)?.[1] ?? null;
  }
  return tokens;
}
