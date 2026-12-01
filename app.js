/* HikeDex — map + location (Step 1), recorder (Step 2), history (Step 3), waypoints (Step 4), GPX (5), offline maps (6)
   Plain JavaScript, no build step. */
(function () {
  'use strict';

  // ---------- Settings ----------
  const KEY_VIEW  = 'hd:lastView';
  const KEY_LAYER = 'hd:baseLayer';
  const KEY_TIP   = 'hd:installTipDismissed';
  const DEFAULT_VIEW = { lat: 44.27, lng: -71.30, zoom: 9 }; // White Mountains, NH
  const FT_PER_M = 3.28084;

  const $ = (id) => document.getElementById(id);
  const load = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } };

  // ---------- Toast ----------
  let toastTimer;
  function toast(msg, ms = 3500) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }

  // ---------- Map ----------
  const start = load(KEY_VIEW, DEFAULT_VIEW);
  const map = L.map('map', { zoomControl: false, maxZoom: 19 }).setView([start.lat, start.lng], start.zoom);

  // USGS maps (public domain) can be downloaded for offline use; the others are online-only.
  // crossOrigin lets the service worker store tiles efficiently.
  const usgs = (k) => L.tileLayer(HD.Offline.SOURCES[k].tmpl, {
    maxNativeZoom: 16, maxZoom: 19, attribution: HD.Offline.SOURCES[k].attribution
  });
  const baseLayers = {
    'USGS Topo': usgs('usgsTopo'),
    'USGS Satellite': usgs('usgsSat'),
    'OpenTopoMap': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      subdomains: 'abc', maxNativeZoom: 17, maxZoom: 19, crossOrigin: true,
      attribution: 'Map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | Style © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)'
    }),
    'Street': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, crossOrigin: true,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    })
  };
  // Step 6: USGS Topo becomes the default (once), since it's the map you can save offline
  if (!load('hd:layerV6', false)) { save(KEY_LAYER, 'USGS Topo'); save('hd:layerV6', true); }
  let currentLayer = baseLayers[load(KEY_LAYER, 'USGS Topo')] ? load(KEY_LAYER, 'USGS Topo') : 'USGS Topo';
  baseLayers[currentLayer].addTo(map);
  const layersControl = L.control.layers(baseLayers, null, { position: 'topright' }).addTo(map);
  L.control.scale({ position: 'bottomleft', imperial: true, metric: true }).addTo(map);

  map.on('baselayerchange', (e) => { currentLayer = e.name; save(KEY_LAYER, e.name); });
  map.on('moveend', () => {
    const c = map.getCenter();
    save(KEY_VIEW, { lat: c.lat, lng: c.lng, zoom: map.getZoom() });
  });

  // ---------- My location ----------
  let watchId = null;
  let following = false;
  let meDot = null, meAcc = null, lastPos = null, timeoutWarned = false;
  const btn = $('locateBtn');

  function setBtnState() {
    btn.classList.toggle('watching', watchId !== null && !following);
    btn.classList.toggle('following', watchId !== null && following);
  }

  function onPosition(p) {
    const { latitude: lat, longitude: lng, accuracy, altitude } = p.coords;
    const ll = [lat, lng];
    const firstFix = !lastPos;
    lastPos = p;

    if (!meDot) {
      meAcc = L.circle(ll, { radius: accuracy, color: '#2b7cff', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(map);
      meDot = L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#2b7cff', fillOpacity: 1, className: 'me-dot' }).addTo(map);
    } else {
      meDot.setLatLng(ll);
      meAcc.setLatLng(ll).setRadius(accuracy);
    }

    if (following && !HD.Nav.active) {
      map.setView(ll, firstFix ? Math.max(map.getZoom(), 15) : map.getZoom(), { animate: !firstFix });
    }

    if (recorder.state === 'idle') $('readout').classList.remove('hidden');
    updateGpsChip(accuracy);
    recorder.handlePosition(p);
    HD.Nav.onPosition(p);
    HD.Live.onPosition(p);
    HD.Safety.onMyPosition(p);
    $('accVal').textContent = `± ${Math.round(accuracy * FT_PER_M)} ft`;
    $('eleVal').textContent = (altitude == null) ? 'n/a' : `${Math.round(altitude * FT_PER_M).toLocaleString()} ft`;
    $('posVal').textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  }

  function onError(err) {
    if (err.code === 1) {
      stopWatching();
      if (recorder.state === 'recording') recorder.pause();
      toast('Location is blocked. iPhone: Settings → Privacy & Security → Location Services → Safari Websites → "While Using". Android: tap the lock icon by the address → Permissions → Location.', 9000);
    } else if (err.code === 3) {
      if (!timeoutWarned) toast('Still searching for GPS… try stepping outside.');
      timeoutWarned = true;
    } else if (!lastPos) {
      toast('Could not get your location right now.');
    }
  }

  function startWatching() {
    if (HD.Native.available) {                               // Android app: native GPS (works in the background)
      following = true;
      watchId = 'native';
      HD.Native.startLocation(onPosition, onError).catch((e) => { watchId = null; setBtnState(); toast('GPS error: ' + e.message); });
      setBtnState();
      toast('Finding you…', 2000);
      return;
    }
    if (!('geolocation' in navigator)) { toast('This browser has no GPS access.'); return; }
    if (!window.isSecureContext) { toast('Location needs an https:// address (GitHub Pages is fine).', 6000); return; }
    following = true;
    watchId = navigator.geolocation.watchPosition(onPosition, onError, {
      enableHighAccuracy: true, maximumAge: 2000, timeout: 30000
    });
    setBtnState();
    toast('Finding you…', 2000);
  }

  function stopWatching() {
    if (watchId === 'native') HD.Native.stopLocation();
    else if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    following = false;
    setBtnState();
  }

  btn.addEventListener('click', () => {
    if (watchId === null) { startWatching(); return; }
    // Already watching: re-center and follow again
    following = true;
    setBtnState();
    if (lastPos) map.setView([lastPos.coords.latitude, lastPos.coords.longitude], Math.max(map.getZoom(), 15));
  });

  // Dragging the map stops auto-follow (tap the button to resume)
  map.on('dragstart', () => { if (following && !HD.Nav.active) { following = false; setBtnState(); } });

  // Tap position to copy it
  $('posVal').addEventListener('click', async () => {
    const txt = $('posVal').textContent;
    try { await navigator.clipboard.writeText(txt); toast('Coordinates copied'); }
    catch { toast(txt); }
  });

  // ---------- Online / offline badge ----------
  function updateNet() {
    const b = $('netBadge');
    const on = navigator.onLine;
    b.textContent = on ? 'Online' : 'Offline';
    b.className = 'badge ' + (on ? 'online' : 'offline');
  }
  window.addEventListener('online', updateNet);
  window.addEventListener('offline', updateNet);
  updateNet();

  // ---------- iPhone "Add to Home Screen" hint ----------
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isInstalled = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (isIOS && !isInstalled && !load(KEY_TIP, false)) $('installTip').classList.remove('hidden');
  $('installTipClose').addEventListener('click', () => { $('installTip').classList.add('hidden'); save(KEY_TIP, true); });


  // ---------- Hike recorder (Step 2) ----------
  const M_PER_MI = 1609.344;
  const fmtDur = (ms, withSec = true) => {
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return withSec ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${h}:${String(m).padStart(2, '0')}`;
  };
  const fmtPace = (movingMs, distM) => {
    if (distM < 50 || movingMs <= 0) return '–';
    const minPerMi = (movingMs / 60000) / (distM / M_PER_MI);
    if (minPerMi > 99) return '–';
    const m = Math.floor(minPerMi), s = Math.round((minPerMi - m) * 60);
    return s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}`;
  };
  const ft = (m) => Math.round(m * FT_PER_M).toLocaleString();

  const track = L.polyline([], { color: '#e0352b', weight: 5, opacity: 0.9 }).addTo(map);

  const recorder = new HD.Recorder({
    onChange: renderRecorder,
    onPoint: () => { track.setLatLngs(recorder.segments); renderStats(); }
  });

  function updateGpsChip(accM) {
    const chip = $('gpsChip');
    chip.textContent = `GPS ± ${Math.round(accM * FT_PER_M)} ft`;
    chip.classList.toggle('bad', accM > 20);
  }

  function renderStats() {
    const st = recorder.stats;
    $('rTime').textContent = fmtDur(recorder.elapsedMs());
    $('rDist').textContent = (st.distM / M_PER_MI).toFixed(2);
    $('rMoving').textContent = fmtDur(st.movingMs);
    $('rPace').textContent = fmtPace(st.movingMs, st.distM);
    $('rEle').textContent = st.eleNow == null ? '–' : ft(st.eleNow);
    $('rGain').textContent = ft(st.gainM);
    $('rLoss').textContent = ft(st.lossM);
    $('rPts').textContent = st.count.toLocaleString();
    $('wakeChip').classList.toggle('hidden', !recorder.screenAwake);
  }

  function renderRecorder() {
    const active = recorder.state !== 'idle';
    document.body.classList.toggle('recording', active);
    $('recPanel').classList.toggle('hidden', !active);
    $('recBtn').classList.toggle('active', active);
    if (active) $('readout').classList.add('hidden');
    else if (lastPos) $('readout').classList.remove('hidden');
    const paused = recorder.state === 'paused';
    $('recStatus').textContent = paused ? '❚❚ Paused' : '● Recording';
    $('recStatus').classList.toggle('paused', paused);
    $('pauseBtn').textContent = paused ? 'Resume' : 'Pause';
    track.setLatLngs(recorder.segments);
    renderStats();
    $('tabHike').classList.toggle('rec-on', active);
    HD.Nav && HD.Nav.onRecorderChange && navReady && HD.Nav.onRecorderChange();
    renderPill();
  }
  let navReady = false;
  function renderPill() {
    const active = recorder.state !== 'idle';
    $('navPill').classList.toggle('hidden', !active);
    if (active) $('navPillText').textContent = `${recorder.state === 'paused' ? 'Paused' : '● Recording'} · ${(recorder.stats.distM / M_PER_MI).toFixed(2)} mi · ${fmtDur(recorder.elapsedMs(), false)}`;
  }

  setInterval(() => { if (recorder.state !== 'idle') { renderStats(); renderPill(); } }, 1000);

  async function startRecording() {
    if (watchId === null) startWatching();
    if (watchId === null) return; // no GPS available
    following = true; setBtnState();
    await recorder.start();
    toast(HD.Native.available ? 'Recording started — GPS keeps going with the screen off.' : 'Recording started. Keep the app open — the screen will stay on.', 4000);
  }

  $('recBtn').addEventListener('click', () => { location.hash = '#/go'; });
  async function pauseResume() {
    if (recorder.state === 'recording') await recorder.pause();
    else {
      if (watchId === null) startWatching();
      await recorder.resume();
    }
  }
  $('pauseBtn').addEventListener('click', pauseResume);
  $('stopBtn').addEventListener('click', openFinishDialog);

  // --- Dialog helpers ---
  let discardArmed = false;
  function showModal({ title, summary, showName, primary, secondary, danger }) {
    $('mTitle').textContent = title;
    $('mSummary').textContent = summary;
    $('mNameWrap').classList.toggle('hidden', !showName);
    const wire = (id, cfg) => {
      const b = $(id);
      b.classList.toggle('hidden', !cfg);
      if (cfg) { b.textContent = cfg.label; b.onclick = cfg.onClick; }
    };
    wire('mPrimary', primary); wire('mSecondary', secondary); wire('mDanger', danger);
    discardArmed = false;
    $('modal').classList.remove('hidden');
  }
  const hideModal = () => $('modal').classList.add('hidden');

  function summaryText() {
    const st = recorder.stats;
    return `${(st.distM / M_PER_MI).toFixed(2)} mi · ${fmtDur(recorder.elapsedMs())} total · ` +
           `${fmtDur(st.movingMs)} moving · ↑ ${ft(st.gainM)} ft ↓ ${ft(st.lossM)} ft`;
  }

  function dangerDiscard() {
    return {
      label: 'Discard',
      onClick: async () => {
        if (!discardArmed) { discardArmed = true; $('mDanger').textContent = 'Tap again to delete this hike'; return; }
        await recorder.discard(); hideModal(); toast('Hike discarded');
        if (location.hash.match(/^#\/go(\/|$)/)) history.back();
      }
    };
  }

  async function saveFromDialog() {
    const saved = await recorder.save($('mName').value);
    hideModal();
    if (saved) {
      toast(`Saved “${saved.name}” — ${(saved.stats.distM / M_PER_MI).toFixed(2)} mi`, 4000);
      setTimeout(() => HD.Goals.scanHikes([saved]), 4500);          // did this hike bag a summit?
      HD.Native.hcWriteHike(saved);                                  // Android app: distance → Health Connect
      // Show the hike's detail page (replacing the GPS screen, so Back doesn't reopen it)
      if (location.hash.match(/^#\/go(\/|$)/)) location.replace('#/hike/' + encodeURIComponent(saved.id));
      else location.hash = '#/hike/' + encodeURIComponent(saved.id);
    }
  }

  async function openFinishDialog() {
    const wasRecording = recorder.state === 'recording';
    if (wasRecording) await recorder.pause();   // freeze the clock while deciding
    $('mName').value = HD.Recorder.defaultName(recorder.hike.startedAt);
    showModal({
      title: 'Finish hike?',
      summary: summaryText(),
      showName: true,
      primary: { label: 'Save hike', onClick: saveFromDialog },
      secondary: { label: wasRecording ? 'Keep recording' : 'Back', onClick: async () => { hideModal(); if (wasRecording) await recorder.resume(); } },
      danger: dangerDiscard()
    });
  }

  // --- Recover a hike left unfinished (app closed, crash, battery died) ---
  recorder.recover().then((hike) => {
    if (!hike) return;
    if (recorder.segments.flat().length) map.fitBounds(L.latLngBounds(recorder.segments.flat()), { padding: [40, 40], maxZoom: 16 });
    $('mName').value = HD.Recorder.defaultName(hike.startedAt);
    const when = new Date(hike.startedAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
    showModal({
      title: 'Unfinished hike found',
      summary: `Started ${when}. ${summaryText()}`,
      showName: true,
      primary: { label: 'Resume recording', onClick: async () => { hideModal(); if (watchId === null) startWatching(); await recorder.resume(); location.hash = '#/go'; } },
      secondary: { label: 'Save it now', onClick: saveFromDialog },
      danger: dangerDiscard()
    });
  }).catch((e) => console.warn('Recovery check failed', e));

  // ---------- Android app extras ----------
  HD.Native.init({ toast });
  if (HD.Native.available) {
    // Keep GPS running with the screen off while recording or sharing (Android shows a notification)
    setInterval(() => {
      const rec = recorder.state === 'recording';
      const shr = HD.Live && HD.Live.sharing;
      HD.Native.setBackground(rec ? { title: 'HikeDex is recording', message: 'Recording your hike — GPS stays on with the screen off' }
        : shr ? { title: 'HikeDex is sharing your location', message: `Sharing with ${HD.Group.current ? HD.Group.current.name : 'your group'}` } : null);
    }, 3000);
  }

  // ---------- Map legend ----------
  HD.Legend.init({ map, getBaseLayer: () => currentLayer });

  // ---------- Weather (Phase 3.1) ----------
  HD.Weather.init({ toast, getCenter: () => map.getCenter() });
  HD.Trails.init({ map, layersControl, toast });                   // Phase 3.2: trail search
  HD.Goals.init({ map, toast });                                   // Phase 3.3: goals, peaks, badges

  // ---------- Offline maps (Step 6) ----------
  HD.Offline.init({
    map, layersControl, toast,
    getBaseLayer: () => currentLayer,
    setBaseLayer: (name) => {
      if (!baseLayers[name] || name === currentLayer) return;
      map.removeLayer(baseLayers[currentLayer]);
      baseLayers[name].addTo(map);
      currentLayer = name; save(KEY_LAYER, name);
    }
  });

  // ---------- Waypoints (Step 4) ----------
  HD.Waypoints.init({
    map, layersControl, toast,
    getMyPos: () => lastPos ? { lat: lastPos.coords.latitude, lng: lastPos.coords.longitude } : null,
    onShowOnMap: (ll) => {
      following = false; setBtnState();
      location.hash = '#/explore';
      setTimeout(() => map.setView(ll, Math.max(map.getZoom(), 16)), 50);
    }
  });

  function markHere() {
    if (!lastPos) {
      if (watchId === null) startWatching();
      toast('Waiting for GPS — try again in a moment. Or press and hold the map to drop a pin anywhere.', 4000);
      return;
    }
    const c = lastPos.coords;
    HD.Waypoints.create({
      lat: c.latitude, lng: c.longitude, alt: c.altitude == null ? null : c.altitude, acc: c.accuracy,
      hikeId: recorder.state !== 'idle' ? recorder.hike.id : null
    });
  }
  $('markBtn').addEventListener('click', markHere);
  $('recMarkBtn').addEventListener('click', markHere);
  // Press and hold on the map = drop a pin at that spot
  map.on('contextmenu', (e) => !HD.Nav.active && HD.Waypoints.create({ lat: e.latlng.lat, lng: e.latlng.lng }));
  $('placesBack').addEventListener('click', () => history.back());
  // Hikes / Places tabs swap screens without stacking up back-button steps
  document.querySelectorAll('[data-tab]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault(); location.replace(a.getAttribute('href'));
  }));

  // ---------- Screens: map / lists / details (Steps 3–4) ----------
  // Each screen has its own address (#/hikes, #/hike/<id>, #/places, #/wp/<id>) so the Android back button works.
  HD.History.init({ toast });
  HD.GPX.init({ toast });                                          // Step 5: GPX import/export
  HD.Backup.init({ toast });                                       // full backup & restore
  HD.Group.init({ toast });                                        // Phase 2: groups
  // Chat must register on the group channel before live locations connect it
  let spotMarker = null;
  HD.Chat.init({                                                   // Phase 2: chat + quick statuses
    map, toast,
    getMyPos: () => lastPos ? { lat: lastPos.coords.latitude, lng: lastPos.coords.longitude, alt: lastPos.coords.altitude } : null,
    onShowSpot: (ll) => {
      following = false; setBtnState();
      if (spotMarker) spotMarker.remove();
      spotMarker = L.circleMarker(ll, { radius: 14, color: '#e0352b', weight: 4, fillOpacity: 0.15 }).addTo(map);
      setTimeout(() => { if (spotMarker) { spotMarker.remove(); spotMarker = null; } }, 60000);
    }
  });
  HD.Share.init({                                                  // Phase 2: shared routes, places, meeting point
    map, layersControl, toast,
    getMyPos: () => lastPos ? { lat: lastPos.coords.latitude, lng: lastPos.coords.longitude } : null
  });
  // Group-only buttons (share, meeting point) appear only when you're in a group
  const syncGroupOnly = () => document.body.classList.toggle('in-group', !!HD.Group.current);
  document.addEventListener('hd:groupchange', syncGroupOnly); syncGroupOnly();
  HD.Live.init({                                                   // Phase 2: live locations
    map, layersControl, toast,
    getMyPos: () => lastPos ? { lat: lastPos.coords.latitude, lng: lastPos.coords.longitude } : null,
    startGps: () => { if (watchId === null) startWatching(); }
  });
  HD.Safety.init({ map, toast });                                  // Phase 2: safety alerts

  // ---------- Home (hiker profile) + Active hike GPS screen ----------
  HD.Home.init({ toast, getRecorder: () => recorder });
  const navInit = HD.Nav.init({
    map, toast, recorder, track,
    getPos: () => lastPos ? { lat: lastPos.coords.latitude, lng: lastPos.coords.longitude, alt: lastPos.coords.altitude, acc: lastPos.coords.accuracy } : null,
    ensureGps: () => { if (watchId === null) startWatching(); },
    start: async () => { await startRecording(); return recorder.state !== 'idle'; },
    pauseResume, finish: openFinishDialog, mark: markHere
  }).then(() => { navReady = true; }).catch((e) => console.warn('Nav init', e));
  if (location.hash && location.hash !== '#') {
    // Opened straight to a sub-screen: put the map underneath it in the back-button history
    const h = location.hash;
    history.replaceState(null, '', location.pathname + location.search);
    history.pushState(null, '', h);
  }
  // ---------- Bottom tab bar ----------
  const TOP = ['#/explore', '#/hikes', '#/places', '#/goals', '#/group'];
  let tabFromHome = false;                     // was the current tab opened (pushed) from Home?
  const isHome = (h) => !h || h === '#' || h === '#/';
  document.querySelectorAll('#tabBar a').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    const to = a.getAttribute('href'), h = location.hash;
    if (to === h) { if (isHome(to)) HD.Home.show(); return; }
    if (isHome(to)) {
      if (TOP.includes(h) && tabFromHome) history.back(); else location.hash = '#/';
      return;
    }
    if (TOP.includes(h) && to !== '#/go') location.replace(to);   // switching tabs doesn't pile up Back steps
    else { tabFromHome = isHome(h); location.hash = to; }
  }));
  function syncTabs(h) {
    const which = isHome(h) ? 'home'
      : (h === '#/explore' || h === '#/trails' || h === '#/weather' || h === '#/offline') ? 'explore'
      : h.match(/^#\/go(\/|$)/) ? 'go'
      : (h === '#/hikes' || h === '#/places' || h === '#/goals' || h.startsWith('#/hike/') || h === '#/health') ? 'log'
      : (h === '#/group' || h.startsWith('#/join/') || h === '#/chat') ? 'group' : '';
    document.querySelectorAll('#tabBar a').forEach((a) => a.classList.toggle('on', a.dataset.nav === which));
    const hideTabs = h.match(/^#\/go(\/|$)/) || h === '#/chat' || h.startsWith('#/wp/');
    $('tabBar').classList.toggle('hidden', hideTabs);
    document.body.classList.toggle('has-tabs', !hideTabs);
    document.body.classList.toggle('explore', h === '#/explore');
  }

  async function route() {
    const h = location.hash;
    syncTabs(h);
    if (!h.startsWith('#/wp/')) await HD.Waypoints.closeEditor();   // saves any waypoint changes
    if (isHome(h)) HD.Home.show(); else if (!h.startsWith('#/wp/')) HD.Home.hide();
    if (h.match(/^#\/go(\/|$)/)) {
      await navInit;
      HD.History.hideAll(); HD.Waypoints.hidePlaces();
      HD.Nav.show(h.length > 5 ? decodeURIComponent(h.slice(5)) : '');
    } else HD.Nav.hide();
    if (h.match(/^#\/go(\/|$)/)) {
      /* handled above */
    } else if (h.startsWith('#/wp/')) {
      HD.Waypoints.showEditor(decodeURIComponent(h.slice(5)));      // opens on top of whatever screen is under it
    } else if (h.startsWith('#/hike/')) {
      HD.Waypoints.hidePlaces(); HD.History.showDetail(decodeURIComponent(h.slice(7)));
    } else if (h === '#/hikes') {
      HD.Waypoints.hidePlaces(); HD.History.showList();
    } else if (h === '#/places') {
      HD.History.hideAll(); HD.Waypoints.showPlaces();
    } else if (h === '#/group' || h.startsWith('#/join/')) {
      HD.History.hideAll(); HD.Waypoints.hidePlaces();
      HD.Group.show(h.startsWith('#/join/') ? decodeURIComponent(h.slice(7)) : '');
    } else if (h === '#/health') {
      HD.History.hideAll(); HD.Waypoints.hidePlaces(); HD.Native.showHealth();
    } else if (h === '#/goals') {
      HD.History.hideAll(); HD.Waypoints.hidePlaces(); HD.Goals.show();
    } else if (h === '#/trails') {
      HD.History.hideAll(); HD.Waypoints.hidePlaces(); HD.Trails.show();
    } else if (h === '#/weather') {
      HD.History.hideAll(); HD.Waypoints.hidePlaces(); HD.Weather.show();
    } else if (h === '#/chat') {
      HD.History.hideAll(); HD.Waypoints.hidePlaces(); HD.Chat.show();
    } else if (h === '#/offline') {
      HD.History.hideAll(); HD.Waypoints.hidePlaces(); HD.Offline.showList();
    } else {
      HD.History.hideAll(); HD.Waypoints.hidePlaces();
    }
    if (h !== '#/offline') HD.Offline.hideList();
    if (h !== '#/group' && !h.startsWith('#/join/')) HD.Group.hide();
    if (h !== '#/chat') HD.Chat.hide();
    if (h !== '#/weather') HD.Weather.hide();
    if (h !== '#/trails') HD.Trails.hide();
    if (h !== '#/goals') HD.Goals.hide();
    if (h !== '#/health') HD.Native.hideHealth();
  }
  window.addEventListener('hashchange', route);
  route();

  // ---------- Service worker (offline support) ----------
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW registration failed', e));
    });
  }

  // Start locating automatically if permission was already granted
  if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: 'geolocation' }).then((s) => { if (s.state === 'granted') startWatching(); }).catch(() => {});
  }
})();
