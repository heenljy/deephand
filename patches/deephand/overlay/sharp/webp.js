'use strict';
/**
 * WebP container support for the pure-JS sharp replacement.
 *
 * WHAT IS REAL HERE: full RIFF/WebP container parsing - VP8 (lossy), VP8L
 * (lossless), VP8X (extended: canvas size, ICC/alpha/EXIF/XMP/animation flags)
 * and ANMF frame counting - so metadata() reports format/width/height/hasAlpha/
 * pages correctly for every WebP variant.
 *
 * WHAT IS NOT IMPLEMENTED: pixel decoding and pixel encoding.
 *   - VP8 lossy decoding needs a full bool decoder, intra prediction, inverse
 *     DCT and loop filtering.
 *   - VP8L lossless decoding/encoding needs the complete prefix-code layer
 *     (5 alphabets, the code-length alphabet, meta-Huffman images, colour cache,
 *     LZ77 with the plane-code distance mapping) plus the four transforms.
 *
 * A VP8L encoder was deliberately NOT shipped: this device has no reference
 * WebP decoder (no libwebp, no ImageMagick/ffmpeg/python, no WASM decoder, and
 * every WebP file present is VP8 lossy), so a hand-written VP8L bitstream could
 * only ever be validated against its own decoder. Emitting bytes that every
 * real decoder might reject - and that would then be persisted as the user's
 * attachment - is worse than failing loudly, so both directions throw.
 *
 * This is reported honestly rather than papered over with JPEG/PNG bytes.
 */

function isWebP(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 12 &&
    buf.toString('latin1', 0, 4) === 'RIFF' &&
    buf.toString('latin1', 8, 12) === 'WEBP';
}

/** Parse the RIFF container into its chunks. */
function chunks(buf) {
  if (!isWebP(buf)) throw new Error('WebP: not a WebP file (bad RIFF/WEBP signature)');
  const riffSize = buf.readUInt32LE(4);
  if (riffSize + 8 > buf.length && riffSize + 8 > buf.length + 1) {
    throw new Error('WebP: truncated RIFF payload');
  }
  const list = [];
  let off = 12;
  const end = Math.min(buf.length, riffSize + 8);
  while (off + 8 <= end) {
    const id = buf.toString('latin1', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (off + 8 + size > buf.length) throw new Error('WebP: truncated "' + id + '" chunk');
    list.push({ id, size, start: off + 8, data: buf.subarray(off + 8, off + 8 + size) });
    off += 8 + size + (size & 1); // chunks are padded to even sizes
  }
  if (list.length === 0) throw new Error('WebP: no chunks found');
  return list;
}

function parseVP8L(data) {
  if (data.length < 5 || data[0] !== 0x2f) throw new Error('WebP: bad VP8L signature byte');
  // VP8L bit fields are LSB-first; the header is 32 bits after the signature.
  const v = data.readUInt32LE(1);
  return {
    width: (v & 0x3fff) + 1,
    height: ((v >>> 14) & 0x3fff) + 1,
    hasAlpha: ((v >>> 28) & 1) === 1,
    version: (v >>> 29) & 7,
  };
}

function parseVP8(data) {
  if (data.length < 10) throw new Error('WebP: truncated VP8 frame header');
  // Key frames carry a 3-byte start code after the 3-byte frame tag.
  const keyFrame = (data[0] & 1) === 0;
  if (!keyFrame) throw new Error('WebP: VP8 non-key frame is not a valid still image');
  if (!(data[3] === 0x9d && data[4] === 0x01 && data[5] === 0x2a)) {
    throw new Error('WebP: bad VP8 start code');
  }
  return {
    width: data.readUInt16LE(6) & 0x3fff,
    height: data.readUInt16LE(8) & 0x3fff,
    hasAlpha: false,
  };
}

function parseVP8X(data) {
  if (data.length < 10) throw new Error('WebP: truncated VP8X header');
  const flags = data[0];
  const width = (data[4] | (data[5] << 8) | (data[6] << 16)) + 1;
  const height = (data[7] | (data[8] << 8) | (data[9] << 16)) + 1;
  return {
    width, height,
    hasAlpha: (flags & 0x10) !== 0,
    animated: (flags & 0x02) !== 0,
    hasIcc: (flags & 0x20) !== 0,
    hasExif: (flags & 0x08) !== 0,
    hasXmp: (flags & 0x04) !== 0,
  };
}

/** Header-only parse (mirrors sharp's metadata(): no pixels are touched). */
function parseWebP(buf) {
  const list = chunks(buf);
  const out = {
    format: 'webp', width: 0, height: 0, pages: 1, hasAlpha: false,
    depth: 'uchar', space: 'srgb', channels: 3, lossless: false, animated: false,
  };
  let found = false;
  let vp8x = null;
  let frameCount = 0;
  let icc = null;
  const comments = [];

  for (const c of list) {
    if (c.id === 'VP8X') {
      vp8x = parseVP8X(c.data);
      out.width = vp8x.width;
      out.height = vp8x.height;
      out.hasAlpha = vp8x.hasAlpha;
      out.animated = vp8x.animated;
      if (vp8x.hasIcc) out.hasProfile = true;
      found = true;
    } else if (c.id === 'VP8 ') {
      const v = parseVP8(c.data);
      if (!found || out.width === 0) { out.width = v.width; out.height = v.height; }
      out.lossless = false;
      found = true;
    } else if (c.id === 'VP8L') {
      const v = parseVP8L(c.data);
      if (!found || out.width === 0) { out.width = v.width; out.height = v.height; }
      if (v.hasAlpha) out.hasAlpha = true;
      out.lossless = true;
      found = true;
    } else if (c.id === 'ALPH') {
      out.hasAlpha = true;
    } else if (c.id === 'ANMF') {
      frameCount++;
    } else if (c.id === 'ANIM') {
      out.animated = true;
    } else if (c.id === 'ICCP') {
      out.hasProfile = true;
      icc = Buffer.from(c.data);
    } else if (c.id === 'EXIF' || c.id === 'XMP ') {
      out.hasProfile = true;
    }
  }

  if (!found) throw new Error('WebP: no image data chunk (VP8/VP8L/VP8X) found');
  if (out.width === 0 || out.height === 0) throw new Error('WebP: zero-sized canvas');
  if (frameCount > 1) { out.pages = frameCount; out.animated = true; }
  out.channels = out.hasAlpha ? 4 : 3;
  if (icc) out.icc = icc;
  if (comments.length) out.comments = comments;
  return out;
}

const NO_DECODER = 'sharp-js: WebP pixel decoding is not implemented in this pure-JavaScript build '
  + '(a VP8 bool/DCT decoder and the full VP8L prefix-code layer would be required). '
  + 'Refusing to return wrong pixels for WebP input; re-encode the image as PNG or JPEG first.';

const NO_ENCODER = 'sharp-js: WebP pixel encoding is not implemented in this pure-JavaScript build. '
  + '.webp() deliberately throws instead of emitting PNG or JPEG bytes under a WebP name. '
  + 'Use .png() or .jpeg() for this image instead.';

function decodeWebP(buf) {
  const meta = parseWebP(buf);
  const kind = meta.lossless ? 'VP8L lossless' : 'VP8 lossy';
  const err = new Error(NO_DECODER + ' (input is ' + kind + ', ' + meta.width + 'x' + meta.height + ')');
  err.code = 'ERR_SHARP_JS_WEBP_DECODE_UNSUPPORTED';
  throw err;
}

function encodeWebPLossless() {
  const err = new Error(NO_ENCODER);
  err.code = 'ERR_SHARP_JS_WEBP_ENCODE_UNSUPPORTED';
  throw err;
}

module.exports = {
  isWebP, parseWebP, decodeWebP, encodeWebPLossless, chunks,
  decodeAvailable: false,
  encodeAvailable: false,
};
