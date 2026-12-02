/**
 * HostLinkKeeper — M6-1c-fix-3a ("BLOCKING THE SECOND HOST", TASKS.md).
 *
 * Unattended hosts run GMP_MIN_PEERS 0: the bootstrap ladder tries the other
 * listed hosts once at start-up and never again. If the link between two
 * public peers then drops, neither redials, and their clients sit in two
 * halves of the mesh until a host restarts — with every host's logs looking
 * healthy. This is the slow, quiet "link to the other bootstrap hosts" timer,
 * separate from minPeers:
 *
 *   - runs only on a node that is itself listed with the bootstrap role
 *     (an ordinary client never dials the hosts on this timer);
 *   - every intervalMs, checks each OTHER listed bootstrap host; never
 *     itself, never a host without the bootstrap role (a relay- or
 *     storage-only host must not learn this node's identity);
 *   - an unlinked host gets one WARN ("not-linked") when it becomes unlinked,
 *     then one dial per backoff step (doubling to maxBackoffMs), so a dead
 *     host costs a few quiet dials an hour, not the old ~20,000 log lines a
 *     day; an info line ("relinked") says when it is linked again.
 *
 * Metadata: the keeper only dials hosts the operator listed, from a host the
 * operator runs, over the same authenticated GMP link a bootstrap dial uses.
 * It reveals nothing a host-to-host link did not already reveal.
 */
import logger from './logger.js';
import { loadPublicPeers } from './public-peer-list.js';
import type { GMPNodeLike, PublicPeerEntry } from './types.js';

interface HostState {
  linked: boolean;
  /** When this host was first seen unlinked in the current episode. */
  downSince: number | null;
  nextTryAt: number;
  backoffMs: number;
  dialing: boolean;
}

export interface HostLinkKeeperOptions {
  /** 0 disables the keeper. */
  intervalMs: number;
  maxBackoffMs: number;
  dialTimeoutMs: number;
  /** Where the public-peer list is read from; read again on every tick. */
  publicPeersPath: () => string | null;
  now?: () => number;
}

export class HostLinkKeeper {
  private node: GMPNodeLike;
  private opts: HostLinkKeeperOptions;
  private hosts = new Map<string, HostState>();
  private timer: NodeJS.Timeout | null = null;
  private now: () => number;

  constructor(node: GMPNodeLike, opts: HostLinkKeeperOptions) {
    this.node = node;
    this.opts = opts;
    this.now = opts.now ?? Date.now;
  }

  start(): void {
    if (this.timer || !(this.opts.intervalMs > 0)) return;
    this.timer = setInterval(() => { void this.tick(); }, this.opts.intervalMs);
    if (this.timer.unref) this.timer.unref();
    void this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private self(): string | null {
    return this.node.identity ? this.node.identity.nodeIdHex : null;
  }

  /** The other listed bootstrap hosts, or [] when this node is not one of them. */
  private others(): PublicPeerEntry[] {
    const me = this.self();
    if (!me) return [];
    let list: PublicPeerEntry[];
    try { list = loadPublicPeers(this.opts.publicPeersPath() || undefined); } catch { return []; }
    const bootstrap = list.filter((p) => p.roles.includes('bootstrap'));
    if (!bootstrap.some((p) => p.nodeId === me)) return [];
    return bootstrap.filter((p) => p.nodeId !== me);
  }

  private linked(nodeId: string): boolean {
    const l = this.node.getLinkByNodeId(nodeId) as { state?: string; isVirtual?: boolean } | null;
    return !!l && l.state !== 'closed' && !l.isVirtual;
  }

  /** One pass. Exposed for tests; normally driven by the interval. */
  async tick(): Promise<void> {
    const me = this.self();
    const others = this.others();
    const seen = new Set<string>();
    for (const p of others) {
      seen.add(p.nodeId);
      const st = this.hosts.get(p.nodeId) ?? { linked: false, downSince: null, nextTryAt: 0, backoffMs: this.opts.intervalMs, dialing: false };
      this.hosts.set(p.nodeId, st);
      const short = p.nodeId.slice(0, 16);
      if (this.linked(p.nodeId)) {
        if (st.downSince !== null) {
          logger.info('host-links', 'relinked', `Bootstrap host ${short}… linked again after ${Math.round((this.now() - st.downSince) / 1000)} s`, { nodeId: short, self: me?.slice(0, 16) });
        }
        st.linked = true;
        st.downSince = null;
        st.backoffMs = this.opts.intervalMs;
        st.nextTryAt = 0;
        continue;
      }
      if (st.downSince === null) {
        st.downSince = this.now();
        st.linked = false;
        logger.warn('host-links', 'not-linked', `Bootstrap host ${short}… is listed but not linked; redialling it (clients of the two hosts cannot reach each other until it is)`, { nodeId: short, self: me?.slice(0, 16), address: p.address, port: p.port });
      }
      if (st.dialing || this.now() < st.nextTryAt) continue;
      st.dialing = true;
      void this.dial(p, st).finally(() => { st.dialing = false; });
    }
    for (const id of [...this.hosts.keys()]) if (!seen.has(id)) this.hosts.delete(id);
  }

  private async dial(p: PublicPeerEntry, st: HostState): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.opts.dialTimeoutMs);
    try {
      await this.node.dial(p.address, p.port, {
        tls: p.tls === true || p.port === 443,
        nodeId: p.nodeId,
        signal: controller.signal,
        infrastructure: { operator: p.operator ?? null },
      });
    } catch (e: unknown) {
      const err = e as Error;
      st.nextTryAt = this.now() + st.backoffMs;
      logger.debug('host-links', 'dial-failed', `Bootstrap host ${p.nodeId.slice(0, 16)}… not reached; next try in ${Math.round(st.backoffMs / 1000)} s`, {
        nodeId: p.nodeId.slice(0, 16), self: this.self()?.slice(0, 16), error: err && err.message ? err.message : String(e), nextInMs: st.backoffMs,
      });
      st.backoffMs = Math.min(this.opts.maxBackoffMs, st.backoffMs * 2);
    } finally {
      clearTimeout(timer);
    }
  }

  /** For status and tests. */
  status(): Array<{ nodeId: string; linked: boolean; downForMs: number | null; nextTryInMs: number }> {
    const t = this.now();
    return [...this.hosts.entries()].map(([nodeId, s]) => ({ nodeId, linked: s.linked, downForMs: s.downSince === null ? null : t - s.downSince, nextTryInMs: Math.max(0, s.nextTryAt - t) }));
  }
}
