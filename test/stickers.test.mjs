/**
 * E3 option 1 (docs/ROADMAP.md): personal stickers, sealed at rest.
 * Run with: node test/stickers.test.mjs
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { createRequire } from 'module';
import { webcrypto } from 'crypto';
import { fileURLToPath } from 'url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const html = fs.readFileSync(path.join(DIR, '..', 'index.html'), 'utf8');
const entry = fs.readFileSync(path.join(DIR, '..', 'index-entry.js'), 'utf8');
let S = null;
try { require('../src/data/sticker-store.js'); S = globalThis.GhostLink.Stickers; } catch { /* first */ }

// A real AES-GCM seal standing in for the vault's.
const key = await webcrypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
const seal = async (obj) => { const iv = webcrypto.getRandomValues(new Uint8Array(12)); return { iv: Buffer.from(iv).toString('hex'), data: Buffer.from(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)))).toString('hex') }; };
const open = async (env) => JSON.parse(new TextDecoder().decode(await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(env.iv, 'hex') }, key, Buffer.from(env.data, 'hex'))));
function memDb() { const m = new Map(); return { m, all: async () => [...m.entries()].map(([id, env]) => ({ id, env })), put: async (id, env) => { m.set(id, env); }, del: async (id) => { m.delete(id); } }; }
const img = (n, c = 'A') => c.repeat(n);

let failures = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

test('module loads', () => assert.ok(S));
test('add, list, remove; stored sealed, never as the image', async () => {
  const db = memDb();
  const store = S.createStickerStore({ db, seal, open, subtle: webcrypto.subtle });
  const r = await store.add({ imageData: img(400, 'Q'), mimeType: 'image/webp', size: 300, now: 1 });
  assert.strictEqual(r.ok, true);
  const list = await store.list();
  assert.deepStrictEqual(list.map((x) => [x.mimeType, x.size]), [['image/webp', 300]]);
  assert.ok(!JSON.stringify([...db.m.values()]).includes('QQQQ'), 'the image data is not stored in the clear');
  await store.remove(r.id);
  assert.deepStrictEqual(await store.list(), []);
});
test('same image twice is one sticker', async () => {
  const store = S.createStickerStore({ db: memDb(), seal, open, subtle: webcrypto.subtle });
  const a = await store.add({ imageData: img(40), mimeType: 'image/png', size: 30 });
  const b = await store.add({ imageData: img(40), mimeType: 'image/png', size: 30 });
  assert.strictEqual(a.id, b.id);
  assert.strictEqual(b.duplicate, true);
  assert.strictEqual((await store.list()).length, 1);
});
test('refuses wrong types, oversize images and the 101st sticker', async () => {
  const store = S.createStickerStore({ db: memDb(), seal, open, subtle: webcrypto.subtle });
  assert.match((await store.add({ imageData: 'AA', mimeType: 'image/svg+xml', size: 2 })).reason, /PNG, WebP, GIF or JPEG/);
  assert.match((await store.add({ imageData: 'AA', mimeType: 'image/png', size: S.MAX_BYTES + 1 })).reason, /256 KB/);
  assert.match((await store.add({ imageData: img(S.maxBase64Length() + 4), mimeType: 'image/png', size: 10 })).reason, /256 KB/, 'declared size cannot hide a large payload');
  for (let i = 0; i < S.MAX_STICKERS; i++) assert.strictEqual((await store.add({ imageData: 'A' + i, mimeType: 'image/png', size: 5 })).ok, true);
  assert.match((await store.add({ imageData: 'B', mimeType: 'image/png', size: 5 })).reason, /Remove one/);
});
test('records sealed under another key are skipped, not shown broken', async () => {
  const db = memDb();
  const store = S.createStickerStore({ db, seal, open, subtle: webcrypto.subtle });
  await store.add({ imageData: img(10), mimeType: 'image/png', size: 8 });
  await db.put('foreign', { iv: '00'.repeat(12), data: 'ff'.repeat(40) });
  assert.strictEqual((await store.list()).length, 1);
});

// The app's real inbound sanitiser.
const i = html.indexOf('// ==================== INBOUND PAYLOAD SHAPING');
const j = html.indexOf('// ==================== PEER CACHE', i);
const T = vm.runInNewContext(html.slice(i, j) + '\n;({ sanitizeInboundChat })', {});
test('an incoming sticker keeps its type; non-image types are dropped', () => {
  const out = JSON.parse(JSON.stringify(T.sanitizeInboundChat({ content: 's', msgType: 'sticker', meta: { imageData: 'AAAA', mimeType: 'image/webp' } }, 'me')));
  assert.strictEqual(out.msgType, 'sticker');
  assert.strictEqual(out.meta.mimeType, 'image/webp');
  assert.strictEqual(JSON.parse(JSON.stringify(T.sanitizeInboundChat({ content: 's', msgType: 'sticker', meta: { mimeType: 'text/html' } }, 'me'))).meta.mimeType, undefined);
});
test('bundle includes the module', () => assert.ok(entry.includes("import './src/data/sticker-store.js';")));
test('index.html: picker in the message bar; save from the message menu; borderless render with a size check', () => {
  assert.ok(/<button aria-label="Stickers" aria-expanded=\$\{showStickers\}/.test(html));
  assert.ok(/label: "Save sticker", action: \(\) => \{saveStickerFrom\(msgContext\)/.test(html));
  assert.ok(/msg\.type === "sticker"/.test(html));
  assert.ok(/msg\.meta\.imageData\.length <= window\.GhostLink\.Stickers\.maxBase64Length\(\)/.test(html), 'an oversize incoming sticker is not drawn');
  assert.ok(/MessageVault\._seal\(MessageVault\._key, obj\)/.test(html), 'sealed with the history key');
});

for (const [name, fn] of tests) {
  try { await fn(); console.log('  ok  ' + name); }
  catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
