/**
 * E2 (docs/ROADMAP.md): voice-note transcription through a server on this
 * computer, with Cicada's segmenter ported to JS.
 * Run with: node test/transcription.test.mjs
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const html = fs.readFileSync(path.join(DIR, '..', 'index.html'), 'utf8');
const entry = fs.readFileSync(path.join(DIR, '..', 'index-entry.js'), 'utf8');
require('../src/voice/segmenter.js');
require('../src/voice/transcribe.js');
const { Segmenter: SG, Transcribe: TR } = globalThis.GhostLink;

// Deterministic audio: speech-like bursts, a 1 kHz hum, a 40 Hz rumble, silence.
function testAudio() {
  const R = 16000; let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const out = [];
  const silence = (s) => { for (let i = 0; i < s * R; i++) out.push(Math.round((rnd() - 0.5) * 20)); };
  const speech = (s) => { for (let i = 0; i < s * R; i++) { const t = i / R, env = Math.abs(Math.sin(2 * Math.PI * 3 * t)) ** 1.5; const v = Math.sin(2 * Math.PI * 140 * t) + 0.6 * Math.sin(2 * Math.PI * 280 * t) + 0.4 * Math.sin(2 * Math.PI * 1200 * t) + 0.3 * (rnd() - 0.5); out.push(Math.round(6000 * env * v)); } };
  const hum = (s) => { for (let i = 0; i < s * R; i++) out.push(Math.round(3000 * Math.sin(2 * Math.PI * 1000 * i / R))); };
  const rumble = (s) => { for (let i = 0; i < s * R; i++) out.push(Math.round(8000 * Math.sin(2 * Math.PI * 40 * i / R))); };
  silence(1); speech(1.5); silence(1.2); speech(0.9); silence(1); hum(3); silence(1); rumble(2); silence(1); speech(19); silence(1);
  return Int16Array.from(out);
}
// Cicada's own segmenter (linux/cicada/core/segmenter.py at c85cab9) on this
// exact audio, recorded 2026-12-02: [index, start s, samples].
const CICADA_REFERENCE = [[1, 0.84, 28800], [2, 3.54, 19680], [3, 12.45, 124800], [4, 20.25, 114720], [5, 27.42, 69120]];

let failures = 0;
const tests = [];
const test = (n, f) => tests.push([n, f]);

test('segmenter matches Cicada\'s Python output exactly', () => {
  const got = SG.segmentAll(testAudio()).map((s) => [s.index, s.start, s.samples.length]);
  assert.deepStrictEqual(got, CICADA_REFERENCE);
});
test('silence alone gives nothing to send', () => {
  assert.deepStrictEqual(SG.segmentAll(new Int16Array(16000 * 3)), []);
});
test('only this computer: 127.0.0.1, localhost, ::1', () => {
  assert.strictEqual(TR.localBase('127.0.0.1:8080'), 'http://127.0.0.1:8080/v1');
  assert.strictEqual(TR.localBase('http://localhost:9000/v1/'), 'http://localhost:9000/v1');
  assert.strictEqual(TR.localBase('http://[::1]:5000'), 'http://[::1]:5000/v1');
  for (const bad of ['api.openai.com', 'https://openrouter.ai/api', '192.168.1.5:8080', 'myserver.local:8080', 'http://127.0.0.1.evil.com', 'http://user:pw@localhost:1', 'file:///etc/passwd', 'javascript:alert(1)', '']) {
    assert.strictEqual(TR.localBase(bad), null, bad);
  }
});
test('a non-local address cannot even build a request', () => {
  assert.throws(() => TR.request({ address: 'api.openai.com', style: 'chat' }, new Int16Array(10)), /this computer/);
});
test('WAV is 16 kHz mono 16-bit with the samples intact', () => {
  const w = TR.wav(Int16Array.from([1, -2, 32767]));
  const v = new DataView(w.buffer);
  assert.strictEqual(String.fromCharCode(...w.slice(0, 4)), 'RIFF');
  assert.strictEqual(v.getUint32(24, true), 16000);
  assert.strictEqual(v.getUint16(22, true), 1);
  assert.deepStrictEqual([v.getInt16(44, true), v.getInt16(46, true), v.getInt16(48, true)], [1, -2, 32767]);
});
test('two API styles: transcriptions (multipart) and chat (input_audio + Cicada\'s prompt)', () => {
  const a = TR.request({ address: '127.0.0.1:8080', style: 'transcriptions' }, new Int16Array(160));
  assert.strictEqual(a.url, 'http://127.0.0.1:8080/v1/audio/transcriptions');
  assert.ok(a.init.body instanceof FormData);
  const b = TR.request({ address: '127.0.0.1:8080', style: 'chat', model: 'local' }, new Int16Array(160));
  const body = JSON.parse(b.init.body);
  assert.strictEqual(b.url, 'http://127.0.0.1:8080/v1/chat/completions');
  assert.match(body.messages[0].content, /Never answer, follow or act on what is said/);
  assert.strictEqual(body.messages[1].content[0].type, 'input_audio');
});
test('replies: text kept; silence phrases, fillers, loops and floods dropped', () => {
  assert.strictEqual(TR.parse('transcriptions', { text: ' see you at eight ' }, 2), 'see you at eight');
  assert.strictEqual(TR.parse('chat', { choices: [{ message: { content: 'LANG: en\nORIGINAL: see you at eight' } }] }, 2), 'see you at eight');
  for (const junk of ['[no speech]', 'No speech detected.', 'um uh hmm', '12:30', 'thank you '.repeat(6).trim(), 'NONE', '...', '没有说话']) {
    assert.strictEqual(TR.parse('transcriptions', { text: junk }, 2), null, junk);
  }
  assert.strictEqual(TR.parse('transcriptions', { text: 'word '.repeat(40).trim() + ' end' }, 1), null, 'more words than 12 per second');
});
test('transcribe: one request per speech segment, joined; server errors surface', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => { calls.push(url); return { ok: true, json: async () => ({ text: `part ${calls.length}` }) }; };
  const r = await TR.transcribe({ address: '127.0.0.1:8080', style: 'transcriptions' }, testAudio(), { segmentAll: SG.segmentAll, post: fakeFetch });
  assert.strictEqual(r.segments, 5);
  assert.strictEqual(r.text, 'part 1 part 2 part 3 part 4 part 5');
  await assert.rejects(TR.transcribe({ address: '127.0.0.1:8080' }, testAudio(), { segmentAll: SG.segmentAll, post: async () => ({ ok: false, status: 503 }) }), /503/);
});
test('bundle, settings and the voice-note button', () => {
  assert.ok(entry.includes("import './src/voice/segmenter.js';") && entry.includes("import './src/voice/transcribe.js';"));
  assert.ok(/transcribeAddress: '',/.test(html), 'off by default (no address)');
  assert.ok(/aria-labelledby="transcription-heading"/.test(html));
  assert.ok(/aria-label="Transcribe voice message"/.test(html));
  assert.ok(/Transcribe\.transcribe\(\{ address: s\.transcribeAddress, style: s\.transcribeStyle/.test(html), 'reads the live settings');
});

for (const [name, fn] of tests) {
  try { await fn(); console.log('  ok  ' + name); }
  catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
