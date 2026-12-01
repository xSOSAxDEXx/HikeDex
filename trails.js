/* HikeDex — Phase 3.2: trail search and discovery (OpenStreetMap data, © OpenStreetMap contributors).
   - "Find trails here": named hiking trails, trailheads, peaks, viewpoints, water and shelters in the
     visible map area, from the Overpass API. Searches only when you tap, only for a zoomed-in area,
     and remembers the last results (Overpass asks regular apps to stay under ~100 queries/day).
   - Place search ("Mt Major", "Pawtuckaway") via Nominatim, only when you press Search.
   - Tap a result: highlight it; trails can be saved as a route or have their map downloaded;
     places can be saved, or opened in Weather.                                                        */
window.HD = window.HD || {};

HD.Trails = (() => {
  'use strict';

  const OVERPASS = 'https://overpass-api.de/api/interpreter';
  const MAX_AREA_KM2 = 400;                // about 20 × 20 km — zoom in further for bigger areas
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full */ } };
  const mi = (m) => (m / 1609.344).toFixed(1);

  const KINDS = {
    peak:      { icon: HD.I('mountain'), label: 'Peaks',      wpType: 'summit' },
    trailhead: { icon: HD.I('boot'), label: 'Trailheads', wpType: 'trailhead' },
    viewpoint: { icon: HD.I('binoculars'), label: 'Viewpoints', wpType: 'viewpoint' },
    water:     { icon: HD.I('drop'), label: 'Water',      wpType: 'water' },
    shelter:   { icon: HD.I('tent'), label: 'Shelters & huts', wpType: 'campsite' },
    parking:   { icon: HD.I('parking'), label: 'Trail parking', wpType: 'parking' }
  };

  let opts = {};               // { map, toast }
  let layer = null, hiLayer = null;
  let results = load('hd:trailResults', null);   // { at, bounds, trails:[], places:[] }
  const toast = (m, ms) => (opts.toast || console.log)(m, ms);

  // ---------- Overpass search ----------
  function bboxStr(b) { return `${b.s.toFixed(5)},${b.w.toFixed(5)},${b.n.toFixed(5)},${b.e.toFixed(5)}`; }
  function areaKm2(b) {
    const h = (b.n - b.s) * 111.13, w = (b.e - b.w) * 111.32 * Math.cos(((b.n + b.s) / 2) * Math.PI / 180);
    return h * w;
  }
  function kindOf(t) {
    if (t.natural === 'peak') return 'peak';
    if (t.highway === 'trailhead') return 'trailhead';
    if (t.tourism === 'viewpoint') return 'viewpoint';
    if (t.amenity === 'drinking_water' || t.natural === 'spring') return 'water';
    if (t.amenity === 'shelter' || t.tourism === 'alpine_hut' || t.tourism === 'wilderness_hut' || t.tourism === 'camp_site') return 'shelter';
    if (t.amenity === 'parking') return 'parking';
    return null;
  }

  async function findHere() {
    const B = opts.map.getBounds();
    const b = { s: B.getSouth(), w: B.getWest(), n: B.getNorth(), e: B.getEast() };
    if (areaKm2(b) > MAX_AREA_KM2) { toast('Zoom in a bit more first (search works on areas up to about 12 × 12 miles)', 5000); return; }
    if (!navigator.onLine) { toast('Trail search needs internet. Your last results are still shown.'); return; }
    const bb = bboxStr(b);
    const q = `[out:json][timeout:25];
(
  relation["route"="hiking"](${bb});
  way["highway"~"^(path|footway|track|bridleway)$"]["name"](${bb});
  node["highway"="trailhead"](${bb});
  node["natural"="peak"]["name"](${bb});
  node["tourism"="viewpoint"](${bb});
  node["amenity"="drinking_water"](${bb});
  node["natural"="spring"](${bb});
  nwr["amenity"="shelter"](${bb});
  nwr["tourism"~"^(alpine_hut|wilderness_hut|camp_site)$"](${bb});
  nwr["amenity"="parking"]["hiking"="yes"](${bb});
);
out tags geom qt;`;
    $('trFind').disabled = true; $('trFind').textContent = 'Searching…';
    try {
      const r = await fetch(OVERPASS, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      if (r.status === 429 || r.status === 504 || r.status === 502) throw new Error('busy');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      results = organize(j.elements || [], b);
      save('hd:trailResults', results);
      draw();
      renderList();
      toast(`Found ${results.trails.length} trails and ${results.places.length} places`, 3000);
    } catch (e) {
      console.warn(e);
      toast(e.message === 'busy' ? 'The OpenStreetMap search server is busy. Try again in a minute.' : 'Trail search failed. Check your signal and try again.', 5000);
    } finally { $('trFind').disabled = false; $('trFind').innerHTML = HD.I('search') + ' Find trails in this map area'; }
  }

  function wayLength(coords) {
    let d = 0; for (let i = 1; i < coords.length; i++) d += HD.Stats.haversine({ lat: coords[i - 1][0], lng: coords[i - 1][1] }, { lat: coords[i][0], lng: coords[i][1] });
    return d;
  }

  /** Turn raw OSM elements into trails (named, merged by name/relation) and places. */
  function organize(els, bounds) {
    const trails = new Map(), places = [], inRelation = new Set();
    for (const e of els) {
      if (e.type === 'relation' && e.tags && e.tags.route === 'hiking') {
        const segs = (e.members || []).filter((m) => m.type === 'way' && m.geometry).map((m) => { inRelation.add(m.ref); return m.geometry.map((g) => [g.lat, g.lon]); });
        if (!segs.length) continue;
        const name = e.tags.name || e.tags.ref || 'Hiking route';
        trails.set('r' + e.id, { id: 'r' + e.id, name, segs, lenM: segs.reduce((s, c) => s + wayLength(c), 0), network: e.tags.network || '', relation: true });
      }
    }
    const byName = new Map();                       // name -> list of way geometries
    for (const e of els) {
      if (e.type === 'way' && e.tags && e.tags.name && e.geometry && /^(path|footway|track|bridleway)$/.test(e.tags.highway || '')) {
        const key = e.tags.name.toLowerCase();
        if (!byName.has(key)) byName.set(key, { name: e.tags.name, ways: [] });
        byName.get(key).ways.push({ id: e.id, coords: e.geometry.map((g) => [g.lat, g.lon]) });
      }
    }
    // Same name ≠ same trail ("Red Trail" in two different parks): only join pieces whose ends touch (within ~130 ft)
    const near = (a, b) => HD.Stats.haversine({ lat: a[0], lng: a[1] }, { lat: b[0], lng: b[1] }) < 40;
    for (const [key, g] of byName) {
      const parent = g.ways.map((_, i) => i);
      const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
      for (let i = 0; i < g.ways.length; i++) for (let j = i + 1; j < g.ways.length; j++) {
        const A = g.ways[i].coords, B = g.ways[j].coords;
        const ends = [A[0], A[A.length - 1]], endsB = [B[0], B[B.length - 1]];
        if (ends.some((a) => endsB.some((b) => near(a, b)))) parent[find(i)] = find(j);
      }
      const groups = new Map();
      g.ways.forEach((w, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(w); });
      for (const ws of groups.values()) {
        const id = 'n:' + key + ':' + ws[0].id;
        trails.set(id, { id, name: g.name, segs: ws.map((w) => w.coords), lenM: ws.reduce((s, w) => s + wayLength(w.coords), 0) });
      }
    }
    for (const e of els) {
      const k = e.tags && kindOf(e.tags);
      if (k) {
        let lat = e.lat, lng = e.lon;
        if (lat == null && e.bounds) { lat = (e.bounds.minlat + e.bounds.maxlat) / 2; lng = (e.bounds.minlon + e.bounds.maxlon) / 2; }
        if (lat == null && e.geometry && e.geometry.length) { lat = e.geometry[0].lat; lng = e.geometry[0].lon; }
        if (lat == null) continue;
        const ele = parseFloat(e.tags.ele);
        places.push({ id: e.type[0] + e.id, kind: k, name: e.tags.name || KINDS[k].label.replace(/s$/, '').replace(/ & huts$/, ''),
                      lat: +lat.toFixed(6), lng: +lng.toFixed(6), ele: isFinite(ele) ? ele : null, named: !!e.tags.name });
      }
    }
    const tl = [...trails.values()].filter((t) => t.lenM > 50).sort((a, b) => b.lenM - a.lenM);
    for (const t of tl) t.segs = t.segs.map((c) => c.map(([a, b]) => [+a.toFixed(6), +b.toFixed(6)]));
    places.sort((a, b) => (b.named - a.named) || ((b.ele || 0) - (a.ele || 0)));
    return { at: Date.now(), bounds, trails: tl.slice(0, 80), places: places.slice(0, 150) };
  }

  // ---------- Map ----------
  function draw() {
    layer.clearLayers(); hiLayer.clearLayers();
    if (!results) return;
    for (const t of results.trails) {
      L.polyline(t.segs, { color: '#e8590c', weight: 3, opacity: 0.8 })
        .on('click', () => select('t', t.id)).addTo(layer);
    }
    for (const p of results.places) {
      if (!p.named && p.kind !== 'water') continue;            // keep the map tidy
      L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'tr-icon', html: `<span>${KINDS[p.kind].icon}</span>`, iconSize: [24, 24], iconAnchor: [12, 12] }), title: p.name })
        .on('click', () => select('p', p.id)).addTo(layer);
    }
  }

  function select(type, id) {
    hiLayer.clearLayers();
    if (type === 't') {
      const t = results.trails.find((x) => x.id === id); if (!t) return;
      L.polyline(t.segs, { color: '#ffd43b', weight: 8, opacity: 0.9 }).addTo(hiLayer);
      L.polyline(t.segs, { color: '#e8590c', weight: 4 }).addTo(hiLayer);
      opts.map.fitBounds(L.latLngBounds(t.segs.flat()), { padding: [30, 30] });
      showCard(`<b>${HD.I('route')} ${esc(t.name)}</b><span class="dlabel">${mi(t.lenM)} mi of trail${t.segs.length > 1 ? ` in ${t.segs.length} pieces` : ''}${t.network ? ' · ' + esc(t.network) : ''}</span>`,
        [['save-trail', HD.I('save') + ' Save as route'], ['dl-trail', HD.I('download') + ' Download map']], type, id);
    } else {
      const p = results.places.find((x) => x.id === id); if (!p) return;
      L.circleMarker([p.lat, p.lng], { radius: 16, color: '#ffd43b', weight: 4, fillOpacity: 0.1 }).addTo(hiLayer);
      opts.map.setView([p.lat, p.lng], Math.max(opts.map.getZoom(), 14));
      showCard(`<b>${KINDS[p.kind].icon} ${esc(p.name)}</b><span class="dlabel">${KINDS[p.kind].label.replace(/s$/, '')}${p.ele != null ? ' · ' + Math.round(p.ele * 3.28084).toLocaleString() + ' ft' : ''}</span>`,
        [['save-place', HD.I('save') + ' Save to my places'], ['wx-place', HD.I('cloudsun') + ' Weather']], type, id);
    }
    if (location.hash === '#/trails') history.back();          // back to the map to see it
  }
  function showCard(html, actions, type, id) {
    $('trCardText').innerHTML = html;
    $('trCardActs').innerHTML = actions.map(([a, l]) => `<button class="btn small" data-tr-act="${a}" data-type="${type}" data-id="${esc(id)}">${l}</button>`).join('') +
      '<button class="btn small" data-tr-act="close">✕</button>';
    $('trCard').classList.remove('hidden');
  }
  const hideCard = () => { $('trCard').classList.add('hidden'); hiLayer.clearLayers(); };

  async function cardAction(act, type, id) {
    if (act === 'close') { hideCard(); return; }
    if (type === 't') {
      const t = results.trails.find((x) => x.id === id); if (!t) return;
      const pts = t.segs.flatMap((c, si) => c.map(([lat, lng]) => ({ lat, lng, alt: null, t: null, acc: null, seg: si })));
      if (act === 'dl-trail') HD.Offline.openRouteSheet(t.name, pts);
      if (act === 'save-trail') {
        const hid = 'h' + Date.now() + Math.random().toString(36).slice(2, 6), now = Date.now();
        const st = new HD.Stats(); pts.forEach((p) => st.add(p));
        await HD.db.addPoints(pts.map((p) => ({ ...p, hikeId: hid })));
        await HD.db.putHike({ id: hid, name: t.name, kind: 'route', status: 'saved', startedAt: now, endedAt: now, pausedMs: 0, pausedAt: null,
          updatedAt: now, imported: { file: 'OpenStreetMap', at: now }, stats: { ...st.summary(), movingMs: 0, elapsedMs: 0 } });
        toast(`Saved “${t.name}” as a route. Tip: open it and tap Fix elevation for the climb.`, 5000);
        location.hash = '#/hike/' + encodeURIComponent(hid);
      }
    } else {
      const p = results.places.find((x) => x.id === id); if (!p) return;
      if (act === 'wx-place') HD.Weather.open({ name: p.name, lat: p.lat, lng: p.lng, ele: p.ele });
      if (act === 'save-place') {
        const all = await HD.db.allWaypoints();
        if (all.some((w) => w.osm === p.id)) { toast('Already in your places'); return; }
        const now = Date.now();
        await HD.db.putWaypoint({ id: 'w' + now + Math.random().toString(36).slice(2, 6), name: p.name, type: KINDS[p.kind].wpType,
          notes: 'From OpenStreetMap', lat: p.lat, lng: p.lng, alt: p.ele, acc: null, hikeId: null, createdAt: now, updatedAt: now, osm: p.id });
        HD.Waypoints.refreshMain();
        toast(`Saved “${p.name}” to your places`);
      }
    }
  }

  // ---------- Results screen ----------
  function renderList() {
    if (!results) { $('trList').innerHTML = '<p class="empty">Zoom the map to an area you want to explore, then tap the search button.</p>'; return; }
    const age = Date.now() - results.at;
    let html = `<p class="ele-note">${results.trails.length} trails · ${results.places.length} places · searched ${age < 3600000 ? Math.round(age / 60000) + ' min' : Math.round(age / 3600000) + ' h'} ago</p>`;
    if (results.trails.length) {
      html += '<h2 class="d-h2">Trails</h2><ul class="hike-list">' + results.trails.map((t) =>
        `<li><button class="tr-row" data-sel="t" data-id="${esc(t.id)}"><span>${HD.I('route')} <b>${esc(t.name)}</b></span><span class="dlabel">${mi(t.lenM)} mi</span></button></li>`).join('') + '</ul>';
    }
    for (const k of Object.keys(KINDS)) {
      const list = results.places.filter((p) => p.kind === k && (p.named || k === 'water'));
      if (!list.length) continue;
      html += `<h2 class="d-h2">${KINDS[k].icon} ${KINDS[k].label}</h2><ul class="hike-list">` + list.slice(0, 30).map((p) =>
        `<li><button class="tr-row" data-sel="p" data-id="${esc(p.id)}"><span><b>${esc(p.name)}</b></span><span class="dlabel">${p.ele != null ? Math.round(p.ele * 3.28084).toLocaleString() + ' ft' : ''}</span></button></li>`).join('') + '</ul>';
    }
    html += '<p class="ele-note">Trail data © OpenStreetMap contributors. Trails can be incomplete or out of date — check signs and official maps.</p>';
    $('trList').innerHTML = html;
  }

  // ---------- Place search (Nominatim) ----------
  async function placeSearch() {
    const q = $('trQuery').value.trim();
    if (!q) return;
    if (!navigator.onLine) { toast('Place search needs internet'); return; }
    $('trResults').innerHTML = '<li class="empty">Searching…</li>';
    try {
      const c = opts.map.getCenter();
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&q=${encodeURIComponent(q)}&viewbox=${(c.lng - 3).toFixed(2)},${(c.lat + 2).toFixed(2)},${(c.lng + 3).toFixed(2)},${(c.lat - 2).toFixed(2)}`;
      const r = await fetch(url, { headers: { Accept: 'application/json' } });
      const j = await r.json();
      $('trResults').innerHTML = j.length ? j.map((p) =>
        `<li><button class="tr-row" data-go="${p.lat},${p.lon}"><span><b>${esc(p.name || p.display_name.split(',')[0])}</b></span><span class="dlabel">${esc(p.display_name.split(',').slice(1, 3).join(','))}</span></button></li>`).join('')
        : '<li class="empty">No places found</li>';
    } catch (e) { console.warn(e); $('trResults').innerHTML = '<li class="empty">Search failed. Try again.</li>'; }
  }

  function show() { $('trailsView').classList.remove('hidden'); renderList(); }
  const hide = () => $('trailsView').classList.add('hidden');

  function init(o) {
    opts = o;
    layer = L.layerGroup().addTo(o.map);
    hiLayer = L.layerGroup().addTo(o.map);
    o.layersControl.addOverlay(layer, 'Trail search results');
    draw();
    $('trBtn').addEventListener('click', () => { location.hash = '#/trails'; });
    $('trBack').addEventListener('click', () => history.back());
    $('trFind').addEventListener('click', () => { history.back(); setTimeout(findHere, 120); });
    $('trClear').addEventListener('click', () => { results = null; localStorage.removeItem('hd:trailResults'); draw(); hideCard(); renderList(); });
    $('trSearch').addEventListener('click', placeSearch);
    $('trQuery').addEventListener('keydown', (e) => { if (e.key === 'Enter') placeSearch(); });
    $('trailsView').addEventListener('click', (e) => {
      const s = e.target.closest('[data-sel]'); if (s) { select(s.dataset.sel, s.dataset.id); return; }
      const g = e.target.closest('[data-go]');
      if (g) { const [la, ln] = g.dataset.go.split(',').map(Number); history.back(); setTimeout(() => opts.map.setView([la, ln], 14), 100); }
    });
    $('trCard').addEventListener('click', (e) => { const b = e.target.closest('[data-tr-act]'); if (b) cardAction(b.dataset.trAct, b.dataset.type, b.dataset.id); });
  }

  return { init, show, hide, findHere, _organize: organize };
})();
