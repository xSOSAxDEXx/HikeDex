/* HikeDex — Phase 2, step 3: group chat and quick statuses.
   - Chat screen (#/chat) with message history (server keeps 7 days; the phone keeps a copy for offline reading)
   - One-tap statuses: At summit, Need help, Heading down, Taking a break, Back at car, All good
     (statuses include your location so the group can find you)
   - "Need help" shows a red banner on everyone's map and vibrates their phone
   - No signal? Messages wait in an outbox on the phone and send automatically when you're back online

   Every message is a group packet:
     { id, groupId, from, name, ts, kind: 'chat'|'status', body: { text, status?, lat?, lng?, alt? } }
   Today packets travel through Supabase (saved in the `messages` table + broadcast on the group channel).
   A Meshtastic radio route can later call deliver()/receive() the same way.                          */
window.HD = window.HD || {};

HD.Chat = (() => {
  'use strict';

  const STATUSES = {
    summit:  { ic: 'mountain', text: 'At summit' },
    help:    { ic: 'warning',  text: 'Need help', urgent: true },
    down:    { ic: 'download', text: 'Heading down' },
    break:   { ic: 'pause',    text: 'Taking a break' },
    car:     { ic: 'car',      text: 'Back at car' },
    ok:      { ic: 'thumbsup', text: 'All good' }
  };
  for (const s of Object.values(STATUSES)) s.icon = HD.I(s.ic);
  const KEEP = 300;                     // messages kept on the phone per group

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full */ } };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));

  let opts = {};                 // { map, toast, getMyPos }
  let msgs = [];                 // this group's messages, oldest first
  let outbox = load('hd:outbox', []);
  let open = false;
  let flushing = false;
  const toast = (m, ms) => (opts.toast || console.log)(m, ms);
  const gid = () => HD.Group.current && HD.Group.current.id;
  const keyFor = (g) => 'hd:msgs:' + g;

  // ---------- Storage on the phone ----------
  function loadLocal() { msgs = gid() ? load(keyFor(gid()), []) : []; document.dispatchEvent(new CustomEvent('hd:msgsreset')); }
  function saveLocal() { if (gid()) save(keyFor(gid()), msgs.slice(-KEEP)); }
  const msgListeners = [];
  function addMsg(p) {
    if (!p || !p.id || msgs.some((m) => m.id === p.id)) return false;    // already have it (dedupe across routes)
    msgs.push(p);
    msgs.sort((a, b) => a.ts - b.ts);
    saveLocal();
    msgListeners.forEach((f) => { try { f(p); } catch (e) { console.warn(e); } });
    return true;
  }

  // ---------- Sending ----------
  function makePacket(kind, body) {
    const pos = opts.getMyPos && opts.getMyPos();
    if (kind === 'status' && pos) Object.assign(body, { lat: +pos.lat.toFixed(6), lng: +pos.lng.toFixed(6), alt: pos.alt == null ? null : Math.round(pos.alt) });
    return { id: uuid(), groupId: gid(), from: HD.Live.me || 'me', name: load('hd:myName', 'Me'), ts: Date.now(), kind, body };
  }
  function post(kind, body) {
    if (!gid()) { toast('Join or create a group first (Group tab)'); return; }
    const p = makePacket(kind, body);
    p.pending = true;
    addMsg(p);
    outbox.push(p); save('hd:outbox', outbox);
    render();
    flush();
  }
  function sendText() {
    const t = $('chatInput').value.trim().slice(0, 500);
    if (!t) return;
    $('chatInput').value = '';
    post('chat', { text: t });
  }
  let helpArmed = false, helpTimer;
  function sendStatus(key) {
    const s = STATUSES[key]; if (!s) return;
    if (s.urgent && !helpArmed) {            // two taps for "Need help" so it isn't sent by accident
      helpArmed = true;
      const b = document.querySelector('[data-status="help"]');
      if (b) b.innerHTML = HD.I('warning') + ' Tap again to send';
      clearTimeout(helpTimer);
      helpTimer = setTimeout(() => { helpArmed = false; renderChips(); }, 4000);
      return;
    }
    helpArmed = false; renderChips();
    post('status', { status: key, text: s.text });
    toast(`Sent: ${s.text}${navigator.onLine ? '' : ' (will send when you have signal)'}`, 3000);
  }

  /** Try to deliver everything in the outbox. */
  async function flush() {
    if (flushing || !outbox.length || !navigator.onLine || !HD.Group.configured) return;
    flushing = true;
    try {
      const c = HD.Group._client();
      while (outbox.length) {
        const p = outbox[0];
        const clean = { ...p }; delete clean.pending;
        if (HD.Live.me) clean.from = HD.Live.me;
        const { error } = await c.from('messages').insert({ id: p.id, group_id: p.groupId, kind: p.kind, body: { ...clean.body, name: p.name, ts: p.ts } });
        if (error && error.code !== '23505') {           // 23505 = already saved (fine)
          if (/row-level security|not a member|violates/i.test(error.message || '')) {
            outbox.shift(); markFailed(p.id);              // we're no longer in that group: drop it
            continue;
          }
          throw error;
        }
        await HD.Live.broadcast('msg', clean);             // instant delivery to phones that are online now
        outbox.shift(); save('hd:outbox', outbox);
        const m = msgs.find((x) => x.id === p.id); if (m) { delete m.pending; saveLocal(); }
      }
    } catch (e) { console.warn('chat flush', e); }
    finally { flushing = false; render(); }
  }
  function markFailed(id) { const m = msgs.find((x) => x.id === id); if (m) { m.failed = true; delete m.pending; saveLocal(); } }

  // ---------- Receiving ----------
  function receive(p, fromHistory = false) {
    if (!p || p.groupId !== gid()) return;
    if (p.from === HD.Live.me && msgs.some((m) => m.id === p.id)) return;
    if (!addMsg(p)) return;
    if (fromHistory) return;
    if (p.from !== HD.Live.me) {
      bumpUnread();
      const st = p.kind === 'status' && STATUSES[p.body.status];
      if (HD.Native) HD.Native.notify(st && st.urgent ? `SOS: ${p.name} needs help` : p.name,
        st ? st.text : HD.Share.summary(p), { urgent: !!(st && st.urgent) });
      if (st && st.urgent) showHelp(p);
      else if (!open) toast(`${p.name}: ${st ? st.text : HD.Share.summary(p)}`, 4000);
    }
    render();
  }

  /** Pull the last 7 days from the server (catches anything missed while offline). */
  async function syncHistory() {
    if (!gid() || !navigator.onLine || !HD.Group.configured) return;
    try {
      const c = HD.Group._client();
      const since = msgs.length ? new Date(Math.max(0, msgs[msgs.length - 1].ts - 10 * 60000)).toISOString() : new Date(Date.now() - 7 * 86400000).toISOString();
      const { data, error } = await c.from('messages').select('id,group_id,user_id,kind,body,created_at')
        .eq('group_id', gid()).gte('created_at', since).order('created_at', { ascending: true }).limit(KEEP);
      if (error) throw error;
      let added = 0;
      for (const r of data || []) {
        const b = r.body || {};
        const p = { id: r.id, groupId: r.group_id, from: r.user_id, name: b.name || 'Member', ts: b.ts || Date.parse(r.created_at), kind: r.kind, body: b };
        if (addMsg(p)) {
          added++;
          if (r.user_id !== HD.Live.me) {
            const st = p.kind === 'status' && STATUSES[b.status];
            if (st && st.urgent && Date.now() - p.ts < 3 * 3600000) showHelp(p);   // recent help calls still matter
            bumpUnread();
          }
        }
      }
      if (added) render();
    } catch (e) { console.warn('chat history', e); }
  }

  // ---------- Unread badge ----------
  function bumpUnread() { if (open) return; save('hd:unread', (load('hd:unread', 0) || 0) + 1); renderBadge(); }
  function renderBadge() {
    const n = load('hd:unread', 0) || 0;
    $('chatBtn').classList.toggle('hidden', !gid());
    $('chatBadge').textContent = n > 9 ? '9+' : String(n);
    $('chatBadge').classList.toggle('hidden', !n);
  }

  // ---------- "Need help" banner ----------
  function showHelp(p) {
    const mine = opts.getMyPos && opts.getMyPos();
    let where = '';
    if (p.body.lat != null) {
      if (mine) {
        const mi = HD.Stats.haversine(mine, { lat: p.body.lat, lng: p.body.lng }) / 1609.344;
        where = ` · ${mi < 0.1 ? Math.round(mi * 5280) + ' ft' : mi.toFixed(2) + ' mi'} away`;
      } else where = ' · location attached';
    }
    $('helpText').textContent = `SOS: ${p.name} needs help${where} (${timeStr(p.ts)})`;
    $('helpBanner').dataset.lat = p.body.lat ?? '';
    $('helpBanner').dataset.lng = p.body.lng ?? '';
    $('helpShow').classList.toggle('hidden', p.body.lat == null);
    $('helpBanner').classList.remove('hidden');
    if (navigator.vibrate) navigator.vibrate([400, 200, 400, 200, 800]);
  }

  // ---------- Screen ----------
  const timeStr = (t) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const dayStr = (t) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

  function renderChips() {
    $('statusChips').innerHTML = Object.entries(STATUSES).map(([k, s]) =>
      `<button class="status-chip${s.urgent ? ' urgent' : ''}" data-status="${k}">${s.icon} ${s.text}</button>`).join('');
  }

  function render() {
    renderBadge();
    if (!open) return;
    const g = HD.Group.current;
    $('chatTitle').textContent = g ? g.name : 'Group chat';
    $('chatEmpty').classList.toggle('hidden', !!msgs.length);
    let lastDay = '';
    $('chatList').innerHTML = msgs.map((m) => {
      const mine = m.from === HD.Live.me || (m.pending && m.from === 'me');
      const day = dayStr(m.ts);
      const sep = day !== lastDay ? `<li class="day-sep">${day}</li>` : '';
      lastDay = day;
      const state = m.pending ? ' · waiting for signal' : m.failed ? ' · not sent' : '';
      if (m.kind === 'route' || m.kind === 'waypoint' || m.kind === 'meet') {
        return `${sep}<li class="status-msg share-msg${mine ? ' mine' : ''}">${HD.Share.card(m, mine)}<span class="msg-meta">${timeStr(m.ts)}${state}</span></li>`;
      }
      if (m.kind === 'status') {
        const st = STATUSES[m.body.status] || { icon: HD.I('pin'), text: m.body.text };
        const map = m.body.lat != null ? `<button class="link-btn map-link" data-lat="${m.body.lat}" data-lng="${m.body.lng}">${HD.I('pin')} Show on map</button>` : '';
        return `${sep}<li class="status-msg${st.urgent ? ' urgent' : ''}${mine ? ' mine' : ''}">
          <span class="st-icon">${st.icon}</span><span class="st-body"><b>${esc(mine ? 'You' : m.name)}</b> ${esc(st.text)}
          <span class="msg-meta">${timeStr(m.ts)}${state}${m.body.alt != null ? ' · ' + Math.round(m.body.alt * 3.28084).toLocaleString() + ' ft' : ''}</span>${map}</span></li>`;
      }
      return `${sep}<li class="bubble-row${mine ? ' mine' : ''}"><div class="bubble">
        ${mine ? '' : `<span class="msg-name">${esc(m.name)}</span>`}<span class="msg-text">${esc(m.body.text)}</span>
        <span class="msg-meta">${timeStr(m.ts)}${state}</span></div></li>`;
    }).join('');
    const list = $('chatList');
    requestAnimationFrame(() => { list.parentElement.scrollTop = list.parentElement.scrollHeight; });
    $('chatOffline').classList.toggle('hidden', navigator.onLine);
  }

  function show() {
    if (!gid()) { toast('Join or create a group first'); location.replace('#/group'); return; }
    open = true;
    save('hd:unread', 0);
    loadLocal();
    $('chatView').classList.remove('hidden');
    render();
    syncHistory();
    flush();
  }
  function hide() { open = false; $('chatView').classList.add('hidden'); renderBadge(); }

  function onGroupChange() {
    save('hd:unread', 0);
    $('helpBanner').classList.add('hidden');
    loadLocal(); render(); syncHistory();
  }

  function init(o) {
    opts = o;
    loadLocal();
    renderChips();
    HD.Live.on('msg', (p) => receive(p));
    HD.Live.onReady(() => { flush(); syncHistory(); });
    $('chatBack').addEventListener('click', () => history.back());
    $('chatSend').addEventListener('click', sendText);
    $('chatInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendText(); } });
    $('statusChips').addEventListener('click', (e) => { const b = e.target.closest('[data-status]'); if (b) sendStatus(b.dataset.status); });
    $('chatList').addEventListener('click', (e) => {
      const act = e.target.closest('[data-share-act]');
      if (act) { HD.Share.action(act.dataset.shareAct, msgs.find((m) => m.id === act.dataset.id)); return; }
      const b = e.target.closest('.map-link'); if (!b) return;
      showOnMap(+b.dataset.lat, +b.dataset.lng);
    });
    $('helpShow').addEventListener('click', () => showOnMap(+$('helpBanner').dataset.lat, +$('helpBanner').dataset.lng));
    $('helpClose').addEventListener('click', () => $('helpBanner').classList.add('hidden'));
    document.addEventListener('hd:groupchange', onGroupChange);
    window.addEventListener('online', () => { flush(); syncHistory(); render(); });
    window.addEventListener('offline', render);
    setInterval(() => { if (outbox.length) flush(); }, 20000);
    renderBadge();
    setTimeout(syncHistory, 2500);
  }

  function showOnMap(lat, lng) {
    if (!isFinite(lat) || !isFinite(lng)) return;
    location.hash = '#/explore';
    setTimeout(() => {
      opts.map.setView([lat, lng], Math.max(opts.map.getZoom(), 16));
      if (opts.onShowSpot) opts.onShowSpot([lat, lng]);
    }, 60);
  }

  return { init, show, hide, STATUSES, receive, post, showOnMap,
           onMessage: (f) => msgListeners.push(f), all: () => msgs.slice(),
           get outbox() { return outbox; }, _msgs: () => msgs };
})();
