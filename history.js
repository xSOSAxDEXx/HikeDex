/* HikeDex — Step 3: hike history list, hike detail page, elevation chart,
   and "Fix elevation" (ground elevation from Open-Meteo).
   Step 4: map legend + the hike's waypoints on its detail page.          */
window.HD = window.HD || {};

HD.History = (() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const M_PER_MI = 1609.344, FT_PER_M = 3.28084;
  const ft = (m) => Math.round(m * FT_PER_M).toLocaleString();
  const mi = (m) => (m / M_PER_MI).toFixed(2);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function dur(ms, sec = false) {
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return sec ? `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${h}h ${String(m).padStart(2, '0')}m`;
  }
  function pace(movingMs, distM) {
    if (distM < 50 || movingMs <= 0) return '–';
    const p = (movingMs / 60000) / (distM / M_PER_MI);
    if (p > 99) return '–';
    let m = Math.floor(p), s = Math.round((p - m) * 60);
    if (s === 60) { m++; s = 0; }
    return `${m}:${String(s).padStart(2, '0')}`;
  }
  const dateStr = (t) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const timeStr = (t) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

  /** Which gain/loss to show for a hike: terrain-corrected if available and chosen, else GPS. */
  function elev(h) {
    const s = h.stats || {};
    const useDem = h.eleSource === 'dem' && s.gainDemM != null;
    return useDem ? { gainM: s.gainDemM, lossM: s.lossDemM, src: 'dem' } : { gainM: s.gainM || 0, lossM: s.lossM || 0, src: 'gps' };
  }

  let toast = (m) => console.log(m);
  let current = null;          // { hike, points, prof }
  let dMap = null, dTrack = null, dStart = null, dEnd = null, dCursor = null, dWpLayer = null;

  // ================= LIST =================
  async function showList() {
    hideDetail();
    $('listView').classList.remove('hidden');
    const hikes = (await HD.db.allHikes()).filter((h) => h.status === 'saved').sort((a, b) => b.startedAt - a.startedAt);
    const done = hikes.filter((h) => h.kind !== 'route');   // planned routes don't count toward totals

    // Totals
    const yr = new Date().getFullYear();
    const sum = (list) => list.reduce((a, h) => {
      a.n++; a.d += h.stats.distM; a.t += h.stats.movingMs; a.g += elev(h).gainM; return a;
    }, { n: 0, d: 0, t: 0, g: 0 });
    const year = sum(done.filter((h) => new Date(h.startedAt).getFullYear() === yr));
    const all = sum(done);
    const totalsRow = (label, x) => `
      <div class="tot-row"><span class="tot-label">${label}</span>
        <span><b>${x.n}</b> hikes</span><span><b>${mi(x.d)}</b> mi</span>
        <span><b>${dur(x.t)}</b></span><span><b>${ft(x.g)}</b> ft ↑</span></div>`;
    $('totals').innerHTML = totalsRow(String(yr), year) + totalsRow('All time', all);

    if (!hikes.length) {
      $('hikeList').innerHTML = `<li class="empty">No saved hikes yet.<br>Tap the red button on the map to record one.</li>`;
      return;
    }
    $('hikeList').innerHTML = hikes.map((h) => `
      <li><a class="hike-row" href="#/hike/${encodeURIComponent(h.id)}">
        <span class="hr-name">${h.kind === 'route' ? '<span class="badge-route">Route</span> ' : ''}${esc(h.name)}</span>
        <span class="hr-date">${h.kind === 'route' ? 'Planned route · imported ' + dateStr(h.startedAt)
          : dateStr(h.startedAt) + ' · ' + timeStr(h.startedAt) + (h.imported ? ' · imported' : '')}</span>
        <span class="hr-stats"><b>${mi(h.stats.distM)}</b> mi${h.kind === 'route' ? '' : ' · ' + dur(h.stats.movingMs)} · ↑ ${ft(elev(h).gainM)} ft</span>
      </a></li>`).join('');
  }
  const hideList = () => $('listView').classList.add('hidden');

  // ================= DETAIL =================
  /** Build the distance/elevation profile for the chart. */
  function buildProfile(points, demEle) {
    const xs = [], ys = [], idx = [];
    let d = 0, prev = null;
    points.forEach((p, i) => {
      if (prev && prev.seg === p.seg) d += HD.Stats.haversine(prev, p);
      prev = p;
      const e = demEle ? demEle[i] : p.alt;
      if (e == null || !isFinite(e)) return;
      xs.push(d); ys.push(e); idx.push(i);
    });
    return { xs, ys, idx, total: d };
  }

  function segmentsOf(points) {
    const segs = []; let seg = null;
    for (const p of points) {
      if (p.seg !== seg) { segs.push([]); seg = p.seg; }
      segs[segs.length - 1].push([p.lat, p.lng]);
    }
    return segs;
  }

  function ensureMap() {
    if (dMap) return;
    dMap = L.map('detailMap', { zoomControl: false, attributionControl: true });
    L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      subdomains: 'abc', maxNativeZoom: 17, maxZoom: 19, crossOrigin: true,
      attribution: '© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)'
    }).addTo(dMap);
    dTrack = L.polyline([], { color: '#e0352b', weight: 4 }).addTo(dMap);
    dStart = L.circleMarker([0, 0], { radius: 7, color: '#fff', weight: 2, fillColor: '#2f8f4e', fillOpacity: 1 }).addTo(dMap);
    dEnd = L.circleMarker([0, 0], { radius: 7, color: '#fff', weight: 2, fillColor: '#222', fillOpacity: 1 }).addTo(dMap);
    dCursor = L.circleMarker([0, 0], { radius: 8, color: '#fff', weight: 3, fillColor: '#2b7cff', opacity: 0, fillOpacity: 0 }).addTo(dMap);
    dWpLayer = L.layerGroup().addTo(dMap);
  }

  async function showDetail(id) {
    hideList();
    const hike = await HD.db.getHike(id);
    if (!hike || hike.status !== 'saved') { toast('Hike not found'); location.hash = '#/hikes'; return; }
    const points = await HD.db.pointsFor(id);
    $('detailView').classList.remove('hidden');
    $('detailView').scrollTop = 0;
    current = { hike, points, wps: await HD.db.waypointsFor(id) };
    renderDetail();
    renderWaypoints();

    ensureMap();
    const segs = segmentsOf(points);
    dTrack.setLatLngs(segs);
    dCursor.setStyle({ opacity: 0, fillOpacity: 0 });
    dWpLayer.clearLayers();
    for (const w of current.wps) {
      L.marker([w.lat, w.lng], { icon: HD.Waypoints.icon(w.type, 28), title: w.name })
        .on('click', () => { location.hash = '#/wp/' + encodeURIComponent(w.id); })
        .addTo(dWpLayer);
    }
    const flat = segs.flat();
    if (flat.length) {
      dStart.setLatLng(flat[0]); dEnd.setLatLng(flat[flat.length - 1]);
      setTimeout(() => { dMap.invalidateSize(); dMap.fitBounds(L.latLngBounds(flat), { padding: [24, 24], maxZoom: 17 }); }, 60);
    }
  }
  /** Legend under the map + list of this hike's waypoints */
  function renderWaypoints() {
    const wps = (current.wps || []).slice().sort((a, b) => a.createdAt - b.createdAt);
    const types = [...new Set(wps.map((w) => w.type))];
    $('dLegend').innerHTML =
      `<span><i class="lg-line"></i>Route</span>` +
      `<span><i class="lg-dot" style="background:#2f6b43"></i>Start</span>` +
      `<span><i class="lg-dot" style="background:#222"></i>Finish</span>` +
      `<span><i class="lg-dot" style="background:#2b7cff"></i>Chart spot (drag the chart)</span>` +
      types.map((t) => `<span>${HD.Waypoints.typeOf(t).badge} ${HD.Waypoints.typeOf(t).label}</span>`).join('');
    $('dWpWrap').classList.toggle('hidden', !wps.length);
    $('dWpList').innerHTML = wps.map((w) => {
      const t = HD.Waypoints.typeOf(w.type);
      const note = (w.notes || '').trim();
      return `<li><a class="place-row" href="#/wp/${encodeURIComponent(w.id)}">
        <span class="pl-pic pl-icon" style="--c:${t.color}">${t.icon}</span>
        <span class="pl-text"><span class="hr-name">${esc(w.name)}</span>
        <span class="hr-date">${t.label} · ${timeStr(w.createdAt)}${w.alt != null ? ' · ' + ft(w.alt) + ' ft' : ''}</span>
        ${note ? `<span class="hr-date">${esc(note.length > 80 ? note.slice(0, 80) + '…' : note)}</span>` : ''}</span></a></li>`;
    }).join('');
  }

  function hideDetail() { $('detailView').classList.add('hidden'); current = null; }

  function renderDetail() {
    const { hike, points } = current;
    const s = hike.stats, e = elev(hike);
    const useDem = e.src === 'dem' && Array.isArray(hike.demEle);
    current.prof = buildProfile(points, useDem ? hike.demEle : null);
    const ys = current.prof.ys;
    const hi = ys.length ? Math.max(...ys) : null, lo = ys.length ? Math.min(...ys) : null;
    const mph = s.movingMs > 0 ? (s.distM / M_PER_MI) / (s.movingMs / 3600000) : 0;

    $('dName').textContent = hike.name;
    const isRoute = hike.kind === 'route';
    $('dDate').textContent = isRoute
      ? `Planned route (no times) · imported ${dateStr(hike.startedAt)}${hike.imported ? ' from ' + hike.imported.file : ''}`
      : `${dateStr(hike.startedAt)} · ${timeStr(hike.startedAt)} – ${timeStr(hike.endedAt)}${hike.imported ? ' · imported from ' + hike.imported.file : ''}`;
    const cell = (v, l) => `<div class="dcell"><span class="dval">${v}</span><span class="dlabel">${l}</span></div>`;
    $('dStats').innerHTML = [
      cell(mi(s.distM), 'Miles'),
      cell(isRoute ? '–' : dur(s.movingMs, true), 'Moving time'),
      cell(isRoute ? '–' : dur(s.elapsedMs, true), 'Total time'),
      cell(isRoute ? '–' : pace(s.movingMs, s.distM), 'Pace /mi'),
      cell(!isRoute && mph ? mph.toFixed(1) : '–', 'Avg mph'),
      cell(s.points.toLocaleString(), 'GPS points'),
      cell(ft(e.gainM), 'Gain ft'),
      cell(ft(e.lossM), 'Loss ft'),
      cell(hi == null ? '–' : ft(hi), 'High ft'),
      cell(lo == null ? '–' : ft(lo), 'Low ft'),
      ...(s.avgHr ? [cell(s.avgHr + ' bpm', 'Avg heart rate'), cell(s.maxHr + ' bpm', 'Max heart rate')] : [])
    ].join('');
    drawHr();

    // Elevation source controls
    const hasDem = Array.isArray(hike.demEle);
    $('eleSrc').classList.toggle('hidden', !hasDem);
    $('srcDem').classList.toggle('on', useDem);
    $('srcGps').classList.toggle('on', !useDem);
    $('fixEleBtn').textContent = hasDem ? 'Re-check elevation' : 'Fix elevation';
    $('eleNote').textContent = hasDem
      ? (useDem ? `Using ground elevation data (Copernicus DEM GLO-90 via Open-Meteo). GPS said ↑ ${ft(s.gainM)} ft ↓ ${ft(s.lossM)} ft.`
                : `Using phone GPS elevation. Ground data says ↑ ${ft(s.gainDemM)} ft ↓ ${ft(s.lossDemM)} ft.`)
      : 'Elevation from phone GPS. Tap Fix elevation (needs internet) for more accurate numbers from ground data.';
    drawChart(null);
  }

  // ================= ELEVATION CHART (hand-drawn on a canvas) =================
  function drawChart(cursorIdx) {
    const cv = $('eleChart');
    const prof = current && current.prof;
    const dpr = window.devicePixelRatio || 1;
    const W = cv.clientWidth, H = cv.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    c.font = '11px -apple-system, Roboto, sans-serif';

    if (!prof || prof.ys.length < 2) {
      c.fillStyle = HD.theme.css('--ink-2'); c.textAlign = 'center';
      c.fillText('Not enough elevation data for a chart', W / 2, H / 2);
      $('chartReadout').textContent = '';
      return;
    }
    const L0 = 46, R0 = 10, T0 = 10, B0 = 22;
    const xsMi = prof.xs.map((x) => x / M_PER_MI);
    const ysFt = prof.ys.map((y) => y * FT_PER_M);
    let yMin = Math.min(...ysFt), yMax = Math.max(...ysFt);
    if (yMax - yMin < 50) { const mid = (yMax + yMin) / 2; yMin = mid - 25; yMax = mid + 25; }
    const padY = (yMax - yMin) * 0.08; yMin -= padY; yMax += padY;
    const xMax = Math.max(xsMi[xsMi.length - 1], 0.01);
    const X = (x) => L0 + (x / xMax) * (W - L0 - R0);
    const Y = (y) => T0 + (1 - (y - yMin) / (yMax - yMin)) * (H - T0 - B0);

    // Grid + labels
    c.strokeStyle = HD.theme.css('--line'); c.fillStyle = HD.theme.css('--ink-2'); c.lineWidth = 1;
    c.textAlign = 'right'; c.textBaseline = 'middle';
    for (let i = 0; i <= 3; i++) {
      const v = yMin + (yMax - yMin) * i / 3, y = Y(v);
      c.beginPath(); c.moveTo(L0, y); c.lineTo(W - R0, y); c.stroke();
      c.fillText(Math.round(v).toLocaleString(), L0 - 6, y);
    }
    c.textBaseline = 'top';
    for (let i = 0; i <= 4; i++) {
      const v = xMax * i / 4;
      c.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center';
      const label = v.toFixed(xMax < 2 ? 2 : 1) + (i === 4 ? ' mi' : '');
      c.fillText(label, i === 4 ? W - R0 : X(v), H - B0 + 6);
    }
    c.textAlign = 'left'; c.fillText('ft', 4, 0);

    // Filled profile
    c.beginPath();
    c.moveTo(X(xsMi[0]), Y(ysFt[0]));
    for (let i = 1; i < xsMi.length; i++) c.lineTo(X(xsMi[i]), Y(ysFt[i]));
    c.strokeStyle = HD.theme.css('--link'); c.lineWidth = 2; c.stroke();
    c.lineTo(X(xsMi[xsMi.length - 1]), H - B0); c.lineTo(X(xsMi[0]), H - B0); c.closePath();
    c.fillStyle = 'rgba(46,90,63,0.22)'; c.fill();

    // Finger cursor
    if (cursorIdx != null) {
      const x = X(xsMi[cursorIdx]), y = Y(ysFt[cursorIdx]);
      c.strokeStyle = '#2b7cff'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(x, T0); c.lineTo(x, H - B0); c.stroke();
      c.fillStyle = '#2b7cff'; c.beginPath(); c.arc(x, y, 4.5, 0, Math.PI * 2); c.fill();
      $('chartReadout').textContent = `${xsMi[cursorIdx].toFixed(2)} mi · ${Math.round(ysFt[cursorIdx]).toLocaleString()} ft`;
    } else {
      $('chartReadout').textContent = 'Drag along the chart to see that spot on the map';
    }
    current.chartGeom = { L0, R0, W, xMax, xsMi };
  }

  // Heart-rate chart (only for hikes imported from a watch with heart rate)
  function drawHr() {
    const cv = $('hrChart'), pts = current.points;
    const xs = [], ys = [];
    let d = 0, prev = null;
    for (const p of pts) {
      if (prev && prev.seg === p.seg) d += HD.Stats.haversine(prev, p);
      prev = p;
      if (p.hr != null && p.hr > 30) { xs.push(d / M_PER_MI); ys.push(p.hr); }
    }
    let unit = 'mi';
    if (ys.length < 10 && Array.isArray(current.hike.hrSamples) && current.hike.hrSamples.length >= 10) {   // from Health Connect
      const t0 = current.hike.hrSamples[0].t;
      for (const s of current.hike.hrSamples) { xs.push((s.t - t0) / 60000); ys.push(s.bpm); }
      unit = 'min';
    }
    $('hrWrap').classList.toggle('hidden', ys.length < 10);
    if (ys.length < 10) return;
    const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const L0 = 40, R0 = 10, T0 = 8, B0 = 20;
    const yMin = Math.min(...ys) - 5, yMax = Math.max(...ys) + 5, xMax = Math.max(xs[xs.length - 1], 0.01);
    const X = (x) => L0 + (x / xMax) * (W - L0 - R0), Y = (y) => T0 + (1 - (y - yMin) / (yMax - yMin)) * (H - T0 - B0);
    c.font = '11px -apple-system, Roboto, sans-serif'; c.fillStyle = HD.theme.css('--ink-2'); c.strokeStyle = HD.theme.css('--line');
    c.textAlign = 'right'; c.textBaseline = 'middle';
    for (let i = 0; i <= 2; i++) { const v = yMin + (yMax - yMin) * i / 2, y = Y(v); c.beginPath(); c.moveTo(L0, y); c.lineTo(W - R0, y); c.stroke(); c.fillText(Math.round(v), L0 - 6, y); }
    c.textAlign = 'right'; c.textBaseline = 'top'; c.fillText(unit === 'mi' ? xMax.toFixed(xMax < 2 ? 2 : 1) + ' mi' : Math.round(xMax) + ' min', W - R0, H - B0 + 5);
    c.textAlign = 'left'; c.fillText('bpm', 2, 0);
    // light smoothing so the line is readable
    c.beginPath(); c.strokeStyle = '#e03131'; c.lineWidth = 1.6;
    let avg = ys[0];
    ys.forEach((v, i) => { avg = avg * 0.8 + v * 0.2; i ? c.lineTo(X(xs[i]), Y(avg)) : c.moveTo(X(xs[i]), Y(avg)); });
    c.stroke();
  }

  function chartPointer(ev) {
    if (!current || !current.chartGeom) return;
    const g = current.chartGeom;
    const rect = $('eleChart').getBoundingClientRect();
    const xPx = Math.min(Math.max(ev.clientX - rect.left, g.L0), g.W - g.R0);
    const target = ((xPx - g.L0) / (g.W - g.L0 - g.R0)) * g.xMax;
    // binary search for the nearest point
    let lo = 0, hi = g.xsMi.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (g.xsMi[mid] < target) lo = mid; else hi = mid; }
    const i = (target - g.xsMi[lo] < g.xsMi[hi] - target) ? lo : hi;
    drawChart(i);
    const p = current.points[current.prof.idx[i]];
    if (dCursor && p) dCursor.setLatLng([p.lat, p.lng]).setStyle({ opacity: 1, fillOpacity: 1 });
  }

  // ================= FIX ELEVATION (Open-Meteo ground elevation) =================
  async function fixElevation() {
    if (!current) return;
    if (!navigator.onLine) { toast('Fix elevation needs internet. Try again when you have signal.'); return; }
    const { hike, points } = current;
    if (points.length < 2) { toast('Not enough points'); return; }
    const btn = $('fixEleBtn');
    btn.disabled = true; btn.textContent = 'Looking up elevation…';
    try {
      // Distance along the whole path (including jumps across pauses), used to pick samples and interpolate
      const cum = [0];
      for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + HD.Stats.haversine(points[i - 1], points[i]));
      const total = cum[cum.length - 1];
      const spacing = Math.max(10, total / 1000);          // at most ~1000 lookups
      const pick = [0];
      for (let i = 1; i < points.length - 1; i++) if (cum[i] - cum[pick[pick.length - 1]] >= spacing) pick.push(i);
      pick.push(points.length - 1);

      const sampleEle = [];
      for (let b = 0; b < pick.length; b += 100) {        // the service takes 100 points per request
        const chunk = pick.slice(b, b + 100);
        const lat = chunk.map((i) => points[i].lat.toFixed(5)).join(',');
        const lng = chunk.map((i) => points[i].lng.toFixed(5)).join(',');
        const res = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lng}`);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const json = await res.json();
        if (!Array.isArray(json.elevation) || json.elevation.length !== chunk.length) throw new Error('Unexpected reply');
        sampleEle.push(...json.elevation);
      }

      // Fill in every point by straight-line interpolation between samples
      const demEle = new Array(points.length);
      let k = 0;
      for (let i = 0; i < points.length; i++) {
        while (k < pick.length - 2 && cum[pick[k + 1]] < cum[i]) k++;
        const a = pick[k], b = pick[k + 1];
        const span = cum[b] - cum[a];
        const f = span > 0 ? Math.min(1, Math.max(0, (cum[i] - cum[a]) / span)) : 0;
        demEle[i] = Math.round((sampleEle[k] + f * (sampleEle[k + 1] - sampleEle[k])) * 10) / 10;
      }

      const gl = HD.Stats.gainLoss(demEle);
      hike.demEle = demEle;
      hike.stats.gainDemM = gl.gainM;
      hike.stats.lossDemM = gl.lossM;
      hike.eleSource = 'dem';
      hike.updatedAt = Date.now();
      await HD.db.putHike(hike);
      renderDetail();
      toast(`Elevation updated: ↑ ${ft(gl.gainM)} ft ↓ ${ft(gl.lossM)} ft`);
    } catch (e) {
      console.warn(e);
      toast('Could not reach the elevation service. Try again later.');
      renderDetail();
    } finally {
      btn.disabled = false;
    }
  }

  async function setSource(src) {
    if (!current || !Array.isArray(current.hike.demEle)) return;
    current.hike.eleSource = src;
    await HD.db.putHike(current.hike);
    renderDetail();
  }

  // ================= RENAME / DELETE =================
  function startRename() {
    $('dName').classList.add('hidden'); $('renameBtn').classList.add('hidden');
    $('renameRow').classList.remove('hidden');
    $('renameInput').value = current.hike.name;
    $('renameInput').focus();
  }
  async function finishRename(save) {
    if (save && current) {
      const v = $('renameInput').value.trim();
      if (v) { current.hike.name = v; await HD.db.putHike(current.hike); toast('Renamed'); }
    }
    $('renameRow').classList.add('hidden');
    $('dName').classList.remove('hidden'); $('renameBtn').classList.remove('hidden');
    if (current) $('dName').textContent = current.hike.name;
  }

  let deleteArmed = false, deleteTimer;
  async function deleteHike() {
    if (!current) return;
    if (!deleteArmed) {
      deleteArmed = true; $('deleteBtn').textContent = 'Tap again to delete forever';
      clearTimeout(deleteTimer);
      deleteTimer = setTimeout(() => { deleteArmed = false; $('deleteBtn').textContent = 'Delete hike'; }, 4000);
      return;
    }
    deleteArmed = false; $('deleteBtn').textContent = 'Delete hike';
    const name = current.hike.name;
    await HD.db.deleteHike(current.hike.id);
    toast(`Deleted “${name}”`);
    history.back();
  }

  // ================= WIRING =================
  function init(opts = {}) {
    if (opts.toast) toast = opts.toast;
    $('listBack').addEventListener('click', () => history.back());
    $('detailBack').addEventListener('click', () => history.back());
    $('fixEleBtn').addEventListener('click', fixElevation);
    $('srcDem').addEventListener('click', () => setSource('dem'));
    $('srcGps').addEventListener('click', () => setSource('gps'));
    $('renameBtn').addEventListener('click', startRename);
    $('renameSave').addEventListener('click', () => finishRename(true));
    $('renameCancel').addEventListener('click', () => finishRename(false));
    $('renameInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') finishRename(true); });
    $('deleteBtn').addEventListener('click', deleteHike);
    $('wxHikeBtn').addEventListener('click', () => {
      if (!current || !current.points.length) return;
      const pts = current.points, useDem = current.hike.eleSource === 'dem' && Array.isArray(current.hike.demEle);
      const ele = (i) => useDem ? current.hike.demEle[i] : pts[i].alt;
      let hi = 0; for (let i = 1; i < pts.length; i++) if ((ele(i) ?? -1e9) > (ele(hi) ?? -1e9)) hi = i;
      const climbs = ele(0) != null && ele(hi) != null && ele(hi) - ele(0) > 150;   // show summit weather if it climbs 500 ft+
      HD.Weather.open({ name: current.hike.name, lat: pts[0].lat, lng: pts[0].lng, ele: ele(0),
        summit: climbs ? { lat: pts[hi].lat, lng: pts[hi].lng, ele: ele(hi), name: 'High point' } : null });
    });
    $('shareRouteBtn').addEventListener('click', () => { if (current) HD.Share.shareHike(current.hike, current.points); });
    $('dlRouteBtn').addEventListener('click', () => {
      if (current) HD.Offline.openRouteSheet(current.hike.name, current.points);
    });
    const cv = $('eleChart');
    cv.addEventListener('pointerdown', chartPointer);
    cv.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch') chartPointer(e); });
    window.addEventListener('resize', () => { if (current) drawChart(null); });
    window.addEventListener('hd-theme', () => { if (current) drawChart(null); });
  }

  return { init, showList, showDetail, hideAll() { hideList(); hideDetail(); } };
})();
