// index-entry.js — Entry point to bundle legacy GhostLink modules using esbuild.
// File transfer and the recovery-phrase wordlist are loaded lazily by index.html.

// Initialize the global namespace
globalThis.GhostLink = globalThis.GhostLink || {};

import './src/utils/capabilities.js';
import './src/utils/qr-invite.js';
import './src/privacy/ghost-mode.js';
import './src/privacy/app-lock.js';
import './src/messaging/send-confirm.js';
import './src/messaging/message-details.js';
import './src/messaging/local-mute.js';
import './src/messaging/filters.js';
import './src/messaging/workspace-frame.js';
import './src/messaging/read-receipts.js';
import './src/messaging/edits.js';
import './src/messaging/scheduler.js';
import './src/messaging/inline-calc.js';
import './src/messaging/message-shot.js';
import './src/data/backup.js';
import './src/data/chat-export.js';
import './src/data/attachment-store.js';
import './src/messaging/waveform.js';
import './src/data/sticker-store.js';
import './src/data/sticker-pack.js';
import './src/ui/appearance.js';
import './src/ui/settings-nav.js';
import './src/voice/transcribe.js';
import './src/voice/segmenter.js';

// Core system
import './src/core/event-bus.js';
import './src/core/logger.js';
import './src/debug/debug-console.js';

// Notifications
import './src/notifications/notification-manager.js';
import './src/notifications/sound-generator.js';
import './src/notifications/incoming-alert.js';

// Markdown
import './src/markdown/sanitize.js';
import './src/markdown/parser.js';

// License / Pro systems
import './src/license/license-core.js';
import './src/license/device-fingerprint.js';
import './src/license/license-validator.js';
import './src/license/license-manager.js';
import './src/license/feature-gate.js';
import './src/license/workspace-manager.js';
import './src/license/index.js';
import './src/license/workspace-components.js';
