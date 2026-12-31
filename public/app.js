import { LISTS, SCHEMA, SYSTEM, basicSort, buildPrompt, findUrl, normalize } from './shared.js';
import { ICONS, art } from './art.js';
import { SAMPLES } from './samples.js';
import * as cloud from './sync.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const PLACE_LISTS = ['restaurants', 'hotels', 'places'];
const listOf = (id) => LISTS.find((l) => l.id === id) || LISTS.at(-1);

/* ---------- Saved data, kept in this browser ---------- */

const KEY = 'magpie.v1', DRAFT = 'magpie.draft';
const mem = {};
const read = (k) => { try { return localStorage.getItem(k); } catch { return mem[k] ?? null; } };
const write = (k, v) => { mem[k] = v; try { localStorage.setItem(k, v); return true; } catch { return false; } };
const newId = () => 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function toItem(raw, extra = {}) {
  return {
    ...normalize(raw), id: /^i[a-z0-9]{4,40}$/.test(raw.id) ? raw.id : newId(),
    url: findUrl(raw.url), savedAt: +raw.savedAt || Date.now(), updatedAt: +raw.updatedAt || +raw.savedAt || Date.now(), sample: raw.sample === true,
    image: /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(raw.image || '') ? raw.image : '',
    note: String(raw.note || '').slice(0, 2000), servings: Math.min(100, Math.max(0, +raw.servings || 0)),
    checked: Array.isArray(raw.checked) ? raw.checked.filter(Number.isInteger) : [], ...extra,
  };
}
/** Checks a whole collection, wherever it came from. `gone` remembers what was deleted and when. */
function tidy(d) {
  const gone = {};
  for (const [id, t] of Object.entries(d?.gone || {})) if (/^i[a-z0-9]{4,40}$/.test(id) && +t > 0) gone[id] = +t;
  return { items: (Array.isArray(d?.items) ? d.items : []).filter((i) => i && typeof i === 'object').map((i) => toItem(i)), gone };
}
let gone = {};
function load() {
  try { const d = JSON.parse(read(KEY)); if (Array.isArray(d?.items)) { const t = tidy(d); gone = t.gone; return t.items; } } catch { /* start fresh */ }
  return SAMPLES.map((s, i) => toItem(s, { sample: true, savedAt: Date.now() - i * 6e4 }));
}
let items = load();
function store(local = true) {
  if (local) syncSoon();
  if (!write(KEY, JSON.stringify({ items, gone }))) toast('This browser is out of storage space, so the last change won’t survive a reload.');
}

/* ---------- Drawing ---------- */

const cover = (it) => `<span class="cover">${it.image ? `<img src="${esc(it.image)}" alt="">` : art(it)}</span>`;
const where = (p) => [p?.city, p?.country].filter(Boolean).join(', ');
const sub = (it) => it.creator || where(it.places[0]) || (it.recipe?.minutes ? `${it.recipe.minutes} min` : it.summary);
const row = (it) => `<li><button class="item${it.id === fresh ? ' new' : ''}" data-open="${it.id}">${cover(it)}<span><b>${esc(it.title)}</b><small>${esc(sub(it))}</small></span></button></li>`;
let fresh = '', query = '', only = '', expanded = new Set();

const haystack = (it) => [it.title, it.creator, it.summary, it.note, it.tip, listOf(it.list).name, ...it.places.flatMap((p) => [p.name, p.kind, p.city, p.country]),
  ...it.details.flatMap((d) => [d.name, d.value]), ...(it.recipe?.ingredients.map((i) => i.name) || [])].join(' ').toLowerCase();

function render() {
  const sorted = [...items].sort((a, b) => b.savedAt - a.savedAt);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = sorted.filter((it) => { const h = haystack(it); return words.every((w) => h.includes(w)); });
  const groups = LISTS.map((l) => ({ ...l, its: shown.filter((i) => i.list === l.id) })).filter((g) => g.its.length);

  $('notice').innerHTML = items.some((i) => i.sample) ? '<p>These first saves are samples.<button class="link" data-do="clear-samples">Remove samples</button></p>' : '';
  $('recent').innerHTML = !query && items.length ? `<h2>Recently saved</h2><div class="recent">${sorted.slice(0, 8).map((it) => `<button data-open="${it.id}">${cover(it)}${esc(it.title)}</button>`).join('')}</div>` : '';
  $('groups').innerHTML = groups.length ? `<div class="lists-head"><h2>${groups.length} ${groups.length === 1 ? 'list' : 'lists'}</h2></div>` + groups.map((g) => {
    const all = query || expanded.has(g.id) || g.its.length <= 4;
    return `<section class="list" style="--c:${g.color}"><h3><span class="badge">${ICONS[g.id]}</span>${g.name}<span class="count">${g.its.length}</span></h3>
      <ul>${(all ? g.its : g.its.slice(0, 3)).map(row).join('')}</ul>${all ? '' : `<button class="link" data-more="${g.id}">Show all ${g.its.length}</button>`}</section>`;
  }).join('') : query ? `<div class="empty"><h2>No matches</h2><p>Nothing saved mentions “${esc(query)}”. Try an ingredient, a city or a list name.</p></div>`
    : '<div class="empty"><h2>Nothing saved yet</h2><p>Paste a link, a caption or a screenshot above. Your lists build themselves from there.</p></div>';
  $('foot').innerHTML = `<p>${syncCode ? `Synced between your devices. ${esc(syncNote)}` : `Your saves stay in this browser. ${preview ? 'Clearing site data removes them.' : canSync ? 'Turn on sync to see them on your other devices.' : 'Back them up to move them or keep them safe.'}`}</p>${canSync || syncCode ? '<button class="link" data-do="sync">Sync devices</button>' : ''}${preview ? '' : '<button class="link" data-do="backup">Back up</button><label class="link" style="cursor:pointer;display:inline-flex;align-items:center">Restore a backup<input type="file" id="restore" accept="application/json,.json" class="sr"></label>'}`;
  renderMap();
}

/* ---------- Map ---------- */

let map, pins, tilesOk = false;
const spots = () => items.flatMap((it) => it.places.map((p) => ({ it, p }))).filter((s) => s.p.lat !== null);
function startMap() {
  if (map || !window.L) return;
  map = L.map('canvas', { zoomSnap: 0.5, worldCopyJump: true, minZoom: 1 }).setView([30, 10], 1.5);
  map.createPane('land').style.zIndex = 150; // under the street map, so it shows only until that loads
  fetch('world.json').then((r) => r.json()).then((geo) => {
    const dark = matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.dataset.theme !== 'light' || document.documentElement.dataset.theme === 'dark';
    L.geoJSON(geo, { pane: 'land', interactive: false, style: (f) => (f.properties.k === 'land' ? { fillColor: dark ? '#2c3570' : '#fff', fillOpacity: 1, weight: 0 } : { color: dark ? '#4a559b' : '#a9b3e6', weight: 1, fill: false }) }).addTo(map);
    if (!tilesOk) map.attributionControl.addAttribution('Natural Earth');
  }).catch(() => {});
  if (!preview) {
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    tiles.on('tileload', () => { if (!tilesOk) { tilesOk = true; map.attributionControl.removeAttribution('Natural Earth'); fit(); } });
  }
  pins = L.layerGroup().addTo(map);
  new ResizeObserver(() => { const s = map.getSize(); map.invalidateSize(); if (!s.x) fit(); }).observe($('canvas'));
}
function fit() {
  const pts = spots().filter((s) => !only || s.it.list === only).map((s) => [s.p.lat, s.p.lng]);
  if (map && pts.length && $('canvas').clientWidth) map.fitBounds(pts, { padding: [40, 40], maxZoom: tilesOk ? 14 : 6, animate: false });
}
function renderMap() {
  const all = spots(), kinds = LISTS.filter((l) => all.some((s) => s.it.list === l.id));
  if (only && !kinds.some((k) => k.id === only)) only = '';
  const shown = all.filter((s) => !only || s.it.list === only);
  $('chips').innerHTML = [{ id: '', name: 'All places' }, ...kinds].map((k) => `<button data-only="${k.id}" aria-pressed="${k.id === only}">${k.name} ${k.id ? all.filter((s) => s.it.list === k.id).length : all.length}</button>`).join('');
  $('place-strip').innerHTML = shown.map(({ it, p }) => `<button data-open="${it.id}">${cover(it)}<span><b>${esc(p.name)}</b><small>${esc([p.kind, p.city].filter(Boolean).join(' in '))}</small></span></button>`).join('')
    || '<p>Save a post about a café, hotel or sight and it gets pinned here.</p>';
  startMap();
  if (!map) { $('canvas').className = 'map-off'; $('canvas').textContent = 'The map couldn’t load. Check your connection and reload.'; return; }
  pins.clearLayers();
  for (const { it, p } of shown) {
    L.marker([p.lat, p.lng], { title: p.name, alt: p.name, icon: L.divIcon({ className: '', iconSize: [36, 36], html: `<div class="pin" style="--c:${listOf(it.list).color};width:36px;height:36px">${ICONS[it.list]}</div>` }) })
      .on('click', () => openItem(it.id)).addTo(pins);
  }
}

/* ---------- One saved item ---------- */

const FRAC = [[0, ''], [0.125, '⅛'], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾'], [1, '']];
function qtyText(q, unit) {
  if (!q) return unit;
  if (q >= 20 || /^(g|ml|grams?)$/i.test(unit)) return `${Math.round(q * (q < 10 ? 10 : 1)) / (q < 10 ? 10 : 1)} ${unit}`;
  const whole = Math.floor(q), rest = q - whole;
  const f = FRAC.reduce((a, b) => (Math.abs(b[0] - rest) < Math.abs(a[0] - rest) ? b : a));
  if (Math.abs(f[0] - rest) > 0.045) return `${Math.round(q * 100) / 100} ${unit}`;
  const n = whole + (f[0] === 1 ? 1 : 0);
  return n || f[1] ? `${n || ''}${f[1]} ${unit}` : `${Math.round(q * 100) / 100} ${unit}`;
}
const mapsLink = (p) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([p.name, p.address || p.city, p.country].filter(Boolean).join(', '))}`;
const site = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'link'; } };

let openId = '';
function drawItem() {
  const it = items.find((i) => i.id === openId);
  if (!it) return $('detail').close();
  const r = it.recipe, serves = it.servings || r?.servings;
  const facts = r ? [r.minutes && `${r.minutes} min`, `Serves ${r.servings}`, r.difficulty].filter(Boolean).join(', ') : listOf(it.list).name;
  $('detail').innerHTML = `<button class="close" data-do="close" aria-label="Close">${X}</button>${cover(it)}
  <div class="sheet"><h2>${esc(it.title)}</h2><p class="facts">${esc(facts)}</p>
  ${it.creator || it.url ? `<div class="by"><span>${esc(it.creator)}</span>${it.url ? `<a class="quiet" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">Open on ${esc(site(it.url))}</a>` : ''}</div>` : ''}
  ${it.summary ? `<p style="margin-top:12px">${esc(it.summary)}</p>` : ''}${it.tip ? `<p class="tip">${esc(it.tip)}</p>` : ''}
  ${r ? `<div class="head"><h3>Ingredients</h3><div class="step"><button data-serve="-1" aria-label="Fewer servings">−</button><span aria-live="polite">${serves} ${serves === 1 ? 'serving' : 'servings'}</span><button data-serve="1" aria-label="More servings">+</button></div></div>
    <div>${r.ingredients.map((g, n) => `<label class="tick"><input type="checkbox" data-check="${n}" ${it.checked.includes(n) ? 'checked' : ''}><span>${esc(g.name)}</span><em>${esc(qtyText(g.qty * serves / r.servings, g.unit))}</em></label>`).join('')}</div>
    ${r.steps.length ? `<h3>Method</h3><ol class="method">${r.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : '<p class="tip">The post didn’t include the method. Open the original for the steps.</p>'}` : ''}
  ${it.places.length ? `<h3>${it.places.length === 1 ? 'Where it is' : `${it.places.length} places`}</h3><ul class="pairs">${it.places.map((p) => `<li><span>${esc(p.name)}<small>${esc([p.kind, p.address || where(p)].filter(Boolean).join(', '))}${p.lat === null ? '. Not on your map: no location found' : p.exact ? '' : '. Pin is approximate'}</small></span><a href="${esc(mapsLink(p))}" target="_blank" rel="noopener noreferrer">Directions</a></li>`).join('')}</ul>` : ''}
  ${it.details.length ? `<h3>${{ outfits: 'Pieces', music: 'Tracks' }[it.list] || 'Details'}</h3><ul class="pairs">${it.details.map((d) => `<li><span>${esc(d.name)}</span><em>${esc(d.value)}</em></li>`).join('')}</ul>` : ''}
  <div class="edit"><label>Title<input class="field" id="edit-title" maxlength="90" value="${esc(it.title)}"></label>
  <label>List<select class="field" id="edit-list">${LISTS.map((l) => `<option value="${l.id}" ${l.id === it.list ? 'selected' : ''}>${l.name}</option>`).join('')}</select></label>
  <label>Your note<textarea class="field" id="edit-note" rows="2" maxlength="2000">${esc(it.note)}</textarea></label>
  <button class="link danger" data-do="delete" style="margin-top:12px">Delete this save</button></div></div>`;
}
function openItem(id) {
  openId = id; drawItem();
  if (!$('detail').open) $('detail').showModal();
  $('detail').scrollTop = 0;
}
const change = (fn) => { const it = items.find((i) => i.id === openId); if (it) { fn(it); it.updatedAt = Date.now(); store(); } };

/* ---------- Saving something new ---------- */

let preview = false, sample = null, shot = null, scan = null;

async function shrink(source, max, quality = 0.82) {
  const bmp = await createImageBitmap(source);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}
const blobOf = (data) => { const [h, b] = data.split(','); return new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], { type: h.slice(5, h.indexOf(';')) }); };

async function useShot(file) {
  if (!file) return;
  try { shot = { big: await shrink(file, 1400), small: await shrink(file, 420, 0.72) }; fail(''); }
  catch { fail('That file isn’t an image this browser can read. Try a PNG or JPEG.'); }
  drawShot();
}
const drawShot = () => { $('shot-slot').innerHTML = shot ? `<div class="shot"><img src="${shot.small}" alt="Your screenshot"><button type="button" class="link" data-do="drop-shot">Remove</button></div>` : ''; };
const fail = (msg) => { $('save-error').textContent = msg; $('save-error').hidden = !msg; };

async function extract(input, signal) {
  if (preview) {
    if (!input.text && !input.image) return { status: 'need_text' };
    if (!sample) return { status: 'ok', ai: false, card: normalize(basicSort(input)) };
    const canSee = input.image && (await sample.limits()).images;
    if (input.image && !canSee && !input.text) return { status: 'need_text' };
    const opts = { signal, ...(canSee ? { images: [blobOf(input.image)] } : {}) };
    const raw = await sample.json(`${SYSTEM}\n\nAnswer with one JSON object that matches this JSON schema, and nothing else:\n${JSON.stringify(SCHEMA)}\n\n${buildPrompt({ ...input, hasImage: Boolean(canSee) })}`, opts);
    return raw?.enough ? { status: 'ok', ai: true, card: normalize(raw) } : { status: 'need_text' };
  }
  const r = await fetch('api/extract', {
    method: 'POST', signal, headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: input.url, text: input.text, image: input.image ? { type: 'image/jpeg', data: input.image.split(',')[1] } : null }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'server'), { code: j.error });
  return j;
}

const PROBLEMS = {
  slow_down: 'You’ve reached the saving limit for now. Try again in an hour.', rate_limited: 'Claude is busy with your other requests. Try again in a few minutes.',
  too_large: 'That screenshot is too big. Crop it and try again.', not_granted: 'Saving with AI needs your permission. Press Save it again and allow it.',
};

function scanBox(title, text, { pct, extra = '', busy = false } = {}) {
  const d = $('scan');
  d.className = busy ? 'busy' : '';
  const look = scan.card || { title: scan.input.url || scan.input.text, list: basicSort(scan.input).list };
  d.innerHTML = `${cover({ ...look, image: scan.thumb })}<div class="body"><h2>${esc(title)}</h2><p>${esc(text)}</p>${pct ? '<div class="meter"><i></i></div>' : ''}${extra}</div>`;
  if (pct) requestAnimationFrame(() => requestAnimationFrame(() => { const m = d.querySelector('.meter i'); if (m) m.style.width = pct + '%'; }));
  if (!d.open) d.showModal();
}

async function runSave(input) {
  const abort = new AbortController();
  scan = { input, abort, thumb: shot?.small || '' };
  const mine = scan;
  const stop = '<div class="row"><button class="quiet" data-do="cancel-scan">Cancel</button></div>';
  scanBox('Reading it', input.url && !preview ? `Looking at ${site(input.url)}` : 'Picking out the useful parts', { pct: 45, busy: true, extra: stop });
  const later = setTimeout(() => { const m = $('scan').querySelector('.meter i'), h = $('scan').querySelector('h2'); if (m && scan === mine) { m.style.width = '85%'; h.textContent = 'Finding the details'; } }, 2500);
  try {
    const res = await extract(input, abort.signal);
    if (scan !== mine) return;
    if (res.status !== 'ok') return askForMore();
    if (!scan.thumb && res.cover) scan.thumb = await shrink(blobOf(`data:${res.cover.type};base64,${res.cover.data}`), 420, 0.72).catch(() => '');
    if (scan !== mine) return;
    finish(res.card, res.ai);
  } catch (e) {
    if (scan !== mine || e?.name === 'AbortError' || e?.code === 'aborted') return;
    scan = null; $('scan').close();
    fail(PROBLEMS[e?.code] || 'Magpie couldn’t reach its server. Check your connection and press Save it again.');
  } finally { clearTimeout(later); }
}

function askForMore() {
  const u = scan.input.url;
  scanBox(u ? `${site(u)} didn’t show the post` : 'That’s not enough to go on', `${preview && u ? 'This preview can’t open links. ' : ''}Paste the caption, or close this and add a screenshot.`, {
    extra: `<label class="sr" for="more-text">Caption</label><textarea id="more-text" class="field" rows="4" placeholder="Paste the caption" style="margin-top:12px">${esc(scan.input.text)}</textarea>
      <div class="row"><button class="quiet" data-do="${u ? 'save-plain' : 'cancel-scan'}">${u ? 'Save link only' : 'Close'}</button><button class="go" data-do="retry">Read caption</button></div>`,
  });
}

function finish(card, ai) {
  const it = toItem({ ...card, url: scan.input.url, image: scan.thumb });
  scan.card = card;
  items.push(it);
  store();
  fresh = it.id; expanded.add(it.list); query = ''; $('search').value = '';
  shot = null; drawShot(); $('save-input').value = ''; write(DRAFT, '');
  render(); fit();
  const found = [...(it.recipe?.ingredients || []), ...it.places, ...it.details].slice(0, 8);
  scan.done = it.id;
  scanBox(it.title, `Saved in ${listOf(it.list).name}${ai ? '' : ', using basic sorting without AI'}.`, {
    extra: `<ul class="found">${found.map((f, i) => `<li style="--i:${i}">${esc(f.name)}</li>`).join('')}</ul><div class="row"><button class="quiet" data-do="cancel-scan">Done</button><button class="go" data-do="open-new">Open it</button></div>`,
  });
}

$('save-form').addEventListener('submit', (e) => {
  e.preventDefault(); fail('');
  const raw = $('save-input').value.trim(), url = findUrl(raw);
  const text = url ? raw.replace(/https?:\/\/[^\s<>"']+/i, '').trim() : raw;
  if (!raw && !shot) { $('save-input').focus(); return fail('Paste a link or caption, or add a screenshot first.'); }
  const same = url && !text && !shot && items.find((i) => i.url === url);
  if (same) { toast('You already saved this one.'); return openItem(same.id); }
  runSave({ url, text, image: shot?.big || '' });
});
$('save-input').addEventListener('input', (e) => { write(DRAFT, e.target.value); fail(''); });
$('save-input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !e.target.value.includes('\n')) { e.preventDefault(); $('save-form').requestSubmit(); } });
$('shot-input').addEventListener('change', (e) => { useShot(e.target.files[0]); e.target.value = ''; });
document.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/')); if (f && !document.querySelector('dialog[open]')) { e.preventDefault(); useShot(f); } });
document.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
document.addEventListener('drop', (e) => { const f = e.dataTransfer?.files[0]; if (f) { e.preventDefault(); useShot(f); } });

/* ---------- Everything else ---------- */

let toastTimer, undo = null;
function toast(msg, onUndo) {
  undo = onUndo || null;
  $('toast').innerHTML = `<span>${esc(msg)}</span>${undo ? '<button data-do="undo">Undo</button>' : ''}`;
  $('toast').className = 'on'; clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').className = ''; }, 7000);
}
/** Puts saves back, marked newer than their deletion so other devices restore them too. */
function bringBack(list) {
  for (const i of list) if (gone[i.id]) { i.updatedAt = Math.max(Date.now(), gone[i.id] + 1); delete gone[i.id]; }
  items.push(...list);
}
function remove(test, msg) {
  const out = items.filter(test);
  items = items.filter((i) => !test(i));
  for (const i of out) if (!i.sample) gone[i.id] = Date.now();
  store(); render(); fit();
  toast(msg, () => { bringBack(out); store(); render(); fit(); });
}

const actions = {
  close: () => $('detail').close(),
  'clear-samples': () => remove((i) => i.sample, 'Samples removed.'),
  delete: () => { const id = openId; $('detail').close(); remove((i) => i.id === id, 'Save deleted.'); },
  undo: () => { undo?.(); undo = null; $('toast').className = ''; },
  'drop-shot': () => { shot = null; drawShot(); },
  'cancel-scan': () => $('scan').close(),
  'open-new': () => { const id = scan.done; $('scan').close(); openItem(id); },
  retry: () => { const text = $('more-text').value.trim(); if (text) runSave({ ...scan.input, text }); else $('more-text').focus(); },
  'save-plain': () => finish(normalize({ list: 'other', title: `Link from ${site(scan.input.url)}`, summary: scan.input.text }), true),
  backup: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ items }, null, 1)], { type: 'application/json' }));
    a.download = 'magpie-backup.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (d.do) actions[d.do]?.();
  else if (d.open) openItem(d.open);
  else if (d.more) { expanded.add(d.more); render(); }
  else if (d.only !== undefined) { only = d.only; renderMap(); fit(); document.querySelector(`[data-only="${only}"]`)?.focus(); }
  else if (d.serve) { change((it) => { it.servings = Math.min(100, Math.max(1, (it.servings || it.recipe.servings) + +d.serve)); }); const y = $('detail').scrollTop; drawItem(); $('detail').scrollTop = y; document.querySelector(`[data-serve="${d.serve}"]`)?.focus({ preventScroll: true }); }
});
$('detail').addEventListener('change', (e) => {
  const t = e.target, n = t.dataset.check;
  if (n !== undefined) return change((it) => { it.checked = t.checked ? [...it.checked, +n] : it.checked.filter((x) => x !== +n); });
  if (t.id === 'edit-title') change((it) => { it.title = t.value.trim() || it.title; });
  if (t.id === 'edit-list') change((it) => { it.list = t.value; });
  if (t.id === 'edit-note') change((it) => { it.note = t.value; });
  const y = $('detail').scrollTop; drawItem(); $('detail').scrollTop = y; render();
});
for (const id of ['detail', 'scan', 'sync']) $(id).addEventListener('click', (e) => { if (e.target === $(id)) $(id).close(); });
$('scan').addEventListener('close', () => { scan?.abort.abort(); scan = null; fresh = ''; });
$('search').addEventListener('input', (e) => { query = e.target.value.trim(); render(); });
document.addEventListener('change', async (e) => {
  if (e.target.id !== 'restore' || !e.target.files[0]) return;
  try {
    const d = JSON.parse(await e.target.files[0].text());
    if (!Array.isArray(d?.items)) throw 0;
    const have = new Set(items.map((i) => i.id)), add = tidy(d).items.filter((i) => !have.has(i.id));
    bringBack(add); store(); render(); fit(); toast(`Restored ${add.length} ${add.length === 1 ? 'save' : 'saves'}.`);
  } catch { toast('That file isn’t a Magpie backup.'); }
});

/* ---------- Sync between devices ---------- */

const SYNC = 'magpie.sync';
let canSync = false, syncCode = '', syncNote = '', box = null, syncing = null, again = false, syncTimer;
const mine = () => ({ items: items.filter((i) => !i.sample), gone });
const SYNC_PROBLEMS = { too_large: 'There’s too much to sync. Delete a few saves with pictures.', slow_down: 'Syncing is paused for a while.', full: 'The server is full, so new changes aren’t syncing.' };

function syncSoon() { if (syncCode) { clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, 1500); } }
function syncNow() {
  if (!syncCode) return Promise.resolve();
  if (syncing) { again = true; return syncing; }
  syncing = (async () => {
    const code = syncCode;
    try {
      box ??= await cloud.openBox(code);
      for (let tries = 0; tries < 5; tries++) {
        const there = await cloud.pull(box, tidy);
        if (syncCode !== code) return;
        if (!there) { stopSync(); toast('Sync was turned off on another device. Your saves are still here.'); return; }
        const next = cloud.merge(mine(), there.data);
        if (!cloud.same(next, mine())) adopt(next);
        if (cloud.same(next, there.data) || await cloud.push(box, next, there.version)) break;
      }
      note('Up to date.');
    } catch (e) { note(SYNC_PROBLEMS[e?.code] || 'Can’t reach the server right now, so changes will sync later.'); }
  })().finally(() => { syncing = null; if (again) { again = false; syncSoon(); } });
  return syncing;
}
function adopt(next) {
  items = [...next.items, ...items.filter((i) => i.sample)]; gone = next.gone;
  store(false); render(); fit();
}
function note(text) { if (syncNote !== text) { syncNote = text; render(); if ($('sync').open) drawSync(); } }
function stopSync() { syncCode = ''; box = null; syncNote = ''; clearTimeout(syncTimer); write(SYNC, ''); render(); }

function drawSync(problem = '') {
  $('sync').innerHTML = `<button class="close" data-do="close-sync" aria-label="Close">${X}</button><div class="body">` + (syncCode ? `
    <h2>Sync is on</h2><p>On your other device, open Magpie, choose Sync devices and enter this code.</p>
    <p class="code" id="code">${syncCode}</p>
    <p>Treat it like a password: anyone who has it can see and change your saves. Keep a copy, because it can’t be recovered.</p>
    <p class="facts" role="status">${esc(problem || syncNote)}</p>
    <div class="row"><button class="quiet" data-do="stop-sync">Stop on this device</button><button class="go" data-do="copy-code">Copy code</button></div>
    <button class="link danger" data-do="wipe-sync">Delete the synced copy</button>` : `
    <h2>Sync devices</h2><p>See the same saves on your phone and computer. No account needed: you get a private code, and your saves are encrypted before they leave this browser.</p>
    <div class="row"><button class="go" data-do="start-sync">Turn on sync</button></div>
    <form id="join" class="edit"><label>Already have a code?<input class="field" id="join-code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD-EFGH-…"></label>
    <p class="error" role="alert">${esc(problem)}</p><div class="row"><button class="quiet" type="submit">Use this code</button></div></form>`) + '</div>';
}
async function join(code, fresh) {
  try {
    const b = await cloud.openBox(code);
    if (fresh) { if (!await cloud.push(b, mine(), 0)) throw 0; }
    else if (!await cloud.pull(b, tidy)) return drawSync('No synced saves were found for that code. Check it for typos.');
    box = b; syncCode = code; syncNote = '';
    if (!write(SYNC, code)) toast('This browser won’t remember the code, so keep a copy.');
    if (!fresh) items = items.filter((i) => !i.sample);
    drawSync(); render(); await syncNow();
  } catch (e) { drawSync(SYNC_PROBLEMS[e?.code] || 'Couldn’t reach the server. Check your connection and try again.'); }
}
Object.assign(actions, {
  sync: () => { drawSync(); $('sync').showModal(); },
  'close-sync': () => $('sync').close(),
  'start-sync': () => join(cloud.newCode(), true),
  'copy-code': async () => { try { await navigator.clipboard.writeText(syncCode); drawSync('Code copied.'); } catch { getSelection().selectAllChildren($('code')); drawSync('Copying was blocked. Select the code and copy it.'); } },
  'stop-sync': () => { stopSync(); $('sync').close(); toast('Stopped syncing here. Your saves are still in this browser.'); },
  'wipe-sync': async () => { try { await cloud.wipe(box ?? await cloud.openBox(syncCode)); stopSync(); $('sync').close(); toast('Synced copy deleted. Each device keeps its own saves.'); } catch { drawSync('Couldn’t reach the server, so nothing was deleted.'); } },
});
document.addEventListener('submit', (e) => {
  if (e.target.id !== 'join') return;
  e.preventDefault();
  const code = cloud.readCode($('join-code').value);
  if (code) join(code, false); else drawSync('A code has 32 letters and numbers. Check it and try again.');
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });
setInterval(() => { if (!document.hidden) syncNow(); }, 60000);

function route() {
  const v = location.hash === '#map' ? 'map' : 'lists';
  document.body.dataset.view = v;
  document.querySelectorAll('[data-tab]').forEach((a) => (a.dataset.tab === v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  if (map) { map.invalidateSize(); fit(); }
}
addEventListener('hashchange', route);

// Links shared to the installed app from a phone arrive in the address.
const q = new URLSearchParams(location.search);
const shared = [q.get('title'), q.get('text'), q.get('url')].filter(Boolean).join('\n').slice(0, 20000);
$('save-input').value = shared || read(DRAFT) || '';
if (shared) history.replaceState(null, '', location.pathname);

// On claude.ai there is no server: the page asks Claude directly instead.
preview = Boolean(window.claude?.use);
if (preview) window.claude.use('sample').then((s) => { sample = s; }).catch(() => {});
syncCode = preview ? '' : cloud.readCode(read(SYNC));
route(); render(); fit();
syncNow();
// Encryption needs a secure page (https, or localhost while developing).
if (!preview && window.crypto?.subtle) fetch('api/status').then((r) => r.json()).then((s) => { canSync = s.sync === true; render(); }).catch(() => {});
