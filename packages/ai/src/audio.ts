export const maxAudioBytes = 20 * 1024 * 1024;
export const maxAudioSeconds = 600;
type Box = { type: string; start: number; end: number };
const invalid = () => {
  throw Error('Unsupported or invalid audio.');
};

// Inspect only the recorder formats we support. Never trust a client duration or the file extension.
export function inspectAudio(bytes: Uint8Array): {
  mime: string;
  extension: string;
  seconds: number;
} {
  if (!bytes.length || bytes.length > maxAudioBytes) return invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (start: number, length: number) =>
    new TextDecoder().decode(bytes.subarray(start, start + length));
  let seconds: number, mime: string, extension: string;
  if (text(0, 4) === 'RIFF' && text(8, 4) === 'WAVE') {
    let rate = 0,
      dataSize = 0,
      align = 0;
    for (let pos = 12; pos + 8 <= bytes.length;) {
      const size = view.getUint32(pos + 4, true),
        type = text(pos, 4),
        start = pos + 8;
      if (start + size > bytes.length) return invalid();
      if (type === 'fmt ') {
        if (rate || size < 16 || view.getUint16(start, true) !== 1)
          return invalid();
        const channels = view.getUint16(start + 2, true),
          hz = view.getUint32(start + 4, true),
          bits = view.getUint16(start + 14, true);
        align = view.getUint16(start + 12, true);
        rate = view.getUint32(start + 8, true);
        if (
          ![1, 2].includes(channels) ||
          ![8, 16, 24, 32].includes(bits) ||
          hz < 8000 ||
          hz > 192000 ||
          align !== (channels * bits) / 8 ||
          rate !== hz * align
        )
          return invalid();
      }
      if (type === 'data') {
        if (dataSize) return invalid();
        dataSize = size;
      }
      pos = start + size + (size % 2);
    }
    if (!rate || !dataSize || dataSize % align) return invalid();
    seconds = dataSize / rate;
    mime = 'audio/wav';
    extension = 'wav';
  } else if (text(4, 4) === 'ftyp') {
    function boxes(start: number, end: number): Box[] {
      const result: Box[] = [];
      for (let p = start; p < end;) {
        if (p + 8 > end || result.length > 100000) return invalid();
        let size = view.getUint32(p),
          header = 8;
        if (size === 1) {
          if (p + 16 > end) return invalid();
          size = Number(view.getBigUint64(p + 8));
          header = 16;
        }
        if (!size) size = end - p;
        if (!Number.isSafeInteger(size) || size < header || p + size > end)
          return invalid();
        result.push({ type: text(p + 4, 4), start: p + header, end: p + size });
        p += size;
      }
      return result;
    }
    function one(list: Box[], type: string): Box {
      const matches = list.filter((v) => v.type === type);
      if (matches.length !== 1) return invalid();
      return matches[0];
    }
    const top = boxes(0, bytes.length),
      moov = one(top, 'moov');
    if (!top.some((v) => v.type === 'mdat')) return invalid();
    const tracks = boxes(moov.start, moov.end).filter((v) => v.type === 'trak');
    if (tracks.length !== 1) return invalid();
    const mdia = one(boxes(tracks[0].start, tracks[0].end), 'mdia');
    const media = boxes(mdia.start, mdia.end),
      handler = one(media, 'hdlr'),
      mdhd = one(media, 'mdhd');
    if (
      handler.start + 12 > handler.end ||
      text(handler.start + 8, 4) !== 'soun'
    )
      return invalid();
    const minf = one(media, 'minf'),
      stbl = one(boxes(minf.start, minf.end), 'stbl');
    const table = boxes(stbl.start, stbl.end),
      stsz = one(table, 'stsz'),
      stts = one(table, 'stts'),
      stsd = one(table, 'stsd');
    if (
      stsz.start + 12 > stsz.end ||
      stts.start + 8 > stts.end ||
      stsd.start + 8 > stsd.end ||
      view.getUint32(stsd.start + 4) !== 1
    )
      return invalid();
    const entry = one(boxes(stsd.start + 8, stsd.end), 'mp4a');
    if (entry.start + 28 > entry.end || view.getUint16(entry.start + 8) !== 0)
      return invalid();
    const esds = one(boxes(entry.start + 28, entry.end), 'esds');
    // Standard MPEG-4 ES/decoder descriptors, followed by AAC-LC AudioSpecificConfig.
    let descriptor = esds.start + 4;
    function desc(tag: number) {
      if (descriptor >= esds.end || bytes[descriptor++] !== tag)
        return invalid();
      let length = 0,
        more = true;
      for (let i = 0; i < 4 && more; i++) {
        if (descriptor >= esds.end) return invalid();
        const n = bytes[descriptor++];
        length = length * 128 + (n & 127);
        more = !!(n & 128);
      }
      if (more || descriptor + length > esds.end) return invalid();
      return descriptor + length;
    }
    desc(3);
    if (descriptor + 3 > esds.end || bytes[descriptor + 2] !== 0)
      return invalid();
    descriptor += 3;
    desc(4);
    if (descriptor + 13 > esds.end || bytes[descriptor] !== 0x40)
      return invalid();
    descriptor += 13;
    const configEnd = desc(5);
    if (descriptor + 2 > configEnd || bytes[descriptor] >> 3 !== 2)
      return invalid();
    const index = ((bytes[descriptor] & 7) << 1) | (bytes[descriptor + 1] >> 7);
    const hz = [
      96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000,
      11025, 8000, 7350,
    ][index];
    if (!hz) return invalid();
    const declaredHz = view.getUint32(entry.start + 24) / 65536;
    if (declaredHz !== hz) return invalid();
    const count = view.getUint32(stsz.start + 8),
      size = view.getUint32(stsz.start + 4);
    if (
      !count ||
      count > 200000 ||
      (!size && stsz.start + 12 + count * 4 !== stsz.end)
    )
      return invalid();
    let samples = 0,
      ticks = 0;
    const rows = view.getUint32(stts.start + 4);
    if (stts.start + 8 + rows * 8 !== stts.end) return invalid();
    for (let i = 0; i < rows; i++) {
      const n = view.getUint32(stts.start + 8 + i * 8),
        delta = view.getUint32(stts.start + 12 + i * 8);
      if (!n || !delta) return invalid();
      samples += n;
      ticks += n * delta;
    }
    const version = bytes[mdhd.start],
      offset = version === 1 ? 20 : 12;
    if (
      ![0, 1].includes(version) ||
      mdhd.start + offset + 4 > mdhd.end ||
      samples !== count
    )
      return invalid();
    const scale = view.getUint32(mdhd.start + offset);
    if (!scale) return invalid();
    // Four times AAC-LC's ordinary frame samples gives a conservative coded-duration bound.
    seconds = Math.max(ticks / scale, (count * 4096) / hz);
    const declaredDuration =
      version === 1
        ? Number(view.getBigUint64(mdhd.start + offset + 4))
        : view.getUint32(mdhd.start + offset + 4);
    if (!Number.isSafeInteger(declaredDuration)) return invalid();
    seconds = Math.max(seconds, declaredDuration / scale);
    let codedBytes = size * count;
    if (!size)
      for (let i = 0; i < count; i++) {
        const n = view.getUint32(stsz.start + 12 + i * 4);
        if (!n) return invalid();
        codedBytes += n;
      }
    if (
      codedBytes >
      top
        .filter((b) => b.type === 'mdat')
        .reduce((n, b) => n + b.end - b.start, 0)
    )
      return invalid();
    const movie = boxes(moov.start, moov.end).find((b) => b.type === 'mvhd');
    if (movie) {
      const version = bytes[movie.start],
        offset = version === 1 ? 20 : 12;
      if (
        ![0, 1].includes(version) ||
        movie.start + offset + (version === 1 ? 12 : 8) > movie.end
      )
        return invalid();
      const timescale = view.getUint32(movie.start + offset),
        duration =
          version === 1
            ? Number(view.getBigUint64(movie.start + offset + 4))
            : view.getUint32(movie.start + offset + 4);
      if (!timescale || !Number.isSafeInteger(duration)) return invalid();
      seconds = Math.max(seconds, duration / timescale);
      const edits = boxes(tracks[0].start, tracks[0].end).find(
        (b) => b.type === 'edts',
      );
      if (edits) {
        const list = one(boxes(edits.start, edits.end), 'elst'),
          version = bytes[list.start],
          size = version === 1 ? 20 : 12;
        if (list.start + 8 > list.end || ![0, 1].includes(version))
          return invalid();
        const count = view.getUint32(list.start + 4);
        if (list.start + 8 + count * size !== list.end) return invalid();
        let duration = 0;
        for (let i = 0; i < count; i++) {
          const p = list.start + 8 + i * size;
          duration +=
            version === 1 ? Number(view.getBigUint64(p)) : view.getUint32(p);
          if (view.getUint32(p + size - 4) !== 0x10000) return invalid();
        }
        if (!Number.isSafeInteger(duration)) return invalid();
        seconds = Math.max(seconds, duration / timescale);
      }
    }
    mime = 'audio/mp4';
    extension = 'm4a';
  } else if (view.getUint32(0) === 0x1a45dfa3) {
    let scale = 1000000,
      track = 0,
      opus = false,
      total = 0,
      endTime = 0,
      elements = 0;
    let declaredDuration = 0;
    function vint(pos: number, id = false) {
      if (pos >= bytes.length || bytes[pos] === 0) return invalid();
      let length = 1,
        mask = 128;
      while (!(bytes[pos] & mask)) {
        mask >>= 1;
        length++;
      }
      if (length > (id ? 4 : 8) || pos + length > bytes.length)
        return invalid();
      let n = id ? bytes[pos] : bytes[pos] & (mask - 1),
        unknown = !id && n === mask - 1;
      for (let i = 1; i < length; i++) {
        n = n * 256 + bytes[pos + i];
        unknown = unknown && bytes[pos + i] === 255;
      }
      if (!unknown && !Number.isSafeInteger(n)) return invalid();
      return { n, length, unknown };
    }
    function uint(start: number, end: number) {
      if (end - start > 6 || end <= start) return invalid();
      let n = 0;
      for (let i = start; i < end; i++) n = n * 256 + bytes[i];
      return n;
    }
    function visit(
      start: number,
      end: number,
      depth = 0,
      clusterTime = 0,
      parent = 0,
      unknownParent = false,
    ): number {
      if (depth > 5) return invalid();
      for (let pos = start; pos < end;) {
        if (++elements > 200000) return invalid();
        const id = vint(pos, true),
          size = vint(pos + id.length);
        if (parent === 0x1f43b675 && id.n === 0x1f43b675) {
          if (unknownParent) return pos;
          return invalid();
        }
        const p = pos + id.length + size.length;
        let stop = size.unknown ? end : p + size.n;
        if (
          stop > end ||
          (size.unknown && ![0x18538067, 0x1f43b675].includes(id.n))
        )
          return invalid();
        if (
          [
            0x1a45dfa3, 0x18538067, 0x1549a966, 0x1654ae6b, 0xae, 0x1f43b675,
            0xa0,
          ].includes(id.n)
        ) {
          const nestedEnd = visit(
            p,
            stop,
            depth + 1,
            id.n === 0x1f43b675 ? 0 : clusterTime,
            id.n,
            size.unknown,
          );
          if (size.unknown) stop = nestedEnd;
        } else if (id.n === 0x2ad7b1) {
          if (total) return invalid();
          scale = uint(p, stop);
          if (scale < 1 || scale > 1000000000) return invalid();
        } else if (id.n === 0x4489) {
          if (![4, 8].includes(stop - p)) return invalid();
          declaredDuration =
            stop - p === 4 ? view.getFloat32(p) : view.getFloat64(p);
          if (!Number.isFinite(declaredDuration) || declaredDuration < 0)
            return invalid();
        } else if (id.n === 0x23314f) {
          if (
            ![4, 8].includes(stop - p) ||
            (stop - p === 4 ? view.getFloat32(p) : view.getFloat64(p)) !== 1
          )
            return invalid();
        } else if (id.n === 0xd7) {
          if (track) return invalid();
          track = uint(p, stop);
        } else if (id.n === 0x86) {
          if (text(p, stop - p) !== 'A_OPUS') return invalid();
          opus = true;
        } else if (id.n === 0xe7) clusterTime = uint(p, stop);
        else if (id.n === 0xa3 || id.n === 0xa1) {
          const t = vint(p);
          const header = p + t.length;
          if (
            !opus ||
            t.n !== track ||
            header + 4 > stop ||
            bytes[header + 2] & 6
          )
            return invalid();
          const toc = bytes[header + 3],
            config = toc >> 3,
            code = toc & 3;
          const frameMs =
            config >= 16
              ? 2.5 * 2 ** (config & 3)
              : config >= 12
                ? 10 * 2 ** (config & 1)
                : [10, 20, 40, 60][config & 3];
          if (code === 3 && header + 5 > stop) return invalid();
          const frames =
            code === 0 ? 1 : code === 3 ? bytes[header + 4] & 63 : 2;
          const duration = (frames * frameMs) / 1000;
          if (!frames || duration > 0.12) return invalid();
          const at = ((clusterTime + view.getInt16(header)) * scale) / 1e9;
          if (at < 0) return invalid();
          total += duration;
          endTime = Math.max(endTime, at + duration);
        }
        pos = stop;
      }
      return end;
    }
    visit(0, bytes.length);
    if (!opus || !track || !total) return invalid();
    seconds = Math.max(total, endTime, (declaredDuration * scale) / 1e9);
    mime = 'audio/webm';
    extension = 'webm';
  } else return invalid();
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > maxAudioSeconds)
    return invalid();
  return { mime, extension, seconds: Math.ceil(seconds) };
}
