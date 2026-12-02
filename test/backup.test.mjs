/**
 * C1 (docs/ROADMAP.md): encrypted backup export / import.
 * Run with: node test/backup.test.mjs
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { webcrypto } from 'crypto';
import { fileURLToPath } from 'url';
import { BIP39_WORDS } from '../shared/wordlist.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const html = fs.readFileSync(path.join(DIR, '..', 'index.html'), 'utf8');
const entry = fs.readFileSync(path.join(DIR, '..', 'index-entry.js'), 'utf8');
let B = null;
try { require('../src/data/backup.js'); B = globalThis.GhostLink.Backup; } catch { /* first */ }

// Fixture phrases are built from word positions, never written out (repo rule).
const words = [3, 1, 4, 1, 5, 9, 2, 6, 5, 3, 5, 8].map((i) => BIP39_WORDS[i]);
const other = [2, 7, 1, 8, 2, 8, 1, 8, 2, 8, 4, 5].map((i) => BIP39_WORDS[i]);
const FAST = 100000;

const messages = { convoA: [
  { hash: 'h1', ts: 1, content: 'secret one', sender: 'me' },
  { hash: 'h2', ts: 2, content: 'secret two', sender: 'Ana', isReceived: true, remoteHash: 'r2' },
] };
const settings = { ghostMode: true, messageFilters: [{ id: 'f', pattern: 'x' }], relayServerUrl: 'ws://mine:3001', mysterySecret: 'k' };

let failures = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

test('module loads', () => assert.ok(B, 'src/data/backup.js must define GhostLink.Backup'));

test('round-trip with the phrase', async () => {
  const file = await B.exportBackup({ words, identity: 'FP1', messages, chain: { blocks: [1] }, settings, iterations: FAST, crypto: webcrypto, now: 7 });
  const p = await B.openBackup(file, words, webcrypto);
  assert.deepStrictEqual(p.messages, messages);
  assert.strictEqual(p.identity, 'FP1');
  assert.strictEqual(p.createdAt, 7);
});

test('the file reveals nothing but its format', async () => {
  const file = await B.exportBackup({ words, identity: 'FP-VISIBLE?', messages, settings, iterations: FAST, crypto: webcrypto });
  assert.deepStrictEqual(Object.keys(JSON.parse(file)).sort(), ['data', 'format', 'iv', 'kdf', 'v']);
  for (const s of ['secret one', 'FP-VISIBLE?', 'Ana', 'convoA', 'ghostMode', ...words]) assert.ok(!file.includes(s), s);
});

test('default strength is 600k iterations, fresh salt each time', async () => {
  assert.strictEqual(B.ITERATIONS, 600000);
  const a = JSON.parse(await B.exportBackup({ words, identity: 'x', messages: {}, iterations: FAST, crypto: webcrypto }));
  const b = JSON.parse(await B.exportBackup({ words, identity: 'x', messages: {}, iterations: FAST, crypto: webcrypto }));
  assert.notStrictEqual(a.kdf.salt, b.kdf.salt);
});

test('only preferences are kept from settings', async () => {
  const p = await B.openBackup(await B.exportBackup({ words, identity: 'x', messages: {}, settings, iterations: FAST, crypto: webcrypto }), words, webcrypto);
  assert.deepStrictEqual(Object.keys(p.settings).sort(), ['ghostMode', 'messageFilters']);
});

test('wrong phrase, tampering, other files and weak KDF are refused with a reason', async () => {
  const file = await B.exportBackup({ words, identity: 'x', messages, iterations: FAST, crypto: webcrypto });
  const code = async (text, w = words) => { try { await B.openBackup(text, w, webcrypto); return 'opened'; } catch (e) { return e.code; } };
  assert.strictEqual(await code(file, other), 'wrong-phrase');
  const f = JSON.parse(file);
  assert.strictEqual(await code(JSON.stringify({ ...f, data: f.data.slice(0, -2) + (f.data.endsWith('00') ? '01' : '00') })), 'wrong-phrase', 'tampered ciphertext');
  assert.strictEqual(await code('{"hello":1}'), 'not-a-backup');
  assert.strictEqual(await code('nope'), 'not-a-backup');
  assert.strictEqual(await code(JSON.stringify({ ...f, v: 2 })), 'unsupported-version');
  assert.strictEqual(await code(JSON.stringify({ ...f, kdf: { ...f.kdf, iterations: 1000 } })), 'corrupt', 'a file cannot downgrade the KDF');
  assert.strictEqual(await code(file), 'opened', 'control');
});

test('merge: adds only what is missing, by hash or sender hash, and marks it imported', () => {
  const current = { convoA: [{ hash: 'h1', ts: 1 }, { hash: 'LOCALq', ts: 2, isReceived: true, remoteHash: 'r2' }] };
  const incoming = { convoA: [{ hash: 'h1', ts: 1 }, { hash: 'h2', ts: 2, isReceived: true, remoteHash: 'r2' }, { hash: 'h3', ts: 3 }], convoB: [{ hash: 'b1', ts: 1 }] };
  const r = B.mergeMessages(current, incoming);
  assert.strictEqual(r.added, 2);
  assert.deepStrictEqual(r.messages.convoA.map((b) => b.hash), ['h1', 'LOCALq', 'h3']);
  assert.strictEqual(r.messages.convoA[2].imported, true);
  assert.strictEqual(r.messages.convoA[0].imported, undefined, 'existing messages untouched');
  assert.deepStrictEqual(B.count(r.messages), { chats: 2, messages: 4 });
});

test('bundle includes the module', () => assert.ok(entry.includes("import './src/data/backup.js';")));

test('index.html: export checks the phrase belongs to this identity first', () => {
  const i = html.indexOf('const phraseOpensIdentity = async (words) => {');
  assert.ok(i > -1);
  assert.ok(/CryptoEngine\.unwrapPrivKey\(wk, await CryptoEngine\.deriveKeyFromSeed\(words\)\)/.test(html.slice(i, i + 800)));
  assert.ok(/if \(!\(await phraseOpensIdentity\(words\)\)\)/.test(html));
});

test('index.html: import refuses another identity, offers merge or replace', () => {
  assert.ok(/payload\.identity !== identity\?\.fingerprint/.test(html));
  assert.ok(/Backup\.mergeMessages\(prev, payload\.messages\)/.test(html));
  assert.ok(/restoreHistoryVault\(words, \{ messages: payload\.messages, chain: payload\.chain \}\)/.test(html));
  assert.ok(/type="password" autocomplete="off"/.test(html), 'phrase field is masked');
});

for (const [name, fn] of tests) {
  try { await fn(); console.log('  ok  ' + name); }
  catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
