// Minimal static file server, no dependencies.
// Browsers refuse to load modules and models from file://, hence this server.
// Usage: node serve.js [port]   (default 8080; if taken, the next free port is used)

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)));
const port = Number(process.argv[2]) || 8080;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.gltf': 'model/gltf+json',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const server = createServer(async (req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const filePath = normalize(join(root, urlPath === '/' ? 'index.html' : urlPath));
  if (filePath !== root && !filePath.startsWith(root + sep)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  try {
    const data = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
      // Development server: always serve the latest files, never a cached copy.
      'Cache-Control': 'no-store',
    });
    res.end(data);
  } catch {
    res.writeHead(404).end('Not found');
  }
});

// If the port is taken (for example the server is already running in another
// terminal), try the next ones instead of crashing.
let tries = 0;
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && tries < 10) {
    console.log(`Port ${port + tries} is already in use, trying ${port + tries + 1}...`);
    tries += 1;
    server.listen(port + tries);
  } else {
    console.error(`Could not start the server: ${err.message}`);
    process.exit(1);
  }
});
server.listen(port, () => {
  console.log(`Space Station running at http://localhost:${server.address().port}  (Ctrl+C to stop)`);
});
