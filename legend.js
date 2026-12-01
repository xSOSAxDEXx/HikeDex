/* HikeDex — map legend.
   A "Legend" button on the map opens a panel explaining:
     1. HikeDex's own lines and markers (your track, trail search results, shared routes, offline areas…)
     2. The symbols of the base map you're looking at (USGS Topo, USGS Satellite, OpenTopoMap, Street). */
window.HD = window.HD || {};

HD.Legend = (() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  let getBase = () => 'USGS Topo';

  // Small drawings for each symbol (SVG, 40×16)
  const line = (color, w = 4, dash = '', extra = '') =>
    `<svg viewBox="0 0 40 16" class="lg-sw"><line x1="2" y1="8" x2="38" y2="8" stroke="${color}" stroke-width="${w}" stroke-linecap="round" ${dash ? `stroke-dasharray="${dash}"` : ''} ${extra}/></svg>`;
  const cased = (fill, casing, w = 5, dash = '') =>
    `<svg viewBox="0 0 40 16" class="lg-sw"><line x1="2" y1="8" x2="38" y2="8" stroke="${casing}" stroke-width="${w + 2}"/><line x1="2" y1="8" x2="38" y2="8" stroke="${fill}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ''}/></svg>`;
  const box = (fill, stroke = 'none', dash = '') =>
    `<svg viewBox="0 0 40 16" class="lg-sw"><rect x="3" y="2" width="34" height="12" rx="2" fill="${fill}" stroke="${stroke}" stroke-width="2" ${dash ? `stroke-dasharray="${dash}"` : ''}/></svg>`;
  const dot = (fill, ring = '#fff', r = 6) =>
    `<svg viewBox="0 0 40 16" class="lg-sw"><circle cx="20" cy="8" r="${r}" fill="${fill}" stroke="${ring}" stroke-width="2.5"/></svg>`;
  const chip = (html, cls = '') => `<span class="lg-chip ${cls}">${html}</span>`;
  const row = (sw, label, sub = '') => `<li>${sw}<span><b>${label}</b>${sub ? `<span class="dlabel">${sub}</span>` : ''}</span></li>`;

  function hikedexSection() {
    return '<h3>HikeDex on the map</h3><ul class="lg-list">' + [
      row(dot('#2b7cff'), 'You', 'Blue dot; the shaded circle is GPS accuracy'),
      row(line('#e0352b', 5), 'Your recording', 'Red line while you record a hike'),
      row(line('#e8590c', 3), 'Trail search results', 'Orange lines from trail search; tap one for details'),
      row(line('#ffd43b', 8, '', 'opacity="0.9"'), 'Selected trail / place', 'Yellow highlight'),
      row(line('#7048e8', 4, '8 6'), 'Shared group route', 'Purple dashed line, shared in group chat'),
      row(box('none', '#2b7cff', '5 5'), 'Downloaded offline area', 'Blue dashed outline (offline maps)'),
      row(chip(HD.Waypoints.TYPES.summit.badge + HD.Waypoints.TYPES.water.badge + HD.Waypoints.TYPES.trailhead.badge, 'wps'), 'Your waypoints', 'Colored disc with the type’s icon: ' + Object.values(HD.Waypoints.TYPES).map((t) => t.label.toLowerCase()).join(', ')),
      row(chip(HD.I('mountain'), 'tr'), 'Search-result places', 'Orange-ringed: peaks, trailheads, water, shelters'),
      row(chip('▲', 'pk') + chip('✓', 'pk done'), 'NH 48 peaks', '▲ not yet · ✓ bagged (Goals → show on map)'),
      row(chip('M', 'mate'), 'Group member sharing', 'Colored circle with initial; grey = no update for 3+ min'),
      row(chip(HD.I('flag'), 'meet'), 'Group meeting point', 'Set from a waypoint; shown to the whole group'),
      row(dot('#2f6b43', '#fff', 5) + dot('#222', '#fff', 5).replace('class="lg-sw"', 'class="lg-sw half"'), 'Hike start / finish', 'On hike detail maps')
    ].join('') + '</ul>';
  }

  function baseSection() {
    const b = getBase();
    if (b === 'USGS Topo' || b === 'USGS Satellite') {
      const sat = b === 'USGS Satellite';
      return `<h3>${b} symbols</h3>${sat ? '<p class="ele-note">Aerial photo with the topo lines drawn on top.</p>' : ''}<ul class="lg-list">` + [
        row(line('#b5733f', 1.2), 'Contour line', 'Equal elevation. Close together = steep'),
        row(line('#a0522d', 2.4), 'Index contour (labeled)', 'Every 5th line; numbers are <b>feet</b> above sea level'),
        row(line('#4a4a4a', 1.6, '4 3'), 'Trail', 'Thin dashed dark line (USGS trails may differ from orange search results)'),
        row(cased('#ffffff', '#9a9a9a', 4), 'Road', 'White with grey edges; wider = bigger road'),
        row(cased('#ffffff', '#9a9a9a', 3, '6 4'), 'Unpaved / 4WD road', 'Dashed road'),
        row(line('#4d9ee8', 2), 'Stream', 'Solid blue'),
        row(line('#4d9ee8', 2, '6 3'), 'Intermittent stream', 'Dashed blue; may be dry'),
        row(box('#b9dcf7', '#4d9ee8'), 'Lake / pond', 'Blue fill'),
        row(chip('<span style="color:#3a9a5c">ᐞᐞ</span>', 'plain'), 'Marsh / swamp', 'Small green-blue tufts'),
        row(box('#d6e8c4'), 'Forest / woods', 'Light green'),
        row(box('#ffffff', '#ddd'), 'Open / cleared land', 'White'),
        row(line('#b25c9a', 1.6, '8 3 2 3'), 'Park / forest boundary', 'Dash-dot line'),
        row(chip('▲', 'plain'), 'Summit / survey point', 'With its name and sometimes elevation')
      ].join('') + '</ul><p class="ele-note">Source: USGS The National Map. Exact colors vary slightly with zoom.</p>';
    }
    if (b === 'OpenTopoMap') {
      return '<h3>OpenTopoMap symbols</h3><ul class="lg-list">' + [
        row(line('#b5733f', 1.2), 'Contour line', 'Labels are in <b>meters</b> (1 m = 3.28 ft)'),
        row(line('#c0392b', 2, '5 3'), 'Footpath / hiking trail', 'Red or black dashed'),
        row(cased('#ffffff', '#888', 4), 'Road', 'Yellow/orange = bigger roads'),
        row(line('#4d9ee8', 2), 'Stream / river', ''),
        row(box('#c8dfa8'), 'Forest', 'Green'),
        row(chip('▲', 'plain'), 'Peak', 'Name and height in meters')
      ].join('') + '</ul><p class="ele-note">Online only (can’t be downloaded for offline use).</p>';
    }
    return '<h3>Street map symbols</h3><p class="ele-note">Standard OpenStreetMap: roads by size and color, paths as thin dashed lines, parks green, water blue. Online only.</p>';
  }

  function render() { $('legendBody').innerHTML = hikedexSection() + baseSection(); }
  function toggle(open) {
    const on = open ?? $('legendPanel').classList.contains('hidden');
    if (on) render();
    $('legendPanel').classList.toggle('hidden', !on);
    $('legendBtn').classList.toggle('on', on);
  }

  function init(o) {
    getBase = o.getBaseLayer || getBase;
    $('legendBtn').addEventListener('click', () => toggle());
    $('legendClose').addEventListener('click', () => toggle(false));
    if (o.map) o.map.on('baselayerchange', () => { if (!$('legendPanel').classList.contains('hidden')) render(); });
  }

  return { init, toggle };
})();
