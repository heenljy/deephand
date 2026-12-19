'use strict';
/**
 * High-quality resampling with correct alpha handling.
 *
 * All resampling happens on PREMULTIPLIED alpha, because interpolating
 * non-premultiplied RGBA blends the colour of fully transparent pixels into
 * their neighbours and produces dark/coloured halos around edges. Pixels are
 * premultiplied, resampled, then unpremultiplied.
 *
 * The kernel support is scaled by the downscale factor (the standard
 * "scaled kernel" formulation), which makes every reduction properly
 * antialiased instead of point-sampled.
 */

function makeKernel(name) {
  switch (name) {
    case 'nearest':
      return { support: 0.5, fn: (t) => (Math.abs(t) < 0.5 ? 1 : 0) };
    case 'box':
      return { support: 0.5, fn: (t) => (Math.abs(t) <= 0.5 ? 1 : 0) };
    case 'linear':
    case 'bilinear':
    case 'triangle':
      return { support: 1, fn: (t) => { const a = Math.abs(t); return a < 1 ? 1 - a : 0; } };
    case 'cubic':
    case 'bicubic':
    case 'catmullrom':
      return {
        support: 2,
        fn: (t) => {
          // Catmull-Rom cubic: a = -0.5.
          const a = Math.abs(t);
          if (a < 1) return 1.5 * a * a * a - 2.5 * a * a + 1;
          if (a < 2) return -0.5 * a * a * a + 2.5 * a * a - 4 * a + 2;
          return 0;
        },
      };
    case 'mitchell':
      return {
        support: 2,
        fn: (t) => {
          const B = 1 / 3, C = 1 / 3;
          const a = Math.abs(t);
          if (a < 1) return ((12 - 9 * B - 6 * C) * a * a * a + (-18 + 12 * B + 6 * C) * a * a + (6 - 2 * B)) / 6;
          if (a < 2) return ((-B - 6 * C) * a * a * a + (6 * B + 30 * C) * a * a + (-12 * B - 48 * C) * a + (8 * B + 24 * C)) / 6;
          return 0;
        },
      };
    case 'lanczos2':
    case 'lanczos3':
    default: {
      const lobes = name === 'lanczos2' ? 2 : 3;
      const sinc = (x) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
      return {
        support: lobes,
        fn: (t) => {
          const a = Math.abs(t);
          if (a === 0) return 1;
          if (a >= lobes) return 0;
          return sinc(a) * sinc(a / lobes);
        },
      };
    }
  }
}

/**
 * Precompute the contributing source indices and normalised weights for one
 * output axis. `scale` is dst/src; for reductions the kernel widens by 1/scale.
 */
function buildWeights(srcLen, dstLen, kernel) {
  const scale = dstLen / srcLen;
  const inv = scale < 1 ? 1 / scale : 1;
  const support = kernel.support * inv;
  const starts = new Int32Array(dstLen);
  const counts = new Int32Array(dstLen);
  const weights = [];
  for (let d = 0; d < dstLen; d++) {
    // Centre of the destination pixel mapped into source coordinates.
    const centre = (d + 0.5) / scale - 0.5;
    let left = Math.ceil(centre - support);
    let right = Math.floor(centre + support);
    if (left < 0) left = 0;
    if (right > srcLen - 1) right = srcLen - 1;
    if (right < left) { left = Math.min(Math.max(0, Math.round(centre)), srcLen - 1); right = left; }
    const n = right - left + 1;
    const w = new Float64Array(n);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const dist = (left + i - centre) / inv;
      const v = kernel.fn(dist);
      w[i] = v;
      sum += v;
    }
    if (sum === 0) {
      // Degenerate window (can happen for extreme reductions): fall back to the
      // single nearest source sample.
      const idx = Math.min(srcLen - 1, Math.max(0, Math.round(centre)));
      starts[d] = idx; counts[d] = 1; weights.push(Float64Array.of(1));
    } else {
      for (let i = 0; i < n; i++) w[i] /= sum;
      starts[d] = left; counts[d] = n; weights.push(w);
    }
  }
  return { starts, counts, weights };
}

/**
 * Resample an 8-bit RGB/RGBA buffer.
 * @returns {{data: Buffer, width: number, height: number, channels: number}}
 */
function resample(src, sw, sh, channels, dw, dh, kernelName) {
  if (dw === sw && dh === sh) return { data: Buffer.from(src), width: dw, height: dh, channels };
  const hasAlpha = channels === 4;
  const kernel = makeKernel(kernelName || 'lanczos3');
  const n = sw * sh;

  // Premultiply into float.
  const pre = new Float32Array(n * channels);
  if (hasAlpha) {
    for (let i = 0; i < n; i++) {
      const a = src[i * 4 + 3];
      const f = a / 255;
      pre[i * 4] = src[i * 4] * f;
      pre[i * 4 + 1] = src[i * 4 + 1] * f;
      pre[i * 4 + 2] = src[i * 4 + 2] * f;
      pre[i * 4 + 3] = a;
    }
  } else {
    for (let i = 0; i < n; i++) {
      pre[i * 3] = src[i * 3];
      pre[i * 3 + 1] = src[i * 3 + 1];
      pre[i * 3 + 2] = src[i * 3 + 2];
    }
  }

  const hw = buildWeights(sw, dw, kernel);
  const vw = buildWeights(sh, dh, kernel);

  // Horizontal pass: sw x sh -> dw x sh
  const mid = new Float32Array(dw * sh * channels);
  for (let y = 0; y < sh; y++) {
    const srcRow = y * sw * channels;
    const dstRow = y * dw * channels;
    for (let x = 0; x < dw; x++) {
      const start = hw.starts[x], cnt = hw.counts[x], w = hw.weights[x];
      let r = 0, g = 0, b = 0, a = 0;
      for (let i = 0; i < cnt; i++) {
        const o = srcRow + (start + i) * channels;
        const ww = w[i];
        r += pre[o] * ww;
        g += pre[o + 1] * ww;
        b += pre[o + 2] * ww;
        if (hasAlpha) a += pre[o + 3] * ww;
      }
      const d = dstRow + x * channels;
      mid[d] = r; mid[d + 1] = g; mid[d + 2] = b;
      if (hasAlpha) mid[d + 3] = a;
    }
  }

  // Vertical pass: dw x sh -> dw x dh
  const out = Buffer.alloc(dw * dh * channels);
  for (let y = 0; y < dh; y++) {
    const start = vw.starts[y], cnt = vw.counts[y], w = vw.weights[y];
    for (let x = 0; x < dw; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let i = 0; i < cnt; i++) {
        const o = ((start + i) * dw + x) * channels;
        const ww = w[i];
        r += mid[o] * ww;
        g += mid[o + 1] * ww;
        b += mid[o + 2] * ww;
        if (hasAlpha) a += mid[o + 3] * ww;
      }
      const d = (y * dw + x) * channels;
      let alpha = 255;
      if (hasAlpha) {
        alpha = a;
        if (alpha < 0) alpha = 0; else if (alpha > 255) alpha = 255;
      }
      if (hasAlpha && alpha > 0) {
        // Unpremultiply so the stored pixels are straight alpha again.
        const f = 255 / alpha;
        r *= f; g *= f; b *= f;
      }
      out[d] = r < 0 ? 0 : r > 255 ? 255 : Math.round(r);
      out[d + 1] = g < 0 ? 0 : g > 255 ? 255 : Math.round(g);
      out[d + 2] = b < 0 ? 0 : b > 255 ? 255 : Math.round(b);
      if (hasAlpha) out[d + 3] = Math.round(alpha);
    }
  }
  return { data: out, width: dw, height: dh, channels };
}

/** Pad a smaller image into a larger canvas using a background colour. */
function padTo(img, dw, dh, background) {
  const bg = background || { r: 0, g: 0, b: 0, alpha: 0 };
  const channels = img.channels;
  const out = Buffer.alloc(dw * dh * channels);
  const bgA = bg.alpha === undefined ? 255 : bg.alpha;
  for (let i = 0; i < dw * dh; i++) {
    out[i * channels] = bg.r || 0;
    out[i * channels + 1] = bg.g || 0;
    out[i * channels + 2] = bg.b || 0;
    if (channels === 4) out[i * channels + 3] = bgA;
  }
  const ox = Math.floor((dw - img.width) / 2);
  const oy = Math.floor((dh - img.height) / 2);
  for (let y = 0; y < img.height; y++) {
    const dst = ((y + oy) * dw + ox) * channels;
    img.data.copy(out, dst, y * img.width * channels, (y + 1) * img.width * channels);
  }
  return { data: out, width: dw, height: dh, channels };
}

/** Crop a window out of an image (used by fit: "cover"). */
function crop(img, cw, ch, left, top) {
  const channels = img.channels;
  const out = Buffer.alloc(cw * ch * channels);
  for (let y = 0; y < ch; y++) {
    const src = ((y + top) * img.width + left) * channels;
    img.data.copy(out, y * cw * channels, src, src + cw * channels);
  }
  return { data: out, width: cw, height: ch, channels };
}

/**
 * sharp-compatible resize semantics.
 * opts: { width, height, fit = 'inside', withoutEnlargement, kernel, background }
 */
function resizeImage(img, opts) {
  const srcW = img.width, srcH = img.height;
  let tw = opts.width === undefined || opts.width === null ? null : Math.round(opts.width);
  let th = opts.height === undefined || opts.height === null ? null : Math.round(opts.height);
  if (tw !== null && (!(tw > 0) || !Number.isFinite(tw))) throw new Error('sharp: resize width must be a positive number');
  if (th !== null && (!(th > 0) || !Number.isFinite(th))) throw new Error('sharp: resize height must be a positive number');
  if (tw === null && th === null) throw new Error('sharp: resize requires width and/or height');
  const fit = opts.fit === undefined ? 'inside' : opts.fit;
  const allowEnlarge = opts.withoutEnlargement !== true;

  const srcAspect = srcW / srcH;
  if (tw === null) tw = Math.max(1, Math.round(th * srcAspect));
  if (th === null) th = Math.max(1, Math.round(tw / srcAspect));

  let outW, outH, mode = fit;
  if (fit === 'fill') {
    outW = tw; outH = th;
  } else if (fit === 'inside') {
    const scale = Math.min(tw / srcW, th / srcH);
    outW = Math.max(1, Math.round(srcW * scale));
    outH = Math.max(1, Math.round(srcH * scale));
    if (!allowEnlarge && (outW > srcW || outH > srcH)) { outW = srcW; outH = srcH; }
  } else if (fit === 'outside' || fit === 'cover') {
    const scale = Math.max(tw / srcW, th / srcH);
    outW = Math.max(1, Math.round(srcW * scale));
    outH = Math.max(1, Math.round(srcH * scale));
    if (!allowEnlarge && (outW > srcW || outH > srcH)) { outW = srcW; outH = srcH; }
  } else if (fit === 'contain') {
    const scale = Math.min(tw / srcW, th / srcH);
    outW = Math.max(1, Math.round(srcW * scale));
    outH = Math.max(1, Math.round(srcH * scale));
    if (!allowEnlarge && (outW > srcW || outH > srcH)) { outW = srcW; outH = srcH; }
  } else {
    throw new Error('sharp: unsupported resize fit "' + fit + '" (supported: inside, outside, cover, contain, fill)');
  }

  const scaled = resample(img.data, srcW, srcH, img.channels, outW, outH, opts.kernel);
  if (mode === 'cover' && (outW !== tw || outH !== th)) {
    const left = Math.max(0, Math.floor((outW - tw) / 2));
    const top = Math.max(0, Math.floor((outH - th) / 2));
    return crop(scaled, tw, th, left, top);
  }
  if (mode === 'contain' && (outW !== tw || outH !== th)) {
    return padTo(scaled, tw, th, opts.background);
  }
  if (mode === 'fill') return scaled;
  return scaled;
}

module.exports = { resizeImage, resample, makeKernel, buildWeights, padTo, crop };
