/**
 * E3 option 2 (docs/ROADMAP.md): shareable sticker packs, sent as one
 * end-to-end encrypted file (FileTransfer) and added only when the receiver
 * chooses to.
 * Run with: node test/sticker-packs.test.mjs
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { webcrypto } from 'crypto';
import { fileURLToPath } from 'url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const html = fs.readFileSync(path.join(DIR, '..', 'index.html'), 'utf8');
const entry = fs.readFileSync(path.join(DIR, '..', 'index-entry.js'), 'utf8');
const ftSrc = fs.readFileSync(path.join(DIR, '..', 'src', 'p2p', 'file-transfer.js'), 'utf8');
let P = null, S = null;
try { require('../src/data/sticker-store.js'); S = globalThis.GhostLink.Stickers; } catch { /* first */ }
try { require('../src/data/sticker-pack.js'); P = globalThis.GhostLink.StickerPack; } catch { /* first */ }

const key = await webcrypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
const seal = async (obj) => { const iv = webcrypto.getRandomValues(new Uint8Array(12)); return { iv: Buffer.from(iv).toString('hex'), data: Buffer.from(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)))).toString('hex') }; };
const open = async (env) => JSON.parse(new TextDecoder().decode(await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(env.iv, 'hex') }, key, Buffer.from(env.data, 'hex'))));
function memDb() { const m = new Map(); return { m, all: async () => [...m.entries()].map(([id, env]) => ({ id, env })), put: async (id, env) => { m.set(id, env); }, del: async (id) => { m.delete(id); } }; }

// Real image headers, so the type check sees what a real file starts with.
const MAGIC = {
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  'image/gif': [0x47, 0x49, 0x46, 0x38, 0x39, 0x61],
  'image/jpeg': [0xff, 0xd8, 0xff, 0xe0],
  'image/webp': [0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50],
};
const image = (mimeType, n = 64, fill = 7) => {
  const b = Buffer.alloc(n, fill);
  Buffer.from(MAGIC[mimeType]).copy(b);
  return { mimeType, imageData: b.toString('base64'), size: n };
};

let failures = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

test('module loads and is in the bundle', () => {
  assert.ok(P, 'src/data/sticker-pack.js exports GhostLink.StickerPack');
  assert.ok(entry.includes("./src/data/sticker-pack.js"), 'index-entry.js imports it');
});

test('build then parse returns the same pack', async () => {
  const stickers = [image('image/png'), image('image/webp', 80, 3), image('image/gif', 70, 1)];
  const b = P.build('Cats  of\u202e Addis', stickers);
  assert.strictEqual(b.ok, true, b.reason);
  assert.strictEqual(b.fileName, 'Cats of Addis' + P.EXT, 'controls and bidi overrides stripped from the name');
  const r = P.parse(b.text);
  assert.strictEqual(r.ok, true, r.reason);
  assert.strictEqual(r.pack.name, 'Cats of Addis');
  assert.deepStrictEqual(r.pack.stickers.map((s) => [s.mimeType, s.imageData, s.size]), stickers.map((s) => [s.mimeType, s.imageData, s.size]));
  const id = await P.packId(r.pack, webcrypto.subtle);
  assert.match(id, /^[0-9a-f]{32}$/, 'id is a content hash');
  assert.strictEqual(id, await P.packId(P.parse(P.build('Cats of Addis', stickers).text).pack, webcrypto.subtle), 'the same pack has the same id');
});

test('build refuses an empty name, no stickers, too many stickers, and a file over the cap', () => {
  assert.match(P.build('  ', [image('image/png')]).reason, /name/i);
  assert.match(P.build('x', []).reason, /at least one/i);
  const many = Array.from({ length: P.MAX_STICKERS + 1 }, (_, i) => image('image/png', 64, i));
  assert.match(P.build('x', many).reason, new RegExp(`up to ${P.MAX_STICKERS}`));
  const big = Array.from({ length: P.MAX_STICKERS }, (_, i) => image('image/png', S.MAX_BYTES, i));
  assert.match(P.build('x', big).reason, /MB/, 'a pack is capped as one file');
});

test('parse refuses anything that is not a well-formed pack', () => {
  const good = JSON.parse(P.build('ok', [image('image/png')]).text);
  const bad = (mut, why) => { const o = JSON.parse(JSON.stringify(good)); mut(o); const r = P.parse(JSON.stringify(o)); assert.strictEqual(r.ok, false, why); return r; };
  assert.strictEqual(P.parse('not json').ok, false);
  assert.strictEqual(P.parse('x'.repeat(P.MAX_FILE_BYTES + 1)).ok, false, 'over the file cap, before parsing');
  bad((o) => { o.format = 'something-else'; }, 'wrong format');
  bad((o) => { o.v = 2; }, 'unknown version');
  bad((o) => { o.stickers = []; }, 'empty');
  bad((o) => { o.stickers = Array.from({ length: P.MAX_STICKERS + 1 }, () => o.stickers[0]); }, 'too many');
  bad((o) => { o.stickers[0].mimeType = 'image/svg+xml'; }, 'SVG');
  bad((o) => { o.stickers[0].imageData = '<script>'; }, 'not base64');
  bad((o) => { o.stickers[0].mimeType = 'image/gif'; }, 'claims GIF, bytes are PNG');
  bad((o) => { o.stickers[0].imageData = Buffer.alloc(S.MAX_BYTES + 3, 1).toString('base64'); }, 'over 256 KB');
  bad((o) => { o.name = ''; }, 'no name');
  bad((o) => { o.name = 7; }, 'name not text');
});

test('duplicates inside a pack count once', () => {
  const a = image('image/png');
  const r = P.parse(P.build('dupes', [a, a, image('image/jpeg')]).text);
  assert.strictEqual(r.pack.stickers.length, 2);
});

test('store: install, list, remove packs; sealed at rest; personal stickers unaffected', async () => {
  const db = memDb();
  const store = S.createStickerStore({ db, seal, open, subtle: webcrypto.subtle });
  await store.add({ imageData: image('image/png', 40, 9).imageData, mimeType: 'image/png', size: 40 });
  const pack = P.parse(P.build('Mesh birds', [image('image/png', 64, 5), image('image/jpeg', 64, 6)]).text).pack;
  const r = await store.installPack(pack);
  assert.strictEqual(r.ok, true, r.reason);
  assert.strictEqual(r.duplicate, false);
  assert.strictEqual((await store.installPack(pack)).duplicate, true, 'the same pack twice is one pack');
  const packs = await store.listPacks();
  assert.deepStrictEqual(packs.map((p) => [p.name, p.stickers.length]), [['Mesh birds', 2]]);
  assert.strictEqual((await store.list()).length, 1, 'a pack is not listed among personal stickers');
  assert.ok(!JSON.stringify([...db.m.entries()]).includes('Mesh birds'), 'pack name is not stored in the clear');
  assert.ok(!JSON.stringify([...db.m.entries()]).includes(pack.stickers[0].imageData.slice(0, 20)), 'pack images are not stored in the clear');
  await store.removePack(packs[0].id);
  assert.deepStrictEqual(await store.listPacks(), []);
  assert.strictEqual((await store.list()).length, 1);
});

test('store: installed packs do not use up the personal limit, and packs have their own', async () => {
  const store = S.createStickerStore({ db: memDb(), seal, open, subtle: webcrypto.subtle });
  const half = S.MAX_STICKERS / 2;
  for (let i = 0; i < half; i++) assert.strictEqual((await store.add({ imageData: 'A' + i, mimeType: 'image/png', size: 5 })).ok, true, 'personal sticker ' + i);
  for (let i = 0; i < S.MAX_PACKS; i++) {
    const pack = P.parse(P.build('p' + i, [image('image/png', 64, i)]).text).pack;
    assert.strictEqual((await store.installPack(pack)).ok, true, 'pack ' + i + ' (personal stickers do not count against packs)');
  }
  const extra = P.parse(P.build('one more', [image('image/png', 64, 200)]).text).pack;
  assert.match((await store.installPack(extra)).reason, new RegExp(`${S.MAX_PACKS} sticker packs`));
  for (let i = half; i < S.MAX_STICKERS; i++) assert.strictEqual((await store.add({ imageData: 'A' + i, mimeType: 'image/png', size: 5 })).ok, true, 'personal sticker ' + i + ' (packs do not count against personal)');
  assert.match((await store.add({ imageData: 'B', mimeType: 'image/png', size: 5 })).reason, /Remove one/);
});

test('store refuses a pack that did not come from parse()', async () => {
  const store = S.createStickerStore({ db: memDb(), seal, open, subtle: webcrypto.subtle });
  const r = await store.installPack({ id: 'x', name: 'raw', stickers: [{ mimeType: 'image/svg+xml', imageData: 'PHN2Zz4=', size: 5 }] });
  assert.strictEqual(r.ok, false);
});

test('FileTransfer hands the received Blob to the app (a blob: URL cannot be fetched under the CSP)', () => {
  const emit = ftSrc.slice(ftSrc.indexOf("this.emit('complete', {"), ftSrc.indexOf("this._reply(peerId, { type: 'file-ack', transferId, stage: 'complete' });"));
  assert.match(emit, /file: \{[^}]*\bblob\b/, 'complete carries file.blob');
});

test('UI: packs are sent as a file, previewed before adding, and listed in the sticker panel', () => {
  assert.match(html, /StickerPack\.build\(/, 'the panel builds a pack');
  assert.match(html, /new File\(\[built\.text\], built\.fileName, \{ type: window\.GhostLink\.StickerPack\.MIME \}\)/, 'and sends it as one file');
  assert.match(html, /requestFileSend\(\[packFile\]\)/, 'through the normal file path (confirmations, offline queue)');
  assert.match(html, /StickerPack\.parse\(/, 'a received pack is parsed and checked');
  assert.match(html, /aria-labelledby="pack-title"/, 'previewed in a dialog');
  assert.match(html, /installPack\(/, 'added only from that dialog');
  assert.match(html, /packBlob: file\.blob/, 'only pack files keep their Blob');
  assert.match(html, /packBlob: null/, 'released files drop it');
  assert.match(html, /aria-label="Sticker packs"/, 'packs have tabs in the sticker panel');
  assert.match(html, /removePack\(/, 'a pack can be removed');
});

for (const [n, f] of tests) {
  try { await f(); console.log('  ok  ' + n); } catch (e) { failures++; console.log('  FAIL ' + n + '\n       ' + (e && e.message)); }
}
if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall passed');
