/**
 * A7 (docs/ROADMAP.md): the accessibility floor of the web app.
 *
 *   - no text below 11 px (HIG typography: 11 pt mobile minimum); decorative
 *     glyphs marked aria-hidden are exempt
 *   - PALETTE.fade (#5A6577, 3.25:1 on obsidian) is never a text colour
 *   - keyboard focus is visible: no global outline removal without a
 *     :focus-visible replacement (modern-web-guidance: accessibility)
 *   - every icon-only button has an accessible name; icons are aria-hidden
 *
 * Run with: node test/a11y-floor.test.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

let failures = 0;
const tests = [];
function test(name, fn) { tests.push([name, fn]); }

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const lineOf = (i) => html.slice(0, i).split('\n').length;

/** End of an opening tag that may contain ${...} expressions. */
function tagEnd(src, start) {
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src.startsWith('${', i)) { depth++; i++; continue; }
    const c = src[i];
    if (c === '{' && depth) depth++;
    else if (c === '}' && depth) depth--;
    else if (c === '>' && !depth) return i;
  }
  return -1;
}

function iconOnlyButtons(src) {
  const found = [];
  for (const m of src.matchAll(/<button\b/g)) {
    const end = tagEnd(src, m.index);
    const close = src.indexOf('</button>', end);
    const inner = src.slice(end + 1, close);
    if (inner.includes('<button')) continue;
    const text = inner
      .replace(/<svg[\s\S]*?<\/svg>/g, '')
      .replace(/<\$\{I\}[^>]*?\/>/g, '')
      .replace(/<[^>]*>/g, '')
      .replace(/\s+/g, '');
    if (text === '') found.push({ line: lineOf(m.index), open: src.slice(m.index, end + 1) });
  }
  return found;
}

test('no text below 11 px (aria-hidden decoration exempt)', () => {
  const small = [];
  for (const m of html.matchAll(/fontSize:\s*(\d+(?:\.\d+)?)\b/g)) {
    if (Number(m[1]) >= 11) continue;
    const tagStart = html.lastIndexOf('<', m.index);
    if (html.slice(tagStart, m.index).includes('aria-hidden="true"')) continue;
    small.push(`line ${lineOf(m.index)}: ${m[0]}`);
  }
  assert.deepStrictEqual(small, []);
});

test('control: the size scan does find small text', () => {
  const sample = '<div style=${{ fontSize: 9 }}>x</div>';
  assert.ok(/fontSize:\s*(\d+)/.exec(sample)[1] === '9');
});

test('PALETTE.fade is never assigned as a text colour', () => {
  const uses = [...html.matchAll(/color:\s*PALETTE\.fade\b/g)].map((m) => `line ${lineOf(m.index)}`);
  assert.deepStrictEqual(uses, []);
});

test('focus stays visible: no bare outline removal, a :focus-visible ring exists', () => {
  assert.ok(!/input:focus,\s*textarea:focus\s*\{\s*outline:\s*none;?\s*\}/.test(html), 'global outline removal is gone');
  const ring = /:focus-visible\s*\{[^}]*outline:\s*2px solid[^}]*outline-offset:\s*2px/.exec(html);
  assert.ok(ring, 'a :focus-visible outline with offset is defined');
});

test('every icon-only button has an accessible name', () => {
  const buttons = iconOnlyButtons(html);
  assert.ok(buttons.length >= 20, `expected the known icon-only buttons, found ${buttons.length}`);
  const unnamed = buttons.filter((b) => !/aria-label=/.test(b.open)).map((b) => `line ${b.line}`);
  assert.deepStrictEqual(unnamed, []);
});

test('control: the button scan recognises an unnamed icon button', () => {
  const sample = '<button onClick=${go} style=${{ a: 1 }}><${I} t="x" s=${14} /></button>';
  assert.strictEqual(iconOnlyButtons(sample).length, 1);
  assert.ok(!/aria-label=/.test(iconOnlyButtons(sample)[0].open));
});

test('icon component SVGs are hidden from assistive technology', () => {
  const start = html.indexOf('const I = ({ t, s = 20, c }) => {');
  const end = html.indexOf('\n};', start);
  const body = html.slice(start, end);
  const svgs = body.match(/<svg\b[^>]*>/g) || [];
  assert.ok(svgs.length > 20, 'icon set found');
  const exposed = svgs.filter((t) => !t.includes('aria-hidden="true"'));
  assert.deepStrictEqual(exposed, []);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message.split('\n').slice(0, 6).join('\n       ')); }
  }
  console.log(failures ? `\n${failures} failed` : '\nall passed');
  process.exit(failures ? 1 : 0);
})();
