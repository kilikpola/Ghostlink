/**
 * Message filters (docs/ROADMAP.md B3, after AyuGram's regex filters). Hides
 * messages whose text matches a keyword or regular expression — on this device
 * only, at display time. Nothing is deleted, filtered messages raise no
 * notification, and the chat says how many are hidden.
 *
 * A filter: { id, pattern, regex, caseInsensitive, reversed, enabled, scope }
 *   regex            pattern is a regular expression, else a plain keyword
 *   caseInsensitive  ignore case
 *   reversed         hide messages that do NOT match (AyuGram "Reversed")
 *   scope            'all' or one conversation key
 *
 * Patterns are written by the user but run on text other people send, so a
 * pattern is capped at 200 characters and only the first 4000 characters of a
 * message are tested.
 */
(function (exports) {
  'use strict';

  var MAX_PATTERN = 200;
  var MAX_TEXT = 4000;
  var EXPORT_VERSION = 1;

  function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /** RegExp for a filter, or { error } when it cannot be used. */
  function compile(f) {
    if (!f || typeof f.pattern !== 'string' || f.pattern === '') return { error: 'Empty pattern' };
    if (f.pattern.length > MAX_PATTERN) return { error: 'Pattern is longer than ' + MAX_PATTERN + ' characters' };
    try {
      return { re: new RegExp(f.regex === true ? f.pattern : escapeRegex(f.pattern), f.caseInsensitive === true ? 'iu' : 'u') };
    } catch (e) {
      return { error: 'Not a valid regular expression' };
    }
  }

  function applies(f, convoKey) {
    return f.enabled !== false && (f.scope === 'all' || f.scope === undefined || f.scope === convoKey);
  }

  /** True if any applicable filter hides this text. */
  function hidesText(text, filters, convoKey) {
    if (typeof text !== 'string' || !Array.isArray(filters)) return false;
    var sample = text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) : text;
    for (var i = 0; i < filters.length; i++) {
      var f = filters[i];
      if (!f || !applies(f, convoKey)) continue;
      var c = compile(f);
      if (!c.re) continue;
      var hit = c.re.test(sample);
      if (f.reversed === true ? !hit : hit) return true;
    }
    return false;
  }

  /** Text messages from others only; your own are never hidden. */
  function hidesBlock(block, filters, convoKey, myName) {
    if (!block || block.sender === myName || block.destroyed) return false;
    if (block.type && block.type !== 'text') return false;
    return hidesText(block.content, filters, convoKey);
  }

  function partition(blocks, filters, convoKey, myName) {
    var shown = [];
    var hidden = 0;
    for (var i = 0; i < blocks.length; i++) {
      if (hidesBlock(blocks[i], filters, convoKey, myName)) hidden++;
      else shown.push(blocks[i]);
    }
    return { shown: shown, hidden: hidden };
  }

  function clean(f) {
    return {
      id: String(f.id),
      pattern: String(f.pattern),
      regex: f.regex === true,
      caseInsensitive: f.caseInsensitive === true,
      reversed: f.reversed === true,
      enabled: f.enabled !== false,
      scope: typeof f.scope === 'string' && f.scope ? f.scope : 'all'
    };
  }

  function exportFilters(filters) {
    return JSON.stringify({ ghostlinkFilters: EXPORT_VERSION, filters: (filters || []).map(clean) }, null, 2);
  }

  /** { filters, errors[] } — invalid entries are reported and left out. */
  function importFilters(json) {
    var data;
    try { data = JSON.parse(json); } catch (e) { return { filters: [], errors: ['Not valid JSON'] }; }
    if (!data || data.ghostlinkFilters !== EXPORT_VERSION || !Array.isArray(data.filters)) {
      return { filters: [], errors: ['Not a GhostLink filter export'] };
    }
    var out = [];
    var errors = [];
    var seen = {};
    data.filters.forEach(function (raw, i) {
      if (!raw || typeof raw !== 'object' || raw.id === undefined || typeof raw.pattern !== 'string') {
        errors.push('Entry ' + (i + 1) + ': missing id or pattern');
        return;
      }
      var f = clean(raw);
      var c = compile(f);
      if (c.error) { errors.push('Entry ' + (i + 1) + ': ' + c.error); return; }
      if (seen[f.id]) { errors.push('Entry ' + (i + 1) + ': duplicate id'); return; }
      seen[f.id] = true;
      out.push(f);
    });
    return { filters: out, errors: errors };
  }

  /** What replacing `current` with `next` would change, by id. */
  function diff(current, next) {
    var byId = {};
    (current || []).forEach(function (f) { byId[f.id] = clean(f); });
    var added = 0, updated = 0, kept = {};
    (next || []).forEach(function (f) {
      var old = byId[f.id];
      if (!old) added++;
      else if (JSON.stringify(old) !== JSON.stringify(clean(f))) updated++;
      kept[f.id] = true;
    });
    var removed = Object.keys(byId).filter(function (id) { return !kept[id]; }).length;
    return { added: added, removed: removed, updated: updated };
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.Filters = {
    MAX_PATTERN: MAX_PATTERN,
    MAX_TEXT: MAX_TEXT,
    compile: compile,
    hidesText: hidesText,
    hidesBlock: hidesBlock,
    partition: partition,
    exportFilters: exportFilters,
    importFilters: importFilters,
    diff: diff
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
