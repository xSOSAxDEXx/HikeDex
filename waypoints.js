/* HikeDex — Step 4: waypoints (saved places) with notes and photos.
   - Markers on the main map (tap one to open it)
   - Editor screen  (#/wp/<id>, or #/wp/new for a fresh one)
   - Places list    (#/places)
   Changes save automatically when you leave the editor (Done or the back button). */
window.HD = window.HD || {};

HD.Waypoints = (() => {
  'use strict';

  const TYPES = {
    trailhead: { label: 'Trailhead', ic: 'boot',       color: '#7a5230' },
    parking:   { label: 'Parking',   ic: 'parking',    color: '#2f5f86' },
    summit:    { label: 'Summit',    ic: 'mountain',   color: '#24452f' },
    viewpoint: { label: 'Viewpoint', ic: 'binoculars', color: '#6b4fa0' },
    water:     { label: 'Water',     ic: 'drop',       color: '#2878b8' },
    campsite:  { label: 'Campsite',  ic: 'tent',       color: '#c26a1b' },
    junction:  { label: 'Junction',  ic: 'signpost',   color: '#56605a' },
    hazard:    { label: 'Hazard',    ic: 'warning',    color: '#b5381f' },
    other:     { label: 'Other',     ic: 'pin',        color: '#2f6b43' }
  };
  // icon = small line icon (HTML); badge = icon on the type's colored disc
  for (const t of Object.values(TYPES)) {
    t.icon = HD.I(t.ic);
    t.badge = `<span class="type-dot" style="--c:${t.color}">${HD.I(t.ic)}</span>`;
  }
  const typeOf = (t) => TYPES[t] || TYPES.other;
  const PHOTO_MAX = 1600, THUMB_MAX = 320;
  const FT_PER_M = 3.28084;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function icon(type, size = 32) {
    return L.divIcon({
      className: 'wp-icon',
      html: `<span style="width:${size}px;height:${size}px;--c:${typeOf(type).color}">${typeOf(type).icon}</span>`,
      iconSize: [size, size], iconAnchor: [size / 2, size / 2]
    });
  }

  let opts = {};               // { map, layersControl, toast, onShowOnMap, getMyPos }
  let mainLayer = null;
  let draft = null;            // the waypoint open in the editor
  let urls = [];               // temporary image addresses to free when leaving a screen
  const freeUrls = () => { urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; };
  const urlFor = (blob) => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
  const toast = (m, ms) => (opts.toast || console.log)(m, ms);

  // ================= MAIN MAP MARKERS =================
  async function refreshMain() {
    if (!mainLayer) return;
    mainLayer.clearLayers();
    for (const w of await HD.db.allWaypoints()) {
      L.marker([w.lat, w.lng], { icon: icon(w.type), title: w.name })
        .on('click', () => { location.hash = '#/wp/' + encodeURIComponent(w.id); })
        .addTo(mainLayer);
    }
  }

  // ================= CREATE =================
  /** Start a new waypoint at a spot and open the editor. */
  async function create({ lat, lng, alt = null, hikeId = null, acc = null }) {
    const all = await HD.db.allWaypoints();
    const now = Date.now();
    draft = {
      wp: { id: 'w' + now + Math.random().toString(36).slice(2, 6), name: `Waypoint ${all.length + 1}`, type: 'other',
            notes: '', lat, lng, alt, acc, hikeId, createdAt: now, updatedAt: now },
      photos: [], added: [], removed: [], isNew: true, dirty: true
    };
    location.hash = '#/wp/new';
  }

  // ================= EDITOR =================
  async function showEditor(id) {
    if (id === 'new') {
      if (!draft || !draft.isNew) { history.back(); return; }   // e.g. page reloaded mid-edit
    } else if (!draft || draft.wp.id !== id) {
      const wp = await HD.db.getWaypoint(id);
      if (!wp) { toast('Waypoint not found'); history.back(); return; }
      draft = { wp, photos: await HD.db.photosFor(id), added: [], removed: [], isNew: false, dirty: false };
    }
    $('wpView').classList.remove('hidden');
    $('wpView').scrollTop = 0;
    renderEditor();
  }

  function renderEditor() {
    const w = draft.wp;
    $('wpTitle').textContent = draft.isNew ? 'New waypoint' : 'Waypoint';
    $('wpName').value = w.name;
    $('wpNotes').value = w.notes || '';
    $('wpTypes').innerHTML = Object.entries(TYPES).map(([k, t]) =>
      `<button type="button" class="type-chip${k === w.type ? ' on' : ''}" data-type="${k}">${t.badge}${t.label}</button>`).join('');
    $('wpCoords').textContent = `${w.lat.toFixed(5)}, ${w.lng.toFixed(5)}`;
    $('wpEle').textContent = w.alt == null ? 'unknown' : `${Math.round(w.alt * FT_PER_M).toLocaleString()} ft`;
    $('wpEleBtn').classList.toggle('hidden', w.alt != null);
    $('wpMeta').textContent = `Added ${new Date(w.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
    $('wpHikeLink').classList.add('hidden');
    if (w.hikeId) {
      HD.db.getHike(w.hikeId).then((h) => {
        if (h && h.status === 'saved' && draft && draft.wp === w) {
          $('wpHikeLink').href = '#/hike/' + encodeURIComponent(h.id);
          $('wpHikeLink').textContent = `Part of hike: ${h.name} ›`;
          $('wpHikeLink').classList.remove('hidden');
        }
      });
    }
    $('wpDelete').textContent = draft.isNew ? 'Discard waypoint' : 'Delete waypoint';
    renderPhotos();
  }

  function renderPhotos() {
    freeUrls();
    $('wpPhotos').innerHTML = draft.photos.map((p, i) =>
      `<button type="button" class="thumb" data-i="${i}" style="background-image:url('${urlFor(p.thumb)}')" aria-label="Photo ${i + 1}"></button>`).join('');
    $('wpPhotoCount').textContent = draft.photos.length ? `(${draft.photos.length})` : '';
  }

  /** Save the editor's waypoint (if anything changed). */
  async function saveDraft() {
    if (!draft) return;
    const w = draft.wp;
    w.name = $('wpName').value.trim() || typeOf(w.type).label;
    if (w.notes !== $('wpNotes').value) { w.notes = $('wpNotes').value; draft.dirty = true; }
    if (!draft.dirty && !draft.added.length && !draft.removed.length) return;
    w.updatedAt = Date.now();
    await HD.db.saveWaypointWithPhotos(w, draft.added, draft.removed);
    const wasNew = draft.isNew;
    draft.isNew = false; draft.dirty = false; draft.added = []; draft.removed = [];
    toast(wasNew ? `Saved “${w.name}”` : 'Waypoint saved', 2000);
    refreshMain();
  }

  /** Called whenever we navigate away from the editor: saves, then hides it. */
  async function closeEditor() {
    if ($('wpView').classList.contains('hidden')) return;
    $('wpView').classList.add('hidden');
    closeViewer();
    try { await saveDraft(); } catch (e) { console.warn(e); toast('Could not save the waypoint'); }
    draft = null;
    freeUrls();
  }

  let delArmed = false, delTimer;
  async function deleteDraft() {
    if (!draft) return;
    if (!delArmed) {
      delArmed = true; $('wpDelete').textContent = 'Tap again to delete';
      clearTimeout(delTimer);
      delTimer = setTimeout(() => { delArmed = false; if (draft) $('wpDelete').textContent = draft.isNew ? 'Discard waypoint' : 'Delete waypoint'; }, 4000);
      return;
    }
    delArmed = false;
    const { wp, isNew } = draft;
    draft = null;                       // so closing the editor doesn't save it again
    if (!isNew) await HD.db.deleteWaypoint(wp.id);
    toast(isNew ? 'Waypoint discarded' : `Deleted “${wp.name}”`);
    refreshMain();
    history.back();
  }

  async function lookupEle() {
    if (!draft) return;
    if (!navigator.onLine) { toast('Needs internet. Try again when you have signal.'); return; }
    const w = draft.wp, btn = $('wpEleBtn');
    btn.disabled = true;
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${w.lat.toFixed(5)}&longitude=${w.lng.toFixed(5)}`);
      const j = await r.json();
      if (!r.ok || !Array.isArray(j.elevation)) throw new Error('bad reply');
      w.alt = j.elevation[0]; draft.dirty = true;
      renderEditor();
    } catch { toast('Could not reach the elevation service.'); }
    finally { btn.disabled = false; }
  }

  // ---------- Photos: shrink, then keep in the draft until saved ----------
  async function loadImage(file) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch {
      return new Promise((resolve, reject) => {
        const img = new Image(), u = URL.createObjectURL(file);
        img.onload = () => { URL.revokeObjectURL(u); resolve(img); };
        img.onerror = () => { URL.revokeObjectURL(u); reject(new Error('Unreadable image')); };
        img.src = u;
      });
    }
  }
  function shrink(img, max, quality) {
    const w = img.width, h = img.height, k = Math.min(1, max / Math.max(w, h));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return new Promise((resolve) => cv.toBlob((b) => resolve({ blob: b, w: cv.width, h: cv.height }), 'image/jpeg', quality));
  }
  async function addFiles(files) {
    if (!draft || !files || !files.length) return;
    let ok = 0;
    for (const f of files) {
      try {
        const img = await loadImage(f);
        const full = await shrink(img, PHOTO_MAX, 0.82);
        const thumb = await shrink(img, THUMB_MAX, 0.7);
        if (img.close) img.close();
        const p = { id: 'p' + Date.now() + Math.random().toString(36).slice(2, 6), wpId: draft.wp.id,
                    full: full.blob, thumb: thumb.blob, w: full.w, h: full.h, createdAt: Date.now() };
        draft.photos.push(p); draft.added.push(p); ok++;
      } catch (e) { console.warn(e); toast('One photo could not be read'); }
    }
    if (ok) { renderPhotos(); toast(ok === 1 ? 'Photo added' : `${ok} photos added`, 1500); }
  }

  // ---------- Full-screen photo viewer ----------
  let viewing = -1, viewUrl = null;
  function openViewer(i) {
    viewing = i;
    if (viewUrl) URL.revokeObjectURL(viewUrl);
    viewUrl = URL.createObjectURL(draft.photos[i].full);
    $('pvImg').src = viewUrl;
    $('pvCount').textContent = `${i + 1} / ${draft.photos.length}`;
    $('pvDelete').textContent = 'Delete photo';
    $('photoViewer').classList.remove('hidden');
  }
  function closeViewer() {
    $('photoViewer').classList.add('hidden');
    if (viewUrl) { URL.revokeObjectURL(viewUrl); viewUrl = null; }
    viewing = -1;
  }
  let pvArmed = false;
  function deleteViewing() {
    if (!draft || viewing < 0) return;
    if (!pvArmed) { pvArmed = true; $('pvDelete').textContent = 'Tap again to delete'; setTimeout(() => { pvArmed = false; }, 3000); return; }
    pvArmed = false;
    const [p] = draft.photos.splice(viewing, 1);
    const addedIdx = draft.added.indexOf(p);
    if (addedIdx >= 0) draft.added.splice(addedIdx, 1); else draft.removed.push(p.id);
    closeViewer();
    renderPhotos();
  }

  // ================= PLACES LIST =================
  async function showPlaces() {
    $('placesView').classList.remove('hidden');
    freeUrls();
    const list = (await HD.db.allWaypoints()).sort((a, b) => b.createdAt - a.createdAt);
    const me = opts.getMyPos ? opts.getMyPos() : null;
    const hikes = Object.fromEntries((await HD.db.allHikes()).map((h) => [h.id, h]));
    if (!list.length) {
      $('placeList').innerHTML = `<li class="empty">No waypoints yet.<br>Tap the pin button on the map, press and hold anywhere on the map, or tap Mark while recording.</li>`;
      return;
    }
    const rows = [];
    for (const w of list) {
      const photos = await HD.db.photosFor(w.id);
      const t = typeOf(w.type);
      const pic = photos.length
        ? `<span class="pl-pic" style="background-image:url('${urlFor(photos[0].thumb)}')"></span>`
        : `<span class="pl-pic pl-icon" style="--c:${t.color}">${t.icon}</span>`;
      let dist = '';
      if (me) {
        const mi = HD.Stats.haversine(me, w) / 1609.344;
        dist = ` · ${mi < 0.1 ? Math.round(mi * 5280) + ' ft' : mi.toFixed(1) + ' mi'} away`;
      }
      const h = w.hikeId && hikes[w.hikeId] && hikes[w.hikeId].status === 'saved' ? hikes[w.hikeId] : null;
      rows.push(`<li><a class="place-row" href="#/wp/${encodeURIComponent(w.id)}">${pic}
        <span class="pl-text"><span class="hr-name">${esc(w.name)}</span>
        <span class="hr-date">${t.label} · ${new Date(w.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}${dist}</span>
        ${h ? `<span class="pl-hike">${esc(h.name)}</span>` : ''}
        ${photos.length ? `<span class="pl-hike">${HD.I('camera')} ${photos.length}</span>` : ''}</span></a></li>`);
    }
    $('placeList').innerHTML = rows.join('');
  }
  const hidePlaces = () => $('placesView').classList.add('hidden');

  // ================= WIRING =================
  function init(o) {
    opts = o;
    mainLayer = L.layerGroup();
    let show = true;
    try { show = localStorage.getItem('hd:showWaypoints') !== 'false'; } catch { /* ignore */ }
    if (show) mainLayer.addTo(o.map);
    o.layersControl.addOverlay(mainLayer, 'Waypoints');
    o.map.on('overlayadd', (e) => { if (e.layer === mainLayer) try { localStorage.setItem('hd:showWaypoints', 'true'); } catch {} });
    o.map.on('overlayremove', (e) => { if (e.layer === mainLayer) try { localStorage.setItem('hd:showWaypoints', 'false'); } catch {} });
    refreshMain();

    $('wpDone').addEventListener('click', () => history.back());
    $('wpTypes').addEventListener('click', (e) => {
      const b = e.target.closest('.type-chip');
      if (!b || !draft) return;
      const oldLabel = typeOf(draft.wp.type).label;
      draft.wp.type = b.dataset.type; draft.dirty = true;
      // If the name is still the automatic one or the old type's name, follow the new type
      const n = $('wpName').value.trim();
      if (!n || /^Waypoint \d+$/.test(n) || n === oldLabel) $('wpName').value = typeOf(draft.wp.type).label;
      draft.wp.name = $('wpName').value;
      renderEditor();
    });
    $('wpName').addEventListener('input', () => { if (draft) draft.dirty = true; });
    $('wpCamera').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; addFiles(f); });
    $('wpGallery').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; addFiles(f); });
    $('wpPhotos').addEventListener('click', (e) => { const b = e.target.closest('.thumb'); if (b) openViewer(+b.dataset.i); });
    $('pvClose').addEventListener('click', closeViewer);
    $('pvDelete').addEventListener('click', deleteViewing);
    $('wpDelete').addEventListener('click', deleteDraft);
    $('wpEleBtn').addEventListener('click', lookupEle);
    $('wpShowMap').addEventListener('click', () => { if (draft && o.onShowOnMap) o.onShowOnMap([draft.wp.lat, draft.wp.lng]); });
    // Step 4: share with the group (uses what's on screen right now, including unsaved edits)
    const current = () => { if (!draft) return null; draft.wp.name = $('wpName').value.trim() || typeOf(draft.wp.type).label; draft.wp.notes = $('wpNotes').value; return draft.wp; };
    $('wpWeather').addEventListener('click', () => { const w = current(); if (w) HD.Weather.open({ name: w.name, lat: w.lat, lng: w.lng, ele: w.alt }); });
    $('wpShare').addEventListener('click', () => { const w = current(); if (w) HD.Share.shareWaypoint(w); });
    $('wpMeet').addEventListener('click', () => { const w = current(); if (w) HD.Share.setMeet(w); });
    $('wpCoords').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText($('wpCoords').textContent); toast('Coordinates copied'); } catch { /* ignore */ }
    });
  }

  return { TYPES, typeOf, icon, init, create, showEditor, closeEditor, showPlaces, hidePlaces, refreshMain };
})();
