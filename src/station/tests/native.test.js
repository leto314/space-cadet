// The phone's own pieces (native/): what the app adds around the game to run it on a phone. The plain
// JavaScript parts are tested here, in a Node made to look like the phone's JavaScript (React Native, Hermes):
// a `navigator` without user agent, no TextDecoder, no structuredClone, no DOM. Every model is loaded the way the
// phone loads it (native/models.js), and every building of every planet is dressed in its colours. What needs
// the phone's GL (expo-gl) cannot be run here.
//   node tests/run.js native

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, inflateSync } from 'node:zlib';

// The phone's globals, set before anything of the game is loaded.
Object.defineProperty(globalThis, 'navigator', { value: { product: 'ReactNative' }, configurable: true, writable: true });
delete globalThis.TextDecoder;
delete globalThis.structuredClone;
await import('../native/polyfills.js');
const { decodePng, inflate } = await import('../native/png.js');
const { createModelReader } = await import('../native/models.js');
const { setPlatform } = await import('../platform/index.js');
const { createMemoryPlatform } = await import('../platform/memory.js');
const { BUILDINGS, maxTier } = await import('../engine/catalog.js');
const { PLANETS } = await import('../engine/planets.js');
const { getLook } = await import('../render/planetLooks.js');
const { loadBuildingType } = await import('../render/buildings.js');

const file = (path) => new Uint8Array(readFileSync(new URL(`../${path}`, import.meta.url)));
const ATLAS = 'assets/models/kaykit-space-base/spacebits_texture.png';

// The IDAT data of a PNG, joined (a zlib stream).
function idat(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts = [];
  for (let pos = 8; pos < bytes.length;) {
    const length = view.getUint32(pos);
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    if (type === 'IDAT') parts.push(bytes.subarray(pos + 8, pos + 8 + length));
    pos += 12 + length;
  }
  return Buffer.concat(parts);
}

test('[native] inflate gives exactly what zlib gives: the atlas, and made-up data (stored, fixed and dynamic blocks)', () => {
  const stream = idat(file(ATLAS));
  assert.deepEqual(Buffer.from(inflate(stream.subarray(2))), inflateSync(stream));
  const text = Buffer.from('Space Cadet '.repeat(500) + Array.from({ length: 3000 }, (_, i) => String.fromCharCode(32 + ((i * 7919) % 90))).join(''));
  for (const level of [0, 1, 9]) assert.deepEqual(Buffer.from(inflate(deflateRawSync(text, { level }))), text, `level ${level}`);
});

test('[native] the atlas decodes to 1024 x 1024 RGBA, pixel for pixel as an image library reads it', () => {
  const image = decodePng(file(ATLAS));
  assert.equal(image.width, 1024);
  assert.equal(image.height, 1024);
  assert.equal(image.data.length, 1024 * 1024 * 4);
  assert.ok(image.data instanceof Uint8ClampedArray);
  // Reference pixels read with Pillow (Python), top row first, like the browser's canvas.
  const pixel = (x, y) => [...image.data.subarray((y * 1024 + x) * 4, (y * 1024 + x) * 4 + 4)];
  assert.deepEqual(pixel(0, 0), [38, 50, 54, 255]);
  assert.deepEqual(pixel(200, 100), [222, 227, 230, 255]);
  assert.deepEqual(pixel(700, 900), [29, 91, 149, 255]);
  assert.deepEqual(pixel(500, 600), [12, 95, 76, 255]);
  assert.deepEqual(pixel(1023, 1023), [14, 1, 63, 255]);
});

test('[native] a PNG it cannot read is refused with a clear message', () => {
  assert.throws(() => decodePng(new Uint8Array(20)), /not a PNG/);
});

// --- Models, as the phone loads them --------------------------------------------------------------------------

const root = fileURLToPath(new URL('..', import.meta.url));
const readBytes = async (path) => { const b = readFileSync(join(root, path)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const reader = createModelReader(readBytes);
const modelFiles = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (/\.(gltf|glb)$/.test(name)) modelFiles.push(relative(root, full).split(sep).join('/'));
  }
})(join(root, 'assets/models'));

test('[native] the phone-like globals are in place: a user agent three.js can read, TextDecoder and structuredClone', () => {
  assert.equal(typeof navigator.userAgent, 'string');
  assert.equal(new TextDecoder().decode(new Uint8Array([83, 112, 97, 99, 101, 32, 0xc3, 0xa9])), 'Space é');
  const plan = { spots: [[1, 2]], map: new Map([['a', { b: 1 }]]) };
  const copy = structuredClone(plan);
  assert.deepEqual(copy, plan);
  assert.notEqual(copy.spots, plan.spots);
});

test(`[native] every model (${modelFiles.length}) loads from memory as on the phone, with its textures decoded`, async () => {
  const failed = [];
  let textured = 0;
  for (const path of modelFiles) {
    try {
      const gltf = await reader.model(path);
      let meshes = 0;
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        meshes += 1;
        for (const m of [].concat(o.material)) if (m.map) { textured += 1; assert.ok(m.map.image?.data?.length > 0, `${path}: empty texture`); }
      });
      if (!meshes) failed.push(`${path}: no mesh`);
    } catch (error) {
      failed.push(`${path}: ${error.message}`);
    }
  }
  assert.deepEqual(failed, []);
  assert.ok(textured > 0, 'no model got a texture');
});

test('[native] every building of every planet is dressed in its planet colours (models from memory, atlas decoded in JavaScript)', async () => {
  setPlatform({ ...createMemoryPlatform(), assets: { json: async () => ({}), image: (path) => reader.picture(path), model: (path) => reader.model(path) } });
  const failed = [];
  for (const planet of PLANETS) {
    const look = getLook(planet.id).buildings;
    for (const type of BUILDINGS) {
      for (let tier = 1; tier <= maxTier(type.id); tier++) {
        try {
          const group = await loadBuildingType(type.id, tier, look);
          if (!group.children.length) failed.push(`${planet.id} ${type.id}@${tier}: empty`);
        } catch (error) {
          failed.push(`${planet.id} ${type.id}@${tier}: ${error.message}`);
        }
      }
    }
  }
  assert.deepEqual(failed.slice(0, 8), []);
});
