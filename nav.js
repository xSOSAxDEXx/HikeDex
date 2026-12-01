/* HikeDex — Active hike: a GPS-style screen for when you're on the trail.
   - Start sheet: just record, or pick a saved route / past hike to follow
   - Map locked on you with a heading arrow; compass button switches north-up ⇄ turns-with-you
   - "You're on: Blue Trail" and "Junction in 0.2 mi: ↗ Red Trail", from OpenStreetMap trail data
     saved at the start of the hike (works offline after that)
   - Route progress (done / left / % / climb left / ETA), off-route warning with an arrow back,
     mini elevation profile with a "you are here" dot, big stats and big buttons.
   Trail data © OpenStreetMap contributors (Overpass API).                                            */
window.HD = window.HD || {};

HD.Nav = (() => {
  'use strict';

  const OVERPASS = 'https://overpass-api.de/api/interpreter';
  const CACHE = 'offline-navtrails';          // "offline-" caches survive app updates
  const MI = 1609.344, FT = 3.28084, R = 6371000, RAD = Math.PI / 180;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };
  const ftStr = (m) => Math.round(m * FT).toLocaleString();
  const distStr = (m) => m < 305 ? `${Math.round(m * FT / 10) * 10} ft` : `${(m / MI).toFixed(m < 16000 ? 2 : 1)} mi`;
  const norm = (a) => ((a % 360) + 540) % 360 - 180;            // → -180…180
  const hav = (a, b) => HD.Stats.haversine(a, b);
  function bearing(a, b) {
    const y = Math.sin((b.lng - a.lng) * RAD) * Math.cos(b.lat * RAD);
    const x = Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((b.lng - a.lng) * RAD);
    return (Math.atan2(y, x) / RAD + 360) % 360;
  }
  function arrowFor(rel) {                                        // relative angle → arrow
    const a = norm(rel), s = Math.abs(a);
    if (s <= 25) return '↑';
    if (s <= 70) return a > 0 ? '↗' : '↖';
    if (s <= 120) return a > 0 ? '→' : '←';
    if (s <= 160) return a > 0 ? '↘' : '↙';
    return '↓';
  }
  const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const compassWord = (b) => COMPASS[Math.round(b / 45) % 8];

  // Point-to-segment in a flat local frame (fine at trail scale)
  function segDist(p, a, b) {
    const kx = Math.cos(p.lat * RAD) * 111320, ky = 110540;
    const ax = (a[1] - p.lng) * kx, ay = (a[0] - p.lat) * ky, bx = (b[1] - p.lng) * kx, by = (b[0] - p.lat) * ky;
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    let t = L2 ? -(ax * dx + ay * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
    const x = ax + t * dx, y = ay + t * dy;
    return { d: Math.sqrt(x * x + y * y), t };
  }

  let o = {};                    // { map, toast, recorder, track, getPos, start, pauseResume, finish, mark }
  let active = false;            // GPS screen showing
  let facing = load('hd:navFacing', 'heading');   // 'heading' (turns with you) | 'north'
  let following = true;
  let heading = null, compassAt = 0, applied = { h: null, t: 0 };
  let arrow = null, routeLine = null, raf = 0, prevLL = null;
  let route = null;              // { id, name, pts:[{lat,lng,ele}], cum:[], total, gainPre:[], gainTotal, idx, off, offN, ended }
  let trails = null;             // { at, bounds, ways:[{id,label,also,c,bb,cum}], nodes:Map }
  let onWay = null;              // { w, dist, s, dir, cand, candN, missN }
  let selRoute = null;           // route picked in the start sheet
  let liveProfile = [];          // [distM, eleM] of the current hike, when not following a route
  const toast = (m, ms) => o.toast(m, ms);

  // ======================================================================
  // Trail data (OpenStreetMap paths) — downloaded once, kept for offline
  // ======================================================================
  const key = (ll) => ll[0].toFixed(6) + ',' + ll[1].toFixed(6);

  function index(raw) {
    const ways = raw.ways.map((w) => {
      const c = [];
      for (let i = 0; i < w.c.length; i += 2) c.push([w.c[i], w.c[i + 1]]);
      let s = 90, n = -90, we = 180, e = -180;
      const cum = [0];
      c.forEach((p, i) => {
        s = Math.min(s, p[0]); n = Math.max(n, p[0]); we = Math.min(we, p[1]); e = Math.max(e, p[1]);
        if (i) cum.push(cum[i - 1] + hav({ lat: c[i - 1][0], lng: c[i - 1][1] }, { lat: p[0], lng: p[1] }));
      });
      return { id: w.i, label: w.n, also: w.a || '', c, cum, bb: [s, we, n, e] };
    });
    const nodes = new Map();
    ways.forEach((w, wi) => w.c.forEach((p, i) => {
      const k = key(p); if (!nodes.has(k)) nodes.set(k, []); nodes.get(k).push({ w: wi, i });
    }));
    return { at: raw.at, bounds: raw.bounds, ways, nodes };
  }

  async function loadCachedTrails() {
    try {
      const r = await (await caches.open(CACHE)).match('trails.json');
      if (r) trails = index(await r.json());
    } catch (e) { console.warn('trail data', e); }
  }

  const covers = (b, ll) => b && ll && ll.lat > b.s && ll.lat < b.n && ll.lng > b.w && ll.lng < b.e;
  function areaKm2(b) { return (b.n - b.s) * 111.13 * (b.e - b.w) * 111.32 * Math.cos(((b.n + b.s) / 2) * RAD); }
  function boxAround(ll, km) { const dl = km / 111.13, dn = km / (111.32 * Math.cos(ll.lat * RAD)); return { s: ll.lat - dl, n: ll.lat + dl, w: ll.lng - dn, e: ll.lng + dn }; }

  /** The area we want trail names for: the route (plus a margin), or ~4 km around you. */
  function wantedBox(r, ll) {
    if (r && r.pts.length) {
      let s = 90, n = -90, w = 180, e = -180;
      for (const p of r.pts) { s = Math.min(s, p.lat); n = Math.max(n, p.lat); w = Math.min(w, p.lng); e = Math.max(e, p.lng); }
      const m = 0.5 / 111.13;
      const b = { s: s - m, n: n + m, w: w - m * 1.4, e: e + m * 1.4 };
      if (areaKm2(b) <= 400) return b;
      return boxAround({ lat: r.pts[0].lat, lng: r.pts[0].lng }, 6);   // very long route: around its start
    }
    return ll ? boxAround(ll, 4) : null;
  }
  function trailsCover(b) { return trails && trails.bounds && b && b.s >= trails.bounds.s && b.n <= trails.bounds.n && b.w >= trails.bounds.w && b.e <= trails.bounds.e; }

  async function fetchTrails(b) {
    const bb = `${b.s.toFixed(5)},${b.w.toFixed(5)},${b.n.toFixed(5)},${b.e.toFixed(5)}`;
    const q = `[out:json][timeout:30];
way["highway"~"^(path|footway|track|bridleway|steps)$"](${bb})->.w;
.w out tags geom qt;
rel(bw.w)["route"~"^(hiking|foot)$"];
out body qt;`;
    const r = await fetch(OVERPASS, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    if (!r.ok) throw new Error(r.status === 429 || r.status >= 502 ? 'busy' : 'HTTP ' + r.status);
    const els = (await r.json()).elements || [];
    const relNames = new Map();                      // way id -> [route names]
    for (const e of els) if (e.type === 'relation' && e.tags) {
      const nm = e.tags.name || e.tags.ref; if (!nm) continue;
      for (const m of e.members || []) if (m.type === 'way') { if (!relNames.has(m.ref)) relNames.set(m.ref, []); relNames.get(m.ref).push(nm); }
    }
    const ways = [];
    for (const e of els) {
      if (e.type !== 'way' || !e.geometry || e.geometry.length < 2) continue;
      const t = e.tags || {};
      if (t.footway === 'sidewalk' || t.footway === 'crossing' || t.access === 'private') continue;
      const rels = [...new Set(relNames.get(e.id) || [])];
      const label = t.name || rels[0] || (t.highway === 'track' ? 'Unnamed track' : t.highway === 'steps' ? 'Steps' : 'Unnamed path');
      const also = rels.filter((x) => x !== label).join(' · ');
      const c = []; for (const g of e.geometry) c.push(+g.lat.toFixed(6), +g.lon.toFixed(6));
      ways.push({ i: e.id, n: label, a: also || undefined, c });
    }
    const raw = { at: Date.now(), bounds: b, ways };
    try { await (await caches.open(CACHE)).put('trails.json', new Response(JSON.stringify(raw), { headers: { 'Content-Type': 'application/json' } })); } catch { /* storage full */ }
    trails = index(raw);
    onWay = null;
    return ways.length;
  }

  async function ensureTrails(r, ll, quiet) {
    const b = wantedBox(r, ll);
    if (!b) return;
    if (trailsCover(b) && Date.now() - trails.at < 60 * 86400000) { setTrailStatus(); return; }
    if (!navigator.onLine) { if (!quiet) toast('No signal — trail names aren’t saved for this area. Load them before you leave signal next time.', 6000); setTrailStatus(); return; }
    setTrailStatus('loading');
    try {
      const n = await fetchTrails(b);
      if (!quiet) toast(`Trail names saved for this area (${n} paths) — works offline now`, 3500);
    } catch (e) {
      console.warn(e);
      if (!quiet) toast(e.message === 'busy' ? 'The trail-name server is busy — try again from the start screen in a minute.' : 'Couldn’t load trail names. You can still record and follow routes.', 5000);
    }
    setTrailStatus();
  }

  function setTrailStatus(state) {
    const el = $('navTrailStatus'); if (!el) return;
    const ll = o.getPos();
    const b = wantedBox(selRoute, ll);
    if (state === 'loading') el.textContent = 'Loading trail names…';
    else if (trailsCover(b) || (trails && covers(trails.bounds, ll) && !selRoute)) el.textContent = `✓ Trail names saved for this area (${trails.ways.length} paths)`;
    else el.textContent = navigator.onLine ? 'Trail names will download when you start (about 5 seconds)' : 'No signal: trail names unavailable for this area';
  }

  // ---------- Where am I on the trail network? ----------
  function nearestWay(ll) {
    if (!trails) return null;
    const m = 0.0006;                                 // ~60 m
    let best = null;
    trails.ways.forEach((w, wi) => {
      if (ll.lat < w.bb[0] - m || ll.lat > w.bb[2] + m || ll.lng < w.bb[1] - m * 1.4 || ll.lng > w.bb[3] + m * 1.4) return;
      for (let i = 0; i < w.c.length - 1; i++) {
        const r = segDist(ll, w.c[i], w.c[i + 1]);
        if (!best || r.d < best.dist) best = { w: wi, dist: r.d, s: w.cum[i] + r.t * (w.cum[i + 1] - w.cum[i]) };
      }
    });
    return best;
  }
  function distToWay(ll, wi) {
    const w = trails.ways[wi]; let best = null;
    for (let i = 0; i < w.c.length - 1; i++) {
      const r = segDist(ll, w.c[i], w.c[i + 1]);
      if (!best || r.d < best.dist) best = { w: wi, dist: r.d, s: w.cum[i] + r.t * (w.cum[i + 1] - w.cum[i]) };
    }
    return best;
  }

  function updateOnWay(ll, acc) {
    if (!trails) { onWay = null; return; }
    const thr = Math.max(15, Math.min(35, (acc || 10) * 1.2));
    const best = nearestWay(ll);
    if (onWay) {
      const cur = distToWay(ll, onWay.w);
      if (cur.dist <= thr + 10 && (!best || best.w === onWay.w || best.dist > cur.dist - 6)) {
        const d = cur.s - onWay.s;
        if (Math.abs(d) > 2) onWay.dir = d > 0 ? 1 : -1;
        onWay.s = cur.s; onWay.dist = cur.dist; onWay.missN = 0; onWay.cand = null;
        return;
      }
    }
    if (best && best.dist <= thr) {
      if (onWay && onWay.cand === best.w) onWay.candN++;
      const switchNow = !onWay || (onWay.cand === best.w && onWay.candN >= 1);
      if (switchNow) {
        const w = trails.ways[best.w];
        let dir = 1;
        if (heading != null && w.c.length > 1) {        // guess direction from where you're facing
          const i = Math.min(w.c.length - 2, w.cum.findIndex((x) => x >= best.s) - 1 < 0 ? 0 : w.cum.findIndex((x) => x >= best.s) - 1);
          const b = bearing({ lat: w.c[i][0], lng: w.c[i][1] }, { lat: w.c[i + 1][0], lng: w.c[i + 1][1] });
          dir = Math.abs(norm(heading - b)) <= 90 ? 1 : -1;
        }
        onWay = { w: best.w, dist: best.dist, s: best.s, dir, cand: null, candN: 0, missN: 0 };
      } else if (onWay) { onWay.cand = best.w; onWay.candN = 0; }
      return;
    }
    if (onWay && ++onWay.missN >= 3) onWay = null;    // a few fixes away from every path → off trail
  }

  const branchesAt = (k) => (trails.nodes.get(k) || []).reduce((s, e) => s + ((e.i === 0 || e.i === trails.ways[e.w].c.length - 1) ? 1 : 2), 0);

  /** Walk ahead along the trail you're on (through simple way splits) to the next junction, up to 1 mile. */
  function lookAhead(ll) {
    if (!onWay || !trails) return null;
    let wi = onWay.w, w = trails.ways[wi], dir = onWay.dir || 1;
    let i = dir > 0 ? w.cum.findIndex((x) => x > onWay.s + 1) : (() => { for (let j = w.cum.length - 1; j >= 0; j--) if (w.cum[j] < onWay.s - 1) return j; return -1; })();
    if (i < 0) i = dir > 0 ? w.c.length - 1 : 0;
    let dist = 0, prev = [ll.lat, ll.lng], prevNode = null;
    const seen = new Set([wi]);
    for (let hop = 0; hop < 30; hop++) {
      for (; i >= 0 && i < w.c.length; i += dir) {
        const p = w.c[i];
        dist += hav({ lat: prev[0], lng: prev[1] }, { lat: p[0], lng: p[1] });
        if (dist > MI) return null;
        const k = key(p);
        if (branchesAt(k) >= 3) return { dist, k, ll: p, from: prevNode || prev, wi, prevIdx: i - dir };
        prevNode = prev = p;
      }
      // End of this piece of trail: carry on only if exactly one other piece continues from here
      const endP = w.c[dir > 0 ? w.c.length - 1 : 0];
      const others = (trails.nodes.get(key(endP)) || []).filter((e) => e.w !== wi);
      if (others.length !== 1 || seen.has(others[0].w)) return null;
      const e = others[0], nw = trails.ways[e.w];
      if (e.i !== 0 && e.i !== nw.c.length - 1) return null;
      wi = e.w; w = nw; seen.add(wi);
      dir = e.i === 0 ? 1 : -1; i = e.i + dir;
    }
    return null;
  }

  /** Describe the trails leaving a junction, relative to the way you're walking. */
  function describeJunction(j) {
    const jl = { lat: j.ll[0], lng: j.ll[1] };
    const travel = bearing({ lat: j.from[0], lng: j.from[1] }, jl);
    const cur = trails.ways[j.wi];
    const out = [];
    for (const e of trails.nodes.get(j.k) || []) {
      const w = trails.ways[e.w];
      for (const d of [-1, 1]) {
        let i = e.i + d;
        if (i < 0 || i >= w.c.length) continue;
        if (e.w === j.wi && i === j.prevIdx) continue;                  // the way you came from
        let acc = 0, p = w.c[e.i];
        while (i >= 0 && i < w.c.length) {                               // look ~25 m down the branch
          acc += hav({ lat: p[0], lng: p[1] }, { lat: w.c[i][0], lng: w.c[i][1] }); p = w.c[i];
          if (acc >= 25) break; i += d;
        }
        const rel = norm(bearing(jl, { lat: p[0], lng: p[1] }) - travel);
        out.push({ label: w.label, rel, arrow: arrowFor(rel), cont: w.label === cur.label });
      }
    }
    // Drop a back-track duplicate of the trail you're on; sort left → right
    const seenLab = new Set();
    return out.sort((a, b) => a.rel - b.rel).filter((b) => { const k2 = b.label + b.arrow; if (seenLab.has(k2)) return false; seenLab.add(k2); return true; });
  }

  // ======================================================================
  // Route following
  // ======================================================================
  async function loadRoute(id) {
    const h = await HD.db.getHike(id);
    if (!h) return null;
    const raw = await HD.db.pointsFor(id);
    const dem = Array.isArray(h.demEle) && h.demEle.length === raw.length ? h.demEle : null;
    const pts = raw.map((p, i) => ({ lat: p.lat, lng: p.lng, ele: dem ? dem[i] : (p.alt == null ? null : p.alt) }));
    if (pts.length < 2) return null;
    const cum = [0], gainPre = [0];
    let g = 0, ref = pts[0].ele;
    for (let i = 1; i < pts.length; i++) {
      cum.push(cum[i - 1] + hav(pts[i - 1], pts[i]));
      const e = pts[i].ele;
      if (e != null && ref != null) { if (e - ref >= 3) { g += e - ref; ref = e; } else if (ref - e >= 3) ref = e; }
      else if (e != null) ref = e;
      gainPre.push(g);
    }
    return { id, name: h.name, kind: h.kind, pts, cum, total: cum[cum.length - 1], gainPre, gainTotal: g,
             hasEle: pts.some((p) => p.ele != null), idx: null, off: false, offN: 0, ended: false, at: null };
  }

  function matchRoute(ll) {
    const r = route, n = r.pts.length;
    const scan = (a, b) => {
      let best = null;
      for (let i = a; i < b; i++) {
        const s = segDist(ll, [r.pts[i].lat, r.pts[i].lng], [r.pts[i + 1].lat, r.pts[i + 1].lng]);
        if (!best || s.d < best.d) best = { i, d: s.d, t: s.t };
      }
      return best;
    };
    let m = r.idx == null ? null : scan(Math.max(0, r.idx - 40), Math.min(n - 1, r.idx + 250));
    if (!m || m.d > 80) { const g = scan(0, n - 1); if (!m || g.d < m.d - 20) m = g; }
    r.idx = m.i;
    const s = r.cum[m.i] + m.t * (r.cum[m.i + 1] - r.cum[m.i]);
    return { ...m, s };
  }

  function setRouteLine() {
    if (routeLine) { routeLine.remove(); routeLine = null; }
    if (!route) return;
    const ll = route.pts.map((p) => [p.lat, p.lng]);
    routeLine = L.layerGroup([
      L.polyline(ll, { color: '#fff', weight: 9, opacity: 0.9, interactive: false }),
      L.polyline(ll, { color: '#7b3fe4', weight: 5, opacity: 0.95, interactive: false })
    ]).addTo(o.map);
    o.track.bringToFront && o.track.bringToFront();
  }

  // ======================================================================
  // Heading (compass) and map rotation
  // ======================================================================
  function feedHeading(h) {
    h = (h + 360) % 360;
    heading = heading == null ? h : (heading + norm(h - heading) * 0.25 + 360) % 360;
  }
  function onOrient(e) {
    let h = null;
    if (e.webkitCompassHeading != null) h = e.webkitCompassHeading;
    else if ((e.absolute || e.type === 'deviceorientationabsolute') && e.alpha != null) h = 360 - e.alpha;
    if (h == null) return;
    h += (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    compassAt = Date.now();
    feedHeading(h);
  }
  function listenCompass(on) {
    const fn = on ? 'addEventListener' : 'removeEventListener';
    window[fn]('deviceorientationabsolute', onOrient);
    window[fn]('deviceorientation', onOrient);
  }

  function setMapRotation(deg) {
    const el = o.map.getContainer();
    if (deg == null) {
      if (el.classList.contains('rotating')) {
        el.classList.remove('rotating');
        Object.assign(el.style, { width: '', height: '', left: '', top: '', right: '', bottom: '', transform: '' });
        o.map.invalidateSize({ pan: false });
      }
      return;
    }
    if (!el.classList.contains('rotating')) {
      const W = window.innerWidth, H = window.innerHeight, D = Math.ceil(Math.hypot(W, H));
      el.classList.add('rotating');
      Object.assign(el.style, { width: D + 'px', height: D + 'px', left: (W - D) / 2 + 'px', top: (H - D) / 2 + 'px', right: 'auto', bottom: 'auto' });
      o.map.invalidateSize({ pan: false });
    }
    el.style.transform = `rotate(${-deg}deg)`;
  }

  function ensureArrow(ll) {
    if (!arrow) {
      arrow = L.marker(ll, { interactive: false, keyboard: false, zIndexOffset: 1000,
        icon: L.divIcon({ className: 'nav-arrow-wrap', iconSize: [44, 44], iconAnchor: [22, 22], html: '<div class="nav-arrow"><svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="13" fill="#2b7cff" stroke="#fff" stroke-width="3"/><path d="M22 3 L31 19 L22 15 L13 19 Z" fill="#2b7cff" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/></svg></div>' })
      }).addTo(o.map);
    } else arrow.setLatLng(ll);
  }

  /** Middle of the map area you can actually see (between the top boxes and the bottom panel). */
  function visibleMiddleY() {
    let top = 0;
    for (const id of ['navTop', 'navJunction', 'navOff']) {
      const el = $(id); if (el && !el.classList.contains('hidden')) top = Math.max(top, el.getBoundingClientRect().bottom);
    }
    const bot = $('navBottom').getBoundingClientRect().top || window.innerHeight;
    return bot > top + 40 ? (top + bot) / 2 : window.innerHeight / 2;
  }

  function centerOn(ll, animate) {
    if (!following || !ll) return;
    const z = o.map.getZoom();
    // The map's middle is the screen's middle; shift it so YOUR dot lands in the middle of the visible area
    const dy = visibleMiddleY() - window.innerHeight / 2;           // + = dot below screen middle
    const h = facing === 'heading' && heading != null ? heading * RAD : 0;
    const p = o.map.project([ll.lat, ll.lng], z);
    const c = o.map.unproject(p.add([dy * Math.sin(h), -dy * Math.cos(h)]), z);
    o.map.setView(c, z, { animate: !!animate && !h });
  }

  function placeRecenter() {
    const b = $('navBottom').getBoundingClientRect();
    $('navRecenter').style.bottom = (window.innerHeight - b.top + 12) + 'px';
  }
  function setCollapsed(on) {
    $('navBottom').classList.toggle('collapsed', on); save('hd:navCollapsed', on);
    $('navToggle').setAttribute('aria-label', on ? 'Show stats panel' : 'Hide stats panel');
    placeRecenter();
    requestAnimationFrame(() => centerOn(o.getPos()));
  }

  function frame() {
    if (!active) { raf = 0; return; }
    raf = requestAnimationFrame(frame);
    if (heading == null) return;
    const now = performance.now();
    if (applied.h != null && Math.abs(norm(heading - applied.h)) < 1) return;
    if (now - applied.t < 66) return;                                 // ~15 updates a second is plenty
    applied = { h: heading, t: now };
    const a = arrow && arrow.getElement() && arrow.getElement().querySelector('.nav-arrow');
    if (a) a.style.transform = `rotate(${heading}deg)`;
    $('navNeedle').style.transform = `rotate(${facing === 'heading' ? -heading : 0}deg)`;
    if (facing === 'heading') { setMapRotation(heading); centerOn(o.getPos()); }
    renderOffArrow();
  }

  function setFacing(f) {
    facing = f; save('hd:navFacing', f);
    $('navFacingBtn').classList.toggle('heading', f === 'heading');
    $('navFacingLbl').textContent = f === 'heading' ? 'Heading up' : 'North up';
    if (f === 'north') setMapRotation(null);
    else if (heading == null) toast('Turn-with-you needs the compass — hold the phone flat and walk a few steps', 4000);
    syncDrag();
    applied.h = null;
    following = true; $('navRecenter').classList.add('hidden');
    centerOn(o.getPos());
  }

  // Dragging works in north-up; in turn-with-you the map stays locked on you (pinch still zooms)
  function syncDrag() {
    const m = o.map;
    if (active && facing === 'heading') { m.dragging.disable(); m.doubleClickZoom.disable(); }
    else { m.dragging.enable(); m.doubleClickZoom.enable(); }
    m.options.touchZoom = active ? 'center' : true;
  }

  // ======================================================================
  // GPS fixes
  // ======================================================================
  function onPosition(p) {
    const c = p.coords, ll = { lat: c.latitude, lng: c.longitude };
    // Without a compass, use the direction you're moving
    if (Date.now() - compassAt > 3000) {
      if (c.heading != null && !isNaN(c.heading) && (c.speed || 0) > 0.7) feedHeading(c.heading);
      else if (prevLL && hav(prevLL, ll) > 8) { feedHeading(bearing(prevLL, ll)); prevLL = ll; }
    }
    if (!prevLL || hav(prevLL, ll) > 8) prevLL = ll;

    if (route) {
      const m = matchRoute(ll);
      route.at = m;
      const lim = Math.max(45, (c.accuracy || 10) * 1.5);
      if (m.d > lim) { if (++route.offN >= 3 && !route.off) { route.off = true; if (navigator.vibrate) navigator.vibrate([250, 120, 250]); } }
      else if (m.d < 30) { route.off = false; route.offN = 0; }
      if (!route.ended && route.total - m.s < 30 && route.total > 200 && !route.off) { route.ended = true; toast('You’ve reached the end of the route', 5000); }
    }
    updateOnWay(ll, c.accuracy);

    if (o.recorder.state === 'recording' && !route) {
      const st = o.recorder.stats, last = liveProfile[liveProfile.length - 1];
      if (st.eleNow != null && (!last || st.distM - last[0] >= 10)) liveProfile.push([st.distM, st.eleNow]);
    }
    if (!active) return;
    ensureArrow([ll.lat, ll.lng]);
    centerOn(ll);
    render();
  }

  // ======================================================================
  // Screen
  // ======================================================================
  function eta(remainM, climbM) {
    const st = o.recorder.stats;
    let ms;
    if (st.movingMs > 15 * 60000 && st.distM > 800) ms = remainM / (st.distM / st.movingMs);           // your pace so far
    else ms = (remainM / MI) * 30 * 60000 + (climbM * FT / 1000) * 30 * 60000;                          // book time: 2 mph + 30 min / 1,000 ft
    const h = Math.floor(ms / 3600000), m = Math.round((ms % 3600000) / 60000);
    return { at: new Date(Date.now() + ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }), dur: h ? `${h}h ${m}m` : `${m} min` };
  }

  function renderOffArrow() {
    if (!route || !route.off || !route.at) return;
    const pos = o.getPos(); if (!pos) return;
    const a = route.pts[route.at.i], b = route.pts[route.at.i + 1], t = route.at.t;
    const target = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
    const brg = bearing(pos, target);
    const screenAngle = facing === 'heading' && heading != null ? brg - heading : brg;
    $('navOffArrow').style.transform = `rotate(${screenAngle}deg)`;
    $('navOffText').textContent = `Off route · ${distStr(route.at.d)} · route is to the ${compassWord(brg)}`;
  }

  function render() {
    if (!active) return;
    const rec = o.recorder, st = rec.stats, pos = o.getPos();
    // Trail banner
    if (onWay && trails) {
      const w = trails.ways[onWay.w];
      $('navOnLabel').textContent = 'You’re on';
      $('navOnName').textContent = w.label;
      $('navOnAlso').textContent = w.also;
      const j = pos && lookAhead(pos);
      if (j) {
        const br = describeJunction(j);
        $('navJunction').innerHTML = `<b>${j.dist < 20 ? 'At junction' : 'Junction in ' + esc(distStr(j.dist))}</b> ` +
          br.map((b) => `<span class="nav-br${b.cont ? ' cont' : ''}"><i>${b.arrow}</i>${esc(b.label)}</span>`).join('');
        $('navJunction').classList.remove('hidden');
      } else $('navJunction').classList.add('hidden');
    } else {
      $('navOnLabel').textContent = trails ? (pos ? 'Not on a mapped trail' : 'Waiting for GPS…') : 'Trail names';
      $('navOnName').textContent = trails ? '' : 'not loaded for this area';
      $('navOnAlso').textContent = '';
      $('navJunction').classList.add('hidden');
    }
    // Off-route
    $('navOff').classList.toggle('hidden', !(route && route.off));
    renderOffArrow();
    // Route progress
    $('navProg').classList.toggle('hidden', !route);
    if (route) {
      const s = route.at ? route.at.s : 0, left = Math.max(0, route.total - s);
      const climb = route.hasEle && route.at ? Math.max(0, route.gainTotal - (route.gainPre[route.at.i] || 0)) : null;
      const e = eta(left, climb || 0);
      $('navProgName').textContent = route.name;
      $('navProgBar').style.width = (route.total ? Math.min(100, s / route.total * 100) : 0).toFixed(1) + '%';
      $('navProgDone').textContent = `${(s / MI).toFixed(2)} of ${(route.total / MI).toFixed(2)} mi · ${Math.round(route.total ? s / route.total * 100 : 0)}%`;
      $('navProgLeft').textContent = `${(left / MI).toFixed(2)} mi left` + (climb != null ? ` · ↑ ${ftStr(climb)} ft to climb` : '') + ` · ETA ${e.at} (${e.dur})`;
    }
    // Stats
    $('nDist').textContent = (st.distM / MI).toFixed(2);
    $('nMoving').textContent = fmtDur(st.movingMs);
    $('nGain').textContent = ftStr(st.gainM);
    $('nEle').textContent = st.eleNow == null ? (pos && pos.alt != null ? ftStr(pos.alt) : '–') : ftStr(st.eleNow);
    const paused = rec.state === 'paused';
    $('navStatus').textContent = rec.state === 'idle' ? 'Not recording' : paused ? 'Paused' : '● Recording · ' + fmtDur(rec.elapsedMs());
    $('navStatus').classList.toggle('paused', paused);
    const pk = paused ? 'r' : 'p';
    if ($('navPause').dataset.k !== pk) { $('navPause').dataset.k = pk; $('navPause').innerHTML = paused ? HD.I('play') + ' Resume' : HD.I('pause') + ' Pause'; }
    $('navMini').textContent = `${(st.distM / MI).toFixed(2)} mi · ${fmtDur(st.movingMs)} moving · ↑ ${ftStr(st.gainM)} ft` +
      (route && route.at ? ` · ${(Math.max(0, route.total - route.at.s) / MI).toFixed(2)} mi left` : '');
    placeRecenter();
    drawProfile();
  }
  const fmtDur = (ms) => { const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

  function drawProfile() {
    const cv = $('navProfile'), wrap = cv.parentElement;
    let xs, ys, here = null;
    if (route && route.hasEle) {
      xs = route.cum; ys = route.pts.map((p) => p.ele);
      if (route.at) here = route.at.s;
    } else if (liveProfile.length > 1) {
      xs = liveProfile.map((p) => p[0]); ys = liveProfile.map((p) => p[1]); here = xs[xs.length - 1];
    }
    wrap.classList.toggle('hidden', !xs);
    if (!xs) return;
    const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
    if (!W) return;
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d'); g.scale(dpr, dpr);
    const vals = ys.filter((v) => v != null);
    let lo = Math.min(...vals), hi = Math.max(...vals); if (hi - lo < 30) { hi += 15; lo -= 15; }
    const X = (d) => (d / (xs[xs.length - 1] || 1)) * (W - 8) + 4, Y = (e) => H - 6 - ((e - lo) / (hi - lo)) * (H - 14);
    const path = (until) => { g.beginPath(); let started = false;
      for (let i = 0; i < xs.length; i++) { if (ys[i] == null) continue; if (until != null && xs[i] > until) break;
        if (!started) { g.moveTo(X(xs[i]), H); g.lineTo(X(xs[i]), Y(ys[i])); started = true; } else g.lineTo(X(xs[i]), Y(ys[i])); }
      return started; };
    g.fillStyle = 'rgba(123,63,228,0.18)'; if (path()) { g.lineTo(X(Math.min(xs[xs.length - 1], 1e12)), H); g.fill(); }
    if (here != null) { g.fillStyle = 'rgba(46,90,63,0.55)'; if (path(here)) { g.lineTo(X(here), H); g.fill(); } }
    if (here != null) {
      let e = null; for (let i = 0; i < xs.length; i++) { if (ys[i] != null) e = ys[i]; if (xs[i] >= here) break; }
      if (e != null) { g.fillStyle = '#2b7cff'; g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.beginPath(); g.arc(X(here), Y(e), 5.5, 0, 7); g.fill(); g.stroke(); }
    }
    $('navProfLo').textContent = ftStr(lo) + ' ft'; $('navProfHi').textContent = ftStr(hi) + ' ft';
  }

  // ---------- Start sheet ----------
  async function openSheet(preId) {
    const all = (await HD.db.allHikes()).filter((h) => h.status === 'saved');
    const routes = all.filter((h) => h.kind === 'route').sort((a, b) => b.startedAt - a.startedAt);
    const hikes = all.filter((h) => h.kind !== 'route').sort((a, b) => b.startedAt - a.startedAt).slice(0, 25);
    const row = (h) => `<label class="nav-opt"><input type="radio" name="navRoute" value="${esc(h.id)}"${h.id === preId ? ' checked' : ''}>
      <span><b>${esc(h.name)}</b><span class="dlabel">${(h.stats.distM / MI).toFixed(1)} mi · ↑ ${ftStr(h.stats.gainM || 0)} ft${h.kind === 'route' ? '' : ' · hiked ' + new Date(h.startedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span></span></label>`;
    $('navSheetList').innerHTML =
      `<label class="nav-opt"><input type="radio" name="navRoute" value=""${preId ? '' : ' checked'}><span><b>Just record</b><span class="dlabel">No route — trail names still show</span></span></label>` +
      (routes.length ? '<h3>Saved routes</h3>' + routes.map(row).join('') : '') +
      (hikes.length ? '<h3>Follow a past hike</h3>' + hikes.map(row).join('') : '') +
      (!routes.length ? '<p class="dlabel nav-tip">Tip: save routes from trail search in Explore, from a group chat, or import a GPX in Log.</p>' : '');
    $('navSheet').classList.remove('hidden');
    await pickRoute(preId || '');
  }
  async function pickRoute(id) {
    selRoute = id ? await loadRoute(id) : null;
    if (selRoute) {
      setRouteLineFor(selRoute);
      const pos = o.getPos(), d0 = pos ? hav(pos, selRoute.pts[0]) : null;
      $('navSheetInfo').textContent = `${(selRoute.total / MI).toFixed(1)} mi` + (selRoute.hasEle ? ` · ↑ ${ftStr(selRoute.gainTotal)} ft` : '') +
        (d0 != null ? ` · start is ${distStr(d0)} from you` : '');
      o.map.fitBounds(L.latLngBounds(selRoute.pts.map((p) => [p.lat, p.lng])), { padding: [40, 40] });
      following = false;
    } else {
      setRouteLineFor(null);
      $('navSheetInfo').textContent = '';
      following = true; centerOn(o.getPos());
    }
    setTrailStatus();
  }
  function setRouteLineFor(r) { const keep = route; route = r; setRouteLine(); route = keep; }

  async function startFromSheet() {
    const btn = $('navGo'); btn.disabled = true;
    try {
      const r = selRoute;
      if (o.recorder.state === 'idle') { const ok = await o.start(); if (ok === false) return; }
      route = r; selRoute = null; liveProfile = [];
      if (route) { route.idx = null; route.off = false; route.offN = 0; route.ended = false; route.at = null; save('hd:navRoute', route.id); }
      else localStorage.removeItem('hd:navRoute');
      setRouteLine();
      $('navSheet').classList.add('hidden');
      following = true; o.map.setZoom(16);
      centerOn(o.getPos());
      render();
      ensureTrails(route, o.getPos());
    } finally { btn.disabled = false; }
  }

  // ---------- Show / hide ----------
  async function show(arg) {
    const wasActive = active;
    active = true;
    document.body.classList.add('nav');
    $('navHud').classList.remove('hidden');
    listenCompass(true);
    syncDrag();
    if (!raf) raf = requestAnimationFrame(frame);
    o.ensureGps();
    $('navFacingBtn').classList.toggle('heading', facing === 'heading');
    $('navFacingLbl').textContent = facing === 'heading' ? 'Heading up' : 'North up';
    const pos = o.getPos();
    if (pos) ensureArrow([pos.lat, pos.lng]);
    if (o.recorder.state === 'idle') {
      openSheet(arg || '');
      if (!arg && pos) o.map.setView([pos.lat, pos.lng], Math.max(o.map.getZoom(), 15));
    } else {
      $('navSheet').classList.add('hidden');
      if (arg && (!route || route.id !== arg)) {                 // "Follow this route" during a hike
        route = await loadRoute(arg); setRouteLine(); save('hd:navRoute', arg);
        ensureTrails(route, pos, false);
      }
      if (!wasActive) { following = true; if (o.map.getZoom() < 15) o.map.setZoom(16); centerOn(pos); }
      if (!liveProfile.length && !route && o.recorder.hike) loadLiveProfile(o.recorder.hike.id);
    }
    render();
  }
  async function loadLiveProfile(id) {
    try {
      const pts = await HD.db.pointsFor(id); let d = 0, prev = null; const out = [];
      for (const p of pts) { if (prev) d += hav(prev, p); prev = p; if (p.alt != null && (!out.length || d - out[out.length - 1][0] >= 10)) out.push([d, p.alt]); }
      if (!liveProfile.length) liveProfile = out;
    } catch { /* ignore */ }
  }

  function hide() {
    if (!active) return;
    active = false;
    document.body.classList.remove('nav');
    $('navHud').classList.add('hidden');
    $('navSheet').classList.add('hidden');
    listenCompass(false);
    setMapRotation(null);
    if (arrow) { arrow.remove(); arrow = null; }
    if (o.recorder.state === 'idle') { route = null; setRouteLine(); }
    selRoute = null;
    syncDrag();
    applied.h = null;
  }

  /** Called when recording starts/stops/pauses. */
  function onRecorderChange() {
    if (o.recorder.state === 'idle' && route) { route = null; localStorage.removeItem('hd:navRoute'); setRouteLine(); }
    if (o.recorder.state === 'idle') liveProfile = [];
    render();
  }

  async function init(opts) {
    o = opts;
    await loadCachedTrails();
    // A hike recovered after the app closed: pick its route back up
    const rid = load('hd:navRoute', null);
    if (rid && o.recorder.state !== 'idle') { route = await loadRoute(rid); setRouteLine(); }

    $('navExit').addEventListener('click', () => history.back());
    $('navToggle').addEventListener('click', () => setCollapsed(!$('navBottom').classList.contains('collapsed')));
    if (load('hd:navCollapsed', false)) $('navBottom').classList.add('collapsed');
    // Tap the trail-name box to (re)load trail names for where you are
    $('navOn').addEventListener('click', () => { if (!onWay) ensureTrails(route, o.getPos()); });
    $('navFacingBtn').addEventListener('click', async () => {
      if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') {
        try { await DeviceOrientationEvent.requestPermission(); } catch { /* iPhone said no */ }
      }
      setFacing(facing === 'heading' ? 'north' : 'heading');
    });
    $('navRecenter').addEventListener('click', () => { following = true; $('navRecenter').classList.add('hidden'); centerOn(o.getPos(), true); });
    o.map.on('dragstart', () => { if (active) { following = false; $('navRecenter').classList.remove('hidden'); } });
    $('navPause').addEventListener('click', () => o.pauseResume());
    $('navFinish').addEventListener('click', () => o.finish());
    $('navMark').addEventListener('click', () => o.mark());
    $('navSheetList').addEventListener('change', (e) => { if (e.target.name === 'navRoute') pickRoute(e.target.value); });
    $('navGo').addEventListener('click', startFromSheet);
    $('navCancel').addEventListener('click', () => history.back());
    $('navLoadTrails').addEventListener('click', () => ensureTrails(selRoute, o.getPos() || (() => { const c = o.map.getCenter(); return { lat: c.lat, lng: c.lng }; })()));
    const fb = $('followRouteBtn');
    if (fb) fb.addEventListener('click', () => {
      const h = location.hash; if (h.startsWith('#/hike/')) location.hash = '#/go/' + h.slice(7);
    });
    setInterval(() => { if (active) render(); }, 1000);
    window.addEventListener('resize', () => { if (active && facing === 'heading' && o.map.getContainer().classList.contains('rotating')) { setMapRotation(null); applied.h = null; } });
  }

  return { init, show, hide, onPosition, onRecorderChange, render,
           get active() { return active; }, get route() { return route; },
           _lookAhead: lookAhead, _describe: describeJunction, _index: index, _setTrails: (raw) => { trails = index(raw); onWay = null; }, _onWay: () => onWay };
})();
