/**
 * App lock (src/privacy/app-lock.js): PIN and pattern hashes, the wait after
 * wrong guesses, auto-lock timing, and the WebAuthn assertion check used for
 * face / fingerprint unlock — signed here with a real P-256 key.
 * Run with: node test/app-lock.test.mjs
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { webcrypto } from 'crypto';

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const DIR = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const html = fs.readFileSync(path.join(DIR, '..', 'index.html'), 'utf8');
const entry = fs.readFileSync(path.join(DIR, '..', 'index-entry.js'), 'utf8');
require('../src/privacy/app-lock.js');
const L = globalThis.GhostLink.AppLock;

let failures = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

test('module is in the bundle', () => assert.ok(entry.includes("import './src/privacy/app-lock.js';")));

test('PIN and pattern rules', () => {
  assert.strictEqual(L.pinError('1234'), null);
  assert.ok(L.pinError('123'));
  assert.ok(L.pinError('12a4'));
  assert.ok(L.pinError('1'.repeat(L.PIN_MAX + 1)));
  assert.strictEqual(L.patternError([0, 1, 2, 5]), null);
  assert.ok(L.patternError([0, 1, 2]), 'too short');
  assert.ok(L.patternError([0, 1, 1, 2]), 'a dot twice');
  assert.ok(L.patternError([0, 1, 2, 9]), 'off the grid');
});

test('a PIN record keeps only a salted hash, and checks right and wrong', async () => {
  const r = await L.create('pin', '2580');
  assert.ok(!JSON.stringify(r).includes('2580'), 'the PIN itself is not stored');
  assert.strictEqual(r.iterations, L.ITERATIONS);
  assert.strictEqual((await L.verify(r, '2580')).ok, true);
  assert.strictEqual((await L.verify(r, '2581')).ok, false);
  const again = await L.create('pin', '2580');
  assert.notStrictEqual(again.hash, r.hash, 'a fresh salt each time');
});

test('a pattern is not the PIN with the same digits', async () => {
  const r = await L.create('pattern', [2, 5, 8, 0]);
  assert.strictEqual((await L.verify(r, [2, 5, 8, 0])).ok, true);
  assert.strictEqual((await L.verify(r, [0, 8, 5, 2])).ok, false, 'order matters');
  const pin = await L.create('pin', '2580');
  assert.strictEqual((await L.verify({ ...pin, kind: 'pattern' }, [2, 5, 8, 0])).ok, false);
});

test('wrong guesses: free tries, then a growing wait, refused unchecked during it', async () => {
  let r = await L.create('pin', '1111');
  const t0 = 1_000_000;
  for (let i = 0; i < L.FREE_TRIES - 1; i++) {
    const v = await L.verify(r, '0000', t0);
    assert.strictEqual(v.waitMs, 0, 'try ' + (i + 1) + ' is free');
    r = v.record;
  }
  const fifth = await L.verify(r, '0000', t0);
  assert.strictEqual(fifth.waitMs, L.WAITS_MS[0]);
  r = fifth.record;
  const during = await L.verify(r, '1111', t0 + 1000);
  assert.strictEqual(during.ok, false, 'even the right PIN is refused during the wait');
  const after = await L.verify(r, '1111', t0 + L.WAITS_MS[0] + 1);
  assert.strictEqual(after.ok, true);
  assert.strictEqual(after.record.failures, 0, 'success clears the count');
});

test('auto-lock after the chosen minutes away; 0 means only at start', async () => {
  const r = await L.create('pin', '1234', { autoLockMin: 5 });
  assert.strictEqual(L.shouldAutoLock(r, 0, 4 * 60000), false);
  assert.strictEqual(L.shouldAutoLock(r, 0, 5 * 60000), true);
  assert.strictEqual(L.shouldAutoLock({ ...r, autoLockMin: 0 }, 0, 1e12), false);
  assert.strictEqual(L.shouldAutoLock(null, 0, 1e12), false);
});

test('storage: load ignores anything that is not a lock record', () => {
  const m = new Map();
  const st = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  assert.strictEqual(L.load(st), null);
  m.set(L.KEY, '{"kind":"pin"}');
  assert.strictEqual(L.load(st), null);
  m.set(L.KEY, 'not json');
  assert.strictEqual(L.load(st), null);
  L.save({ kind: 'pin', salt: 'a', hash: 'b' }, st);
  assert.strictEqual(L.load(st).kind, 'pin');
  L.save(null, st);
  assert.strictEqual(m.has(L.KEY), false);
});

test('WebAuthn needs a host name over HTTPS (or localhost), never an IP or file://', () => {
  assert.strictEqual(L.webAuthnHostOk({ protocol: 'https:', hostname: 'ghostlink.example' }), true);
  assert.strictEqual(L.webAuthnHostOk({ protocol: 'http:', hostname: 'localhost' }), true);
  assert.strictEqual(L.webAuthnHostOk({ protocol: 'https:', hostname: '127.0.0.1' }), false);
  assert.strictEqual(L.webAuthnHostOk({ protocol: 'file:', hostname: '' }), false);
  assert.strictEqual(L.webAuthnHostOk({ protocol: 'http:', hostname: 'ghostlink.example' }), false);
});

// A real P-256 key signs an assertion the way an authenticator would.
async function assertion({ challenge, origin, flags = 0x05, type = 'webauthn.get', key }) {
  const b64u = (b) => Buffer.from(b).toString('base64url');
  const clientDataJSON = new TextEncoder().encode(JSON.stringify({ type, challenge: b64u(challenge), origin }));
  const auth = new Uint8Array(37); auth[32] = flags;
  const signed = new Uint8Array([...auth, ...new Uint8Array(await crypto.subtle.digest('SHA-256', clientDataJSON))]);
  const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.privateKey, signed));
  // Authenticators return DER; build it from r||s.
  const int = (b) => { let v = [...b]; while (v.length > 1 && v[0] === 0 && v[1] < 0x80) v.shift(); if (v[0] >= 0x80) v.unshift(0); return [0x02, v.length, ...v]; };
  const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
  const der = new Uint8Array([0x30, body.length, ...body]);
  return { clientDataJSON: clientDataJSON.buffer, authenticatorData: auth.buffer, signature: der.buffer };
}

test('face / fingerprint: a correct assertion passes; wrong challenge, origin, type, UV or key fail', async () => {
  const key = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const spki = Buffer.from(await crypto.subtle.exportKey('spki', key.publicKey)).toString('base64');
  const bio = { type: 'webauthn', id: 'x', key: spki, alg: -7 };
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const origin = 'https://ghostlink.example';
  assert.strictEqual(await L.checkAssertion(bio, challenge, origin, await assertion({ challenge, origin, key })), true);
  const other = crypto.getRandomValues(new Uint8Array(32));
  assert.strictEqual(await L.checkAssertion(bio, challenge, origin, await assertion({ challenge: other, origin, key })), false, 'replayed challenge');
  assert.strictEqual(await L.checkAssertion(bio, challenge, origin, await assertion({ challenge, origin: 'https://evil.example', key })), false, 'origin');
  assert.strictEqual(await L.checkAssertion(bio, challenge, origin, await assertion({ challenge, origin, key, type: 'webauthn.create' })), false, 'type');
  assert.strictEqual(await L.checkAssertion(bio, challenge, origin, await assertion({ challenge, origin, key, flags: 0x01 })), false, 'present but not verified');
  const stranger = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  assert.strictEqual(await L.checkAssertion(bio, challenge, origin, await assertion({ challenge, origin, key: stranger })), false, 'another key');
});

test('index.html: locked at start, a lock screen, auto-lock, and an honest settings page', () => {
  assert.match(html, /const \[appLocked, setAppLocked\] = useState\(\(\) => !!readLockRecord\(\)\)/, 'starts locked when a lock is set');
  assert.match(html, /localStorage\.getItem\('gl_app_lock'\)/, 'and decides that without waiting for the bundle');
  assert.match(html, /saveLockRecord\(null\);\s*setAppLocked\(false\);\s*MessageVault\.lock\(\);/, 'deleting the account removes the lock');
  assert.match(html, /role="dialog" aria-modal="true" aria-label="GhostLink is locked"/, 'the lock screen');
  assert.match(html, /AppLock\?\.shouldAutoLock\(/, 'auto-lock');
  assert.match(html, /It is not encryption/, 'the settings page says what the lock does not do');
});

for (const [n, f] of tests) {
  try { await f(); console.log('  ok  ' + n); } catch (e) { failures++; console.log('  FAIL ' + n + '\n       ' + (e && e.message)); }
}
if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall passed');
