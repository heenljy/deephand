'use strict';
/**
 * Pure-JavaScript JPEG codec - Node built-ins only.
 *
 * Decode: baseline sequential (SOF0), extended sequential (SOF1) and progressive
 *         (SOF2) Huffman-coded DCT, 8-bit precision, grayscale/YCbCr/CMYK/YCCK,
 *         every subsampling factor (4:4:4 / 4:2:2 / 4:2:0 / 4:1:1 / ...), restart
 *         markers, standard Annex-K Huffman tables when a stream omits DHT, and
 *         libjpeg-compatible "fancy" (triangle) chroma upsampling.
 * Encode: real baseline sequential JPEG with quality-scaled Annex-K quantisation
 *         tables and 4:4:4 / 4:2:2 / 4:2:0 chroma subsampling.
 *
 * Unsupported (clear errors, never wrong pixels): 12-bit precision, arithmetic
 * coding, lossless/hierarchical modes.
 */

// Natural-order index of each zig-zag position (ITU T.81 Figure A.6 order).
const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5,
  12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51,
  58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

// Inverse of ZIGZAG: natural (raster) index -> zig-zag position.
const ZIGZAG_INV = (() => {
  const inv = new Int32Array(64);
  for (let i = 0; i < 64; i++) inv[ZIGZAG[i]] = i;
  return inv;
})();

// Annex K quantisation tables (luminance / chrominance).
const STD_LUMA_QUANT = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55,
  14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];
const STD_CHROMA_QUANT = [
  17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99,
  24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
];

// Annex K Huffman tables: [bits[1..16], values[]].
const STD_DC_LUMA_BITS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const STD_DC_LUMA_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const STD_DC_CHROMA_BITS = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
const STD_DC_CHROMA_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const STD_AC_LUMA_BITS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
const STD_AC_LUMA_VALS = [
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
  0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
  0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
  0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
  0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
  0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
  0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
  0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
  0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
  0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];
const STD_AC_CHROMA_BITS = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
const STD_AC_CHROMA_VALS = [
  0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71,
  0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0,
  0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26,
  0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
  0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
  0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
  0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5,
  0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
  0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
  0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];

function isJPEG(buf) {
  return Buffer.isBuffer(buf) && buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8;
}

/* --------------------------------------------------------------- metadata */

/**
 * Header parse: reads marker segments up to (but not including) the entropy data.
 * `exif` is deliberately NOT reported: this build performs no EXIF orientation
 * handling, so claiming EXIF metadata would let a caller rotate dimensions that
 * the pixel pipeline never rotates.
 */
function parseJPEG(buf) {
  if (!isJPEG(buf)) throw new Error('JPEG: not a JPEG file (missing SOI)');
  let frame = null;
  let adobe = null;
  let jfif = false;
  const iccParts = [];
  let iccCount = 0;
  const comments = [];
  let off = 2;
  while (off + 4 <= buf.length) {
    if (buf[off] !== 0xff) { off++; continue; } // resync over fill bytes
    let marker = buf[off + 1];
    while (marker === 0xff && off + 2 < buf.length) { off++; marker = buf[off + 1]; }
    off += 2;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9) break;
    if (off + 2 > buf.length) break;
    const len = buf.readUInt16BE(off);
    if (len < 2 || off + len > buf.length) throw new Error('JPEG: truncated marker segment');
    const seg = buf.subarray(off + 2, off + len);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (seg.length < 6) throw new Error('JPEG: short SOF');
      const precision = seg[0];
      const height = seg.readUInt16BE(1);
      const width = seg.readUInt16BE(3);
      const nc = seg[5];
      if (seg.length < 6 + nc * 3) throw new Error('JPEG: short SOF component list');
      if (width === 0 || height === 0) throw new Error('JPEG: zero-sized frame');
      const comps = [];
      for (let i = 0; i < nc; i++) {
        comps.push({ id: seg[6 + i * 3], h: seg[7 + i * 3] >> 4, v: seg[7 + i * 3] & 15, tq: seg[8 + i * 3] });
      }
      for (const c of comps) {
        if (c.h < 1 || c.v < 1 || c.h > 4 || c.v > 4) throw new Error('JPEG: invalid sampling factor');
      }
      frame = { marker, precision, width, height, components: comps };
      if (marker === 0xca) throw new Error('JPEG: arithmetic-coded frames are not supported');
      if (marker === 0xc3 || marker === 0xc7 || marker === 0xcb || marker === 0xcd || marker === 0xce || marker === 0xcf) {
        throw new Error('JPEG: lossless/hierarchical/arithmetic frame types are not supported');
      }
      break; // header-only probe stops at the first frame header
    }
    if (marker === 0xe0 && seg.length >= 5 && seg.toString('latin1', 0, 5) === 'JFIF\0') jfif = true;
    if (marker === 0xee && seg.length >= 12 && seg.toString('latin1', 0, 5) === 'Adobe') {
      adobe = { transform: seg[11] };
    }
    if (marker === 0xe2 && seg.length > 14 && seg.toString('latin1', 0, 12) === 'ICC_PROFILE\0') {
      iccParts.push({ seq: seg[12], total: seg[13], data: seg.subarray(14) });
      iccCount = seg[13];
    }
    if (marker === 0xfe) comments.push(seg.toString('latin1'));
    off += len;
  }
  if (!frame) throw new Error('JPEG: no frame header (SOF) found');
  const { width, height, components, precision, marker } = frame;
  const out = {
    format: 'jpeg',
    width,
    height,
    pages: 1,
    hasAlpha: false,
    depth: precision > 8 ? 'ushort' : 'uchar',
    space: 'srgb',
    channels: components.length,
    progressive: marker === 0xc2,
  };
  const cmyk = components.length === 4 && adobe && adobe.transform !== 0;
  const grey = components.length === 1;
  if (cmyk) out.space = 'cmyk';
  else if (grey) out.space = 'b-w';
  if (iccParts.length > 0 && iccParts.length === iccCount) {
    iccParts.sort((a, b) => a.seq - b.seq);
    out.hasProfile = true;
    out.icc = Buffer.concat(iccParts.map((p) => p.data));
  } else if (iccParts.length > 0) {
    out.hasProfile = true;
  }
  if (comments.length > 0) out.comments = comments;
  void jfif;
  return out;
}

/* -------------------------------------------------------------- decoding */

/** MSB-first bit reader with 0xFF00 de-stuffing and restart-marker awareness. */
class BitReader {
  constructor(data, pos) {
    this.data = data;
    this.pos = pos;
    this.bitBuf = 0;
    this.bitCnt = 0;
    this.eof = false;
    this.marker = 0;
  }
  /** Refill one byte, transparently consuming the 0x00 stuffed after an 0xFF. */
  fill() {
    if (this.eof) { this.bitBuf = (this.bitBuf << 8) | 0xff; this.bitCnt += 8; return; }
    if (this.pos >= this.data.length) { this.eof = true; this.bitBuf = (this.bitBuf << 8) | 0xff; this.bitCnt += 8; return; }
    let b = this.data[this.pos++];
    if (b === 0xff) {
      const next = this.pos < this.data.length ? this.data[this.pos] : 0xd9;
      if (next === 0x00) {
        this.pos++; // stuffed zero
      } else if (next >= 0xd0 && next <= 0xd7) {
        // A restart marker: signal it and leave the marker for the caller.
        this.pos--;
        this.marker = next;
        this.eof = true;
        this.bitBuf = (this.bitBuf << 8) | 0xff;
        this.bitCnt += 8;
        return;
      } else {
        this.eof = true;
        this.bitBuf = (this.bitBuf << 8) | 0xff;
        this.bitCnt += 8;
        return;
      }
    }
    this.bitBuf = (this.bitBuf << 8) | b;
    this.bitCnt += 8;
  }
  bit() {
    if (this.bitCnt === 0) this.fill();
    this.bitCnt--;
    return (this.bitBuf >> this.bitCnt) & 1;
  }
  bits(n) {
    let v = 0;
    while (n > 0) {
      if (this.bitCnt === 0) this.fill();
      const take = Math.min(n, this.bitCnt);
      v = (v << take) | ((this.bitBuf >> (this.bitCnt - take)) & ((1 << take) - 1));
      this.bitCnt -= take;
      n -= take;
    }
    return v;
  }
  /**
   * P32b: drop the padding bits and consume the RSTn marker that must sit at the next byte
   * boundary. The encoder pads the last byte of an interval with 1-bits and then writes
   * FF D0-D7, but whether fill() already peeked at that marker depends on where the last
   * MCU happened to end. When it ended exactly on the byte boundary nothing was ever
   * peeked, the old code skipped the resync entirely, and the marker bytes were handed to
   * the Huffman decoder as entropy data -- "invalid Huffman code in entropy data" on every
   * MIUI screenshot (DRI 75/163) and on camera frames that carry a DRI.
   * Returns the consumed marker number, or 0 when no marker was found.
   */
  restart() {
    this.bitCnt = 0;
    this.bitBuf = 0;
    if (this.marker) {
      const m = this.marker;
      this.marker = 0;
      this.pos += 2; // fill() backed up to the 0xFF, so neither marker byte was consumed
      this.eof = false;
      return m;
    }
    let p = this.pos;
    // Repeated 0xFF bytes before a marker are legal fill bytes, not entropy data.
    while (p + 1 < this.data.length && this.data[p] === 0xff && this.data[p + 1] === 0xff) p++;
    if (p + 1 < this.data.length && this.data[p] === 0xff && this.data[p + 1] >= 0xd0 && this.data[p + 1] <= 0xd7) {
      const m = this.data[p + 1];
      this.pos = p + 2;
      this.eof = false;
      return m;
    }
    return 0;
  }
}

/** Build the canonical Huffman decode tables (ITU T.81 F.2.2.3). */
function buildHuffman(bits, vals) {
  const mincode = new Int32Array(17);
  const maxcode = new Int32Array(17).fill(-1);
  const valptr = new Int32Array(17);
  let code = 0;
  let k = 0;
  for (let len = 1; len <= 16; len++) {
    valptr[len] = k;
    mincode[len] = code;
    code += bits[len - 1];
    k += bits[len - 1];
    maxcode[len] = bits[len - 1] ? code - 1 : -1;
    code <<= 1; // next length doubles the code space
  }
  return { mincode, maxcode, valptr, vals, bits };
}

function decodeHuff(br, table) {
  let code = 0;
  for (let len = 1; len <= 16; len++) {
    code = (code << 1) | br.bit();
    const max = table.maxcode[len];
    if (max >= 0 && code <= max) {
      return table.vals[table.valptr[len] + code - table.mincode[len]];
    }
  }
  throw new Error('JPEG: invalid Huffman code in entropy data');
}

/** Sign-extend an n-bit magnitude per ITU T.81 F.2.2.1 (EXTEND). */
function extend(v, n) {
  return v < (1 << (n - 1)) ? v - (1 << n) + 1 : v;
}

/** Read the magnitude category and value of one non-zero coefficient. */
function receiveExtend(br, s) {
  if (s === 0) return 0;
  return extend(br.bits(s), s);
}

// Precomputed 8x8 DCT basis: M[u][x] = C(u) * cos((2x+1) u pi / 16).
const DCT_M = (() => {
  const m = [];
  for (let u = 0; u < 8; u++) {
    m.push(new Float64Array(8));
    for (let x = 0; x < 8; x++) {
      const c = u === 0 ? Math.SQRT1_2 : 1;
      m[u][x] = c * Math.cos(((2 * x + 1) * u * Math.PI) / 16) * 0.5;
    }
  }
  return m;
})();

/**
 * Inverse DCT of one dequantised block (natural order, level-shifted output).
 * Two separable 8x8 matrix multiplies; DC-only blocks - extremely common in flat
 * UI imagery - take a fast path.
 */
function idctBlock(coef, quant, out, outOff, outStride) {
  // Dequantise into a reusable float scratch. Both the coefficient block and the
  // quantisation table are in natural (raster) order.
  const dq = idctBlock._dq || (idctBlock._dq = new Float64Array(64));
  dq[0] = coef[0] * quant[0];
  let allACZero = true;
  for (let i = 1; i < 64; i++) {
    const c = coef[i];
    if (c !== 0) { allACZero = false; dq[i] = c * quant[i]; } else dq[i] = 0;
  }
  if (allACZero) {
    const v = Math.round(dq[0] / 8 + 128);
    const c = v < 0 ? 0 : v > 255 ? 255 : v;
    for (let y = 0; y < 8; y++) {
      const o = outOff + y * outStride;
      for (let x = 0; x < 8; x++) out[o + x] = c;
    }
    return;
  }
  const tmp = idctBlock._tmp || (idctBlock._tmp = new Float64Array(64));
  // Separable 2-D IDCT. Pass 1 transforms each row's horizontal frequencies:
  //   tmp[v*8 + x] = sum_u F[v][u] * M[u][x]
  for (let v = 0; v < 8; v++) {
    const r = v * 8;
    for (let x = 0; x < 8; x++) {
      let s = 0;
      for (let u = 0; u < 8; u++) s += dq[r + u] * DCT_M[u][x];
      tmp[v * 8 + x] = s;
    }
  }
  // Pass 2 transforms the vertical frequencies and applies the +128 level shift:
  //   f[y][x] = sum_v tmp[v*8 + x] * M[v][y]
  for (let x = 0; x < 8; x++) {
    for (let y = 0; y < 8; y++) {
      let s = 0;
      for (let v = 0; v < 8; v++) s += tmp[v * 8 + x] * DCT_M[v][y];
      const val = Math.round(s + 128);
      out[outOff + y * outStride + x] = val < 0 ? 0 : val > 255 ? 255 : val;
    }
  }
}

function buildQuantTable(seg) {
  const pq = seg[0] >> 4;
  const tq = seg[0] & 15;
  const table = new Int32Array(64);
  if (pq === 0) {
    for (let i = 0; i < 64; i++) table[ZIGZAG[i]] = seg[1 + i];
  } else if (pq === 1) {
    for (let i = 0; i < 64; i++) table[ZIGZAG[i]] = seg.readUInt16BE(1 + i * 2);
  } else {
    throw new Error('JPEG: invalid quantisation table precision');
  }
  return { tq, table };
}

/**
 * Decode one entropy-coded scan into the components' coefficient arrays.
 * Handles interleaved (Ns > 1) and single-component (Ns == 1) scans, which is
 * what progressive streams rely on.
 */
function decodeScan(buf, offset, frame, scanComponents, resetInterval, Ss, Se, Ah, Al) {
  const progressive = frame.progressive;
  const br = new BitReader(buf, offset);
  const comps = frame.components;
  const maxH = frame.maxH, maxV = frame.maxV;

  const mcusPerLine = Math.ceil(frame.width / (8 * maxH));
  const mcusPerColumn = Math.ceil(frame.height / (8 * maxV));

  const single = scanComponents.length === 1;
  // Non-interleaved scans walk the component's own block grid.
  const blocksPerLine = single ? Math.ceil(frame.width * scanComponents[0].h / (8 * maxH)) : 0;
  const blocksPerColumn = single ? Math.ceil(frame.height * scanComponents[0].v / (8 * maxV)) : 0;

  let eobrun = 0; // progressive AC end-of-band run counter
  let mcuIndex = 0;

  const totalMcus = single ? blocksPerLine * blocksPerColumn : mcusPerLine * mcusPerColumn;

  for (mcuIndex = 0; mcuIndex < totalMcus; mcuIndex++) {
    if (resetInterval && mcuIndex > 0 && mcuIndex % resetInterval === 0) {
      /* P32b: the interval ends here whether or not the reader ever peeked at the marker,
       * so the resync must not be conditional: byte-align, consume RSTn, then reset the DC
       * predictors and the EOB run -- that is the whole point of a restart interval
       * (T.81 F.2.2.4 / G.1.2.3). Dn is accepted as-is: those numbers are interchangeable
       * for decoding, and a few encoders restart the counter on every scan. */
      br.restart();
      for (const c of scanComponents) c.pred = 0;
      eobrun = 0;
    }
    if (single) {
      const comp = scanComponents[0];
      const line = Math.floor(mcuIndex / blocksPerLine);
      const row = mcuIndex % blocksPerLine;
      const blockOff = (line * comp.blocksPerLineForMcu + row) * 64;
      decodeBlock(br, comp, blockOff, Ss, Se, Ah, Al, progressive, () => eobrun, (v) => { eobrun = v; });
    } else {
      for (let i = 0; i < scanComponents.length; i++) {
        const comp = scanComponents[i];
        for (let v = 0; v < comp.v; v++) {
          for (let h = 0; h < comp.h; h++) {
            const mcuRow = Math.floor(mcuIndex / mcusPerLine);
            const mcuCol = mcuIndex % mcusPerLine;
            const blockRow = mcuRow * comp.v + v;
            const blockCol = mcuCol * comp.h + h;
            const blockOff = (blockRow * comp.blocksPerLineForMcu + blockCol) * 64;
            decodeBlock(br, comp, blockOff, Ss, Se, Ah, Al, progressive, () => eobrun, (v2) => { eobrun = v2; });
          }
        }
      }
    }
  }
  return br.pos;
}

/**
 * Decode one 8x8 block: sequential, progressive DC (first/refine) or progressive
 * AC (first/refine, ITU T.81 G.1.2.2/G.1.2.3).
 */
function decodeBlock(br, comp, blockOff, Ss, Se, Ah, Al, progressive, getEob, setEob) {

  const data = comp.blockData;
  if (!progressive) {
    // Sequential: DC then AC, one combined Huffman symbol per run.
    const t = decodeHuff(br, comp.dcTable);
    const diff = t === 0 ? 0 : receiveExtend(br, t);
    comp.pred += diff;
    data[blockOff] = comp.pred; // quantised; dequantised inside the IDCT
    let k = 1;
    while (k < 64) {
      const rs = decodeHuff(br, comp.acTable);
      const s = rs & 15;
      const r = rs >> 4;
      if (s === 0) {
        if (r !== 15) break; // EOB
        k += 16;
        continue;
      }
      k += r;
      if (k > 63) break;
      data[blockOff + ZIGZAG[k]] = receiveExtend(br, s);
      k++;
    }
    return;
  }

  const p1 = 1 << Al;
  const m1 = -1 << Al; // (-1) << Al : the refinement decrement for negative values

  if (Ss === 0) {
    // Progressive DC: first scan carries the difference, refinement scans carry one extra bit.
    if (Ah === 0) {
      const t = decodeHuff(br, comp.dcTable);
      const diff = t === 0 ? 0 : receiveExtend(br, t);
      comp.pred += diff;
      data[blockOff] = comp.pred << Al;
    } else {
      if (br.bit()) data[blockOff] |= p1;
    }
    return;
  }

  // Progressive AC.
  if (Ah === 0) {
    // First AC scan for this band: coefficients arrive as run/value pairs.
    if (getEob() > 0) { setEob(getEob() - 1); return; }
    let k = Ss;
    for (; k <= Se; k++) {
      const rs = decodeHuff(br, comp.acTable);
      const s = rs & 15;
      const r = rs >> 4;
      if (s === 0) {
        if (r !== 15) {
          setEob(1 << r);
          if (r) setEob(getEob() + br.bits(r));
          break;
        }
        k += 15; // ZRL: sixteen zero coefficients
        continue;
      }
      k += r;
      if (k > Se) break;
      data[blockOff + ZIGZAG[k]] = receiveExtend(br, s) * (1 << Al);
      void qt;
    }
    return;
  }

  // Refinement scan: existing nonzero coefficients get a correction bit; new
  // coefficients are inserted at +/- (1 << Al) where only a "1" bit is coded.
  let k = Ss;
  if (getEob() === 0) {
    for (; k <= Se; k++) {
      const rs = decodeHuff(br, comp.acTable);
      let s = rs & 15;
      const r = rs >> 4;
      if (s === 0) {
        if (r !== 15) {
          setEob(1 << r);
          if (r) setEob(getEob() + br.bits(r));
          break;
        }
      } else {
        if (s !== 1) throw new Error('JPEG: invalid progressive AC refinement symbol');
        s = br.bit() ? p1 : m1;
      }
      while (k <= Se) {
        const idx = blockOff + ZIGZAG[k];
        const z = data[idx];
        if (z !== 0) {
          // Refine an already-significant coefficient.
          if (br.bit() && (z & p1) === 0) data[idx] = z >= 0 ? z + p1 : z + m1;
        } else {
          if (r === 0) break;
          r--;
        }
        k++;
      }
      if (s !== 0 && k <= Se) {
        data[blockOff + ZIGZAG[k]] = s;
      }
    }
  }
  if (getEob() > 0) {
    for (; k <= Se; k++) {
      const idx = blockOff + ZIGZAG[k];
      const z = data[idx];
      if (z !== 0) {
        if (br.bit() && (z & p1) === 0) data[idx] = z >= 0 ? z + p1 : z + m1;
      }
    }
    setEob(getEob() - 1);
  }
}

/** Full decode to 8-bit sRGB pixels (3 channels). */
function decodeJPEG(buf) {
  const meta = parseJPEG(buf);
  if (meta.depth !== 'uchar') throw new Error('JPEG: only 8-bit precision is supported (' + meta.depth + ' found)');

  // Second pass over the marker stream: gather tables and scan positions.
  const quantTables = {};
  const huffDC = {};
  const huffAC = {};
  let frame = null;
  let restartInterval = 0;
  let adobe = null;
  const scans = [];
  let off = 2;
  let sawDHT = false;

  while (off + 4 <= buf.length) {
    if (buf[off] !== 0xff) { off++; continue; }
    let marker = buf[off + 1];
    while (marker === 0xff && off + 2 < buf.length) { off++; marker = buf[off + 1]; }
    off += 2;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9) break;
    const len = buf.readUInt16BE(off);
    if (len < 2 || off + len > buf.length) throw new Error('JPEG: truncated marker segment');
    const seg = buf.subarray(off + 2, off + len);
    if (marker === 0xdb) {
      /* P32a: one DQT segment may carry *every* quantisation table. Xiaomi's camera puts
       * luma (tq=0) and chroma (tq=1) into a single 128-byte segment, so reading seg[0]
       * alone left tq=1 unregistered and the scan died with "missing quantisation table 1"
       * -- on a file libjpeg decodes fine. Walk the whole segment instead: one pq/tq byte,
       * then 64 (8-bit) or 128 (16-bit) values per table. */
      let qoff = 0;
      while (qoff < seg.length) {
        const tableBytes = (seg[qoff] >> 4) === 1 ? 128 : 64;
        if (qoff + 1 + tableBytes > seg.length) throw new Error('JPEG: truncated quantisation table segment');
        const q = buildQuantTable(seg.subarray(qoff));
        quantTables[q.tq] = q.table;
        qoff += 1 + tableBytes;
      }
    } else if (marker === 0xc4) {
      sawDHT = true;
      let p = 0;
      while (p < seg.length) {
        const tc = seg[p] >> 4, th = seg[p] & 15;
        p++;
        const bits = new Array(16);
        let count = 0;
        for (let i = 0; i < 16; i++) { bits[i] = seg[p + i]; count += bits[i]; }
        p += 16;
        const vals = seg.subarray(p, p + count);
        p += count;
        if (tc === 0) huffDC[th] = buildHuffman(bits, vals);
        else huffAC[th] = buildHuffman(bits, vals);
      }
    } else if (marker === 0xdd) {
      restartInterval = seg.readUInt16BE(0);
    } else if (marker === 0xee && seg.length >= 12 && seg.toString('latin1', 0, 5) === 'Adobe') {
      adobe = { transform: seg[11] };
    } else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const nc = seg[5];
      const comps = [];
      for (let i = 0; i < nc; i++) {
        comps.push({
          id: seg[6 + i * 3],
          h: seg[7 + i * 3] >> 4,
          v: seg[7 + i * 3] & 15,
          tq: seg[8 + i * 3],
          pred: 0,
          blockData: null,
        });
      }
      let maxH = 1, maxV = 1;
      for (const c of comps) { if (c.h > maxH) maxH = c.h; if (c.v > maxV) maxV = c.v; }
      frame = {
        marker,
        precision: seg[0],
        height: seg.readUInt16BE(1),
        width: seg.readUInt16BE(3),
        components: comps,
        maxH,
        maxV,
        progressive: marker === 0xc2,
      };
      const mcusPerLine = Math.ceil(frame.width / (8 * maxH));
      const mcusPerColumn = Math.ceil(frame.height / (8 * maxV));
      for (const c of comps) {
        c.blocksPerLine = Math.ceil((frame.width * c.h) / (8 * maxH));
        c.blocksPerColumn = Math.ceil((frame.height * c.v) / (8 * maxV));
        c.blocksPerLineForMcu = mcusPerLine * c.h;
        c.blocksPerColumnForMcu = mcusPerColumn * c.v;
        c.blockData = new Int16Array(c.blocksPerLineForMcu * c.blocksPerColumnForMcu * 64);
      }
      frame.mcusPerLine = mcusPerLine;
      frame.mcusPerColumn = mcusPerColumn;
    } else if (marker === 0xda) {
      if (!frame) throw new Error('JPEG: SOS before SOF');
      const ns = seg[0];
      const scanComponents = [];
      for (let i = 0; i < ns; i++) {
        const cs = seg[1 + i * 2];
        const td = seg[2 + i * 2] >> 4;
        const ta = seg[2 + i * 2] & 15;
        const comp = frame.components.find((c) => c.id === cs);
        if (!comp) throw new Error('JPEG: scan references an unknown component');
        comp.dcTable = huffDC[td] || huffDC[0];
        comp.acTable = huffAC[ta] || huffAC[0];
        comp.quant = quantTables[comp.tq];
        if (!comp.quant) throw new Error('JPEG: missing quantisation table ' + comp.tq);
        if (!comp.dcTable || !comp.acTable) throw new Error('JPEG: missing Huffman table');
        scanComponents.push(comp);
      }
      const Ss = seg[1 + ns * 2];
      const Se = seg[2 + ns * 2];
      const a = seg[3 + ns * 2];
      scans.push({ start: off + len, components: scanComponents, Ss, Se, Ah: a >> 4, Al: a & 15 });
      // Skip to the next marker after this scan's entropy-coded data.
      let p = off + len;
      while (p + 1 < buf.length) {
        if (buf[p] === 0xff && buf[p + 1] !== 0x00 && !(buf[p + 1] >= 0xd0 && buf[p + 1] <= 0xd7) && buf[p + 1] !== 0xff) break;
        p++;
      }
      off = p;
      continue;
    }
    off += len;
  }

  if (!frame) throw new Error('JPEG: no frame header found');
  if (frame.precision !== 8) throw new Error('JPEG: only 8-bit precision is supported');
  if (!sawDHT) installStandardHuffman(huffDC, huffAC);

  for (const scan of scans) {
    if (!scan.components[0].dcTable) {
      // Tables may legitimately be defined between scans; refresh from the maps.
      for (const c of scan.components) {
        c.dcTable = huffDC[0];
        c.acTable = huffAC[0];
        c.quant = quantTables[c.tq];
      }
    }
    decodeScan(buf, scan.start, frame, scan.components, restartInterval, scan.Ss, scan.Se, scan.Ah, scan.Al);
  }

  return assembleImage(frame, adobe);
}

/** Annex K default Huffman tables for streams that omit DHT (e.g. MJPEG). */
function installStandardHuffman(huffDC, huffAC) {
  huffDC[0] = buildHuffman(STD_DC_LUMA_BITS, STD_DC_LUMA_VALS);
  huffDC[1] = buildHuffman(STD_DC_CHROMA_BITS, STD_DC_CHROMA_VALS);
  huffAC[0] = buildHuffman(STD_AC_LUMA_BITS, STD_AC_LUMA_VALS);
  huffAC[1] = buildHuffman(STD_AC_CHROMA_BITS, STD_AC_CHROMA_VALS);
}

/**
 * IDCT every component, upsample chroma ("fancy"/triangle filter, the libjpeg
 * default) and convert to RGB.
 */
function assembleImage(frame, adobe) {
  const width = frame.width, height = frame.height, components = frame.components;
  const maxH = frame.maxH, maxV = frame.maxV;
  const planes = [];

  for (let ci = 0; ci < components.length; ci++) {
    const c = components[ci];
    const pw = c.blocksPerLineForMcu * 8;
    const ph = c.blocksPerColumnForMcu * 8;
    const plane = Buffer.alloc(pw * ph);
    for (let by = 0; by < c.blocksPerColumnForMcu; by++) {
      for (let bx = 0; bx < c.blocksPerLineForMcu; bx++) {
        const blockOff = (by * c.blocksPerLineForMcu + bx) * 64;
        idctBlock(c.blockData.subarray(blockOff, blockOff + 64), c.quant, plane, by * 8 * pw + bx * 8, pw);
      }
    }
    planes.push({ plane, pw, ph, h: c.h, v: c.v });
  }

  // Real sample dimensions of each component plane inside the image.
  const sampleW = planes.map((p) => Math.ceil((width * p.h) / maxH));
  const sampleH = planes.map((p) => Math.ceil((height * p.v) / maxV));
  const nc = components.length;
  const out = Buffer.alloc(width * height * 3);

  if (nc === 1) {
    const g = planes[0];
    for (let y = 0; y < height; y++) {
      const sy = Math.min(g.ph - 1, y) * g.pw;
      for (let x = 0; x < width; x++) {
        const v = g.plane[sy + Math.min(g.pw - 1, x)];
        const o = (y * width + x) * 3;
        out[o] = v; out[o + 1] = v; out[o + 2] = v;
      }
    }
    return { width, height, channels: 3, data: out, hasAlpha: false, depth: 'uchar', space: 'b-w' };
  }

  const yPlane = planes[0];
  const isCMYK = nc === 4 && adobe && adobe.transform !== 0;
  const cbUp = makeUpsampler(planes[1], sampleW[1], sampleH[1], width, height);
  const crUp = makeUpsampler(planes[2], sampleW[2], sampleH[2], width, height);
  const kUp = isCMYK ? makeUpsampler(planes[3], sampleW[3], sampleH[3], width, height) : null;

  const yRow = Buffer.alloc(width);
  const cbRow = new Float64Array(width);
  const crRow = new Float64Array(width);
  const kRow = isCMYK ? new Float64Array(width) : null;

  for (let y = 0; y < height; y++) {
    const yOff = Math.min(yPlane.ph - 1, y) * yPlane.pw;
    if (yPlane.pw >= width) yPlane.plane.copy(yRow, 0, yOff, yOff + width);
    else for (let x = 0; x < width; x++) yRow[x] = yPlane.plane[yOff + Math.min(yPlane.pw - 1, x)];
    cbUp(y, cbRow);
    crUp(y, crRow);
    if (kUp) kUp(y, kRow);
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 3;
      const yv = yRow[x], cb = cbRow[x], cr = crRow[x];
      if (isCMYK) {
        // Four-component Adobe files are stored as inverted CMYK.
        const k = kRow[x];
        out[o] = clamp255(((255 - yv) * (255 - k)) / 255);
        out[o + 1] = clamp255(((255 - cb) * (255 - k)) / 255);
        out[o + 2] = clamp255(((255 - cr) * (255 - k)) / 255);
      } else {
        // ITU-R BT.601 YCbCr -> RGB, the transform JFIF/JPEG is defined on.
        out[o] = clamp255(yv + 1.402 * (cr - 128));
        out[o + 1] = clamp255(yv - 0.344136 * (cb - 128) - 0.714136 * (cr - 128));
        out[o + 2] = clamp255(yv + 1.772 * (cb - 128));
      }
    }
  }
  return {
    width, height, channels: 3, data: out, hasAlpha: false, depth: 'uchar',
    space: isCMYK ? 'cmyk' : 'srgb',
  };
}

function clamp255(v) {
  if (!(v > 0)) return 0; // also catches NaN
  if (v >= 255) return 255;
  const i = v | 0;
  return v - i > 0.5 ? i + 1 : i;
}

/**
 * Chroma upsampler matching libjpeg's default "fancy" (triangle) expansion:
 * chroma sample i is co-sited with output position i*scale, and the positions in
 * between are linearly interpolated. Every index is clamped into the plane, so a
 * partially padded block grid can never read out of bounds.
 * Returns (y, outRow) which fills one full-width row of interpolated samples.
 */
function makeUpsampler(pl, sampleW, sampleH, fullW, fullH) {
  const maxX = Math.max(0, sampleW - 1);
  const maxY = Math.max(0, sampleH - 1);
  if (sampleW === fullW && sampleH === fullH) {
    return (y, out) => {
      const off = Math.min(pl.ph - 1, y) * pl.pw;
      for (let x = 0; x < fullW; x++) out[x] = pl.plane[off + x];
    };
  }
  const scaleX = fullW / sampleW;
  const scaleY = fullH / sampleH;
  const xi = new Int32Array(fullW);
  const xf = new Float64Array(fullW);
  for (let x = 0; x < fullW; x++) {
    const fx = x / scaleX;
    let x0 = Math.floor(fx);
    if (x0 > maxX) x0 = maxX;
    if (x0 < 0) x0 = 0;
    xi[x] = x0;
    const d = fx - x0;
    xf[x] = d < 0 ? 0 : d > 1 ? 1 : d;
  }
  return (y, out) => {
    const fy = y / scaleY;
    let y0 = Math.floor(fy);
    if (y0 > maxY) y0 = maxY;
    if (y0 < 0) y0 = 0;
    const y1 = y0 < maxY ? y0 + 1 : y0;
    const dyRaw = fy - y0;
    const dy = dyRaw < 0 ? 0 : dyRaw > 1 ? 1 : dyRaw;
    const r0 = y0 * pl.pw;
    const r1 = y1 * pl.pw;
    for (let x = 0; x < fullW; x++) {
      const x0 = xi[x];
      const x1 = x0 < maxX ? x0 + 1 : x0;
      const dx = xf[x];
      const a = pl.plane[r0 + x0], b = pl.plane[r0 + x1];
      const c = pl.plane[r1 + x0], d = pl.plane[r1 + x1];
      const top = a + (b - a) * dx;
      const bot = c + (d - c) * dx;
      out[x] = top + (bot - top) * dy;
    }
  };
}

/* -------------------------------------------------------------- encoding */

class BitWriter {
  constructor() {
    this.buf = Buffer.alloc(1024);
    this.len = 0;
    this.bitBuf = 0;
    this.bitCnt = 0;
  }
  byte(b) {
    if (this.len === this.buf.length) {
      const nb = Buffer.alloc(this.buf.length * 2);
      this.buf.copy(nb);
      this.buf = nb;
    }
    this.buf[this.len++] = b;
  }
  writeBits(code, size) {
    // Emit MSB-first; every 0xFF byte is followed by a stuffed 0x00.
    for (let i = size - 1; i >= 0; i--) {
      this.bitBuf = (this.bitBuf << 1) | ((code >> i) & 1);
      this.bitCnt++;
      if (this.bitCnt === 8) {
        this.byte(this.bitBuf & 0xff);
        if ((this.bitBuf & 0xff) === 0xff) this.byte(0x00);
        this.bitBuf = 0;
        this.bitCnt = 0;
      }
    }
  }
  flush() {
    while (this.bitCnt !== 0) this.writeBits(1, 1); // pad with 1 bits
    return this.buf.subarray(0, this.len);
  }
  /** Byte-align and append a marker. */
  marker(m) {
    this.flush();
    this.byte(0xff);
    this.byte(m);
  }
  raw(b) {
    this.flush();
    this.byte(b);
  }
}

/** Build canonical Huffman code lengths -> codes for encoding. */
function buildEncoderTable(bits, vals) {
  const codes = new Int32Array(vals.length);
  const sizes = new Int32Array(vals.length);
  const lookup = new Map();
  let code = 0;
  let k = 0;
  for (let len = 1; len <= 16; len++) {
    for (let i = 0; i < bits[len - 1]; i++) {
      codes[k] = code;
      sizes[k] = len;
      lookup.set(vals[k], { code, size: len });
      code++;
      k++;
    }
    code <<= 1;
  }
  return { codes, sizes, lookup, bits, vals };
}

const ENC_DC_LUMA = buildEncoderTable(STD_DC_LUMA_BITS, STD_DC_LUMA_VALS);
const ENC_AC_LUMA = buildEncoderTable(STD_AC_LUMA_BITS, STD_AC_LUMA_VALS);
const ENC_DC_CHROMA = buildEncoderTable(STD_DC_CHROMA_BITS, STD_DC_CHROMA_VALS);
const ENC_AC_CHROMA = buildEncoderTable(STD_AC_CHROMA_BITS, STD_AC_CHROMA_VALS);

/** Number of bits needed to represent |v| (the JPEG "category"). */
function magnitudeCategory(v) {
  let a = v < 0 ? -v : v;
  let n = 0;
  while (a) { n++; a >>= 1; }
  return n;
}

/** Forward DCT (separable, using the same basis matrix as the IDCT). */
function fdctBlock(input, out, inOff, inStride) {
  const tmp = fdctBlock._tmp || (fdctBlock._tmp = new Float64Array(64));
  for (let y = 0; y < 8; y++) {
    const r = y * 8;
    for (let u = 0; u < 8; u++) {
      const row = DCT_M[u];
      let s = 0;
      for (let x = 0; x < 8; x++) s += (input[inOff + y * inStride + x] - 128) * row[x];
      tmp[r + u] = s;
    }
  }
  for (let u = 0; u < 8; u++) {
    for (let v = 0; v < 8; v++) {
      const row = DCT_M[v];
      let s = 0;
      for (let y = 0; y < 8; y++) s += tmp[y * 8 + u] * row[y];
      out[v * 8 + u] = s;
    }
  }
}

/** Scale an Annex-K table by quality (1..100) the way libjpeg does. */
function scaleQuantTable(base, quality) {
  const q = Math.max(1, Math.min(100, quality));
  const scale = q < 50 ? Math.floor(5000 / q) : 200 - q * 2;
  const out = new Int32Array(64);
  for (let i = 0; i < 64; i++) {
    const v = Math.floor((base[i] * scale + 50) / 100);
    out[i] = Math.max(1, Math.min(255, v));
  }
  return out;
}

/**
 * Encode 8-bit RGB pixels as a baseline sequential JPEG.
 * opts: { quality = 80, chromaSubsampling = '4:2:0', mozjpeg, progressive }
 * RGBA input is composited onto white (sharp's default flatten background).
 */
function encodeJPEG(pixels, width, height, channels, opts) {
  opts = opts || {};
  if (width <= 0 || height <= 0) throw new Error('JPEG encode: empty image');
  const quality = opts.quality === undefined ? 80 : opts.quality;
  const sub = opts.chromaSubsampling || '4:2:0';
  let hSamp, vSamp;
  if (sub === '4:4:4' || sub === '1x1' || sub === '4:4:4,4:4:4,4:4:4') { hSamp = 1; vSamp = 1; }
  else if (sub === '4:2:2' || sub === '2x1' || sub === '4:2:2,4:2:2,4:2:2') { hSamp = 2; vSamp = 1; }
  else if (sub === '4:2:0' || sub === '2x2' || sub === '4:2:0,4:2:0,4:2:0') { hSamp = 2; vSamp = 2; }
  else if (sub === '4:1:1' || sub === '4:1:1,4:1:1,4:1:1') { hSamp = 4; vSamp = 1; }
  else throw new Error('JPEG encode: unsupported chromaSubsampling ' + JSON.stringify(sub));

  // Build planar RGB.
  const n = width * height;
  const R = Buffer.alloc(n), G = Buffer.alloc(n), B = Buffer.alloc(n);
  if (channels === 3) {
    for (let i = 0; i < n; i++) { R[i] = pixels[i * 3]; G[i] = pixels[i * 3 + 1]; B[i] = pixels[i * 3 + 2]; }
  } else if (channels === 4) {
    for (let i = 0; i < n; i++) {
      const a = pixels[i * 4 + 3];
      if (a === 255) { R[i] = pixels[i * 4]; G[i] = pixels[i * 4 + 1]; B[i] = pixels[i * 4 + 2]; }
      else {
        // Composite onto white, the default JPEG background.
        R[i] = ((pixels[i * 4] * a + 255 * (255 - a)) / 255) | 0;
        G[i] = ((pixels[i * 4 + 1] * a + 255 * (255 - a)) / 255) | 0;
        B[i] = ((pixels[i * 4 + 2] * a + 255 * (255 - a)) / 255) | 0;
      }
    }
  } else {
    throw new Error('JPEG encode: only 3 or 4 channel 8-bit input supported');
  }

  // BT.601 RGB -> YCbCr.
  const Y = Buffer.alloc(n), Cb = Buffer.alloc(n), Cr = Buffer.alloc(n);
  for (let i = 0; i < n; i++) {
    const r = R[i], g = G[i], b = B[i];
    let y = 0.299 * r + 0.587 * g + 0.114 * b;
    let cb = -0.168736 * r - 0.331264 * g + 0.5 * b + 128;
    let cr = 0.5 * r - 0.418688 * g - 0.081312 * b + 128;
    Y[i] = y < 0 ? 0 : y > 255 ? 255 : Math.round(y);
    Cb[i] = cb < 0 ? 0 : cb > 255 ? 255 : Math.round(cb);
    Cr[i] = cr < 0 ? 0 : cr > 255 ? 255 : Math.round(cr);
  }

  // Subsample chroma by box averaging.
  const cw = Math.ceil(width / hSamp);
  const ch = Math.ceil(height / vSamp);
  const CbS = Buffer.alloc(cw * ch), CrS = Buffer.alloc(cw * ch);
  if (hSamp === 1 && vSamp === 1) {
    Cb.copy(CbS); Cr.copy(CrS);
  } else {
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        let scb = 0, scr = 0, cnt = 0;
        for (let dy = 0; dy < vSamp; dy++) {
          const sy = y * vSamp + dy;
          if (sy >= height) break;
          for (let dx = 0; dx < hSamp; dx++) {
            const sx = x * hSamp + dx;
            if (sx >= width) break;
            const si = sy * width + sx;
            scb += Cb[si]; scr += Cr[si]; cnt++;
          }
        }
        CbS[y * cw + x] = Math.round(scb / cnt);
        CrS[y * cw + x] = Math.round(scr / cnt);
      }
    }
  }

  const lumaQ = scaleQuantTable(STD_LUMA_QUANT, quality);
  const chromaQ = scaleQuantTable(STD_CHROMA_QUANT, quality);

  const out = new BitWriter();
  out.byte(0xff); out.byte(0xd8); // SOI
  // JFIF APP0
  const app0 = Buffer.from([0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
  writeMarker(out, 0xe0, app0);
  writeDQT(out, 0, lumaQ);
  writeDQT(out, 1, chromaQ);
  writeSOF0(out, width, height, hSamp, vSamp);
  writeDHT(out, 0, 0, STD_DC_LUMA_BITS, STD_DC_LUMA_VALS);
  writeDHT(out, 1, 0, STD_AC_LUMA_BITS, STD_AC_LUMA_VALS);
  writeDHT(out, 0, 1, STD_DC_CHROMA_BITS, STD_DC_CHROMA_VALS);
  writeDHT(out, 1, 1, STD_AC_CHROMA_BITS, STD_AC_CHROMA_VALS);
  const sos = Buffer.from([3, 1, (0 << 4) | 0, 2, (1 << 4) | 1, 3, (1 << 4) | 1, 0, 63, 0]);
  writeMarker(out, 0xda, sos);

  const mcusX = Math.ceil(width / (8 * hSamp));
  const mcusY = Math.ceil(height / (8 * vSamp));
  const block = new Int16Array(64);
  const coef = new Float64Array(64);
  const pad = Buffer.alloc(8 * 8);
  let predY = 0, predCb = 0, predCr = 0;

  const emitBlock = (coefs, quant, dcTable, acTable, predRef) => {
    // Quantise in zig-zag order and emit DC + AC with the standard tables.
    const q = new Int32Array(64);
    for (let i = 0; i < 64; i++) {
      q[ZIGZAG_INV[i]] = Math.round(coefs[i] / quant[i]);
      void i;
    }
    const diff = q[0] - predRef.v;
    predRef.v = q[0];
    const s = magnitudeCategory(diff);
    const dc = dcTable.lookup.get(s);
    out.writeBits(dc.code, dc.size);
    if (s) out.writeBits(diff < 0 ? diff - 1 + (1 << s) : diff, s);
    let run = 0;
    for (let k = 1; k < 64; k++) {
      const v = q[k]; // q is already indexed by zig-zag position
      if (v === 0) { run++; continue; }
      while (run > 15) {
        const z = acTable.lookup.get(0xf0);
        out.writeBits(z.code, z.size);
        run -= 16;
      }
      const sz = magnitudeCategory(v);
      const sym = acTable.lookup.get((run << 4) | sz);
      if (!sym) throw new Error('JPEG encode: coefficient out of range');
      out.writeBits(sym.code, sym.size);
      out.writeBits(v < 0 ? v - 1 + (1 << sz) : v, sz);
      run = 0;
    }
    if (run > 0) {
      const eob = acTable.lookup.get(0x00);
      out.writeBits(eob.code, eob.size);
    }
  };

  const preds = [{ v: 0 }, { v: 0 }, { v: 0 }];
  for (let my = 0; my < mcusY; my++) {
    for (let mx = 0; mx < mcusX; mx++) {
      // Luma: hSamp x vSamp blocks.
      for (let by = 0; by < vSamp; by++) {
        for (let bx = 0; bx < hSamp; bx++) {
          const ox = mx * 8 * hSamp + bx * 8;
          const oy = my * 8 * vSamp + by * 8;
          fillBlock8(Y, width, height, ox, oy, pad);
          fdctBlock(pad, coef, 0, 8);
          emitBlock(coef, lumaQ, ENC_DC_LUMA, ENC_AC_LUMA, preds[0]);
        }
      }
      for (let ci = 0; ci < 2; ci++) {
        const src = ci === 0 ? CbS : CrS;
        fillBlock8(src, cw, ch, mx * 8, my * 8, pad);
        fdctBlock(pad, coef, 0, 8);
        emitBlock(coef, chromaQ, ENC_DC_CHROMA, ENC_AC_CHROMA, preds[ci + 1]);
      }
    }
  }
  predY = preds[0].v; predCb = preds[1].v; predCr = preds[2].v;
  void predY; void predCb; void predCr; void block;

  out.marker(0xd9); // EOI
  return Buffer.from(out.flush());
}

/** Copy an 8x8 sample block, replicating the last row/column at the edges. */
function fillBlock8(src, sw, sh, ox, oy, dst) {
  for (let y = 0; y < 8; y++) {
    const sy = Math.min(sh - 1, oy + y);
    const row = sy * sw;
    for (let x = 0; x < 8; x++) {
      const sx = Math.min(sw - 1, ox + x);
      dst[y * 8 + x] = src[row + sx];
    }
  }
}

function writeMarker(out, marker, payload) {
  out.raw(0xff);
  out.raw(marker);
  out.raw((payload.length + 2) >> 8);
  out.raw((payload.length + 2) & 0xff);
  for (let i = 0; i < payload.length; i++) out.raw(payload[i]);
}

function writeDQT(out, id, table) {
  const payload = Buffer.alloc(1 + 64);
  payload[0] = id & 15;
  for (let i = 0; i < 64; i++) payload[1 + i] = table[ZIGZAG[i]];
  writeMarker(out, 0xdb, payload);
}

function writeSOF0(out, width, height, hSamp, vSamp) {
  const payload = Buffer.alloc(6 + 9);
  payload[0] = 8;
  payload.writeUInt16BE(height, 1);
  payload.writeUInt16BE(width, 3);
  payload[5] = 3;
  payload[6] = 1; payload[7] = (hSamp << 4) | vSamp; payload[8] = 0;
  payload[9] = 2; payload[10] = 0x11; payload[11] = 1;
  payload[12] = 3; payload[13] = 0x11; payload[14] = 1;
  writeMarker(out, 0xc0, payload);
}

function writeDHT(out, cls, id, bits, vals) {
  const payload = Buffer.alloc(1 + 16 + vals.length);
  payload[0] = (cls << 4) | id;
  for (let i = 0; i < 16; i++) payload[1 + i] = bits[i];
  for (let i = 0; i < vals.length; i++) payload[17 + i] = vals[i];
  writeMarker(out, 0xc4, payload);
}

module.exports = {
  isJPEG, parseJPEG, decodeJPEG, encodeJPEG,
  ZIGZAG, STD_LUMA_QUANT, STD_CHROMA_QUANT, scaleQuantTable,
};
