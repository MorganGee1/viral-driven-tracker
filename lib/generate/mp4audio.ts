// Pulls the sound out of an MP4 clip, in plain code (no outside program).
//
// Why: the voice changer takes a sound file. A clip is a video file with the sound packed inside it, and
// most of the file is picture. The sound in the clips the models make is AAC. This reads where each piece
// of sound sits in the file and writes those pieces out as a standalone .aac file (ADTS, the format AAC
// has when it is not inside a video). Nothing is re-encoded, so the sound is bit for bit what was in the clip.
//
// It returns null for anything it does not read (no sound track, sound that is not AAC, a file laid out in
// fragments). The caller then sends the whole clip instead.

type Box = { type: string; start: number; end: number };

function boxes(v: DataView, from: number, to: number): Box[] {
  const out: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = v.getUint32(at);
    const type = String.fromCharCode(v.getUint8(at + 4), v.getUint8(at + 5), v.getUint8(at + 6), v.getUint8(at + 7));
    let head = 8;
    if (size === 1) {
      if (at + 16 > to) break;
      const big = v.getBigUint64(at + 8);
      if (big > BigInt(Number.MAX_SAFE_INTEGER)) break;
      size = Number(big);
      head = 16;
    } else if (size === 0) {
      size = to - at;
    }
    if (size < head || at + size > to) break;
    out.push({ type, start: at + head, end: at + size });
    at += size;
  }
  return out;
}
const find = (v: DataView, parent: Box, type: string) => boxes(v, parent.start, parent.end).find((b) => b.type === type);

/** A length written 7 bits at a time, as the sound description in an MP4 does it. */
function descLength(v: DataView, at: number, end: number): { len: number; next: number } | null {
  let len = 0;
  for (let i = 0; i < 4 && at < end; i++) {
    const b = v.getUint8(at++);
    len = (len << 7) | (b & 0x7f);
    if (!(b & 0x80)) return { len, next: at };
  }
  return null;
}

/** The three numbers an .aac file states in front of every piece: kind of AAC, sample rate, channels. */
function aacConfig(v: DataView, esds: Box): { profile: number; rate: number; channels: number } | null {
  let at = esds.start + 4;
  const end = esds.end;
  // ES descriptor (tag 3) > decoder config (tag 4) > decoder specific info (tag 5)
  if (at >= end || v.getUint8(at++) !== 0x03) return null;
  let d = descLength(v, at, end);
  if (!d || d.next + 3 > end) return null;
  at = d.next;
  const flags = v.getUint8(at + 2);
  at += 3;
  if (flags & 0x80) at += 2;
  if (flags & 0x40) { if (at >= end) return null; at += 1 + v.getUint8(at); }
  if (flags & 0x20) at += 2;
  if (at >= end || v.getUint8(at++) !== 0x04) return null;
  d = descLength(v, at, end);
  if (!d || d.next + 13 > end) return null;
  at = d.next;
  if (v.getUint8(at) !== 0x40) return null; // 0x40 is MPEG-4 AAC. Anything else is not for us.
  at += 13;
  if (at >= end || v.getUint8(at++) !== 0x05) return null;
  d = descLength(v, at, end);
  if (!d || d.len < 2 || d.next + d.len > end) return null;
  const b0 = v.getUint8(d.next), b1 = v.getUint8(d.next + 1);
  let kind = b0 >> 3;
  const rate = ((b0 & 0x07) << 1) | (b1 >> 7);
  const channels = (b1 >> 3) & 0x0f;
  // 5 and 29 are AAC with an add-on layer. The plain layer underneath is AAC-LC at the rate stated first,
  // and that is what an .aac file declares.
  if (kind === 5 || kind === 29) kind = 2;
  if (kind < 1 || kind > 4 || rate > 12 || channels < 1 || channels > 7) return null;
  return { profile: kind - 1, rate, channels };
}

/** The clip's sound as an .aac file, or null when this cannot read it. */
export function aacFromMp4(file: Uint8Array): Uint8Array | null {
  try {
    const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
    const top: Box = { type: "", start: 0, end: file.byteLength };
    const moov = find(v, top, "moov");
    if (!moov) return null;
    for (const trak of boxes(v, moov.start, moov.end).filter((b) => b.type === "trak")) {
      const mdia = find(v, trak, "mdia");
      const hdlr = mdia && find(v, mdia, "hdlr");
      if (!mdia || !hdlr || hdlr.start + 12 > hdlr.end) continue;
      const kind = String.fromCharCode(v.getUint8(hdlr.start + 8), v.getUint8(hdlr.start + 9), v.getUint8(hdlr.start + 10), v.getUint8(hdlr.start + 11));
      if (kind !== "soun") continue;
      const minf = find(v, mdia, "minf");
      const stbl = minf && find(v, minf, "stbl");
      if (!stbl) return null;
      const stsd = find(v, stbl, "stsd"), stsz = find(v, stbl, "stsz"), stsc = find(v, stbl, "stsc");
      const stco = find(v, stbl, "stco"), co64 = find(v, stbl, "co64");
      if (!stsd || !stsz || !stsc || (!stco && !co64)) return null;

      // what kind of sound: must be AAC ("mp4a") with its description ("esds") inside
      const entry = boxes(v, stsd.start + 8, stsd.end)[0];
      if (!entry || entry.type !== "mp4a") return null;
      const version = v.getUint16(entry.start + 8);
      const inner = entry.start + 28 + (version === 1 ? 16 : version === 2 ? 36 : 0);
      const esds = boxes(v, inner, entry.end).find((b) => b.type === "esds");
      const cfg = esds && aacConfig(v, esds);
      if (!cfg) return null;

      // how big each piece is
      const fixed = v.getUint32(stsz.start + 4), count = v.getUint32(stsz.start + 8);
      if (!count || (fixed === 0 && stsz.start + 12 + count * 4 > stsz.end)) return null;
      const sizeOf = (i: number) => (fixed ? fixed : v.getUint32(stsz.start + 12 + i * 4));

      // where each group of pieces starts, and how many pieces each group holds
      const chunkCount = v.getUint32((stco ?? co64)!.start + 4);
      const offsetOf = (c: number) => (stco ? v.getUint32(stco.start + 8 + c * 4) : Number(v.getBigUint64(co64!.start + 8 + c * 8)));
      const runs = v.getUint32(stsc.start + 4);
      if (!runs || !chunkCount) return null;
      const run = (i: number) => ({ first: v.getUint32(stsc.start + 8 + i * 12), per: v.getUint32(stsc.start + 12 + i * 12) });

      let total = 0;
      for (let i = 0; i < count; i++) total += sizeOf(i) + 7;
      const out = new Uint8Array(total);
      let w = 0, sample = 0, r = 0;
      for (let c = 0; c < chunkCount && sample < count; c++) {
        while (r + 1 < runs && run(r + 1).first <= c + 1) r++;
        let at = offsetOf(c);
        for (let k = 0; k < run(r).per && sample < count; k++, sample++) {
          const size = sizeOf(sample), len = size + 7;
          if (at + size > file.byteLength || len > 0x1fff) return null;
          out[w] = 0xff;
          out[w + 1] = 0xf1;
          out[w + 2] = (cfg.profile << 6) | (cfg.rate << 2) | (cfg.channels >> 2);
          out[w + 3] = ((cfg.channels & 3) << 6) | (len >> 11);
          out[w + 4] = (len >> 3) & 0xff;
          out[w + 5] = ((len & 7) << 5) | 0x1f;
          out[w + 6] = 0xfc;
          out.set(file.subarray(at, at + size), w + 7);
          w += len;
          at += size;
        }
      }
      return sample === count && w === total ? out : null;
    }
    return null;
  } catch {
    return null;
  }
}
