/* HikeDex — Phase 2, step 4: shared routes, shared places and the group meeting point.
   - Share a hike/route with the group (from its page) → shows as a purple dashed line on everyone's map
   - Share a waypoint with the group (from the waypoint screen)
   - Set a meeting point → everyone sees the flag and how far away it is; the newest one wins
   - Anyone can "Save to my hikes" / "Save to my places" from the chat card
   These travel as normal group packets (kind 'route' | 'waypoint' | 'meet') through the chat outbox,
   so they also wait for signal and send later.                                                        */
window.HD = window.HD || {};

HD.Share = (() => {
  'use strict';

  const MAX_POINTS = 600;                  // routes are simplified to at most this many points before sending
  const SHOW_DAYS = 7;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mi = (m) => (m / 1609.344).toFixed(2);
  const ft = (m) => Math.round(m * 3.28084).toLocaleString();

  let opts = {};                           // { map, layersControl, toast, getMyPos }
  let routeLayer = null, meetLayer = null;
  let meet = null;                         // the current meeting point message
  const toast = (m, ms) => (opts.toast || console.log)(m, ms);

  // ---------- Route simplification (Douglas–Peucker, in metres) ----------
  function simplify(pts, tol) {
    if (pts.length <= 2) return pts.slice();
    const lat0 = pts[0][0] * Math.PI / 180, kx = 111320 * Math.cos(lat0), ky = 111132;
    const xy = pts.map(([la, ln]) => [ln * kx, la * ky]);
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      const [ax, ay] = xy[a], [bx, by] = xy[b], dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      let best = -1, bi = -1;
      for (let i = a + 1; i < b; i++) {
        const [px, py] = xy[i];
        const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
        const ex = ax + t * dx - px, ey = ay + t * dy - py, d = ex * ex + ey * ey;
        if (d > best) { best = d; bi = i; }
      }
      if (best > tol * tol) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }
  function simplifyToLimit(pts) {
    let tol = 3, out = simplify(pts, tol);
    while (out.length > MAX_POINTS) { tol *= 1.6; out = simplify(pts, tol); }
    return out.map(([a, b, e]) => e == null ? [+a.toFixed(6), +b.toFixed(6)] : [+a.toFixed(6), +b.toFixed(6), Math.round(e)]);
  }

  // ---------- Sending ----------
  async function shareHike(hike, points) {
    if (!HD.Group.current) { toast('Join a group first (Group tab)'); return; }
    const useDem = hike.eleSource === 'dem' && Array.isArray(hike.demEle);
    const pts = points.map((p, i) => [p.lat, p.lng, useDem ? hike.demEle[i] : p.alt]);
    const simple = simplifyToLimit(pts);
    const s = hike.stats || {};
    HD.Chat.post('route', {
      text: `Shared a route: ${hike.name}`, name: hike.name, pts: simple,
      distM: Math.round(s.distM || 0), gainM: Math.round((useDem ? s.gainDemM : s.gainM) || 0), planned: hike.kind === 'route'
    });
    toast(`Shared “${hike.name}” with ${HD.Group.current.name}`, 3000);
  }
  function shareWaypoint(w) {
    if (!HD.Group.current) { toast('Join a group first (Group tab)'); return; }
    HD.Chat.post('waypoint', {
      text: `Shared a place: ${w.name}`, name: w.name, type: w.type, notes: (w.notes || '').slice(0, 300),
      lat: +w.lat.toFixed(6), lng: +w.lng.toFixed(6), alt: w.alt == null ? null : Math.round(w.alt)
    });
    toast(`Shared “${w.name}” with the group`, 3000);
  }
  function setMeet(w) {
    if (!HD.Group.current) { toast('Join a group first (Group tab)'); return; }
    HD.Chat.post('meet', { text: `Meeting point: ${w.name}`, name: w.name, lat: +w.lat.toFixed(6), lng: +w.lng.toFixed(6), alt: w.alt == null ? null : Math.round(w.alt) });
    toast(`Meeting point set: ${w.name}`, 3000);
  }
  function clearMeet() {
    HD.Chat.post('meet', { text: 'Cleared the meeting point', clear: true });
  }

  // ---------- Chat card + actions ----------
  function summary(p) {
    const b = p.body || {};
    if (p.kind === 'route') return `shared a route: ${b.name}`;
    if (p.kind === 'waypoint') return `shared a place: ${b.name}`;
    if (p.kind === 'meet') return b.clear ? 'cleared the meeting point' : `meeting point: ${b.name}`;
    return b.text || '';
  }
  function card(m, mine) {
    const b = m.body || {}, who = esc(mine ? 'You' : m.name);
    const btn = (act, label) => `<button class="link-btn share-act" data-share-act="${act}" data-id="${esc(m.id)}">${label}</button>`;
    if (m.kind === 'route') {
      return `<span class="st-icon">${HD.I('route')}</span><span class="st-body"><b>${who}</b> shared a ${b.planned ? 'planned route' : 'hike'}:
        <span class="share-name">${esc(b.name)}</span><span class="msg-meta">${mi(b.distM || 0)} mi · ↑ ${ft(b.gainM || 0)} ft</span>
        <span class="share-acts">${btn('show-route', HD.I('map') + ' Show on map')}${btn('save-route', HD.I('save') + ' Save to my hikes')}</span></span>`;
    }
    if (m.kind === 'waypoint') {
      const t = HD.Waypoints.typeOf(b.type);
      return `<span class="st-icon">${t.icon}</span><span class="st-body"><b>${who}</b> shared a place:
        <span class="share-name">${esc(b.name)}</span><span class="msg-meta">${t.label}${b.alt != null ? ' · ' + ft(b.alt) + ' ft' : ''}</span>
        ${b.notes ? `<span class="share-notes">${esc(b.notes)}</span>` : ''}
        <span class="share-acts">${btn('show-pt', HD.I('pin') + ' Show on map')}${btn('save-wp', HD.I('save') + ' Save to my places')}</span></span>`;
    }
    if (b.clear) return `<span class="st-icon">${HD.I('flag')}</span><span class="st-body"><b>${who}</b> cleared the meeting point</span>`;
    return `<span class="st-icon">${HD.I('flag')}</span><span class="st-body"><b>${who}</b> set the meeting point:
      <span class="share-name">${esc(b.name)}</span>
      <span class="share-acts">${btn('show-pt', HD.I('pin') + ' Show on map')}${btn('save-wp', HD.I('save') + ' Save to my places')}</span></span>`;
  }

  async function action(act, m) {
    if (!m) return;
    const b = m.body || {};
    if (act === 'show-pt') HD.Chat.showOnMap(b.lat, b.lng);
    else if (act === 'show-route') {
      if (!b.pts || !b.pts.length) return;
      location.hash = '#/explore';
      setTimeout(() => {
        if (!opts.map.hasLayer || !opts.map.hasLayer(routeLayer)) routeLayer.addTo(opts.map);
        opts.map.fitBounds(L.latLngBounds(b.pts.map((p) => [p[0], p[1]])), { padding: [30, 30] });
      }, 60);
    } else if (act === 'save-route') saveRoute(m);
    else if (act === 'save-wp') saveWaypoint(m);
  }

  async function saveRoute(m) {
    const b = m.body || {};
    if (!b.pts || b.pts.length < 2) return;
    const existing = (await HD.db.allHikes()).find((h) => h.shared && h.shared.msgId === m.id);
    if (existing) { toast('Already in your hikes'); location.hash = '#/hike/' + encodeURIComponent(existing.id); return; }
    const id = 'h' + Date.now() + Math.random().toString(36).slice(2, 6);
    const pts = b.pts.map(([lat, lng, alt]) => ({ hikeId: id, lat, lng, alt: alt == null ? null : alt, t: null, acc: null, seg: 0 }));
    const st = new HD.Stats(); pts.forEach((p) => st.add(p));
    const now = Date.now();
    await HD.db.addPoints(pts);
    await HD.db.putHike({
      id, name: b.name || 'Shared route', kind: 'route', status: 'saved', startedAt: now, endedAt: now, pausedMs: 0, pausedAt: null,
      updatedAt: now, imported: { file: `shared by ${m.name}`, at: now }, shared: { msgId: m.id, from: m.name },
      stats: { ...st.summary(), movingMs: 0, elapsedMs: 0 }
    });
    toast(`Saved “${b.name}” to your hikes (as a planned route)`, 3500);
    location.hash = '#/hike/' + encodeURIComponent(id);
  }

  async function saveWaypoint(m) {
    const b = m.body || {};
    const all = await HD.db.allWaypoints();
    if (all.some((w) => w.shared && w.shared.msgId === m.id)) { toast('Already in your places'); return; }
    const now = Date.now();
    await HD.db.putWaypoint({
      id: 'w' + now + Math.random().toString(36).slice(2, 6), name: b.name || 'Shared place',
      type: m.kind === 'meet' ? 'other' : (b.type || 'other'), notes: b.notes || (m.kind === 'meet' ? 'Group meeting point' : ''),
      lat: b.lat, lng: b.lng, alt: b.alt ?? null, acc: null, hikeId: null, createdAt: now, updatedAt: now,
      shared: { msgId: m.id, from: m.name }
    });
    HD.Waypoints.refreshMain();
    toast(`Saved “${b.name}” to your places`, 3000);
  }

  // ---------- Map: shared routes + meeting point ----------
  function redraw() {
    if (!routeLayer) return;
    routeLayer.clearLayers();
    const cutoff = Date.now() - SHOW_DAYS * 86400000;
    meet = null;
    for (const m of HD.Chat.all()) {
      if (m.ts < cutoff) continue;
      if (m.kind === 'route' && m.body && m.body.pts && m.body.pts.length > 1) {
        L.polyline(m.body.pts.map((p) => [p[0], p[1]]), { color: '#7048e8', weight: 4, opacity: 0.85, dashArray: '8 6' })
          .on('click', () => toast(`${m.body.name} — shared by ${m.name} (${mi(m.body.distM || 0)} mi). Save it from the chat.`, 5000))
          .addTo(routeLayer);
      }
      if (m.kind === 'meet') meet = m.body && m.body.clear ? null : m;
    }
    drawMeet();
  }

  function drawMeet() {
    meetLayer.clearLayers();
    if (!meet) { $('meetChip').classList.add('hidden'); return; }
    const b = meet.body;
    L.marker([b.lat, b.lng], {
      icon: L.divIcon({ className: 'meet-icon', html: `<div class="meet"><span class="meet-flag">${HD.I('flag')}</span><span class="mate-name">Meet: ${esc(b.name)}</span></div>`, iconSize: [36, 36], iconAnchor: [10, 34] }),
      zIndexOffset: 800, title: 'Meeting point: ' + b.name
    }).on('click', () => toast(`Meeting point: ${b.name} (set by ${meet.name})${distText(b)}`, 5000)).addTo(meetLayer);
    updateMeetChip();
  }
  function distText(b) {
    const me = opts.getMyPos && opts.getMyPos();
    if (!me) return '';
    const d = HD.Stats.haversine(me, b) / 1609.344;
    return ` · ${d < 0.1 ? Math.round(d * 5280) + ' ft' : d.toFixed(2) + ' mi'} away`;
  }
  function updateMeetChip() {
    if (!meet || !HD.Group.current) { $('meetChip').classList.add('hidden'); return; }
    $('meetText').textContent = `Meet: ${meet.body.name}${distText(meet.body)}`;
    $('meetChip').classList.remove('hidden');
  }

  function init(o) {
    opts = o;
    routeLayer = L.layerGroup().addTo(o.map);
    meetLayer = L.layerGroup().addTo(o.map);
    o.layersControl.addOverlay(routeLayer, 'Shared routes');
    HD.Chat.onMessage((m) => { if (m.kind === 'route' || m.kind === 'meet') redraw(); });
    document.addEventListener('hd:msgsreset', redraw);
    document.addEventListener('hd:groupchange', () => setTimeout(redraw, 0));
    $('meetText').addEventListener('click', () => { if (meet) HD.Chat.showOnMap(meet.body.lat, meet.body.lng); });
    let clearArmed = false;
    $('meetClear').addEventListener('click', () => {
      if (!clearArmed) { clearArmed = true; $('meetClear').textContent = 'Clear?'; setTimeout(() => { clearArmed = false; $('meetClear').textContent = '✕'; }, 3000); return; }
      clearArmed = false; $('meetClear').textContent = '✕'; clearMeet();
    });
    setInterval(updateMeetChip, 15000);
    redraw();
  }

  return { init, shareHike, shareWaypoint, setMeet, card, summary, action, simplifyToLimit, get meet() { return meet; } };
})();
