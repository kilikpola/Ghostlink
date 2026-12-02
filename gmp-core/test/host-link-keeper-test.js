/**
 * M6-1c-fix-3a (TASKS.md "BLOCKING THE SECOND HOST"): public peers keep
 * their links to the other listed bootstrap hosts.
 *
 * Unattended hosts run GMP_MIN_PEERS 0, so the bootstrap ladder never
 * retries: if the link between two public peers dropped, neither redialled
 * and their clients sat in two halves of the mesh until a restart. The
 * HostLinkKeeper is a slow, quiet timer, separate from minPeers, run only by
 * nodes that are themselves listed as bootstrap hosts.
 *
 *  1. control: keeper off -> a killed host-host link stays down
 *  2. keeper on -> re-linked within a bounded time, no restart; logged once
 *  3. an ordinary client (not listed) never runs the keeper
 *  4. a dead listed host: backoff, one "not linked" line, no flood
 *  5. never dials itself; never dials a listed host without the bootstrap role
 *
 * Run: node test/host-link-keeper-test.js
 */

import './helpers/isolate-data.mjs'; // must stay first: keeps state out of gmp-core/data
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { createGMPNode } from '../dist/node-factory.js';
import { DEFAULTS } from '../dist/config.js';
import { MemoryNetwork, MemoryTransport } from '../dist/transport/memory-transport.js';
import logger from '../dist/logger.js';

let passed = 0, failed = 0;
function assert(c, m) { if (c) { passed++; process.stdout.write(`  ✓ ${m}\n`); } else { failed++; process.stdout.write(`  ✗ ${m}\n`); } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Watch the keeper's log events (component 'host-links').
const events = [];
for (const level of ['info', 'warn', 'debug']) {
  const orig = logger[level].bind(logger);
  logger[level] = (component, event, msg, meta) => { if (component === 'host-links') events.push({ level, event, meta }); return orig(component, event, msg, meta); };
}
console.log = () => {}; // keep the JSON log lines out of the test output
const say = (...a) => process.stdout.write(a.join(' ') + '\n');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gmp-hostlinks-'));
process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ } });
let n = 0;
const nodes = [];

async function host(network, seed, cfg = {}) {
  const node = createGMPNode({ config: { ...DEFAULTS, GMP_MIN_PEERS: 0, ...cfg }, dataDir: path.join(tmp, `n${n++}`), port: 0, transport: new MemoryTransport(network), isPublicPeer: true, disableBootstrap: true });
  node.on('error', () => {});
  nodes.push(node);
  await node.loadIdentity(seed);
  return node;
}
function peersFile(entries) {
  const f = path.join(tmp, `peers-${n++}.json`);
  fs.writeFileSync(f, JSON.stringify(entries.map((e) => ({ address: 'memory', addedAt: 0, lastVerified: 0, roles: ['bootstrap'], ...e }))));
  return f;
}
const linked = (a, b) => !!a.getLinkByNodeId(b.identity.nodeIdHex);
async function waitFor(pred, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (pred()) return Date.now() - t0; await sleep(25); } return null; }

const INTERVAL = 200;

async function pair(cfg) {
  const network = new MemoryNetwork();
  const a = await host(network, `hostlinks a ${n}`, cfg);
  const b = await host(network, `hostlinks b ${n}`, cfg);
  // listen() starts the keeper, so the list must be in place before it.
  const listen = async (x) => { await x.listen(); };
  a.bootstrap.publicPeersPath = b.bootstrap.publicPeersPath = path.join(tmp, `pp-${n++}.json`);
  await listen(a); await listen(b);
  fs.writeFileSync(a.bootstrap.publicPeersPath, JSON.stringify([a, b].map((x) => ({ address: 'memory', port: x.port, nodeId: x.identity.nodeIdHex, roles: ['bootstrap'], addedAt: 0, lastVerified: 0 }))));
  return { network, a, b };
}

async function testControl() {
  say('\n=== 1. control: keeper off, a killed host-host link stays down ===');
  const { a, b } = await pair({ GMP_HOST_LINK_INTERVAL_MS: 0 });
  await a.dial('memory', b.port, { nodeId: b.identity.nodeIdHex });
  assert(!!(await waitFor(() => linked(a, b) && linked(b, a), 2000)), 'control: the two hosts linked');
  a.getLinkByNodeId(b.identity.nodeIdHex).destroy(new Error('test: kill host link'));
  await waitFor(() => !linked(a, b) && !linked(b, a), 2000);
  const back = await waitFor(() => linked(a, b), 6 * INTERVAL);
  assert(back === null, `without the keeper the link stays down (${back === null ? 'still down' : `back in ${back} ms`}) — the bug`);
}

async function testRelink() {
  say('\n=== 2. keeper on: re-linked within a bounded time, without a restart ===');
  events.length = 0;
  const { a, b } = await pair({ GMP_HOST_LINK_INTERVAL_MS: INTERVAL, GMP_HOST_LINK_MAX_BACKOFF_MS: 1000 });
  assert(!!(await waitFor(() => linked(a, b) && linked(b, a), 3000)), 'the keeper links the two listed hosts on its own');
  const killedAt = Date.now();
  const link = a.getLinkByNodeId(b.identity.nodeIdHex);
  if (!link) { assert(false, 're-linked after a kill (never linked in the first place)'); return; }
  link.destroy(new Error('test: kill host link'));
  await waitFor(() => !linked(a, b), 2000);
  const back = await waitFor(() => linked(a, b) && linked(b, a), 3000);
  const bound = 2 * INTERVAL + DEFAULTS.GMP_BOOTSTRAP_DIAL_TIMEOUT_MS;
  assert(back !== null && Date.now() - killedAt <= bound, `re-linked ${Date.now() - killedAt} ms after the kill (bound ${bound} ms)`);
  assert(events.some((e) => e.event === 'not-linked' && e.level === 'warn'), 'a WARN line says a listed bootstrap host is not linked');
  await sleep(2 * INTERVAL); // the keeper notes the recovery on its next pass
  assert(events.some((e) => e.event === 'relinked'), 'and an info line says when it is linked again');
}

async function testClientsNeverRun() {
  say('\n=== 3. an ordinary client (not listed) never runs the keeper ===');
  events.length = 0;
  const network = new MemoryNetwork();
  const h = await host(network, 'hostlinks listed host', { GMP_HOST_LINK_INTERVAL_MS: INTERVAL });
  h.bootstrap.publicPeersPath = path.join(tmp, `pp-${n++}.json`);
  await h.listen();
  fs.writeFileSync(h.bootstrap.publicPeersPath, JSON.stringify([{ address: 'memory', port: h.port, nodeId: h.identity.nodeIdHex, roles: ['bootstrap'], addedAt: 0, lastVerified: 0 }]));
  const c = createGMPNode({ config: { ...DEFAULTS, GMP_MIN_PEERS: 0, GMP_HOST_LINK_INTERVAL_MS: INTERVAL }, dataDir: path.join(tmp, `n${n++}`), port: 0, transport: new MemoryTransport(network), disableBootstrap: true });
  c.on('error', () => {}); nodes.push(c);
  await c.loadIdentity('hostlinks ordinary client');
  c.bootstrap.publicPeersPath = h.bootstrap.publicPeersPath;
  await c.listen();
  await sleep(4 * INTERVAL);
  const clientDials = events.filter((e) => e.meta && e.meta.self === c.identity.nodeIdHex.slice(0, 16));
  assert(clientDials.length === 0, 'the client logged no keeper activity');
  assert(!linked(c, h), 'and was not linked to the host by any keeper');
  assert(events.length === 0 || events.every((e) => e.meta && e.meta.self !== c.identity.nodeIdHex.slice(0, 16)), 'control: events carry the node they came from');
}

async function testDeadHostBackoff() {
  say('\n=== 4. a dead listed host: backoff, one WARN, no flood ===');
  events.length = 0;
  const network = new MemoryNetwork();
  const h = await host(network, 'hostlinks alive', { GMP_HOST_LINK_INTERVAL_MS: 100, GMP_HOST_LINK_MAX_BACKOFF_MS: 800 });
  h.bootstrap.publicPeersPath = path.join(tmp, `pp-${n++}.json`);
  await h.listen();
  const gone = await host(network, 'hostlinks gone');
  await gone.listen();
  const dead = { port: gone.port, nodeId: crypto.randomBytes(64).toString('hex') };
  gone.close(); // its port read back, then closed: nothing listens there now
  fs.writeFileSync(h.bootstrap.publicPeersPath, JSON.stringify([
    { address: 'memory', port: h.port, nodeId: h.identity.nodeIdHex, roles: ['bootstrap'], addedAt: 0, lastVerified: 0 },
    { address: 'memory', port: dead.port, nodeId: dead.nodeId, roles: ['bootstrap'], addedAt: 0, lastVerified: 0 },
  ]));
  await sleep(3000);
  const tries = events.filter((e) => e.event === 'dial-failed').length;
  const warns = events.filter((e) => e.event === 'not-linked').length;
  // Every 100 ms with no backoff would be ~30 tries; doubling to 800 ms gives at most ~7.
  assert(tries >= 2 && tries <= 8, `dead host retried with backoff: ${tries} tries in 3 s (no backoff ≈ 30)`);
  assert(warns === 1, `one WARN for the dead host, not one per try (${warns})`);
}

async function testNeverSelfOrNonBootstrap() {
  say('\n=== 5. never itself; never a listed host without the bootstrap role ===');
  events.length = 0;
  const network = new MemoryNetwork();
  const h = await host(network, 'hostlinks self check', { GMP_HOST_LINK_INTERVAL_MS: 100 });
  const storage = await host(network, 'hostlinks storage only', { GMP_HOST_LINK_INTERVAL_MS: 0 });
  h.bootstrap.publicPeersPath = path.join(tmp, `pp-${n++}.json`);
  await h.listen(); await storage.listen();
  fs.writeFileSync(h.bootstrap.publicPeersPath, JSON.stringify([
    { address: 'memory', port: h.port, nodeId: h.identity.nodeIdHex, roles: ['bootstrap'], addedAt: 0, lastVerified: 0 },
    { address: 'memory', port: storage.port, nodeId: storage.identity.nodeIdHex, roles: ['storage'], operator: 'op-s', addedAt: 0, lastVerified: 0 },
  ]));
  await sleep(800);
  assert(!events.some((e) => e.meta && e.meta.nodeId === h.identity.nodeIdHex.slice(0, 16)), 'never tried to link to itself');
  assert(!linked(h, storage), 'never dialled the storage-only host (its identity must not reach it)');
}

async function main() {
  await testControl();
  await testRelink();
  await testClientsNeverRun();
  await testDeadHostBackoff();
  await testNeverSelfOrNonBootstrap();
  for (const x of nodes) { try { x.close(); } catch { /* closing */ } }
  say(`\nResults: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { say('FATAL', e.stack); process.exit(1); });
