/**
 * GhostLink Desktop — Main Process
 * No company server; network hosts are replaceable peers that see only ciphertext.
 *
 * Electron main process handling window management, tray, IPC,
 * native integrations, security policies, and auto-updates.
 */

const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  clipboard,
  globalShortcut,
  Notification,
  nativeImage,
  safeStorage,
  session,
  shell,
  systemPreferences,
} = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const Store = require('electron-store');

// Per-launch bridge token (CSPRNG, 256-bit). The renderer presents it to the
// local bridge as a WebSocket subprotocol; the bridge rejects any connection
// without it, so another local process or user cannot drive this node. Held in
// memory only — never written to a URL, localStorage, file, or log.
const bridgeAuthToken = crypto.randomBytes(32).toString('hex');
const { createTray, updateBadge, flashTray, destroyTray, setTrayIcon } = require('./tray');
const AppIcons = require('./app-icons');
const { getContactVaultKey, replaceContactVaultKey, secureStorageStatus } = require('./contact-key');
const { ratchetSpecFor } = require('./ratchet-anchor');
const { createSeedStore } = require('./seed-store');
const { createRestoreGuard } = require('./restore-guard');
const { selectKeyringBackend } = require('./keyring-backend');

// Before app 'ready': on Hyprland/Sway/i3 and other desktops Chromium does not
// recognise, use a running Secret Service instead of basic_text. Fail-closed is
// unchanged when none is found (seed-store.js). See keyring-backend.js.
const keyringChoice = selectKeyringBackend({ app });
console.log(`[GhostLink] secure storage: ${keyringChoice.action} (desktop ${keyringChoice.desktop || 'unset'})`);
let gmpManager = null;
let gmpBridge = null;
let gmpStarting = null;

/**
 * Start the node and its loopback bridge once. Concurrent callers share one
 * attempt; a failure is cleaned up so the next call can retry.
 */
function startGMPNode(seedPhrase) {
  if (!gmpStarting) {
    gmpStarting = (async () => {
      // Redirect mutable node state to the per-user data dir (gmp-core's own is
      // read-only when installed), via entry-points.js, which imports nothing
      // else from gmp-core so it runs before paths.ts reads GMP_DATA_DIR.
      // Windows needs a file:// URL for dynamic import().
      const coreModule = (name) => import(pathToFileURL(path.join(GMP_CORE_DIR, 'dist', name)).href);
      const { electronDataDir, electronManagerOptions } = await coreModule('entry-points.js');
      const dataDir = electronDataDir({ isPackaged: app.isPackaged, userDataPath: app.getPath('userData'), env: process.env });
      if (dataDir) {
        process.env.GMP_DATA_DIR = dataDir;
        fs.mkdirSync(dataDir, { recursive: true });
      }
      const { GMPNodeManager } = await coreModule('gmp-node-manager.js');
      const { startBridge } = await coreModule('gmp-bridge.js');

      // R7: ratchet sessions are configured at construction. Keyring ok → a sealed
      // store anchored in safeStorage; locked / insecure / unreadable anchor →
      // explicitly memory-only (the node refuses to start with neither).
      const { state: ratchetKeyring, ...ratchets } = ratchetSpecFor(safeStorage, store, path.join(app.getPath('userData'), 'ratchets'));
      console.log(`[GhostLink] secure sessions: ${ratchets.dir ? 'sealed store' : 'memory-only'} (keyring ${ratchetKeyring})`);
      gmpManager = new GMPNodeManager(electronManagerOptions({ seedPhrase, ratchets }));
      gmpBridge = await startBridge(gmpManager, 3002, '127.0.0.1', { authToken: bridgeAuthToken });
      const { port } = await gmpManager.start();
      console.log(`[Electron GMP] Node Manager started on port ${port}, Bridge on 3002`);
    })().catch((err) => {
      stopGMPNode();
      throw err;
    });
  }
  return gmpStarting;
}

function stopGMPNode() {
  if (gmpBridge) {
    // close() releases the bridge's TCP listener and stops any nodes the
    // bridge started for other seed phrases.
    const bridge = gmpBridge;
    Promise.resolve(bridge.close ? bridge.close() : bridge.wss && bridge.wss.close()).catch(() => {});
  }
  if (gmpManager) {
    // stop() is async: a try/catch alone never sees its rejection.
    gmpManager.stop().catch(() => {});
  }
  gmpManager = null;
  gmpBridge = null;
  gmpStarting = null;
}

/* ─── Constants ─────────────────────────────────────────────── */

const IS_DEV = process.argv.includes('--dev');
const PROTOCOL = 'ghostlink';

/**
 * Locate a repo-root resource: from the checkout in development, otherwise
 * from process.resourcesPath (resources/webapp/, resources/gmp-core/).
 */
function resolveResource(checkoutRelative, packagedRelative) {
  const checkoutPath = path.join(__dirname, '..', '..', checkoutRelative);
  if (fs.existsSync(checkoutPath)) return checkoutPath;
  return path.join(process.resourcesPath, packagedRelative);
}

const INDEX_PATH = resolveResource('index.html', path.join('webapp', 'index.html'));
const GMP_CORE_DIR = resolveResource('gmp-core', 'gmp-core');
const PRELOAD_PATH = path.join(__dirname, 'preload.js');

/* ─── Persistent config store ───────────────────────────────── */

const store = new Store({
  name: 'ghostlink-config',
  defaults: {
    windowBounds: { width: 1200, height: 800, x: undefined, y: undefined },
    minimizeToTray: true,
    autoLaunch: false,
    mutedNotifications: false,
    appIcon: AppIcons.DEFAULT,
  },
  // Obfuscation only (constant key); this store holds only non-secret prefs.
  encryptionKey: 'gl-desktop-cfg-v1', // light obfuscation for prefs
});

/* ─── Recovery seed at rest ─────────────────────────────────── */

/**
 * The GMP seed phrase (master identity) at rest. FAIL CLOSED via
 * secureBackendOk (NOT the raw safeStorage.isEncryptionAvailable(), which can
 * be true for Linux 'basic_text' — a hardcoded key that protects nothing). On
 * an untrustworthy backend the seed is not persisted; the renderer shows an
 * amber banner and the identity is re-entered each launch. See seed-store.js.
 */
const seedStore = createSeedStore({ safeStorage, store });
const setStoredSeed = (seed) => seedStore.setSeed(seed);
const getStoredSeed = () => seedStore.getSeed();

/**
 * Restore from a recovery phrase: derive and compare the NodeID before any
 * write or node start (restore-guard.js). Derivation imports gmp-core lazily,
 * like startGMPNode, and starts nothing.
 */
const restoreGuard = createRestoreGuard({
  deriveIdentity: async (phrase) => {
    const core = (name) => import(pathToFileURL(path.join(GMP_CORE_DIR, 'dist', name)).href);
    const { deriveIdentityFromSeedPhrase } = await core('identity.js');
    const { ghostAddressFromNodeId } = await core('ghost-address.js');
    const { nodeIdHex } = await deriveIdentityFromSeedPhrase(phrase);
    return { nodeIdHex, ghostAddress: ghostAddressFromNodeId(nodeIdHex) };
  },
  getStoredSeed,
  setStoredSeed,
  startNode: (phrase) => startGMPNode(phrase),
  getStoredSeedState: () => seedStore.readState(),
  moveSeedAside: () => seedStore.moveAside(),
  restoreSeedAside: (asideKey) => seedStore.restoreAside(asideKey),
});

/* ─── Window tracking ───────────────────────────────────────── */

let mainWindow = null;
let tray = null;
let isQuitting = false;

/* ═══════════════════════════════════════════════════════════════
   SINGLE INSTANCE LOCK
   ═══════════════════════════════════════════════════════════════ */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    // Handle deep link from second instance on Windows/Linux
    const deepLink = argv.find((a) => a.startsWith(`${PROTOCOL}://`));
    if (deepLink && mainWindow) {
      mainWindow.webContents.send('deep-link', deepLink);
    }
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

/* ═══════════════════════════════════════════════════════════════
   DEEP LINK PROTOCOL
   ═══════════════════════════════════════════════════════════════ */

if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [
      path.resolve(process.argv[1]),
    ]);
  }
} else {
  app.setAsDefaultProtocolClient(PROTOCOL);
}

// macOS deep link
app.on('open-url', (event, url) => {
  event.preventDefault();
  if (mainWindow) {
    mainWindow.webContents.send('deep-link', url);
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

/* ═══════════════════════════════════════════════════════════════
   WINDOW CREATION
   ═══════════════════════════════════════════════════════════════ */

function createMainWindow() {
  const saved = store.get('windowBounds');

  mainWindow = new BrowserWindow({
    width: saved.width,
    height: saved.height,
    x: saved.x,
    y: saved.y,
    minWidth: 800,
    minHeight: 600,
    frame: false,              // frameless — custom title bar
    titleBarStyle: 'hidden',   // macOS: keep traffic-light buttons
    trafficLightPosition: { x: -100, y: -100 }, // hide native buttons; we draw our own
    backgroundColor: '#0a0a0f',
    show: false,               // show when ready to avoid flash
    icon: getAppIcon(),
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: true,
      enableWebSQL: false,
    },
  });

  // Inject strict Content-Security-Policy
  mainWindow.webContents.session.webRequest.onHeadersReceived(
    (details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          // Local file:// bundle with vendored dependencies: no remote script
          // origins and no 'unsafe-eval'.
          'Content-Security-Policy': [
            "default-src 'self' blob: data:; " +
            // Local file:// bundle with vendored dependencies: no remote script
            // origins and no 'unsafe-eval'.
            "script-src 'self' 'unsafe-inline'; " +
            "style-src 'self' 'unsafe-inline'; " +
            "img-src 'self' data: blob:; " +
            "media-src 'self' blob: data:; " +
            // Loopback only: GMP bridge (ws 3002), signaling (ws 3001) and the
            // relay-queue fetch on that origin. WebRTC is not governed by connect-src.
            "connect-src 'self' " +
            "http://127.0.0.1:* http://localhost:* https://127.0.0.1:* https://localhost:* " +
            "ws://127.0.0.1:* ws://localhost:* wss://127.0.0.1:* wss://localhost:*; " +
            "font-src 'self' data:; " +
            "object-src 'none'; " +
            "base-uri 'none'; " +
            "frame-src 'none'; " +
            "form-action 'none';",
          ],
        },
      });
    }
  );

  mainWindow.loadFile(INDEX_PATH);

  // Inject custom titlebar + Electron bridge CSS after DOM ready
  mainWindow.webContents.on('did-finish-load', () => {
    injectTitleBar(mainWindow);
    injectElectronStyles(mainWindow);
  });

  // Graceful show
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (IS_DEV) mainWindow.webContents.openDevTools({ mode: 'detach' });
  });

  // Persist window bounds
  const saveBounds = () => {
    if (!mainWindow.isMaximized() && !mainWindow.isMinimized()) {
      store.set('windowBounds', mainWindow.getBounds());
    }
  };
  mainWindow.on('resize', saveBounds);
  mainWindow.on('move', saveBounds);

  // Minimize to tray on close (if enabled)
  mainWindow.on('close', (e) => {
    if (!isQuitting && store.get('minimizeToTray')) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Open external links in default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalIfSafe(url);
    return { action: 'deny' };
  });

  return mainWindow;
}

/* ═══════════════════════════════════════════════════════════════
   TITLE BAR INJECTION
   ═══════════════════════════════════════════════════════════════ */

function injectTitleBar(win) {
  const titleBarJS = fs.readFileSync(
    path.join(__dirname, 'titlebar.js'),
    'utf-8'
  );
  win.webContents
    .executeJavaScript(titleBarJS.replace("'__WINDOW_TITLE__'", JSON.stringify('GhostLink')))
    .catch((err) => console.error('[GhostLink] Title bar injection failed:', err.message));
}

function injectElectronStyles(win) {
  win.webContents.insertCSS(`
    /* Push page content below custom title bar */
    body { padding-top: 38px !important; }
    html { overflow: hidden; }
    /* Smooth scrolling for main content */
    #root { height: calc(100vh - 38px); overflow-y: auto; }
  `);
}

/* ═══════════════════════════════════════════════════════════════
   EXTERNAL LINK SAFETY
   ═══════════════════════════════════════════════════════════════ */

/**
 * Hand a URL to the OS only if it is http/https or mailto:, so message links
 * cannot reach other locally registered protocol handlers.
 */
const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

function openExternalIfSafe(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch (_e) {
    return false;
  }
  if (!EXTERNAL_PROTOCOLS.has(parsed.protocol)) {
    console.warn('[GhostLink] Blocked external open for scheme:', parsed.protocol);
    return false;
  }
  shell.openExternal(parsed.toString());
  return true;
}

/* ═══════════════════════════════════════════════════════════════
   IPC HANDLERS
   ═══════════════════════════════════════════════════════════════ */

function setupIPC() {
  /* ── Window controls ────────────────────────────────────────── */
  ipcMain.on('minimize', (e) => {
    BrowserWindow.fromWebContents(e.sender)?.minimize();
  });
  ipcMain.on('maximize', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) win.isMaximized() ? win.unmaximize() : win.maximize();
  });
  ipcMain.on('close', (e) => {
    BrowserWindow.fromWebContents(e.sender)?.close();
  });

  /* ── Notifications ──────────────────────────────────────────── */
  ipcMain.on('notify', (_e, title, body) => {
    if (store.get('mutedNotifications')) return;
    const notif = new Notification({
      title,
      body,
      icon: getAppIcon(),
      silent: false,
    });
    notif.on('click', () => {
      if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
      }
    });
    notif.show();
    flashTray(tray);
  });

  /* ── Badge count ────────────────────────────────────────────── */
  ipcMain.on('badge-count', (_e, count) => {
    updateBadge(tray, count);
    if (process.platform === 'darwin') app.dock?.setBadge(count > 0 ? String(count) : '');
    if (process.platform === 'linux' || process.platform === 'win32') {
      mainWindow?.setTitle(count > 0 ? `GhostLink (${count})` : 'GhostLink');
    }
  });

  /* ── Clipboard ──────────────────────────────────────────────── */
  ipcMain.on('clipboard-write', (_e, text) => {
    clipboard.writeText(text);
  });

  /* ── File operations ────────────────────────────────────────── */
  // The desktop contact vault's 32-byte data key, from safeStorage (OS keyring).
  // Fails closed when locked, basic_text, or the stored key won't decrypt: the
  // renderer then keeps contacts in memory and shows why. A key that won't
  // decrypt is never overwritten; only the explicit replace below moves it aside.
  ipcMain.handle('contact-vault-key', () => getContactVaultKey(safeStorage, store));
  ipcMain.handle('contact-vault-replace', (_e, confirmation) =>
    replaceContactVaultKey(safeStorage, store, typeof confirmation === 'string' ? confirmation : null));

  // The per-launch bridge token, for the renderer to present when it opens the
  // local bridge WebSocket. Only this renderer (via the preload bridge) can read it.
  ipcMain.handle('bridge-token', () => bridgeAuthToken);

  /* ── App icon variant (Settings → Appearance) ───────────────── */
  ipcMain.handle('app-icon-get', () => ({ current: currentIconVariant(), variants: AppIcons.listForRenderer() }));
  ipcMain.handle('app-icon-set', (_e, id) => {
    if (!AppIcons.isVariant(id)) throw new Error('unknown app icon');
    store.set('appIcon', id);
    applyAppIcon();
    return { current: id };
  });
  // App lock: Touch ID on macOS (Windows Hello and Linux have no Electron API).
  // The lock is a screen lock in the renderer; this only asks the OS whether
  // the person at the keyboard can pass the device's fingerprint check.
  const touchIdReady = () => process.platform === 'darwin' &&
    typeof systemPreferences.canPromptTouchID === 'function' && systemPreferences.canPromptTouchID();
  ipcMain.handle('app-lock-touchid-available', () => touchIdReady());
  ipcMain.handle('app-lock-touchid', async () => {
    if (!touchIdReady()) return false;
    try { await systemPreferences.promptTouchID('unlock GhostLink'); return true; } catch (e) { return false; }
  });

  // One source of truth for the fail-closed UI banner: is this device able to
  // protect secrets at rest at all? Used for both the seed and the contacts.
  // available/backend/reason, plus whether a sealed seed exists (no seed data).
  ipcMain.handle('secure-storage-status', () => seedStore.status());

  ipcMain.handle('save-file', async (_e, data, filename) => {
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: filename,
      filters: [{ name: 'All Files', extensions: ['*'] }],
    });
    if (canceled || !filePath) return null;
    try {
      const buffer = Buffer.from(data);
      fs.writeFileSync(filePath, buffer);
      return filePath;
    } catch (err) {
      dialog.showErrorBox('Save Failed', err.message);
      return null;
    }
  });

  ipcMain.handle('open-file', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: [{ name: 'All Files', extensions: ['*'] }],
    });
    if (canceled || filePaths.length === 0) return null;
    try {
      const filePath = filePaths[0];
      const data = fs.readFileSync(filePath);
      return {
        name: path.basename(filePath),
        path: filePath,
        data: Array.from(new Uint8Array(data)),
        size: data.length,
      };
    } catch (err) {
      dialog.showErrorBox('Open Failed', err.message);
      return null;
    }
  });

  /* ── GMP Node/Bridge IPC Handlers ───────────────────────────── */
  // Restore: nothing is saved and no node starts until the phrase is confirmed
  // (restore-guard.js). gmp-start below stays for a newly created identity.
  ipcMain.handle('gmp-restore', (_e, phrase, confirmedNodeId, replaceConfirmation) =>
    restoreGuard.restore(phrase, {
      confirmedNodeId: typeof confirmedNodeId === 'string' ? confirmedNodeId : null,
      replaceConfirmation: typeof replaceConfirmation === 'string' ? replaceConfirmation : null,
    }));

  ipcMain.handle('gmp-start', async (_e, seed) => {
    // Persisting the seed and running the node are independent: if secure
    // storage is unavailable we still start the session (identity works this
    // launch), we just do NOT write the seed to disk, and we tell the renderer
    // so it can show the amber "identity isn't saved on this device" banner.
    // Never fall back to plaintext.
    let seedPersisted = false;
    let seedPersistError = null;
    try {
      seedPersisted = setStoredSeed(seed) === true;
    } catch (err) {
      seedPersistError = err.message;
      console.warn('[Electron GMP] Seed not persisted (running session-only):', err.message);
    }
    await startGMPNode(seed);
    return { ok: true, seedPersisted, seedPersistError, secureStorage: secureStorageStatus(safeStorage) };
  });
}

/* ═══════════════════════════════════════════════════════════════
   GLOBAL SHORTCUTS
   ═══════════════════════════════════════════════════════════════ */

function registerShortcuts() {
  // Ctrl+Shift+G — toggle main window visibility
  globalShortcut.register('CommandOrControl+Shift+G', () => {
    if (!mainWindow) {
      createMainWindow();
      return;
    }
    if (mainWindow.isVisible()) {
      mainWindow.hide();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

/* ═══════════════════════════════════════════════════════════════
   AUTO-LAUNCH
   ═══════════════════════════════════════════════════════════════ */

function setAutoLaunch(enabled) {
  app.setLoginItemSettings({
    openAtLogin: enabled,
    openAsHidden: true,
    path: process.execPath,
  });
}

/* ═══════════════════════════════════════════════════════════════
   HELPERS
   ═══════════════════════════════════════════════════════════════ */

/** The stored variant, or the default if the stored value is not a listed one. */
function currentIconVariant() {
  const id = store.get('appIcon');
  return AppIcons.isVariant(id) ? id : AppIcons.DEFAULT;
}

/**
 * The chosen variant at `size` px; Classic (and any missing file) is the
 * shipped icon, exactly as before variants existed.
 */
function variantIcon(size) {
  const id = currentIconVariant();
  if (id !== AppIcons.DEFAULT) {
    const f = AppIcons.file(id, size);
    if (fs.existsSync(f)) return nativeImage.createFromPath(f);
  }
  return null;
}

/** Puts the chosen variant on the window, the tray and the macOS dock. */
function applyAppIcon() {
  const big = variantIcon(512) || getShippedIcon();
  if (mainWindow && !mainWindow.isDestroyed() && process.platform !== 'darwin') mainWindow.setIcon(variantIcon(256) || getShippedIcon());
  if (process.platform === 'darwin') app.dock?.setIcon(big);
  const small = variantIcon(32);
  if (tray) setTrayIcon(tray, small ? small.resize({ width: 16, height: 16 }) : null);
}

function getAppIcon() {
  return variantIcon(256) || getShippedIcon();
}

function getShippedIcon() {
  const iconName =
    process.platform === 'win32' ? 'icon.ico' :
    process.platform === 'darwin' ? 'icon.icns' : 'icon.png';
  const iconPath = path.join(__dirname, '..', 'assets', iconName);
  if (fs.existsSync(iconPath)) {
    return nativeImage.createFromPath(iconPath);
  }
  // Fallback: generate a simple 32x32 icon programmatically
  return generateFallbackIcon();
}

function generateFallbackIcon() {
  // 16x16 solid teal square as a minimal placeholder
  const size = 16;
  const channels = 4; // RGBA
  const buf = Buffer.alloc(size * size * channels);
  for (let i = 0; i < size * size; i++) {
    buf[i * 4 + 0] = 0;     // R
    buf[i * 4 + 1] = 255;   // G
    buf[i * 4 + 2] = 200;   // B
    buf[i * 4 + 3] = 255;   // A
  }
  return nativeImage.createFromBuffer(buf, { width: size, height: size });
}

/* ═══════════════════════════════════════════════════════════════
   APP LIFECYCLE
   ═══════════════════════════════════════════════════════════════ */

app.whenReady().then(async () => {
  // Auto-start GMP node on app launch if seed exists
  const savedSeed = getStoredSeed();
  if (savedSeed) {
    try {
      await startGMPNode(savedSeed);
    } catch (err) {
      console.error('[Electron GMP] Failed to auto-start GMP Node:', err.message);
    }
  }

  // Electron grants every permission by default; allow only what calls need.
  const ALLOWED_PERMISSIONS = new Set(['media', 'clipboard-sanitized-write']);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) =>
    ALLOWED_PERMISSIONS.has(permission)
  );

  setupIPC();
  registerShortcuts();

  mainWindow = createMainWindow();

  // System tray
  tray = createTray(() => mainWindow, store, () => {
    isQuitting = true;
    app.quit();
  });
  // The window was created with the chosen icon; tray and dock follow it.
  if (currentIconVariant() !== AppIcons.DEFAULT) applyAppIcon();

  // No auto-updater: GhostLink does not update itself or contact an update
  // feed (removed for RC1). New versions are on the project's releases page.

  // Set auto-launch from saved preference
  if (store.get('autoLaunch')) {
    setAutoLaunch(true);
  }

  // macOS: re-create window on dock click
  app.on('activate', () => {
    if (!mainWindow) {
      mainWindow = createMainWindow();
    } else {
      mainWindow.show();
    }
  });
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  stopGMPNode();
  globalShortcut.unregisterAll();
  destroyTray(tray);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

/* ─── Prevent navigation to external URLs inside the app ────── */
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (navEvent, url) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch (_e) {
      navEvent.preventDefault();
      return;
    }
    if (parsed.protocol !== 'file:') {
      navEvent.preventDefault();
      openExternalIfSafe(url);
    }
  });

  // Nothing in this app embeds a webview, and an attached one would not
  // inherit the window's webPreferences hardening.
  contents.on('will-attach-webview', (attachEvent) => {
    attachEvent.preventDefault();
  });
});
