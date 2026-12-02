/**
 * Inline calculator (docs/ROADMAP.md B9, after exteraGram's inline results).
 * Type "12*3=" and the composer offers "36"; Tab inserts it.
 *
 * A small recursive-descent parser — never eval. Supports + - * / ^ ( ),
 * × ÷, decimals, "k" for thousand (2.5k), and percentages: "200+10%" is 220
 * (a percentage after + or − is taken from the number on its left), "15%"
 * alone is 0.15.
 */
(function (exports) {
  'use strict';

  var MAX_LEN = 120;

  function tokenize(src) {
    var s = src.replace(/×/g, '*').replace(/÷/g, '/').replace(/\s+/g, '');
    var out = [];
    var i = 0;
    while (i < s.length) {
      var c = s[i];
      var num = /^(\d+(\.\d+)?|\.\d+)/.exec(s.slice(i));
      if (num) {
        var v = parseFloat(num[0]);
        i += num[0].length;
        if (s[i] === 'k' || s[i] === 'K') { v *= 1000; i++; }
        out.push({ t: 'n', v: v });
        continue;
      }
      if ('+-*/^()%'.indexOf(c) !== -1) { out.push({ t: c }); i++; continue; }
      return null;
    }
    return out;
  }

  function evaluate(src) {
    if (typeof src !== 'string' || src.length > MAX_LEN) return null;
    var toks = tokenize(src);
    if (!toks || !toks.length) return null;
    var p = 0;
    function peek() { return toks[p]; }
    function eat(t) { if (toks[p] && toks[p].t === t) { p++; return true; } return false; }

    function expr() {
      var left = term();
      for (;;) {
        var op = peek();
        if (!op || (op.t !== '+' && op.t !== '-')) return left;
        p++;
        var right = term(true);
        var val = right.pct ? left.v * right.v / 100 : right.v;
        left = { v: op.t === '+' ? left.v + val : left.v - val };
      }
    }
    function term(afterAdd) {
      var left = factor(afterAdd);
      for (;;) {
        var op = peek();
        if (!op || (op.t !== '*' && op.t !== '/')) return left;
        p++;
        var right = factor(false);
        var r = right.pct ? right.v / 100 : right.v;
        var l = left.pct ? left.v / 100 : left.v;
        left = { v: op.t === '*' ? l * r : l / r };
      }
    }
    function factor(afterAdd) {
      var base = unary(afterAdd);
      if (eat('^')) {
        var e = factor(false);
        return { v: Math.pow(base.pct ? base.v / 100 : base.v, e.pct ? e.v / 100 : e.v) };
      }
      return base;
    }
    function unary(afterAdd) {
      if (eat('-')) { var u = unary(afterAdd); return { v: -u.v, pct: u.pct }; }
      if (eat('+')) return unary(afterAdd);
      return primary(afterAdd);
    }
    function primary(afterAdd) {
      var tok = peek();
      var node;
      if (tok && tok.t === 'n') { p++; node = { v: tok.v }; }
      else if (eat('(')) { node = expr(); if (!eat(')')) throw new Error('unclosed'); node = { v: node.v }; }
      else throw new Error('expected a number');
      if (eat('%')) return afterAdd ? { v: node.v, pct: true } : { v: node.v / 100 };
      return node;
    }
    try {
      var r = expr();
      if (p !== toks.length) return null;
      var v = r.pct ? r.v / 100 : r.v;
      return Number.isFinite(v) ? v : null;
    } catch (e) {
      return null;
    }
  }

  function format(v) {
    if (Object.is(v, -0)) v = 0;
    var s = Math.abs(v) >= 1e15 || (Math.abs(v) < 1e-6 && v !== 0) ? v.toExponential(6) : String(parseFloat(v.toPrecision(12)));
    return s.replace(/(\.\d*?)0+(e|$)/, '$1$2').replace(/\.(e|$)/, '$1');
  }

  /**
   * The result to offer for a draft ending in "=", or null. Only the
   * arithmetic just before "=" is read, so "total is 12*3=" offers 36.
   */
  function suggest(draft) {
    if (typeof draft !== 'string' || !/=$/.test(draft)) return null;
    var m = /[0-9.\s+\-*/×÷^%()kK]+$/.exec(draft.slice(0, -1));
    if (!m) return null;
    var expr = m[0].trim().replace(/^[kK]+/, '');
    if (!/\d/.test(expr) || !/\d\s*[kK]?\s*[+\-*/×÷^%]|[)%]\s*[+\-*/×÷^]/.test(expr)) return null;
    var v = evaluate(expr);
    return v === null ? null : format(v);
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.InlineCalc = { evaluate: evaluate, suggest: suggest, format: format };
})(typeof globalThis !== 'undefined' ? globalThis : this);
