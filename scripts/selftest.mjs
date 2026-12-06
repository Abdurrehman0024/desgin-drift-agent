#!/usr/bin/env node
// Edge cases the comparison layer must get right. Run: node scripts/selftest.mjs
import assert from 'node:assert/strict';
import { parseCssVars, resolveVars } from './lib/css.mjs';
import { fingerprintOf, ruleMatches } from './lib/findings.mjs';
import { compareValues } from './lib/values.mjs';

const tol = { colorDeltaE: 2, alpha: 0.02, px: 0.5, ratio: 0.02, remBase: 16 };
const eq = (prop, f, c) => compareValues(prop, f, c, tol).equal;
let n = 0;
const t = (label, fn) => { fn(); n++; console.log(`ok  ${label}`); };

t('hex case and shorthand are equal', () => assert.equal(eq('color', '#FFF', '#ffffff'), true));
t('hex vs rgb() equal', () => assert.equal(eq('color', '#FF5A1F', 'rgb(255 90 31)'), true));
t('one step off is within ΔE tolerance', () => assert.equal(eq('color', '#FF5A1F', '#FF5B20'), true));
t('visibly different colour flagged', () => assert.equal(eq('color', '#FF5A1F', '#E04A10'), false));
t('alpha difference flagged', () => assert.equal(eq('color', '#000000', 'rgba(0,0,0,0.5)'), false));
t('8-digit hex alpha vs rgba equal', () => assert.equal(eq('color', '#00000080', 'rgba(0,0,0,0.502)'), true));
t('shadcn bare hsl channels parse', () => assert.equal(eq('color', '#ffffff', '0 0% 100%'), true));
t('oklch white equals #fff', () => assert.equal(eq('color', '#FFFFFF', 'oklch(1 0 0)'), true));
t('rem vs px', () => assert.equal(eq('padding', '16', '1rem'), true));
t('sub-pixel rounding tolerated', () => assert.equal(eq('radius', '15.5', '16px'), true));
t('real spacing drift flagged', () => assert.equal(eq('padding', '16', '12px'), false));
t('padding shorthand compared per side', () => assert.equal(eq('padding', '8px 16px', '0.5rem 1rem'), true));
t('font weight name vs number', () => assert.equal(eq('font-weight', 'SemiBold', '600'), true));
t('font weight drift', () => assert.equal(eq('font-weight', 'Bold', '600'), false));
t('line-height % vs ratio', () => assert.equal(eq('line-height', '150%', '1.5'), true));
t('line-height ratio vs px is not guessed', () => assert.equal(eq('line-height', '1.5', '24px'), null));
t('font family compares first family only', () => assert.equal(eq('font-family', 'Inter', '"Inter", system-ui, sans-serif'), true));
t('unresolved var() is not guessed', () => assert.equal(eq('shadow', '0 1px 2px #000', 'var(--missing)'), null));

t('css: modes, :not(.dark), aliases, comments', () => {
  const css = `
    /* --ignored: red; */
    :root { --primary: #ff5a1f; --color-primary: var(--primary); --radius: 0.5rem; }
    :root:not(.dark) { --surface: #fff; }
    .dark { --primary: #ff7a45; }
    @media (prefers-color-scheme: dark) { :root { --surface: #111; } }
    @theme inline { --color-surface: var(--surface, #fafafa); }`;
  const toks = resolveVars(parseCssVars(css, 'x.css'));
  const get = (name, mode) => toks.find((x) => x.name === name && x.mode === mode);
  assert.equal(toks.some((x) => x.name === '--ignored'), false);
  assert.equal(get('--color-primary', 'default').resolved, '#ff5a1f');
  assert.equal(get('--color-primary', 'default').aliasOf, '--primary');
  assert.equal(get('--primary', 'dark').resolved, '#ff7a45');
  assert.equal(get('--surface', 'default').resolved, '#fff');
  assert.equal(get('--surface', 'dark').resolved, '#111');
  assert.equal(get('--radius', 'default').line, 3);
});

t('css: breakpoint overrides are a separate mode, desktop value kept', () => {
  const css = `:root { --text-h1: 2rem; } @media (max-width: 767px) { :root { --text-h1: 1.5rem; } }`;
  const toks = resolveVars(parseCssVars(css, 'x.css'));
  assert.equal(toks.find((x) => x.mode === 'default').resolved, '2rem');
  assert.equal(toks.find((x) => x.mode === 'mobile').resolved, '1.5rem');
});

t('fingerprint changes when a value moves; key does not', () => {
  const a = { kind: 'token-value', property: 'color/primary', mode: 'default', figma: { normalized: '#ff5a1f' }, code: { normalized: '#e04a10' } };
  const b = { ...a, code: { normalized: '#d03a00' } };
  assert.notEqual(fingerprintOf(a), fingerprintOf(b));
});

t('rules match with wildcards', () => {
  const rule = { match: { kind: 'component-prop', component: 'Button', property: 'line-height*' } };
  assert.equal(ruleMatches(rule, { kind: 'component-prop', component: 'Button', property: 'line-height', mode: 'default' }), true);
  assert.equal(ruleMatches(rule, { kind: 'component-prop', component: 'Card', property: 'line-height', mode: 'default' }), false);
});

console.log(`\n${n} checks passed`);
