/**
 * App lock: a PIN or a pattern in front of GhostLink, and optionally the
 * device's face or fingerprint unlock (after Telegram / AyuGram's passcode
 * lock, which also keeps the passcode as the fallback when biometrics are on).
 *
 * What it is: a lock on the screen. The PIN or pattern is kept only as a
 * salted PBKDF2 hash on this device, and wrong guesses are slowed down here.
 * What it is not: encryption. Someone who can read this device's files can
 * get past a screen lock (a 4-digit PIN is 10,000 guesses offline), so the
 * settings page says so. What protects messages on disk is the history vault.
 *
 * Face and fingerprint (web): a WebAuthn credential bound to this device's
 * platform authenticator (Windows Hello, Touch ID, Android). Unlocking checks
 * the challenge, the origin, that the user was verified (UV flag), and the
 * signature against the public key saved when it was turned on.
 *
 * Record, in localStorage 'gl_app_lock' (never in gl_settings, so it is not
 * carried by backups or preference imports):
 *   { kind: 'pin'|'pattern', salt, hash, iterations, autoLockMin,
 *     failures, blockedUntil, bio: null | { type: 'webauthn', id, key, alg }
 *                                     | { type: 'touchid' } }
 */
(function (exports) {
  'use strict';

  var KEY = 'gl_app_lock';
  var ITERATIONS = 210000;
  var PIN_MIN = 4;
  var PIN_MAX = 12;
  var PATTERN_MIN = 4;
  var GRID = 9; // 3 x 3 dots, numbered 0..8 left to right, top to bottom
  // Minutes away before it locks again; 0 = only when GhostLink starts.
  var AUTO_LOCK_CHOICES = [1, 5, 15, 60, 0];
  var DEFAULT_AUTO_LOCK = 5;
  // Free tries, then a growing wait: 30 s, 1 min, 5 min, 15 min, 1 h.
  var FREE_TRIES = 5;
  var WAITS_MS = [30e3, 60e3, 300e3, 900e3, 3600e3];

  function subtle() {
    var c = (typeof globalThis !== 'undefined' && globalThis.crypto) || null;
    if (!c || !c.subtle) throw new Error('Web Crypto is not available');
    return c;
  }

  function toB64(bytes) {
    var u = new Uint8Array(bytes), s = '';
    for (var i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
    return btoa(s);
  }
  function fromB64(b64) {
    var s = atob(String(b64).replace(/-/g, '+').replace(/_/g, '/')), u = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u;
  }
  function toB64Url(bytes) { return toB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function randomBytes(n) { var u = new Uint8Array(n); subtle().getRandomValues(u); return u; }

  /** A PIN: digits only, PIN_MIN..PIN_MAX long. Returns an error string or null. */
  function pinError(pin) {
    if (typeof pin !== 'string' || !/^[0-9]*$/.test(pin)) return 'Digits only.';
    if (pin.length < PIN_MIN) return 'At least ' + PIN_MIN + ' digits.';
    if (pin.length > PIN_MAX) return 'At most ' + PIN_MAX + ' digits.';
    return null;
  }

  /** A pattern: distinct dots 0..8, at least PATTERN_MIN of them. */
  function patternError(dots) {
    if (!Array.isArray(dots)) return 'Draw a pattern.';
    if (dots.length < PATTERN_MIN) return 'Connect at least ' + PATTERN_MIN + ' dots.';
    var seen = {};
    for (var i = 0; i < dots.length; i++) {
      var d = dots[i];
      if (!(d === (d | 0) && d >= 0 && d < GRID) || seen[d]) return 'Draw a pattern.';
      seen[d] = true;
    }
    return null;
  }

  /** The secret as one string, so a PIN and a pattern can never collide. */
  function secretString(kind, secret) {
    return kind === 'pattern' ? 'pattern:' + secret.join('-') : 'pin:' + secret;
  }

  function derive(kind, secret, saltBytes, iterations) {
    var c = subtle();
    var enc = new TextEncoder().encode(secretString(kind, secret));
    return c.subtle.importKey('raw', enc, 'PBKDF2', false, ['deriveBits']).then(function (key) {
      return c.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: iterations }, key, 256);
    }).then(function (bits) { return new Uint8Array(bits); });
  }

  /** A new lock record for a PIN (string) or a pattern (array of dots). */
  function create(kind, secret, opts) {
    var err = kind === 'pin' ? pinError(secret) : kind === 'pattern' ? patternError(secret) : 'Unknown lock type.';
    if (err) return Promise.reject(new Error(err));
    var salt = randomBytes(16);
    return derive(kind, secret, salt, ITERATIONS).then(function (hash) {
      return {
        kind: kind, salt: toB64(salt), hash: toB64(hash), iterations: ITERATIONS,
        autoLockMin: opts && AUTO_LOCK_CHOICES.indexOf(opts.autoLockMin) !== -1 ? opts.autoLockMin : DEFAULT_AUTO_LOCK,
        failures: 0, blockedUntil: 0, bio: (opts && opts.bio) || null,
      };
    });
  }

  function sameBytes(a, b) {
    if (a.length !== b.length) return false;
    var d = 0;
    for (var i = 0; i < a.length; i++) d |= a[i] ^ b[i];
    return d === 0;
  }

  /** How long to wait before the next try is allowed, in ms (0 = now). */
  function waitMs(record, now) {
    if (!record || !record.blockedUntil) return 0;
    return Math.max(0, record.blockedUntil - (now == null ? Date.now() : now));
  }

  /**
   * Checks a PIN or pattern. Resolves { ok, record, waitMs }: `record` is the
   * updated record to save (failure count and wait). A try during a wait is
   * refused without being checked.
   */
  function verify(record, secret, now) {
    var t = now == null ? Date.now() : now;
    if (!record || !record.hash) return Promise.resolve({ ok: false, record: record, waitMs: 0 });
    var wait = waitMs(record, t);
    if (wait > 0) return Promise.resolve({ ok: false, record: record, waitMs: wait });
    var err = record.kind === 'pin' ? pinError(secret) : patternError(secret);
    var check = err ? Promise.resolve(false) : derive(record.kind, secret, fromB64(record.salt), record.iterations || ITERATIONS)
      .then(function (h) { return sameBytes(h, fromB64(record.hash)); });
    return check.then(function (ok) {
      var next = Object.assign({}, record);
      if (ok) { next.failures = 0; next.blockedUntil = 0; return { ok: true, record: next, waitMs: 0 }; }
      next.failures = (record.failures || 0) + 1;
      var over = next.failures - FREE_TRIES;
      next.blockedUntil = over >= 0 ? t + WAITS_MS[Math.min(over, WAITS_MS.length - 1)] : 0;
      return { ok: false, record: next, waitMs: waitMs(next, t) };
    });
  }

  /** True when the app has been away long enough to lock again. */
  function shouldAutoLock(record, lastActiveAt, now) {
    if (!record || !record.hash || !record.autoLockMin) return false;
    return (now == null ? Date.now() : now) - lastActiveAt >= record.autoLockMin * 60000;
  }

  // ── Face / fingerprint on the web (WebAuthn platform authenticator) ──

  /** WebAuthn needs a real host name (not an IP, not file://). */
  function webAuthnHostOk(loc) {
    if (!loc || (loc.protocol !== 'https:' && !(loc.protocol === 'http:' && loc.hostname === 'localhost'))) return false;
    return !/^[0-9.]+$/.test(loc.hostname) && loc.hostname.indexOf(':') === -1;
  }

  function webAuthnAvailable() {
    try {
      if (!webAuthnHostOk(globalThis.location)) return Promise.resolve(false);
      var P = globalThis.PublicKeyCredential;
      if (!P || typeof P.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') return Promise.resolve(false);
      return P.isUserVerifyingPlatformAuthenticatorAvailable().catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  /** Registers this device's face / fingerprint. Resolves the record's `bio`. */
  function webAuthnEnroll() {
    var nav = globalThis.navigator;
    return nav.credentials.create({ publicKey: {
      rp: { name: 'GhostLink', id: globalThis.location.hostname },
      user: { id: randomBytes(16), name: 'ghostlink-lock', displayName: 'GhostLink lock' },
      challenge: randomBytes(32),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      attestation: 'none', timeout: 60000,
    } }).then(function (cred) {
      var r = cred && cred.response;
      if (!r || typeof r.getPublicKey !== 'function' || !r.getPublicKey()) throw new Error('This browser did not return a key for the credential.');
      return { type: 'webauthn', id: toB64Url(cred.rawId), key: toB64(r.getPublicKey()), alg: r.getPublicKeyAlgorithm() };
    });
  }

  /** An ECDSA signature from DER to the raw r||s form Web Crypto verifies. */
  function derToRaw(der, size) {
    var u = new Uint8Array(der), i = 2;
    if (u[0] !== 0x30) throw new Error('bad signature');
    if (u[1] & 0x80) i += u[1] & 0x7f;
    function intAt() {
      if (u[i] !== 0x02) throw new Error('bad signature');
      var len = u[i + 1], v = u.slice(i + 2, i + 2 + len);
      i += 2 + len;
      while (v.length > size && v[0] === 0) v = v.slice(1);
      var out = new Uint8Array(size); out.set(v, size - v.length);
      return out;
    }
    var r = intAt(), s = intAt(), raw = new Uint8Array(size * 2);
    raw.set(r, 0); raw.set(s, size);
    return raw;
  }

  /**
   * Checks an assertion: challenge, origin, type, user present and verified,
   * and the signature over authenticatorData || SHA-256(clientDataJSON).
   */
  function checkAssertion(bio, challenge, origin, response) {
    var c = subtle();
    var clientBytes = new Uint8Array(response.clientDataJSON);
    var client;
    try { client = JSON.parse(new TextDecoder().decode(clientBytes)); } catch (e) { return Promise.resolve(false); }
    if (client.type !== 'webauthn.get' || client.challenge !== toB64Url(challenge) || client.origin !== origin) return Promise.resolve(false);
    var auth = new Uint8Array(response.authenticatorData);
    if (auth.length < 37 || (auth[32] & 0x05) !== 0x05) return Promise.resolve(false); // UP and UV
    var ec = bio.alg === -7;
    var algo = ec ? { name: 'ECDSA', namedCurve: 'P-256' } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    return c.subtle.digest('SHA-256', clientBytes).then(function (clientHash) {
      var signed = new Uint8Array(auth.length + 32);
      signed.set(auth, 0); signed.set(new Uint8Array(clientHash), auth.length);
      return c.subtle.importKey('spki', fromB64(bio.key), algo, false, ['verify']).then(function (key) {
        var sig = ec ? derToRaw(response.signature, 32) : new Uint8Array(response.signature);
        return c.subtle.verify(ec ? { name: 'ECDSA', hash: 'SHA-256' } : algo, key, sig, signed);
      });
    }).catch(function () { return false; });
  }

  /** Asks for face / fingerprint and checks the answer. Resolves true or false. */
  function webAuthnUnlock(bio) {
    var challenge = randomBytes(32);
    return globalThis.navigator.credentials.get({ publicKey: {
      challenge: challenge, rpId: globalThis.location.hostname, userVerification: 'required', timeout: 60000,
      allowCredentials: [{ type: 'public-key', id: fromB64(bio.id) }],
    } }).then(function (cred) {
      return cred ? checkAssertion(bio, challenge, globalThis.location.origin, cred.response) : false;
    }).catch(function () { return false; });
  }

  // ── Storage ──

  function load(storage) {
    try {
      var r = JSON.parse((storage || globalThis.localStorage).getItem(KEY) || 'null');
      return r && r.hash && r.salt && (r.kind === 'pin' || r.kind === 'pattern') ? r : null;
    } catch (e) { return null; }
  }
  function save(record, storage) {
    var s = storage || globalThis.localStorage;
    if (record) s.setItem(KEY, JSON.stringify(record)); else s.removeItem(KEY);
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.AppLock = {
    KEY: KEY, ITERATIONS: ITERATIONS, PIN_MIN: PIN_MIN, PIN_MAX: PIN_MAX, PATTERN_MIN: PATTERN_MIN,
    AUTO_LOCK_CHOICES: AUTO_LOCK_CHOICES, DEFAULT_AUTO_LOCK: DEFAULT_AUTO_LOCK, FREE_TRIES: FREE_TRIES, WAITS_MS: WAITS_MS,
    pinError: pinError, patternError: patternError, create: create, verify: verify, waitMs: waitMs,
    shouldAutoLock: shouldAutoLock, load: load, save: save,
    webAuthnHostOk: webAuthnHostOk, webAuthnAvailable: webAuthnAvailable, webAuthnEnroll: webAuthnEnroll,
    webAuthnUnlock: webAuthnUnlock, checkAssertion: checkAssertion, derToRaw: derToRaw,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
