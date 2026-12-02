#!/usr/bin/env node
/**
 * Regenerates electron/assets/icons/<variant>-<size>.png from
 * electron/src/app-icons.js. Needs rsvg-convert (librsvg). The PNGs are
 * committed, so building the app does not need it.
 *
 *   node electron/scripts/gen-icon-variants.js
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const AppIcons = require('../src/app-icons');

const outDir = path.join(__dirname, '..', 'assets', 'icons');
fs.mkdirSync(outDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-icons-'));
try {
  for (const v of AppIcons.VARIANTS) {
    const src = path.join(tmp, v.id + '.svg');
    fs.writeFileSync(src, AppIcons.svg(v.id));
    for (const size of AppIcons.SIZES) {
      const out = AppIcons.file(v.id, size);
      execFileSync('rsvg-convert', ['-w', String(size), '-h', String(size), '-o', out, src]);
      console.log(path.relative(process.cwd(), out));
    }
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
