// Writes assets/models/manifest.json: the list of every model in assets/models/.
// Browsers cannot list a folder, so the asset gallery reads this file instead.
// Run it after adding or removing models: npm run assets
// (tests/assets.test.js fails while the manifest is out of date).

import { readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const modelsDir = fileURLToPath(new URL('../assets/models/', import.meta.url));

export function listModels() {
  const models = [];
  const packs = readdirSync(modelsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  for (const pack of packs) {
    const files = readdirSync(modelsDir + pack).filter((f) => /\.(gltf|glb)$/i.test(f)).sort();
    for (const file of files) {
      models.push({ pack, name: file.replace(/\.(gltf|glb)$/i, ''), path: `${pack}/${file}` });
    }
  }
  return models;
}

// Only write when run directly (the test imports listModels).
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const models = listModels();
  writeFileSync(modelsDir + 'manifest.json', JSON.stringify({ models }, null, 2) + '\n');
  console.log(`assets/models/manifest.json: ${models.length} models`);
}
