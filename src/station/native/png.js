// PNG pictures decoded in plain JavaScript, for the phone: it has no canvas to decode them with. The game asks
// its platform for pictures as RGBA bytes ({ width, height, data }, see platform/index.js), the way the
// browser's canvas gives them (top row first). Supports what the station's files use: 8 bits per channel, RGB
// or RGBA, not interlaced. Pure JavaScript, no React: checked in Node against zlib (scripts/station-png.test).

// --- Inflate (RFC 1951), after zlib's "puff": small and plain, fast enough for a few textures -------------

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

const huffman = (size) => ({ count: new Uint16Array(16), symbol: new Uint16Array(size) });
// Canonical Huffman table from code lengths.
function build(table, lengths, n) {
  table.count.fill(0);
  for (let s = 0; s < n; s++) table.count[lengths[s]]++;
  table.count[0] = 0;
  const offsets = new Uint16Array(16);
  for (let len = 1; len < 15; len++) offsets[len + 1] = offsets[len] + table.count[len];
  for (let s = 0; s < n; s++) if (lengths[s] !== 0) table.symbol[offsets[lengths[s]]++] = s;
}

// Inflates raw deflate data (`expected`: the size out, when known: no growing).
export function inflate(source, expected = 0) {
  let out = new Uint8Array(expected || Math.max(1024, source.length * 4));
  let size = 0;
  let pos = 0;
  let buffer = 0;
  let count = 0;
  const room = (n) => {
    if (size + n <= out.length) return;
    let next = out.length * 2;
    while (next < size + n) next *= 2;
    const grown = new Uint8Array(next);
    grown.set(out.subarray(0, size));
    out = grown;
  };
  const bits = (n) => {
    while (count < n) {
      if (pos >= source.length) throw new Error('inflate: data ends too soon');
      buffer |= source[pos++] << count;
      count += 8;
    }
    const value = buffer & ((1 << n) - 1);
    buffer >>>= n;
    count -= n;
    return value;
  };
  const decode = (table) => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len <= 15; len++) {
      code |= bits(1);
      const n = table.count[len];
      if (code - n < first) return table.symbol[index + (code - first)];
      index += n;
      first = (first + n) << 1;
      code <<= 1;
    }
    throw new Error('inflate: bad code');
  };
  const lengthCodes = huffman(288);
  const distCodes = huffman(30);
  const lengths = new Uint8Array(320);

  let last = 0;
  while (!last) {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      buffer = 0;
      count = 0;
      const len = source[pos] | (source[pos + 1] << 8);
      pos += 4;
      room(len);
      out.set(source.subarray(pos, pos + len), size);
      size += len;
      pos += len;
      continue;
    }
    if (type === 1) {
      for (let s = 0; s < 288; s++) lengths[s] = s < 144 ? 8 : s < 256 ? 9 : s < 280 ? 7 : 8;
      build(lengthCodes, lengths, 288);
      for (let s = 0; s < 30; s++) lengths[s] = 5;
      build(distCodes, lengths, 30);
    } else if (type === 2) {
      const nlen = bits(5) + 257;
      const ndist = bits(5) + 1;
      const ncode = bits(4) + 4;
      lengths.fill(0, 0, 19);
      for (let i = 0; i < ncode; i++) lengths[CODE_ORDER[i]] = bits(3);
      build(lengthCodes, lengths, 19);
      let i = 0;
      while (i < nlen + ndist) {
        const symbol = decode(lengthCodes);
        if (symbol < 16) { lengths[i++] = symbol; continue; }
        let value = 0;
        let repeat;
        if (symbol === 16) {
          if (i === 0) throw new Error('inflate: repeat with no length');
          value = lengths[i - 1];
          repeat = 3 + bits(2);
        } else repeat = symbol === 17 ? 3 + bits(3) : 11 + bits(7);
        while (repeat--) lengths[i++] = value;
      }
      build(lengthCodes, lengths, nlen);
      build(distCodes, lengths.subarray(nlen), ndist);
    } else throw new Error('inflate: bad block type');

    for (;;) {
      let symbol = decode(lengthCodes);
      if (symbol < 256) {
        room(1);
        out[size++] = symbol;
        continue;
      }
      if (symbol === 256) break;
      symbol -= 257;
      const len = LEN_BASE[symbol] + bits(LEN_EXTRA[symbol]);
      const d = decode(distCodes);
      const dist = DIST_BASE[d] + bits(DIST_EXTRA[d]);
      room(len);
      for (let k = 0; k < len; k++, size++) out[size] = out[size - dist];
    }
  }
  return size === out.length ? out : out.subarray(0, size);
}

// --- PNG ----------------------------------------------------------------------------------------------------

// `bytes`: the file (Uint8Array or ArrayBuffer). Returns { width, height, data: Uint8ClampedArray RGBA }.
export function decodePng(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!SIGNATURE.every((b, i) => bytes[i] === b)) throw new Error('decodePng: not a PNG file');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  let header = null;
  const parts = [];
  let total = 0;
  while (pos < bytes.length) {
    const length = view.getUint32(pos);
    const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
    const data = bytes.subarray(pos + 8, pos + 8 + length);
    if (type === 'IHDR') header = { width: view.getUint32(pos + 8), height: view.getUint32(pos + 12), depth: data[8], colour: data[9], interlace: data[12] };
    else if (type === 'IDAT') { parts.push(data); total += length; }
    else if (type === 'IEND') break;
    pos += 12 + length;
  }
  if (!header) throw new Error('decodePng: no header');
  const { width, height, depth, colour, interlace } = header;
  const channels = colour === 6 ? 4 : colour === 2 ? 3 : 0;
  if (depth !== 8 || !channels || interlace) throw new Error(`decodePng: unsupported PNG (depth ${depth}, colour type ${colour}, interlace ${interlace})`);

  const compressed = new Uint8Array(total);
  let at = 0;
  for (const part of parts) { compressed.set(part, at); at += part.length; }
  const stride = width * channels;
  // (zlib stream: a 2-byte header first, a checksum last.)
  const raw = inflate(compressed.subarray(2), (stride + 1) * height);

  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = y * (stride + 1) + 1;
    const row = y * stride;
    const above = row - stride;
    for (let x = 0; x < stride; x++) {
      const value = raw[line + x];
      const a = x >= channels ? rows[row + x - channels] : 0;
      const b = y > 0 ? rows[above + x] : 0;
      const c = x >= channels && y > 0 ? rows[above + x - channels] : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      rows[row + x] = (value + add) & 255;
    }
  }
  if (channels === 4) return { width, height, data: new Uint8ClampedArray(rows.buffer) };
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, j = 0; i < rows.length; i += 3, j += 4) {
    data[j] = rows[i];
    data[j + 1] = rows[i + 1];
    data[j + 2] = rows[i + 2];
    data[j + 3] = 255;
  }
  return { width, height, data };
}
