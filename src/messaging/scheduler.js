/**
 * Scheduled and delayed sending (docs/ROADMAP.md B6).
 *
 * - "Send later": a message waits until a chosen time.
 * - "Delay Sending" (setting, off by default): every message waits a random
 *   5–20 s, so the moment it arrives does not show when you were active
 *   (AyuGram schedules ~12 s ahead for the same reason).
 *
 * The queue lives in memory only: nothing about a pending message is written
 * to disk, and closing GhostLink cancels what is pending. The UI says so.
 */
(function (exports) {
  'use strict';

  var DELAY_MIN_MS = 5000;
  var DELAY_MAX_MS = 20000;
  var MAX_TIMER_MS = 2147483647; // setTimeout's ceiling (~24.8 days)
  var MAX_AHEAD_MS = 30 * 24 * 60 * 60 * 1000;

  /** Delay for one send under these settings; rand() in [0, 1). */
  function delayFor(settings, rand) {
    if (!settings || settings.sendDelay !== true) return 0;
    var r = typeof rand === 'function' ? rand() : Math.random();
    return DELAY_MIN_MS + Math.floor(r * (DELAY_MAX_MS - DELAY_MIN_MS + 1));
  }

  /**
   * @param {object} o
   * @param {() => number} o.now
   * @param {(fn: Function, ms: number) => unknown} o.setTimer
   * @param {(handle: unknown) => void} o.clearTimer
   * @param {(item: object) => void} o.onDue
   * @param {(items: object[]) => void} [o.onChange]
   */
  function createQueue(o) {
    var items = [];
    var timers = {};
    var seq = 0;
    function changed() { if (o.onChange) o.onChange(items.slice()); }
    function arm(item) {
      var wait = Math.max(0, item.dueAt - o.now());
      timers[item.id] = o.setTimer(function () {
        if (item.dueAt - o.now() > 0) { arm(item); return; } // long waits come in chunks
        fire(item.id);
      }, Math.min(wait, MAX_TIMER_MS));
    }
    function take(id) {
      var i = items.findIndex(function (x) { return x.id === id; });
      if (i === -1) return null;
      var item = items[i];
      items.splice(i, 1);
      if (timers[id] !== undefined) { o.clearTimer(timers[id]); delete timers[id]; }
      return item;
    }
    function fire(id) {
      var item = take(id);
      if (!item) return false;
      changed();
      o.onDue(item);
      return true;
    }
    return {
      /** Returns the item, or null if dueAt is not in the next 30 days. */
      add: function (item) {
        var t = o.now();
        if (typeof item.dueAt !== 'number' || item.dueAt < t || item.dueAt - t > MAX_AHEAD_MS) return null;
        var full = Object.assign({}, item, { id: 'q' + (++seq) + '-' + t });
        items.push(full);
        items.sort(function (a, b) { return a.dueAt - b.dueAt; });
        arm(full);
        changed();
        return full;
      },
      cancel: function (id) { var it = take(id); if (it) changed(); return !!it; },
      sendNow: function (id) { return fire(id); },
      list: function (convoKey) {
        return items.filter(function (x) { return convoKey === undefined || x.convoKey === convoKey; });
      }
    };
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.Scheduler = {
    DELAY_MIN_MS: DELAY_MIN_MS,
    DELAY_MAX_MS: DELAY_MAX_MS,
    MAX_AHEAD_MS: MAX_AHEAD_MS,
    delayFor: delayFor,
    createQueue: createQueue
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
