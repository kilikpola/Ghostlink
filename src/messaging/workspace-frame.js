/**
 * Workspace chat frames (docs/ROADMAP.md A8b).
 *
 * v1 (older builds): { type, workspaceId, sender, senderId, encrypted, msgType, meta }
 *   only the text is encrypted; the sender's name and fingerprint and `meta`
 *   (reply-to with a 60-character preview of the quoted message, self-destruct)
 *   travel in the clear for the bridge and relays to read.
 * v2: { type, v: 2, workspaceId, encrypted }
 *   `encrypted` holds { content, msgType, meta, sender } under the workspace
 *   key. The receiver attributes the message to the transport-authenticated
 *   fingerprint, never to a claim in the frame.
 *
 * A sender uses v2 only for a member whose build announced it (key-announce
 * `seal: 2`, which ships with v2 support); older members still get v1.
 */
(function (exports) {
  'use strict';

  /**
   * @param {object} m  { v, workspaceId, content, msgType, meta, sender, senderId }
   * @param {(text: string) => Promise<object>} encrypt  workspace-key encryption
   */
  async function build(m, encrypt) {
    if (m.v === 2) {
      return {
        type: 'workspace-chat', v: 2, workspaceId: m.workspaceId,
        encrypted: await encrypt(JSON.stringify({ content: m.content, msgType: m.msgType, meta: m.meta || {}, sender: m.sender }))
      };
    }
    return {
      type: 'workspace-chat', workspaceId: m.workspaceId, sender: m.sender, senderId: m.senderId,
      encrypted: await encrypt(m.content), msgType: m.msgType, meta: m.meta || {}
    };
  }

  /**
   * The inner object of a v2 frame (unsanitised: the caller sanitises it), or
   * null for a v1 frame. Throws for an unknown version or a body that is not
   * a JSON object.
   * @param {(enc: object) => Promise<string>} decrypt
   */
  async function open(frame, decrypt) {
    if (frame.v === undefined) return null;
    if (frame.v !== 2) throw new Error('Unsupported workspace frame version');
    const inner = JSON.parse(await decrypt(frame.encrypted));
    if (!inner || typeof inner !== 'object' || Array.isArray(inner)) throw new Error('Malformed workspace frame');
    return inner;
  }

  exports.GhostLink = exports.GhostLink || {};
  exports.GhostLink.WorkspaceFrame = { build: build, open: open };
})(typeof globalThis !== 'undefined' ? globalThis : this);
