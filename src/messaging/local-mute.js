/**
 * Local mute (docs/ROADMAP.md B4; AyuGram calls it "shadow ban"). Hides one
 * person's messages in multi-person chats on this device only. They are not
 * told, nothing is deleted, and the chat always says how many are hidden, so
 * the hiding is never silent to you.
 *
 * Keyed by the sender's verified fingerprint (block.senderId, set from the
 * transport identity in the workspace-chat handler), never by display name,
 * which anyone can copy.
 */
(function (exports) {
  'use strict';

  function has(obj, key) {
    return !!obj && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key);
  }

  /** True if this block is from a muted person (never your own). */
  function isMuted(block, muted, myId) {
    var id = block && block.senderId;
    if (typeof id !== 'string' || id === '' || id === myId) return false;
    return has(muted, id);
  }

  /** { shown: blocks to draw, hidden: how many were left out } */
  function partition(blocks, muted, myId) {
    var shown = [];
    var hidden = 0;
    for (var i = 0; i < blocks.length; i++) {
      if (isMuted(blocks[i], muted, myId)) hidden++;
      else shown.push(blocks[i]);
    }
    return { shown: shown, hidden: hidden };
  }

  /** New settings with senderId muted (with the name shown at the time) or unmuted. */
  function withMuted(settings, senderId, name, on) {
    var all = Object.assign({}, settings.mutedPeople || {});
    if (on) all[senderId] = { name: String(name || ''), since: Date.now() };
    else delete all[senderId];
    return Object.assign({}, settings, { mutedPeople: all });
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.LocalMute = { isMuted: isMuted, partition: partition, withMuted: withMuted };
})(typeof globalThis !== 'undefined' ? globalThis : this);
