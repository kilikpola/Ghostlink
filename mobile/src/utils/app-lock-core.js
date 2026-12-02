/**
 * GhostLink Mobile — app lock rules: PIN and pattern checks, the wait after
 * wrong guesses, and auto-lock timing. The web app has the same rules
 * (src/privacy/app-lock.js); the keychain glue is in app-lock.js.
 *
 * What it is: a lock on the screen (after Telegram / AyuGram's passcode). The
 * PIN or pattern is kept as a salted HMAC-SHA256 inside the device keychain
 * (hardware-backed, this device only), never as itself. What it is not:
 * encryption of the app's data; the settings page says so.
 *
 * Why HMAC and not PBKDF2 as on the web: the record lives in the keychain,
 * which an attacker must break before any guessing starts, and iOS has no
 * native PBKDF2 here (pure-JS PBKDF2 takes minutes under Hermes).
 *
 * Pure: the HMAC and the random source are passed in, so Node tests run it.
 */

export const PIN_MIN = 4;
export const PIN_MAX = 12;
export const PATTERN_MIN = 4;
export const GRID = 9;
/** Minutes away before it locks again; 0 = only when GhostLink starts. */
export const AUTO_LOCK_CHOICES = [1, 5, 15, 60, 0];
export const DEFAULT_AUTO_LOCK = 5;
export const FREE_TRIES = 5;
export const WAITS_MS = [30e3, 60e3, 300e3, 900e3, 3600e3];

const HEX = '0123456789abcdef';
const toHex = (b) => Array.from(b, (x) => HEX[x >> 4] + HEX[x & 15]).join('');
const fromHex = (h) => {
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
};
// TextEncoder: polyfilled for Hermes in utils/text-encoding-polyfill.js.
const utf8 = (s) => new TextEncoder().encode(s);

export function pinError(pin) {
  if (typeof pin !== 'string' || !/^[0-9]*$/.test(pin)) return 'Digits only.';
  if (pin.length < PIN_MIN) return `At least ${PIN_MIN} digits.`;
  if (pin.length > PIN_MAX) return `At most ${PIN_MAX} digits.`;
  return null;
}

export function patternError(dots) {
  if (!Array.isArray(dots)) return 'Draw a pattern.';
  if (dots.length < PATTERN_MIN) return `Connect at least ${PATTERN_MIN} dots.`;
  const seen = new Set();
  for (const d of dots) {
    if (!Number.isInteger(d) || d < 0 || d >= GRID || seen.has(d)) return 'Draw a pattern.';
    seen.add(d);
  }
  return null;
}

/** A PIN and a pattern with the same digits never hash alike. */
const secretString = (kind, secret) => (kind === 'pattern' ? 'pattern:' + secret.join('-') : 'pin:' + secret);

function hash(kind, secret, saltHex, hmac) {
  return toHex(hmac(fromHex(saltHex), utf8(secretString(kind, secret))));
}

/** A new record. deps: { hmac(keyBytes, msgBytes) -> bytes, randomBytes(n) -> bytes }. */
export function create(kind, secret, opts, deps) {
  const err = kind === 'pin' ? pinError(secret) : kind === 'pattern' ? patternError(secret) : 'Unknown lock type.';
  if (err) throw new Error(err);
  const salt = toHex(deps.randomBytes(32));
  return {
    kind,
    salt,
    hash: hash(kind, secret, salt, deps.hmac),
    autoLockMin: opts && AUTO_LOCK_CHOICES.includes(opts.autoLockMin) ? opts.autoLockMin : DEFAULT_AUTO_LOCK,
    failures: 0,
    blockedUntil: 0,
    bioToken: (opts && opts.bioToken) || null,
  };
}

export function waitMs(record, now = Date.now()) {
  return record && record.blockedUntil ? Math.max(0, record.blockedUntil - now) : 0;
}

function sameHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** { ok, record, waitMs }: `record` (failure count, wait) is the one to save. */
export function verify(record, secret, now, deps) {
  const t = now == null ? Date.now() : now;
  if (!record || !record.hash) return {ok: false, record, waitMs: 0};
  const wait = waitMs(record, t);
  if (wait > 0) return {ok: false, record, waitMs: wait};
  const bad = record.kind === 'pin' ? pinError(secret) : patternError(secret);
  const ok = !bad && sameHex(hash(record.kind, secret, record.salt, deps.hmac), record.hash);
  if (ok) return {ok: true, record: {...record, failures: 0, blockedUntil: 0}, waitMs: 0};
  const failures = (record.failures || 0) + 1;
  const over = failures - FREE_TRIES;
  const next = {...record, failures, blockedUntil: over >= 0 ? t + WAITS_MS[Math.min(over, WAITS_MS.length - 1)] : 0};
  return {ok: false, record: next, waitMs: waitMs(next, t)};
}

/** True when GhostLink was in the background long enough to lock again. */
export function shouldAutoLock(record, leftAt, now = Date.now()) {
  if (!record || !record.hash || !record.autoLockMin || !leftAt) return false;
  return now - leftAt >= record.autoLockMin * 60000;
}

/** Keeps only a well-formed record. */
export function parseRecord(json) {
  try {
    const r = JSON.parse(json);
    return r && (r.kind === 'pin' || r.kind === 'pattern') && typeof r.salt === 'string' && typeof r.hash === 'string' ? r : null;
  } catch (_e) {
    return null;
  }
}

/** The patterns' joining rule: a dot passed over between two others is added. */
export function withDot(dots, d) {
  if (dots.includes(d)) return dots;
  const last = dots[dots.length - 1];
  if (last != null) {
    const ax = last % 3, ay = Math.floor(last / 3), bx = d % 3, by = Math.floor(d / 3);
    if ((ax + bx) % 2 === 0 && (ay + by) % 2 === 0) {
      const mid = ((ay + by) / 2) * 3 + (ax + bx) / 2;
      if (mid !== last && mid !== d && !dots.includes(mid)) return [...dots, mid, d];
    }
  }
  return [...dots, d];
}
