/**
 * Readable chat export (docs/ROADMAP.md C2): one conversation as a standalone
 * HTML page that opens offline in any browser.
 *
 * - Every piece of text is escaped, and the page carries a Content Security
 *   Policy with no script source, so nothing in a message can run.
 * - Edited messages show every version; self-destructed ones say so.
 * - The page states that it is not encrypted.
 */
(function (exports) {
  'use strict';

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function fmtBytes(n) {
    if (!(n >= 0)) return '';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }

  var CSS = [
    ':root{color-scheme:light dark;--bg:#fafbfc;--fg:#0b0f17;--muted:#4b5563;--me:#d1fae5;--them:#eef1f5;--line:#dde3ea}',
    '@media (prefers-color-scheme:dark){:root{--bg:#0b0f17;--fg:#e8edf4;--muted:#8b95a5;--me:#123b2f;--them:#1f2733;--line:#2b3543}}',
    'body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}',
    'main{max-width:720px;margin:0 auto;padding:24px 16px}',
    'header{border-bottom:1px solid var(--line);padding-bottom:12px;margin-bottom:16px}',
    'h1{font-size:20px;margin:0 0 4px}.sub,.meta,footer{color:var(--muted);font-size:13px}',
    'ol{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}',
    'li{max-width:85%;padding:8px 12px;border-radius:12px;background:var(--them)}li.me{align-self:flex-end;background:var(--me)}',
    '.text{white-space:pre-wrap;overflow-wrap:anywhere}.who{font-weight:600;font-size:13px}',
    'details{margin-top:4px;font-size:13px}footer{margin-top:24px;border-top:1px solid var(--line);padding-top:12px}'
  ].join('\n');

  /**
   * @param {object} o
   * @param {string} o.title            chat name
   * @param {string} [o.myName]
   * @param {object[]} o.blocks          collapsed blocks (edits folded, as drawn in the app)
   * @param {number} [o.exportedAt]
   * @param {(ts:number)=>string} [o.formatTime]
   * @param {string} [o.note]           e.g. "Only the last 500 messages"
   */
  function toHtml(o) {
    var fmt = o.formatTime || function (ts) { return new Date(ts).toLocaleString(); };
    var blocks = (o.blocks || []).filter(Boolean);
    var items = blocks.map(function (b) {
      var mine = b.isReceived !== true && (o.myName === undefined || b.sender === o.myName);
      var body;
      if (b.destroyed) body = '<p class="text"><em>Self-destructed</em></p>';
      else if (b.type === 'file') body = '<p class="text">File: ' + esc(b.content) + (b.meta && b.meta.fileSize ? ' (' + esc(fmtBytes(b.meta.fileSize)) + ')' : '') + '</p>';
      else if (b.type === 'image' || b.type === 'gif') body = '<p class="text">' + (b.type === 'gif' ? 'GIF: ' : 'Image: ') + esc((b.meta && b.meta.fileName) || b.content) + ' (not included in this export)</p>';
      else if (b.type === 'sticker') body = '<p class="text"><em>Sticker</em></p>';
      else body = '<p class="text">' + esc(b.content) + '</p>';
      var meta = [typeof b.ts === 'number' ? esc(fmt(b.ts)) : '', b.editedAt ? 'edited' : '', b.imported ? 'from a backup' : '']
        .filter(Boolean).join(' · ');
      var history = '';
      if (Array.isArray(b.versions) && b.versions.length > 1) {
        history = '<details><summary>Edit history (' + b.versions.length + ' versions)</summary><ol>' +
          b.versions.map(function (v, i) {
            return '<li><span class="meta">' + (i === 0 ? 'Original' : 'Edit ' + i) + (typeof v.ts === 'number' ? ' · ' + esc(fmt(v.ts)) : '') + '</span><p class="text">' + esc(v.content) + '</p></li>';
          }).join('') + '</ol></details>';
      }
      return '<li class="' + (mine ? 'me' : 'them') + '"><div class="who">' + esc(mine ? 'You' : b.sender || 'Them') + '</div>' + body +
        (meta ? '<div class="meta">' + meta + '</div>' : '') + history + '</li>';
    }).join('\n');
    var exportedAt = typeof o.exportedAt === 'number' ? o.exportedAt : Date.now();
    return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">' +
      '<title>' + esc('GhostLink chat with ' + o.title) + '</title><style>' + CSS + '</style></head><body><main>' +
      '<header><h1>' + esc(o.title) + '</h1><div class="sub">' + blocks.length + ' messages · exported ' + esc(fmt(exportedAt)) +
      (o.note ? ' · ' + esc(o.note) : '') + '</div></header>\n<ol>\n' + items + '\n</ol>' +
      '<footer>Exported from GhostLink. This file is not encrypted: anyone who can open it can read it. Keep it somewhere safe, or delete it when you are done.</footer>' +
      '</main></body></html>\n';
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.ChatExport = { toHtml: toHtml, esc: esc };
})(typeof globalThis !== 'undefined' ? globalThis : this);
