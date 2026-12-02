/**
 * A10 (docs/ROADMAP.md): Settings → Security states the live connection, not
 * a stored setting ("Connection: WebRTC" showed while on Ghost Mesh).
 * Run with: node test/security-rows.test.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
let failures = 0;
const t = (name, fn) => { try { fn(); console.log('  ok  ' + name); } catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); } };

let securityRows = null;
t('securityRows is a top-level function', () => {
  const m = /^function securityRows\b[\s\S]*?^\}/m.exec(html);
  assert.ok(m, 'index.html declares function securityRows');
  securityRows = new Function(`${m[0]}; return securityRows;`)();
});
const conn = (state) => securityRows(state).find((r) => r.label === 'Connection').value;

t('bridge not up yet: says so', () => {
  assert.strictEqual(conn({ bridgeReachable: null, meshStatus: null }), 'Starting…');
  assert.strictEqual(conn({ bridgeReachable: false, meshStatus: null }), 'Not connected');
});
t('bridge up: Ghost Mesh with the live peer count', () => {
  assert.strictEqual(conn({ bridgeReachable: true, meshStatus: { peersConnected: 0 } }), 'Ghost Mesh · no mesh peers yet');
  assert.strictEqual(conn({ bridgeReachable: true, meshStatus: { peersConnected: 1 } }), 'Ghost Mesh · 1 peer');
  assert.strictEqual(conn({ bridgeReachable: true, meshStatus: { peersConnected: 3 } }), 'Ghost Mesh · 3 peers');
});
t('key exchange names what A9 does', () => {
  assert.match(securityRows({}).find((r) => r.label === 'Key Exchange').value, /ECDH P-256 · HKDF with updated peers/);
});
t('the settings screen uses it, and no longer renders the stored p2pRelay', () => {
  assert.ok(/\$\{securityRows\(\{ bridgeReachable, meshStatus \}\)\.map\(/.test(html));
  assert.ok(!/value: settings\.p2pRelay/.test(html));
  assert.ok(/value: settings\.p2pRelay/.test('{ label: "Connection", value: settings.p2pRelay, icon: "globe" }'), 'control');
});
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
