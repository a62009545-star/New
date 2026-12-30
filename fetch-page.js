// Reads a public web page for its title, caption, cover image and recipe data.
// People give us the links, so every hop is checked: only http(s) on normal
// ports, and never an address inside a private network.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import zlib from 'node:zlib';
import { parseIngredient } from './public/shared.js';

const UA = 'Mozilla/5.0 (compatible; MagpieBot/0.1; link preview)';
const blocked = new net.BlockList();
for (const [ip, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(ip, bits, 'ipv4');
const global6 = new net.BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
const tunnel6 = new net.BlockList();
for (const [ip, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) tunnel6.addSubnet(ip, bits, 'ipv6');

export function isPublicAddress(ip) {
  const v = net.isIP(ip);
  if (v === 4) return !blocked.check(ip, 'ipv4');
  if (v === 6) return global6.check(ip, 'ipv6') && !tunnel6.check(ip, 'ipv6');
  return false;
}

// The check runs on the address that is actually connected to, so a name that
// resolves differently the second time can't get around it.
function safeLookup(host, opts, cb) {
  dns.lookup(host, { ...opts, all: true }, (err, found) => {
    if (err) return cb(err);
    const ok = found.filter((a) => isPublicAddress(a.address));
    if (!ok.length) return cb(new Error('address not allowed'));
    if (opts.all) return cb(null, ok);
    cb(null, ok[0].address, ok[0].family);
  });
}

function once(url, { maxBytes, accept, allowPrivate }) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return reject(new Error('link not allowed'));
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (!allowPrivate) {
      if (u.port && !['80', '443'].includes(u.port)) return reject(new Error('port not allowed'));
      if (net.isIP(host) && !isPublicAddress(host)) return reject(new Error('address not allowed'));
    }
    const req = (u.protocol === 'https:' ? https : http).get(u, {
      agent: false, ...(allowPrivate ? {} : { lookup: safeLookup }), signal: AbortSignal.timeout(9000),
      headers: { 'user-agent': UA, accept, 'accept-encoding': 'gzip, br', 'accept-language': 'en;q=0.9,*;q=0.5' },
    }, (res) => {
      const { statusCode: status, headers } = res;
      if (status >= 300 && status < 400 && headers.location) {
        res.destroy();
        return resolve({ redirect: new URL(headers.location, u).href });
      }
      const enc = headers['content-encoding'];
      const body = enc === 'gzip' ? res.pipe(zlib.createGunzip()) : enc === 'br' ? res.pipe(zlib.createBrotliDecompress()) : res;
      const chunks = []; let size = 0;
      const done = () => resolve({ status, url: u.href, type: headers['content-type'] || '', body: Buffer.concat(chunks), cut: size > maxBytes });
      res.on('error', reject);
      body.on('error', reject);
      body.on('data', (c) => { size += c.length; chunks.push(c); if (size > maxBytes) { done(); res.destroy(); } });
      body.on('end', done);
    });
    req.on('error', reject);
  });
}

export async function safeGet(url, { maxBytes = 2e6, accept = 'text/html,*/*;q=0.5', allowPrivate = false } = {}) {
  let at = url;
  for (let hop = 0; hop < 5; hop++) {
    const r = await once(at, { maxBytes, accept, allowPrivate });
    if (!r.redirect) return r;
    at = r.redirect;
  }
  throw new Error('too many redirects');
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => String(s || '').replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
});
const plain = (s) => decode(String(s || '').replace(/<[^>]*>/g, ' ')).replace(/[ \t]+/g, ' ').trim();
const minutes = (iso) => {
  const m = String(iso || '').match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/);
  return m ? (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
};

function findRecipe(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 6) return null;
  if (Array.isArray(node)) { for (const n of node) { const r = findRecipe(n, depth + 1); if (r) return r; } return null; }
  if ([].concat(node['@type'] || []).includes('Recipe')) return node;
  return findRecipe(node['@graph'] || node.mainEntity, depth + 1);
}
const flatSteps = (v, depth = 0) => (depth > 4 ? [] : [].concat(v || []).flatMap((s) => (typeof s === 'string'
  ? s.split(/\r?\n/) : s?.itemListElement ? flatSteps(s.itemListElement, depth + 1) : [s?.text || s?.name || ''])).map(plain).filter(Boolean));

export function parsePage(html, base) {
  const tags = {};
  for (const [tag] of html.matchAll(/<meta\b[^>]{1,6000}>/gi)) {
    const attr = (n) => { const m = tag.match(new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i')); return m ? m[1] ?? m[2] : ''; };
    const key = (attr('property') || attr('name')).toLowerCase();
    if (key && !tags[key]) tags[key] = decode(attr('content')).trim();
  }
  let recipe = null;
  for (const [, json] of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { recipe = findRecipe(JSON.parse(json)); } catch { /* broken markup on the page */ }
    if (recipe) break;
  }
  const image = tags['og:image'] || tags['twitter:image'] || '';
  let imageUrl = '';
  try { imageUrl = image ? new URL(image, base).href : ''; } catch { /* unusable image link */ }
  const text = plain(html.replace(/<(script|style|noscript|svg|nav|footer|header)\b[\s\S]*?<\/\1>/gi, ' ')).replace(/\s+/g, ' ');
  return {
    title: tags['og:title'] || tags['twitter:title'] || plain(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]),
    description: tags['og:description'] || tags.description || '',
    author: tags.author || tags['article:author'] || '',
    site: tags['og:site_name'] || '', type: tags['og:type'] || '', image: imageUrl, text: text.slice(0, 6000),
    recipe: recipe && {
      name: plain(recipe.name),
      minutes: minutes(recipe.totalTime) || minutes(recipe.cookTime) + minutes(recipe.prepTime),
      servings: parseInt(String([].concat(recipe.recipeYield || '')[0]).match(/\d+/)?.[0], 10) || 0,
      ingredients: [].concat(recipe.recipeIngredient || []).slice(0, 60).map((i) => parseIngredient(plain(i))),
      steps: flatSteps(recipe.recipeInstructions).slice(0, 40),
    },
  };
}

const OEMBED = [
  [/(^|\.)tiktok\.com$/, 'https://www.tiktok.com/oembed?url='],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'https://www.youtube.com/oembed?format=json&url='],
  [/(^|\.)spotify\.com$/, 'https://open.spotify.com/oembed?url='],
];
const WALL = /^(instagram|log ?in.*|sign ?in.*|tiktok.*make your day|facebook|x|pinterest|just a moment.*|access denied|attention required.*)$/i;

/** Returns what the page says about itself, or null if the site won't show it. */
export async function readPage(url, opts = {}) {
  const host = new URL(url).hostname;
  const embed = OEMBED.find(([re]) => re.test(host));
  if (embed) {
    try {
      const r = await safeGet(embed[1] + encodeURIComponent(url), { ...opts, accept: 'application/json' });
      const j = r.status === 200 && JSON.parse(r.body.toString('utf8'));
      if (j?.title) return { title: j.title, author: j.author_name || '', site: j.provider_name || '', image: j.thumbnail_url || '', description: '' };
    } catch { /* fall through to the page itself */ }
  }
  const r = await safeGet(url, opts);
  if (r.status !== 200 || !/html/i.test(r.type)) return null;
  const meta = parsePage(r.body.toString('utf8'), r.url);
  if (/\/(accounts\/)?login\b/.test(new URL(r.url).pathname) || (WALL.test(meta.title) && !meta.description)) return null;
  return meta.title || meta.description ? meta : null;
}

const IMAGE = { 'image/jpeg': 1, 'image/png': 1, 'image/webp': 1, 'image/gif': 1 };
export async function readImage(url, opts = {}) {
  try {
    const r = await safeGet(url, { ...opts, maxBytes: 3e6, accept: 'image/jpeg,image/png,image/webp' });
    const type = r.type.split(';')[0].trim().toLowerCase();
    return r.status === 200 && IMAGE[type] && !r.cut ? { type, data: r.body.toString('base64') } : null;
  } catch { return null; }
}
