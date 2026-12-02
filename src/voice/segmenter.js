/**
 * Speech segmenter for transcription (docs/ROADMAP.md E2).
 *
 * Adapted from Cicada's linux/cicada/core/segmenter.py
 * (https://github.com/wquguru/cicada, Apache-2.0): same constants and the
 * same tests, re-implemented in JavaScript. Input is 16 kHz mono 16-bit PCM
 * (Int16Array); output is speech segments, so silence, steady hums and
 * low rumble are never sent to a transcription server.
 */
(function (exports) {
  'use strict';

  var RATE = 16000;
  var FRAME = 480; // 30 ms
  var STEP = 160; // 10 ms
  var ONSET = 3;
  var PRE_ROLL = 0.15;
  var TAIL = 0.15;
  var CUT_WINDOW = 2.0;
  var HIGH_PASS = 1.0 / (1.0 + 2.0 * Math.PI * 100.0 / RATE);

  var P = {
    threshold: 0.01, pause: 0.6, maxLength: 8.0, minSpeech: 0.25, minWord: 0.2,
    steady: 2.0, dips: 2.5, short: 2.0, swell: Math.pow(10, 10 / 20), fade: Math.pow(10, 30 / 20),
    voiced: 0.15, above: 0.25
  };

  function rms(buf, from, to) {
    var n = to - from;
    if (n <= 0) return 0;
    var s = 0;
    for (var i = from; i < to; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / n) / 32768;
  }

  function pct(sorted, q) { return sorted[Math.floor(q * (sorted.length - 1))]; }

  function Segmenter(onSegment) {
    this.onSegment = onSegment || null;
    this.pending = [];
    this.current = [];
    this.levels = [];
    this.highs = [];
    this.speech = [];
    this.sounding = 0;
    this.carried = false;
    this.hx = 0;
    this.hy = 0;
    this.before = [];
    this.idle = [];
    this.idleMax = Math.floor(P.pause * RATE / FRAME);
    this.lead = null;
    this.consumed = 0;
    this.currentStart = 0;
    this.quiet = 0;
    this.loud = 0;
    this.index = 0;
  }

  Segmenter.prototype.feed = function (samples) {
    for (var i = 0; i < samples.length; i++) this.pending.push(samples[i]);
    var whole = Math.floor(this.pending.length / FRAME) * FRAME;
    for (var k = 0; k < whole; k += FRAME) this._step(this.pending.slice(k, k + FRAME));
    this.pending.splice(0, whole);
  };

  Segmenter.prototype.flush = function () {
    if (this.current.length) this._close(this.current.length - this.quiet * FRAME + Math.floor(TAIL * RATE));
  };

  Segmenter.prototype._speech = function (frame) {
    var said = false;
    var carried = this.sounding > 0;
    for (var i = 0; i < frame.length; i += STEP) {
      if (rms(frame, i, Math.min(frame.length, i + STEP)) >= P.threshold) {
        this.sounding++;
        if (this.sounding >= ONSET && !said) { said = true; this.carried = carried; }
      } else {
        this.sounding = 0;
        carried = false;
      }
    }
    return said;
  };

  Segmenter.prototype._high = function (frame) {
    var a = HIGH_PASS, x0 = this.hx, y = this.hy, total = 0;
    for (var i = 0; i < frame.length; i++) {
      var x = frame[i];
      y = a * (y + x - x0);
      x0 = x;
      total += y * y;
    }
    this.hx = x0;
    this.hy = y;
    return frame.length ? Math.sqrt(total / frame.length) / 32768 : 0;
  };

  Segmenter.prototype._step = function (frame) {
    var level = rms(frame, 0, frame.length);
    var high = this._high(frame);
    var loud = this._speech(frame);
    var now = this.consumed / RATE;
    this.consumed += frame.length;
    var preFrames = PRE_ROLL * RATE / FRAME;
    if (!this.current.length) {
      if (!loud) {
        this.idle.push(level);
        if (this.idle.length > this.idleMax) this.idle.shift();
        this.before.push([frame, level, high]);
        while (this.before.length > preFrames + 1) this.before.shift();
        return;
      }
      while (this.before.length > preFrames + (this.carried ? 1 : 0)) this.before.shift();
      this.currentStart = now - this.before.length * FRAME / RATE;
      this.lead = this.idle.length ? Math.min.apply(null, this.idle) : null;
      this.idle = [];
      for (var b = 0; b < this.before.length; b++) {
        Array.prototype.push.apply(this.current, this.before[b][0]);
        this.levels.push(this.before[b][1]);
        this.highs.push(this.before[b][2]);
        this.speech.push(false);
      }
      this.before = [];
      this.quiet = this.loud = 0;
    }
    Array.prototype.push.apply(this.current, frame);
    this.levels.push(level);
    this.highs.push(high);
    this.speech.push(loud);
    if (loud) { this.quiet = 0; this.loud++; } else { this.quiet++; }
    if (this.quiet * FRAME >= P.pause * RATE) {
      this._close(this.current.length - this.quiet * FRAME + Math.floor(TAIL * RATE));
    } else if (this.current.length >= P.maxLength * RATE) {
      var frm = Math.max(1, this.levels.length - Math.floor(CUT_WINDOW * RATE / FRAME));
      var cut = frm;
      for (var i = frm; i < this.levels.length; i++) if (this.levels[i] < this.levels[cut]) cut = i;
      this._close(cut * FRAME);
    }
  };

  Segmenter.prototype._steady = function (levels) {
    var loud = [];
    levels.forEach(function (l, i) { if (l >= P.threshold) loud.push(i); });
    if (loud.length < 2) return false;
    var body = levels.slice(loud[0], loud[loud.length - 1] + 1);
    var top = body.map(function (l) { return Math.max(l, P.threshold); }).sort(function (a, b) { return a - b; });
    if (pct(top, 0.9) >= P.steady * pct(top, 0.1)) return false;
    var low = body.map(function (l) { return Math.max(l, P.threshold / 8); }).sort(function (a, b) { return a - b; });
    return pct(low, 0.5) < P.dips * pct(low, 0.1);
  };

  Segmenter.prototype._voiced = function (levels) {
    var full = pct(levels.slice().sort(function (a, b) { return a - b; }), 0.9) / Math.SQRT2;
    var slow = 0;
    for (var i = 0; i < levels.length; i++) {
      if (levels[i] < full) continue;
      var f = this.current.slice(i * FRAME, (i + 1) * FRAME);
      var crossings = 0;
      for (var k = 1; k < f.length; k++) if ((f[k] >= 0) !== (f[k - 1] >= 0)) crossings++;
      if (crossings < P.voiced * (f.length - 1)) slow++;
    }
    return slow >= 2;
  };

  Segmenter.prototype._isolated = function (levels) {
    var loud = [];
    levels.forEach(function (l, i) { if (l >= P.threshold) loud.push(i); });
    if (!loud.length || (loud[loud.length - 1] - loud[0] + 1) * FRAME > P.short * RATE) return false;
    var quiet = P.threshold / 4;
    var after = levels.slice(loud[loud.length - 1] + 1);
    if (this.lead === null || this.lead > quiet || !after.length || Math.min.apply(null, after) > quiet) return false;
    var steps = [];
    for (var i = 0; i + STEP <= this.current.length; i += STEP) steps.push(rms(this.current, i, i + STEP));
    var rise = Math.min(quiet, Math.max.apply(null, steps) / P.fade);
    var sound = [];
    steps.forEach(function (l, j) { if (l >= rise) sound.push(j); });
    var body = steps.slice(sound[0], sound[sound.length - 1] + 1).map(function (l) { return Math.max(l, P.threshold / 8); }).sort(function (a, b) { return a - b; });
    var lowIdx = Math.max(2, Math.floor(0.05 * (body.length - 1)));
    return lowIdx < body.length && pct(body, 0.9) >= P.swell * body[lowIdx] && this._voiced(levels);
  };

  Segmenter.prototype._rumble = function (levels, highs) {
    var full = 0, above = 0;
    for (var i = 0; i < levels.length; i++) {
      if (levels[i] >= P.threshold) { full += levels[i] * levels[i]; above += highs[i] * highs[i]; }
    }
    return above < P.above * full;
  };

  Segmenter.prototype._close = function (endAt) {
    var end = Math.max(0, Math.min(endAt, this.current.length));
    var samples = this.current.slice(0, end);
    var restFrom = Math.min(this.levels.length, Math.floor(end / FRAME));
    var rest = this.current.slice(end);
    var restLevels = this.levels.slice(restFrom);
    var restHighs = this.highs.slice(restFrom);
    var restSpeech = this.speech.slice(restFrom);
    var start = this.currentStart;
    var sent = this.levels.slice(0, Math.floor(end / FRAME));
    var isSpeech;
    if (this._isolated(this.levels)) {
      var sound = sent.filter(function (l) { return l >= P.threshold / 4; }).length;
      isSpeech = sound * FRAME >= P.minWord * RATE;
    } else {
      isSpeech = this.loud * FRAME >= P.minSpeech * RATE && !this._steady(sent);
    }
    isSpeech = isSpeech && !this._rumble(sent, this.highs.slice(0, Math.floor(end / FRAME)));
    this.current = [];
    this.levels = [];
    this.highs = [];
    this.speech = [];
    this.quiet = this.loud = 0;
    if (isSpeech) {
      this.index++;
      if (this.onSegment) this.onSegment({ index: this.index, start: Math.round(start * 1000) / 1000, samples: Int16Array.from(samples) });
    }
    if (restSpeech.some(Boolean)) {
      this.currentStart = start + end / RATE;
      this.lead = null;
      this.current = rest;
      this.levels = restLevels;
      this.highs = restHighs;
      this.speech = restSpeech;
      var trailing = 0;
      for (var t = this.speech.length - 1; t >= 0 && !this.speech[t]; t--) trailing++;
      this.quiet = trailing;
      this.loud = this.speech.filter(Boolean).length;
    }
  };

  /** All speech segments in a whole recording. */
  function segmentAll(samples) {
    var out = [];
    var s = new Segmenter(function (seg) { out.push(seg); });
    s.feed(samples);
    s.flush();
    return out;
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.Segmenter = { RATE: RATE, Segmenter: Segmenter, segmentAll: segmentAll, rms: rms };
})(typeof globalThis !== 'undefined' ? globalThis : this);
