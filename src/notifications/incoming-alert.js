/**
 * What happens on this device when a message arrives: a sound, a system
 * notification, both or neither. Pure decision so the settings switches can be
 * tested to actually switch something (docs/ROADMAP.md A1b).
 *
 * The notification itself is NotificationManager.notifyMessage, which shows
 * "New encrypted message" — never the sender's name or any of the text, since
 * system notifications are kept by the OS and shown on the lock screen.
 */
(function (exports) {
  'use strict';

  /**
   * @param {object} s
   * @param {{notifications?: boolean, sounds?: boolean}} s.settings
   * @param {boolean} s.permissionGranted  Notification.permission === 'granted'
   * @param {boolean} s.documentHidden
   * @param {boolean} s.isActiveConvo      the message is for the open chat
   * @returns {{sound: boolean, notify: boolean}}
   */
  function decideIncomingAlert(s) {
    var settings = s.settings || {};
    // Someone reading the open chat already sees the message arrive.
    var unseen = s.documentHidden === true || s.isActiveConvo !== true;
    return {
      sound: settings.sounds === true && unseen,
      notify: settings.notifications === true && s.permissionGranted === true && s.documentHidden === true
    };
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.IncomingAlert = { decideIncomingAlert: decideIncomingAlert };
})(typeof globalThis !== 'undefined' ? globalThis : this);
