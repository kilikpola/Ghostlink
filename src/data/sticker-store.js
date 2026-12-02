/**
 * Personal stickers (docs/ROADMAP.md E3, option 1). A sticker is a small
 * image sent inline like a photo and drawn without a bubble. The collection
 * lives on this device only, each sticker sealed with the history key
 * (MessageVault), so it is no more readable at rest than your messages.
 * Shareable packs (option 2, sticker-pack.js) are stored here too, one
 * sealed record per pack ('pack:<id>'), apart from the personal collection.
 *
 * Backends are injected: `db` stores sealed records by id (IndexedDB in the
 * app, a Map in tests); `seal` / `open` are the vault's.
 */
(function (exports) {
  'use strict';

  var MAX_BYTES = 256 * 1024;
  var MAX_STICKERS = 100;
  var MAX_PACKS = 10;
  var PACK_PREFIX = 'pack:';
  var isPack = function (row) { return String(row.id).indexOf(PACK_PREFIX) === 0; };
  var TYPES = ['image/png', 'image/webp', 'image/gif', 'image/jpeg'];

  /** Why this image cannot be a sticker, or null. */
  function refusal(mimeType, size) {
    if (TYPES.indexOf(String(mimeType).toLowerCase()) === -1) return 'Stickers can be PNG, WebP, GIF or JPEG.';
    if (!(size > 0)) return 'That image is empty.';
    if (size > MAX_BYTES) return 'Stickers can be up to 256 KB.';
    return null;
  }

  /** Base64 length for a byte count, to check an incoming sticker before decoding. */
  function maxBase64Length() { return Math.ceil(MAX_BYTES / 3) * 4; }

  async function idFor(imageData, subtle) {
    var digest = await subtle.digest('SHA-256', new TextEncoder().encode(imageData));
    return Array.from(new Uint8Array(digest)).slice(0, 16).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  /**
   * @param {object} o
   * @param {{ all(): Promise<{id:string, env:any}[]>, put(id:string, env:any): Promise<void>, del(id:string): Promise<void> }} o.db
   * @param {(obj:object) => Promise<any>} o.seal
   * @param {(env:any) => Promise<object>} o.open
   * @param {SubtleCrypto} [o.subtle]
   */
  function createStickerStore(o) {
    var subtle = o.subtle || (globalThis.crypto && globalThis.crypto.subtle);
    return {
      /** Oldest first: [{ id, imageData, mimeType, size, addedAt }]. Records that do not open are skipped. */
      list: async function () {
        var rows = (await o.db.all()).filter(function (r) { return !isPack(r); });
        var out = [];
        for (var i = 0; i < rows.length; i++) {
          try {
            var v = await o.open(rows[i].env);
            if (v && typeof v.imageData === 'string') out.push(Object.assign({ id: rows[i].id }, v));
          } catch (e) { /* sealed under another key: not readable here */ }
        }
        out.sort(function (a, b) { return (a.addedAt || 0) - (b.addedAt || 0); });
        return out;
      },
      /** { ok: true, id, duplicate } or { ok: false, reason } */
      add: async function (s) {
        var why = refusal(s.mimeType, s.size);
        if (why) return { ok: false, reason: why };
        if (typeof s.imageData !== 'string' || s.imageData.length > maxBase64Length()) return { ok: false, reason: 'Stickers can be up to 256 KB.' };
        var id = await idFor(s.imageData, subtle);
        var rows = (await o.db.all()).filter(function (r) { return !isPack(r); });
        if (rows.some(function (r) { return r.id === id; })) return { ok: true, id: id, duplicate: true };
        if (rows.length >= MAX_STICKERS) return { ok: false, reason: 'You have ' + MAX_STICKERS + ' stickers. Remove one to add another.' };
        await o.db.put(id, await o.seal({ imageData: s.imageData, mimeType: String(s.mimeType).toLowerCase(), size: s.size, addedAt: s.now || Date.now() }));
        return { ok: true, id: id, duplicate: false };
      },
      remove: function (id) { return o.db.del(id); },

      /** Installed packs, oldest first: [{ id, name, stickers: [{ mimeType, imageData, size }], addedAt }]. */
      listPacks: async function () {
        var rows = (await o.db.all()).filter(isPack);
        var out = [];
        for (var i = 0; i < rows.length; i++) {
          try {
            var v = await o.open(rows[i].env);
            if (v && typeof v.name === 'string' && Array.isArray(v.stickers)) out.push({ id: rows[i].id, name: v.name, stickers: v.stickers, addedAt: v.addedAt || 0 });
          } catch (e) { /* sealed under another key */ }
        }
        out.sort(function (a, b) { return a.addedAt - b.addedAt; });
        return out;
      },
      /**
       * Add a pack from StickerPack.parse(); it is checked again here, so
       * nothing unchecked is stored. { ok, id, duplicate } or { ok: false, reason }.
       */
      installPack: async function (pack, now) {
        var SP = globalThis.GhostLink && globalThis.GhostLink.StickerPack;
        if (!SP) return { ok: false, reason: 'Sticker packs are not available here.' };
        var c = SP.recheck(pack && pack.name, pack && pack.stickers);
        if (!c.ok) return c;
        var id = PACK_PREFIX + await SP.packId(c.pack, subtle);
        var rows = (await o.db.all()).filter(isPack);
        if (rows.some(function (r) { return r.id === id; })) return { ok: true, id: id, duplicate: true };
        if (rows.length >= MAX_PACKS) return { ok: false, reason: 'You have ' + MAX_PACKS + ' sticker packs. Remove one to add another.' };
        await o.db.put(id, await o.seal({ name: c.pack.name, stickers: c.pack.stickers, addedAt: now || Date.now() }));
        return { ok: true, id: id, duplicate: false };
      },
      removePack: function (id) { return isPack({ id: id }) ? o.db.del(id) : Promise.resolve(); }
    };
  }

  /** IndexedDB backend for the app ('ghostlink-stickers', store 'stickers'). */
  function indexedDbBackend(idb) {
    var dbp = null;
    function db() {
      if (!dbp) {
        dbp = new Promise(function (resolve, reject) {
          var req = idb.open('ghostlink-stickers', 1);
          req.onupgradeneeded = function () { req.result.createObjectStore('stickers', { keyPath: 'id' }); };
          req.onsuccess = function () { resolve(req.result); };
          req.onerror = function () { reject(req.error); };
        });
      }
      return dbp;
    }
    function tx(mode, fn) {
      return db().then(function (d) {
        return new Promise(function (resolve, reject) {
          var t = d.transaction('stickers', mode);
          var r = fn(t.objectStore('stickers'));
          t.oncomplete = function () { resolve(r && r.result); };
          t.onerror = function () { reject(t.error); };
        });
      });
    }
    return {
      all: function () { return tx('readonly', function (s) { return s.getAll(); }); },
      put: function (id, env) { return tx('readwrite', function (s) { return s.put({ id: id, env: env }); }); },
      del: function (id) { return tx('readwrite', function (s) { return s.delete(id); }); }
    };
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.Stickers = {
    MAX_BYTES: MAX_BYTES, MAX_STICKERS: MAX_STICKERS, MAX_PACKS: MAX_PACKS, TYPES: TYPES,
    refusal: refusal, maxBase64Length: maxBase64Length,
    createStickerStore: createStickerStore, indexedDbBackend: indexedDbBackend
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
