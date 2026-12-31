import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { basicSort, findUrl, normalize, parseIngredient } from '../public/shared.js';
import { isPublicAddress, parsePage, readPage, safeGet } from '../fetch-page.js';
import { askClaude } from '../ai.js';
import { pinPlaces } from '../geocode.js';
import { clientIp, createServer, dataDir } from '../server.js';
import { merge, newCode, openBox, readCode, seal, unseal } from '../public/sync.js';
import { openStore } from '../sync-store.js';

const listen = async (t, server) => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections(); server.close(); }); return `http://127.0.0.1:${server.address().port}`; };
const post = (base, body) => fetch(`${base}/api/extract`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const answer = { enough: true, list: 'hotels', title: 'Hotel X', creator: '@a', summary: 's', tip: '', recipe: { minutes: 0, servings: 0, difficulty: '', ingredients: [], steps: [] }, places: [{ name: 'Hotel X', kind: 'Hotel', address: '', city: 'Paris', country: 'France', lat: 48.8, lng: 2.3 }], details: [] };

test('ingredient lines', () => {
  assert.deepEqual(parseIngredient('- 1 1/2 cups rolled oats'), { name: 'rolled oats', qty: 1.5, unit: 'cups' });
  assert.deepEqual(parseIngredient('1½ tbsp honey'), { name: 'honey', qty: 1.5, unit: 'tbsp' });
  assert.deepEqual(parseIngredient('100g mixed nuts'), { name: 'mixed nuts', qty: 100, unit: 'g' });
  assert.deepEqual(parseIngredient('2 large eggs'), { name: 'large eggs', qty: 2, unit: '' });
  assert.deepEqual(parseIngredient('Salt'), { name: 'Salt', qty: 0, unit: '' });
});

test('basic sorting works without AI', () => {
  const r = basicSort({ text: 'Best granola!! @daisha\nIngredients:\n2 cups oats\n1 tbsp honey\nMethod\n1. Mix.\n2. Bake.' });
  assert.equal(r.list, 'recipes'); assert.equal(r.creator, '@daisha');
  assert.equal(r.recipe.ingredients.length, 2); assert.deepEqual(r.recipe.steps, ['Mix.', 'Bake.']);
  assert.equal(basicSort({ text: 'This resort hotel has a spa' }).list, 'hotels');
});

test('normalize survives junk', () => {
  for (const v of [null, 3, [], { places: 'x', details: [null], recipe: 1, list: '__proto__' }]) assert.equal(normalize(v).list, 'other');
  assert.equal(normalize({ places: [{ name: 'A', lat: 999, lng: 1 }] }).places[0].lat, null);
  assert.equal(findUrl('look https://a.com/x?y=1). wow'), 'https://a.com/x?y=1');
  assert.equal(findUrl('javascript:alert(1)'), '');
});

test('private addresses are refused', async () => {
  for (const ip of ['127.0.0.1', '10.1.1.1', '169.254.169.254', '192.168.0.1', '100.64.0.1', '::1', '::ffff:127.0.0.1', 'fd00::1', 'fe80::1', '64:ff9b::a00:1', '2002:7f00:1::']) assert.equal(isPublicAddress(ip), false, ip);
  for (const ip of ['8.8.8.8', '2606:4700::1111']) assert.equal(isPublicAddress(ip), true, ip);
  for (const u of ['http://127.0.0.1/', 'http://2130706433/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://localhost/', 'http://8.8.8.8:22/', 'file:///etc/passwd', 'http://u:p@8.8.8.8/']) await assert.rejects(safeGet(u), /not allowed/, u);
});

test('page details and recipe data', () => {
  const m = parsePage(`<title>T</title><meta property="og:title" content="Tom&#39;s &amp; soup"><meta content="/i.jpg" property="og:image">
    <script type="application/ld+json">{"@graph":[{"@type":["Recipe"],"name":"Soup","totalTime":"PT1H5M","recipeYield":["4 bowls"],"recipeIngredient":["2 cups stock"],"recipeInstructions":[{"@type":"HowToSection","itemListElement":[{"text":"Boil."}]}]}]}</script>`, 'https://a.com/p');
  assert.equal(m.title, "Tom's & soup"); assert.equal(m.image, 'https://a.com/i.jpg');
  assert.deepEqual([m.recipe.minutes, m.recipe.servings, m.recipe.steps[0], m.recipe.ingredients[0].qty], [65, 4, 'Boil.', 2]);
});

test('redirects, size cap and login walls', async (t) => {
  const base = await listen(t, http.createServer((q, s) => {
    if (q.url === '/go') return s.writeHead(302, { location: '/page' }).end();
    if (q.url === '/loop') return s.writeHead(302, { location: '/loop' }).end();
    s.writeHead(200, { 'content-type': 'text/html' });
    s.end(q.url === '/big' ? 'x'.repeat(50000) : q.url === '/wall' ? '<title>Instagram</title>' : '<title>Hello</title>');
  }));
  const o = { allowPrivate: true };
  assert.equal((await readPage(`${base}/go`, o)).title, 'Hello');
  assert.equal(await readPage(`${base}/wall`, o), null);
  await assert.rejects(safeGet(`${base}/loop`, o), /redirects/);
  assert.equal((await safeGet(`${base}/big`, { ...o, maxBytes: 1000 })).cut, true);
});

test('positions: exact when found, estimate kept when not', async () => {
  const places = [{ name: 'Found', lat: 1, lng: 1 }, { name: 'Lost', lat: 2, lng: 2 }];
  const out = await pinPlaces(places, async (u) => ({ ok: true, json: async () => (u.includes('Found') ? [{ lat: '5', lon: '6' }] : []) }));
  assert.deepEqual(out[0], { name: 'Found', lat: 5, lng: 6, exact: true }); assert.equal(out[1], places[1]);
});

test('Claude request and refusals', async () => {
  let sent; const make = (stop_reason) => ({ beta: { messages: { create: async (b) => { sent = b; return { stop_reason, content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(answer) }] }; } } } });
  assert.equal((await askClaude({ text: 'hi', image: { type: 'image/png', data: 'AA==' } }, { client: make('end_turn') })).title, 'Hotel X');
  assert.equal(sent.messages[0].content[0].type, 'image');
  await assert.rejects(askClaude({ text: 'hi' }, { client: make('refusal') }), /refusal/);
});

test('the server', async (t) => {
  t.mock.method(console, 'error', () => {});
  let ai = async () => answer;
  const base = await listen(t, createServer({ HOURLY_LIMIT_PER_IP: '5', DATA_DIR: ':memory:' }, { readPage: async () => null, readImage: async () => null, pinPlaces: async (p) => p, askClaude: (...a) => ai(...a) }));
  const ok = await (await post(base, { text: 'lovely hotel' })).json();
  assert.equal(ok.ai, true); assert.equal(ok.card.places[0].city, 'Paris');
  assert.equal((await (await post(base, { url: 'https://instagram.com/p/x' })).json()).status, 'need_text');
  ai = async () => { throw new Error('down'); };
  const plainSort = await (await post(base, { text: 'lovely hotel with spa' })).json();
  assert.equal(plainSort.ai, false); assert.equal(plainSort.card.list, 'hotels');
  assert.equal((await post(base, {})).status, 400);
  await post(base, { text: 'x' });
  assert.equal((await post(base, { text: 'x' })).status, 429);
  for (const p of ['/..%2fserver.js', '/%2e%2e/package.json', '/.env', '/nope']) assert.equal((await fetch(base + p)).status, 404, p);
  assert.equal((await fetch(base)).status, 200);
});

test('sync codes and encryption', async () => {
  const code = newCode();
  assert.equal(readCode(code.toLowerCase().replaceAll('-', ' ')), code);
  assert.equal(readCode('short'), '');
  const box = await openBox(code), sealed = await seal(box, { items: ['secret noodles'] });
  assert.ok(!Buffer.from(sealed).toString('latin1').includes('secret'));
  assert.deepEqual(await unseal(box, sealed), { items: ['secret noodles'] });
  await assert.rejects(unseal(await openBox(newCode()), sealed));
});

test('merging edits, deletes and restores', () => {
  const it = (id, updatedAt, title = '') => ({ id, updatedAt, title });
  const both = (a, b) => { const x = merge(a, b), y = merge(b, a); assert.deepEqual(x.items.map((i) => i.id + i.title).sort(), y.items.map((i) => i.id + i.title).sort()); return x.items; };
  assert.equal(both({ items: [it('a', 1, 'old')], gone: {} }, { items: [it('a', 2, 'new'), it('b', 1)], gone: {} }).length, 2);
  assert.equal(both({ items: [it('a', 1, 'old')], gone: {} }, { items: [it('a', 2, 'new')], gone: {} })[0].title, 'new');
  assert.equal(both({ items: [it('a', 1)], gone: {} }, { items: [], gone: { a: 5 } }).length, 0);
  assert.equal(both({ items: [it('a', 6)], gone: {} }, { items: [], gone: { a: 5 } }).length, 1);
});

test('sync storage: versions, conflicts, size and deletion', async (t) => {
  const base = await listen(t, createServer({ DATA_DIR: ':memory:' }));
  const url = `${base}/api/sync/${'a'.repeat(64)}`;
  const put = (body, v) => fetch(url, { method: 'PUT', headers: { 'content-type': 'application/octet-stream', 'x-version': v }, body });
  assert.equal((await fetch(url)).status, 404);
  assert.equal((await (await put('one', '0')).json()).version, 1);
  assert.equal((await put('two', '0')).status, 409);
  assert.equal((await put('two', '1')).status, 200);
  assert.equal((await put('three', '1')).status, 409);
  const got = await fetch(url);
  assert.equal(got.headers.get('x-version'), '2'); assert.equal(await got.text(), 'two');
  assert.equal((await put('x', 'nope')).status, 400);
  assert.equal((await put(new Uint8Array(8.1e6), '2')).status, 413);
  assert.equal((await fetch(url, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(url)).status, 404);
  assert.equal((await fetch(`${base}/api/sync/short`)).status, 404);
  const small = openStore(':memory:', 10);
  assert.equal(small.put('a', Buffer.from('12345678'), 0), 1); assert.equal(small.put('b', Buffer.from('12345678'), 0), -1);
});

test('visitor address behind proxies', () => {
  const req = { headers: { 'x-forwarded-for': 'fake, 1.1.1.1, 2.2.2.2' }, socket: { remoteAddress: '9.9.9.9' } };
  assert.equal(clientIp(req, 0), '9.9.9.9'); assert.equal(clientIp(req, 1), '2.2.2.2'); assert.equal(clientIp(req, 2), '1.1.1.1');
  assert.equal(clientIp({ ...req, headers: { 'x-real-ip': '3.3.3.3' } }, 0, 'X-Real-IP'), '3.3.3.3');
  assert.equal(clientIp(req, 0, 'x-real-ip'), '9.9.9.9');
});

test('sync needs a real disk on Railway', () => {
  assert.equal(dataDir({ RAILWAY_PROJECT_ID: 'x', DATA_DIR: '/data' }), '');
  assert.equal(dataDir({ RAILWAY_PROJECT_ID: 'x', RAILWAY_VOLUME_MOUNT_PATH: '/data' }), '/data');
  assert.equal(dataDir({ SYNC: '0', DATA_DIR: '/data' }), ''); assert.equal(dataDir({ DATA_DIR: '/d' }), '/d');
});
