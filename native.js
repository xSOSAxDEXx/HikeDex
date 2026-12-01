/* HikeDex — Android app extras (only active inside the Android app; the website ignores this).
   - GPS through the native background-location plugin. While RECORDING or SHARING, Android shows a
     "HikeDex is recording / sharing" notification and GPS keeps running with the screen off.
   - Real Android notifications for group messages, Need help and safety alerts while HikeDex is in
     the background.
   - Health Connect: add your watch's heart rate to hikes, import workouts from other apps,
     and write the distance of hikes you record.
   - "Update available" banner when a newer APK is on GitHub.                                      */
window.HD = window.HD || {};

HD.Native = (() => {
  'use strict';

  const C = window.Capacitor;
  const available = !!(C && C.isNativePlatform && C.isNativePlatform());
  const P = available ? C.Plugins : {};
  const BG = P.BackgroundGeolocation;
  const LN = P.LocalNotifications;
  const Health = P.Health || P.CapacitorHealth;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };
  let toast = (m) => console.log(m);

  // ================= GPS =================
  let watcherId = null, bgMode = null, onPos = null, onErr = null;

  function toPosition(l) {
    return {
      coords: { latitude: l.latitude, longitude: l.longitude, accuracy: l.accuracy, altitude: l.altitude ?? null,
                altitudeAccuracy: l.altitudeAccuracy ?? null, speed: l.speed ?? null, heading: l.bearing ?? null },
      timestamp: l.time || Date.now()
    };
  }

  async function addWatcher(background) {
    const opts = { requestPermissions: true, stale: false, distanceFilter: 0 };
    if (background) {
      opts.backgroundTitle = background.title;
      opts.backgroundMessage = background.message;      // this is what keeps GPS alive with the screen off
    }
    watcherId = await BG.addWatcher(opts, (loc, err) => {
      if (err) {
        if (err.code === 'NOT_AUTHORIZED') onErr && onErr({ code: 1, message: 'Location permission denied' });
        else onErr && onErr({ code: 2, message: err.message || 'Location error' });
        return;
      }
      if (loc && onPos) onPos(toPosition(loc));
    });
  }

  /** Start GPS (replaces navigator.geolocation.watchPosition inside the app). */
  async function startLocation(posCb, errCb) {
    onPos = posCb; onErr = errCb;
    if (watcherId !== null) return;
    bgMode = null;
    await addWatcher(null);
  }
  async function stopLocation() {
    if (watcherId !== null) { try { await BG.removeWatcher({ id: watcherId }); } catch { /* ignore */ } }
    watcherId = null; bgMode = null;
  }

  /** Switch background tracking on/off (notification text says why). Called every few seconds. */
  async function setBackground(reason) {
    if (!available || !BG || watcherId === null) return;
    const key = reason ? reason.title + '|' + reason.message : null;
    if (key === bgMode) return;
    bgMode = key;
    try { await BG.removeWatcher({ id: watcherId }); } catch { /* ignore */ }
    watcherId = null;
    if (reason) await ensureNotificationPermission();
    await addWatcher(reason);
    if (reason && !load('hd:batteryTipShown', false)) {
      save('hd:batteryTipShown', true);
      setTimeout(() => toast('Tip: if recording stops with the screen off, set Settings → Apps → HikeDex → Battery → Unrestricted.', 9000), 2500);
    }
  }
  const openSettings = () => BG && BG.openSettings();

  // ================= Notifications =================
  let notifId = 1;
  async function ensureNotificationPermission() {
    if (!LN) return false;
    try {
      const s = await LN.checkPermissions();
      if (s.display === 'granted') return true;
      const r = await LN.requestPermissions();
      return r.display === 'granted';
    } catch { return false; }
  }
  /** Show an Android notification, but only when HikeDex isn't on screen. */
  async function notify(title, body, { urgent = false, force = false } = {}) {
    if (!available || !LN) return;
    if (!force && document.visibilityState === 'visible') return;
    try {
      await LN.schedule({ notifications: [{ id: notifId++ % 100000, title, body, smallIcon: undefined,
        channelId: urgent ? 'hikedex-urgent' : 'hikedex', extra: { urgent } }] });
    } catch (e) { console.warn('notify', e); }
  }
  async function setupChannels() {
    if (!LN || !LN.createChannel) return;
    try {
      await LN.createChannel({ id: 'hikedex', name: 'Group messages', description: 'Chat and statuses from your group', importance: 4, vibration: true });
      await LN.createChannel({ id: 'hikedex-urgent', name: 'Need help & safety alerts', description: 'Need help calls and safety alerts', importance: 5, vibration: true });
    } catch (e) { console.warn('channels', e); }
  }

  // ================= Health Connect =================
  const READ = ['heartRate', 'workouts', 'distance', 'steps', 'totalCalories'];
  const WRITE = ['distance'];
  async function hcStatus() {
    if (!Health) return { available: false, reason: 'Health plugin missing' };
    try { return await Health.isAvailable(); } catch (e) { return { available: false, reason: e.message }; }
  }
  async function hcConnect() {
    const st = await hcStatus();
    if (!st.available) { toast('Health Connect isn’t available on this phone' + (st.reason ? ` (${st.reason})` : '') + '. Install it from the Play Store, or update Android.', 7000); return false; }
    try {
      const r = await Health.requestAuthorization({ read: READ, write: WRITE });
      const ok = (r.readAuthorized || []).includes('heartRate') || (r.readAuthorized || []).includes('workouts');
      save('hd:hcConnected', ok);
      toast(ok ? 'Health Connect connected' : 'Health Connect permissions were not granted', 4000);
      renderHealth();
      return ok;
    } catch (e) { console.warn(e); toast('Health Connect error: ' + e.message, 6000); return false; }
  }

  /** Add heart rate from Health Connect (e.g. your watch) to hikes that don't have it yet. */
  async function hcAddHeartRate() {
    if (!load('hd:hcConnected', false) && !(await hcConnect())) return;
    const hikes = (await HD.db.allHikes()).filter((h) => h.status === 'saved' && h.kind !== 'route' && !(h.stats && h.stats.avgHr) && h.endedAt > h.startedAt);
    let added = 0;
    for (const h of hikes.slice(-50)) {
      try {
        const { samples } = await Health.readSamples({ dataType: 'heartRate', startDate: new Date(h.startedAt).toISOString(), endDate: new Date(h.endedAt).toISOString(), limit: 10000, ascending: true });
        const hr = (samples || []).map((s) => ({ t: Date.parse(s.startDate), bpm: Math.round(s.value) })).filter((s) => s.bpm > 30 && s.bpm < 230);
        if (hr.length < 5) continue;
        h.hrSamples = hr.length > 2000 ? hr.filter((_, i) => i % Math.ceil(hr.length / 2000) === 0) : hr;
        h.stats.avgHr = Math.round(hr.reduce((s, x) => s + x.bpm, 0) / hr.length);
        h.stats.maxHr = Math.max(...hr.map((x) => x.bpm));
        await HD.db.putHike(h);
        added++;
      } catch (e) { console.warn('hr', e); }
    }
    toast(added ? `Added heart rate to ${added} hike${added > 1 ? 's' : ''}` : 'No heart-rate data found for your hikes (watch synced to Health Connect?)', 5000);
    renderHealth();
  }

  /** List recent workouts from other apps (Samsung Health, Fitbit, Garmin…) to import as hikes. */
  async function hcListWorkouts() {
    if (!load('hd:hcConnected', false) && !(await hcConnect())) return;
    $('hcWorkouts').innerHTML = '<li class="empty">Loading…</li>';
    try {
      const start = new Date(Date.now() - 30 * 86400000).toISOString();
      const { workouts } = await Health.queryWorkouts({ startDate: start, endDate: new Date().toISOString(), limit: 100, ascending: false });
      const have = new Set((await HD.db.allHikes()).map((h) => h.health && h.health.platformId).filter(Boolean));
      const list = (workouts || []).filter((w) => w.totalDistance > 200);
      hcCache = list;
      $('hcWorkouts').innerHTML = list.length ? list.map((w, i) => {
        const done = have.has(w.platformId);
        return `<li class="area-row"><div class="hr-name">${esc(prettyType(w.workoutType))} · ${(w.totalDistance / 1609.344).toFixed(2)} mi</div>
          <div class="hr-date">${new Date(w.startDate).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${Math.round(w.duration / 60)} min · from ${esc(w.sourceName || 'another app')}</div>
          <div class="area-actions">${done ? '<span class="dlabel">✓ Imported</span>' : `<button class="btn small primary" data-hc-import="${i}">Import as hike</button>`}</div></li>`;
      }).join('') : '<li class="empty">No workouts over 0.1 mi in the last 30 days.</li>';
    } catch (e) { console.warn(e); $('hcWorkouts').innerHTML = `<li class="empty">Couldn’t read workouts: ${esc(e.message)}</li>`; }
  }
  let hcCache = [];
  const prettyType = (t) => String(t || 'Workout').replace(/[_-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  async function hcImport(i) {
    const w = hcCache[i]; if (!w) return;
    const startedAt = Date.parse(w.startDate), endedAt = Date.parse(w.endDate);
    const hike = {
      id: 'h' + Date.now() + Math.random().toString(36).slice(2, 6), name: `${prettyType(w.workoutType)} (${w.sourceName || 'Health Connect'})`,
      status: 'saved', startedAt, endedAt, pausedMs: 0, pausedAt: null, updatedAt: Date.now(),
      imported: { file: 'Health Connect', at: Date.now() }, health: { platformId: w.platformId, source: w.sourceName },
      stats: { distM: w.totalDistance || 0, movingMs: (w.duration || 0) * 1000, elapsedMs: endedAt - startedAt, gainM: 0, lossM: 0, points: 0 }
    };
    try {
      const { samples } = await Health.readSamples({ dataType: 'heartRate', startDate: w.startDate, endDate: w.endDate, limit: 10000, ascending: true });
      const hr = (samples || []).map((s) => ({ t: Date.parse(s.startDate), bpm: Math.round(s.value) })).filter((s) => s.bpm > 30);
      if (hr.length >= 5) { hike.hrSamples = hr; hike.stats.avgHr = Math.round(hr.reduce((s, x) => s + x.bpm, 0) / hr.length); hike.stats.maxHr = Math.max(...hr.map((x) => x.bpm)); }
    } catch { /* heart rate optional */ }
    await HD.db.putHike(hike);
    toast(`Imported “${hike.name}” (no route — Health Connect doesn’t share routes with other apps)`, 6000);
    hcListWorkouts();
  }

  /** After you save a recorded hike, also write its distance to Health Connect. */
  async function hcWriteHike(hike) {
    if (!available || !Health || !load('hd:hcConnected', false) || !load('hd:hcWrite', true)) return;
    try {
      await Health.saveSample({ dataType: 'distance', value: Math.round(hike.stats.distM), unit: 'meter',
        startDate: new Date(hike.startedAt).toISOString(), endDate: new Date(hike.endedAt).toISOString() });
    } catch (e) { console.warn('hc write', e); }
  }

  function renderHealth() {
    if (!$('healthView')) return;
    const on = load('hd:hcConnected', false);
    $('hcState').textContent = on ? '✓ Connected' : 'Not connected';
    $('hcConnect').textContent = on ? 'Check permissions again' : 'Connect Health Connect';
    $('hcWrite').checked = load('hd:hcWrite', true);
  }
  function showHealth() { $('healthView').classList.remove('hidden'); renderHealth(); }
  const hideHealth = () => $('healthView') && $('healthView').classList.add('hidden');

  // ================= Update check =================
  async function checkUpdate() {
    try {
      const mine = await (await fetch('version.json', { cache: 'no-store' })).json();
      const r = await fetch('https://api.github.com/repos/xSOSAxDEXx/HikeDex/releases/latest', { headers: { Accept: 'application/vnd.github+json' } });
      if (!r.ok) return;
      const rel = await r.json();
      const latest = parseInt(String(rel.tag_name || '').replace(/\D/g, ''), 10);
      if (latest > mine.versionCode && load('hd:skipVersion', 0) !== latest) {
        $('updText').textContent = `A new version of HikeDex is ready (1.0.${latest}; you have 1.0.${mine.versionCode}).`;
        $('updBanner').dataset.v = latest;
        $('updBanner').classList.remove('hidden');
      }
    } catch { /* offline: try next time */ }
  }

  function init(o = {}) {
    if (o.toast) toast = o.toast;
    document.body.classList.toggle('native-app', available);
    if (!available) return;
    setupChannels();
    $('healthBtn').addEventListener('click', () => { location.hash = '#/health'; });
    $('hcBack').addEventListener('click', () => history.back());
    $('hcConnect').addEventListener('click', hcConnect);
    $('hcHr').addEventListener('click', hcAddHeartRate);
    $('hcList').addEventListener('click', hcListWorkouts);
    $('hcSettings').addEventListener('click', () => Health && Health.openHealthConnectSettings && Health.openHealthConnectSettings());
    $('hcWrite').addEventListener('change', (e) => save('hd:hcWrite', e.target.checked));
    $('hcWorkouts').addEventListener('click', (e) => { const b = e.target.closest('[data-hc-import]'); if (b) hcImport(+b.dataset.hcImport); });
    $('locSettings').addEventListener('click', openSettings);
    $('updGet').addEventListener('click', () => { location.href = 'https://github.com/xSOSAxDEXx/HikeDex/releases/latest/download/HikeDex.apk'; });
    $('updLater').addEventListener('click', () => { save('hd:skipVersion', parseInt($('updBanner').dataset.v, 10)); $('updBanner').classList.add('hidden'); });
    setTimeout(checkUpdate, 4000);
  }

  return { available, init, startLocation, stopLocation, setBackground, notify, hcWriteHike, showHealth, hideHealth, ensureNotificationPermission };
})();
