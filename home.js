/* HikeDex — Home: your hiker profile (the screen the app opens to).
   Name & avatar, this year's stats and goals, a "hike in progress" banner, big Start / Explore
   buttons, recent hikes, NH 48 progress, latest badges, your group, and all-time totals.          */
window.HD = window.HD || {};

HD.Home = (() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };
  const MI = 1609.344, FT = 3.28084;
  const DEFAULT_GOALS = { miles: 200, gainFt: 50000, hikes: 30 };
  const n0 = (v) => Math.round(v).toLocaleString();
  const hrs = (ms) => { const h = Math.floor(ms / 3600000), m = Math.round((ms % 3600000) / 60000); return h ? `${h}h ${m}m` : `${m}m`; };
  const gainM = (h) => { const s = h.stats || {}; return h.eleSource === 'dem' && s.gainDemM != null ? s.gainDemM : (s.gainM || 0); };

  let opts = {};                 // { toast, getRecorder }

  async function render() {
    const all = (await HD.db.allHikes()).filter((h) => h.status === 'saved');
    const done = all.filter((h) => h.kind !== 'route').sort((a, b) => b.startedAt - a.startedAt);
    const yr = new Date().getFullYear();
    const ys = done.filter((h) => new Date(h.startedAt).getFullYear() === yr);
    const sum = (list) => ({ mi: list.reduce((s, h) => s + (h.stats.distM || 0), 0) / MI, ft: list.reduce((s, h) => s + gainM(h), 0) * FT,
                             n: list.length, ms: list.reduce((s, h) => s + (h.stats.movingMs || 0), 0) });
    const Y = sum(ys), A = sum(done);
    const name = load('hd:myName', '');
    const first = done.length ? new Date(done[done.length - 1].startedAt).getFullYear() : null;

    // Header
    $('homeAvatar').textContent = (name || 'H').slice(0, 1).toUpperCase();
    $('homeName').textContent = name || 'Add your name';
    $('homeName').classList.toggle('placeholder', !name);
    $('homeSince').textContent = first ? `Hiking with HikeDex since ${first} · ${A.n} hike${A.n === 1 ? '' : 's'}` : 'Record your first hike to start your log';

    // Hike in progress?
    const rec = opts.getRecorder && opts.getRecorder();
    if (rec && rec.state !== 'idle') {
      $('homeLive').classList.remove('hidden');
      $('homeLiveText').textContent = `${rec.state === 'paused' ? 'Hike paused' : '● Hike in progress'} · ${(rec.stats.distM / MI).toFixed(2)} mi`;
    } else $('homeLive').classList.add('hidden');

    // This year
    $('homeYear').textContent = yr;
    $('homeStats').innerHTML = [
      [Y.mi.toFixed(1), 'Miles'], [n0(Y.ft), 'Feet climbed'], [Y.n, 'Hikes'], [hrs(Y.ms), 'Moving time']
    ].map(([v, l]) => `<div class="hstat"><b>${v}</b><span>${l}</span></div>`).join('');

    // Goals
    const goals = { ...DEFAULT_GOALS, ...load('hd:goals', {}) };
    const frac = (Date.now() - new Date(yr, 0, 1)) / (new Date(yr + 1, 0, 1) - new Date(yr, 0, 1));
    const gbar = (label, v, g, unit, fmt) => {
      const pct = Math.min(100, v / g * 100), diff = v - g * frac;
      return `<div class="hgoal"><div class="hgoal-head"><span>${label}</span><span>${fmt(v)} / ${fmt(g)} ${unit}</span></div>
        <div class="goal-bar"><span style="width:${pct.toFixed(1)}%"></span><i style="left:${(frac * 100).toFixed(1)}%"></i></div>
        <span class="dlabel">${pct >= 100 ? HD.I('check') + ' Goal reached' : diff >= 0 ? 'Ahead of pace' : `Behind pace by ${fmt(-diff)} ${unit}`}</span></div>`;
    };
    $('homeGoals').innerHTML = gbar('Distance', Y.mi, goals.miles, 'mi', (x) => x.toFixed(0)) +
      gbar('Elevation', Y.ft, goals.gainFt, 'ft', n0) + gbar('Hikes', Y.n, goals.hikes, '', n0);

    // Recent hikes
    $('homeRecent').innerHTML = done.slice(0, 3).map((h) => `<li><a class="hike-row" href="#/hike/${encodeURIComponent(h.id)}">
        <span class="hr-name">${esc(h.name)}</span>
        <span class="hr-date">${new Date(h.startedAt).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
        <span class="hr-stats"><b>${(h.stats.distM / MI).toFixed(2)}</b> mi · ↑ ${n0(gainM(h) * FT)} ft${h.stats.avgHr ? ` · ${HD.I('heart', 'ic-hr')} ${h.stats.avgHr}` : ''}</span></a></li>`).join('') ||
      '<li class="empty">No hikes yet. Tap <b>▶ Start a hike</b> when you hit the trail.</li>';

    // Peaks + badges
    const bag = load('hd:bagged', {});
    const nh = Object.keys(bag).filter((k) => k.startsWith('nh48:')).length;
    $('homePeaks').innerHTML = `<div class="hgoal-head"><span>NH 48 four-thousand-footers</span><span>${nh} / 48</span></div>
      <div class="goal-bar"><span style="width:${(nh / 48 * 100).toFixed(1)}%"></span></div>`;
    try {
      const nWp = (await HD.db.allWaypoints()).length;
      const bs = HD.Goals._badges(done.slice().reverse(), bag, nWp).filter((b) => b.at).sort((a, b) => b.at - a.at);
      $('homeBadges').innerHTML = bs.length
        ? bs.slice(0, 4).map((b) => `<div class="hbadge">${HD.medal(b.icon, HD.Goals.badgeTone ? HD.Goals.badgeTone(b.id) : "spruce")}<b>${esc(b.title)}</b></div>`).join('') + `<a class="link-btn hbadge-more" href="#/goals">All ${bs.length} →</a>`
        : '<span class="dlabel">Badges appear here as you earn them.</span>';
    } catch { $('homeBadges').innerHTML = ''; }

    // Group
    const g = HD.Group.current;
    if (g) {
      const sharing = HD.Live && HD.Live._mates ? HD.Live._mates.size : 0;
      const unread = load('hd:unread', 0) || 0;
      $('homeGroup').innerHTML = `<div class="hgroup"><span class="avatar">${HD.I('users')}</span><span class="hgroup-text"><b>${esc(g.name)}</b>
        <span class="dlabel">${sharing ? `${sharing} sharing location now` : 'Nobody sharing right now'}${HD.Live && HD.Live.sharing ? ' · you’re sharing' : ''}</span></span>
        <a class="btn small${unread ? ' primary' : ''}" href="#/chat">${HD.I('chat')}${unread ? ' ' + unread : ''}</a></div>`;
    } else {
      $('homeGroup').innerHTML = `<a class="hgroup" href="#/group"><span class="avatar">${HD.I('users')}</span><span class="hgroup-text"><b>Hike with friends</b>
        <span class="dlabel">Create or join a group to share locations and chat</span></span><span class="link-btn">›</span></a>`;
    }

    // All time
    $('homeAllTime').textContent = A.n ? `All time: ${A.mi.toFixed(1)} mi · ${n0(A.ft)} ft climbed · ${A.n} hikes · ${hrs(A.ms)} moving` : '';
  }

  function editName() {
    const n = prompt('Your name (shown to your group):', load('hd:myName', ''));
    if (n == null) return;
    const v = n.trim().slice(0, 40);
    if (v) { save('hd:myName', v); render(); }
  }

  function show() { $('homeView').classList.remove('hidden'); $('homeView').scrollTop = 0; render(); }
  const hide = () => $('homeView').classList.add('hidden');

  function init(o) {
    opts = o;
    $('homeName').addEventListener('click', editName);
    $('homeAvatar').addEventListener('click', editName);
    // Light / dark: the round button flips it; the Appearance card also offers Auto (follow the phone)
    const syncTheme = () => {
      document.querySelectorAll('#themeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.theme === HD.theme.pref));
      $('themeBtn').innerHTML = HD.I(HD.theme.dark ? 'sun' : 'moon');
      $('themeBtn').setAttribute('aria-label', HD.theme.dark ? 'Switch to light mode' : 'Switch to dark mode');
    };
    $('themeBtn').addEventListener('click', () => {
      HD.theme.set(HD.theme.dark ? 'light' : 'dark');
      o.toast && o.toast(HD.theme.dark ? 'Dark mode' : 'Light mode', 1500);
    });
    $('themeSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) HD.theme.set(b.dataset.theme); });
    window.addEventListener('hd-theme', syncTheme);
    syncTheme();
    setInterval(() => { if (!$('homeView').classList.contains('hidden')) render(); }, 15000);
  }

  return { init, show, hide, render };
})();
