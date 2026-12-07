// Running the game's modules in Node (tests, tools): three.js is imported as
// 'three' everywhere, which the browser finds through the import map of
// index.html; here, the same file is found through a resolve hook.
// Use: node --import ./platform/node.js script.js (tests/run.js does it).

import { register } from 'node:module';

register('./nodeResolve.js', import.meta.url);
