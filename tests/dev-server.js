// Runs the real worker code on this computer against the made-up Hevy: npm run demo, then open the address.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import worker from '../src/worker.js';
import { make } from '../build.js';
import { fakeHevy } from './fake-hevy.js';

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };
export async function devServer(port = 0, options) {
  const hevy = await fakeHevy(options), dir = new URL('../dist/', import.meta.url);
  await make();
  const headers = Object.fromEntries((await readFile(new URL('_headers', dir), 'utf8')).split('\n').slice(1).filter(Boolean).map(l => l.trim().split(/:\s(.*)/s).slice(0, 2)));
  // Chrome applies form-action to the redirect after Connect, so the made-up Hevy must be allowed as the real one is.
  headers['Content-Security-Policy'] = headers['Content-Security-Policy'].replace('https://hevy.com', hevy.url);
  const ASSETS = { async fetch(req) {
    const p = new URL(req.url).pathname, f = p === '/' ? 'index.html' : p.slice(1);
    if (!/^[a-z0-9-]+\.(html|js|css|svg)$/.test(f)) return new Response('Not found', { status: 404 });
    try { return new Response(await readFile(new URL(f, dir)), { headers: { ...headers, 'content-type': TYPES[f.split('.').pop()] } }); } catch { return new Response('Not found', { status: 404 }); }
  } };
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await worker.fetch(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }), { ...hevy.env, ASSETS });
    const h = {}; r.headers.forEach((v, k) => { if (k !== 'set-cookie') h[k] = v; });
    const c = r.headers.getSetCookie(); if (c.length) h['set-cookie'] = c;
    res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise(ok => server.listen(port, '127.0.0.1', ok));
  return { url: `http://localhost:${server.address().port}`, hevy, close: () => { hevy.close(); server.closeAllConnections(); server.close(); } };
}
if (process.argv[1] === new URL(import.meta.url).pathname) console.log((await devServer(Number(process.argv[2]) || 8787)).url);
