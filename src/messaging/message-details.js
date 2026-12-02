/**
 * Message Details (docs/ROADMAP.md B2, after AyuGram's Message Details).
 * Turns one chain block into the rows of the details sheet. Only facts this
 * device recorded are shown; a row with nothing behind it is left out, and a
 * message from before a fact was recorded says so instead of guessing.
 *
 * Facts recorded elsewhere in index.html:
 *   - sentVia: 'direct' | 'mesh' | 'mailbox' (sendMessage), mailboxHost
 *   - arrival: 'direct' | 'mesh' | 'mailbox' (conn.on('message'))
 *   - deliveryState / sendFailed / sendFailedReason
 */
(function (exports) {
  'use strict';

  var ROUTE_TEXT = Object.freeze({
    direct: 'Direct connection (WebRTC data channel)',
    mesh: 'Ghost Mesh, through your local bridge',
    mailbox: 'Mailbox: held for the recipient while they were offline'
  });
  var ARRIVAL_TEXT = Object.freeze({
    direct: 'Direct connection (WebRTC data channel)',
    mesh: 'Ghost Mesh, through your local bridge',
    mailbox: 'From a mailbox: sent while you were offline'
  });
  var NOT_RECORDED = 'Not recorded (older message)';

  function utf8Bytes(str) {
    var n = 0;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; }
      else n += 3;
    }
    return n;
  }

  function fmtBytes(n) {
    if (n < 1024) return n + (n === 1 ? ' byte' : ' bytes');
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function defaultFormatTime(ts) {
    return new Date(ts).toLocaleString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
    });
  }

  /**
   * @param {object} block  a chain block as held in the messages state
   * @param {object} [ctx]
   * @param {string} [ctx.myName]           to tell sent from received
   * @param {(ts:number)=>string} [ctx.formatTime]
   * @param {(state:string)=>string|undefined} [ctx.describeDelivery]  the app's
   *        own wording for a mailbox delivery state (index.html SF_STATE_TITLES),
   *        so this sheet never words a state differently from the message list
   * @returns {{label:string, value:string, mono?:boolean}[]}
   */
  function messageDetails(block, ctx) {
    ctx = ctx || {};
    var fmt = ctx.formatTime || defaultFormatTime;
    var received = block.isReceived === true || (ctx.myName != null && block.sender !== ctx.myName);
    var rows = [];
    var isFile = block.type === 'file';
    var meta = block.meta || {};

    rows.push({ label: received ? 'Received' : 'Sent', value: typeof block.ts === 'number' ? fmt(block.ts) : NOT_RECORDED });
    if (block.sender) rows.push({ label: 'From', value: String(block.sender) });

    if (received) {
      rows.push({ label: 'Arrived by', value: ARRIVAL_TEXT[block.arrival] || NOT_RECORDED });
    } else {
      rows.push({ label: 'Sent by', value: ROUTE_TEXT[block.sentVia] || (block.sendFailed ? 'Not sent' : NOT_RECORDED) });
      if (block.sentVia === 'mailbox') {
        rows.push({ label: 'Mailbox host', value: block.mailboxHost ? String(block.mailboxHost) : 'Not known yet', mono: !!block.mailboxHost });
      }
      if (typeof block.readAt === 'number') {
        rows.push({ label: 'Read', value: fmt(block.readAt) + ' (when their receipt arrived)' });
      }
      if (block.sendFailed) {
        rows.push({ label: 'Delivery', value: block.sendFailedReason || 'Not sent' });
      } else if (block.deliveryState && ctx.describeDelivery) {
        var said = ctx.describeDelivery(block.deliveryState);
        if (said) rows.push({ label: 'Delivery', value: said });
      }
    }

    rows.push({
      label: 'Sealed with',
      value: isFile
        ? 'AES-256-GCM per chunk; the file key is sealed to the recipient'
        : 'ECDH P-256 (one-time key) + AES-256-GCM, to the recipient’s key'
    });

    if (isFile) {
      if (typeof meta.fileSize === 'number') rows.push({ label: 'Size', value: fmtBytes(meta.fileSize) });
      if (typeof meta.hash === 'string' && meta.hash) rows.push({ label: 'File SHA-256', value: meta.hash, mono: true });
    } else if ((block.type === 'image' || block.type === 'gif' || block.type === 'sticker') && typeof meta.fileSize === 'number') {
      rows.push({ label: 'Size', value: fmtBytes(meta.fileSize) });
    } else if (typeof block.content === 'string') {
      rows.push({ label: 'Size', value: fmtBytes(utf8Bytes(block.content)) });
    }

    if (typeof meta.selfDestruct === 'number' && meta.selfDestruct > 0) {
      rows.push({ label: 'Self-destruct', value: meta.selfDestruct + ' s after sending' });
    }
    // B5: every version, oldest first, as both sides see it.
    if (Array.isArray(block.versions) && block.versions.length > 1) {
      block.versions.forEach(function (v, i) {
        rows.push({ label: i === 0 ? 'Original' : 'Edit ' + i, value: (typeof v.ts === 'number' ? fmt(v.ts) + ' \u2014 ' : '') + String(v.content || '') });
      });
    }
    if (block.imported === true) rows.push({ label: 'Source', value: 'Imported from a backup' });
    if (received && typeof block.remoteHash === 'string' && block.remoteHash) {
      rows.push({ label: 'Sender’s block hash', value: block.remoteHash, mono: true });
    }
    return rows;
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.MessageDetails = { messageDetails: messageDetails, utf8Bytes: utf8Bytes };
})(typeof globalThis !== 'undefined' ? globalThis : this);
