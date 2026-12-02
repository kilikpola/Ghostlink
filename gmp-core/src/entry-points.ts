/**
 * What each production entry point passes to GMPNodeManager. Shared with
 * production-construction-test so tests build the shipped configuration.
 * Imports nothing else from gmp-core: GMP_DATA_DIR must be settled before
 * paths.ts is evaluated.
 */

import path from 'path';

type Env = Record<string, string | undefined>;

export type EntryPoint = 'cli' | 'public-peer' | 'storage-peer' | 'electron';

/** `gmp` (node) and `gmp public-peer`. Port: PORT (public peer only) > GMP_PORT > 49500. */
export function cliManagerOptions({ seedPhrase, isPublic, env, configuredPort }: {
  seedPhrase: string;
  isPublic: boolean;
  env: Env;
  configuredPort: number | undefined;
}): Record<string, unknown> {
  const options: Record<string, unknown> = { seedPhrase };
  if (isPublic) options.isPublicPeer = true;
  // The public peer measures itself: its host has no shell, and
  // these samples refine the global connection cap. An operator's own
  // GMP_RESOURCE_LOG_INTERVAL_MS (0 to silence it) wins.
  if (isPublic && env.GMP_RESOURCE_LOG_INTERVAL_MS === undefined) options.GMP_RESOURCE_LOG_INTERVAL_MS = 60_000;
  const fromEnv = isPublic && env.PORT ? parseInt(env.PORT, 10) : NaN;
  options.GMP_PORT = Number.isFinite(fromEnv) ? fromEnv : (configuredPort || 49500);
  return options;
}

/**
 * `gmp storage-peer`: blobs only, no bootstrap, no LAN beacons, no mailbox,
 * and no outbound connection of any kind (inboundOnly): it must never become
 * some other node's dialable direct peer, so it never appears in peer exchange.
 */
export function storagePeerManagerOptions({ seedPhrase }: { seedPhrase: string }): Record<string, unknown> {
  return {
    seedPhrase,
    GMP_STORAGE_ENABLED: true,
    GMP_LAN_DISCOVERY: false,
    disableBootstrap: true,
    inboundOnly: true,
    storeForward: false,
  };
}

/**
 * Electron main process. The chat node is ratchet-capable (R7): main.js passes
 * `ratchets` (a sealed store anchored in safeStorage, or memory-only with its
 * reason when the keyring is not usable); without it the node refuses to start.
 */
export function electronManagerOptions({ seedPhrase, ratchets, env = process.env }: { seedPhrase: string; ratchets?: unknown; env?: Env }): Record<string, unknown> {
  return {
    seedPhrase,
    ratchetCapable: true,
    ...(ratchets !== undefined ? { ratchets } : {}),
    // H3: no local metrics server in the desktop client by default. It served
    // /metrics and POST /rotate-key on 127.0.0.1:9090 to anything local that
    // passed its Host/Origin checks. Hosts (public peer, relay, storage) and
    // the CLI node keep it. GMP_METRICS_PORT in the environment still wins.
    ...(env.GMP_METRICS_PORT === undefined ? { GMP_METRICS_PORT: 0 } : {}),
  };
}

/**
 * GMP_DATA_DIR for a packaged Electron app (gmp-core's own data dir is
 * read-only there), or null to leave the environment alone. Apply before
 * importing other gmp-core modules.
 */
export function electronDataDir({ isPackaged, userDataPath, env }: {
  isPackaged: boolean;
  userDataPath: string;
  env: Env;
}): string | null {
  if (!isPackaged || env.GMP_DATA_DIR) return null;
  return path.join(userDataPath, 'gmp-data');
}
