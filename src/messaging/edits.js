/**
 * Message edits (docs/ROADMAP.md B5). An edit is a new chain block
 * { type: 'edit', content, meta: { edits: H } } — nothing is overwritten, so
 * every version stays hash-chained on both devices and an edit cannot be
 * hidden. H is the sender's own hash of the original: the original's `hash`
 * on the sender's device, its `remoteHash` on the receiver's.
 *
 * An edit applies only to a message from the same side (yours to yours,
 * theirs to theirs), so a peer cannot "edit" what you wrote.
 */
(function (exports) {
  'use strict';

  function isEdit(b) {
    return !!b && b.type === 'edit' && !!b.meta && typeof b.meta.edits === 'string' && b.meta.edits !== '';
  }

  /** The hash an edit from this block's sender would name it by. */
  function senderHash(b) {
    return b.isReceived === true ? b.remoteHash : b.hash;
  }

  /**
   * The chat as it should be drawn: edit blocks removed, each edited message
   * showing its latest text with `editedAt` and `versions` (oldest first).
   * An edit whose original is not here (self-destructed, older than the
   * history) is shown on its own with `editOrphan: true`.
   */
  function collapse(convo) {
    var list = convo || [];
    var targets = {};
    var edits = {};
    var i;
    for (i = 0; i < list.length; i++) {
      var b = list[i];
      if (!b || isEdit(b)) continue;
      var key = senderHash(b);
      if (typeof key === 'string' && key) targets[(b.isReceived === true ? 'r:' : 'm:') + key] = b;
    }
    var out = [];
    for (i = 0; i < list.length; i++) {
      var e = list[i];
      // A self-destructed edit has no text left: it no longer applies.
      if (!isEdit(e) || e.destroyed) continue;
      var tKey = (e.isReceived === true ? 'r:' : 'm:') + e.meta.edits;
      var t = targets[tKey];
      if (!t || t.destroyed) { if (!t) edits['orphan:' + i] = e; continue; }
      (edits[tKey] = edits[tKey] || []).push(e);
    }
    for (i = 0; i < list.length; i++) {
      var m = list[i];
      if (!m) continue;
      if (isEdit(m)) {
        if (edits['orphan:' + i]) out.push(Object.assign({}, m, { editOrphan: true }));
        continue;
      }
      var mine = edits[(m.isReceived === true ? 'r:' : 'm:') + senderHash(m)];
      if (!mine || m.destroyed) { out.push(m); continue; }
      var last = mine[mine.length - 1];
      out.push(Object.assign({}, m, {
        content: last.content,
        editedAt: last.ts,
        versions: [m].concat(mine).map(function (v) { return { content: v.content, ts: v.ts, hash: v.hash }; })
      }));
    }
    return out;
  }

  /** Can the user edit this (collapsed) message? Own text only. */
  function canEdit(b) {
    return !!b && b.isReceived !== true && !b.destroyed && !b.editOrphan && (b.type === 'text' || b.type === undefined) && !b.sendFailed;
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.Edits = { isEdit: isEdit, collapse: collapse, canEdit: canEdit };
})(typeof globalThis !== 'undefined' ? globalThis : this);
