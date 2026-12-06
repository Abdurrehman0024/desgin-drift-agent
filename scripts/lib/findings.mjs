// Identity of a finding across runs. The key says WHAT drifted; the fingerprint
// also pins the two values, so an approval goes stale when either side moves.
import { sha1 } from './common.mjs';

export function keyOf(c) {
  // Variant is part of identity so one approval cannot cover sibling variants.
  const component = c.variant && c.variant !== 'default' ? `${c.component}/${c.variant}` : c.component || '*';
  return [c.kind, component, c.property || '*', c.mode || 'default'].join('|');
}

export function fingerprintOf(c) {
  return sha1([keyOf(c), c.figma?.normalized ?? '', c.code?.normalized ?? ''].join('|')).slice(0, 16);
}

export function globMatch(pattern, value) {
  if (pattern === undefined || pattern === '*') return true;
  const re = new RegExp('^' + String(pattern).split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i');
  return re.test(String(value ?? ''));
}

export function ruleMatches(rule, c) {
  return ['kind', 'component', 'variant', 'property', 'mode'].every((k) => globMatch(rule.match?.[k], c[k] ?? (k === 'mode' ? 'default' : '')));
}
