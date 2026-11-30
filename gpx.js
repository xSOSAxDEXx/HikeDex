/* HikeDex — Step 5: GPX import and export.
   GPX is the standard file format hiking/GPS apps use to swap tracks and waypoints
   (Gaia GPS, Garmin, AllTrails, Strava, CalTopo …).                              */
window.HD = window.HD || {};

HD.GPX = (() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  let toast = (m) => console.log(m);

  // Waypoint type ⇄ GPX symbol names (Garmin-style names most apps understand)
  const SYM = {
    trailhead: 'Trail Head', parking: 'Parking Area', summit: 'Summit', viewpoint: 'Scenic Area',
    water: 'Drinking Water', campsite: 'Campground', junction: 'Crossing', hazard: 'Danger Area', other: 'Flag, Blue'
  };
  const GUESS = [
    [/trail ?head/, 'trailhead'], [/parking|\blot\b|\bp\b/, 'parking'],
    [/summit|peak|mountain|\bmt\b|\btop\b/, 'summit'], [/scenic|view|vista|overlook|lookout/, 'viewpoint'],
    [/water|spring|stream|creek|brook|river|lake|pond|fountain/, 'water'],
    [/camp|shelter|lean-?to|tent|hut|cabin/, 'campsite'], [/junction|crossing|intersection|fork|jct/, 'junction'],
    [/danger|hazard|caution|warning|closed/, 'hazard']
  ];
  function guessType(sym, type, name) {
    const labels = Object.entries(HD.Waypoints.TYPES).find(([, t]) => t.label.toLowerCase() === (type || '').trim().toLowerCase());
    if (labels) return labels[0];                                   // our own export
    const text = `${sym || ''} ${type || ''} ${name || ''}`.toLowerCase();
    const hit = GUESS.find(([re]) => re.test(text));
    return hit ? hit[1] : 'other';
  }

  // ================= EXPORT =================
  const x = (s) => String(s == null ? '' : s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
  const iso = (t) => new Date(t).toISOString();
  const num = (v, d) => Number(v).toFixed(d);

  function wptXml(w) {
    const t = HD.Waypoints.typeOf(w.type);
    return `  <wpt lat="${num(w.lat, 7)}" lon="${num(w.lng, 7)}">\n` +
      (w.alt != null && isFinite(w.alt) ? `    <ele>${num(w.alt, 1)}</ele>\n` : '') +
      `    <time>${iso(w.createdAt)}</time>\n    <name>${x(w.name)}</name>\n` +
      (w.notes ? `    <desc>${x(w.notes)}</desc>\n` : '') +
      `    <sym>${x(SYM[w.type] || SYM.other)}</sym>\n    <type>${x(t.label)}</type>\n  </wpt>\n`;
  }

  function trkXml(hike, points) {
    const useDem = hike.eleSource === 'dem' && Array.isArray(hike.demEle) && hike.demEle.length === points.length;
    const isRoute = hike.kind === 'route';
    let out = `  <trk>\n    <name>${x(hike.name)}</name>\n    <type>hiking</type>\n`;
    let seg = null;
    points.forEach((p, i) => {
      if (p.seg !== seg) { if (seg !== null) out += '    </trkseg>\n'; out += '    <trkseg>\n'; seg = p.seg; }
      const e = useDem ? hike.demEle[i] : p.alt;
      out += `      <trkpt lat="${num(p.lat, 7)}" lon="${num(p.lng, 7)}">` +
        (e != null && isFinite(e) ? `<ele>${num(e, 1)}</ele>` : '') +
        (!isRoute && p.t ? `<time>${iso(p.t)}</time>` : '') + '</trkpt>\n';
    });
    if (seg !== null) out += '    </trkseg>\n';
    return out + '  </trk>\n';
  }

  function wrap(title, wpts, trks) {
    return `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<gpx version="1.1" creator="HikeDex" xmlns="http://www.topografix.com/GPX/1/1" ` +
      `xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ` +
      `xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">\n` +
      `  <metadata>\n    <name>${x(title)}</name>\n    <time>${iso(Date.now())}</time>\n  </metadata>\n` +
      wpts.join('') + trks.join('') + '</gpx>\n';
  }

  const safeName = (s) => String(s).replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'hike';

  /** Hand the file to the phone: share menu if allowed, otherwise save to Downloads. */
  async function deliver(fileName, xml) {
    const file = new File([xml], fileName, { type: 'application/gpx+xml' });
    if (navigator.canShare && navigator.share) {
      try {
        if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: fileName }); return 'shared'; }
      } catch (e) {
        if (e && e.name === 'AbortError') return 'cancelled';   // you closed the share menu
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = fileName;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
    return 'downloaded';
  }
  const deliveredMsg = (r, name) => r === 'shared' ? 'GPX shared' : r === 'cancelled' ? 'Export cancelled' : `Saved “${name}” to Downloads`;

  /** Build the GPX text for one hike (used by the detail page button and by tests). */
  async function hikeGpx(id) {
    const hike = await HD.db.getHike(id);
    const points = await HD.db.pointsFor(id);
    const wps = await HD.db.waypointsFor(id);
    return { hike, xml: wrap(hike.name, wps.map(wptXml), [trkXml(hike, points)]) };
  }

  async function exportHike(id) {
    try {
      const { hike, xml } = await hikeGpx(id);
      const name = `HikeDex - ${safeName(hike.name)}.gpx`;
      toast(deliveredMsg(await deliver(name, xml), name), 3500);
    } catch (e) { console.warn(e); toast('Export failed'); }
  }

  async function allGpx() {
    const hikes = (await HD.db.allHikes()).filter((h) => h.status === 'saved').sort((a, b) => a.startedAt - b.startedAt);
    const wps = (await HD.db.allWaypoints()).sort((a, b) => a.createdAt - b.createdAt);
    const trks = [];
    for (const h of hikes) trks.push(trkXml(h, await HD.db.pointsFor(h.id)));
    return { xml: wrap('HikeDex backup', wps.map(wptXml), trks), nHikes: hikes.length, nWps: wps.length };
  }

  async function exportAll() {
    try {
      const { xml, nHikes, nWps } = await allGpx();
      if (!nHikes && !nWps) { toast('Nothing to export yet'); return; }
      const d = new Date();
      const name = `HikeDex backup ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.gpx`;
      const r = await deliver(name, xml);
      toast(r === 'cancelled' ? 'Export cancelled' : `${deliveredMsg(r, name)} — ${nHikes} hikes, ${nWps} waypoints`, 4500);
    } catch (e) { console.warn(e); toast('Export failed'); }
  }

  // ================= IMPORT =================
  const kids = (el, name) => Array.from(el.children).filter((c) => c.localName === name);
  const kid = (el, name) => kids(el, name)[0];
  const text = (el, name) => { const k = kid(el, name); return k ? k.textContent.trim() : ''; };
  const all = (doc, name) => Array.from(doc.getElementsByTagNameNS('*', name));

  function readPt(el, seg) {
    const lat = parseFloat(el.getAttribute('lat')), lng = parseFloat(el.getAttribute('lon'));
    if (!isFinite(lat) || !isFinite(lng)) return null;
    const ele = parseFloat(text(el, 'ele'));
    const t = Date.parse(text(el, 'time'));
    return { lat, lng, alt: isFinite(ele) ? ele : null, t: isFinite(t) ? t : null, acc: null, seg };
  }

  /** Read GPX text → { tracks: [{name, points, timed}], waypoints: [...] } */
  function parse(xmlText) {
    const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length || !doc.documentElement || doc.documentElement.localName !== 'gpx') {
      throw new Error('This file is not a valid GPX file.');
    }
    const tracks = [];
    for (const trk of all(doc, 'trk')) {
      const points = [];
      kids(trk, 'trkseg').forEach((sg, si) => { for (const pt of kids(sg, 'trkpt')) { const p = readPt(pt, si); if (p) points.push(p); } });
      if (points.length >= 2) tracks.push({ name: text(trk, 'name'), points });
    }
    for (const rte of all(doc, 'rte')) {
      const points = kids(rte, 'rtept').map((pt) => readPt(pt, 0)).filter(Boolean);
      if (points.length >= 2) tracks.push({ name: text(rte, 'name'), points });
    }
    for (const t of tracks) {
      const timed = t.points.filter((p) => p.t != null).length;
      t.timed = timed >= t.points.length * 0.9;
      if (t.timed) {   // keep times in order; drop the few points without times
        t.points = t.points.filter((p) => p.t != null);
      } else {
        t.points.forEach((p) => { p.t = null; });
      }
    }
    const waypoints = all(doc, 'wpt').map((w) => {
      const p = readPt(w, 0);
      if (!p) return null;
      const name = text(w, 'name');
      return { ...p, name, notes: text(w, 'desc') || text(w, 'cmt'), type: guessType(text(w, 'sym'), text(w, 'type'), name) };
    }).filter(Boolean);
    return { tracks, waypoints };
  }

  async function importText(xmlText, fileName = 'file.gpx') {
    return importParsed(parse(xmlText), fileName);
  }

  /** Save parsed tracks/waypoints (from a GPX or a Garmin FIT file). */
  async function importParsed({ tracks, waypoints }, fileName) {
    const existing = (await HD.db.allHikes()).filter((h) => h.status === 'saved');
    const existingWps = await HD.db.allWaypoints();
    const res = { hikes: 0, routes: 0, waypoints: 0, skipped: 0, newHikeIds: [] };
    const baseName = fileName.replace(/\.(gpx|fit)$/i, '');

    for (const [i, t] of tracks.entries()) {
      const st = new HD.Stats();
      for (const p of t.points) st.add(p);
      const sum = st.summary();
      const isRoute = !t.timed;
      const startedAt = isRoute ? Date.now() + i : t.points[0].t;
      const endedAt = isRoute ? startedAt : t.points[t.points.length - 1].t;
      const name = t.name || (tracks.length > 1 ? `${baseName} (${i + 1})` : baseName);

      const dup = existing.find((h) => isRoute
        ? h.kind === 'route' && h.name === name && Math.abs(h.stats.distM - sum.distM) <= Math.max(20, sum.distM * 0.01)
        : h.kind !== 'route' && Math.abs(h.startedAt - startedAt) < 60000 && Math.abs(h.stats.distM - sum.distM) <= Math.max(20, sum.distM * 0.02));
      if (dup) { res.skipped++; continue; }

      const id = 'h' + Date.now() + Math.random().toString(36).slice(2, 6);
      const hike = {
        id, name, startedAt, endedAt, pausedMs: 0, pausedAt: null, status: 'saved', updatedAt: Date.now(),
        imported: { file: fileName, at: Date.now() },
        stats: { ...sum, elapsedMs: isRoute ? 0 : endedAt - startedAt, ...heartRate(t.points) }
      };
      if (isRoute) { hike.kind = 'route'; hike.stats.movingMs = 0; }
      await HD.db.addPoints(t.points.map((p) => ({ ...p, hikeId: id })));
      await HD.db.putHike(hike);          // saved last, so a half-finished import never shows up
      existing.push(hike);
      res.newHikeIds.push(id);
      isRoute ? res.routes++ : res.hikes++;
    }

    // Waypoints: link them to the hike if the file had exactly one track and it was new
    const linkTo = tracks.length === 1 && res.newHikeIds.length === 1 ? res.newHikeIds[0] : null;
    for (const w of waypoints) {
      const dup = existingWps.find((e) => (e.name || '') === (w.name || '') && HD.Stats.haversine(e, w) < 5);
      if (dup) { res.skipped++; continue; }
      const now = Date.now();
      const wp = {
        id: 'w' + now + Math.random().toString(36).slice(2, 6),
        name: w.name || HD.Waypoints.typeOf(w.type).label, type: w.type, notes: w.notes || '',
        lat: w.lat, lng: w.lng, alt: w.alt, acc: null, hikeId: linkTo,
        createdAt: w.t || now, updatedAt: now, imported: { file: fileName, at: now }
      };
      await HD.db.putWaypoint(wp);
      existingWps.push(wp);
      res.waypoints++;
    }
    return res;
  }

  function heartRate(points) {
    const hrs = points.map((p) => p.hr).filter((v) => v != null && v > 30 && v < 230);
    if (!hrs.length) return {};
    return { avgHr: Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length), maxHr: Math.max(...hrs) };
  }

  async function importFiles(files) {
    if (!files.length) return;
    const total = { hikes: 0, routes: 0, waypoints: 0, skipped: 0, newHikeIds: [] };
    const failed = [];
    for (const f of files) {
      try {
        if (f.size > 50 * 1024 * 1024) throw new Error('too big');
        const buf = await f.arrayBuffer();
        const r = HD.FIT && HD.FIT.isFit(buf)
          ? await importParsed(HD.FIT.parse(buf), f.name)                         // Garmin FIT
          : await importText(new TextDecoder().decode(buf), f.name);              // GPX
        for (const k of ['hikes', 'routes', 'waypoints', 'skipped']) total[k] += r[k];
        total.newHikeIds.push(...r.newHikeIds);
      } catch (e) { console.warn(e); failed.push(f.name); }
    }
    const parts = [];
    if (total.hikes) parts.push(`${total.hikes} hike${total.hikes > 1 ? 's' : ''}`);
    if (total.routes) parts.push(`${total.routes} route${total.routes > 1 ? 's' : ''}`);
    if (total.waypoints) parts.push(`${total.waypoints} waypoint${total.waypoints > 1 ? 's' : ''}`);
    let msg = parts.length ? `Imported ${parts.join(', ')}` : 'Nothing new to import';
    if (total.skipped) msg += ` (${total.skipped} already saved, skipped)`;
    if (failed.length) msg += `. Couldn't read: ${failed.join(', ')}`;
    toast(msg, 6000);
    HD.Waypoints.refreshMain();
    if (total.newHikeIds.length === 1 && !failed.length) location.hash = '#/hike/' + encodeURIComponent(total.newHikeIds[0]);
    else if (location.hash === '#/hikes') HD.History.showList();
  }

  function init(o = {}) {
    if (o.toast) toast = o.toast;
    $('importBtn').addEventListener('click', () => $('importFile').click());
    $('importFile').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; importFiles(f); });
    $('exportAllBtn').addEventListener('click', exportAll);
    $('exportHikeBtn').addEventListener('click', () => {
      const m = location.hash.match(/^#\/hike\/(.+)$/);
      if (m) exportHike(decodeURIComponent(m[1]));
    });
  }

  return { init, parse, importText, importParsed, hikeGpx, allGpx, guessType };
})();
