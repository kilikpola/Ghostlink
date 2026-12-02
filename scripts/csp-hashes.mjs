// Compute CSP sha256 hashes for the inline <script> blocks in an HTML file,
// and flag inline on*= handlers in STATIC html (which CSP hashes cannot cover).
//
//   node scripts/csp-hashes.mjs index.html
//
// HTML comments are stripped first: a literal "<script>" written inside an
// <!-- comment --> is not a script element to the browser, so it must not be
// hashed. Run this whenever an inline <script> on the page changes and paste
// the result into BOTH the <meta> CSP in index.html and the header CSP in
// electron/src/main.js.
import { readFileSync } from 'fs';
import { createHash } from 'crypto';

const file = process.argv[2];
if (!file) { console.error('usage: node scripts/csp-hashes.mjs <file.html>'); process.exit(2); }
const raw = readFileSync(file, 'utf8');

// Strip HTML comments so <script> text inside them is not mistaken for an element.
const html = raw.replace(/<!--[\s\S]*?-->/g, '');

const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
let m, inline = 0, external = 0;
const hashes = [];
while ((m = re.exec(html)) !== null) {
  const attrs = m[1] || '';
  const body = m[2] ?? '';
  if (/\bsrc\s*=/.test(attrs)) { external++; continue; }
  inline++;
  hashes.push(`'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
}
const handlers = (html.replace(re, '').match(/\son[a-z]+\s*=/gi) || []);

console.log(`inline <script> blocks : ${inline}`);
console.log(`external <script> tags : ${external}`);
console.log(`inline on*= in STATIC html (must be 0): ${handlers.length}`);
if (handlers.length) console.log('  samples:', [...new Set(handlers)].slice(0, 10).join(' '));
console.log('\nscript-src \'self\' ' + hashes.join(' '));
