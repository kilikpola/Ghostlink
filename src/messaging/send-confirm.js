/**
 * Send confirmations (docs/ROADMAP.md B1, after AyuGram's "Send
 * Confirmations"). A voice note goes out the moment recording stops and a
 * chosen or dropped file starts transferring at once; with the matching switch
 * on, the app asks first. Off by default.
 *
 * The question is a native <dialog> opened with showModal(); its form buttons
 * set returnValue. Only an explicit "send" sends: Esc, the back gesture and
 * Cancel all leave returnValue other than "send".
 */
(function (exports) {
  'use strict';

  var DEFAULTS = Object.freeze({ confirmVoice: false, confirmFiles: false });
  var SETTING = Object.freeze({ voice: 'confirmVoice', file: 'confirmFiles' });

  function needsConfirm(kind, settings) {
    var key = Object.prototype.hasOwnProperty.call(SETTING, kind) ? SETTING[kind] : null;
    return !!key && !!settings && settings[key] === true;
  }

  function fmtBytes(n) {
    if (!(n >= 0)) return '';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10 * 1024 ? 1 : 0) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }

  /** Title and detail line for the dialog. */
  function describe(pending) {
    var to = pending.peerName ? ' to ' + pending.peerName : '';
    if (pending.kind === 'voice') {
      return { title: 'Send voice message?', detail: pending.duration + ' s' + to };
    }
    var files = pending.files || [];
    if (files.length === 1) {
      return { title: 'Send file?', detail: files[0].name + ' · ' + fmtBytes(files[0].size) + to };
    }
    var total = files.reduce(function (sum, f) { return sum + (f.size || 0); }, 0);
    return { title: 'Send ' + files.length + ' files?', detail: fmtBytes(total) + ' in total' + to };
  }

  /** The dialog's returnValue -> send or not. */
  function resolve(returnValue) {
    return returnValue === 'send';
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.SendConfirm = {
    DEFAULTS: DEFAULTS,
    needsConfirm: needsConfirm,
    describe: describe,
    resolve: resolve
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
