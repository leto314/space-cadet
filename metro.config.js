// Metro (the bundler): Expo's defaults, plus what the Space Station needs (src/station):
// - 'three' is the copy of three.js vendored with it (src/station/vendor/three), the exact file its web version
//   and its tests use, so there is only ever one three.js;
// - its 3D models (.gltf, .bin, .glb) are bundled as assets, like images.
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
const THREE = path.join(__dirname, "src/station/vendor/three/three.module.js");

config.resolver.assetExts = [...config.resolver.assetExts, "gltf", "bin", "glb"];
const resolveDefault = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === "three") return { type: "sourceFile", filePath: THREE };
  return (resolveDefault ?? context.resolveRequest)(context, moduleName, platform);
};
// The Space Station's web page and Node tools are not part of the app.
config.resolver.blockList = [/src[\/]station[\/](tests|scripts|lab|ui)[\/].*/, /src[\/]station[\/](main|serve)\.js$/];

module.exports = config;
