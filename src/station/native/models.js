// The station's models and pictures read from bytes, for the phone (native/platform.js): three.js's glTF loader
// fed from memory (no fetch of relative files, no <img> for the textures), pictures decoded in plain JavaScript
// (png.js). No React Native here: the tests load every model with it in Node, as the phone does
// (tests/native.test.js).

import * as THREE from "three";

import { GLTFLoader } from "../vendor/three/addons/loaders/GLTFLoader.js";
import { decodePng } from "./png.js";

export const text = (buffer) => {
  const bytes = new Uint8Array(buffer);
  let out = "";
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return typeof escape === "function" ? decodeURIComponent(escape(out)) : out;
};


// A texture from RGBA bytes, set up as three.js's glTF loader sets up its own (glTF textures are not flipped).
function textureFrom({ width, height, data }, sampler = {}) {
  const texture = new THREE.DataTexture(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.flipY = false;
  texture.magFilter = sampler.magFilter ?? THREE.LinearFilter;
  texture.minFilter = sampler.minFilter ?? THREE.LinearMipmapLinearFilter;
  texture.wrapS = sampler.wrapS ?? THREE.RepeatWrapping;
  texture.wrapT = sampler.wrapT ?? THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// A plugin of three.js's glTF loader: the buffers and pictures come from memory (read beforehand), not from
// relative URLs the loader would fetch, nor from an <img> the phone does not have.
class FromMemory {
  constructor(parser, folder, buffers, pictureAt) {
    this.name = "SPACE_STATION_from_memory";
    this.pictureAt = pictureAt;
    this.parser = parser;
    this.folder = folder;
    this.buffers = buffers;
  }
  loadBufferView(index) {
    const def = this.parser.json.bufferViews[index];
    const buffer = this.buffers?.[def.buffer];
    if (!buffer) return null; // (a .glb: its own body, read by the loader)
    const start = def.byteOffset ?? 0;
    return Promise.resolve(buffer.slice(start, start + def.byteLength));
  }
  loadTexture(index) {
    const { json } = this.parser;
    const def = json.textures[index];
    const source = json.images[def.source];
    const samplerDef = json.samplers?.[def.sampler] ?? {};
    const sampler = { magFilter: samplerDef.magFilter, minFilter: samplerDef.minFilter, wrapS: samplerDef.wrapS, wrapT: samplerDef.wrapT };
    const picture = source.uri
      ? this.pictureAt(this.folder + source.uri)
      : this.parser.getDependency("bufferView", source.bufferView).then(decodePng);
    return picture.then((image) => {
      const texture = textureFrom(image, sampler);
      texture.name = source.name ?? source.uri ?? "";
      return texture;
    });
  }
}

async function loadModel(path, readBytes, pictureAt) {
  const loader = new GLTFLoader();
  const folder = path.slice(0, path.lastIndexOf("/") + 1);
  if (path.endsWith(".glb")) {
    const body = await readBytes(path);
    loader.register((parser) => new FromMemory(parser, folder, null, pictureAt));
    return loader.parseAsync(body, folder);
  }
  const json = JSON.parse(text(await readBytes(path)));
  const buffers = await Promise.all((json.buffers ?? []).map((buffer) => (buffer.uri && !buffer.uri.startsWith("data:") ? readBytes(folder + buffer.uri) : null)));
  loader.register((parser) => new FromMemory(parser, folder, buffers, pictureAt));
  return loader.parseAsync(json, folder);
}

// `readBytes(path)` -> Promise<ArrayBuffer> (paths from the station's root). Returns { model(path), picture(path),
// text(buffer) }; pictures are decoded once.
export function createModelReader(readBytes) {
  const pictures = new Map();
  const picture = (path) => {
    if (!pictures.has(path)) pictures.set(path, readBytes(path).then(decodePng));
    return pictures.get(path);
  };
  return { model: (path) => loadModel(path, readBytes, picture), picture, text };
}
