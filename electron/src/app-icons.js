/**
 * App icon variants (docs/ROADMAP.md, Phase F). The one list: the main
 * process applies a variant to the window, tray and macOS dock, and the
 * renderer draws its previews from the colours returned over IPC.
 *
 * What a variant cannot change: the icon of the installed launcher (Linux
 * .desktop entry, Windows Start menu / taskbar pin, macOS Finder), which the
 * installer fixes; and the app's name, which still reads GhostLink.
 *
 * PNGs are generated from svg() by electron/scripts/gen-icon-variants.js and
 * shipped in electron/assets/icons/.
 */
'use strict';

const path = require('path');

const VARIANTS = Object.freeze([
  Object.freeze({ id: 'classic', label: 'Classic', tile: '#0B0F17', mark: '#4FE3B0' }),
  Object.freeze({ id: 'midnight', label: 'Midnight', tile: '#000000', mark: '#FFFFFF' }),
  Object.freeze({ id: 'paper', label: 'Paper', tile: '#F2F4F7', mark: '#0B0F17' }),
  Object.freeze({ id: 'ember', label: 'Ember', tile: '#0B0F17', mark: '#FFB347' }),
  Object.freeze({ id: 'violet', label: 'Violet', tile: '#1A1033', mark: '#B69CFF' }),
  // No ghost: a plain rounded square with a dot, for a less telling taskbar.
  Object.freeze({ id: 'discreet', label: 'Discreet', tile: '#4B5563', mark: '#E5E7EB', discreet: true }),
]);
const DEFAULT = 'classic';
const SIZES = Object.freeze([16, 32, 256, 512]);
const BY_ID = new Map(VARIANTS.map((v) => [v.id, v]));

/** True only for a listed id (never an inherited property name or a path). */
function isVariant(id) {
  return typeof id === 'string' && BY_ID.has(id);
}

function get(id) {
  if (!isVariant(id)) throw new Error('unknown app icon: ' + String(id));
  return BY_ID.get(id);
}

/** The icon as SVG (1024 x 1024), from the brand master (assets/ghostlink-icon.svg). */
function svg(id) {
  const v = get(id);
  const glyph = v.discreet
    ? `<circle cx="512" cy="512" r="150" fill="${v.mark}"/>`
    : `<g transform="translate(267 192) scale(2.4521)">
    <g fill="none" stroke="${v.mark}" stroke-linecap="round">
      <path d="M41.3 46.9A70 70 0 0 1 158.7 46.9" stroke-width="20"/>
      <path d="M64.9 67.9A39 39 0 0 1 135.1 67.9" stroke-width="18"/>
    </g>
    <path fill="${v.mark}" fill-rule="evenodd" d="M20 159A80 80 0 0 1 180 159V243Q160 269 140 243Q120 269 100 243Q80 269 60 243Q40 269 20 243ZM58 156a16 16 0 1 0 32 0a16 16 0 1 0-32 0ZM110 156a16 16 0 1 0 32 0a16 16 0 1 0-32 0Z"/>
  </g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  <rect width="1024" height="1024" rx="224" fill="${v.tile}"/>
  ${glyph}
</svg>
`;
}

/** Where a variant's PNG lives. `srcDir` is electron/src (defaults to this file's). */
function file(id, size, srcDir) {
  get(id);
  if (!SIZES.includes(size)) throw new Error('no app icon at ' + size + ' px');
  return path.join(srcDir || __dirname, '..', 'assets', 'icons', `${id}-${size}.png`);
}

/** What the renderer needs to draw the choices. */
function listForRenderer() {
  return VARIANTS.map((v) => ({ id: v.id, label: v.label, tile: v.tile, mark: v.mark, discreet: !!v.discreet }));
}

module.exports = { VARIANTS, DEFAULT, SIZES, isVariant, svg, file, listForRenderer };
