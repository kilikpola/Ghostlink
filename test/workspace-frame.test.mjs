/**
 * A8b (docs/ROADMAP.md): workspace frames v2 carry nothing readable outside
 * the workspace encryption; v1 stays available for older members.
 * Run with: node test/workspace-frame.test.mjs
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

let WF = null;
try { require('../src/messaging/workspace-frame.js'); WF = globalThis.GhostLink.WorkspaceFrame; } catch { /* first test */ }

// A real AES-GCM under a random key, so "absent from the wire" is tested on real ciphertext.
const key = await webcrypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
const hex = (b) => Buffer.from(b).toString('hex');
const encrypt = async (text) => { const iv = webcrypto.getRandomValues(new Uint8Array(12)); return { iv: hex(iv), ciphertext: hex(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text))) }; };
const decrypt = async (e) => new TextDecoder().decode(await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(e.iv, 'hex') }, key, Buffer.from(e.ciphertext, 'hex')));

const NAME = 'Zephyrine';
const FP = 'FP-7a1c0ffee';
const PREVIEW = 'the quoted secret plan';
const msg = { workspaceId: 'ws_1', content: 'hello team', msgType: 'text', meta: { replyTo: { index: 3, sender: 'Bob', preview: PREVIEW }, selfDestruct: 30 }, sender: NAME, senderId: FP };

let failures = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

test('module loads', () => assert.ok(WF, 'src/messaging/workspace-frame.js must define GhostLink.WorkspaceFrame'));

test('v2: only type, v, workspaceId and ciphertext on the wire', async () => {
  const f = await WF.build({ ...msg, v: 2 }, encrypt);
  assert.deepStrictEqual(Object.keys(f).sort(), ['encrypted', 'type', 'v', 'workspaceId']);
  const wire = JSON.stringify(f);
  for (const secret of [NAME, FP, PREVIEW, 'selfDestruct', 'replyTo', 'hello team']) {
    assert.ok(!wire.includes(secret), `"${secret}" visible on the wire`);
  }
});

test('control: v1 does expose them (what v2 fixes)', async () => {
  const wire = JSON.stringify(await WF.build({ ...msg, v: 1 }, encrypt));
  for (const secret of [NAME, FP, PREVIEW]) assert.ok(wire.includes(secret), secret);
});

test('v2 round-trips content, type, meta and name', async () => {
  const inner = await WF.open(await WF.build({ ...msg, v: 2 }, encrypt), decrypt);
  assert.deepStrictEqual(inner, { content: 'hello team', msgType: 'text', meta: msg.meta, sender: NAME });
});

test('open: v1 is null (legacy path), unknown versions and bad bodies refused', async () => {
  assert.strictEqual(await WF.open(await WF.build({ ...msg, v: 1 }, encrypt), decrypt), null);
  await assert.rejects(WF.open({ v: 3, encrypted: {} }, decrypt));
  await assert.rejects(WF.open({ v: 2, encrypted: await encrypt('[1,2]') }, decrypt));
});

test('bundle includes the module', () => assert.ok(entry.includes("import './src/messaging/workspace-frame.js';")));

test('index.html: send picks v2 per member from their announced seal version', () => {
  assert.ok(/const frameVersion = CryptoEngine\.sealVersionFor\(getPeerPublicKey\(nodeId\)\) === 2 \? 2 : 1;/.test(html));
  assert.ok(/WorkspaceFrame\.build\(\{ v: frameVersion,/.test(html));
});

test('index.html: receive opens v2, sanitises it, and attributes by transport identity', () => {
  assert.ok(/WorkspaceFrame\.open\(msg, \(enc\) => CryptoEngine\.decrypt\(enc, ws\.workspaceKey\)\)/.test(html));
  assert.ok(/sanitizeInboundChat\(innerV2, \(identityRef\.current \|\| identity\)\?\.name\)/.test(html));
  assert.ok(/senderId: senderFingerprint,/.test(html));
});

for (const [name, fn] of tests) {
  try { await fn(); console.log('  ok  ' + name); }
  catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
