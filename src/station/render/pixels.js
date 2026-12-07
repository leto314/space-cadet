// Drawing textures in plain JavaScript: a picture is an array of pixels, and
// the few things the game draws in its textures (rectangles, circles,
// ellipses, curved strokes with round ends; plain colours and radial or
// linear gradients; a circle to clip to; see-through colours) are painted
// into it as a browser's canvas would paint them. No browser needed: it
// runs anywhere (Node for the tests, a phone).
//
// Pixels are kept premultiplied (colour x alpha), as a canvas keeps them, in
// floats; painting is "source over" (what is painted goes on top). Positions
// are in pixels, (0, 0) the top-left corner, y going down (as on a canvas);
// a pixel's centre is at (x + 0.5, y + 0.5). Colours are CSS texts ('#5fb0ec',
// 'rgba(120, 180, 255, 0.35)') or [r, g, b, a] (0-255, alpha 0-1).
// Edges are smooth: a pixel on an edge gets the share of it inside the shape
// (exact for rectangles; for circles and ellipses, from the distance of the
// pixel's centre to the edge, as a browser drawing on the GPU does; 4 x 4
// samples for strokes).

import * as THREE from 'three';

// A blank (transparent) picture.
export function createPixels(width, height) {
  return { width, height, data: new Float32Array(width * height * 4) };
}

// --- Colours and paints --------------------------------------------------------------

// '#rgb', '#rrggbb', 'rgb(r, g, b)', 'rgba(r, g, b, a)' -> [r, g, b, a].
export function parseColor(color) {
  if (Array.isArray(color)) return color;
  const text = String(color).trim();
  let m = text.match(/^#([0-9a-f]{6})$/i);
  if (m) { const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1]; }
  m = text.match(/^#([0-9a-f]{3})$/i);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16)).concat(1);
  m = text.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  throw new Error(`Unknown colour: ${color}`);
}

// A paint: (x, y, out?) -> [r, g, b, a] at that point (written into `out`
// when given: no new array per pixel), or null (nothing painted).
export const solid = (color) => {
  const c = parseColor(color);
  return (x, y, out) => {
    if (!out) return c;
    out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; out[3] = c[3];
    return out;
  };
};

// The colour at `t` along the stops ([[offset 0-1, colour], ...]): before the
// first, the first; after the last, the last; between two, a straight mix
// (of the colours as they are, not premultiplied: as a canvas does).
function colorAlong(stops, t, out = [0, 0, 0, 0]) {
  let c0 = stops[0][1];
  let c1 = c0;
  let k = 0;
  if (t > stops[0][0]) {
    c0 = c1 = stops[stops.length - 1][1];
    for (let i = 1; i < stops.length; i++) {
      const o1 = stops[i][0];
      if (t <= o1) {
        const o0 = stops[i - 1][0];
        c0 = stops[i - 1][1];
        c1 = stops[i][1];
        k = o1 > o0 ? (t - o0) / (o1 - o0) : 1;
        break;
      }
    }
  }
  out[0] = c0[0] + (c1[0] - c0[0]) * k;
  out[1] = c0[1] + (c1[1] - c0[1]) * k;
  out[2] = c0[2] + (c1[2] - c0[2]) * k;
  out[3] = c0[3] + (c1[3] - c0[3]) * k;
  return out;
}
const stopsOf = (stops) => stops.map(([offset, color]) => [offset, parseColor(color)]).sort((a, b) => a[0] - b[0]);

// A radial gradient between two circles, as a canvas's createRadialGradient:
// from the circle (x0, y0, r0) (offset 0) to the circle (x1, y1, r1) (offset 1).
export function radialGradient(x0, y0, r0, x1, y1, r1, stops) {
  const list = stopsOf(stops);
  const cdx = x1 - x0;
  const cdy = y1 - y0;
  const dr = r1 - r0;
  const a = cdx * cdx + cdy * cdy - dr * dr;
  // (Circles with one centre, the first a point: the share of the radius.)
  if (cdx === 0 && cdy === 0 && r0 === 0) {
    const paint = (x, y, out) => {
      const dx = x - x0;
      const dy = y - y0;
      return colorAlong(list, Math.sqrt(dx * dx + dy * dy) / r1, out);
    };
    // (Known to fill(), which paints a rectangle of it much faster.)
    paint.radial = { x0, y0, r1, list };
    return paint;
  }
  return (x, y, out) => {
    // The largest w with the point on the circle of centre c0 + w (c1 - c0),
    // radius r0 + w (r1 - r0) >= 0.
    const px = x - x0;
    const py = y - y0;
    const b = px * cdx + py * cdy + r0 * dr;
    const c = px * px + py * py - r0 * r0;
    let w;
    if (Math.abs(a) < 1e-9) {
      if (Math.abs(b) < 1e-12) return null;
      w = c / (2 * b);
      if (r0 + w * dr < 0) return null;
    } else {
      const disc = b * b - a * c;
      if (disc < 0) return null;
      const root = Math.sqrt(disc);
      const w1 = (b + root) / a;
      const w2 = (b - root) / a;
      const hi = Math.max(w1, w2);
      const lo = Math.min(w1, w2);
      if (r0 + hi * dr >= 0) w = hi;
      else if (r0 + lo * dr >= 0) w = lo;
      else return null;
    }
    return colorAlong(list, w, out);
  };
}

// A linear gradient from (x0, y0) (offset 0) to (x1, y1) (offset 1).
export function linearGradient(x0, y0, x1, y1, stops) {
  const list = stopsOf(stops);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1;
  return (x, y, out) => colorAlong(list, ((x - x0) * dx + (y - y0) * dy) / len2, out);
}

// --- Shapes --------------------------------------------------------------------------------
// A shape: { box: [x0, y0, x1, y1] (pixels it may touch), inside(x, y) } or
// its own `cover(px, py)` (share of pixel px, py inside).

export const rect = (x, y, w, h) => ({
  box: [x, y, x + w, y + h],
  rect: true,
  // (Share of a pixel's row or column inside, on x or y.)
  coverX: (px) => Math.max(0, Math.min(px + 1, x + w) - Math.max(px, x)),
  coverY: (py) => Math.max(0, Math.min(py + 1, y + h) - Math.max(py, y)),
  cover: (px, py) => Math.max(0, Math.min(px + 1, x + w) - Math.max(px, x)) * Math.max(0, Math.min(py + 1, y + h) - Math.max(py, y)),
});

// (Coverage: half a pixel either side of the edge, by the distance to it.)
const ramp = (distanceOut) => Math.max(0, Math.min(1, 0.5 - distanceOut));

export const circle = (cx, cy, r) => ({
  box: [cx - r - 0.5, cy - r - 0.5, cx + r + 0.5, cy + r + 0.5],
  cover: (px, py) => {
    const dx = px + 0.5 - cx;
    const dy = py + 0.5 - cy;
    return ramp(Math.sqrt(dx * dx + dy * dy) - r);
  },
});

// An ellipse of radii rx, ry, turned by `rotation` (radians, clockwise on
// screen, as a canvas's ellipse()).
export function ellipse(cx, cy, rx, ry, rotation = 0) {
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const ex = Math.sqrt((rx * cos) ** 2 + (ry * sin) ** 2);
  const ey = Math.sqrt((rx * sin) ** 2 + (ry * cos) ** 2);
  return {
    box: [cx - ex - 0.5, cy - ey - 0.5, cx + ex + 0.5, cy + ey + 0.5],
    // (The distance to the edge, near enough: the ellipse's equation over
    // the length of its gradient.)
    cover: (px, py) => {
      const dx = px + 0.5 - cx;
      const dy = py + 0.5 - cy;
      const u = (dx * cos + dy * sin) / rx;
      const v = (-dx * sin + dy * cos) / ry;
      const f = u * u + v * v - 1;
      const gu = (2 * u) / rx;
      const gv = (2 * v) / ry;
      return ramp(f / (Math.hypot(gu, gv) || 1e-9));
    },
  };
}

// The stroke of a quadratic curve (from p0, bending towards c, to p1), `width`
// wide, with round ends (a canvas's lineCap 'round').
export function strokeQuad([x0, y0], [cx, cy], [x1, y1], width) {
  const half = width / 2;
  const points = [];
  const steps = 32;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const s = 1 - t;
    points.push([s * s * x0 + 2 * s * t * cx + t * t * x1, s * s * y0 + 2 * s * t * cy + t * t * y1]);
  }
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return {
    box: [Math.min(...xs) - half, Math.min(...ys) - half, Math.max(...xs) + half, Math.max(...ys) + half],
    inside: (x, y) => {
      for (let i = 1; i < points.length; i++) {
        const [ax, ay] = points[i - 1];
        const [bx, by] = points[i];
        const dx = bx - ax;
        const dy = by - ay;
        const k = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        const ox = x - (ax + dx * k);
        const oy = y - (ay + dy * k);
        if (ox * ox + oy * oy <= half * half) return true;
      }
      return false;
    },
  };
}

// --- Painting ----------------------------------------------------------------------------

const SAMPLES = 4; // per side: 16 samples per pixel on the edges
function coverOf(shape, px, py) {
  if (shape.cover) return shape.cover(px, py);
  let n = 0;
  for (let j = 0; j < SAMPLES; j++) {
    for (let i = 0; i < SAMPLES; i++) if (shape.inside(px + (i + 0.5) / SAMPLES, py + (j + 0.5) / SAMPLES)) n++;
  }
  return n / (SAMPLES * SAMPLES);
}

// Paints `shape` with `paint` on `pixels`: `alpha` (a canvas's globalAlpha),
// `clip`: a shape outside which nothing is painted.
export function fill(pixels, shape, paint, { alpha = 1, clip = null } = {}) {
  if (shape.rect && !clip && paint.radial) {
    fillRadial(pixels, shape, paint.radial, alpha);
    return;
  }
  const { width, height, data } = pixels;
  let [x0, y0, x1, y1] = shape.box;
  if (clip) {
    x0 = Math.max(x0, clip.box[0]); y0 = Math.max(y0, clip.box[1]);
    x1 = Math.min(x1, clip.box[2]); y1 = Math.min(y1, clip.box[3]);
  }
  const fromX = Math.max(0, Math.floor(x0));
  const fromY = Math.max(0, Math.floor(y0));
  const toX = Math.min(width, Math.ceil(x1));
  const toY = Math.min(height, Math.ceil(y1));
  const out = [0, 0, 0, 0];
  // (A rectangle: its rows' and columns' shares, once each.)
  const columns = shape.rect ? Float64Array.from({ length: Math.max(0, toX - fromX) }, (_, i) => shape.coverX(fromX + i)) : null;
  for (let py = fromY; py < toY; py++) {
    const row = shape.rect ? shape.coverY(py) : 0;
    for (let px = fromX; px < toX; px++) {
      let cover = columns ? row * columns[px - fromX] : coverOf(shape, px, py);
      if (cover && clip) cover *= coverOf(clip, px, py);
      if (!cover) continue;
      const color = paint(px + 0.5, py + 0.5, out);
      if (!color) continue;
      const a = color[3] * cover * alpha;
      if (a <= 0) continue;
      const i = (py * width + px) * 4;
      const keep = 1 - a;
      data[i] = (color[0] / 255) * a + data[i] * keep;
      data[i + 1] = (color[1] / 255) * a + data[i + 1] * keep;
      data[i + 2] = (color[2] / 255) * a + data[i + 2] * keep;
      data[i + 3] = a + data[i + 3] * keep;
    }
  }
}

// A rectangle painted with a round gradient (one centre, from a point): the
// same as fill() does, with the sums written out (the frame's background,
// a million pixels, in a few hundredths of a second).
function fillRadial(pixels, shape, { x0, y0, r1, list }, alpha) {
  const { width, height, data } = pixels;
  const [bx0, by0, bx1, by1] = shape.box;
  const fromX = Math.max(0, Math.floor(bx0));
  const fromY = Math.max(0, Math.floor(by0));
  const toX = Math.min(width, Math.ceil(bx1));
  const toY = Math.min(height, Math.ceil(by1));
  const n = list.length;
  const offsets = Float64Array.from(list, (s) => s[0]);
  const colors = Float64Array.from(list.flatMap((s) => [s[1][0] / 255, s[1][1] / 255, s[1][2] / 255, s[1][3]]));
  const columns = Float64Array.from({ length: Math.max(0, toX - fromX) }, (_, i) => shape.coverX(fromX + i));
  for (let py = fromY; py < toY; py++) {
    const row = shape.coverY(py);
    const dy = py + 0.5 - y0;
    let i = (py * width + fromX) * 4;
    for (let px = fromX; px < toX; px++, i += 4) {
      const cover = row * columns[px - fromX];
      if (!cover) continue;
      const dx = px + 0.5 - x0;
      const t = Math.sqrt(dx * dx + dy * dy) / r1;
      // The stops around t (before the first: the first; after the last: the last).
      let j = 0;
      while (j < n && t > offsets[j]) j++;
      let a = j === 0 ? 0 : j === n ? n - 1 : j - 1;
      let b = j === 0 ? 0 : j === n ? n - 1 : j;
      const span = offsets[b] - offsets[a];
      const k = a !== b && span > 0 ? (t - offsets[a]) / span : 1;
      a *= 4;
      b *= 4;
      const alphaHere = (colors[a + 3] + (colors[b + 3] - colors[a + 3]) * k) * cover * alpha;
      if (alphaHere <= 0) continue;
      const keep = 1 - alphaHere;
      data[i] = (colors[a] + (colors[b] - colors[a]) * k) * alphaHere + data[i] * keep;
      data[i + 1] = (colors[a + 1] + (colors[b + 1] - colors[a + 1]) * k) * alphaHere + data[i + 1] * keep;
      data[i + 2] = (colors[a + 2] + (colors[b + 2] - colors[a + 2]) * k) * alphaHere + data[i + 2] * keep;
      data[i + 3] = alphaHere + data[i + 3] * keep;
    }
  }
}

// --- Out ---------------------------------------------------------------------------------

// The picture as bytes (RGBA, not premultiplied, the top row first), as a
// canvas gives them: kept premultiplied in 8 bits, then divided back.
export function toBytes(pixels) {
  const { width, height, data } = pixels;
  const out = new Uint8ClampedArray(width * height * 4);
  const end = width * height * 4;
  for (let i = 0; i < end; i += 4) {
    const a = Math.round(Math.min(1, data[i + 3]) * 255);
    out[i + 3] = a;
    if (!a) continue;
    if (a === 255) {
      // (Opaque: nothing to divide.)
      out[i] = Math.round(Math.min(1, data[i]) * 255);
      out[i + 1] = Math.round(Math.min(1, data[i + 1]) * 255);
      out[i + 2] = Math.round(Math.min(1, data[i + 2]) * 255);
      continue;
    }
    for (let j = 0; j < 3; j++) out[i + j] = Math.round((Math.round(Math.min(1, data[i + j]) * 255) * 255) / a);
  }
  return out;
}

// A texture of `bytes` (RGBA, top row first), set as three.js sets a canvas's
// (smooth, mipmaps). `flipY`: as a canvas texture's (true: the top row at the
// top of the texture, v = 1; false: at v = 0, glTF's way). The rows are put
// in that order here (three.js does not flip data textures).
export function bytesTexture(bytes, width, height, { flipY = true, colorSpace = THREE.NoColorSpace } = {}) {
  let data = bytes;
  if (flipY) {
    data = new Uint8ClampedArray(bytes.length);
    const row = width * 4;
    for (let y = 0; y < height; y++) data.set(bytes.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = colorSpace;
  texture.needsUpdate = true;
  return texture;
}

// A picture as a texture (see bytesTexture).
export const toTexture = (pixels, options) => bytesTexture(toBytes(pixels), pixels.width, pixels.height, options);
