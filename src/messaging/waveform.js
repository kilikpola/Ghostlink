/**
 * Voice-note waveform (docs/ROADMAP.md E1). The recorder keeps 20 amplitude
 * samples a second (up to 12000 for ten minutes); drawing one bar per sample
 * made a minute-long note 1200 bars wide. This reduces any recording to a
 * fixed number of bars, scaled to its own loudest moment, so short and long
 * notes look alike in the bubble.
 */
(function (exports) {
  'use strict';

  var BARS = 40;
  var FLOOR = 0.08;

  /**
   * @param {number[]} samples  amplitudes in [0, 1]
   * @param {number} [n]        bars wanted
   * @returns {number[]}        n heights in [FLOOR, 1]
   */
  function bars(samples, n) {
    n = n || BARS;
    var src = Array.isArray(samples) ? samples.filter(function (x) { return typeof x === 'number' && isFinite(x); }) : [];
    if (!src.length) {
      // No recording data (an older sender): flat, not random.
      var flat = [];
      for (var k = 0; k < n; k++) flat.push(0.3);
      return flat;
    }
    var out = [];
    for (var i = 0; i < n; i++) {
      var from = Math.floor(i * src.length / n);
      var to = Math.max(from + 1, Math.floor((i + 1) * src.length / n));
      var peak = 0;
      for (var j = from; j < to && j < src.length; j++) peak = Math.max(peak, Math.min(1, Math.max(0, src[j])));
      out.push(peak);
    }
    var top = Math.max.apply(null, out);
    return out.map(function (v) { return top > 0 ? Math.max(FLOOR, v / top) : FLOOR; });
  }

  /** How many of n bars count as played at progress p in [0, 1]. */
  function playedBars(n, p) {
    if (!(p > 0)) return 0;
    return Math.min(n, Math.ceil(Math.min(1, p) * n));
  }

  var SPEEDS = [1, 1.5, 2];
  function nextSpeed(s) {
    var i = SPEEDS.indexOf(s);
    return SPEEDS[(i + 1) % SPEEDS.length];
  }

  function clock(seconds) {
    var s = Math.max(0, Math.round(seconds || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.Waveform = { BARS: BARS, SPEEDS: SPEEDS, bars: bars, playedBars: playedBars, nextSpeed: nextSpeed, clock: clock };
})(typeof globalThis !== 'undefined' ? globalThis : this);
