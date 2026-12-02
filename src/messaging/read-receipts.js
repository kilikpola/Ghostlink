/**
 * Read receipts (docs/ROADMAP.md A4). Off by default.
 *
 * Wire: { type: 'read', sealed } where the seal holds { type: 'read', upTo }
 * and `upTo` is the sender's own hash of the newest message read (the hash it
 * sent as blockHash, kept here as remoteHash). One frame covers everything up
 * to that message. Every read frame passes the Ghost Mode checkpoint
 * (settings.sendReadReceipts, Ghost Mode, per-contact overrides) unless it was
 * marked as a deliberate action with GhostMode.bypass ("read on interact").
 */
(function (exports) {
  'use strict';

  /** The hash to acknowledge for this chat: the newest received message. */
  function newestReadable(convo) {
    for (var i = (convo || []).length - 1; i >= 0; i--) {
      var b = convo[i];
      if (b && b.isReceived === true && !b.destroyed && typeof b.remoteHash === 'string' && b.remoteHash) return b.remoteHash;
    }
    return null;
  }

  /**
   * Mark our own messages up to and including `upTo` as read at `now`.
   * Returns the same array when nothing matches, so a bogus or replayed hash
   * changes nothing.
   */
  function applyReceipt(convo, upTo, now) {
    if (typeof upTo !== 'string' || !upTo || !Array.isArray(convo)) return convo;
    var at = -1;
    for (var i = 0; i < convo.length; i++) {
      if (convo[i] && !convo[i].isReceived && convo[i].hash === upTo) { at = i; break; }
    }
    if (at === -1) return convo;
    var changed = false;
    var out = convo.map(function (b, j) {
      if (j > at || !b || b.isReceived || typeof b.readAt === 'number') return b;
      changed = true;
      return Object.assign({}, b, { readAt: now });
    });
    return changed ? out : convo;
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.ReadReceipts = { newestReadable: newestReadable, applyReceipt: applyReceipt };
})(typeof globalThis !== 'undefined' ? globalThis : this);
