import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { chownSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { basicSort, findUrl, normalize } from './public/shared.js';
import { readImage, readPage } from './fetch-page.js';
import { askClaude } from './ai.js';
import { pinPlaces } from './geocode.js';
import { openStore } from './sync-store.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'content-security-policy': "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net/npm/; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net/npm/ https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob: https://tile.openstreetmap.org; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
};

class Problem extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } }

function limiter(perIp, perDay) {
  let ips = new Map(), hour = 0, day = 0, total = 0;
  return (ip) => {
    const now = Date.now(), h = Math.floor(now / 36e5), d = Math.floor(now / 864e5);
    if (h !== hour) { hour = h; ips = new Map(); }
    if (d !== day) { day = d; total = 0; }
    const n = ips.get(ip) || 0;
    if (n >= perIp || total >= perDay) return false;
    ips.set(ip, n + 1); total++;
    return true;
  };
}

async function readBody(req, type, max = 6e6) {
  if ((req.headers['content-type'] || '').split(';')[0] !== type) throw new Problem(415, 'bad_request');
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > max) throw new Problem(413, 'too_large'); chunks.push(c); }
  return Buffer.concat(chunks);
}
async function readJson(req) {
  const body = await readBody(req, 'application/json');
  try { return JSON.parse(body.toString('utf8')) || {}; } catch { throw new Problem(400, 'bad_request'); }
}

/**
 * The visitor's address, used for the limits. Some hosts put it in a header of
 * their own (CLIENT_IP_HEADER); otherwise TRUST_PROXY says how many proxies of
 * ours stand in front.
 */
export function clientIp(req, hops, header) {
  const given = header && req.headers[header.toLowerCase()];
  if (given) return String(given).trim();
  const chain = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  return (hops > 0 && chain[Math.max(0, chain.length - hops)]) || req.socket.remoteAddress;
}

export async function extract(body, deps, signal) {
  const text = typeof body.text === 'string' ? body.text.slice(0, 20000) : '';
  const url = findUrl(body.url);
  const shot = body.image && /^image\/(jpeg|png|webp)$/.test(body.image.type) && /^[A-Za-z0-9+/]+=*$/.test(body.image.data || '')
    ? { type: body.image.type, data: body.image.data } : null;
  if (!url && !text.trim() && !shot) throw new Problem(400, 'nothing_to_save');

  let meta = null;
  if (url) { try { meta = await deps.readPage(url); } catch { /* the site refused or timed out */ } }
  if (!meta && !text.trim() && !shot) return { status: 'need_text' };

  const cover = !shot && meta?.image ? await deps.readImage(meta.image) : null;
  const { image: _drop, ...facts } = meta || {};
  let raw = null, ai = false;
  if (deps.askClaude) {
    try {
      raw = await deps.askClaude({ url, meta: meta && facts, text, image: shot || cover }, { signal });
      ai = true;
    } catch (e) { console.error('AI step failed, using the basic sorter:', e?.status || '', e?.message); }
  }
  raw ??= basicSort({ url, meta, text });
  if (!raw.enough) return { status: 'need_text' };
  const card = normalize(raw);
  if (card.places.length) card.places = await deps.pinPlaces(card.places);
  return { status: 'ok', ai, card, cover };
}

/** Where synced saves are kept, or '' when sync is off. */
export function dataDir(env) {
  if (env.SYNC === '0') return '';
  // On Railway, anything written outside an attached volume is lost on the next deploy.
  if (env.RAILWAY_ENVIRONMENT_NAME || env.RAILWAY_PROJECT_ID) return env.RAILWAY_VOLUME_MOUNT_PATH || '';
  return env.DATA_DIR || path.join(PUBLIC, '../data');
}

/** Started as root with RUN_AS set: hand the data folder to that user, then become it. */
function dropRoot(env) {
  const id = +env.RUN_AS;
  if (!id || process.getuid?.() !== 0) return;
  const dir = dataDir(env);
  if (dir) {
    mkdirSync(dir, { recursive: true });
    chownSync(dir, id, id);
    for (const f of readdirSync(dir)) if (f.startsWith('magpie.db')) chownSync(path.join(dir, f), id, id);
  }
  process.setgroups([id]); process.setgid(id); process.setuid(id);
}

export function createServer(env = process.env, overrides = {}) {
  const hasKey = Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN);
  const deps = { readPage, readImage, pinPlaces, askClaude: hasKey ? askClaude : null, ...overrides };
  const allow = limiter(+env.HOURLY_LIMIT_PER_IP || 30, +env.DAILY_LIMIT || 300);
  const dir = dataDir(env);
  const store = dir ? openStore(dir, (+env.SYNC_MAX_MB || 500) * 1e6) : null;
  const allowSync = limiter(1500, Infinity), allowNew = limiter(20, 5000);

  async function sync(req, res, id, ip, json) {
    if (!store) throw new Problem(404, 'not_found');
    if (!allowSync(ip)) throw new Problem(429, 'slow_down');
    if (req.method === 'GET') {
      const box = store.get(id);
      if (!box) throw new Problem(404, 'not_found');
      res.writeHead(200, { ...HEADERS, 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-version': box.version });
      return res.end(box.body);
    }
    if (req.method === 'DELETE') return json(store.remove(id) ? 200 : 404, {});
    if (req.method !== 'PUT') throw new Problem(405, 'bad_request');
    const version = Number(req.headers['x-version']);
    if (!Number.isSafeInteger(version) || version < 0) throw new Problem(400, 'bad_request');
    if (!version && !allowNew(ip)) throw new Problem(429, 'slow_down');
    const now = store.put(id, await readBody(req, 'application/octet-stream', 8e6), version);
    if (now < 0) throw new Problem(507, 'full');
    return now ? json(200, { version: now }) : json(409, { error: 'conflict' });
  }

  const server = http.createServer(async (req, res) => {
    const send = (status, body, type) => {
      res.writeHead(status, { ...HEADERS, 'content-type': `${type}; charset=utf-8`, 'cache-control': type === 'application/json' ? 'no-store' : 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const json = (status, body) => send(status, JSON.stringify(body), 'application/json');
    try {
      const { pathname } = new URL(req.url, 'http://x');
      if (pathname === '/api/status') return json(200, { ai: Boolean(deps.askClaude), sync: Boolean(store) });
      const ip = clientIp(req, +env.TRUST_PROXY || 0, env.CLIENT_IP_HEADER);
      const box = pathname.match(/^\/api\/sync\/([0-9a-f]{64})$/);
      if (box) return await sync(req, res, box[1], ip, json);
      if (pathname === '/api/extract') {
        if (req.method !== 'POST') throw new Problem(405, 'bad_request');
        const body = await readJson(req);
        if (!allow(ip)) throw new Problem(429, 'slow_down');
        const gone = new AbortController();
        res.on('close', () => { if (!res.writableEnded) gone.abort(); });
        return json(200, await extract(body, deps, gone.signal));
      }
      if (!['GET', 'HEAD'].includes(req.method)) throw new Problem(405, 'bad_request');
      const file = path.normalize(path.join(PUBLIC, pathname === '/' ? 'index.html' : decodeURIComponent(pathname)));
      if (!file.startsWith(PUBLIC + path.sep)) throw new Problem(404, 'not_found');
      const type = TYPES[path.extname(file)];
      const data = type && await readFile(file).catch(() => null);
      if (!data) throw new Problem(404, 'not_found');
      send(200, data, type);
    } catch (e) {
      if (res.headersSent || res.destroyed) return;
      if (e instanceof Problem) return json(e.status, { error: e.code });
      if (e instanceof URIError || e instanceof TypeError) return json(400, { error: 'bad_request' });
      console.error(e);
      json(500, { error: 'server' });
    }
  });
  server.on('close', () => store?.close());
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = +process.env.PORT || 3000, host = process.env.HOST || '127.0.0.1';
  dropRoot(process.env);
  const server = createServer();
  for (const s of ['SIGTERM', 'SIGINT']) process.once(s, () => { server.close(); server.closeIdleConnections(); setTimeout(() => process.exit(), 5000).unref(); });
  server.listen(port, host, () => {
    console.log(`Magpie is running at http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
    if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) console.log('No ANTHROPIC_API_KEY set: using basic sorting instead of AI.');
    if (!dataDir(process.env)) console.log(process.env.SYNC === '0' ? 'Sync is off (SYNC=0).' : 'Sync is off: attach a volume to this service to turn it on.');
  });
}
