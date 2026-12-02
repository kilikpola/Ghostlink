/**
 * index.html installContactVaultBeforeMount: what the renderer shows for each
 * secure-storage-status reply when the contact key itself opened.
 *
 * The real function text is pulled out of index.html and run with fakes for
 * window.ghostlink, localStorage and the contact-vault module, so this is the
 * shipped code, not a copy. The banner is the security indicator: a status
 * that is anything but available:true must show it, never stay silent.
 *
 * Run: node test/secure-status-banner.test.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');

let passed = 0, failed = 0;
const ok = (c, m) => { if (c) { passed++; console.log(`  ✓ ${m}`); } else { failed++; console.error(`  ✗ ${m}`); } };

function extract(startRe) {
  const m = startRe.exec(html);
  if (!m) throw new Error(`not found in index.html: ${startRe}`);
  const end = html.indexOf('\n}\n', m.index);
  return html.slice(m.index, end + 2);
}
const SOURCE = [
  extract(/^function __glHexToU8\(/m),
  extract(/^function __glHoistPlaintextToSession\(/m),
  extract(/^async function installContactVaultBeforeMount\(/m),
].join('\n').replace("import('@ghostlink/contact-vault')", '__importVault()');

async function boot({ keyRes, status }) {
  const banners = [];
  const win = {
    ghostlink: {
      isElectron: true,
      contactVault: { getKey: async () => keyRes },
      secureStorage: { status: async () => { if (status instanceof Error) throw status; return status; } },
    },
  };
  const store = new Map();
  const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const vaultMod = { migrateAllCrashSafe: () => {}, createContactVault: () => ({ sealed: true }) };
  const run = new Function('window', 'localStorage', '__importVault', '__glShowSecureStorageBanner', 'SecretStore', '__GL_CONTACT_SECRET_KEYS', '__glReplaceContactKey', 'console',
    `${SOURCE}\nreturn installContactVaultBeforeMount();`);
  await run(win, localStorage, async () => vaultMod, (reason) => banners.push(reason || '(default text)'),
    { _mem: new Map() }, ['gl_peer_cache'], () => {}, { error: () => {} });
  return { banners, vault: win.__contactVault, sessionOnly: !!win.__contactStorageUnavailable };
}

const KEY = { available: true, keyHex: 'ab'.repeat(32) };
const OK = { available: true, state: 'ok', backend: 'gnome_libsecret', reason: '', hasStoredSeed: true, seedState: 'readable' };
const ERR = { available: false, state: 'error', backend: 'gnome_libsecret', reason: 'Whether your identity is saved on this device couldn’t be checked (EIO).', hasStoredSeed: null, seedState: 'error' };

console.log('=== contact key opens; status varies ===');
{
  const r = await boot({ keyRes: KEY, status: OK });
  ok(r.vault && r.banners.length === 0, 'control: status ok -> vault installed, no banner');
}
{
  const r = await boot({ keyRes: KEY, status: ERR });
  ok(!!r.vault, 'status error -> contacts still sealed (the key opened)');
  ok(r.banners.length === 1 && /couldn.t be checked/.test(r.banners[0]), `status error -> banner names it (got ${JSON.stringify(r.banners)})`);
}
{
  const r = await boot({ keyRes: KEY, status: undefined });
  ok(r.banners.length === 1, `status undefined -> banner shown, not silence (got ${JSON.stringify(r.banners)})`);
}

console.log('=== unchanged paths ===');
{
  const r = await boot({ keyRes: { available: false, state: 'insecure', reason: 'basic_text reason' }, status: { available: false, reason: 'basic_text reason' } });
  ok(r.sessionOnly && r.banners[0] === 'basic_text reason', 'key unavailable -> session-only + banner with the reason');
}
{
  const r = await boot({ keyRes: KEY, status: new Error('IPC rejected') });
  ok(r.sessionOnly && r.banners.length === 1, 'status IPC rejects -> fail closed, session-only + banner');
}

console.log(`\n=== ${passed} passed, ${failed} failed ===`);
process.exit(failed ? 1 : 0);
