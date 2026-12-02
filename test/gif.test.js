/**
 * E3 (docs/ROADMAP.md), GIF part: MP4/WebM up to 4 MB sent sealed inline as a
 * looping, muted "GIF"; images and GIFs reachable from the message bar.
 * No GIF search: it would send your IP and queries to a third party.
 * Run with: node test/gif.test.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
let failures = 0;
const t = (name, fn) => { try { fn(); console.log('  ok  ' + name); } catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); } };

const i = html.indexOf('// ==================== INBOUND PAYLOAD SHAPING');
const j = html.indexOf('// ==================== PEER CACHE', i);
const T = vm.runInNewContext(html.slice(i, j) + '\n;({ sanitizeInboundChat })', {});
const plain = (o) => JSON.parse(JSON.stringify(o));

t('an incoming GIF keeps its type and a video MIME type', () => {
  const out = plain(T.sanitizeInboundChat({ content: 'loop.mp4', msgType: 'gif', sender: 'Ana', meta: { imageData: 'AAAA', mimeType: 'video/mp4', fileSize: 3 } }, 'me'));
  assert.strictEqual(out.msgType, 'gif');
  assert.strictEqual(out.meta.mimeType, 'video/mp4');
  assert.strictEqual(out.meta.imageData, 'AAAA');
});
t('only mp4 / webm video types pass; anything else is dropped', () => {
  for (const bad of ['video/quicktime', 'text/html', 'video/mp4;codecs=x', 'application/javascript']) {
    assert.strictEqual(plain(T.sanitizeInboundChat({ content: 'x', msgType: 'gif', meta: { mimeType: bad } }, 'me')).meta.mimeType, undefined, bad);
  }
  assert.strictEqual(plain(T.sanitizeInboundChat({ content: 'x', msgType: 'gif', meta: { mimeType: 'video/webm' } }, 'me')).meta.mimeType, 'video/webm', 'control');
});
t('message bar: a GIF/image button that picks images and mp4/webm', () => {
  assert.ok(/<input type="file" accept="image\/\*,video\/mp4,video\/webm" ref=\$\{imageInputRef\}/.test(html));
  assert.ok(/<button aria-label="Send a GIF or image" onClick=\$\{\(\) => imageInputRef\.current\?\.click\(\)\}/.test(html));
});
t('send: video up to 4 MB goes as type gif', () => {
  assert.ok(/if \(file && \/\^video\\\/\(mp4\|webm\)\$\/\.test\(file\.type\)\)/.test(html));
  assert.ok(/await sendMessage\(file\.name \|\| 'gif', 'gif', \{/.test(html));
});
t('render: looping, muted, inline; no autoplay when reduced motion is asked for', () => {
  assert.ok(/msg\.type === "gif" && msg\.meta\?\.imageData && \/\^video\\\/\(mp4\|webm\)\$\/\.test\(msg\.meta\.mimeType \|\| ''\) \? html`<div>\s*<video/.test(html), 'rendered only for a sanitised video type');
  assert.ok(/autoPlay=\$\{!reduceMotion\} loop playsInline controls=\$\{reduceMotion\}/.test(html));
  assert.ok(/ref=\$\{\(el\) => \{if \(el\) el\.muted = true;\}\}/.test(html), 'muted set as a property (React does not reflect the attribute)');
});
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
