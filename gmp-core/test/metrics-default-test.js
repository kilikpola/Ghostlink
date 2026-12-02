/**
 * The local metrics server (/metrics, POST /rotate-key on 127.0.0.1) is off by
 * default in the desktop client and kept for hosts (task H3).
 *
 *   1. electronManagerOptions(): a started client runs no metrics server.
 *   2. GMP_METRICS_PORT 0 means off (it used to fall through to 9090).
 *   3. GMP_METRICS_PORT in the environment still turns it on in the client.
 *   4. Control: public peer, storage peer and the CLI node keep the default port.
 */
import './helpers/isolate-data.mjs'; // must stay first: keeps state out of gmp-core/data
import fs from 'fs';
import os from 'os';
import path from 'path';

const { GMPNodeManager } = await import('../dist/gmp-node-manager.js');
const { electronManagerOptions, cliManagerOptions, storagePeerManagerOptions } = await import('../dist/entry-points.js');
const { MemoryNetwork, MemoryTransport } = await import('../dist/transport/memory-transport.js');
const metrics = (await import('../dist/metrics.js')).default;
const { DEFAULTS } = await import('../dist/config-defaults.js');

let passed = 0, failed = 0;
const ok = (c, m) => { if (c) { passed++; console.log(`  ✓ ${m}`); } else { failed++; console.error(`  ✗ ${m}`); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h3-metrics-'));
process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ } });
// The suite helper sets GMP_METRICS_PORT=0 for every test; this one is about
// the defaults, so it clears it.
delete process.env.GMP_METRICS_PORT;
let n = 0;
const base = () => ({ GMP_PORT: 0, disableBootstrap: true, GMP_LAN_DISCOVERY: false, storeForward: false, transport: new MemoryTransport(new MemoryNetwork()), dataDir: path.join(tmp, String(++n)) });
// A server object exists from startServer() on; its listen completes asynchronously.
const running = () => metrics.server !== null && metrics.server !== undefined;

console.log('\n=== 1. the desktop client ===');
{
  const opts = electronManagerOptions({ seedPhrase: 'h3 metrics electron client', ratchets: { memoryOnly: 'test' } });
  const m = new GMPNodeManager({ ...opts, ...base() });
  ok(m.config.GMP_METRICS_PORT === 0, `the client resolves GMP_METRICS_PORT 0 (off) (got ${m.config.GMP_METRICS_PORT})`);
  await m.start();
  ok(!!m.node, 'control: the client node started');
  ok(!running(), `no metrics server is running (server ${metrics.server ? `listening on ${JSON.stringify(metrics.server.address())}` : 'absent'})`);
  await m.stop();
}

console.log('\n=== 2. GMP_METRICS_PORT 0 is off, not 9090 ===');
{
  const m = new GMPNodeManager({ seedPhrase: 'h3 metrics zero', GMP_METRICS_PORT: 0, ...base() });
  await m.start();
  ok(!running(), `a manager started with GMP_METRICS_PORT 0 runs no metrics server (server ${metrics.server ? JSON.stringify(metrics.server.address()) : 'absent'})`);
  await m.stop();
}

console.log('\n=== 3. the environment still wins in the client ===');
{
  const opts = electronManagerOptions({ seedPhrase: 'x', env: { GMP_METRICS_PORT: '9191' } }); // port-literal: an env value handed to the options builder, nothing starts
  ok(!('GMP_METRICS_PORT' in opts), 'with GMP_METRICS_PORT set in the environment the client sets none of its own');
  ok(electronManagerOptions({ seedPhrase: 'x', env: {} }).GMP_METRICS_PORT === 0, 'control: without it, the client sets 0');
}

console.log('\n=== 4. hosts and the CLI node keep it ===');
{
  const pub = new GMPNodeManager({ ...cliManagerOptions({ seedPhrase: 'h3 pub', isPublic: true, env: {}, configuredPort: 0 }), ...base(), GMP_PORT: 0 });
  const storage = new GMPNodeManager({ ...storagePeerManagerOptions({ seedPhrase: 'h3 storage' }), ...base() });
  const cli = new GMPNodeManager({ ...cliManagerOptions({ seedPhrase: 'h3 cli', isPublic: false, env: {}, configuredPort: 0 }), ...base(), GMP_PORT: 0 });
  ok([pub, storage, cli].every((m) => m.config.GMP_METRICS_PORT === DEFAULTS.GMP_METRICS_PORT && DEFAULTS.GMP_METRICS_PORT > 0),
    `public peer, storage peer and CLI node resolve the default metrics port ${DEFAULTS.GMP_METRICS_PORT} (not started here)`);
}

console.log(`\nResults: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
