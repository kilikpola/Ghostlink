/**
 * The packaged app does not update itself (RC1: auto-updater removed).
 *
 * A COPY of the packaged build is launched with everything an update check
 * needs planted: resources/app-update.yml pointing at a local generic feed,
 * and APPIMAGE set (the Linux updater only runs inside an AppImage). The
 * local feed records every request. The app must make zero.
 *
 * Positive control, same probe: `--control <dir>` runs it against a build
 * that still has electron-updater (e.g. a copy of a pre-removal
 * electron/dist/linux-unpacked) and requires a request for latest-linux.yml.
 * Without --control the control is a reported skip, never a pass.
 *
 * Static checks on the build's app.asar: no electron-updater module, no
 * src/updater.js, no "electron-updater" require in main.js, and no
 * app-update.yml shipped in resources/.
 *
 * Private D-Bus, no Secret Service, throwaway config (never the user's).
 * Run: node test/electron-no-updater.test.mjs [--build <dir>] [--control <dir>]
 */
import fs from 'fs';
import http from 'http';
import path from 'path';
import { spawn, execFileSync, spawnSync } from 'child_process';
import { unpackedDir, privateBus, shortTmp, sleep } from './helpers/electron-app.mjs';

let passed = 0, failed = 0;
const ok = (c, m) => { if (c) { passed++; console.log(`  ✓ ${m}`); } else { failed++; console.error(`  ✗ ${m}`); } };
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const build = path.resolve(arg('--build') || unpackedDir);
const control = arg('--control') && path.resolve(arg('--control'));

if (!fs.existsSync(path.join(build, 'ghostlink-desktop'))) { console.log(`  ~ no packaged build at ${build} — skipped`); process.exit(0); }
const missing = ['dbus-daemon', 'dbus-send'].filter((t) => spawnSync('which', [t]).status !== 0);
if (missing.length) { console.log(`  ~ skipped (missing ${missing.join(', ')})`); process.exit(0); }

/** Files in an asar archive (header only; no extraction). */
function asarFiles(asarPath) {
  const b = fs.readFileSync(asarPath);
  const header = JSON.parse(b.subarray(16, 16 + b.readUInt32LE(12)).toString());
  const out = [];
  const walk = (node, pre) => { for (const [k, v] of Object.entries(node.files || {})) { const p = `${pre}/${k}`; out.push(p); if (v.files) walk(v, p); } };
  walk(header, '');
  return { files: out, read: (rel) => { const parts = rel.split('/'); let n = header; for (const p of parts) n = n.files[p]; const base = 8 + b.readUInt32LE(4); return b.subarray(base + Number(n.offset), base + Number(n.offset) + n.size).toString(); } };
}

/** Launch a copy of `dir` with a planted feed; return the feed's requests and the updater log lines. */
async function probe(dir) {
  const root = shortTmp('gl-nu-');
  execFileSync('cp', ['-a', dir, path.join(root, 'pk')]);
  const reqs = [];
  const srv = http.createServer((q, r) => { reqs.push(q.url); r.statusCode = 404; r.end(); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  fs.writeFileSync(path.join(root, 'pk/resources/app-update.yml'),
    `provider: generic\nurl: http://127.0.0.1:${srv.address().port}/\nupdaterCacheDirName: ghostlink-desktop-updater\n`);
  const env = { ...process.env };
  for (const k of ['ELECTRON_RUN_AS_NODE', 'DBUS_SESSION_BUS_ADDRESS', 'XDG_RUNTIME_DIR', 'WAYLAND_DISPLAY', 'DISPLAY']) delete env[k];
  const bus = privateBus(root, { secretService: false });
  Object.assign(env, bus.env, {
    XDG_CONFIG_HOME: path.join(root, 'config'), GMP_DATA_DIR: path.join(root, 'gmp'),
    GMP_PUBLIC_PEERS_PATH: path.join(root, 'peers.json'), ELECTRON_ENABLE_LOGGING: '1',
    APPIMAGE: path.join(root, 'GhostLink-planted.AppImage'),
  });
  fs.writeFileSync(env.GMP_PUBLIC_PEERS_PATH, '[]');
  const child = spawn(path.join(root, 'pk/ghostlink-desktop'), ['--ozone-platform=headless'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
  // The removed updater checked 5 s after launch; give it three times that.
  await sleep(15000);
  const alive = child.exitCode === null;
  child.kill('SIGTERM'); await sleep(3000); try { child.kill('SIGKILL'); } catch {}
  srv.close(); bus.stop();
  fs.rmSync(root, { recursive: true, force: true });
  return { reqs, alive, updaterLines: log.split('\n').filter((l) => /\[Updater\]/.test(l)).map((l) => l.slice(0, 160)) };
}

console.log(`\n=== static: ${path.relative(process.cwd(), build)} ===`);
const asar = asarFiles(path.join(build, 'resources/app.asar'));
const nm = asar.files.filter((f) => /^\/node_modules\/[^/]+$/.test(f)).map((f) => f.slice('/node_modules/'.length));
ok(nm.includes('electron-store'), `control: the asar listing sees packaged modules (electron-store among ${nm.length})`);
ok(!nm.includes('electron-updater'), 'app.asar has no node_modules/electron-updater');
ok(!asar.files.includes('/src/updater.js') && asar.files.includes('/src/main.js'), 'app.asar has src/main.js but no src/updater.js');
ok(!/electron-updater|require\(['"]\.\/updater['"]\)/.test(asar.read('src/main.js')), 'packaged main.js requires neither electron-updater nor ./updater');
ok(!fs.existsSync(path.join(build, 'resources/app-update.yml')), 'no app-update.yml shipped in resources/');

if (control) {
  console.log(`\n=== positive control (pre-removal build): ${control} ===`);
  const c = await probe(control);
  console.log(`    requests=${JSON.stringify(c.reqs)}\n    ${c.updaterLines.join('\n    ')}`);
  ok(c.reqs.some((u) => u.startsWith('/latest-linux.yml')), 'control: the same probe sees the pre-removal build request latest-linux.yml');
} else {
  console.log('\n  ~ positive control skipped (pass --control <pre-removal build dir>)');
}

console.log(`\n=== probe: ${path.relative(process.cwd(), build)} with a planted feed + app-update.yml + APPIMAGE ===`);
const r = await probe(build);
console.log(`    requests=${JSON.stringify(r.reqs)}`);
ok(r.alive, 'the app was still running when the 15 s window closed (it did not just crash)');
ok(r.reqs.length === 0, `zero requests to the planted feed (${r.reqs.length})`);
ok(r.updaterLines.length === 0, `no [Updater] log lines (${r.updaterLines.length})`);

console.log(`\n=== ${passed} passed, ${failed} failed ===`);
process.exit(failed ? 1 : 0);
