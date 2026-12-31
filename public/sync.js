// Keeps saves in step between devices. A random code is the only secret: the
// address and the encryption key are both derived from it here in the browser,
// so the server stores something it cannot read and never sees the code.

const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LENGTH = 32;

export function newCode() {
  return showCode([...crypto.getRandomValues(new Uint8Array(LENGTH))].map((b) => ABC[b & 31]).join(''));
}
export const showCode = (code) => code.match(/.{1,4}/g).join('-');
/** Tidies a typed code; returns '' if it can't be one. */
export function readCode(text) {
  const c = String(text || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return c.length === LENGTH && [...c].every((x) => ABC.includes(x)) ? showCode(c) : '';
}

export async function openBox(code) {
  const enc = new TextEncoder();
  const root = await crypto.subtle.importKey('raw', enc.encode(code.replace(/-/g, '')), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const how = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('magpie-sync-v1'), info: enc.encode(info) });
  const id = [...new Uint8Array(await crypto.subtle.deriveBits(how('address'), root, 256))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const key = await crypto.subtle.deriveKey(how('contents'), root, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { id, key };
}
export async function seal(box, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, box.key, new TextEncoder().encode(JSON.stringify(data)));
  const out = new Uint8Array(12 + body.byteLength);
  out.set(iv); out.set(new Uint8Array(body), 12);
  return out;
}
export async function unseal(box, bytes) {
  const b = new Uint8Array(bytes);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, box.key, b.slice(12))));
}

/** Newest edit of each save wins; a save stays deleted unless edited or restored later. */
export function merge(a, b) {
  const gone = { ...a.gone };
  for (const [id, t] of Object.entries(b.gone)) gone[id] = Math.max(gone[id] || 0, t);
  const items = new Map();
  for (const it of [...a.items, ...b.items]) {
    const had = items.get(it.id);
    if (!had || it.updatedAt > had.updatedAt) items.set(it.id, it);
  }
  return { items: [...items.values()].filter((it) => !(gone[it.id] >= it.updatedAt)), gone };
}
const mark = (d) => JSON.stringify([d.items.map((i) => [i.id, i.updatedAt]).sort((x, y) => (x[0] < y[0] ? -1 : 1)), Object.entries(d.gone).sort()]);
export const same = (a, b) => mark(a) === mark(b);

const fail = (code) => Object.assign(new Error(code), { code });

/** What the server holds: { data, version }, or null if there is nothing under this code. */
export async function pull(box, clean) {
  const r = await fetch(`api/sync/${box.id}`, { cache: 'no-store' });
  if (r.status === 404) return null;
  if (!r.ok) throw fail(r.status === 429 ? 'slow_down' : 'server');
  return { data: clean(await unseal(box, await r.arrayBuffer())), version: +r.headers.get('x-version') };
}
/** Returns the new version, or 0 if another device saved first. */
export async function push(box, data, version) {
  const r = await fetch(`api/sync/${box.id}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream', 'x-version': String(version) }, body: await seal(box, data) });
  if (r.status === 409) return 0;
  if (!r.ok) throw fail({ 413: 'too_large', 429: 'slow_down', 507: 'full' }[r.status] || 'server');
  return (await r.json()).version;
}
export async function wipe(box) {
  const r = await fetch(`api/sync/${box.id}`, { method: 'DELETE' });
  if (!r.ok && r.status !== 404) throw fail('server');
}
