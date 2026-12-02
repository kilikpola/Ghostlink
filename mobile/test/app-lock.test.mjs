/**
 * App lock rules (src/utils/app-lock-core.js) with a real HMAC-SHA256, and
 * the wiring that matters: covered until the keychain is read, locked at
 * launch when a lock is set, the lock removed by a wipe, and biometrics
 * accepted only for the token the record holds.
 */
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {createHmac, randomBytes} from 'crypto';
import * as L from '../src/utils/app-lock-core.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => fs.readFileSync(path.join(here, '..', p), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log('  ✓ ' + m)) : (fail++, console.error('  ✗ ' + m)); };

const deps = {
  hmac: (key, msg) => new Uint8Array(createHmac('sha256', Buffer.from(key)).update(Buffer.from(msg)).digest()),
  randomBytes: (n) => new Uint8Array(randomBytes(n)),
};

// ── PIN and pattern ────────────────────────────────────────────────────────
ok(L.pinError('1234') === null && !!L.pinError('123') && !!L.pinError('12a4'), 'PIN: 4+ digits, digits only');
ok(L.patternError([0, 1, 2, 5]) === null && !!L.patternError([0, 1, 2]) && !!L.patternError([0, 0, 1, 2]) && !!L.patternError([0, 1, 2, 9]), 'pattern: 4+ distinct dots on the grid');

const pin = L.create('pin', '2580', {}, deps);
ok(!JSON.stringify(pin).includes('2580'), 'the PIN itself is not stored');
ok(L.verify(pin, '2580', 0, deps).ok === true, 'right PIN passes');
ok(L.verify(pin, '2581', 0, deps).ok === false, 'wrong PIN fails');
ok(L.create('pin', '2580', {}, deps).hash !== pin.hash, 'a fresh salt each time');

const pat = L.create('pattern', [2, 5, 8, 0], {}, deps);
ok(L.verify(pat, [2, 5, 8, 0], 0, deps).ok && !L.verify(pat, [0, 8, 5, 2], 0, deps).ok, 'pattern: order matters');
ok(!L.verify({...pin, kind: 'pattern'}, [2, 5, 8, 0], 0, deps).ok, 'a pattern is not the PIN with the same digits');

// ── Wrong guesses ──────────────────────────────────────────────────────────
let r = pin;
for (let i = 0; i < L.FREE_TRIES - 1; i++) r = L.verify(r, '0000', 1000, deps).record;
const fifth = L.verify(r, '0000', 1000, deps);
ok(fifth.waitMs === L.WAITS_MS[0], `after ${L.FREE_TRIES} wrong tries, a ${L.WAITS_MS[0] / 1000} s wait`);
ok(L.verify(fifth.record, '2580', 2000, deps).ok === false, 'even the right PIN is refused during the wait');
const after = L.verify(fifth.record, '2580', 1000 + L.WAITS_MS[0], deps);
ok(after.ok && after.record.failures === 0, 'after the wait the right PIN passes and the count resets');

// ── Auto-lock and parsing ──────────────────────────────────────────────────
const five = L.create('pin', '1234', {autoLockMin: 5}, deps);
ok(!L.shouldAutoLock(five, 1, 1 + 4 * 60000) && L.shouldAutoLock(five, 1, 1 + 5 * 60000), 'locks after 5 minutes in the background');
ok(!L.shouldAutoLock({...five, autoLockMin: 0}, 1, 1e12), '0 = only at launch');
ok(L.parseRecord('junk') === null && L.parseRecord('{"kind":"pin"}') === null && L.parseRecord(JSON.stringify(five)).kind === 'pin', 'only well-formed records load');

// ── Pattern joining (as on Android) ────────────────────────────────────────
ok(JSON.stringify(L.withDot([0], 2)) === '[0,1,2]', 'passing over the middle dot joins it');
ok(JSON.stringify(L.withDot([0], 8)) === '[0,4,8]', 'the diagonal joins the centre');
ok(JSON.stringify(L.withDot([0, 1], 2)) === '[0,1,2]' && JSON.stringify(L.withDot([0, 4], 4)) === '[0,4]', 'no doubles');
ok(JSON.stringify(L.withDot([0], 5)) === '[0,5]', 'a knight move joins nothing');

// ── Wiring ─────────────────────────────────────────────────────────────────
const gate = read('src/context/AppLockContext.js');
const glue = read('src/utils/app-lock.js');
const appCtx = read('src/context/AppContext.js');
const app = read('App.js');
ok(/const covered = !loaded \|\| \(locked && !!record\);/.test(gate), 'covered until the keychain is read, and while locked');
ok(/setLocked\(!!r\);/.test(gate), 'locked at launch when a lock is set');
ok(/if \(hadIdentity\.current\)/.test(gate), 'the lock is dropped only when an identity goes away, not while it loads');
ok(/<AppLockProvider>\s*<AppNavigator \/>/.test(app), 'the gate covers the whole navigator');
ok(/saveAppLock\(null\)/.test(appCtx), 'wipeAll removes the lock');
ok(/ACCESS_CONTROL\.BIOMETRY_ANY,/.test(glue) && /c\.password === record\.bioToken/.test(glue), 'biometrics release a token, and only the record\'s token unlocks');
ok(/WHEN_UNLOCKED_THIS_DEVICE_ONLY/.test(glue), 'keychain items stay on this device');
ok(/It is not encryption/.test(read('src/screens/SettingsScreen.js')), 'the settings page says what the lock does not do');

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
