/* HikeDex — full backup & restore.
   One file with everything on this phone: hikes + GPS points, waypoints + photos, goals, peaks
   bagged, offline-area list and settings. Use it as a safety net, or to move from the Chrome
   version to the Android app (they keep separate storage).
   Not included: downloaded map tiles (re-download them) and group membership (re-join with the code). */
window.HD = window.HD || {};

HD.Backup = (() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const KEYS = ['hd:goals', 'hd:bagged', 'hd:bagScanned', 'hd:myName', 'hd:baseLayer', 'hd:showWaypoints', 'hd:peaksOnMap'];
  let toast = (m) => console.log(m);

  const blobToDataUrl = (b) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
  const dataUrlToBlob = async (u) => (await fetch(u)).blob();

  async function build() {
    const hikes = await HD.db.allHikes();
    const points = {};
    for (const h of hikes) points[h.id] = (await HD.db.pointsFor(h.id)).map(({ hikeId, ...p }) => p);
    const waypoints = await HD.db.allWaypoints();
    const photos = [];
    for (const p of await HD.db.allPhotos()) {
      photos.push({ ...p, full: await blobToDataUrl(p.full), thumb: await blobToDataUrl(p.thumb) });
    }
    const areas = (await HD.db.allAreas()).map((a) => ({ ...a, status: a.status === 'complete' ? 'needs-download' : a.status }));
    const settings = {};
    for (const k of KEYS) { const v = localStorage.getItem(k); if (v != null) settings[k] = v; }
    return { app: 'HikeDex', format: 1, exportedAt: new Date().toISOString(), hikes, points, waypoints, photos, areas, settings };
  }

  async function exportAll() {
    const btn = $('backupBtn');
    btn.disabled = true; btn.textContent = 'Preparing…';
    try {
      const data = await build();
      const json = JSON.stringify(data);
      const d = new Date();
      const name = `HikeDex full backup ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
      const file = new File([json], name, { type: 'application/json' });
      let how = 'downloaded';
      if (navigator.canShare && navigator.share) {
        try { if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); how = 'shared'; } }
        catch (e) { if (e && e.name === 'AbortError') { toast('Backup cancelled'); return; } }
      }
      if (how === 'downloaded') {
        const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name;
        document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
      }
      const mb = (json.length / 1048576).toFixed(1);
      toast(`Backup ${how === 'shared' ? 'shared' : 'saved to Downloads'}: ${data.hikes.length} hikes, ${data.waypoints.length} places, ${data.photos.length} photos (${mb} MB)`, 6000);
    } catch (e) { console.warn(e); toast('Backup failed: ' + e.message, 6000); }
    finally { btn.disabled = false; btn.innerHTML = HD.I('save') + ' Back up everything'; }
  }

  /** Merge a backup into this phone. Anything already here (same id) is left alone. */
  async function restoreData(data) {
    if (!data || data.app !== 'HikeDex' || !Array.isArray(data.hikes)) throw new Error('This isn’t a HikeDex backup file.');
    const have = new Set((await HD.db.allHikes()).map((h) => h.id));
    const haveWp = new Set((await HD.db.allWaypoints()).map((w) => w.id));
    const havePh = new Set((await HD.db.allPhotos()).map((p) => p.id));
    const haveAreas = new Set((await HD.db.allAreas()).map((a) => a.id));
    const n = { hikes: 0, waypoints: 0, photos: 0, skipped: 0 };
    for (const h of data.hikes) {
      if (have.has(h.id)) { n.skipped++; continue; }
      if (h.status !== 'saved') continue;                       // ignore an unfinished recording from the other phone
      const pts = (data.points[h.id] || []).map((p) => ({ ...p, hikeId: h.id }));
      if (pts.length) await HD.db.addPoints(pts);
      await HD.db.putHike(h);
      n.hikes++;
    }
    for (const w of data.waypoints || []) { if (haveWp.has(w.id)) { n.skipped++; continue; } await HD.db.putWaypoint(w); n.waypoints++; }
    for (const p of data.photos || []) {
      if (havePh.has(p.id)) continue;
      await HD.db.putPhoto({ ...p, full: await dataUrlToBlob(p.full), thumb: await dataUrlToBlob(p.thumb) });
      n.photos++;
    }
    for (const a of data.areas || []) if (!haveAreas.has(a.id)) await HD.db.putArea({ ...a, status: 'paused', done: 0, bytes: 0 });
    for (const [k, v] of Object.entries(data.settings || {})) {
      if (k === 'hd:bagged') {                                   // merge peak lists instead of overwriting
        const mine = JSON.parse(localStorage.getItem(k) || '{}'), theirs = JSON.parse(v || '{}');
        localStorage.setItem(k, JSON.stringify({ ...theirs, ...mine }));
      } else if (localStorage.getItem(k) == null || k === 'hd:goals') localStorage.setItem(k, v);
    }
    localStorage.removeItem('hd:bagScanned');                   // re-check peaks against all hikes
    return n;
  }

  async function restoreFile(file) {
    try {
      const data = JSON.parse(await file.text());
      const n = await restoreData(data);
      toast(`Restored ${n.hikes} hikes, ${n.waypoints} places, ${n.photos} photos${n.skipped ? ` (${n.skipped} already here)` : ''}. Offline map areas are listed — tap Resume to download them again.`, 8000);
      HD.Waypoints.refreshMain();
      if (location.hash === '#/hikes') HD.History.showList();
    } catch (e) { console.warn(e); toast('Restore failed: ' + e.message, 6000); }
  }

  function init(o = {}) {
    if (o.toast) toast = o.toast;
    $('backupBtn').addEventListener('click', exportAll);
    $('restoreBtn').addEventListener('click', () => $('restoreFile').click());
    $('restoreFile').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) restoreFile(f); });
  }

  return { init, build, restoreData };
})();
