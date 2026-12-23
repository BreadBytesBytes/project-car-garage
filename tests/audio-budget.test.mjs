import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import test from 'node:test';
import { inspectAudio, maxAudioBytes } from '../packages/ai/src/audio.ts';
const concat = (...values) => Buffer.concat(values.map((v) => Buffer.from(v)));
const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const box = (type, ...data) => {
  const body = concat(...data);
  return concat(u32(body.length + 8), Buffer.from(type), body);
};
export function wav(seconds = 1) {
  const data = Buffer.alloc(16000 * seconds),
    b = Buffer.alloc(44);
  b.write('RIFF');
  b.writeUInt32LE(data.length + 36, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(data.length, 40);
  return concat(b, data);
}
function m4a({ count = 44, delta = 1024, rate = 44100 } = {}) {
  const mdhd = concat(
    Buffer.alloc(12),
    u32(rate),
    u32(count * delta),
    Buffer.alloc(4),
  );
  const handler = concat(
    Buffer.alloc(8),
    Buffer.from('soun'),
    Buffer.alloc(12),
  );
  const descriptor = Buffer.from([
    3, 22, 0, 1, 0, 4, 17, 0x40, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 2,
    0x12, 0x10,
  ]);
  const audioEntry = Buffer.alloc(28);
  audioEntry.writeUInt32BE(44100 * 65536, 24);
  const entry = box(
    'mp4a',
    audioEntry,
    box('esds', Buffer.alloc(4), descriptor),
  );
  const stbl = box(
    'stbl',
    box('stsd', Buffer.alloc(4), u32(1), entry),
    box('stsz', Buffer.alloc(4), u32(1), u32(count)),
    box('stts', Buffer.alloc(4), u32(1), u32(count), u32(delta)),
  );
  return concat(
    box('ftyp', Buffer.from('M4A '), u32(0)),
    box(
      'moov',
      box(
        'trak',
        box('mdia', box('mdhd', mdhd), box('hdlr', handler), box('minf', stbl)),
      ),
    ),
    box('mdat', Buffer.alloc(count)),
  );
}
const element = (id, body) =>
  concat(Buffer.from(id), [0x80 | body.length], body);
function webm({ toc = 0x98, frames = [], at = 0 } = {}) {
  const block = Buffer.from([0x81, at >> 8, at & 255, 0x80, toc, ...frames]);
  return concat(
    element([0x1a, 0x45, 0xdf, 0xa3], []),
    element(
      [0x18, 0x53, 0x80, 0x67],
      concat(
        element(
          [0x16, 0x54, 0xae, 0x6b],
          element(
            [0xae],
            concat(
              element([0xd7], [1]),
              element([0x86], Buffer.from('A_OPUS')),
            ),
          ),
        ),
        element(
          [0x1f, 0x43, 0xb6, 0x75],
          concat(element([0xe7], [0]), element([0xa3], block)),
        ),
      ),
    ),
  );
}
test('PCM duration is calculated from validated samples, not a claimed filename or client duration', () => {
  assert.deepEqual(inspectAudio(wav(2)), {
    mime: 'audio/wav',
    extension: 'wav',
    seconds: 2,
  });
  const malformed = wav();
  malformed.writeUInt32LE(1, 28);
  assert.throws(() => inspectAudio(malformed));
  assert.throws(() => inspectAudio(wav(601)));
  assert.throws(() => inspectAudio(Buffer.alloc(maxAudioBytes + 1)));
});
test('AAC-LC recorder media uses sample counts and conservative decoder-frame duration', () => {
  assert.deepEqual(inspectAudio(m4a()), {
    mime: 'audio/mp4',
    extension: 'm4a',
    seconds: 5,
  });
  assert.throws(
    () => inspectAudio(m4a({ count: 1, delta: 44100 * 601 })),
    'forged timing cannot evade duration cap',
  );
  const forged = m4a();
  const at = forged.indexOf('stsz');
  forged.writeUInt32BE(1, at + 12);
  assert.throws(
    () => inspectAudio(forged),
    'mismatched coded sample counts are rejected',
  );
  const unsupported = m4a();
  const esds = unsupported.indexOf(Buffer.from([5, 2, 0x12, 0x10]));
  unsupported[esds + 2] = 0xff;
  assert.throws(() => inspectAudio(unsupported));
});
test('WebM Opus uses packet durations; timestamp gaps and invalid frame counts do not evade bounds', () => {
  assert.deepEqual(inspectAudio(webm()), {
    mime: 'audio/webm',
    extension: 'webm',
    seconds: 1,
  });
  assert.throws(() => inspectAudio(webm({ toc: 0x9b, frames: [63] })));
  const wrong = webm();
  const codec = wrong.indexOf('A_OPUS');
  wrong[codec] = 0x42;
  assert.throws(() => inspectAudio(wrong));
  const laced = webm();
  const block = laced.indexOf(Buffer.from([0x81, 0, 0, 0x80, 0x98]));
  laced[block + 3] |= 2;
  assert.throws(() => inspectAudio(laced));
});
test('unknown, truncated and maliciously sized media fails closed', () => {
  for (const bytes of [
    Buffer.alloc(0),
    Buffer.alloc(2),
    Buffer.from('not audio'),
    m4a().subarray(0, 37),
    webm().subarray(0, 19),
    wav().subarray(0, 40),
  ])
    assert.throws(() => inspectAudio(bytes));
  const oversized = m4a();
  oversized.writeUInt32BE(0x7fffffff, 0);
  assert.throws(() => inspectAudio(oversized));
});
test('streaming WebM clusters can have unknown sizes without hiding subsequent packets', () => {
  const encoded = webm();
  const clusterAt = encoded.indexOf(Buffer.from([0x1f, 0x43, 0xb6, 0x75]));
  encoded[clusterAt + 4] = 255;
  const next = encoded.subarray(clusterAt);
  const combined = Buffer.concat([encoded, next]);
  const segmentAt = combined.indexOf(Buffer.from([0x18, 0x53, 0x80, 0x67]));
  combined[segmentAt + 4] =
    0x80 | ((encoded[segmentAt + 4] & 127) + next.length);
  assert.equal(inspectAudio(combined).mime, 'audio/webm');
});
