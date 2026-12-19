'use strict';
/**
 * Pure-JavaScript GIF87a/GIF89a decoder - Node built-ins only.
 *
 * Decodes the FIRST frame composited on the logical screen (what a still-image
 * pipeline needs) while reporting the true frame count so animation is visible
 * to callers. Handles LZW with variable code width (including the KwKwK case and
 * the deferred clear code), interlaced frames, local colour tables, GIF89a
 * transparency and the logical-screen background.
 *
 * Channel/alpha consistency: `hasAlpha` (as reported by parseGIF) is exactly the
 * condition under which decodeGIF returns 4 channels instead of 3, so metadata
 * can never disagree with the decoded pixel layout.
 */

function isGIF(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 13) return false;
  const sig = buf.toString('latin1', 0, 6);
  return sig === 'GIF87a' || sig === 'GIF89a';
}

/** Read one sub-block chain (a size byte followed by that many bytes, repeated, terminated by 0). */
function readSubBlocks(buf, start) {
  const parts = [];
  let off = start;
  while (off < buf.length) {
    const size = buf[off++];
    if (size === 0) break;
    if (off + size > buf.length) throw new Error('GIF: truncated sub-block chain');
    parts.push(buf.subarray(off, off + size));
    off += size;
  }
  return Buffer.concat(parts);
}

/** Walk every block, collecting the frame list and header facts. */
function walk(buf) {
  if (!isGIF(buf)) throw new Error('GIF: not a GIF file (bad signature)');
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  const packed = buf[10];
  const backgroundIndex = buf[11];
  if (width === 0 || height === 0) throw new Error('GIF: zero-sized logical screen');
  const gctEntries = (packed & 0x80) ? 1 << ((packed & 7) + 1) : 0;
  let off = 13;
  let globalColorTable = null;
  if (gctEntries > 0) {
    const bytes = gctEntries * 3;
    if (off + bytes > buf.length) throw new Error('GIF: truncated global colour table');
    globalColorTable = buf.subarray(off, off + bytes);
    off += bytes;
  }
  const frames = [];
  const comments = [];
  let gce = null;
  let loopCount = null;
  let trailer = false;

  while (off < buf.length) {
    const introducer = buf[off++];
    if (introducer === 0x3b) { trailer = true; break; }
    if (introducer === 0x21) {
      if (off >= buf.length) throw new Error('GIF: truncated extension');
      const label = buf[off++];
      const size = buf[off];
      if (label === 0xf9) {
        if (size < 4) throw new Error('GIF: malformed graphic control extension');
        const flags = buf[off + 1];
        gce = {
          disposal: (flags >> 2) & 7,
          transparent: (flags & 1) === 1,
          transparentIndex: buf[off + 4],
          delay: buf.readUInt16LE(off + 2),
        };
      } else if (label === 0xff) {
        const name = buf.toString('latin1', off + 1, off + 1 + size);
        if (name === 'NETSCAPE2.0' || name === 'ANIMEXTS1.0') {
          // The loop-count sub-block is {1, lo, hi} inside the same chain.
          const data = readSubBlocks(buf, off);
          if (data.length >= 3 && data[0] === 1) loopCount = data.readUInt16LE(1);
        }
      } else if (label === 0xfe) {
        comments.push(readSubBlocks(buf, off).toString('latin1'));
      }
      readSubBlocks(buf, off); // consumes and validates the chain
      // Advance past the whole chain.
      while (off < buf.length && buf[off] !== 0) off += 1 + buf[off];
      if (off >= buf.length) throw new Error('GIF: unterminated extension block');
      off += 1;
      continue;
    }
    if (introducer === 0x2c) {
      if (off + 9 > buf.length) throw new Error('GIF: truncated image descriptor');
      const left = buf.readUInt16LE(off);
      const top = buf.readUInt16LE(off + 2);
      const fw = buf.readUInt16LE(off + 4);
      const fh = buf.readUInt16LE(off + 6);
      const fpacked = buf[off + 8];
      off += 9;
      if (fw === 0 || fh === 0) throw new Error('GIF: zero-sized frame');
      let localColorTable = null;
      if (fpacked & 0x80) {
        const entries = 1 << ((fpacked & 7) + 1);
        const bytes = entries * 3;
        if (off + bytes > buf.length) throw new Error('GIF: truncated local colour table');
        localColorTable = buf.subarray(off, off + bytes);
        off += bytes;
      }
      if (off >= buf.length) throw new Error('GIF: missing LZW minimum code size');
      const minCodeSize = buf[off++];
      const data = readSubBlocks(buf, off);
      while (off < buf.length && buf[off] !== 0) off += 1 + buf[off];
      if (off >= buf.length) throw new Error('GIF: unterminated image data');
      off += 1;
      frames.push({
        left, top, width: fw, height: fh,
        interlaced: (fpacked & 0x40) !== 0,
        localColorTable, minCodeSize, data,
        gce: gce || { disposal: 0, transparent: false, transparentIndex: 0, delay: 0 },
      });
      gce = null;
      continue;
    }
    if (introducer === 0x00) continue; // padding
    throw new Error('GIF: unknown block introducer 0x' + introducer.toString(16));
  }

  if (frames.length === 0) throw new Error('GIF: no image frames');
  if (!trailer) throw new Error('GIF: truncated file (no trailer)');
  return { width, height, backgroundIndex, globalColorTable, gctEntries, frames, loopCount, comments };
}

/** True when any frame declares a transparent colour index. */
function declaresTransparency(w) {
  for (const f of w.frames) if (f.gce && f.gce.transparent) return true;
  return false;
}

function parseGIF(buf) {
  const w = walk(buf);
  const hasAlpha = declaresTransparency(w);
  return {
    format: 'gif',
    width: w.width,
    height: w.height,
    pages: w.frames.length,
    animated: w.frames.length > 1,
    hasAlpha,
    depth: 'uchar',
    space: 'srgb',
    channels: hasAlpha ? 4 : 3,
    loop: w.loopCount === null ? undefined : w.loopCount,
    comments: w.comments.length ? w.comments : undefined,
  };
}

/**
 * LZW decode of one frame. Codes are packed LSB-first with a width that grows
 * from minCodeSize+1 up to 12 bits; a clear code resets the dictionary and an
 * end-of-information code ends the stream.
 */
function lzwDecode(data, minCodeSize, expected) {
  if (minCodeSize < 2 || minCodeSize > 11) throw new Error('GIF: invalid LZW minimum code size ' + minCodeSize);
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const prefix = new Int32Array(4096); // dictionary: previous code
  const suffix = new Int32Array(4096); // dictionary: last byte
  const stack = new Int32Array(4097);
  const out = Buffer.alloc(expected);
  let next = eoiCode + 1;
  let codeSize = minCodeSize + 1;
  let prev = -1;
  let firstChar = 0;
  let outPos = 0;
  let bitBuf = 0, bitCnt = 0, pos = 0;

  while (outPos < expected) {
    while (bitCnt < codeSize) {
      if (pos >= data.length) return out; // truncated: return what was decoded
      bitBuf |= data[pos++] << bitCnt;
      bitCnt += 8;
    }
    const code = bitBuf & ((1 << codeSize) - 1);
    bitBuf >>>= codeSize;
    bitCnt -= codeSize;

    if (code === clearCode) {
      codeSize = minCodeSize + 1;
      next = eoiCode + 1;
      prev = -1;
      continue;
    }
    if (code === eoiCode) break;

    if (prev === -1) {
      if (code >= clearCode) throw new Error('GIF: first LZW code after clear is not a literal');
      out[outPos++] = code;
      firstChar = code;
      prev = code;
      continue;
    }

    let inCode = code;
    let sp = 0;
    if (code >= next) {
      // KwKwK: the code is the entry currently being defined.
      if (code > next) throw new Error('GIF: LZW code out of range');
      stack[sp++] = firstChar;
      inCode = prev;
    }
    while (inCode >= clearCode) {
      if (sp >= 4096) throw new Error('GIF: corrupt LZW dictionary chain');
      stack[sp++] = suffix[inCode];
      inCode = prefix[inCode];
    }
    firstChar = inCode;
    stack[sp++] = inCode;
    while (sp > 0 && outPos < expected) out[outPos++] = stack[--sp];

    if (next < 4096) {
      prefix[next] = prev;
      suffix[next] = firstChar;
      next++;
      if (next === 1 << codeSize && codeSize < 12) codeSize++;
    }
    prev = code;
  }
  return out;
}

/** Decode the first frame to 8-bit straight-alpha pixels (3 or 4 channels). */
function decodeGIF(buf) {
  const w = walk(buf);
  const frame = w.frames[0];
  const colourTable = frame.localColorTable || w.globalColorTable;
  if (!colourTable) throw new Error('GIF: frame has no colour table');
  const entries = Math.floor(colourTable.length / 3);
  const hasAlpha = declaresTransparency(w);
  const transIndex = frame.gce.transparent ? frame.gce.transparentIndex : -1;
  const bgIndex = w.backgroundIndex;
  const channels = hasAlpha ? 4 : 3;
  const canvas = Buffer.alloc(w.width * w.height * channels);

  // The logical-screen background is painted first; when it is the transparent
  // index the canvas starts fully transparent.
  if (bgIndex < entries && bgIndex !== transIndex) {
    const r = colourTable[bgIndex * 3], g = colourTable[bgIndex * 3 + 1], b = colourTable[bgIndex * 3 + 2];
    for (let i = 0; i < w.width * w.height; i++) {
      canvas[i * channels] = r;
      canvas[i * channels + 1] = g;
      canvas[i * channels + 2] = b;
      if (channels === 4) canvas[i * channels + 3] = 255;
    }
  }

  const raw = lzwDecode(frame.data, frame.minCodeSize, frame.width * frame.height);
  const rowOrder = [];
  if (frame.interlaced) {
    for (const [start, step] of [[0, 8], [4, 8], [2, 4], [1, 2]]) {
      for (let y = start; y < frame.height; y += step) rowOrder.push(y);
    }
  } else {
    for (let y = 0; y < frame.height; y++) rowOrder.push(y);
  }

  for (let i = 0; i < rowOrder.length; i++) {
    const y = frame.top + rowOrder[i];
    if (y < 0 || y >= w.height) continue;
    for (let x = 0; x < frame.width; x++) {
      const sx = frame.left + x;
      if (sx < 0 || sx >= w.width) continue;
      const idx = raw[i * frame.width + x];
      if (idx === transIndex) continue; // transparent: keep whatever is underneath
      if (idx >= entries) throw new Error('GIF: colour index ' + idx + ' out of range (' + entries + ' entries)');
      const d = (y * w.width + sx) * channels;
      canvas[d] = colourTable[idx * 3];
      canvas[d + 1] = colourTable[idx * 3 + 1];
      canvas[d + 2] = colourTable[idx * 3 + 2];
      if (channels === 4) canvas[d + 3] = 255;
    }
  }

  return {
    width: w.width, height: w.height, pages: w.frames.length,
    hasAlpha, channels, data: canvas, space: 'srgb', depth: 'uchar',
  };
}

module.exports = { isGIF, parseGIF, decodeGIF, walk, lzwDecode };
