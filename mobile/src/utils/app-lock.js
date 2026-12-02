/**
 * GhostLink Mobile — app lock storage and face / fingerprint, on the device
 * keychain. The rules are in app-lock-core.js.
 *
 *  - The record (salted HMAC of the PIN or pattern, auto-lock, wrong-guess
 *    count) is one keychain item, this device only, readable without a prompt.
 *  - Face / fingerprint: a random token in a second keychain item that the OS
 *    releases only after its biometric check (BIOMETRY_ANY). Unlocking reads
 *    it and compares it with the token in the record. GhostLink never sees
 *    the face or fingerprint; which of the two is offered is the device's.
 */
import * as Keychain from 'react-native-keychain';
import {hmac} from '@noble/hashes/hmac';
import {sha256} from '@noble/hashes/sha256';
import * as Core from './app-lock-core';

const RECORD_SERVICE = 'com.ghostlink.applock';
const BIO_SERVICE = 'com.ghostlink.applock.bio';

const randomBytes = (n) => {
  const out = new Uint8Array(n);
  globalThis.crypto.getRandomValues(out); // react-native-get-random-values, loaded at startup
  return out;
};
const deps = {hmac: (key, msg) => hmac(sha256, key, msg), randomBytes};

export const {
  PIN_MIN, PIN_MAX, PATTERN_MIN, AUTO_LOCK_CHOICES, DEFAULT_AUTO_LOCK,
  pinError, patternError, waitMs, shouldAutoLock, withDot,
} = Core;

export const create = (kind, secret, opts) => Core.create(kind, secret, opts, deps);
export const verify = (record, secret) => Core.verify(record, secret, Date.now(), deps);

export async function load() {
  try {
    const c = await Keychain.getGenericPassword({service: RECORD_SERVICE});
    return c ? Core.parseRecord(c.password) : null;
  } catch (_e) {
    return null;
  }
}

export async function save(record) {
  if (!record) {
    await Keychain.resetGenericPassword({service: RECORD_SERVICE}).catch(() => {});
    await Keychain.resetGenericPassword({service: BIO_SERVICE}).catch(() => {});
    return;
  }
  await Keychain.setGenericPassword('applock', JSON.stringify(record), {
    service: RECORD_SERVICE,
    accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

/** 'face' | 'fingerprint' | 'iris' | null: what this device offers. */
export async function biometryKind() {
  try {
    const t = await Keychain.getSupportedBiometryType();
    if (!t) return null;
    if (t === Keychain.BIOMETRY_TYPE.FACE_ID || t === Keychain.BIOMETRY_TYPE.FACE) return 'face';
    if (t === Keychain.BIOMETRY_TYPE.IRIS) return 'iris';
    return 'fingerprint';
  } catch (_e) {
    return null;
  }
}

const PROMPT = {title: 'Unlock GhostLink', cancel: 'Use PIN or pattern'};

/** Turns face / fingerprint on: stores a token only the biometric check releases. Returns it, or null. */
export async function enrollBiometrics() {
  const token = Array.from(randomBytes(16), (b) => b.toString(16).padStart(2, '0')).join('');
  await Keychain.setGenericPassword('applock-bio', token, {
    service: BIO_SERVICE,
    accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_ANY,
    accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  // Read it back once, so turning it on also proves the check works here.
  const c = await Keychain.getGenericPassword({service: BIO_SERVICE, authenticationPrompt: PROMPT}).catch(() => null);
  if (!c || c.password !== token) {
    await Keychain.resetGenericPassword({service: BIO_SERVICE}).catch(() => {});
    return null;
  }
  return token;
}

export async function disableBiometrics() {
  await Keychain.resetGenericPassword({service: BIO_SERVICE}).catch(() => {});
}

/** Asks for face / fingerprint. True only when the released token is the record's. */
export async function unlockWithBiometrics(record) {
  if (!record || !record.bioToken) return false;
  try {
    const c = await Keychain.getGenericPassword({service: BIO_SERVICE, authenticationPrompt: PROMPT});
    return !!c && c.password === record.bioToken;
  } catch (_e) {
    return false;
  }
}
