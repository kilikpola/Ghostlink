/**
 * Ghost Mode: what this device tells peers about your activity.
 *
 * Activity signals (typing, and read receipts once they exist) are metadata:
 * they tell the peer, and anything that can time the frames, what you are
 * doing right now. Every frame leaves through GMPBridgeConnector's three send
 * methods, and each asks allowOutbound() first — one checkpoint, so a new call
 * site cannot leak by forgetting a check (the design AyuGram uses in
 * Telegram's ConnectionsManager; docs/research/messenger-teardown.md §1b).
 *
 * Rules, in order:
 *   - Content frames (chat, voice, files, reactions, keys) are not decided here.
 *   - bypass(frame) marks one frame as something the user chose to send right
 *     now (e.g. "send read receipt"); it passes every rule below.
 *   - A frame on the 'presence' channel that is not a known signal is refused.
 *   - No settings at all: refused.
 *   - Per-contact override, settings.contactOverrides[peerId][kind] =
 *     'always' | 'never': an explicit choice about one person, so it decides,
 *     Ghost Mode included. Any other value is ignored.
 *   - Ghost Mode on refuses the signal unless the signal is pinned
 *     (settings.ghostPinned includes it): pinned means Ghost Mode leaves that
 *     switch alone.
 *   - Otherwise the signal's own switch must be exactly true.
 *
 * Not covered, because nothing is sent: "online". A peer sees you online
 * whenever a connection to them is up; no switch here can hide that.
 */
(function (exports) {
  'use strict';

  var DEFAULTS = Object.freeze({ ghostMode: false, sendTyping: false, ghostPinned: [], contactOverrides: {} });
  var OVERRIDES = Object.freeze(['always', 'never']);

  // Activity signal -> the setting that allows it. 'read' has no switch yet
  // (ROADMAP A4), so it is always refused unless bypassed.
  var SIGNAL_SETTINGS = Object.freeze({ typing: 'sendTyping', read: 'sendReadReceipts' });

  // The receiver hides the indicator 3 s after the last frame (index.html),
  // so one frame per 3 s keeps it lit while typing continues.
  var TYPING_INTERVAL_MS = 3000;

  var bypassed = new WeakSet();

  /** Mark one frame object as the user's deliberate action. Returns it. */
  function bypass(frame) {
    if (frame && typeof frame === 'object') bypassed.add(frame);
    return frame;
  }

  /** 'typing' | 'read' | 'unknown-presence' | null (null = content). */
  function activityKind(frame, channel) {
    var type = frame && typeof frame === 'object' ? frame.type : undefined;
    if (typeof type === 'string' && Object.prototype.hasOwnProperty.call(SIGNAL_SETTINGS, type)) return type;
    if (channel === 'presence') return 'unknown-presence';
    return null;
  }

  /**
   * @param {unknown} frame   the object about to be sent (or null if unparseable)
   * @param {string} channel  'messages' | 'files' | 'presence' | 'stored'
   * @param {object|null} settings
   * @param {string} [peerId]  recipient, for per-contact overrides
   */
  function allowOutbound(frame, channel, settings, peerId) {
    var kind = activityKind(frame, channel);
    if (kind === null) return true;
    if (frame && typeof frame === 'object' && bypassed.has(frame)) return true;
    if (kind === 'unknown-presence') return false;
    if (!settings) return false;
    var override = contactOverride(settings, peerId, kind);
    if (override !== null) return override === 'always';
    if (settings.ghostMode === true && !isPinned(settings, kind)) return false;
    return settings[SIGNAL_SETTINGS[kind]] === true;
  }

  /** 'always' | 'never' | null */
  function contactOverride(settings, peerId, kind) {
    if (typeof peerId !== 'string' || peerId === '') return null;
    var all = settings.contactOverrides;
    if (!all || typeof all !== 'object' || !Object.prototype.hasOwnProperty.call(all, peerId)) return null;
    var mine = all[peerId];
    var v = mine && typeof mine === 'object' && Object.prototype.hasOwnProperty.call(mine, kind) ? mine[kind] : null;
    return OVERRIDES.indexOf(v) === -1 ? null : v;
  }

  function isPinned(settings, kind) {
    return Array.isArray(settings.ghostPinned) && settings.ghostPinned.indexOf(kind) !== -1;
  }

  /**
   * New settings with peerId's override for kind set to 'always' | 'never',
   * or removed when value is anything else ('default').
   */
  function withContactOverride(settings, peerId, kind, value) {
    var all = Object.assign({}, settings.contactOverrides || {});
    var mine = Object.assign({}, all[peerId] || {});
    if (OVERRIDES.indexOf(value) === -1) delete mine[kind]; else mine[kind] = value;
    if (Object.keys(mine).length) all[peerId] = mine; else delete all[peerId];
    return Object.assign({}, settings, { contactOverrides: all });
  }

  /** New settings with kind pinned (or unpinned) against Ghost Mode. */
  function withPinned(settings, kind, pinned) {
    var list = (Array.isArray(settings.ghostPinned) ? settings.ghostPinned : []).filter(function (k) { return k !== kind; });
    if (pinned) list.push(kind);
    return Object.assign({}, settings, { ghostPinned: list });
  }

  /**
   * Throttles typing frames to one per interval per peer. Whether a frame may
   * leave at all is decided by allowOutbound() in the connector, not here.
   * @param {object} opts
   * @param {(peerId: string, frame: object) => unknown} opts.send
   * @param {() => number} [opts.now]
   * @param {number} [opts.intervalMs]
   */
  function createTypingNotifier(opts) {
    var send = opts.send;
    var now = opts.now || Date.now;
    var intervalMs = opts.intervalMs == null ? TYPING_INTERVAL_MS : opts.intervalMs;
    var lastSent = new Map();

    return {
      /** Call on every composer change. Returns true if a frame was handed on. */
      update: function (peerId, text) {
        if (!peerId) return false;
        if (typeof text !== 'string' || text.trim() === '') return false;
        var t = now();
        var last = lastSent.get(peerId);
        if (last !== undefined && t - last < intervalMs) return false;
        lastSent.set(peerId, t);
        send(peerId, { type: 'typing' });
        return true;
      },
      /** Call after a send so the next keystroke may signal again. */
      reset: function (peerId) {
        lastSent.delete(peerId);
      }
    };
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.GhostMode = {
    DEFAULTS: DEFAULTS,
    TYPING_INTERVAL_MS: TYPING_INTERVAL_MS,
    activityKind: activityKind,
    allowOutbound: allowOutbound,
    contactOverride: contactOverride,
    withContactOverride: withContactOverride,
    withPinned: withPinned,
    bypass: bypass,
    createTypingNotifier: createTypingNotifier
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
