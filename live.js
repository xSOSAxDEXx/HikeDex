/* HikeDex — Phase 2, step 2: live group locations.
   - "Sharing" switch on the map (OFF by default; turns itself off after 12 hours)
   - While sharing: your position goes to your group every 15 s when moving, 60 s when stopped
   - Group members appear on your map with their name and how long ago they updated
   Positions travel over the group's private Supabase Realtime channel ("group:<id>").
   The server also keeps each member's LATEST position (table last_locations) so someone
   opening the app mid-hike sees everyone right away; it's deleted 24 h after it stops updating. */
window.HD = window.HD || {};

HD.Live = (() => {
  'use strict';

  const SEND_MOVING_MS = 15000, SEND_STILL_MS = 60000, MOVE_M = 10;
  const STALE_MS = 3 * 60000;              // grey out a member after 3 minutes without an update
  const AUTO_OFF_MS = 12 * 3600000;        // sharing switches itself off after 12 hours
  const COLORS = ['#d9480f', '#1971c2', '#7048e8', '#c2255c', '#2b8a3e', '#e67700', '#0c8599', '#5f3dc4'];

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };
  const colorFor = (id) => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
  const ago = (ms) => ms < 60000 ? 'now' : ms < 3600000 ? `${Math.floor(ms / 60000)} min` : `${Math.floor(ms / 3600000)} h`;

  let opts = {};               // { map, layersControl, toast, getMyPos, startGps }
  let layer = null;
  let channel = null, channelGroupId = null, ready = false, retryTimer = null, retries = 0;
  let me = null;               // my user id
  let sharing = false;
  let lastSent = null;         // { lat, lng, t }
  let latestFix = null;        // newest GPS reading
  const mates = new Map();     // user_id -> { name, lat, lng, alt, acc, ts, marker }
  const listeners = {};        // other features (chat) listening on the same group channel
  const readyHooks = [];
  const locHooks = [];         // safety alerts watch every position update
  const toast = (m, ms) => (opts.toast || console.log)(m, ms);

  // ---------- Keep screen on while sharing (Chrome stops GPS when the screen goes off) ----------
  let wake = null;
  async function grabWake() {
    if (HD.Native && HD.Native.available) return;          // Android app: background location instead
    if (!sharing || !('wakeLock' in navigator) || document.visibilityState !== 'visible' || wake) return;
    try { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } catch { /* battery saver */ }
  }
  function dropWake() { if (wake) { wake.release().catch(() => {}); wake = null; } }

  // ---------- Channel ----------
  async function connect() {
    const g = HD.Group.current;
    if (!g || !HD.Group.configured || !navigator.onLine) return;
    if (channel && channelGroupId === g.id) return;
    disconnect();
    let c;
    try {
      c = HD.Group._client();
      const { data } = await c.auth.getSession();
      if (!data || !data.session) return;               // not signed in yet (Group screen does that)
      me = data.session.user.id;
      if (c.realtime && c.realtime.setAuth) await c.realtime.setAuth(data.session.access_token);
    } catch (e) { console.warn('live connect', e); return; }

    channelGroupId = g.id;
    channel = c.channel('group:' + g.id, { config: { private: true, broadcast: { self: false } } });
    channel.on('broadcast', { event: 'loc' }, ({ payload }) => receive(payload));
    channel.on('broadcast', { event: 'loc-off' }, ({ payload }) => removeMate(payload && payload.from));
    for (const ev of Object.keys(listeners)) {
      channel.on('broadcast', { event: ev }, ({ payload }) => listeners[ev].forEach((f) => f(payload)));
    }
    channel.subscribe((status, err) => {
      ready = status === 'SUBSCRIBED';
      if (ready) { retries = 0; readyHooks.forEach((f) => f()); }
      updateUi();
      if (ready && sharing && latestFix) send(true);
      // Connection refused or dropped (e.g. weak signal, or Supabase still warming up): try again with growing pauses
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || (status === 'CLOSED' && channel)) {
        if (err) console.warn('live channel', status, err.message || err);
        scheduleRetry();
      }
    });
    loadLatest();
  }
  function scheduleRetry() {
    if (retryTimer) return;
    const delay = Math.min(60000, 3000 * 2 ** retries++);   // 3 s, 6 s, 12 s … up to 1 min
    retryTimer = setTimeout(() => { retryTimer = null; disconnect(); connect(); }, delay);
  }
  function disconnect() {
    ready = false;
    const ch = channel;
    channel = null; channelGroupId = null;                    // cleared first so the CLOSED event doesn't trigger a retry
    if (ch) { try { HD.Group._client().removeChannel(ch); } catch { /* ignore */ } }
  }

  // Positions saved on the server (for people who were sharing before we opened the app)
  async function loadLatest() {
    const g = HD.Group.current; if (!g) return;
    try {
      const c = HD.Group._client();
      const names = Object.fromEntries((load('hd:groupMembers', []) || []).map((m) => [m.user_id, m.display_name]));
      const { data, error } = await c.from('last_locations').select('user_id,lat,lng,alt,acc,updated_at').eq('group_id', g.id);
      if (error) throw error;
      for (const r of data || []) {
        if (r.user_id === me) continue;
        receive({ from: r.user_id, name: names[r.user_id] || 'Member', ts: Date.parse(r.updated_at),
                  body: { lat: r.lat, lng: r.lng, alt: r.alt, acc: r.acc } }, true);
      }
    } catch (e) { console.warn('loadLatest', e); }
  }

  // ---------- Sending ----------
  function packet() {
    const g = HD.Group.current, c = latestFix.coords;
    return {
      id: (crypto.randomUUID ? crypto.randomUUID() : 'p' + Date.now() + Math.random()), groupId: g.id, from: me,
      name: load('hd:myName', 'Me'), ts: Date.now(), kind: 'loc',
      body: { lat: +c.latitude.toFixed(6), lng: +c.longitude.toFixed(6), alt: c.altitude == null ? null : Math.round(c.altitude), acc: Math.round(c.accuracy) }
    };
  }
  async function send(force = false) {
    if (!sharing || !ready || !latestFix || !HD.Group.current) return;
    const c = latestFix.coords, now = Date.now();
    const moved = lastSent ? HD.Stats.haversine(lastSent, { lat: c.latitude, lng: c.longitude }) : Infinity;
    const since = lastSent ? now - lastSent.t : Infinity;
    if (!force && !((moved >= MOVE_M && since >= SEND_MOVING_MS) || since >= SEND_STILL_MS)) return;
    const p = packet();
    lastSent = { lat: c.latitude, lng: c.longitude, t: now };
    try {
      await channel.send({ type: 'broadcast', event: 'loc', payload: p });
      // keep the latest position on the server too (one row per member, overwritten each time)
      HD.Group._client().from('last_locations').upsert({
        group_id: p.groupId, user_id: me, lat: p.body.lat, lng: p.body.lng, alt: p.body.alt, acc: p.body.acc,
        updated_at: new Date(p.ts).toISOString()
      }, { onConflict: 'group_id,user_id' }).then(({ error }) => { if (error) console.warn('upsert', error); });
      $('shareSub').textContent = 'sent just now';
    } catch (e) { console.warn('send', e); }
  }

  /** Called by the app with every GPS reading. */
  function onPosition(pos) {
    latestFix = pos;
    if (sharing) send();
  }

  async function setSharing(on) {
    if (on) {
      if (!HD.Group.current) { toast('Join or create a group first (Group tab)'); location.hash = '#/group'; return; }
      if (!navigator.onLine) toast('No signal right now — your location will be shared once you’re back online.', 4500);
      sharing = true;
      save('hd:sharingSince', Date.now());
      opts.startGps && opts.startGps();
      await connect();
      if (latestFix) send(true);
      grabWake();
      toast(`Sharing your location with “${HD.Group.current.name}”`, 3500);
    } else {
      sharing = false;
      save('hd:sharingSince', null);
      dropWake();
      lastSent = null;
      try {
        if (channel && ready) channel.send({ type: 'broadcast', event: 'loc-off', payload: { from: me } });
        if (HD.Group.current && me) HD.Group._client().from('last_locations').delete().eq('group_id', HD.Group.current.id).eq('user_id', me).then(() => {});
      } catch { /* offline: the server forgets it within 24 h anyway */ }
      toast('Location sharing is OFF');
    }
    updateUi();
  }

  // ---------- Receiving / markers ----------
  function receive(p, quiet = false) {
    if (!p || !p.from || p.from === me || !p.body) return;
    if (HD.Group.current && p.groupId && p.groupId !== HD.Group.current.id) return;
    const prev = mates.get(p.from);
    if (prev && prev.ts > p.ts) return;                    // older than what we have
    const m = prev || { marker: null };
    Object.assign(m, { name: p.name || (prev && prev.name) || 'Member', lat: p.body.lat, lng: p.body.lng,
                       alt: p.body.alt, acc: p.body.acc, ts: p.ts || Date.now() });
    if (!m.marker) {
      m.marker = L.marker([m.lat, m.lng], { icon: mateIcon(p.from, m), zIndexOffset: 500, title: m.name })
        .on('click', () => toast(mateSummary(p.from), 5000))
        .addTo(layer);
      if (!quiet) toast(`${m.name} is sharing their location`, 2500);
    } else {
      m.marker.setLatLng([m.lat, m.lng]);
      m.marker.setIcon(mateIcon(p.from, m));
    }
    mates.set(p.from, m);
    locHooks.forEach((f) => { try { f(p.from, m); } catch (e) { console.warn(e); } });
    updateUi();
  }
  function removeMate(id) {
    const m = mates.get(id); if (!m) return;
    if (m.marker) layer.removeLayer(m.marker);
    mates.delete(id);
    toast(`${m.name} stopped sharing`, 2500);
    updateUi();
  }
  function mateIcon(id, m) {
    const age = Date.now() - m.ts, stale = age > STALE_MS;
    return L.divIcon({
      className: 'mate-icon',
      html: `<div class="mate${stale ? ' stale' : ''}"><span class="mate-dot" style="background:${stale ? '#8a958d' : colorFor(id)}">${esc(m.name.slice(0, 1).toUpperCase())}</span>` +
            `<span class="mate-name">${esc(m.name)}${age > 60000 ? ' · ' + ago(age) : ''}</span></div>`,
      iconSize: [30, 30], iconAnchor: [15, 15]
    });
  }
  function mateSummary(id) {
    const m = mates.get(id); if (!m) return '';
    const mine = opts.getMyPos && opts.getMyPos();
    let d = '';
    if (mine) {
      const mi = HD.Stats.haversine(mine, m) / 1609.344;
      d = ` · ${mi < 0.1 ? Math.round(mi * 5280) + ' ft' : mi.toFixed(2) + ' mi'} away`;
    }
    return `${m.name}: updated ${ago(Date.now() - m.ts)}${Date.now() - m.ts >= 60000 ? ' ago' : ''}${d}${m.alt != null ? ` · ${Math.round(m.alt * 3.28084).toLocaleString()} ft` : ''}`;
  }

  // ---------- On-screen switch ----------
  function updateUi() {
    const inGroup = !!HD.Group.current;
    $('shareBar').classList.toggle('hidden', !inGroup);
    $('shareBar').classList.toggle('on', sharing);
    $('shareTitle').textContent = sharing ? 'Sharing ON' : 'Sharing OFF';
    const n = mates.size;
    $('shareSub').textContent = !navigator.onLine ? 'no signal' : !ready && inGroup ? 'connecting…' :
      `${n ? n + ' in group visible' : 'nobody else sharing'}`;
  }

  function tick() {
    // refresh "x min ago" labels and grey-out
    for (const [id, m] of mates) if (m.marker) m.marker.setIcon(mateIcon(id, m));
    // auto-off after 12 h
    const since = load('hd:sharingSince', null);
    if (sharing && since && Date.now() - since > AUTO_OFF_MS) { setSharing(false); toast('Location sharing turned off automatically after 12 hours', 6000); }
    if (sharing) send();
    updateUi();
  }

  function onGroupChange() {
    for (const [, m] of mates) if (m.marker) layer.removeLayer(m.marker);
    mates.clear();
    if (!HD.Group.current && sharing) { sharing = false; save('hd:sharingSince', null); dropWake(); }
    disconnect();
    connect();
    updateUi();
  }

  function init(o) {
    opts = o;
    layer = L.layerGroup().addTo(o.map);
    o.layersControl.addOverlay(layer, 'Group members');
    $('shareToggle').addEventListener('click', () => setSharing(!sharing));
    document.addEventListener('hd:groupchange', onGroupChange);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') { grabWake(); connect(); if (sharing) send(true); }
    });
    window.addEventListener('online', () => { connect(); updateUi(); });
    window.addEventListener('offline', updateUi);
    setInterval(tick, 15000);

    // Was sharing on when the app last closed (e.g. a crash mid-hike)? Keep it on, but say so.
    const since = load('hd:sharingSince', null);
    if (since && HD.Group.current && Date.now() - since < AUTO_OFF_MS) {
      sharing = true; opts.startGps && opts.startGps();
      setTimeout(() => toast('Location sharing is still ON from before', 4000), 1500);
    } else save('hd:sharingSince', null);
    updateUi();
    connect();
  }

  /** Let another feature listen for a broadcast event on the group channel (call before init). */
  function on(event, fn) { (listeners[event] = listeners[event] || []).push(fn); }
  /** Send a broadcast to the group; resolves false if not connected right now. */
  async function broadcast(event, payload) {
    if (!channel || !ready) return false;
    try { const r = await channel.send({ type: 'broadcast', event, payload }); return r === 'ok'; } catch { return false; }
  }
  const onReady = (fn) => readyHooks.push(fn);
  const onLoc = (fn) => locHooks.push(fn);

  return { init, onPosition, connect, on, broadcast, onReady, onLoc, colorFor, get ready() { return ready; }, get me() { return me; },
           get sharing() { return sharing; }, _mates: mates };
})();
