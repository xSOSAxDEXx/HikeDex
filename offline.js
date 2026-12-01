/* HikeDex — Step 6: offline maps.
   Downloads USGS map tiles (public domain, no use restrictions) for an area or a
   strip along a route, so the map works with no signal.
   - Tiles are stored in the browser's Cache Storage, one cache per area ("offline-<id>")
   - Area details (name, outline, progress) are stored in the on-phone database
   - The service worker (sw.js) serves saved tiles when you're offline           */
window.HD = window.HD || {};

HD.Offline = (() => {
  'use strict';

  const USGS = 'https://basemap.nationalmap.gov/arcgis/rest/services';
  const SOURCES = {
    usgsTopo: { name: 'USGS Topo', short: 'Topo', kb: 18,
      tmpl: `${USGS}/USGSTopo/MapServer/tile/{z}/{y}/{x}`,
      attribution: 'Map: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS The National Map</a>' },
    usgsSat: { name: 'USGS Satellite', short: 'Satellite', kb: 28,
      tmpl: `${USGS}/USGSImageryTopo/MapServer/tile/{z}/{y}/{x}`,
      attribution: 'Imagery &amp; topo: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS The National Map</a>' }
  };
  const Z_MIN = 8, Z_MAX = 16;                 // zoom 16 = trail and contour level
  const WARN_MB = 300, MAX_MB = 1024;
  const ROUTE_BUFFER_M = 400;                  // ¼ mile each side of a route (≈ ½ mile wide strip)
  const PARALLEL = 4;                          // tiles downloaded at the same time

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const urlFor = (src, z, x, y) => SOURCES[src].tmpl.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  const mb = (bytes) => bytes / 1048576;
  const fmtMB = (m) => m < 1 ? `${Math.max(0.1, m).toFixed(1)} MB` : m < 1000 ? `${Math.round(m)} MB` : `${(m / 1024).toFixed(2)} GB`;

  // ---------- Tile math (Web Mercator "slippy map" grid) ----------
  const lon2x = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
  const lat2y = (lat, z) => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z); };
  const clampT = (v, z) => Math.min(2 ** z - 1, Math.max(0, v));

  function rectRange(b, z) {
    return { x0: clampT(lon2x(b.w, z), z), x1: clampT(lon2x(b.e, z), z), y0: clampT(lat2y(b.n, z), z), y1: clampT(lat2y(b.s, z), z) };
  }
  function countRect(b) {
    let n = 0;
    for (let z = Z_MIN; z <= Z_MAX; z++) { const r = rectRange(b, z); n += (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1); }
    return n;
  }
  /** Tile keys "z/x/y" for a strip around a route */
  function routeKeys(points) {
    const keys = new Set();
    let last = null;
    const pad = (lat) => ({ dLat: ROUTE_BUFFER_M / 111132, dLng: ROUTE_BUFFER_M / (111320 * Math.cos(lat * Math.PI / 180)) });
    const sample = points.filter((p, i) => {
      if (i === 0 || i === points.length - 1 || !last || HD.Stats.haversine(last, p) > ROUTE_BUFFER_M / 2) { last = p; return true; }
      return false;
    });
    for (const p of sample) {
      const { dLat, dLng } = pad(p.lat);
      const b = { s: p.lat - dLat, n: p.lat + dLat, w: p.lng - dLng, e: p.lng + dLng };
      for (let z = Z_MIN; z <= Z_MAX; z++) {
        const r = rectRange(b, z);
        for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) keys.add(`${z}/${x}/${y}`);
      }
    }
    return [...keys];
  }
  function areaKeys(a) {
    if (a.keys) return a.keys;
    const out = [];
    for (let z = Z_MIN; z <= Z_MAX; z++) {
      const r = rectRange(a.bounds, z);
      for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) out.push(`${z}/${x}/${y}`);
    }
    return out;
  }
  const areaUrls = (a) => {
    const keys = areaKeys(a), urls = [];
    for (const src of a.layers) for (const k of keys) { const [z, x, y] = k.split('/'); urls.push(urlFor(src, z, x, y)); }
    return urls;
  };
  const estimateMB = (tilesPerLayer, layers) => layers.reduce((s, l) => s + tilesPerLayer * SOURCES[l].kb / 1024, 0);

  // ---------- State ----------
  let opts = {};               // { map, layersControl, toast, setBaseLayer, getBaseLayer }
  let outlineLayer = null, previewRect = null;
  let job = null;              // the download in progress
  let pending = null;          // what the download sheet is about to save
  const toast = (m, ms) => (opts.toast || console.log)(m, ms);

  // ================= DOWNLOAD SHEET =================
  function openAreaSheet() {
    const b = opts.map.getBounds();
    // shrink the screen area slightly so the outline is visible inside it
    const latPad = (b.getNorth() - b.getSouth()) * 0.04, lngPad = (b.getEast() - b.getWest()) * 0.04;
    const bounds = { s: b.getSouth() + latPad, n: b.getNorth() - latPad, w: b.getWest() + lngPad, e: b.getEast() - lngPad };
    pending = { kind: 'view', bounds, tiles: countRect(bounds) };
    previewRect = L.rectangle([[bounds.s, bounds.w], [bounds.n, bounds.e]], { color: '#2b7cff', weight: 2, dashArray: '6 6', fill: true, fillOpacity: 0.06, interactive: false }).addTo(opts.map);
    const d = new Date();
    showSheet(`Area – ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`, 'Saves the outlined area (what’s on your screen).');
  }

  function openRouteSheet(name, points) {
    if (!points || points.length < 2) { toast('This hike has no route to download around'); return; }
    const lats = points.map((p) => p.lat), lngs = points.map((p) => p.lng);
    const bounds = { s: Math.min(...lats), n: Math.max(...lats), w: Math.min(...lngs), e: Math.max(...lngs) };
    const keys = routeKeys(points);
    pending = { kind: 'route', bounds, keys, tiles: keys.length };
    showSheet(name, 'Saves a strip about ½ mile wide along this route.');
  }

  function showSheet(name, note) {
    $('dlName').value = name;
    $('dlNote').textContent = note;
    $('dlTopo').checked = true; $('dlSat').checked = false;
    updateEstimate();
    $('dlSheet').classList.remove('hidden');
  }
  function closeSheet() {
    $('dlSheet').classList.add('hidden');
    if (previewRect) { previewRect.remove(); previewRect = null; }
    pending = null;
  }
  const chosenLayers = () => [['usgsTopo', $('dlTopo')], ['usgsSat', $('dlSat')]].filter(([, el]) => el.checked).map(([k]) => k);

  function updateEstimate() {
    if (!pending) return;
    const layers = chosenLayers();
    const est = estimateMB(pending.tiles, layers);
    const tiles = pending.tiles * layers.length;
    let msg = `${tiles.toLocaleString()} map tiles · about ${fmtMB(est)}`;
    let ok = layers.length > 0 && tiles > 0;
    $('dlEst').classList.remove('warn', 'bad');
    if (!layers.length) msg = 'Pick at least one map.';
    else if (est > MAX_MB) { msg += ' — too big. Zoom in to a smaller area.'; ok = false; $('dlEst').classList.add('bad'); }
    else if (est > WARN_MB) { msg += ' — large download; use Wi-Fi.'; $('dlEst').classList.add('warn'); }
    $('dlEst').textContent = msg;
    $('dlGo').disabled = !ok;
  }

  async function startFromSheet() {
    if (!pending) return;
    if (job) { toast('Another download is running. Wait for it or cancel it first.'); return; }
    if (!navigator.onLine) { toast('Downloading needs internet. Try again on Wi-Fi or with signal.'); return; }
    const layers = chosenLayers();
    const now = Date.now();
    const area = {
      id: 'a' + now, name: $('dlName').value.trim() || 'Offline area', kind: pending.kind,
      bounds: pending.bounds, layers, zMin: Z_MIN, zMax: Z_MAX,
      total: pending.tiles * layers.length, done: 0, failed: 0, bytes: 0,
      status: 'queued', createdAt: now, updatedAt: now
    };
    if (pending.keys) area.keys = pending.keys;
    closeSheet();
    await HD.db.putArea(area);
    refreshOutlines();
    run(area);
  }

  // ================= DOWNLOAD ENGINE =================
  async function canSaveFrom(url) {
    try {
      const r = await fetch(url, { mode: 'cors', credentials: 'omit' });
      return r.ok;
    } catch { return false; }
  }

  async function run(area, { refresh = false } = {}) {
    if (job) return;
    const urls = areaUrls(area);
    job = { area, stop: false, refresh };
    area.status = 'downloading'; area.total = urls.length; area.failed = 0;
    if (refresh) { area.done = 0; area.bytes = 0; }
    await HD.db.putArea(area);
    showPill();

    // Check once that the map server lets web apps save its tiles
    if (!(await canSaveFrom(urls[0]))) {
      area.status = 'error'; area.error = 'The map server refused the download (or there is no signal).';
      await HD.db.putArea(area); job = null; hidePill(); refreshList();
      toast('Download failed: the USGS map server could not be reached or does not allow saving. Check signal and try again.', 7000);
      return;
    }

    let wake = null;
    try { if ('wakeLock' in navigator) wake = await navigator.wakeLock.request('screen'); } catch { /* fine */ }

    const cache = await caches.open('offline-' + area.id);
    let next = 0, done = 0, failed = 0, bytes = refresh ? 0 : (area.bytes || 0), lastSave = Date.now(), inARow = 0;

    async function getOne(u) {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const r = await fetch(u, { mode: 'cors', credentials: 'omit', cache: refresh ? 'reload' : 'default' });
          if (r.ok) return r;
          if (r.status === 404) return null;           // no map tile exists here (e.g. far outside the US)
        } catch { /* network hiccup: retry */ }
        await new Promise((res) => setTimeout(res, 800 * (attempt + 1)));
      }
      throw new Error('failed');
    }

    async function worker() {
      while (!job.stop && next < urls.length) {
        const u = urls[next++];
        if (!refresh && await cache.match(u)) { done++; continue; }   // saved earlier (resuming)
        try {
          const r = await getOne(u);
          if (r) {
            const blob = await r.clone().blob();
            await cache.put(u, r);
            bytes += blob.size;
          }
          done++; inARow = 0;
        } catch {
          failed++; inARow++;
          if (inARow >= 12 && !job.stop) { job.stop = true; job.lostSignal = true; }   // signal probably dropped
        }
        if (Date.now() - lastSave > 1500) {
          lastSave = Date.now();
          area.done = done; area.failed = failed; area.bytes = bytes; area.updatedAt = Date.now();
          HD.db.putArea(area);
        }
        updatePill(done, failed, urls.length);
      }
    }
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    if (wake) wake.release().catch(() => {});

    area.done = done; area.failed = failed; area.bytes = bytes; area.updatedAt = Date.now();
    if (job.stop) area.status = job.cancel ? 'cancelled' : 'paused';
    else area.status = failed ? 'partial' : 'complete';
    delete area.error;
    const cancelled = job.cancel, lostSignal = job.lostSignal;
    if (lostSignal) area.status = 'paused';
    job = null;
    hidePill();
    if (cancelled) {
      await caches.delete('offline-' + area.id);
      await HD.db.deleteArea(area.id);
      toast('Download cancelled');
    } else {
      await HD.db.putArea(area);
      if (area.status === 'complete') toast(`“${area.name}” saved for offline use (${fmtMB(mb(area.bytes))})`, 5000);
      else if (area.status === 'partial') toast(`“${area.name}”: ${failed} tiles failed. Open Offline maps and tap Resume to retry.`, 6000);
      else if (lostSignal) toast('Download paused: lost connection. Resume it from Offline maps when you have signal.', 6000);
      else toast('Download paused. Resume it from Offline maps.');
    }
    refreshOutlines(); refreshList();
  }

  // ---------- Progress pill ----------
  function showPill() {
    $('dlPillName').textContent = job.area.name;
    updatePill(0, 0, job.area.total);
    $('dlPill').classList.remove('hidden');
  }
  function updatePill(done, failed, total) {
    const pct = total ? Math.floor(done / total * 100) : 0;
    $('dlPillPct').textContent = `${pct}%${failed ? ` · ${failed} failed` : ''}`;
    $('dlPillBar').style.width = pct + '%';
  }
  const hidePill = () => $('dlPill').classList.add('hidden');

  // ================= OFFLINE MAPS SCREEN =================
  async function storageLine() {
    if (!navigator.storage || !navigator.storage.estimate) return '';
    const e = await navigator.storage.estimate();
    return `HikeDex is using ${fmtMB(mb(e.usage || 0))} of phone storage (about ${fmtMB(mb((e.quota || 0) - (e.usage || 0)))} available to it).`;
  }

  async function refreshList() {
    if ($('offlineView').classList.contains('hidden')) return;
    const areas = (await HD.db.allAreas()).sort((a, b) => b.createdAt - a.createdAt);
    $('offStorage').textContent = await storageLine();
    if (!areas.length) {
      $('areaList').innerHTML = `<li class="empty">No offline maps yet.<br>On the map, zoom to where you'll hike and tap the download button, or open a hike or route and tap “Download map around this route”.</li>`;
      return;
    }
    const statusText = (a) => ({
      complete: '✓ Ready offline', partial: `${a.failed} tiles missing`, paused: 'Paused',
      downloading: job && job.area.id === a.id ? 'Downloading…' : 'Interrupted', queued: 'Interrupted',
      error: 'Failed: ' + (a.error || 'unknown error'), cancelled: 'Cancelled'
    }[a.status] || a.status);
    $('areaList').innerHTML = areas.map((a) => {
      const resumable = ['partial', 'paused', 'downloading', 'queued', 'error'].includes(a.status) && !(job && job.area.id === a.id);
      return `<li class="area-row" data-id="${esc(a.id)}">
        <div class="hr-name">${HD.I(a.kind === 'route' ? 'route' : 'map')} ${esc(a.name)}</div>
        <div class="hr-date">${a.layers.map((l) => SOURCES[l].short).join(' + ')} · ${fmtMB(mb(a.bytes || 0))} · ${new Date(a.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</div>
        <div class="hr-stats">${statusText(a)}${a.status !== 'complete' && a.total ? ` · ${Math.floor((a.done || 0) / a.total * 100)}%` : ''}</div>
        <div class="area-actions">
          <button class="btn small" data-act="show">Show</button>
          ${resumable ? '<button class="btn small primary" data-act="resume">Resume</button>' : ''}
          ${a.status === 'complete' || a.status === 'partial' ? '<button class="btn small" data-act="update">Update</button>' : ''}
          <button class="btn small danger-text" data-act="delete">Delete</button>
        </div></li>`;
    }).join('');
  }

  async function showList() { $('offlineView').classList.remove('hidden'); await refreshList(); }
  const hideList = () => $('offlineView').classList.add('hidden');

  let delArmed = null;
  async function areaAction(id, act, btn) {
    const a = await HD.db.getArea(id);
    if (!a) return;
    if (act === 'show') {
      history.back();
      setTimeout(() => opts.map.fitBounds([[a.bounds.s, a.bounds.w], [a.bounds.n, a.bounds.e]], { padding: [20, 20] }), 80);
    } else if (act === 'resume') {
      if (job) { toast('Another download is running'); return; }
      if (!navigator.onLine) { toast('Needs internet'); return; }
      run(a); refreshList();
    } else if (act === 'update') {
      if (job) { toast('Another download is running'); return; }
      if (!navigator.onLine) { toast('Needs internet'); return; }
      run(a, { refresh: true }); refreshList();
    } else if (act === 'delete') {
      if (delArmed !== id) { delArmed = id; btn.textContent = 'Tap again'; setTimeout(() => { if (delArmed === id) { delArmed = null; refreshList(); } }, 3000); return; }
      delArmed = null;
      if (job && job.area.id === id) { job.stop = true; job.cancel = true; return; }   // the engine cleans up
      await caches.delete('offline-' + id);
      await HD.db.deleteArea(id);
      toast(`Deleted “${a.name}”`);
      refreshOutlines(); refreshList();
    }
  }

  // ================= MAP OUTLINES + AUTO-SWITCH =================
  async function refreshOutlines() {
    if (!outlineLayer) return;
    outlineLayer.clearLayers();
    for (const a of await HD.db.allAreas()) {
      if (a.status === 'cancelled') continue;
      L.rectangle([[a.bounds.s, a.bounds.w], [a.bounds.n, a.bounds.e]], {
        color: '#2b7cff', weight: 1.5, dashArray: '5 5', fill: false, interactive: false
      }).addTo(outlineLayer);
    }
  }

  /** With no signal, switch to a downloaded map if we're inside a saved area. */
  async function autoSwitch() {
    if (navigator.onLine) return;
    const c = opts.map.getCenter();
    const areas = (await HD.db.allAreas()).filter((a) => ['complete', 'partial'].includes(a.status) &&
      c.lat >= a.bounds.s && c.lat <= a.bounds.n && c.lng >= a.bounds.w && c.lng <= a.bounds.e);
    if (!areas.length) return;
    const current = opts.getBaseLayer();
    if (areas.some((a) => a.layers.some((l) => SOURCES[l].name === current))) return;
    const name = SOURCES[areas[0].layers[0]].name;
    opts.setBaseLayer(name);
    toast(`No signal: switched to your saved ${name} map`, 4000);
  }

  // ================= WIRING =================
  function init(o) {
    opts = o;
    outlineLayer = L.layerGroup().addTo(o.map);
    o.layersControl.addOverlay(outlineLayer, 'Offline areas');
    refreshOutlines();

    $('dlBtn').addEventListener('click', openAreaSheet);
    $('dlCancel').addEventListener('click', closeSheet);
    $('dlGo').addEventListener('click', startFromSheet);
    $('dlTopo').addEventListener('change', updateEstimate);
    $('dlSat').addEventListener('change', updateEstimate);
    $('dlManage').addEventListener('click', () => { closeSheet(); location.hash = '#/offline'; });
    $('dlPillStop').addEventListener('click', () => { if (job) job.stop = true; });
    $('dlPillOpen').addEventListener('click', () => { location.hash = '#/offline'; });
    $('offlineBack').addEventListener('click', () => history.back());
    $('areaList').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-act]');
      if (b) areaAction(b.closest('.area-row').dataset.id, b.dataset.act, b);
    });
    window.addEventListener('offline', autoSwitch);
    autoSwitch();
  }

  return { SOURCES, init, openRouteSheet, showList, hideList, autoSwitch,
           _test: { countRect, routeKeys, lon2x, lat2y } };
})();
