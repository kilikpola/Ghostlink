/**
 * Encrypted backup (docs/ROADMAP.md C1).
 *
 * File: { format: 'ghostlink-backup', v: 1, kdf: { name, iterations, salt },
 *         iv, data } — nothing else is readable. Inside (AES-256-GCM under
 * PBKDF2-SHA-256 of the recovery phrase, a fresh salt per file):
 *   { identity, createdAt, messages, chain, settings }
 *
 * Contains chat history and preferences. Not the identity itself (it is
 * restored from the phrase), not contacts (reconnect so their keys are proven
 * again), not files. The app checks the phrase belongs to this identity
 * before exporting, so a typo cannot produce a backup nobody can open.
 */
(function (exports) {
  'use strict';

  var FORMAT = 'ghostlink-backup';
  var VERSION = 1;
  var ITERATIONS = 600000;
  var MIN_ITERATIONS = 100000;
  var MAX_ITERATIONS = 5000000;
  var AAD = 'ghostlink/backup/v1';

  // Preferences only: nothing secret, nothing device-specific.
  var PREF_KEYS = ['ghostMode', 'sendTyping', 'ghostPinned', 'contactOverrides', 'notifications', 'sounds',
    'confirmVoice', 'confirmFiles', 'streamerMode', 'mutedPeople', 'messageFilters', 'sendReadReceipts',
    'readOnInteract', 'sendDelay', 'fontSize', 'messageRetention', 'attachmentCapMB',
    'appFont', 'bubbleRadius', 'listDensity', 'doubleTapAction', 'swipeToReply', 'chatAccents'];

  function pickPrefs(settings) {
    var out = {};
    PREF_KEYS.forEach(function (k) { if (settings && Object.prototype.hasOwnProperty.call(settings, k)) out[k] = settings[k]; });
    return out;
  }

  function normalizePhrase(text) {
    return String(text || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  }

  function hex(u8) { return Array.from(u8).map(function (b) { return b.toString(16).padStart(2, '0'); }).join(''); }
  function unhex(h) {
    if (typeof h !== 'string' || !/^([0-9a-f]{2})*$/i.test(h)) throw new Error('bad hex');
    return new Uint8Array((h.match(/.{2}/g) || []).map(function (b) { return parseInt(b, 16); }));
  }

  async function keyFor(subtle, words, salt, iterations, usage) {
    var km = await subtle.importKey('raw', new TextEncoder().encode(words.join(' ')), 'PBKDF2', false, ['deriveKey']);
    return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: iterations },
      km, { name: 'AES-GCM', length: 256 }, false, [usage]);
  }

  function fail(code, message) { var e = new Error(message); e.code = code; return e; }

  /**
   * @param {object} o { words, identity, messages, chain, settings, now?, iterations?, crypto? }
   * @returns {Promise<string>} the file's text
   */
  async function exportBackup(o) {
    var c = o.crypto || globalThis.crypto;
    var iterations = o.iterations || ITERATIONS;
    var salt = c.getRandomValues(new Uint8Array(16));
    var iv = c.getRandomValues(new Uint8Array(12));
    var payload = {
      identity: o.identity,
      createdAt: typeof o.now === 'number' ? o.now : Date.now(),
      messages: o.messages || {},
      chain: o.chain || null,
      settings: pickPrefs(o.settings)
    };
    var key = await keyFor(c.subtle, o.words, salt, iterations, 'encrypt');
    var ct = await c.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: new TextEncoder().encode(AAD) },
      key, new TextEncoder().encode(JSON.stringify(payload)));
    return JSON.stringify({ format: FORMAT, v: VERSION, kdf: { name: 'PBKDF2-SHA256', iterations: iterations, salt: hex(salt) }, iv: hex(iv), data: hex(new Uint8Array(ct)) });
  }

  /** The payload, or throws with .code: not-a-backup | unsupported-version | wrong-phrase | corrupt */
  async function openBackup(text, words, cryptoImpl) {
    var c = cryptoImpl || globalThis.crypto;
    var file;
    try { file = JSON.parse(text); } catch (e) { throw fail('not-a-backup', 'This is not a GhostLink backup file.'); }
    if (!file || file.format !== FORMAT) throw fail('not-a-backup', 'This is not a GhostLink backup file.');
    if (file.v !== VERSION) throw fail('unsupported-version', 'This backup was made by a newer GhostLink.');
    var it = file.kdf && file.kdf.iterations;
    if (!file.kdf || file.kdf.name !== 'PBKDF2-SHA256' || typeof it !== 'number' || it < MIN_ITERATIONS || it > MAX_ITERATIONS) {
      throw fail('corrupt', 'The backup file is damaged.');
    }
    var salt, iv, data;
    try { salt = unhex(file.kdf.salt); iv = unhex(file.iv); data = unhex(file.data); } catch (e) { throw fail('corrupt', 'The backup file is damaged.'); }
    var plain;
    try {
      var key = await keyFor(c.subtle, words, salt, it, 'decrypt');
      plain = await c.subtle.decrypt({ name: 'AES-GCM', iv: iv, additionalData: new TextEncoder().encode(AAD) }, key, data);
    } catch (e) {
      throw fail('wrong-phrase', 'That recovery phrase does not open this backup.');
    }
    var payload = JSON.parse(new TextDecoder().decode(plain));
    if (!payload || typeof payload !== 'object' || typeof payload.messages !== 'object') throw fail('corrupt', 'The backup file is damaged.');
    return payload;
  }

  /** Union by message: a block already here (same hash, or same sender hash) is kept as is. */
  function mergeMessages(current, incoming) {
    var out = Object.assign({}, current || {});
    var added = 0;
    Object.keys(incoming || {}).forEach(function (convo) {
      var have = Array.isArray(out[convo]) ? out[convo].slice() : [];
      var seen = {};
      have.forEach(function (b) { if (b) { seen['h:' + b.hash] = 1; if (b.remoteHash) seen['r:' + b.remoteHash] = 1; } });
      (Array.isArray(incoming[convo]) ? incoming[convo] : []).forEach(function (b) {
        if (!b || typeof b !== 'object') return;
        if (seen['h:' + b.hash] || (b.remoteHash && seen['r:' + b.remoteHash])) return;
        have.push(Object.assign({}, b, { imported: true }));
        seen['h:' + b.hash] = 1;
        if (b.remoteHash) seen['r:' + b.remoteHash] = 1;
        added++;
      });
      have.sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
      out[convo] = have;
    });
    return { messages: out, added: added };
  }

  function count(messages) {
    var chats = 0, total = 0;
    Object.keys(messages || {}).forEach(function (k) {
      var n = Array.isArray(messages[k]) ? messages[k].length : 0;
      if (n) { chats++; total += n; }
    });
    return { chats: chats, messages: total };
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.Backup = {
    FORMAT: FORMAT, VERSION: VERSION, ITERATIONS: ITERATIONS, PREF_KEYS: PREF_KEYS,
    normalizePhrase: normalizePhrase, pickPrefs: pickPrefs,
    exportBackup: exportBackup, openBackup: openBackup, mergeMessages: mergeMessages, count: count
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
