/**
 * Received-file store (docs/ROADMAP.md C3). A received file is kept in memory
 * as a blob URL until it is saved or the app closes. Without a limit that
 * memory only grew. The store keeps the total under a cap by releasing the
 * oldest files first (revoking their URLs, so the memory is actually freed);
 * the newest file is always kept, even if it alone is over the cap.
 */
(function (exports) {
  'use strict';

  var MB = 1024 * 1024;
  var DEFAULT_CAP_MB = 250;
  // Received files sit in the app's memory, so the cap stays modest: at most
  // about one maximum-size file (transfers are limited to 256 MiB each). The
  // newest file is kept even when it alone is over the cap.
  var CAP_CHOICES_MB = [50, 100, 250];

  /**
   * @param {object} o
   * @param {number} o.capBytes
   * @param {(url: string) => void} o.revoke
   */
  function createStore(o) {
    var cap = o.capBytes;
    var items = []; // oldest first: { id, size, url }
    function total() { return items.reduce(function (s, x) { return s + (x.size || 0); }, 0); }
    function trim() {
      var evicted = [];
      while (items.length > 1 && total() > cap) {
        var old = items.shift();
        if (old.url) o.revoke(old.url);
        evicted.push(old.id);
      }
      return evicted;
    }
    return {
      /** Returns the ids released to make room. */
      add: function (entry) {
        items.push({ id: entry.id, size: Math.max(0, entry.size || 0), url: entry.url });
        return trim();
      },
      setCap: function (bytes) { cap = bytes; return trim(); },
      remove: function (id) {
        var i = items.findIndex(function (x) { return x.id === id; });
        if (i === -1) return false;
        if (items[i].url) o.revoke(items[i].url);
        items.splice(i, 1);
        return true;
      },
      usage: function () { return { bytes: total(), count: items.length, cap: cap }; }
    };
  }

  function capBytes(settings) {
    var mb = settings && CAP_CHOICES_MB.indexOf(settings.attachmentCapMB) !== -1 ? settings.attachmentCapMB : DEFAULT_CAP_MB;
    return mb * MB;
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.AttachmentStore = {
    MB: MB, DEFAULT_CAP_MB: DEFAULT_CAP_MB, CAP_CHOICES_MB: CAP_CHOICES_MB,
    createStore: createStore, capBytes: capBytes
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
