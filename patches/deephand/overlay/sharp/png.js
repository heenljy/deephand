'use strict';
/**
 * Pure-JavaScript PNG codec (decode + encode) - Node built-ins only.
 *
 * Decode:  bit depths 1/2/4/8/16, colour types 0/2/3/4/6, interlace 0 and Adam7,
 *          all five scanline filters, tRNS transparency, iCCP/sRGB/gAMA/cHRM,
 *          text chunks and APNG frame counting.
 * Encode:  8-bit truecolour (RGB / RGBA) with adaptive per-row filtering, or
 *          8-bit palette output (median-cut quantiser) when `palette: true`.
 *
 * 16-bit sources are down-converted to 8-bit (>> 8). The *reported* metadata
 * depth stays "ushort" so callers know the stored data was 16-bit.
 */

const zlib = require('zlib');

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// [xStart, yStart, xStep, yStep] for the seven Adam7 passes.
const ADAM7 = [
  [0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4],
  [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2],
];

const CHANNELS_FOR_COLOUR_TYPE = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function isPNG(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 8 && buf.subarray(0, 8).equals(SIGNATURE);
}

/** Walk the chunk list; the callback decides when to stop. */
function eachChunk(buf, onChunk) {
  let off = 8;
  while (off + 8 <= buf.length) {
    const length = buf.readUInt32BE(off);
    if (length > 0x7fffffff || off + 12 + length > buf.length) {
      throw new Error('PNG: truncated chunk at offset ' + off);
    }
    const type = buf.toString('latin1', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + length);
    onChunk(type, data);
    if (type === 'IEND') return true;
    off += 12 + length;
  }
  return false;
}

/**
 * Header-only parse. Mirrors sharp's `metadata()` semantics: a PNG whose IHDR is
 * intact yields metadata even when the pixel data later turns out to be corrupt,
 * because the *full* decode is a separate operation.
 */
function parsePNG(buf) {
  if (!isPNG(buf)) throw new Error('PNG: not a PNG file (bad signature)');
  let ihdr = null;
  const out = {
    format: 'png', width: 0, height: 0, pages: 1, hasAlpha: false,
    depth: 'uchar', space: 'srgb', bitDepth: 8, colourType: 6, interlace: 0,
  };
  let sawIDAT = false;
  let paletteEntries = 0;
  let trns = null;
  let iccName = null;
  let iccData = null;
  let haveSRGB = false;
  let haveGAMA = false;
  let haveCHRM = false;
  let acTL = null;
  const comments = [];
  let finished = false;

  try {
    finished = eachChunk(buf, (type, data) => {
      switch (type) {
        case 'IHDR': {
          if (data.length < 13) throw new Error('PNG: short IHDR');
          ihdr = {
            width: data.readUInt32BE(0),
            height: data.readUInt32BE(4),
            bitDepth: data[8],
            colourType: data[9],
            compression: data[10],
            filter: data[11],
            interlace: data[12],
          };
          break;
        }
        case 'PLTE': paletteEntries = Math.floor(data.length / 3); break;
        case 'tRNS': trns = data; break;
        case 'IDAT': sawIDAT = true; break;
        case 'iCCP': {
          const nul = data.indexOf(0);
          if (nul < 0) throw new Error('PNG: malformed iCCP');
          iccName = data.toString('latin1', 0, nul);
          if (data[nul + 1] !== 0) throw new Error('PNG: unsupported iCCP compression method');
          try {
            iccData = zlib.inflateSync(data.subarray(nul + 2));
          } catch (e) {
            iccData = null; // a corrupt profile must not hide the pixels
          }
          break;
        }
        case 'sRGB': haveSRGB = true; break;
        case 'gAMA': haveGAMA = true; break;
        case 'cHRM': haveCHRM = true; break;
        case 'acTL':
          if (data.length >= 8) acTL = { numFrames: data.readUInt32BE(0), numPlays: data.readUInt32BE(4) };
          break;
        case 'tEXt': {
          const nul = data.indexOf(0);
          if (nul >= 0) comments.push(data.toString('latin1', nul + 1));
          break;
        }
        case 'zTXt': {
          const nul = data.indexOf(0);
          if (nul >= 0 && data[nul + 1] === 0) {
            try { comments.push(zlib.inflateSync(data.subarray(nul + 2)).toString('latin1')); } catch (e) { /* ignore */ }
          }
          break;
        }
        case 'iTXt': {
          const nul = data.indexOf(0);
          if (nul >= 0 && data[nul + 1] === 0) {
            let p = nul + 2;
            if (data[nul + 2] === 0) {
              p = nul + 3; // uncompressed: skip the language tag
            } else {
              p = nul + 2;
            }
            const nul2 = data.indexOf(0, p);
            if (nul2 < 0) break;
            const rest = data.subarray(nul2 + 1);
            try { comments.push(zlib.inflateSync(rest).toString('utf8')); } catch (e) { /* optional */ }
          }
          break;
        }
        default: break;
      }
    });
  } catch (e) {
    if (!ihdr) throw e; // without IHDR there is nothing trustworthy to report
  }

  if (!ihdr) throw new Error('PNG: missing IHDR');
  if (ihdr.width === 0 || ihdr.height === 0) throw new Error('PNG: zero-sized image');
  if ([1, 2, 4, 8, 16].indexOf(ihdr.bitDepth) < 0) throw new Error('PNG: unsupported bit depth ' + ihdr.bitDepth);
  if (!(ihdr.colourType in CHANNELS_FOR_COLOUR_TYPE)) throw new Error('PNG: unsupported colour type ' + ihdr.colourType);
  if (ihdr.bitDepth !== 8 && ihdr.bitDepth !== 16 && ihdr.colourType !== 0 && ihdr.colourType !== 3) {
    throw new Error('PNG: bit depth ' + ihdr.bitDepth + ' is invalid for colour type ' + ihdr.colourType);
  }
  if (ihdr.compression !== 0) throw new Error('PNG: unsupported compression method');
  if (ihdr.filter !== 0) throw new Error('PNG: unsupported filter method');
  if (ihdr.interlace !== 0 && ihdr.interlace !== 1) throw new Error('PNG: unsupported interlace method');
  if (!sawIDAT && !finished) throw new Error('PNG: no IDAT data');

  const ct = ihdr.colourType;
  out.width = ihdr.width;
  out.height = ihdr.height;
  out.bitDepth = ihdr.bitDepth;
  out.colourType = ct;
  out.interlace = ihdr.interlace;
  out.depth = ihdr.bitDepth === 16 ? 'ushort' : 'uchar';
  out.hasAlpha = ct === 4 || ct === 6
    || (ct === 3 && trns !== null && trns.length > 0)
    || (ct === 0 && trns !== null && trns.length >= 2)
    || (ct === 2 && trns !== null && trns.length >= 6);
  // libvips/sharp report greyscale images as "b-w" rather than "srgb".
  out.space = (ct === 0 || ct === 4) ? 'b-w' : 'srgb';
  if (acTL && acTL.numFrames > 1) out.pages = acTL.numFrames;
  out.channels = CHANNELS_FOR_COLOUR_TYPE[ct];
  out.paletteEntries = paletteEntries;
  if (iccData) {
    out.hasProfile = true;
    out.icc = iccData;
    out.iccProfileName = iccName;
    out.space = iccSpace(iccData, out.space);
  } else if (haveSRGB || haveGAMA || haveCHRM) {
    out.hasProfile = false;
  }
  if (comments.length > 0) out.comments = comments;
  return out;
}

/** Best-effort ICC colour-space read: header signatures only, no transforms. */
function iccSpace(icc, fallback) {
  try {
    if (icc.length < 24) return fallback;
    const colourSpace = icc.toString('latin1', 16, 20);
    if (colourSpace === 'GRAY') return 'b-w';
    if (colourSpace === 'CMYK') return 'cmyk';
    if (colourSpace === 'RGB ') return 'srgb';
  } catch (e) { /* fall through */ }
  return fallback;
}

function paeth(a, b, c) {
  // Paeth predictor: pick whichever of left/above/upper-left is closest to the
  // linear estimate a+b-c. Ties go to a, then b. `p` may be negative.
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/** Reverse the per-scanline filters of one (possibly interlaced) pass. */
function unfilter(raw, width, height, bitDepth, channels) {
  const bitsPerPixel = bitDepth * channels;
  const bpp = Math.max(1, bitsPerPixel >> 3); // filter offset in bytes
  const rowBytes = Math.ceil((width * bitsPerPixel) / 8);
  const out = Buffer.alloc(rowBytes * height);
  let inOff = 0;
  for (let y = 0; y < height; y++) {
    if (inOff >= raw.length) throw new Error('PNG: truncated image data');
    const ft = raw[inOff++];
    const line = raw.subarray(inOff, inOff + rowBytes);
    if (line.length < rowBytes) throw new Error('PNG: truncated scanline');
    inOff += rowBytes;
    const o = y * rowBytes;
    const prior = y > 0 ? out.subarray(o - rowBytes, o) : null;
    for (let i = 0; i < rowBytes; i++) {
      const x = line[i];
      const a = i >= bpp ? out[o + i - bpp] : 0;
      const b = prior ? prior[i] : 0;
      const c = (prior && i >= bpp) ? prior[i - bpp] : 0;
      let v;
      switch (ft) {
        case 0: v = x; break;                   // None
        case 1: v = x + a; break;               // Sub
        case 2: v = x + b; break;               // Up
        case 3: v = x + ((a + b) >> 1); break;  // Average
        case 4: v = x + paeth(a, b, c); break;  // Paeth
        default: throw new Error('PNG: unknown filter type ' + ft);
      }
      out[o + i] = v & 0xff;
    }
  }
  return out;
}

/**
 * Expand one unfiltered pass into 8-bit samples (1 sample per channel).
 * scaleSubByte is false for palette images, where 1/2/4-bit samples are
 * indices into the colour table rather than intensities.
 */
function readPassSamples(plane, width, height, bitDepth, channels, scaleSubByte) {
  const samples = new Uint8Array(width * height * channels);
  const rowBytes = Math.ceil((width * bitDepth * channels) / 8);
  let si = 0;
  for (let y = 0; y < height; y++) {
    const row = plane.subarray(y * rowBytes, (y + 1) * rowBytes);
    if (bitDepth === 8) {
      for (let i = 0; i < width * channels; i++) samples[si++] = row[i];
    } else if (bitDepth === 16) {
      // Down-convert to 8 bit by keeping the high byte.
      for (let i = 0; i < width * channels; i++) samples[si++] = row[i * 2];
    } else if (bitDepth === 4) {
      for (let x = 0; x < width * channels; x++) {
        const byte = row[x >> 1];
        const v = (x & 1) === 0 ? byte >> 4 : byte & 15;
        samples[si++] = scaleSubByte ? v * 17 : v;
      }
    } else if (bitDepth === 2) {
      for (let x = 0; x < width * channels; x++) {
        const byte = row[x >> 2];
        const shift = 6 - ((x & 3) << 1);
        const v = (byte >> shift) & 3;
        samples[si++] = scaleSubByte ? v * 85 : v;
      }
    } else { // 1
      for (let x = 0; x < width * channels; x++) {
        const byte = row[x >> 3];
        const shift = 7 - (x & 7);
        const v = (byte >> shift) & 1;
        samples[si++] = scaleSubByte ? v * 255 : v;
      }
    }
  }
  return samples;
}

/**
 * Full decode. Returns 8-bit pixels with 3 channels (RGB) or 4 (RGBA).
 * Alpha is present only when the source really declares it, matching sharp's
 * default `raw()` behaviour.
 */
function decodePNG(buf) {
  const meta = parsePNG(buf);
  const width = meta.width, height = meta.height;
  const bitDepth = meta.bitDepth, colourType = meta.colourType, interlace = meta.interlace;
  const channels = CHANNELS_FOR_COLOUR_TYPE[colourType];

  const idat = [];
  let palette = null;
  let trns = null;
  try {
    eachChunk(buf, (type, data) => {
      if (type === 'IDAT') idat.push(data);
      else if (type === 'PLTE') palette = data;
      else if (type === 'tRNS') trns = data;
    });
  } catch (e) {
    throw new Error('PNG: corrupt chunk stream: ' + e.message);
  }
  if (idat.length === 0) throw new Error('PNG: missing IDAT');
  let raw;
  try {
    raw = zlib.inflateSync(Buffer.concat(idat));
  } catch (e) {
    throw new Error('PNG: corrupt zlib stream: ' + e.message);
  }

  const outChannels = meta.hasAlpha ? 4 : 3;
  const out = Buffer.alloc(width * height * outChannels);
  const passes = interlace === 1 ? ADAM7 : [[0, 0, 1, 1]];
  let rawOff = 0;

  // tRNS key values are only defined for non-alpha colour types.
  let trnsKey = null;
  if (trns) {
    if (colourType === 0 && trns.length >= 2) trnsKey = trns.readUInt16BE(0);
    else if (colourType === 2 && trns.length >= 6) trnsKey = [trns.readUInt16BE(0), trns.readUInt16BE(2), trns.readUInt16BE(4)];
  }

  for (let pi = 0; pi < passes.length; pi++) {
    const p = passes[pi];
    const x0 = p[0], y0 = p[1], dx = p[2], dy = p[3];
    const pw = Math.ceil((width - x0) / dx);
    const ph = Math.ceil((height - y0) / dy);
    if (pw <= 0 || ph <= 0) continue;
    const rowBytes = Math.ceil((pw * bitDepth * channels) / 8);
    const need = ph * (rowBytes + 1);
    if (rawOff + need > raw.length) throw new Error('PNG: image data ends prematurely (interlace pass ' + pi + ')');
    const plane = unfilter(raw.subarray(rawOff, rawOff + need), pw, ph, bitDepth, channels);
    rawOff += need;
    const samples = readPassSamples(plane, pw, ph, bitDepth, channels, colourType !== 3);

    for (let py = 0; py < ph; py++) {
      const y = y0 + py * dy;
      for (let px = 0; px < pw; px++) {
        const x = x0 + px * dx;
        const s = (py * pw + px) * channels;
        const d = (y * width + x) * outChannels;
        if (colourType === 3) {
          const idx = samples[s];
          const pi3 = idx * 3;
          if (!palette || pi3 + 2 >= palette.length) throw new Error('PNG: palette index out of range');
          out[d] = palette[pi3];
          out[d + 1] = palette[pi3 + 1];
          out[d + 2] = palette[pi3 + 2];
          if (outChannels === 4) out[d + 3] = (trns && idx < trns.length) ? trns[idx] : 255;
        } else if (colourType === 0 || colourType === 4) {
          const g = samples[s];
          out[d] = g; out[d + 1] = g; out[d + 2] = g;
          if (outChannels === 4) {
            out[d + 3] = colourType === 4
              ? samples[s + 1]
              : (trnsKey !== null && g === trnsKey ? 0 : 255);
          }
        } else {
          out[d] = samples[s]; out[d + 1] = samples[s + 1]; out[d + 2] = samples[s + 2];
          if (outChannels === 4) {
            out[d + 3] = colourType === 6
              ? samples[s + 3]
              : (trnsKey && samples[s] === trnsKey[0] && samples[s + 1] === trnsKey[1] && samples[s + 2] === trnsKey[2] ? 0 : 255);
          }
        }
      }
    }
  }

  return {
    width, height, channels: outChannels, data: out,
    hasAlpha: meta.hasAlpha, depth: meta.depth, space: meta.space,
    bitDepth, sourceChannels: channels,
  };
}

/* ------------------------------------------------------------------ encode */

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/**
 * Filter one scanline with all five filters and keep the cheapest, judged by the
 * minimum-sum-of-absolute-differences heuristic from the PNG spec.
 * `bpp` is the byte distance to the pixel on the left.
 */
function applyFilter(ft, cur, prior, bpp, dst) {
  const n = cur.length;
  let cost = 0;
  for (let i = 0; i < n; i++) {
    const a = i >= bpp ? cur[i - bpp] : 0;
    const b = prior ? prior[i] : 0;
    const c = (prior && i >= bpp) ? prior[i - bpp] : 0;
    let v;
    switch (ft) {
      case 0: v = cur[i]; break;                  // None
      case 1: v = cur[i] - a; break;              // Sub
      case 2: v = cur[i] - b; break;              // Up
      case 3: v = cur[i] - ((a + b) >> 1); break; // Average
      case 4: v = cur[i] - paeth(a, b, c); break; // Paeth
      default: throw new Error('PNG encode: unknown filter type ' + ft);
    }
    v &= 0xff;
    dst[i] = v;
    cost += v < 128 ? v : 256 - v;
  }
  return cost;
}

/** Try all five filters for one scanline and keep the one the spec's MSAD heuristic likes best. */
function filterRow(cur, prior, bpp, scratch) {
  let best = 0;
  let bestCost = Infinity;
  for (let ft = 0; ft < 5; ft++) {
    const cost = applyFilter(ft, cur, prior, bpp, scratch[ft]);
    if (cost < bestCost) { bestCost = cost; best = ft; }
  }
  return { filter: best, data: scratch[best] };
}

/** Median-cut quantiser: <= maxColors RGB entries plus a palette-index image. */
function quantize(rgba, width, height, channels, maxColors) {
  const n = width * height;
  const hasAlpha = channels === 4;
  const hist = new Map(); // 5 bits per channel keeps median cut cheap
  for (let i = 0; i < n; i++) {
    const o = i * channels;
    const key = ((rgba[o] >> 3) << 10) | ((rgba[o + 1] >> 3) << 5) | (rgba[o + 2] >> 3);
    let e = hist.get(key);
    if (e === undefined) { e = { count: 0, r: 0, g: 0, b: 0, a: 0 }; hist.set(key, e); }
    e.count++;
    e.r += rgba[o]; e.g += rgba[o + 1]; e.b += rgba[o + 2];
    e.a += hasAlpha ? rgba[o + 3] : 255;
  }
  let boxes = [Array.from(hist.values()).map((e) => ({
    r: e.r / e.count, g: e.g / e.count, b: e.b / e.count, a: e.a / e.count, count: e.count,
  }))];
  while (boxes.length < maxColors) {
    let bi = -1; let bestScore = -1; let bestChan = 'r';
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (box.length < 2) continue;
      let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
      for (let j = 0; j < box.length; j++) {
        const c = box[j];
        if (c.r < minR) minR = c.r; if (c.r > maxR) maxR = c.r;
        if (c.g < minG) minG = c.g; if (c.g > maxG) maxG = c.g;
        if (c.b < minB) minB = c.b; if (c.b > maxB) maxB = c.b;
      }
      const spans = [['r', maxR - minR], ['g', maxG - minG], ['b', maxB - minB]];
      spans.sort((x, y) => y[1] - x[1]);
      const score = spans[0][1] * Math.log2(1 + box.length);
      if (score > bestScore) { bestScore = score; bi = i; bestChan = spans[0][0]; }
    }
    if (bi < 0 || bestScore <= 0) break;
    const box = boxes[bi];
    box.sort((x, y) => x[bestChan] - y[bestChan]);
    let acc = 0; let cut = 1;
    const half = box.reduce((s, c) => s + c.count, 0) / 2;
    for (let i = 0; i < box.length; i++) { acc += box[i].count; if (acc >= half) { cut = Math.min(i + 1, box.length - 1); break; } }
    boxes.splice(bi, 1, box.slice(0, cut), box.slice(cut));
  }
  const palette = Buffer.alloc(boxes.length * 3);
  const alphaTable = Buffer.alloc(boxes.length, 255);
  const centroids = boxes.map((box, i) => {
    let r = 0, g = 0, b = 0, a = 0, cnt = 0;
    for (let j = 0; j < box.length; j++) {
      const c = box[j];
      r += c.r * c.count; g += c.g * c.count; b += c.b * c.count; a += c.a * c.count; cnt += c.count;
    }
    r /= cnt; g /= cnt; b /= cnt; a /= cnt;
    palette[i * 3] = Math.round(r); palette[i * 3 + 1] = Math.round(g); palette[i * 3 + 2] = Math.round(b);
    alphaTable[i] = Math.round(a);
    return [r, g, b, a];
  });
  const indices = Buffer.alloc(n);
  for (let i = 0; i < n; i++) {
    const o = i * channels;
    const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
    let bi2 = 0; let bd = Infinity;
    for (let j = 0; j < centroids.length; j++) {
      const c = centroids[j];
      const d = (r - c[0]) * (r - c[0]) + (g - c[1]) * (g - c[1]) + (b - c[2]) * (b - c[2]);
      if (d < bd) { bd = d; bi2 = j; }
    }
    indices[i] = bi2;
  }
  return { palette, alphaTable, indices, colors: centroids.length };
}

/**
 * Encode 8-bit RGB/RGBA pixels as PNG.
 * opts: { compressionLevel = 6, palette = false, colours }
 */
function encodePNG(pixels, width, height, channels, opts) {
  opts = opts || {};
  if (width <= 0 || height <= 0) throw new Error('PNG encode: empty image');
  if (channels !== 3 && channels !== 4) throw new Error('PNG encode: only 3 or 4 channel 8-bit input supported');
  if (pixels.length < width * height * channels) throw new Error('PNG encode: pixel buffer too small');
  const level = opts.compressionLevel === undefined ? 6 : Math.max(0, Math.min(9, opts.compressionLevel | 0));

  let indices = null;
  let paletteInfo = null;
  if (opts.palette === true || (opts.colours !== undefined && opts.colours > 0 && opts.colours <= 256)) {
    const maxColors = Math.max(2, Math.min(256, opts.colours || 256));
    const q = quantize(pixels, width, height, channels, maxColors);
    indices = q.indices;
    paletteInfo = q;
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = indices ? 3 : (channels === 4 ? 6 : 2);
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  const bpp = indices ? 1 : channels;
  const rowBytes = width * bpp;
  const scratch = [Buffer.alloc(rowBytes), Buffer.alloc(rowBytes), Buffer.alloc(rowBytes), Buffer.alloc(rowBytes), Buffer.alloc(rowBytes)];
  const filtered = Buffer.alloc((rowBytes + 1) * height);
  const forceFilter = opts.forceFilter;
  let cur = Buffer.alloc(rowBytes);
  let prior = null;
  for (let y = 0; y < height; y++) {
    if (indices) {
      indices.copy(cur, 0, y * width, (y + 1) * width);
    } else {
      pixels.copy(cur, 0, y * width * channels, y * width * channels + rowBytes);
    }
    let f;
    if (forceFilter === undefined) {
      f = filterRow(cur, prior, bpp, scratch);
    } else {
      applyFilter(forceFilter, cur, prior, bpp, scratch[forceFilter]);
      f = { filter: forceFilter, data: scratch[forceFilter] };
    }
    filtered[y * (rowBytes + 1)] = f.filter;
    f.data.copy(filtered, y * (rowBytes + 1) + 1);
    // `prior` must hold a snapshot of this row: swap the two buffers instead of
    // aliasing `cur`, which is overwritten on the next iteration.
    const tmp = prior;
    prior = cur;
    cur = tmp || Buffer.alloc(rowBytes);
  }

  const deflated = zlib.deflateSync(filtered, { level });
  const parts = [SIGNATURE, chunk('IHDR', ihdr)];
  if (indices) {
    parts.push(chunk('PLTE', paletteInfo.palette));
    let anyAlpha = false;
    for (let i = 0; i < paletteInfo.alphaTable.length; i++) {
      if (paletteInfo.alphaTable[i] !== 255) { anyAlpha = true; break; }
    }
    if (anyAlpha) parts.push(chunk('tRNS', paletteInfo.alphaTable));
  }
  // Declare the sRGB rendering intent so the output is unambiguously sRGB.
  parts.push(chunk('sRGB', Buffer.from([0])));
  parts.push(chunk('IDAT', deflated));
  parts.push(chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}

module.exports = { isPNG, parsePNG, decodePNG, encodePNG, crc32, chunk, paeth, SIGNATURE };
