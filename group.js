/* HikeDex — Phase 2, step 1: hiking groups.
   Create a group (get a 6-character invite code), join one with a code or link,
   see who's in it, rename yourself, leave.
   Server: Supabase (setup in supabase/setup.sql). Sign-in is invisible: each phone
   gets an anonymous account the first time — you only ever type a display name.

   Group packets (shared by every way a message can travel — server now, Meshtastic
   radio later) will all look like:
     { id, groupId, from, ts, kind: 'loc'|'status'|'chat'|'route'|'waypoint'|'meet'|'alert', body }  */
window.HD = window.HD || {};

HD.Group = (() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };

  const cfg = window.HIKEDEX_CONFIG || {};
  const configured = !!(cfg.supabaseUrl && cfg.supabaseKey && !/YOUR_/.test(cfg.supabaseUrl + cfg.supabaseKey));
  const APP_URL = location.origin + location.pathname;

  let toast = (m) => console.log(m);
  let sb = null;
  let group = load('hd:group', null);     // { id, name, code }
  let members = load('hd:groupMembers', []);
  let pendingCode = '';

  // ---------- Server connection ----------
  function client() {
    if (!configured) throw new Error('NOT_CONFIGURED');
    if (!window.supabase || !window.supabase.createClient) throw new Error('OFFLINE_LIB');
    if (!sb) sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true } });
    return sb;
  }
  async function signedIn() {
    const c = client();
    const { data } = await c.auth.getSession();
    if (data && data.session) return data.session;
    const r = await c.auth.signInAnonymously();
    if (r.error) throw r.error;
    return r.data.session;
  }
  async function rpc(name, args) {
    await signedIn();
    const { data, error } = await client().rpc(name, args);
    if (error) throw error;
    return data;
  }
  function friendly(e) {
    const m = String((e && (e.message || e.msg)) || e || '');
    if (m === 'NOT_CONFIGURED') return 'The group server isn’t connected yet (Supabase setup not finished).';
    if (m === 'OFFLINE_LIB' || /Failed to fetch|NetworkError|network/i.test(m) || !navigator.onLine) return 'No connection to the group server. Check your signal and try again.';
    if (/No group with that code/i.test(m)) return 'No group with that code. Check the letters and try again.';
    if (/anonymous/i.test(m) && /disabled|not enabled/i.test(m)) return 'Supabase setup: turn on “Allow anonymous sign-ins” (Authentication → Sign In / Providers).';
    if (/function .* does not exist|Could not find the function/i.test(m)) return 'Supabase setup: the database script (setup.sql) hasn’t been run yet.';
    return 'Something went wrong: ' + m;
  }
  const busy = (on) => document.querySelectorAll('#groupView button').forEach((b) => { b.disabled = on; });

  // ---------- Actions ----------
  function myName() {
    const n = $('gMyName').value.trim();
    if (!n) { toast('Enter your name first (what the group will see)'); $('gMyName').focus(); return null; }
    save('hd:myName', n);
    return n;
  }
  async function createGroup() {
    const me = myName(); if (!me) return;
    const name = $('gNewName').value.trim();
    if (!name) { toast('Give the group a name'); $('gNewName').focus(); return; }
    busy(true);
    try {
      const g = await rpc('create_group', { group_name: name, my_name: me });
      setGroup(g);
      toast(`Group created — invite code ${g.code}`, 4000);
      await refreshMembers();
    } catch (e) { console.warn(e); toast(friendly(e), 6000); }
    finally { busy(false); render(); }
  }
  async function joinGroup() {
    const me = myName(); if (!me) return;
    const code = $('gCode').value.replace(/[^a-z0-9]/gi, '').toUpperCase();
    if (code.length !== 6) { toast('Invite codes are 6 letters/numbers'); $('gCode').focus(); return; }
    busy(true);
    try {
      const g = await rpc('join_group', { invite_code: code, my_name: me });
      setGroup(g);
      toast(`Joined “${g.name}”`, 3000);
      await refreshMembers();
    } catch (e) { console.warn(e); toast(friendly(e), 6000); }
    finally { busy(false); render(); }
  }
  async function refreshMembers() {
    if (!group) return;
    try {
      members = await rpc('list_members', { gid: group.id }) || [];
      if (!members.some((m) => m.is_me)) {         // we were removed / group deleted
        toast('You’re no longer in this group'); setGroup(null); return;
      }
      save('hd:groupMembers', members);
      rpc('cleanup_old', {}).catch(() => {});      // housekeeping, no need to wait
    } catch (e) { console.warn(e); if (navigator.onLine) toast(friendly(e), 5000); }
    render();
  }
  async function rename() {
    if (!group) return;
    const n = prompt('Your name in this group:', load('hd:myName', ''));
    if (n == null) return;
    $('gMyName').value = n.trim();
    const me = myName(); if (!me) return;
    busy(true);
    try { await rpc('join_group', { invite_code: group.code, my_name: me }); toast('Name updated'); await refreshMembers(); }
    catch (e) { toast(friendly(e), 5000); }
    finally { busy(false); render(); }
  }
  let leaveArmed = false;
  async function leave() {
    if (!group) return;
    if (!leaveArmed) { leaveArmed = true; $('gLeave').textContent = 'Tap again to leave the group'; setTimeout(() => { leaveArmed = false; render(); }, 4000); return; }
    leaveArmed = false;
    busy(true);
    try { await rpc('leave_group', { gid: group.id }); toast(`Left “${group.name}”`); setGroup(null); }
    catch (e) { toast(friendly(e), 5000); }
    finally { busy(false); render(); }
  }
  function setGroup(g) {
    group = g ? { id: g.id, name: g.name, code: g.code } : null;
    if (!g) members = [];
    save('hd:group', group); save('hd:groupMembers', g ? members : null);
    document.dispatchEvent(new CustomEvent('hd:groupchange', { detail: group }));
  }
  async function shareInvite() {
    if (!group) return;
    const url = `${APP_URL}#/join/${group.code}`;
    const text = `Join my HikeDex group “${group.name}”: code ${group.code}`;
    try {
      if (navigator.share) { await navigator.share({ title: 'HikeDex group invite', text, url }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(`${text}\n${url}`); toast('Invite copied — paste it in a text or email'); }
    catch { toast(`Invite code: ${group.code}`, 6000); }
  }

  // ---------- Screen ----------
  function render() {
    $('gNotConfigured').classList.toggle('hidden', configured);
    $('gSetup').classList.toggle('hidden', !configured || !!group);
    $('gIn').classList.toggle('hidden', !configured || !group);
    $('gMyName').value = $('gMyName').value || load('hd:myName', '');
    if (pendingCode) { $('gCode').value = pendingCode; }
    if (group) {
      $('gName').textContent = group.name;
      $('gInviteCode').textContent = group.code;
      $('gMembers').innerHTML = members.map((m) => `<li class="member-row"><span class="avatar">${esc((m.display_name || '?').slice(0, 1).toUpperCase())}</span>
        <span>${esc(m.display_name)}${m.is_me ? ' <span class="dlabel">(you)</span>' : ''}</span></li>`).join('') ||
        '<li class="empty">Members will show here once you’re online.</li>';
      if (!leaveArmed) $('gLeave').textContent = 'Leave group';
    }
    $('groupBtn').classList.toggle('in-group', !!group);
  }

  function show(code) {
    pendingCode = (code || '').toUpperCase();
    $('groupView').classList.remove('hidden');
    render();
    if (pendingCode && group && group.code === pendingCode) { toast(`You’re already in “${group.name}”`); pendingCode = ''; }
    else if (pendingCode && group) toast('Leave your current group first to join a different one', 5000);
    else if (pendingCode) { $('gMyName').focus(); }
    if (group && navigator.onLine && configured) refreshMembers();
  }
  const hide = () => { $('groupView').classList.add('hidden'); pendingCode = ''; };

  function init(o = {}) {
    if (o.toast) toast = o.toast;
    $('groupBack').addEventListener('click', () => history.back());
    $('gCreate').addEventListener('click', createGroup);
    $('gJoin').addEventListener('click', joinGroup);
    $('gShare').addEventListener('click', shareInvite);
    $('gRename').addEventListener('click', rename);
    $('gLeave').addEventListener('click', leave);
    $('gCode').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); });
    render();
  }

  return { init, show, hide, get current() { return group; }, get configured() { return configured; }, _client: () => client() };
})();
