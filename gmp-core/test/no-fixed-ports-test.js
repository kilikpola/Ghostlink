/**
 * No test binds a fixed port (task H3). Fixed ports made two runs of the suite
 * collide (EADDRINUSE: 49500, 49520, 49600, 49810, 49966, 47431 ...) and made a
 * single run depend on whatever else the machine was doing. Tests bind :0 and
 * read the real port back, or switch the server off.
 *
 * Scanned: gmp-core/test and the root test/ directory, helpers included. A
 * literal port is flagged in a binding position: `port:` / `*_PORT` options,
 * `listen(N)`, `startServer(N)`, `startBridge(m, N)`, `connect(N, ...)` and
 * `ws://localhost:N` / `ws://127.0.0.1:N`. Data that only names a port (an
 * `address:` + `port:` pair, a payload field) is not a binding; any other
 * literal needs `// port-literal: <why it is never bound>` on its line.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { absenceAsserter } from './helpers/assert-absent.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..', '..');
let passed = 0, failed = 0;
const ok = (c, m) => { if (c) { passed++; console.log(`  ✓ ${m}`); } else { failed++; console.error(`  ✗ ${m}`); } };
const { assertAbsent } = absenceAsserter(ok);

const PORT = String.raw`[1-9]\d{2,4}`;
const BINDING = new RegExp([
  String.raw`\b(?:port|[A-Z_]*PORT|basePort|hubPort)\s*[:=]\s*['"]?${PORT}\b`,
  String.raw`\.listen\(\s*${PORT}\b`,
  String.raw`\bstartServer\(\s*${PORT}\b`,
  String.raw`\bstartBridge\([^,()]*,\s*${PORT}\b`,
  String.raw`\.connect\(\s*${PORT}\s*,`,
  String.raw`wss?://(?:localhost|127\.0\.0\.1|\[::1\]):${PORT}\b`,
].join('|'));
/** A documented exemption: the marker plus a reason of some length. */
const exempt = (line) => /\/\/ port-literal: .{10,}/.test(line);
const isData = (line) => /\baddress\s*:/.test(line);
export function fixedPorts(text) {
  const found = [];
  text.split('\n').forEach((line, i) => {
    if (/^\s*(\*|\/\/|\/\*)/.test(line)) return; // comments describe, they do not bind
    if (BINDING.test(line) && !isData(line) && !exempt(line)) found.push(`${i + 1}: ${line.trim().slice(0, 100)}`);
  });
  return found;
}

const files = [];
for (const dir of ['gmp-core/test', 'gmp-core/test/helpers', 'test', 'test/helpers']) {
  const abs = path.join(repo, dir);
  if (!fs.existsSync(abs)) continue;
  for (const f of fs.readdirSync(abs)) if (/\.(m?js|cjs)$/.test(f) && f !== path.basename(fileURLToPath(import.meta.url))) files.push(path.join(abs, f));
}

console.log('\n=== the matcher ===');
const PLANTED = [
  "const nodeA = createGMPNode({ port: 49700 });",
  "  GMP_METRICS_PORT: 9090,",
  "const BRIDGE_PORT = 3211;",
  "const { wss } = await startBridge(null, 3009, '127.0.0.1');",
  "socket.connect(49604, '127.0.0.1', resolve);",
  "const ws = new WebSocket('ws://localhost:3009');",
  "metrics.startServer(19099);",
  "server.listen(8080);",
  "const PORT = 31993; // port-literal: x",
];
ok(PLANTED.every((l) => fixedPorts(l).length === 1), `control: every planted fixed port is found (${PLANTED.length}, including a marker with no real reason)`);
const ALLOWED = [
  "const nodeA = createGMPNode({ port: 0 });",
  "  GMP_METRICS_PORT: 0,",
  "const { wss, port } = await startBridge(null, 0, '127.0.0.1');",
  "peerObservedAddress: { address: '127.0.0.1', port: nodeA.port },",
  "{ address: '8.8.8.8', port: 49500 },",
  "const HOST = 'h.example', PORT = 58516; // port-literal: a remote peer, dialled, never bound",
  " * 1. Basic connection: two nodes, A listens on 49500, B dials A",
];
ok(ALLOWED.every((l) => fixedPorts(l).length === 0), 'control: :0, read-back ports, address data, documented exemptions and comments are not flagged');

console.log('\n=== the tests ===');
const offenders = files.map((f) => ({ f: path.relative(repo, f), hits: fixedPorts(fs.readFileSync(f, 'utf8')) })).filter((x) => x.hits.length);
assertAbsent({
  channel: 'fixed-port scan of every test file',
  controlMessage: 'a planted fixed port in a copy of a real test file is found',
  control: () => fixedPorts(fs.readFileSync(files[0], 'utf8') + "\nconst nodeZ = createGMPNode({ port: 49999 });\n").length === fixedPorts(fs.readFileSync(files[0], 'utf8')).length + 1,
  absent: () => offenders.length === 0,
  message: `no fixed port in ${files.length} test files${offenders.length ? `:\n${offenders.map((o) => `    ${o.f}\n      ${o.hits.join('\n      ')}`).join('\n')}` : ''}`,
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
