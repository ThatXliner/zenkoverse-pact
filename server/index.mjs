// Serves the built game from dist/ and hosts the realtime rooms at /ws
// (server/realtime.mjs). --latency <ms> delays every realtime message in each
// direction, to feel the game the way a distant player does.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { attachRealtime } from './realtime.mjs';

const { values } = parseArgs({
  options: { port: { type: 'string', default: '8095' }, host: { type: 'string', default: '127.0.0.1' }, latency: { type: 'string', default: '0' } },
});
const root = resolve(import.meta.dirname, '../dist');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.hdr': 'application/octet-stream', '.ktx2': 'image/ktx2', '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

async function file(path) {
  const s = await stat(path).catch(() => null);
  return s?.isFile() ? s : null;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/healthz') return res.end('ok');
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();

  let path = join(root, normalize(decodeURIComponent(url.pathname)));
  if (path !== root && !path.startsWith(root + '/')) return res.writeHead(400).end();
  let s = await file(path);
  if (!s && !extname(path)) s = await file((path = join(root, 'index.html')));
  if (!s) return res.writeHead(404).end('not found');

  const hashed = path.startsWith(join(root, 'assets')) && /-[\w-]{8,}\.\w+$/.test(path);
  const head = {
    'content-type': TYPES[extname(path)] ?? 'application/octet-stream',
    'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    'accept-ranges': 'bytes',
  };
  // One byte range (the music streams through <audio>, which seeks by range).
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, s.size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), s.size - 1) : s.size - 1;
    if (start > end || start >= s.size) return res.writeHead(416, { 'content-range': `bytes */${s.size}` }).end();
    res.writeHead(206, { ...head, 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${s.size}` });
    if (req.method === 'HEAD') return res.end();
    return createReadStream(path, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...head, 'content-length': s.size });
  if (req.method === 'HEAD') return res.end();
  createReadStream(path).pipe(res);
});
attachRealtime(server, { latency: Number(values.latency) });
server.listen(Number(values.port), values.host, () => {
  const lag = Number(values.latency) ? ` with ${values.latency} ms added latency` : '';
  console.log(`zenkoverse serving ${root} on http://${values.host}:${values.port}, rooms at /ws${lag}`);
});
