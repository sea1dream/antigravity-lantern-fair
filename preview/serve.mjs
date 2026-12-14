#!/usr/bin/env node
// Tiny zero-dependency loopback preview server (127.0.0.1 only) for testing the real plugin runtime.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { ROOT_DIR } from '../src/cdp/port.mjs';

const MIME = {
  '.webp': 'image/webp',
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

const ALLOWED_FILES = new Map([
  ['/src/runtime/ram-poses.webp', path.join(ROOT_DIR, 'src', 'runtime', 'ram-poses.webp')],
  ['/src/runtime/neighbors.webp', path.join(ROOT_DIR, 'src', 'runtime', 'neighbors.webp')],
  ['/src/runtime/stalls.webp', path.join(ROOT_DIR, 'src', 'runtime', 'stalls.webp')],
  ['/src/runtime/vendors.webp', path.join(ROOT_DIR, 'src', 'runtime', 'vendors.webp')],
  ['/src/runtime/shoppers.webp', path.join(ROOT_DIR, 'src', 'runtime', 'shoppers.webp')],
  ['/src/runtime/lane.webp', path.join(ROOT_DIR, 'src', 'runtime', 'lane.webp')],
  ['/src/runtime/walkers.webp', path.join(ROOT_DIR, 'src', 'runtime', 'walkers.webp')],
  ['/src/runtime/garland.webp', path.join(ROOT_DIR, 'src', 'runtime', 'garland.webp')],
  ['/src/runtime/market-rim.webp', path.join(ROOT_DIR, 'src', 'runtime', 'market-rim.webp')],
  ['/', path.join(ROOT_DIR, 'preview', 'index.html')],
  ['/src/runtime/moon-city.webp', path.join(ROOT_DIR, 'src', 'runtime', 'moon-city.webp')],
  ['/src/runtime/lantern-fair.webp', path.join(ROOT_DIR, 'src', 'runtime', 'lantern-fair.webp')],
  ['/src/runtime/lantern-composer.js', path.join(ROOT_DIR, 'src', 'runtime', 'lantern-composer.js')],
  ['/index.html', path.join(ROOT_DIR, 'preview', 'index.html')],
  ['/full-ui.html', path.join(ROOT_DIR, 'preview', 'full-ui.html')],
  ['/src/runtime/composer-skin.css', path.join(ROOT_DIR, 'src', 'runtime', 'composer-skin.css')],
]);

const PORT = Number(process.env.PORT || 4277);
const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const filePath = ALLOWED_FILES.get(urlPath);
  if (!filePath || !fs.existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[lantern-fair] Preview server running at http://127.0.0.1:${PORT}/`);
});
