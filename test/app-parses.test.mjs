/**
 * The app's main inline module script must parse. Most web tests lift pieces
 * out of index.html, so a syntax error elsewhere (a missing comma in the icon
 * table, found during B5) passed them all and blanked the whole app.
 * Run with: node test/app-parses.test.mjs
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const html = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const main = scripts.reduce((a, b) => (b.length > a.length ? b : a), '');
if (main.length < 100000) { console.error('  FAIL could not find the main module script'); process.exit(1); }
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gl-parse-')), 'app.mjs');
fs.writeFileSync(file, main);
try {
  execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  console.log('  ok  the main module script parses');
} catch (e) {
  console.error('  FAIL the main module script does not parse\n' + String(e.stderr).split('\n').slice(0, 6).join('\n'));
  process.exit(1);
} finally { fs.rmSync(path.dirname(file), { recursive: true, force: true }); }
