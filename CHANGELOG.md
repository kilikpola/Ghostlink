# Changelog

All notable changes to GhostLink are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
The root package, `electron/`, `mobile/` and `gmp-core/` share one version
number (see [docs/PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md#versioning-policy)).

## [Unreleased]

### Changed
- Web/desktop: the typing indicator is now opt-in (Settings → Preferences →
  Send Typing Indicator, off by default) and is sent while you compose, at
  most once every 3 s per contact, never in groups. Before, a `typing` frame
  carrying your display name went out after every message you sent, whatever
  the settings said. The frame now carries no name.
- Web/desktop: a peer's typing indicator shows only in that peer's chat; it
  used to show in whichever chat was open.
- Web/desktop: **Ghost Mode** (Settings → Preferences). One switch that
  refuses every activity signal — today the typing indicator; read receipts
  when they exist — whatever the individual switches say. Messages still
  send. A "Ghost Mode" pill in the peers list shows it is on and turns it off.
  It is enforced inside the connector: `sendMessage`, `sendStored` and
  `sendOnChannel` each ask one checkpoint before sending, so no call site can
  send an activity signal by forgetting a check. Without settings, activity
  signals are refused; unknown frames on the presence channel are refused.
- Web/desktop: **per-contact typing** (contact info → "Typing indicator to
  …": Default / Always / Never). Always and Never are explicit choices about
  one person, so they decide even in Ghost Mode. **Pin**: "Ghost Mode leaves
  this switch alone" under Send Typing Indicator keeps that switch in effect
  while Ghost Mode is on. Ghost Mode's description now says that connected
  peers can still see you are connected — no switch can hide that.
- Web/desktop: **Notifications** is now one switch (Settings → Notifications
  → Message Notifications) that asks the OS for permission when turned on.
  Notifications read "New encrypted message" — never the sender or text.
  Before, a separate "Push Notifications" switch showed the sender's name and
  the first 60 characters of the message, which the OS keeps and shows on the
  lock screen, and only for the chat that happened to be open.
- Web/desktop: **Sounds** now plays a short tone when a message or voice note
  arrives in a chat you are not looking at. The switch existed but nothing
  played a sound.

- Web/desktop accessibility floor: no text below 11 px (170 sizes from 4–10
  px raised; one decorative dot is hidden from screen readers instead);
  `fade` (#5A6577, 3.25:1) is no longer used for readable text (`mist`,
  6.34:1); keyboard focus shows a 2 px ring (`:focus-visible`) — before, a
  global rule removed the focus outline from every input and textarea; all
  23 icon-only buttons and switches have accessible names (call controls say
  what they will do: "Mute microphone", "Turn camera on"); icons are hidden
  from screen readers. The 7 px "30s" badge on the self-destruct button is
  gone: the field's placeholder and the button's name carry the value.
- Self-destruct is described honestly: with a timer set, a note above the
  message field says the other app deletes it and that a modified app or a
  screenshot can keep it; the onboarding tip and README say the same.

- Web/desktop: **send confirmations** (Settings → Preferences → Confirm Voice
  Messages / Confirm Files, both off by default). With one on, a finished
  recording or a chosen or dropped file waits in a native modal `<dialog>`:
  listen to the clip first, then Send or Discard; Esc discards. Several
  dropped files are one question.
- Web/desktop: **Message Details** (message menu → Details, was "View
  Block"). Adds local time to the second, direction, how it travelled
  (direct data channel, Ghost Mesh, or mailbox), the mailbox host, the
  delivery state in the app's existing words, the seal actually used, size
  and, for received messages, the sender's block hash. Messages from before
  this release say "Not recorded" rather than guessing.

- Web/desktop: **Streamer Mode** (Settings → Preferences). Hides your
  fingerprint, Ghost Address, NodeID, invite code and QR, recovery phrase and
  recovery fragments, and masks a phrase or fragment while you type it
  (Chromium/Safari text masking). A "Streamer" pill in the peers header turns
  it off. Copy buttons still work.
- Web/desktop: **local mute** in workspace chats (message menu → Mute …). The
  person's messages are hidden on this device only, keyed by their verified
  fingerprint, and raise no toast or unread count; they are not told. The chat
  always says how many messages are hidden and can show them dimmed, from
  where Unmute is one menu item away.
- Web/desktop: **message filters** (Settings → Message Filters). Keyword or
  regular expression, ignore case, "hide messages that don't match", all
  chats or one. Matching incoming text messages are hidden at display time —
  nothing is deleted — and raise no sound, notification or unread count; the
  chat shows how many it hid. Your own messages are never hidden. Export as
  JSON; import shows how many filters are new, removed or changed before
  replacing yours. Patterns are capped at 200 characters and only the first
  4000 characters of a message are tested.

- Chat and mailbox frames no longer carry your display name outside the
  seal. Bridges, relays and mailbox hosts could read it; no receiver used it
  (the name is read from inside the seal).
- Message seal v2: ECDH P-256 → HKDF-SHA-256 → AES-256-GCM, bound to its
  version and one-time key. Sent only to keys whose key-announce says
  `seal: 2`; everyone else still gets v1, and v1 envelopes still open.
  Applies to chat, voice, reactions, file keys and workspace keys.
- The mailbox state "delivered" now reads **picked up**: the recipient's app
  sends that receipt automatically when it collects the message, so it never
  meant "opened" or "read".
- Streamer Mode also hides your public key in Settings.
- Disabled buttons now look disabled.

- Settings → Security shows the live connection (Ghost Mesh and its peer
  count, Starting…, or Not connected) instead of a stored "WebRTC", and says
  the key exchange uses HKDF with updated peers.
- Workspace messages v2: name, fingerprint and metadata — including reply
  previews, the first 60 characters of the quoted message — now travel inside
  the workspace encryption. Sent only to members whose build announces it;
  older members still get v1. Received names come from the contact bound to
  the sender's verified fingerprint.
- **Read receipts** (Preferences → Send Read Receipts, off by default):
  opening a chat sends one sealed receipt up to the newest message; Ghost Mode
  and per-contact choices apply. **Read on Interact** (off by default): with
  receipts off, replying or reacting still sends one. Your messages show
  "read" when a receipt arrives, and Message Details gives the time.
- **Edit your messages** (message menu → Edit). An edit is a new chain block,
  so nothing is overwritten: both of you see the latest text marked "edited",
  and Message Details lists every version with its time. Only your own text
  messages can be edited; an incoming edit makes no sound and adds no unread.
- A test now checks that the app's main script parses.

- **Send later** (alarm button beside Send): pick a time or "In 10 min",
  "In 1 hour", "Tomorrow 09:00". **Delay Sending** (Preferences, off by
  default) holds every message 5–20 s at random so its arrival doesn't show
  when you were active. Pending messages show above the message field with
  Send now and Cancel. They are kept in memory only — closing GhostLink
  cancels them, and the app says so. A queued message keeps the reply and
  self-destruct timer it was written with.
- **Message Shot** (message menu): an image of a message and up to nine
  before it, to copy or save as PNG. Redacted by default ("You" / "Them", no
  times); names and times only if you tick them. Only message text is drawn.
- **Inline calculator**: type `12*3=` and the result appears above the
  message field; Tab inserts it. + − × ÷ ^, parentheses, `k` for thousand,
  and percentages (`200+10%` = 220). A small parser, never `eval`.

- **Encrypted backup** (Settings → Backup). Export writes one file of your
  chat history and preferences, encrypted with AES-256-GCM under
  PBKDF2-SHA-256 (600,000 iterations, fresh salt) of your recovery phrase;
  the file shows nothing but its format. The phrase is checked against this
  identity first, so a typo can't produce a backup nobody can open. Import
  needs the same phrase, refuses another identity's backup, says how many
  messages are new, and merges (default) or replaces history; preferences
  only if you tick it. Not included: the identity itself, contacts, files.
- **Chat export is now one chat, readable** (export button in the chat
  header): a standalone HTML page with every version of edited messages,
  escaped text and a no-script Content Security Policy, saying it is not
  encrypted.

- **Received files have a memory limit** (Settings → Received Files: 50,
  100 or 250 MB, default 250 MB). Received files are held in memory until saved;
  past the limit the oldest are released (their memory actually freed) and
  their row says so. Before, every received file stayed in memory until the
  app closed.

- **Record voice messages** on web/desktop: a mic button beside Send starts
  recording; press it again to send, or press Esc / Discard to throw it away.
  There was no way to start a recording before — the recorder, its live
  waveform and the B1 confirmation were all unreachable.
- Voice notes play with a 40-bar waveform scaled to the note, coloured as it
  plays, readable on both bubble colours, with 1× / 1.5× / 2× speed and
  labelled controls. The received-files limit now offers 50, 100 or 250 MB
  only (larger choices were removed: those files sit in the app's memory).

- **File transfers resume after a dropped connection.** When both sides run
  this version, a send that loses the link pauses ("Paused … waiting for the
  recipient to reconnect") instead of failing; the receiver keeps what it has
  for 5 minutes, and when the link is back the transfer continues from the
  first missing chunk. If the peer does not return in time, both sides end it
  and say why. Older builds behave as before. Tested end to end on the fake
  wire and through real GMP bridges.

- **GIFs and images from the message bar** (new GIF/image button; sending
  an image used to be in Settings → Tools). An mp4 or webm up to 4 MB is sent
  sealed inline as a "GIF": it plays muted and on loop in the chat, and does
  not autoplay when the system asks to reduce motion (it shows controls
  instead). There is no GIF search: it would send your IP and every query to
  a third party.

- **Personal stickers** (sticker button in the message bar). Add a PNG,
  WebP, GIF or JPEG up to 256 KB, or save one you receive from its message
  menu; up to 100. Your collection stays on this device, each sticker
  encrypted with the same phrase-derived key as your history (so stickers
  are available only while history is unlocked). Stickers are sent sealed
  inline and drawn without a bubble; an incoming sticker that is not a
  supported image or is over 256 KB is not drawn.

- **Settings, laid out like AyuGram.** Settings opens on a main page: a
  card with your name and fingerprint (hidden in Streamer Mode), a search
  field, and rows grouped into Account, Privacy & chats, Look, Network and
  Data. Each row opens its own page with a back button; Escape goes back,
  then closes. Search finds a setting by the words on its page (for example
  "typing", "TURN" or "wipe"). "Renew License" opens the GhostLink Pro page.
  The settings themselves are unchanged.

- **App icon** (Settings → Appearance, desktop app): Classic, Midnight,
  Paper, Ember, Violet, or Discreet (a plain dot, no ghost). It changes the
  tray icon, the macOS Dock icon and the window icon on Windows, macOS and
  Linux on X11; under Wayland the window keeps the launcher's icon. The
  installed launcher icon and the name GhostLink do not change. Kept in the
  desktop app's own settings, so it is not part of encrypted backups.

- **Sticker packs.** In Stickers, "Share as pack": pick up to 30 of your
  stickers, name the pack, and it is sent as one file (`.ghoststickers`, up
  to 4 MB) through the normal file transfer, end-to-end encrypted like any
  file. There is no pack server. The receiver gets "View sticker pack" on
  the file, sees every sticker first, and adds it only by pressing "Add
  pack"; it then has its own tab in Stickers, stored encrypted with the
  history key. Up to 10 packs, apart from your 100 personal stickers. A
  received pack is checked before it is shown: the format, every size, and
  that each image really starts like the PNG, WebP, GIF or JPEG it claims to
  be; names lose control and right-to-left override characters. A pack
  cannot be sent to a workspace.

- **Appearance** (Settings → Appearance): font (JetBrains Mono, Outfit,
  Space Grotesk, Nunito or the system font — all bundled, nothing fetched),
  bubble corner radius, comfortable or compact chat list, a double-click
  action on messages (reply, ❤️ or copy; off by default), and swipe left to
  reply on touch screens. **Per-chat colour** for your bubbles, from the
  chat's info panel (every colour at least 3:1 on the dark surfaces). These
  preferences are included in encrypted backups.

- **Voice-message transcription through your own server** (Settings →
  Transcription, off by default). Point it at a speech server you run on
  this computer (Whisper-style /v1/audio/transcriptions, or an audio chat
  model); only 127.0.0.1 / localhost is accepted, so voice messages never
  leave the computer, and the text is shown only to you. Speech is cut into
  segments by a JavaScript port of Cicada's segmenter (Apache-2.0), which
  gives identical segments to Cicada's own on the same audio; Cicada's
  prompt and noise filters drop "no speech", filler and repeated
  hallucinations. The server must allow cross-origin requests (CORS).

### Fixed
- Appearance: the font setting now applies to buttons, text fields, menus,
  toasts, the QR scanner, incoming-call and call screens. Buttons used to
  stay in JetBrains Mono whatever was chosen (form controls do not take the
  page font unless told to, and the shared button hard-coded it). Recovery
  phrase fields, ghost addresses and codes stay monospace on purpose.
- Network (public peers): if the link between two listed bootstrap hosts
  dropped, neither redialled (unattended hosts run GMP_MIN_PEERS 0), and their
  clients stayed split into two halves of the mesh until a restart, with no
  warning anywhere. Each listed host now re-links to the others on a slow
  timer (every minute, backing off to 15 minutes for a dead host), logging a
  WARN while one is unlinked. This was blocking a second public host.
- Pressing pause on a playing voice note started a second copy over it.
- The bridge connector forwarded only a fixed list of file-transfer frame
  types; a new type would have been handed to the chat handler instead. A
  test now checks the list covers every frame the transfer module sends.
- A voice note drew one bar per audio sample (1,200 for a minute), and a
  note without waveform data drew random bars that jumped on every update.
- The in-app roadmap said voice recording was not wired up even where
  receiving worked; it now lists voice messages as done only because a
  control really starts a recording (checked by test).
- Saving a received file a second time silently failed: the first download
  revoked the file's link a second later while the link stayed on screen.
- The Files list showed "undefined chunks" for received files.
- Mobile: a test that checked a random phrase could fail by chance, which
  stopped every later mobile suite (including secret storage) from running.
  It now checks fixed fixture phrases.
- "Export chat" exported every conversation (the whole chain, as JSON) from
  inside one chat. It now exports only the open chat.

### Removed
- The onboarding claim "multi-device sync [is] built-in". It is not; the
  app's own roadmap lists it as planned.
- The separate "Push Notifications" switch and the "Notifications" toggle in
  Preferences (saved, read by nothing); replaced by the one switch above.
- The "Read Receipts" toggle. It was saved but read by nothing: the direct
  channel sends no read receipts. (The mailbox delivery receipt is separate and
  unchanged; see docs/ROADMAP.md A5.)
- Desktop auto-updater (`electron-updater`). Packaged builds checked a release
  feed 5 s after every launch and every 4 hours, sent a persistent per-install
  ID, verified nothing but a hash from the same feed, and installed on quit
  without asking. GhostLink does not update itself: check the project's
  releases page for new versions. The electron-builder config sets
  `"publish": null`, so no build writes an update feed (`app-update.yml`).
- Leftover settings of the removed Yggdrasil side-transport
  (`gl_yggdrasil_enabled`, `gl_yggdrasil_address`) are deleted at startup.

### Fixed
- Desktop: the "identity isn't saved" banner now also shows when main can't
  report secure-storage status (an explicit error state, never `undefined`).
### Fixed
- gmp-core tests timed out on GitLab CI: `claim-log-test.js` makes 100,000
  claims, each fsynced before it counts, which took 185 s on a disk-backed
  temp dir, past the runner's 180 s per-suite limit. `test/run-all.mjs` now
  gives suites a RAM-backed scratch directory (`/dev/shm` when writable, or
  `GMP_TEST_TMPDIR`). Every fsync still runs; the product code is unchanged.
  A suite killed by the limit now says so, instead of just stopping mid-output.
- GitLab `audit` job reports advisories as a warning and stays green, like the
  GitHub job.
- `claim-checkpoint-test.js` failed again on a Node 24 runner (one claim took
  70 ms). This was noise, not an inline checkpoint: the structural check
  passed in the same run. The timing sanity bound now uses the 99.9th
  percentile (< 20 ms) instead of the single slowest of 60,000 calls. With
  every CPU core busy, p99.9 stays under 3.5 ms while the worst single call
  reaches 31 ms. Inline writes are still caught structurally.

### Changed
- Desktop: Electron 28.3.3 → 44.4.5 and electron-builder 24 → 26. Electron 28
  (out of support since 2024) embedded Node 18, whose main process has no
  global `crypto`, so the desktop app's mesh node threw on every handshake.
  Electron 44 embeds Node 24; a two-node handshake in the main process, and
  against the packaged gmp-core, now completes.
- Versions follow the release tags: every package is `0.0.3` (they said
  `2.0.0`); Android `versionName` 0.0.3, `versionCode` 8.
- Minimum Node.js is 22 (Node 20 reached end-of-life in April 2026); CI runs
  Node 22 and 24.
- GitHub links point at `kilikpola/Ghostlink`.

### Added
- GitLab mirror (`gitlab.com/shadow_dancers/Ghostlink`) with its own pipeline
  (`.gitlab-ci.yml`). It runs the same test, bundle-sync, packaging and
  advisory audit jobs as GitHub CI, and deploys the web app to GitLab Pages
  from the default branch. Pages publishes only the files the app loads.
- CI and release workflows are published again. The release workflow now
  triggers on this project's un-prefixed tags (`0.0.4`) as well as `v*`.

### Removed
- `CODEBASE_AUDIT.md` (an outdated report that contradicted the code) moved
  to `docs/archive/`, which is not published.

## [0.0.3] - 2026-09-26

Production-readiness and security-audit release. Package manifests and the
Android build still said 2.0.0 in this release; see [Unreleased].

### Security
- Mesh handshake: fingerprints bound to public keys; impersonation during the
  handshake blocked; ECDH failures fail closed instead of deriving keys from
  public peer IDs.
- Replay protection: the `NonceStore` replay guard is actually constructed and
  wired in, backed by an append-only, individually authenticated session-key
  claim log with atomic, durable writes.
- Topology announcements are authenticated with Ed25519 — a peer can no longer
  poison mesh-wide routing.
- Local bridge: CSRF identity takeover via `/rotate-key` blocked, `Origin: null`
  refused by default, rotate-key uses a CSPRNG and the full BIP-39 list.
- File transfer is encrypted; workspace key spoofing fixed.
- `start_https.sh` no longer serves the whole repository.
- Web: `escapeHTML` fixed (was a no-op), HKDF-based v2 at-rest encryption.
- Desktop: CSP and permission-request hardening; seed phrase stored in the OS
  keychain.
- Mobile: keys no longer stored unencrypted,
  `storeKeyPair` throws on keystore failure, wiping the app clears the keystore
  identity, QR-scan crash loop fixed.
- Removed misleading UI: a false "Double Ratchet ACTIVE" panel and false
  end-to-end labels. Security labels are now derived from real session state.
- Guardian (social) recovery disabled until a real fragment transport exists.
- Client-side licensing documented as an accepted limitation (`SECURITY.md`).

### Added
- Ghost Address: short, stable identifiers for every identity, shared by web
  and mobile.
- Real mobile transport with app-layer AES-GCM over direct WebRTC.
- Shared BIP-39 wordlist, so phrases created on the web restore on mobile.
- LAN discovery, NAT detection, hole punching and public-peer support in
  gmp-core.
- CI (`.github/workflows/ci.yml`): on every push and PR to `main`, on Node 20
  and 22 — workspace install, gmp-core build, web bundle build, a
  bundle-sync gate that fails if the committed `app.bundle.js` differs from a
  fresh build, and the web, gmp-core and mobile test suites. Plus an
  `electron-builder --dir` packaging check that also verifies the packaged
  mesh core loads from its own bundled dependencies, and an advisory
  `npm audit` job.
- Release workflow (`.github/workflows/release.yml`) for `v*` tags: checks the
  tag against all four package versions, re-verifies bundle sync and tests,
  builds Windows (NSIS), macOS (DMG) and Linux (AppImage, deb) installers,
  and collects them with SHA-256 checksums. Publishing to GitHub Releases is
  wired up but disabled until the installers are code-signed.
- `CONTRIBUTING.md`, `CHANGELOG.md`, `docs/PRODUCTION_READINESS.md`, and a
  vulnerability disclosure process with scope and a 90-day timeline in
  `SECURITY.md`.
- `.env.example` documenting every `GMP_*` environment variable and `PORT`.
- Root scripts: `install:gmp`, `build:gmp`, `test:web`, `test:gmp`,
  `test:mobile`, `ci`.

### Fixed
- `claim-checkpoint-test.js` Test 7 no longer times a checkpoint written inline
  by design, which made it fail on slower machines. It now yields like a real
  node, and it detects inline checkpoint writes structurally instead of by
  timing alone.
- `mobile/test/ghost-address.test.mjs` imported gmp-core from a hardcoded
  `/home/shadow/...` path, so it only passed on one machine. It now resolves
  the repo root relative to itself.
- LAN discovery now does what it was built for: a Ghost Address seen on the
  local network resolves with no mesh or public peer, and connecting to it
  dials the peer directly over the LAN. Beacons are unauthenticated, so the
  link is kept only if the handshake proves the expected NodeID. Previously
  discovered peers were never consulted. The test hid this by skipping on
  hosts without multicast, and CI's first real run caught it.
- CI's advisory `npm audit` job reports findings as warnings instead of
  showing a red check.
- `npm test` on a fresh clone: `pretest` now installs and compiles gmp-core
  (its `dist/` is gitignored, and it has its own lockfile, so a root `npm ci`
  never installed it and `tsc` failed against React Native's hoisted
  `@types/node`). `@noble/hashes` and `@noble/ciphers` are declared at the
  root, so `ghost-address-kdf` and `phrase-roundtrip` resolve them.
- `.gitignore` no longer ignores every `*.md` / `*.txt` file — new docs were
  silently dropped by `git add`. The ignore is scoped to `docs/archive/`.
  `.env` files are now ignored (`.env.example` excepted), as is
  electron-builder's `electron/dist/` output.
- Desktop packaging: the installed app could not find `index.html` or the
  mesh core, because electron-builder does not package `../` paths from
  `files`. The web payload and gmp-core now ship via `extraResources`, and
  `main.js` resolves them under `process.resourcesPath` when the checkout path
  is absent (development runs are unchanged). Mesh state moves to the per-user
  data directory in installed builds, whose install directory is read-only.
  gmp-core is loaded through a `file://` URL, which Windows requires for ESM
  `import()`.
- electron-builder no longer prunes the workspace's own devDependencies
  (electron, 7zip-bin) mid-build (`electron/scripts/prepare-packaging.cjs`).
- `.deb` builds: `electron/package.json` now has the `author.email` and
  `homepage` that electron-builder requires for Debian packages.
- Flaky mobile test: `recovery.test.mjs` checked that no phrase word appears
  in the whole recovery tag, but the constant `ghostlink:recovery:` prefix
  itself contains six BIP-39 words, so ~3.5% of random phrases failed. The
  check now applies to the phrase-derived digest.
- `package.json` `repository.url` points at the real repository.

### Changed
- `engines.node` is now `>=20.19.0` (was `>=18.0.0`, which never actually
  worked — see the Node 18 note in `CONTRIBUTING.md`).
- `electron`, `mobile` and `gmp-core` versions aligned with the root (`2.0.0`).
- Electron pinned to `28.3.3` for reproducible desktop builds.

### Removed
- Non-functional Signal / KeyManager code and 31 dead files (~13k lines).
- `.github/workflows/` (CI and release) and `.agents/skills/` are no longer
  published in the repository. Both are kept locally and gitignored.
  `npm run ci` runs the full check locally.

[Unreleased]: https://github.com/kilikpola/Ghostlink/compare/0.0.3...HEAD
[0.0.3]: https://github.com/kilikpola/Ghostlink/releases/tag/0.0.3
