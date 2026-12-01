/* HikeDex — Phase 3.3: yearly goals, achievements (badges) and peak-bagging.
   - Goals: miles, elevation gain, number of hikes for this year, with an "ahead / behind pace" line
   - Badges: earned automatically from your saved hikes and places
   - Peak lists (NH 48 for now): a summit is "bagged" when a recorded hike passes within ~330 ft of it;
     you can also check peaks off by hand. Optional map layer shows the peaks (✓ = bagged).
   Planned routes (no times) never count — only hikes you actually recorded or imported with times. */
window.HD = window.HD || {};

HD.Goals = (() => {
  'use strict';

  const BAG_M = 100;                                   // ≈ 330 ft from the summit
  const DEFAULT_GOALS = { miles: 200, gainFt: 50000, hikes: 30 };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };
  const FT = 3.28084, MI = 1609.344;
  const dstr = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

  let opts = {};
  let peakLayer = null;
  const toast = (m, ms) => (opts.toast || console.log)(m, ms);

  const gainM = (h) => { const s = h.stats || {}; return h.eleSource === 'dem' && s.gainDemM != null ? s.gainDemM : (s.gainM || 0); };
  async function doneHikes() {
    return (await HD.db.allHikes()).filter((h) => h.status === 'saved' && h.kind !== 'route').sort((a, b) => a.startedAt - b.startedAt);
  }

  // ---------- Peak bagging ----------
  const bagKey = (list, name) => `${list}:${name}`;
  function bagged() { return load('hd:bagged', {}); }

  /** Check hikes we haven't scanned yet for passes near any listed summit. */
  async function scanHikes(hikes) {
    const scanned = new Set(load('hd:bagScanned', []));
    const bag = bagged();
    let newly = [];
    for (const h of hikes) {
      if (scanned.has(h.id)) continue;
      const pts = await HD.db.pointsFor(h.id);
      if (pts.length) {
        let s = 90, n = -90, w = 180, e = -180;
        for (const p of pts) { if (p.lat < s) s = p.lat; if (p.lat > n) n = p.lat; if (p.lng < w) w = p.lng; if (p.lng > e) e = p.lng; }
        const pad = 0.002;
        for (const [listId, list] of Object.entries(HD.PEAK_LISTS)) {
          for (const [name, , lat, lng] of list.peaks) {
            if (lat < s - pad || lat > n + pad || lng < w - pad || lng > e + pad) continue;   // quick box check
            const key = bagKey(listId, name);
            if (bag[key] && !bag[key].manual) continue;
            const hit = pts.find((p) => HD.Stats.haversine(p, { lat, lng }) <= BAG_M);
            if (hit && (!bag[key] || bag[key].manual)) {
              bag[key] = { date: hit.t || h.startedAt, hikeId: h.id, hikeName: h.name };
              newly.push(name);
            }
          }
        }
      }
      scanned.add(h.id);
    }
    save('hd:bagScanned', [...scanned]);
    save('hd:bagged', bag);
    if (newly.length) toast(`Peak${newly.length > 1 ? 's' : ''} bagged: ${newly.join(', ')}!`, 5000);
    return bag;
  }
  function toggleManual(listId, name) {
    const bag = bagged(), key = bagKey(listId, name);
    if (bag[key] && !bag[key].manual) { toast('Bagged by a recorded hike — open that hike to see it'); return; }
    if (bag[key]) delete bag[key]; else bag[key] = { date: Date.now(), manual: true };
    save('hd:bagged', bag);
    render(); drawPeaks();
  }

  // ---------- Badges ----------
  // Medallion color by badge family
  function badgeTone(id) {
    if (/^(peak1|nh24|nh48)$/.test(id)) return 'gold';
    if (/^(g3000|g5000|d10|d15)$/.test(id)) return 'maple';
    if (/^(winter|early)$/.test(id)) return 'sky';
    if (/^(wp10|month5)$/.test(id)) return 'granite';
    return 'spruce';
  }
  function badges(hikes, bag, nWaypoints) {
    let miles = 0, count = 0;
    const out = [];
    const earn = (id, icon, title, desc, test) => out.push({ id, icon, title, desc, test });
    earn('first', 'boot', 'First steps', 'Save your first hike');
    earn('h5', 'num:5', 'Getting out there', '5 hikes');
    earn('h10', 'num:10', 'Regular', '10 hikes');
    earn('h25', 'medal', 'Trail habit', '25 hikes');
    earn('h50', 'trophy', 'Half-century', '50 hikes');
    earn('d10', 'ruler', 'Double digits', 'A 10-mile hike');
    earn('d15', 'route', 'Long day', 'A 15-mile hike');
    earn('g3000', 'mountain', 'Climber', '3,000 ft of gain in one hike');
    earn('g5000', 'climb', 'Big climb', '5,000 ft of gain in one hike');
    earn('t100', 'num:100', '100 miles', '100 lifetime miles');
    earn('t500', 'globe', '500 miles', '500 lifetime miles');
    earn('early', 'sunrise', 'Early bird', 'Start a hike before 6 AM');
    earn('winter', 'snowflake', 'Winter hiker', 'Hike between Dec 21 and Mar 20');
    earn('month5', 'calendar', 'Busy month', '5 hikes in one calendar month');
    earn('peak1', 'flag', 'First 4,000-footer', 'Bag your first NH 48 peak');
    earn('nh24', 'halfmoon', 'Halfway', '24 of the NH 48');
    earn('nh48', 'crown', 'NH 48 finisher', 'All 48 four-thousand-footers');
    earn('wp10', 'pin', 'Collector', 'Save 10 places');
    const got = {};
    const months = {};
    for (const h of hikes) {
      count++; miles += (h.stats.distM || 0) / MI;
      const d = new Date(h.startedAt), at = h.startedAt;
      const set = (id) => { if (!got[id]) got[id] = at; };
      set('first');
      if (count >= 5) set('h5'); if (count >= 10) set('h10'); if (count >= 25) set('h25'); if (count >= 50) set('h50');
      if (h.stats.distM >= 10 * MI) set('d10'); if (h.stats.distM >= 15 * MI) set('d15');
      if (gainM(h) * FT >= 3000) set('g3000'); if (gainM(h) * FT >= 5000) set('g5000');
      if (miles >= 100) set('t100'); if (miles >= 500) set('t500');
      if (d.getHours() < 6) set('early');
      const md = (d.getMonth() + 1) * 100 + d.getDate();
      if (md >= 1221 || md <= 320) set('winter');
      const mk = d.getFullYear() * 12 + d.getMonth(); months[mk] = (months[mk] || 0) + 1;
      if (months[mk] >= 5) set('month5');
    }
    const nh = Object.entries(bag).filter(([k]) => k.startsWith('nh48:')).map(([, v]) => v.date).sort((a, b) => a - b);
    if (nh.length >= 1) got.peak1 = nh[0];
    if (nh.length >= 24) got.nh24 = nh[23];
    if (nh.length >= 48) got.nh48 = nh[47];
    if (nWaypoints >= 10) got.wp10 = Date.now();
    return out.map((b) => ({ ...b, at: got[b.id] || null }));
  }

  // ---------- Screen ----------
  async function render() {
    const hikes = await doneHikes();
    const bag = await scanHikes(hikes);
    const nWp = (await HD.db.allWaypoints()).length;
    const goals = { ...DEFAULT_GOALS, ...load('hd:goals', {}) };
    const now = new Date(), yr = now.getFullYear();
    const start = new Date(yr, 0, 1).getTime(), end = new Date(yr + 1, 0, 1).getTime();
    const frac = (Date.now() - start) / (end - start);
    const ys = hikes.filter((h) => new Date(h.startedAt).getFullYear() === yr);
    const have = { miles: ys.reduce((s, h) => s + h.stats.distM / MI, 0), gainFt: ys.reduce((s, h) => s + gainM(h) * FT, 0), hikes: ys.length };
    const bar = (key, label, unit, fmt) => {
      const g = goals[key] || 1, v = have[key], pct = Math.min(100, (v / g) * 100), pace = g * frac;
      const diff = v - pace;
      return `<div class="goal"><div class="goal-head"><b>${label}</b><span>${fmt(v)} / <input class="goal-in" type="number" min="1" data-goal="${key}" value="${goals[key]}"> ${unit}</span></div>
        <div class="goal-bar"><span style="width:${pct.toFixed(1)}%"></span><i style="left:${(frac * 100).toFixed(1)}%"></i></div>
        <span class="dlabel">${pct >= 100 ? HD.I('check') + ' Goal reached!' : diff >= 0 ? `Ahead of pace by ${fmt(diff)} ${unit}` : `Behind pace by ${fmt(-diff)} ${unit}`} · ${Math.round(pct)}%</span></div>`;
    };
    const n0 = (v) => Math.round(v).toLocaleString(), n1 = (v) => v.toFixed(1);
    let html = `<h2 class="d-h2">${yr} goals</h2>` + bar('miles', 'Distance', 'mi', n1) + bar('gainFt', 'Elevation gain', 'ft', n0) + bar('hikes', 'Hikes', '', n0) +
      '<p class="ele-note">Tap a goal number to change it. The thin line on each bar is where you’d be if you kept an even pace all year.</p>';

    // Peak lists
    for (const [listId, list] of Object.entries(HD.PEAK_LISTS)) {
      const done = list.peaks.filter(([n]) => bag[bagKey(listId, n)]).length;
      html += `<h2 class="d-h2">${esc(list.name)} — ${done} / ${list.peaks.length}</h2>
        <div class="goal-bar"><span style="width:${(done / list.peaks.length * 100).toFixed(1)}%"></span></div>
        <label class="check"><input type="checkbox" id="peaksOnMap" ${load('hd:peaksOnMap', false) ? 'checked' : ''}> Show these peaks on the map</label>
        <ul class="peak-list">` + list.peaks.map(([n, ft]) => {
          const b = bag[bagKey(listId, n)];
          return `<li class="peak-row${b ? ' done' : ''}"><button class="peak-check" data-peak="${esc(n)}" data-list="${listId}" aria-label="Mark ${esc(n)}">${b ? '✓' : ''}</button>
            <span class="peak-name"><b>${esc(n)}</b> <span class="dlabel">${ft.toLocaleString()} ft</span></span>
            <span class="dlabel peak-date">${b ? dstr(b.date) + (b.manual ? ' · by hand' : '') : ''}</span>
            <button class="link-btn peak-go" data-go="${listId}:${esc(n)}">Map</button></li>`;
        }).join('') + '</ul><p class="ele-note">Peaks are checked off automatically when a recorded hike passes within ~330 ft of the summit. Tap the circle to check one off by hand (e.g. hikes from before HikeDex).</p>';
    }

    // Badges
    const bs = badges(hikes, bag, nWp);
    html += `<h2 class="d-h2">Badges — ${bs.filter((b) => b.at).length} / ${bs.length}</h2><div class="badge-grid">` + bs.map((b) =>
      `<div class="badge-card${b.at ? ' got' : ''}"><span class="badge-icon">${HD.medal(b.icon, badgeTone(b.id))}</span><b>${esc(b.title)}</b><span class="dlabel">${esc(b.desc)}</span>
       <span class="dlabel">${b.at ? '✓ ' + dstr(b.at) : 'Not yet'}</span></div>`).join('') + '</div>';
    $('goalsBody').innerHTML = html;
  }

  function drawPeaks() {
    if (!peakLayer) return;
    peakLayer.clearLayers();
    if (!load('hd:peaksOnMap', false)) { if (opts.map.hasLayer && opts.map.hasLayer(peakLayer)) opts.map.removeLayer(peakLayer); return; }
    if (!opts.map.hasLayer || !opts.map.hasLayer(peakLayer)) peakLayer.addTo(opts.map);
    const bag = bagged();
    for (const [listId, list] of Object.entries(HD.PEAK_LISTS)) {
      for (const [n, ft, lat, lng] of list.peaks) {
        const b = bag[bagKey(listId, n)];
        L.marker([lat, lng], { icon: L.divIcon({ className: 'peak-icon', html: `<span class="${b ? 'done' : ''}">${b ? '✓' : '▲'}</span>`, iconSize: [22, 22], iconAnchor: [11, 11] }), title: n })
          .on('click', () => toast(`${n} · ${ft.toLocaleString()} ft${b ? ' · bagged ' + dstr(b.date) : ' · not yet'}`, 4000))
          .addTo(peakLayer);
      }
    }
  }

  function show() { $('goalsView').classList.remove('hidden'); render(); }
  const hide = () => $('goalsView').classList.add('hidden');

  function init(o) {
    opts = o;
    peakLayer = L.layerGroup();
    drawPeaks();
    $('goalsBack').addEventListener('click', () => history.back());
    $('goalsBody').addEventListener('change', (e) => {
      const g = e.target.closest('[data-goal]');
      if (g) { const v = Math.max(1, parseInt(g.value, 10) || 1); const goals = { ...DEFAULT_GOALS, ...load('hd:goals', {}) }; goals[g.dataset.goal] = v; save('hd:goals', goals); render(); }
      if (e.target.id === 'peaksOnMap') { save('hd:peaksOnMap', e.target.checked); drawPeaks(); }
    });
    $('goalsBody').addEventListener('click', (e) => {
      const c = e.target.closest('.peak-check'); if (c) { toggleManual(c.dataset.list, c.dataset.peak); return; }
      const g = e.target.closest('.peak-go');
      if (g) {
        const [listId, name] = g.dataset.go.split(':');
        const p = HD.PEAK_LISTS[listId].peaks.find(([n]) => n === name);
        if (p) { save('hd:peaksOnMap', true); drawPeaks(); HD.Chat.showOnMap(p[2], p[3]); }
      }
    });
  }

  return { badgeTone, init, show, hide, scanHikes, _badges: badges };
})();
