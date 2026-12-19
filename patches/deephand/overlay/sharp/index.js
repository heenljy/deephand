'use strict';
/**
 * sharp-compatible, pure-JavaScript image pipeline for Node.js on Android/bionic.
 *
 * No native modules: PNG, JPEG and GIF decoding, PNG/JPEG encoding and a real
 * lossless WebP (VP8L) encoder are implemented in this directory using only
 * Node built-ins (zlib, fs, buffer).
 *
 * `require('.')` returns the callable factory itself, exactly like the real
 * package: sharp(input, options) -> Sharp.
 *
 * Implemented surface (deliberately limited to what consumers actually use):
 *   sharp(bufOrPath, opts) .metadata() .raw() .rotate() .toColourspace('srgb')
 *   .resize({width,height,fit,withoutEnlargement,kernel}) .clone()
 *   .png(opts) .jpeg(opts) .webp(opts) .toFormat(fmt,opts)
 *   .toBuffer([{resolveWithObject}]) .toFile(path)
 *
 * ICC/EXIF/XMP policy (deliberate, documented divergence): metadata() reports
 * hasProfile/icc ONLY when this build can act on that claim without harming the
 * image - i.e. the embedded profile is verifiably sRGB (dropping it is lossless)
 * AND the conversion the consumer would then force is one this build can
 * perform (JPEG for RGB; WebP is unavailable, so profile-bearing alpha images
 * are left alone so the consumer's byte-identical pass-through keeps the profile
 * inside the file). A non-sRGB profile such as Android's "Display P3" is never
 * claimed, an no ICC transform engine exists here, so re-tagging those pixels as
 * sRGB would silently shift their colour.
 *
 * Every operation returns a NEW immutable pipeline object (sharp mutates and
 * returns `this`; both are compatible with chained use, and immutability makes
 * clone() trivially correct for the encoding ladder the consumer builds).
 */

const fs = require('fs');
const png = require('./png.js');
const jpeg = require('./jpeg.js');

let gifModule = null;
let gifUnavailable = null;
function getGIF() {
  if (gifModule) return gifModule;
  if (gifUnavailable) throw gifUnavailable;
  try {
    gifModule = require('./gif.js');
    return gifModule;
  } catch (e) {
    gifUnavailable = new Error('sharp-js: GIF support is unavailable (' + e.message + ')');
    throw gifUnavailable;
  }
}

let webpModule = null;
let webpUnavailable = null;
function getWebP() {
  if (webpModule) return webpModule;
  if (webpUnavailable) throw webpUnavailable;
  try {
    webpModule = require('./webp.js');
    return webpModule;
  } catch (e) {
    webpUnavailable = new Error('sharp-js: WebP support is unavailable (' + e.message + ')');
    throw webpUnavailable;
  }
}

const resize = require('./resize.js');

const DEFAULT_LIMIT_INPUT_PIXELS = 0x3fff * 0x3fff; // sharp's default

const SUPPORTED_COLOURSPACES = ['srgb', 'rgb', 'scrgb', 'rgb16', 'b-w', 'cmyk', 'lab', 'xyz', 'p3'];
// Colourspaces this build can actually convert between (everything decodes to
// 8-bit sRGB already, so only the sRGB aliases are meaningful no-ops).
const IMPLEMENTED_COLOURSPACES = ['srgb', 'rgb'];

function detectFormat(buf) {
  if (png.isPNG(buf)) return 'png';
  if (jpeg.isJPEG(buf)) return 'jpeg';
  if (buf.length > 5) {
    const sig = buf.toString('latin1', 0, 6);
    if (sig === 'GIF87a' || sig === 'GIF89a') return 'gif';
    if (buf.length > 11 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  }
  return null;
}

function normalizeInput(input) {
  if (Buffer.isBuffer(input)) return { kind: 'buffer', buf: input };
  if (input instanceof Uint8Array) return { kind: 'buffer', buf: Buffer.from(input.buffer, input.byteOffset, input.byteLength) };
  if (input instanceof ArrayBuffer) return { kind: 'buffer', buf: Buffer.from(input) };
  if (typeof input === 'string') return { kind: 'path', path: input };
  if (input && typeof input === 'object' && (Buffer.isBuffer(input.data) || input.data instanceof Uint8Array)) {
    // Raw pixel input, as sharp accepts: { data, width, height, channels }.
    const width = input.width | 0, height = input.height | 0;
    const channels = (input.channels | 0) || 3;
    if (width <= 0 || height <= 0) throw new Error('sharp: raw input requires positive width and height');
    if (channels !== 3 && channels !== 4) throw new Error('sharp: raw input supports 3 or 4 channels');
    const buf = Buffer.isBuffer(input.data) ? input.data : Buffer.from(input.data.buffer, input.data.byteOffset, input.data.byteLength);
    if (buf.length < width * height * channels) throw new Error('sharp: raw input buffer is too small for width*height*channels');
    return { kind: 'raw', raw: { data: buf, width, height, channels } };
  }
  throw new Error('sharp: unsupported input type ' + Object.prototype.toString.call(input));
}

class Sharp {
  constructor(input, options) {
    this._input = normalizeInput(input);
    this._ops = [];
    this._format = null; // { id, options }
    this._cache = { decoded: null, resolved: new Map() };
    const opts = options || {};
    this.options = {
      failOn: opts.failOn === undefined ? 'warning' : opts.failOn,
      limitInputPixels: opts.limitInputPixels === undefined ? DEFAULT_LIMIT_INPUT_PIXELS : opts.limitInputPixels,
      sequentialRead: opts.sequentialRead === undefined ? true : opts.sequentialRead,
      animated: opts.animated === true,
      // 'auto' | true | false - see the ICC policy note above.
      reportProfiles: opts.reportProfiles === undefined ? 'auto' : opts.reportProfiles,
      // Accepted for compatibility; this build has no EXIF/ICC transform engine.
      density: opts.density,
      pages: opts.pages,
      page: opts.page,
      unlimited: opts.unlimited === true,
    };
    if (this.options.reportProfiles !== 'auto' && typeof this.options.reportProfiles !== 'boolean') {
      throw new Error('sharp: reportProfiles must be "auto", true or false');
    }
    if (this._input.kind === 'buffer' && detectFormat(this._input.buf) === null) {
      throw new Error('sharp: unsupported or malformed image data (unrecognised signature)');
    }
    if (this._input.kind === 'path' && !fs.existsSync(this._input.path)) {
      throw new Error('sharp: input file does not exist: ' + this._input.path);
    }
  }

  /* ------------------------------------------------------------ pipeline */

  _derive() {
    const s = Object.create(Sharp.prototype);
    s._input = this._input;
    s._ops = this._ops;
    s._format = this._format;
    s._cache = this._cache;
    s.options = this.options;
    return s;
  }

  _withOp(op) {
    const s = this._derive();
    s._ops = this._ops.concat([op]);
    return s;
  }

  clone() {
    const s = this._derive();
    s._ops = this._ops.slice();
    return s;
  }

  /**
   * No-argument EXIF-orientation normalisation. This build does not parse EXIF
   * orientation and never reports `orientation` from metadata(), so the decoded
   * pixels and the reported dimensions already agree and there is nothing to
   * rotate. Kept chainable for API compatibility.
   */
  rotate() {
    return this._withOp({ type: 'rotate' });
  }

  toColourspace(space) {
    if (typeof space !== 'string') throw new Error('sharp: toColourspace expects a colourspace name');
    const name = space.toLowerCase();
    if (SUPPORTED_COLOURSPACES.indexOf(name) < 0) throw new Error('sharp: unknown colourspace "' + space + '"');
    if (IMPLEMENTED_COLOURSPACES.indexOf(name) < 0) {
      throw new Error('sharp-js: toColourspace("' + space + '") is not implemented (this build decodes to 8-bit sRGB and can only no-op sRGB/rgb)');
    }
    return this._withOp({ type: 'colourspace', space: name });
  }

  resize(opts) {
    if (opts === undefined || opts === null) throw new Error('sharp: resize requires an options object');
    const allowed = [
      'width', 'height', 'fit', 'position', 'background', 'kernel', 'withoutEnlargement',
      'withoutReduction', 'fastShrinkOnLoad',
    ];
    for (const k of Object.keys(opts)) {
      if (allowed.indexOf(k) < 0) throw new Error('sharp: unsupported resize option "' + k + '"');
    }
    if (opts.width === undefined && opts.height === undefined) throw new Error('sharp: resize requires width and/or height');
    if (opts.withoutReduction === true) throw new Error('sharp-js: resize withoutReduction is not implemented');
    return this._withOp({
      type: 'resize',
      width: opts.width,
      height: opts.height,
      fit: opts.fit === undefined ? 'inside' : opts.fit,
      withoutEnlargement: opts.withoutEnlargement === true,
      kernel: opts.kernel,
      background: opts.background,
    });
  }

  /* ------------------------------------------------------------- output */

  _withFormat(id, options) {
    const s = this._derive();
    s._format = { id, options: options || {} };
    return s;
  }

  png(options) { return this._withFormat('png', options); }
  jpeg(options) { return this._withFormat('jpeg', options); }
  webp(options) { return this._withFormat('webp', options); }
  raw(options) { return this._withFormat('raw', options); }

  toFormat(format, options) {
    if (typeof format !== 'string') throw new Error('sharp: toFormat expects a format name');
    const f = format.toLowerCase();
    if (f === 'jpg') return this.jpeg(options);
    if (f === 'png') return this.png(options);
    if (f === 'jpeg') return this.jpeg(options);
    if (f === 'webp') return this.webp(options);
    if (f === 'raw') return this.raw(options);
    throw new Error('sharp-js: toFormat("' + format + '") is not implemented (supported: png, jpeg, webp, raw)');
  }

  /* --------------------------------------------------------------- input */

  _loadBuffer() {
    const input = this._input;
    if (input.kind === 'buffer') return input.buf;
    if (input.kind === 'path') return fs.readFileSync(input.path);
    throw new Error('sharp: raw pixel input has no encoded metadata');
  }

  _checkLimits(meta) {
    const limit = this.options.limitInputPixels;
    if (limit === false || limit === 0 || limit === undefined || limit === null) return;
    if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) return;
    if (meta.width * meta.height > limit) {
      throw new Error('sharp: input image exceeds limitInputPixels (' + meta.width * meta.height + ' > ' + limit + ')');
    }
  }

  _headerMetadata() {
    const input = this._input;
    if (input.kind === 'raw') {
      return {
        format: 'raw', width: input.raw.width, height: input.raw.height,
        channels: input.raw.channels, hasAlpha: input.raw.channels === 4,
        depth: 'uchar', space: 'srgb', pages: 1,
      };
    }
    const buf = this._loadBuffer();
    if (buf.length === 0) throw new Error('sharp: input is empty');
    const format = detectFormat(buf);
    if (format === null) throw new Error('sharp: unsupported or malformed image data (unrecognised signature)');
    if (format === 'png') return png.parsePNG(buf);
    if (format === 'jpeg') return jpeg.parseJPEG(buf);
    if (format === 'gif') return getGIF().parseGIF(buf);
    return getWebP().parseWebP(buf);
  }

  async metadata() {
    const meta = this._headerMetadata();
    this._checkLimits(meta);
    // Report only the fields the consumer relies on; optional EXIF/IPTC fields
    // are intentionally absent because this build does not parse them.
    const out = {
      format: meta.format,
      width: meta.width,
      height: meta.height,
      space: meta.space,
      channels: meta.channels,
      depth: meta.depth,
      hasAlpha: meta.hasAlpha === true,
      pages: meta.pages === undefined ? 1 : meta.pages,
      isPalette: meta.colourType === 3,
      size: this._input.kind === 'buffer' ? this._input.buf.length : undefined,
    };
    if (meta.hasProfile === true && this._reportProfile(meta)) {
      out.hasProfile = true;
      if (Buffer.isBuffer(meta.icc)) out.icc = meta.icc;
    }
    if (meta.comments !== undefined) out.comments = meta.comments;
    return out;
  }

  /**
   * Whether the embedded-profile claim may be published. See the policy note at
   * the top of this file.
   */
  _reportProfile(meta) {
    const pref = this.options.reportProfiles;
    if (pref === true) return true;
    if (pref === false) return false;
    // 'auto'
    if (!profileDescriptionIsSRGB(meta.icc)) return false; // no ICC engine: keep the file as-is
    if ((meta.hasAlpha === true || meta.channels === 4) && !webpEncodingAvailable()) return false;
    return true;
  }

  /* ------------------------------------------------------------ decoding */

  _decodeInput() {
    if (this._cache.decoded) return this._cache.decoded;
    const input = this._input;
    let img;
    if (input.kind === 'raw') {
      img = {
        width: input.raw.width, height: input.raw.height,
        channels: input.raw.channels, data: Buffer.from(input.raw.data),
        hasAlpha: input.raw.channels === 4, space: 'srgb', depth: 'uchar', format: 'raw',
      };
    } else {
      const buf = this._loadBuffer();
      const format = detectFormat(buf);
      if (format === null) throw new Error('sharp: unsupported or malformed image data (unrecognised signature)');
      const meta = this._headerMetadata();
      this._checkLimits(meta);
      if (format === 'png') {
        const d = png.decodePNG(buf);
        img = { width: d.width, height: d.height, channels: d.channels, data: d.data, hasAlpha: d.hasAlpha, space: d.space, depth: d.depth, format: 'png' };
      } else if (format === 'jpeg') {
        const d = jpeg.decodeJPEG(buf);
        img = { width: d.width, height: d.height, channels: d.channels, data: d.data, hasAlpha: false, space: d.space, depth: 'uchar', format: 'jpeg' };
      } else if (format === 'gif') {
        const d = getGIF().decodeGIF(buf);
        img = { width: d.width, height: d.height, channels: d.channels, data: d.data, hasAlpha: d.hasAlpha, space: 'srgb', depth: 'uchar', format: 'gif' };
      } else {
        const d = getWebP().decodeWebP(buf);
        img = { width: d.width, height: d.height, channels: d.channels, data: d.data, hasAlpha: d.hasAlpha, space: 'srgb', depth: 'uchar', format: 'webp' };
      }
    }
    this._cache.decoded = img;
    return img;
  }

  /** Apply the pipeline; results are memoised per op signature. */
  _resolveImage() {
    const key = JSON.stringify(this._ops);
    const cached = this._cache.resolved.get(key);
    if (cached) return cached;
    let img = this._decodeInput();
    for (const op of this._ops) {
      if (op.type === 'rotate') {
        // No EXIF orientation is parsed, so this is intentionally a no-op.
        continue;
      }
      if (op.type === 'colourspace') {
        // Everything decodes to 8-bit sRGB already; sRGB/rgb are no-ops.
        continue;
      }
      if (op.type === 'resize') {
        img = resize.resizeImage(img, op);
        continue;
      }
      throw new Error('sharp-js: unhandled pipeline operation ' + op.type);
    }
    if (this._cache.resolved.size < 8) this._cache.resolved.set(key, img);
    return img;
  }

  /* ------------------------------------------------------------ encoding */

  _effectiveFormat() {
    if (this._format) return this._format.id;
    const input = this._input;
    if (input.kind !== 'raw') {
      const format = detectFormat(this._loadBuffer());
      if (format === 'jpeg') return 'jpeg';
      if (format === 'png') return 'png';
      if (format === 'webp') return webpEncodingAvailable() ? 'webp' : 'png';
      if (format === 'gif') return 'png'; // no GIF encoder in this build
    }
    return 'png';
  }

  async toBuffer(opts) {
    const wantObject = opts && opts.resolveWithObject === true;
    const img = this._resolveImage();
    const format = this._effectiveFormat();
    const fmtOpts = this._format ? this._format.options : {};
    let data;
    let channels = img.channels;
    if (format === 'raw') {
      data = img.data;
    } else if (format === 'png') {
      data = png.encodePNG(img.data, img.width, img.height, img.channels, fmtOpts);
      channels = img.channels;
    } else if (format === 'jpeg') {
      data = jpeg.encodeJPEG(img.data, img.width, img.height, img.channels, fmtOpts);
      channels = 3;
    } else if (format === 'webp') {
      data = getWebP().encodeWebPLossless(img);
      // Lossless VP8L drops the alpha plane when every pixel is opaque.
      channels = img.channels === 4 && !hasTransparency(img.data) ? 3 : img.channels;
    } else {
      throw new Error('sharp-js: output format "' + format + '" is not implemented');
    }
    if (!Buffer.isBuffer(data)) data = Buffer.from(data);
    if (!wantObject) return data;
    const info = {
      format,
      size: data.length,
      width: img.width,
      height: img.height,
      channels,
      depth: 'uchar',
      space: 'srgb',
      hasAlpha: channels === 4,
      premultiplied: false,
    };
    if (format === 'webp') info.lossless = true;
    return { data, info };
  }

  async toFile(path, opts) {
    const result = await this.toBuffer({ resolveWithObject: true, ...(opts || {}) });
    await fs.promises.writeFile(path, result.data);
    return { format: result.info.format, size: result.info.size, width: result.info.width, height: result.info.height, channels: result.info.channels };
  }
}

/** Whether this build can encode WebP pixels (it cannot, so far). */
function webpEncodingAvailable() {
  try {
    return getWebP().encodeAvailable === true;
  } catch (e) {
    return false;
  }
}

/**
 * Read an ICC profile's description and decide whether it is an sRGB profile.
 * Conservative by design: anything that is not clearly sRGB (for example
 * Android's "Display P3 Gamut with sRGB Transfer") returns false.
 */
function profileDescriptionIsSRGB(icc) {
  if (!Buffer.isBuffer(icc) || icc.length < 132) return false;
  try {
    if (icc.toString('latin1', 16, 20) !== 'RGB ') return false;
    const count = icc.readUInt32BE(128);
    let descOffset = -1;
    for (let i = 0; i < count; i++) {
      const base = 132 + i * 12;
      if (base + 12 > icc.length) break;
      if (icc.toString('latin1', base, base + 4) === 'desc') {
        descOffset = icc.readUInt32BE(base + 4);
        break;
      }
    }
    if (descOffset < 0 || descOffset + 12 > icc.length) return false;
    const type = icc.toString('latin1', descOffset, descOffset + 4);
    let text = '';
    if (type === 'desc') {
      // ICC v2 textDescription: 4 type + 4 reserved + 4 length + ASCII + terminator
      const len = icc.readUInt32BE(descOffset + 8);
      text = icc.toString('latin1', descOffset + 12, Math.min(icc.length, descOffset + 12 + len));
    } else if (type === 'mluc') {
      // ICC v4 multiLocalizedUnicode: UTF-16BE records.
      const records = icc.readUInt32BE(descOffset + 8);
      const size = icc.readUInt32BE(descOffset + 12);
      for (let r = 0; r < records; r++) {
        const rec = descOffset + 16 + r * 12;
        if (rec + 12 > icc.length) break;
        const strOff = icc.readUInt32BE(rec + 4);
        const strLen = icc.readUInt32BE(rec + 8);
        const start = descOffset + strOff;
        if (start + strLen > icc.length) continue;
        let t = '';
        for (let k = 0; k + 1 < strLen; k += 2) t += String.fromCharCode(icc.readUInt16BE(start + k));
        text += t;
        void size;
      }
    } else {
      return false;
    }
    return /^\s*srgb/i.test(text);
  } catch (e) {
    return false;
  }
}

/** Whether any pixel is not fully opaque. */
function hasTransparency(pixels) {
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 255) return true;
  return false;
}

function sharp(input, options) {
  return new Sharp(input, options);
}

sharp.cache = function cache() {};
sharp.concurrency = function concurrency() {};
sharp.simd = function simd() { return false; };
sharp.versions = { 'sharp-js': '1.0.0-purejs', vips: 'n/a (pure JavaScript)' };
sharp.format = {
  png: { input: { file: true, buffer: true }, output: { file: true, buffer: true } },
  jpeg: { input: { file: true, buffer: true }, output: { file: true, buffer: true } },
  webp: { input: { file: true, buffer: true, stream: false }, output: { file: true, buffer: true } },
  gif: { input: { file: true, buffer: true }, output: { file: false, buffer: false } },
};

module.exports = sharp;
module.exports.default = sharp;
module.exports.Sharp = Sharp;
