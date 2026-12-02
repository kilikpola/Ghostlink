/**
 * A9 (docs/ROADMAP.md): message seal v2 = ECDH P-256 -> HKDF-SHA-256 ->
 * AES-256-GCM, instead of using the raw ECDH output as the AES key (v1).
 *
 * Compatibility is tested against the v1 seal code as shipped before v2
 * (test/fixtures/seal-v1-engine.js, from commit 182b485): old peers keep
 * receiving v1 until they announce `seal: 2`, and old envelopes keep opening.
 * It used to be read from git HEAD, which is v2 itself once v2 is committed.
 *
 * Run with: node test/seal-v2.test.mjs
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { webcrypto } from 'crypto';
import { fileURLToPath } from 'url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(DIR, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const v1Src = fs.readFileSync(path.join(DIR, 'fixtures', 'seal-v1-engine.js'), 'utf8');

function engineFrom(src) {
  const i = src.indexOf('  async encryptWithPublicKey(plaintext, pubKeyHex) {');
  const j = src.indexOf('\n};\nwindow.CryptoEngine = CryptoEngine;', i);
  assert.ok(i > -1 && j > -1, 'could not extract the ECIES methods');
  return vm.runInNewContext(`({ ${src.slice(i, j)} })`, { crypto: webcrypto, TextEncoder, TextDecoder, Uint8Array, Array, Set });
}
const NEW = engineFrom(html);
const OLD = vm.runInNewContext(`({ ${v1Src.replace(/^\/\/.*\n/gm, '')} })`, { crypto: webcrypto, TextEncoder, TextDecoder, Uint8Array, Array, Set });
assert.ok(typeof OLD.decryptWithPrivateKey === 'function' && !('markSealV2' in OLD), 'the fixture is the v1 engine');

const hex = (b) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
async function identity() {
  const kp = await webcrypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']);
  return { kp, pub: hex(await webcrypto.subtle.exportKey('raw', kp.publicKey)) };
}
const rejects = async (p) => { try { await p; return false; } catch { return true; } };

let failures = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

test('unannounced key: v1 envelope, and the last commit opens it', async () => {
  const bob = await identity();
  const env = await NEW.encryptWithPublicKey('hi', bob.pub);
  assert.strictEqual(env.v, undefined, 'v1 has no version field, as before');
  if (OLD) assert.strictEqual(await OLD.decryptWithPrivateKey(env, bob.kp.privateKey), 'hi');
});

test('announced key: v2 envelope that opens here', async () => {
  const bob = await identity();
  NEW.markSealV2(bob.pub);
  const env = await NEW.encryptWithPublicKey('hi v2', bob.pub);
  assert.strictEqual(env.v, 2);
  assert.strictEqual(await NEW.decryptWithPrivateKey(env, bob.kp.privateKey), 'hi v2');
});

test('v2 really uses a different key: the last commit cannot open it (why we negotiate)', async () => {
  if (!OLD) return;
  const bob = await identity();
  NEW.markSealV2(bob.pub);
  const env = await NEW.encryptWithPublicKey('x', bob.pub);
  assert.ok(await rejects(OLD.decryptWithPrivateKey(env, bob.kp.privateKey)));
});

test('envelopes from the last commit still open', async () => {
  if (!OLD) return;
  const bob = await identity();
  const env = await OLD.encryptWithPublicKey('legacy', bob.pub);
  assert.strictEqual(await NEW.decryptWithPrivateKey(env, bob.kp.privateKey), 'legacy');
});

test('v2 is bound to its version and its one-time key', async () => {
  const bob = await identity();
  NEW.markSealV2(bob.pub);
  const env = await NEW.encryptWithPublicKey('bound', bob.pub);
  const { v, ...asV1 } = env;
  assert.ok(await rejects(NEW.decryptWithPrivateKey(asV1, bob.kp.privateKey)), 'stripping v fails');
  const other = await identity();
  assert.ok(await rejects(NEW.decryptWithPrivateKey({ ...env, ephemeralPubKeyHex: other.pub }, bob.kp.privateKey)), 'swapped one-time key fails');
  assert.ok(await rejects(NEW.decryptWithPrivateKey({ ...env, v: 3 }, bob.kp.privateKey)), 'unknown version refused');
});

test('markSealV2 is per key', async () => {
  const a = await identity();
  const b = await identity();
  NEW.markSealV2(a.pub);
  assert.strictEqual(NEW.sealVersionFor(a.pub), 2);
  assert.strictEqual(NEW.sealVersionFor(b.pub), 1);
});

test('index.html: both key-announce frames advertise seal: 2', () => {
  const frames = html.match(/type: 'key-announce', publicKeyHex: me\.publicKeyHex, name: me\.name, seal: 2, wantReply: (true|false)/g) || [];
  assert.strictEqual(frames.length, 2);
});

test('index.html: v2 is recorded only for an accepted key that announced it', () => {
  const at = html.indexOf("if (msg.type === 'key-announce') {");
  const block = html.slice(at, html.indexOf("if (msg.type === 'key-challenge')", at));
  const mark = block.indexOf('CryptoEngine.markSealV2(msg.publicKeyHex)');
  assert.ok(mark > -1, 'recorded');
  assert.ok(mark > block.indexOf("if (outcome === 'mismatch')"), 'after the invalid/mismatch refusals');
  assert.ok(/if \(typeof msg\.seal === 'number' && msg\.seal >= 2\) CryptoEngine\.markSealV2\(msg\.publicKeyHex\);/.test(block));
});

for (const [name, fn] of tests) {
  try { await fn(); console.log('  ok  ' + name); }
  catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
if (!OLD) console.log('  (git HEAD unavailable: compatibility checks against the last commit skipped)');
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
