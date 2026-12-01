/* HikeDex — Phase 2, step 5: safety alerts.
   Each phone watches the group members who are sharing their location and warns if:
     • STOPPED     — a member hasn't moved more than ~100 ft for 20 minutes (their updates still arrive)
     • OFF ROUTE   — a member (or you) is more than 330 ft from the group's route for 5 minutes
                     (the group's route = the newest route shared in chat in the last 24 hours)
     • NOT HEARD   — no update from a sharing member for 30 minutes (soft grey notice; usually no signal)
   "Taking a break" pauses the stopped alert for that person for 30 min; "Back at car" pauses all
   alerts for them for 3 hours. Alerts can be snoozed for 30 minutes.                                    */
window.HD = window.HD || {};

HD.Safety = (() => {
  'use strict';

  // Thresholds chosen for this app
  const STOP_RADIUS_M = 30;               // ≈ 100 ft
  const STOP_MS = 20 * 60000;              // 20 minutes
  const OFF_ROUTE_M = 100;                 // ≈ 330 ft
  const OFF_ROUTE_MS = 5 * 60000;          // 5 minutes
  const SILENT_MS = 30 * 60000;            // 30 minutes
  const SNOOZE_MS = 30 * 60000;
  const BREAK_MS = 30 * 60000, CAR_MS = 3 * 3600000;
  const ROUTE_MAX_AGE = 24 * 3600000;

  const $ = (id) => document.getElementById(id);
  const now = () => Date.now();

  let opts = {};                           // { map, toast, getMyPos }
  const track = new Map();                 // member id -> { anchor:{lat,lng,t}, offSince }
  const pauses = new Map();                // `${id}:${type}` or `${id}:*` -> until (ms)
  const fired = new Map();                 // `${id}:${type}` -> true while the condition lasts
  let queue = [];                          // alerts waiting to be shown { key, id, type, name, text, lat, lng, soft }
  let showing = null;
  let me = { offSince: null };
  const toast = (m, ms) => (opts.toast || console.log)(m, ms);

  // ---------- Geometry ----------
  function distToRouteM(pt, route) {
    const lat0 = pt.lat * Math.PI / 180, kx = 111320 * Math.cos(lat0), ky = 111132;
    const px = pt.lng * kx, py = pt.lat * ky;
    let best = Infinity;
    for (let i = 1; i < route.length; i++) {
      const ax = route[i - 1][1] * kx, ay = route[i - 1][0] * ky, bx = route[i][1] * kx, by = route[i][0] * ky;
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
      const ex = ax + t * dx - px, ey = ay + t * dy - py;
      best = Math.min(best, Math.sqrt(ex * ex + ey * ey));
    }
    return best;
  }
  function groupRoute() {
    const msgs = HD.Chat.all();
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i];
      if (m.kind === 'route' && m.body && m.body.pts && m.body.pts.length > 1 && now() - m.ts < ROUTE_MAX_AGE) return m;
    }
    return null;
  }
  const fmtDist = (m) => { const mi = m / 1609.344; return mi < 0.1 ? `${Math.round(m * 3.28084)} ft` : `${mi.toFixed(2)} mi`; };
  const mins = (ms) => `${Math.round(ms / 60000)} min`;

  // ---------- Pauses / snoozes ----------
  const paused = (id, type) => {
    const t = now();
    return (pauses.get(`${id}:${type}`) || 0) > t || (pauses.get(`${id}:*`) || 0) > t;
  };
  // A snooze/pause silences the alert for a while, then lets it fire again if the situation is still true
  function pause(id, type, ms) { pauses.set(`${id}:${type}`, now() + ms); fired.delete(`${id}:${type}`); dropQueued(id, type); }

  // ---------- Watching members ----------
  function onLoc(id, m) {
    const t = track.get(id) || { anchor: null, offSince: null };
    const at = m.ts || now();
    const afterGap = t.lastSeen && at - t.lastSeen > SILENT_MS;   // we don't know what happened while they were silent
    t.lastSeen = at;
    if (!t.anchor || afterGap || HD.Stats.haversine(t.anchor, m) > STOP_RADIUS_M) {
      t.anchor = { lat: m.lat, lng: m.lng, t: at };          // they moved: restart the stopped clock
      clear(id, 'stopped');
    }
    const r = groupRoute();
    if (r) {
      const d = distToRouteM(m, r.body.pts);
      if (d > OFF_ROUTE_M) t.offSince = t.offSince || at;
      else { t.offSince = null; clear(id, 'off'); }
      t.offDist = d;
    } else { t.offSince = null; clear(id, 'off'); }
    clear(id, 'silent');
    track.set(id, t);
    evaluate();
  }

  function evaluate() {
    const t = now();
    for (const [id, m] of HD.Live._mates) {
      const tr = track.get(id); if (!tr) continue;
      const age = t - m.ts;
      if (age > SILENT_MS) {
        raise(id, 'silent', m, `No update from ${m.name} for ${mins(age)} (probably no signal or low battery)`, true);
        continue;                                            // can't judge stopped/off-route without updates
      }
      if (tr.anchor && t - tr.anchor.t >= STOP_MS && age < 5 * 60000) {
        raise(id, 'stopped', m, `${m.name} hasn't moved for ${mins(t - tr.anchor.t)}`);
      }
      if (tr.offSince && t - tr.offSince >= OFF_ROUTE_MS) {
        raise(id, 'off', m, `${m.name} is ${fmtDist(tr.offDist)} off the group route (for ${mins(t - tr.offSince)})`);
      }
    }
    // forget members who stopped sharing
    for (const id of [...track.keys()]) if (!HD.Live._mates.has(id)) { track.delete(id); ['stopped', 'off', 'silent'].forEach((ty) => clear(id, ty)); }
    showNext();
  }

  /** You: off the group route? */
  function onMyPosition(pos) {
    const r = groupRoute();
    if (!r || !HD.Group.current) { me.offSince = null; clear('me', 'off'); return; }
    const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    if (pos.coords.accuracy > 50) return;                   // too fuzzy to judge
    const d = distToRouteM(p, r.body.pts);
    if (d > OFF_ROUTE_M) {
      me.offSince = me.offSince || now();
      if (now() - me.offSince >= OFF_ROUTE_MS) raise('me', 'off', { ...p, name: 'You' }, `You're ${fmtDist(d)} off the group route “${r.body.name}”`);
    } else { me.offSince = null; clear('me', 'off'); }
    showNext();
  }

  // ---------- Alerts ----------
  function raise(id, type, m, text, soft = false) {
    const key = `${id}:${type}`;
    if (fired.get(key) || paused(id, type)) return;
    fired.set(key, true);
    queue = queue.filter((a) => a.key !== key);
    queue.push({ key, id, type, name: m.name, text, lat: m.lat, lng: m.lng, soft, at: now() });
    if (!soft && HD.Native) HD.Native.notify('HikeDex safety alert', text, { urgent: true });
  }
  function clear(id, type) {
    const key = `${id}:${type}`;
    fired.delete(key);
    dropQueued(id, type);
    if (showing && showing.key === key) hideBanner();
  }
  function dropQueued(id, type) { queue = queue.filter((a) => a.key !== `${id}:${type}`); }

  function showNext() {
    if (showing || !queue.length) return;
    showing = queue.shift();
    const icon = showing.soft ? 'nosignal' : showing.type === 'off' ? 'compass' : 'timer';
    $('safetyText').innerHTML = HD.I(icon) + ' ' + String(showing.text).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    $('safetyBanner').classList.toggle('soft', showing.soft);
    $('safetyMore').textContent = queue.length ? `+${queue.length}` : '';
    $('safetyBanner').classList.remove('hidden');
    if (!showing.soft && navigator.vibrate) navigator.vibrate([300, 150, 300]);
  }
  function hideBanner() { $('safetyBanner').classList.add('hidden'); showing = null; setTimeout(showNext, 400); }

  // ---------- Statuses that pause alerts ----------
  function onChat(m) {
    if (!m || m.kind !== 'status' || !m.from || now() - m.ts > CAR_MS) return;
    const st = m.body && m.body.status;
    if (st === 'break') { pause(m.from, 'stopped', BREAK_MS - (now() - m.ts)); clear(m.from, 'stopped'); }
    if (st === 'car' || st === 'ok') {
      if (st === 'car') pauses.set(`${m.from}:*`, m.ts + CAR_MS);
      ['stopped', 'off', 'silent'].forEach((ty) => { clear(m.from, ty); if (st === 'ok') pause(m.from, ty, SNOOZE_MS); });
    }
    if (st === 'summit') { pause(m.from, 'stopped', BREAK_MS); clear(m.from, 'stopped'); }   // summit breaks are normal
  }

  function init(o) {
    opts = o;
    HD.Live.onLoc(onLoc);
    HD.Chat.onMessage(onChat);
    HD.Chat.all().forEach(onChat);
    $('safetyShow').addEventListener('click', () => {
      if (!showing) return;
      const a = showing;
      if (a.type === 'off' && a.id === 'me') {
        const r = groupRoute();
        if (r) HD.Share.action('show-route', r);
      } else HD.Chat.showOnMap(a.lat, a.lng);
    });
    $('safetySnooze').addEventListener('click', () => {
      if (!showing) return;
      pause(showing.id, showing.type, SNOOZE_MS);
      toast('Snoozed for 30 minutes');
      hideBanner();
    });
    $('safetyClose').addEventListener('click', hideBanner);   // stays quiet until the situation changes
    document.addEventListener('hd:groupchange', () => { track.clear(); fired.clear(); queue = []; if (showing) hideBanner(); });
    setInterval(evaluate, 15000);
  }

  return { init, onMyPosition, evaluate, _distToRouteM: distToRouteM, _track: track,
           THRESHOLDS: { STOP_MS, STOP_RADIUS_M, OFF_ROUTE_M, OFF_ROUTE_MS, SILENT_MS } };
})();
