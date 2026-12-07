// What the station's code (and three.js) use from the browser that the phone's JavaScript engine (Hermes) may
// lack. Installed once, before the game starts; each only if missing.

// A user agent: React Native has a `navigator` without one, and three.js's glTF loader reads it (to spot old
// Safari and Firefox), failing on `undefined.match`.
if (typeof globalThis.navigator === "object" && globalThis.navigator && typeof globalThis.navigator.userAgent !== "string") {
  try { globalThis.navigator.userAgent = "ReactNative"; } catch {
    globalThis.navigator = { ...globalThis.navigator, userAgent: "ReactNative" };
  }
}

// UTF-8 text from bytes (three.js reads the JSON part of .glb models with it).
if (typeof globalThis.TextDecoder === "undefined") {
  globalThis.TextDecoder = class TextDecoder {
    decode(input) {
      if (!input) return "";
      const bytes = input instanceof Uint8Array ? input : new Uint8Array(input.buffer ?? input, input.byteOffset ?? 0, input.byteLength);
      let out = "";
      for (let i = 0; i < bytes.length;) {
        const b = bytes[i++];
        let code = b;
        if (b >= 0xf0) code = ((b & 7) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
        else if (b >= 0xe0) code = ((b & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
        else if (b >= 0xc0) code = ((b & 31) << 6) | (bytes[i++] & 63);
        out += String.fromCodePoint(code);
      }
      return out;
    }
  };
}

// A deep copy (the base keeps a copy of its plan): plain data, arrays, Maps, Sets, dates, typed arrays.
if (typeof globalThis.structuredClone === "undefined") {
  const copy = (value, seen) => {
    if (value === null || typeof value !== "object") return value;
    if (seen.has(value)) return seen.get(value);
    let out;
    if (Array.isArray(value)) { out = []; seen.set(value, out); value.forEach((item, i) => { out[i] = copy(item, seen); }); return out; }
    if (value instanceof Map) { out = new Map(); seen.set(value, out); value.forEach((item, key) => out.set(copy(key, seen), copy(item, seen))); return out; }
    if (value instanceof Set) { out = new Set(); seen.set(value, out); value.forEach((item) => out.add(copy(item, seen))); return out; }
    if (value instanceof Date) return new Date(value.getTime());
    if (ArrayBuffer.isView(value)) return value.slice();
    out = {};
    seen.set(value, out);
    for (const key of Object.keys(value)) out[key] = copy(value[key], seen);
    return out;
  };
  globalThis.structuredClone = (value) => copy(value, new Map());
}
