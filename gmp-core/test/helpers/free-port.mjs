/**
 * A TCP port a test can hand to a node before the node starts (when the port
 * must be known up front: a peer list written before start, a configured
 * public port). Where the port can be read back after start, bind :0 instead.
 *
 * Why not `listen(0)` then close: that returns a port from the OS ephemeral
 * range (Linux 32768-60999), the same range every other suite's :0 binds draw
 * from. The suites run in parallel (run-all.mjs), so between the close and the
 * node's own bind another suite can be given the same port: CI saw
 * `EADDRINUSE :::42485` that way. A port picked at random below the ephemeral
 * range is never handed out by a :0 bind, and it is checked free the way a
 * node binds it (all interfaces, dual stack).
 */
import net from 'net';

// Below the ephemeral ranges of Linux (32768+), macOS and Windows (49152+),
// above the registered services most machines run.
const RANGE_LOW = 20000;
const RANGE_HIGH = 32000;
const given = new Set(); // never the same port twice in one process

const bindable = (candidate) => new Promise((resolve) => {
  const s = net.createServer();
  s.once('error', () => resolve(false));
  s.listen({ port: candidate, exclusive: true }, () => s.close(() => resolve(true)));
});

export async function freePort() {
  for (let i = 0; i < 500; i++) {
    const candidate = RANGE_LOW + Math.floor(Math.random() * (RANGE_HIGH - RANGE_LOW));
    if (given.has(candidate)) continue;
    if (await bindable(candidate)) {
      given.add(candidate);
      return candidate;
    }
  }
  throw new Error(`no free port found in ${RANGE_LOW}-${RANGE_HIGH}`);
}
