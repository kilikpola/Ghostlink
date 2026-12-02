/**
 * Shareable sticker packs (docs/ROADMAP.md E3, option 2).
 *
 * A pack is one file (`<name>.ghoststickers`) sent like any other file, so it
 * travels end-to-end encrypted by FileTransfer (a fresh AES-GCM key sealed to
 * the recipient). There is no pack server: Signal addresses packs by a key on
 * its CDN; here the file itself is the pack. The receiver sees a preview and
 * adds it only if they choose to; it is then sealed at rest with the history
 * key like personal stickers (sticker-store.js).
 *
 * Everything in a received pack is untrusted: parse() checks the format,
 * every image's type against its first bytes, and every size, and keeps only
 * the fields it knows.
 */
(function (exports) {
  'use strict';

  var FORMAT = 'ghostlink-sticker-pack';
  var VERSION = 1;
  var EXT = '.ghoststickers';
  var MIME = 'application/x-ghostlink-stickers';
  var MAX_STICKERS = 30;
  var MAX_FILE_BYTES = 4 * 1024 * 1024;
  var MAX_NAME = 48;
  var MAX_IMAGE_BYTES = 256 * 1024; // same as a personal sticker
  var TYPES = ['image/png', 'image/webp', 'image/gif', 'image/jpeg'];
  var B64 = /^[A-Za-z0-9+/]+={0,2}$/;

  /** Control, zero-width and bidi-override characters out, spaces collapsed. */
  function cleanName(raw) {
    if (typeof raw !== 'string') return '';
    // eslint-disable-next-line no-control-regex
    return raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
      .replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  }

  function decodedSize(b64) {
    var pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
    return b64.length / 4 * 3 - pad;
  }

  function head(b64, n) {
    var bin = atob(b64.slice(0, Math.ceil(n / 3) * 4));
    var out = [];
    for (var i = 0; i < Math.min(n, bin.length); i++) out.push(bin.charCodeAt(i));
    return out;
  }

  /** Does the image start the way its declared type says it does? */
  function magicMatches(mimeType, b64) {
    var h = head(b64, 12);
    var is = function (bytes, at) { return bytes.every(function (b, i) { return h[(at || 0) + i] === b; }); };
    switch (mimeType) {
      case 'image/png': return is([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      case 'image/gif': return is([0x47, 0x49, 0x46, 0x38]);
      case 'image/jpeg': return is([0xff, 0xd8, 0xff]);
      case 'image/webp': return is([0x52, 0x49, 0x46, 0x46]) && is([0x57, 0x45, 0x42, 0x50], 8);
      default: return false;
    }
  }

  /** One checked sticker { mimeType, imageData, size }, or a reason string. */
  function checkSticker(s, i) {
    var label = 'Sticker ' + (i + 1);
    if (!s || typeof s !== 'object') return label + ' is not an image.';
    var mimeType = String(s.mimeType || '').toLowerCase();
    if (TYPES.indexOf(mimeType) === -1) return label + ' is not PNG, WebP, GIF or JPEG.';
    var d = s.imageData;
    if (typeof d !== 'string' || !d || d.length % 4 !== 0 || !B64.test(d)) return label + ' is not a readable image.';
    var size = decodedSize(d);
    if (!(size > 0) || size > MAX_IMAGE_BYTES) return label + ' is over 256 KB.';
    if (!magicMatches(mimeType, d)) return label + ' is not the kind of image it says it is.';
    return { mimeType: mimeType, imageData: d, size: size };
  }

  function checkAll(name, list) {
    var clean = cleanName(name);
    if (!clean) return { ok: false, reason: 'A sticker pack needs a name.' };
    if (!Array.isArray(list) || !list.length) return { ok: false, reason: 'A sticker pack needs at least one sticker.' };
    if (list.length > MAX_STICKERS) return { ok: false, reason: 'A sticker pack can hold up to ' + MAX_STICKERS + ' stickers.' };
    var seen = {};
    var stickers = [];
    for (var i = 0; i < list.length; i++) {
      var c = checkSticker(list[i], i);
      if (typeof c === 'string') return { ok: false, reason: c };
      if (seen[c.imageData]) continue;
      seen[c.imageData] = true;
      stickers.push(c);
    }
    return { ok: true, pack: { name: clean, stickers: stickers } };
  }

  /**
   * The file for a pack: { ok, text, fileName, count } or { ok: false, reason }.
   * @param {string} name
   * @param {{mimeType:string, imageData:string}[]} stickers
   */
  function build(name, stickers) {
    var c = checkAll(name, stickers);
    if (!c.ok) return c;
    var text = JSON.stringify({
      format: FORMAT, v: VERSION, name: c.pack.name,
      stickers: c.pack.stickers.map(function (s) { return { mimeType: s.mimeType, imageData: s.imageData }; })
    });
    if (text.length > MAX_FILE_BYTES) return { ok: false, reason: 'A sticker pack can be up to ' + (MAX_FILE_BYTES / 1024 / 1024) + ' MB. Leave some stickers out.' };
    return { ok: true, text: text, fileName: c.pack.name.replace(/[\\/:*?"<>|]/g, '_') + EXT, count: c.pack.stickers.length };
  }

  /** A received pack file's text -> { ok, pack: { name, stickers } } or { ok: false, reason }. */
  function parse(text) {
    if (typeof text !== 'string' || text.length > MAX_FILE_BYTES) return { ok: false, reason: 'This is not a sticker pack, or it is over ' + (MAX_FILE_BYTES / 1024 / 1024) + ' MB.' };
    var o;
    try { o = JSON.parse(text); } catch (e) { return { ok: false, reason: 'This is not a sticker pack.' }; }
    if (!o || o.format !== FORMAT) return { ok: false, reason: 'This is not a sticker pack.' };
    if (o.v !== VERSION) return { ok: false, reason: 'This sticker pack was made by a newer GhostLink.' };
    if (typeof o.name !== 'string') return { ok: false, reason: 'A sticker pack needs a name.' };
    return checkAll(o.name, o.stickers);
  }

  /** Content hash of a checked pack: 32 hex characters. */
  async function packId(pack, subtle) {
    subtle = subtle || (globalThis.crypto && globalThis.crypto.subtle);
    var canon = JSON.stringify([pack.name, pack.stickers.map(function (s) { return [s.mimeType, s.imageData]; })]);
    var digest = await subtle.digest('SHA-256', new TextEncoder().encode(canon));
    return Array.from(new Uint8Array(digest)).slice(0, 16).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.StickerPack = {
    FORMAT: FORMAT, VERSION: VERSION, EXT: EXT, MIME: MIME,
    MAX_STICKERS: MAX_STICKERS, MAX_FILE_BYTES: MAX_FILE_BYTES, MAX_NAME: MAX_NAME,
    cleanName: cleanName, magicMatches: magicMatches, build: build, parse: parse, recheck: checkAll, packId: packId
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
