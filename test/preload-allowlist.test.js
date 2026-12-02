'use strict';
/**
 * electron/src/preload.js allowlists: the removed Ghost Mesh side-transport
 * (ghostmesh-*) and auto-updater (install-update, update-*) channels are
 * refused by secureInvoke / secureSend / secureOn, and no API for them is
 * exposed on window.ghostlink. Positive control on the same helpers: a
 * remaining channel of each kind still reaches ipcRenderer.
 *
 * The real preload source runs against a mocked 'electron' module; the three
 * helpers are read back from the same scope (they are not exported).
 *
 * Run: node test/preload-allowlist.test.js [path/to/preload.js]
 *   (the optional path runs the same checks against an older preload, e.g.
 *    `git show 4265db6^:electron/src/preload.js > /tmp/p.js`, as the A side)
 */
const fs = require('fs');
const path = require('path');

const file = process.argv[2] || path.join(__dirname, '..', 'electron', 'src', 'preload.js');
const src = fs.readFileSync(file, 'utf8');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`  ✓ ${m}`); } else { fail++; console.error(`  ✗ ${m}`); } };

const calls = { invoke: [], send: [], on: [] };
let exposed = null;
const electron = {
  contextBridge: { exposeInMainWorld: (_k, api) => { exposed = api; } },
  ipcRenderer: {
    invoke: (ch, ...a) => { calls.invoke.push(ch); return Promise.resolve({ ch, a }); },
    send: (ch) => { calls.send.push(ch); },
    on: (ch) => { calls.on.push(ch); },
    removeListener: () => {},
  },
};
const fakeRequire = (m) => { if (m === 'electron') return electron; throw new Error(`unexpected require ${m}`); };
const fakeWindow = { addEventListener: () => {} };
const helpers = new Function('require', 'process', 'window', `${src}\nreturn { secureInvoke, secureSend, secureOn };`)(fakeRequire, { platform: 'linux', versions: process.versions }, fakeWindow);

const REMOVED_INVOKE = ['ghostmesh-start-server', 'ghostmesh-stop-server', 'ghostmesh-dial', 'ghostmesh-send', 'ghostmesh-close'];
const REMOVED_SEND = ['install-update'];
const REMOVED_ON = ['ghostmesh-peer-connected', 'ghostmesh-data', 'ghostmesh-peer-disconnected', 'update-available', 'update-downloaded', 'update-error'];

(async () => {
  console.log(`\n=== ${path.relative(process.cwd(), file)} ===`);
  console.log('--- positive controls: remaining channels reach ipcRenderer ---');
  const st = await helpers.secureInvoke('secure-storage-status');
  ok(st && st.ch === 'secure-storage-status' && calls.invoke.includes('secure-storage-status'), 'control: secureInvoke("secure-storage-status") reaches ipcRenderer.invoke');
  helpers.secureSend('minimize');
  ok(calls.send.includes('minimize'), 'control: secureSend("minimize") reaches ipcRenderer.send');
  ok(typeof helpers.secureOn('deep-link', () => {}) === 'function' && calls.on.includes('deep-link'), 'control: secureOn("deep-link") subscribes and returns an unsubscribe');
  ok(exposed && exposed.secureStorage && typeof exposed.secureStorage.status === 'function', 'control: window.ghostlink.secureStorage.status is still exposed');

  console.log('--- removed channels are refused ---');
  for (const ch of REMOVED_INVOKE) {
    let err = null;
    try { await helpers.secureInvoke(ch); } catch (e) { err = e; }
    ok(err && /Blocked IPC invoke/.test(err.message) && !calls.invoke.includes(ch), `invoke "${ch}" rejected by the allowlist`);
  }
  for (const ch of REMOVED_SEND) {
    helpers.secureSend(ch);
    ok(!calls.send.includes(ch), `send "${ch}" dropped by the allowlist`);
  }
  for (const ch of REMOVED_ON) {
    const r = helpers.secureOn(ch, () => {});
    ok(r === undefined && !calls.on.includes(ch), `subscribe "${ch}" refused by the allowlist`);
  }

  console.log('--- no API for them on window.ghostlink ---');
  for (const k of ['ghostMesh', 'onUpdateAvailable', 'onUpdateDownloaded', 'onUpdateError', 'installUpdate', 'invoke', 'send']) {
    ok(exposed && !(k in exposed), `window.ghostlink.${k} is not exposed`);
  }

  if (!process.argv[2]) {
    console.log('--- no updater left in the desktop source or build config ---');
    const root = path.join(__dirname, '..');
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'electron', 'package.json'), 'utf8'));
    ok(pkg.dependencies && 'electron-store' in pkg.dependencies, 'control: electron/package.json dependencies are readable (electron-store present)');
    ok(!('electron-updater' in (pkg.dependencies || {})) && !('electron-updater' in (pkg.devDependencies || {})), 'electron/package.json does not depend on electron-updater');
    // publish: null stops electron-builder writing resources/app-update.yml even
    // if a repository field or GH_TOKEN appears later (PublishManager getPublishConfigs).
    ok(pkg.build && 'publish' in pkg.build && pkg.build.publish === null, 'electron-builder config has "publish": null (no app-update.yml, no feed)');
    ok(!fs.existsSync(path.join(root, 'electron', 'src', 'updater.js')), 'electron/src/updater.js is removed');
    const main = fs.readFileSync(path.join(root, 'electron', 'src', 'main.js'), 'utf8');
    ok(/require\('\.\/tray'\)/.test(main), 'control: main.js source is readable (requires ./tray)');
    ok(!/electron-updater|require\('\.\/updater'\)|initUpdater|quitAndInstall|install-update/.test(main), 'main.js has no updater require, init or install-update handler');
  }

  console.log(`\nResults: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
