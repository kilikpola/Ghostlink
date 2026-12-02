/**
 * Appearance and message gestures (docs/ROADMAP.md Phase F). Local settings
 * only: nothing here is sent anywhere. Every function normalises its input,
 * so a hand-edited or imported setting can never produce a broken layout.
 */
(function (exports) {
  'use strict';

  var FONTS = Object.freeze({
    mono: { label: 'JetBrains Mono (default)', stack: "'JetBrains Mono', monospace" },
    outfit: { label: 'Outfit', stack: "'Outfit', system-ui, sans-serif" },
    grotesk: { label: 'Space Grotesk', stack: "'Space Grotesk', system-ui, sans-serif" },
    nunito: { label: 'Nunito', stack: "'Nunito', system-ui, sans-serif" },
    system: { label: 'System font', stack: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" }
  });

  var RADIUS_MIN = 4;
  var RADIUS_MAX = 22;
  var RADIUS_DEFAULT = 14;

  var DENSITY = Object.freeze({
    comfortable: { rowPad: '11px 14px', avatar: 38, gap: 11 },
    compact: { rowPad: '6px 12px', avatar: 30, gap: 9 }
  });

  var DOUBLE_TAP = Object.freeze(['none', 'reply', 'react', 'copy']);

  // Per-chat accents for your bubbles. Each is at least 3:1 against the dark
  // surfaces the chat sits on (checked in test/appearance.test.js).
  var ACCENTS = Object.freeze({
    default: null,
    mint: '#4FE3B0',
    sky: '#5AB8FF',
    amber: '#FFB84D',
    rose: '#FF7A9A',
    violet: '#B794FF'
  });

  var SWIPE_PX = 60;

  function fontStack(key) {
    return (Object.prototype.hasOwnProperty.call(FONTS, key) ? FONTS[key] : FONTS.mono).stack;
  }

  function radius(r) {
    var n = Number(r);
    if (!isFinite(n)) return RADIUS_DEFAULT;
    return Math.min(RADIUS_MAX, Math.max(RADIUS_MIN, Math.round(n)));
  }

  /** CSS border-radius for a bubble: the tail corner stays small. */
  function bubbleRadius(isMe, r) {
    var big = radius(r);
    var tail = Math.min(4, big);
    return isMe ? big + 'px ' + big + 'px ' + tail + 'px ' + big + 'px' : big + 'px ' + big + 'px ' + big + 'px ' + tail + 'px';
  }

  function density(d) {
    return Object.prototype.hasOwnProperty.call(DENSITY, d) ? DENSITY[d] : DENSITY.comfortable;
  }

  function doubleTapAction(a) {
    return DOUBLE_TAP.indexOf(a) === -1 ? 'none' : a;
  }

  /** The accent colour for this chat, or null for the theme's own. */
  function chatAccent(chatAccents, convoKey) {
    if (!chatAccents || typeof chatAccents !== 'object' || !Object.prototype.hasOwnProperty.call(chatAccents, convoKey)) return null;
    var name = chatAccents[convoKey];
    return Object.prototype.hasOwnProperty.call(ACCENTS, name) ? ACCENTS[name] : null;
  }

  /** New settings with this chat's accent set, or removed for 'default'. */
  function withChatAccent(settings, convoKey, name) {
    var all = Object.assign({}, settings.chatAccents || {});
    if (name === 'default' || !Object.prototype.hasOwnProperty.call(ACCENTS, name)) delete all[convoKey];
    else all[convoKey] = name;
    return Object.assign({}, settings, { chatAccents: all });
  }

  /** A horizontal swipe to the left far enough to mean "reply" (not a scroll). */
  function isReplySwipe(dx, dy) {
    return dx <= -SWIPE_PX && Math.abs(dy) < Math.abs(dx) / 2;
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.Appearance = {
    FONTS: FONTS, RADIUS_MIN: RADIUS_MIN, RADIUS_MAX: RADIUS_MAX, RADIUS_DEFAULT: RADIUS_DEFAULT,
    DENSITY: DENSITY, DOUBLE_TAP: DOUBLE_TAP, ACCENTS: ACCENTS, SWIPE_PX: SWIPE_PX,
    fontStack: fontStack, radius: radius, bubbleRadius: bubbleRadius, density: density,
    doubleTapAction: doubleTapAction, chatAccent: chatAccent, withChatAccent: withChatAccent,
    isReplySwipe: isReplySwipe
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
