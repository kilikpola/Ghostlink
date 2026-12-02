/**
 * E1 (docs/ROADMAP.md): voice-note waveform and playback.
 * Run with: node test/waveform.test.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const entry = fs.readFileSync(path.join(__dirname, '..', 'index-entry.js'), 'utf8');
let W = null;
try { require('../src/messaging/waveform.js'); W = globalThis.GhostLink.Waveform; } catch (e) { /* first */ }
let failures = 0;
const t = (name, fn) => { try { fn(); console.log('  ok  ' + name); } catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); } };

t('module loads', () => assert.ok(W));
t('any length becomes a fixed number of bars', () => {
  assert.strictEqual(W.bars(new Array(12000).fill(0.5)).length, 40);
  assert.strictEqual(W.bars([0.2, 0.4]).length, 40);
  assert.strictEqual(W.bars(new Array(1200).fill(0.1), 24).length, 24);
});
t('scaled to the note\'s own peak; quiet parts keep a visible floor', () => {
  const b = W.bars([0, 0, 0.25, 0.5], 4);
  assert.deepStrictEqual(b.map((x) => +x.toFixed(2)), [0.08, 0.08, 0.5, 1]);
});
t('bad or missing data: flat bars, and the same every time (no random)', () => {
  assert.deepStrictEqual(W.bars(undefined, 3), [0.3, 0.3, 0.3]);
  assert.deepStrictEqual(W.bars([NaN, 'x'], 3), [0.3, 0.3, 0.3]);
  assert.deepStrictEqual(W.bars([0, 0], 2), [0.08, 0.08], 'silence');
});
t('played bars follow progress', () => {
  assert.strictEqual(W.playedBars(40, 0), 0);
  assert.strictEqual(W.playedBars(40, 0.01), 1);
  assert.strictEqual(W.playedBars(40, 0.5), 20);
  assert.strictEqual(W.playedBars(40, 1.4), 40);
});
t('speed cycles 1 → 1.5 → 2 → 1; clock', () => {
  assert.deepStrictEqual([W.nextSpeed(1), W.nextSpeed(1.5), W.nextSpeed(2)], [1.5, 2, 1]);
  assert.deepStrictEqual([W.clock(0), W.clock(65), W.clock(9.6)], ['0:00', '1:05', '0:10']);
});
t('bundle includes the module', () => assert.ok(entry.includes("import './src/messaging/waveform.js';")));
t('index.html: bubble draws the reduced bars, coloured by progress', () => {
  assert.ok(/Waveform\.bars\(vm\.waveform\)/.test(html));
  assert.ok(/Waveform\.playedBars\(/.test(html));
  assert.ok(!/vm\.waveform\.map\(\(amp, wi\)/.test(html), 'one-bar-per-sample render is gone');
  assert.ok(!/height: `\$\{4 \+ Math\.random\(\) \* 16\}px`/.test(html), 'no random placeholder bars');
});
t('index.html: one player — the same button pauses; a named button; speed control', () => {
  assert.ok(/if \(voicePlayerRef\.current && voicePlayerRef\.current\.id === msgId\)/.test(html), 'second press pauses/resumes the same audio');
  assert.ok(/aria-label=\$\{playing \? `Pause voice message` : `Play voice message, \$\{/.test(html));
  assert.ok(/Waveform\.nextSpeed\(voiceSpeed\)/.test(html));
});
t('index.html: a mic button starts and stops recording; a recording can be discarded', () => {
  assert.ok(/aria-label=\$\{isRecording \? "Stop and send voice message" : "Record voice message"\} aria-pressed=\$\{isRecording\}/.test(html));
  assert.ok(/onClick=\$\{\(\) => isRecording \? stopRecording\(\) : startRecording\(\)\}/.test(html));
  assert.ok(/if \(recordCancelRef\.current\) \{\s*recordCancelRef\.current = false;\s*addToast\('Recording discarded', 'info'\);/.test(html));
  assert.ok(/if \(e\.key === 'Escape'\) \{e\.preventDefault\(\);discardRecording\(\);\}/.test(html));
});
t('index.html: the in-app roadmap no longer says recording is not wired up', () => {
  assert.ok(!/recording is not wired up/.test(html));
});
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
