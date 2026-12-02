/**
 * Settings pages, after AyuGram / exteraGram (BasePreferencesActivity,
 * MainPreferencesActivity, AyuMainPreferencesActivity; see
 * docs/research/messenger-teardown.md). There, the main screen is a header
 * card, a "Categories" list of icon rows and a links list; each category is
 * its own page pushed on a stack, built from a declared list of rows, and
 * every row is searchable.
 *
 * Here: the same main page (header card, search, category rows in groups)
 * and one page per category. This file is the one list of pages; index.html
 * draws the rows from it and shows each settings block on its page.
 * `terms` are words that appear on that page (test/settings-nav.test.mjs
 * checks they are really in the app), so search finds what is on screen.
 */
(function (exports) {
  'use strict';

  var GROUPS = ['Account', 'Privacy & chats', 'Look', 'Network', 'Data'];
  var MAX_RESULTS = 8;

  var PAGES = [
    { id: 'identity', group: 'Account', title: 'Identity', icon: 'ghost', hint: 'Name, fingerprint, public key',
      terms: ['Identity'] },
    { id: 'security', group: 'Account', title: 'Security', icon: 'shield', hint: 'What protects your messages',
      terms: ['Encryption', 'Connection', 'Key Exchange', 'Hash Algorithm'] },
    { id: 'license', group: 'Account', title: 'GhostLink Pro', icon: 'key', hint: 'Licence key and tier',
      terms: ['GhostLink Pro', 'Buy License Key', 'Copy Device ID', 'Deactivate License', 'Tier'] },
    { id: 'privacy', group: 'Privacy & chats', title: 'Privacy', icon: 'eyeOff', hint: 'Ghost Mode, Streamer Mode, receipts, sending',
      terms: ['Ghost Mode', 'Streamer Mode', 'Send Typing Indicator', 'Send Read Receipts', 'Read on Interact', 'Delay Sending', 'Sounds', 'Confirm Voice Messages', 'Confirm Files'] },
    { id: 'lock', group: 'Privacy & chats', title: 'App Lock', icon: 'lock', hint: 'PIN, pattern, face or fingerprint',
      terms: ['App Lock', 'Set a PIN', 'Set a pattern', 'Unlock with face or fingerprint', 'Touch ID', 'Auto-lock', 'Lock now'] },
    { id: 'notifications', group: 'Privacy & chats', title: 'Notifications', icon: 'alarm', hint: 'Message alerts',
      terms: ['Notifications', 'Message Notifications'] },
    { id: 'filters', group: 'Privacy & chats', title: 'Message Filters', icon: 'search', hint: 'Hide messages that match, on this device',
      terms: ['Message Filters', 'New filter', 'Add Filter', 'Copy All as JSON', 'Replace My Filters'] },
    { id: 'history', group: 'Privacy & chats', title: 'Chat History', icon: 'timer', hint: 'How long messages are kept',
      terms: ['Chat History', 'Clean up old messages now', '30 days', '1 year', 'Forever'] },
    { id: 'files', group: 'Privacy & chats', title: 'Received Files', icon: 'file', hint: 'Space kept for files you receive',
      terms: ['Received Files', 'Keep up to'] },
    { id: 'transcription', group: 'Privacy & chats', title: 'Transcription', icon: 'mic', hint: 'Voice messages to text, on this computer',
      terms: ['Transcription', 'Server address', 'Server type', 'Whisper-style', 'Audio chat model'] },
    { id: 'appearance', group: 'Look', title: 'Appearance', icon: 'moon', hint: 'Font, text size, bubbles, app icon',
      terms: ['Appearance', 'Font', 'Font Size', 'Bubble corners', 'Chat list', 'Double-click a message', 'Swipe left on a message to reply', 'App icon'] },
    { id: 'network', group: 'Network', title: 'Network', icon: 'globe', hint: 'NAT traversal, signaling relay',
      terms: ['NAT Traversal', 'TURN relay server', 'Signaling Relay', 'Relay Server URL'] },
    { id: 'data', group: 'Data', title: 'Backup & Data', icon: 'export', hint: 'Backups, tools, wipe',
      terms: ['Backup', 'Export Backup', 'Open Backup', 'Also restore preferences', 'Tools', 'Scan QR', 'Export Data', 'Backup ID', 'Wipe All', 'Delete Account'] },
  ];

  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }

  /**
   * Settings matching `query`: [{ page, label }], best first. A page title
   * beats a hint, a hint beats a word on the page; earlier matches in a
   * label beat later ones. Plain substring matching: no regex from input.
   */
  function search(query) {
    var q = norm(query);
    if (!q) return [];
    var hits = [];
    PAGES.forEach(function (p, pi) {
      var cands = [[p.title, 0]].concat([[p.hint, 1]], p.terms.map(function (t) { return [t, 2]; }));
      var best = null;
      cands.forEach(function (c) {
        var at = norm(c[0]).indexOf(q);
        if (at === -1) return;
        var score = c[1] * 1000 + (at === 0 ? 0 : 100) + at;
        if (!best || score < best.score) best = { page: p.id, label: c[0], score: score, order: pi };
      });
      if (best) hits.push(best);
    });
    hits.sort(function (a, b) { return a.score - b.score || a.order - b.order; });
    return hits.slice(0, MAX_RESULTS).map(function (h) { return { page: h.page, label: h.label }; });
  }

  function page(id) {
    for (var i = 0; i < PAGES.length; i++) if (PAGES[i].id === id) return PAGES[i];
    return null;
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.SettingsNav = { GROUPS: GROUPS, PAGES: PAGES, MAX_RESULTS: MAX_RESULTS, search: search, page: page };
})(typeof globalThis !== 'undefined' ? globalThis : this);
