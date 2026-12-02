/**
 * Message Shot (docs/ROADMAP.md B8, after AyuGram's Message Shot): draw a few
 * messages as an image to share. Redacted by default: names become "You" /
 * "Them" and times are left out unless chosen. Only message text is ever
 * drawn — never hashes, keys, addresses or fingerprints — because prepare()
 * reads nothing else from a block.
 */
(function (exports) {
  'use strict';

  var PAD = 24;
  var BUBBLE_PAD_X = 14;
  var BUBBLE_PAD_Y = 10;
  var LINE = 20;
  var GAP = 10;
  var NAME_H = 16;
  var MAX_BUBBLE = 0.72;

  /**
   * @param {object[]} blocks  chat blocks, oldest first
   * @param {{ myName?: string, showNames?: boolean, showTimes?: boolean, formatTime?: (ts:number)=>string }} o
   */
  function prepare(blocks, o) {
    o = o || {};
    var fmt = o.formatTime || function (ts) { return new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); };
    return (blocks || []).filter(function (b) { return b && !b.destroyed; }).map(function (b) {
      var mine = b.isReceived !== true && (o.myName === undefined || b.sender === o.myName);
      var text = b.type === 'file' ? '[File]' : b.type === 'image' ? '[Image]' : b.type === 'gif' ? '[GIF]' : b.type === 'sticker' ? '[Sticker]' : String(b.content || '');
      return {
        mine: mine,
        name: o.showNames === true ? String(b.sender || '') : (mine ? 'You' : 'Them'),
        text: text,
        time: o.showTimes === true && typeof b.ts === 'number' ? fmt(b.ts) : null,
        edited: !!b.editedAt
      };
    });
  }

  /** Word-wrap to maxWidth; words longer than a line are broken. */
  function wrap(text, maxWidth, measure) {
    var out = [];
    String(text).split('\n').forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean);
      if (!words.length) { out.push(''); return; }
      var line = '';
      words.forEach(function (w) {
        while (measure(w) > maxWidth) {
          if (line) { out.push(line); line = ''; }
          var n = w.length;
          while (n > 1 && measure(w.slice(0, n)) > maxWidth) n--;
          out.push(w.slice(0, n));
          w = w.slice(n);
        }
        if (!w) return;
        var trial = line ? line + ' ' + w : w;
        if (measure(trial) <= maxWidth) line = trial;
        else { out.push(line); line = w; }
      });
      if (line) out.push(line);
    });
    return out;
  }

  /** Positions for every bubble and line of text; draw() only replays them. */
  function layout(items, width, measure) {
    var maxText = Math.floor((width - PAD * 2) * MAX_BUBBLE) - BUBBLE_PAD_X * 2;
    var y = PAD;
    var ops = [];
    items.forEach(function (it) {
      var lines = wrap(it.text, maxText, measure);
      var meta = [it.time, it.edited ? 'edited' : null].filter(Boolean).join(' · ');
      var textW = Math.max.apply(null, lines.map(measure).concat([meta ? measure(meta) : 0, 40]));
      var w = Math.min(textW, maxText) + BUBBLE_PAD_X * 2;
      var h = lines.length * LINE + BUBBLE_PAD_Y * 2 + (meta ? LINE - 4 : 0);
      var x = it.mine ? width - PAD - w : PAD;
      ops.push({ kind: 'name', x: it.mine ? width - PAD : PAD, y: y, text: it.name, align: it.mine ? 'right' : 'left' });
      y += NAME_H;
      ops.push({ kind: 'bubble', x: x, y: y, w: w, h: h, mine: it.mine });
      lines.forEach(function (ln, i) { ops.push({ kind: 'text', x: x + BUBBLE_PAD_X, y: y + BUBBLE_PAD_Y + i * LINE, text: ln, mine: it.mine }); });
      if (meta) ops.push({ kind: 'meta', x: x + w - BUBBLE_PAD_X, y: y + BUBBLE_PAD_Y + lines.length * LINE, text: meta, mine: it.mine });
      y += h + GAP;
    });
    return { width: width, height: y - GAP + PAD, ops: ops };
  }

  /** Replay a layout on a 2D context. theme: { bg, mine, theirs, text, mineText, muted, font } */
  function draw(ctx, lay, theme) {
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, lay.width, lay.height);
    ctx.textBaseline = 'top';
    lay.ops.forEach(function (op) {
      if (op.kind === 'bubble') {
        ctx.fillStyle = op.mine ? theme.mine : theme.theirs;
        if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(op.x, op.y, op.w, op.h, 14); ctx.fill(); }
        else ctx.fillRect(op.x, op.y, op.w, op.h);
        return;
      }
      ctx.textAlign = op.kind === 'name' ? op.align : op.kind === 'meta' ? 'right' : 'left';
      ctx.font = (op.kind === 'text' ? '15px ' : '12px ') + theme.font;
      // Text and the edited/time line inside your bubble use its dark text
      // colour; grey on the accent bubble is about 2:1.
      ctx.fillStyle = op.kind === 'name' ? theme.muted : op.mine ? theme.mineText : op.kind === 'text' ? theme.text : theme.muted;
      ctx.fillText(op.text, op.x, op.y);
    });
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.MessageShot = { prepare: prepare, wrap: wrap, layout: layout, draw: draw };
})(typeof globalThis !== 'undefined' ? globalThis : this);
