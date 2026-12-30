// Looks up exact positions with OpenStreetMap's Nominatim. Its usage policy
// allows one request a second, so calls queue up and answers are remembered.
const cache = new Map();
let queue = Promise.resolve();

async function lookup(q, get) {
  if (cache.has(q)) return cache.get(q);
  const run = queue.then(async () => {
    const started = Date.now();
    try {
      const r = await get(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`, {
        headers: { 'user-agent': 'Magpie-bookmarks/0.1' }, signal: AbortSignal.timeout(5000),
      });
      if (!r.ok) return null;
      const [hit] = await r.json();
      const found = hit ? { lat: +hit.lat, lng: +hit.lon } : false;
      if (cache.size > 2000) cache.clear();
      cache.set(q, found);
      return found;
    } catch { return null; } finally {
      await new Promise((ok) => setTimeout(ok, Math.max(0, 1050 - (Date.now() - started))));
    }
  });
  queue = run.catch(() => {});
  return run;
}

/** Adds exact positions where they can be found; keeps the estimate otherwise. */
export async function pinPlaces(places, get = fetch) {
  const deadline = Date.now() + 8000;
  const out = [];
  for (const p of places) {
    const hit = Date.now() < deadline ? await lookup([p.name, p.address || p.city, p.country].filter(Boolean).join(', '), get) : null;
    out.push(hit ? { ...p, ...hit, exact: true } : p);
  }
  return out;
}
