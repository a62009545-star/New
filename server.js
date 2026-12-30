import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { basicSort, findUrl, normalize } from './public/shared.js';
import { readImage, readPage } from './fetch-page.js';
import { askClaude } from './ai.js';
import { pinPlaces } from './geocode.js';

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

async function readJson(req, max = 6e6) {
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw new Problem(415, 'bad_request');
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > max) throw new Problem(413, 'too_large'); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) || {}; } catch { throw new Problem(400, 'bad_request'); }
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

export function createServer(env = process.env, overrides = {}) {
  const hasKey = Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN);
  const deps = { readPage, readImage, pinPlaces, askClaude: hasKey ? askClaude : null, ...overrides };
  const allow = limiter(+env.HOURLY_LIMIT_PER_IP || 30, +env.DAILY_LIMIT || 300);

  return http.createServer(async (req, res) => {
    const send = (status, body, type) => {
      res.writeHead(status, { ...HEADERS, 'content-type': `${type}; charset=utf-8`, 'cache-control': type === 'application/json' ? 'no-store' : 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const json = (status, body) => send(status, JSON.stringify(body), 'application/json');
    try {
      const { pathname } = new URL(req.url, 'http://x');
      if (pathname === '/api/status') return json(200, { ai: Boolean(deps.askClaude) });
      if (pathname === '/api/extract') {
        if (req.method !== 'POST') throw new Problem(405, 'bad_request');
        const body = await readJson(req);
        const ip = (env.TRUST_PROXY === '1' && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress;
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
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = +process.env.PORT || 3000, host = process.env.HOST || '127.0.0.1';
  createServer().listen(port, host, () => {
    console.log(`Magpie is running at http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
    if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) console.log('No ANTHROPIC_API_KEY set: using basic sorting instead of AI.');
  });
}
