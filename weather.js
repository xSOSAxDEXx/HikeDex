/* HikeDex — Phase 3.1: weather at the trailhead.
   Forecast: Open-Meteo (free for non-commercial use, data CC BY 4.0).
   US weather warnings: National Weather Service (api.weather.gov, free).
   Shows: now, next 12 hours, next 3 days, sunrise/sunset, and summit vs. trailhead temperature
   when a route climbs. The last forecast for each spot is kept so it can be read offline.     */
window.HD = window.HD || {};

HD.Weather = (() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full */ } };

  // WMO weather codes → icon + words
  const CODES = {
    0: ['sun', 'Clear'], 1: ['cloudsun', 'Mostly clear'], 2: ['cloudsun', 'Partly cloudy'], 3: ['cloud', 'Overcast'],
    45: ['fog', 'Fog'], 48: ['fog', 'Freezing fog'],
    51: ['rain', 'Light drizzle'], 53: ['rain', 'Drizzle'], 55: ['rain', 'Heavy drizzle'], 56: ['rain', 'Freezing drizzle'], 57: ['rain', 'Freezing drizzle'],
    61: ['rain', 'Light rain'], 63: ['rain', 'Rain'], 65: ['rain', 'Heavy rain'], 66: ['rain', 'Freezing rain'], 67: ['rain', 'Freezing rain'],
    71: ['snow', 'Light snow'], 73: ['snow', 'Snow'], 75: ['snow', 'Heavy snow'], 77: ['snow', 'Snow grains'],
    80: ['rain', 'Rain showers'], 81: ['rain', 'Rain showers'], 82: ['storm', 'Violent showers'], 85: ['snow', 'Snow showers'], 86: ['snow', 'Heavy snow showers'],
    95: ['storm', 'Thunderstorm'], 96: ['storm', 'Thunderstorm, hail'], 99: ['storm', 'Thunderstorm, heavy hail']
  };
  const code = (c) => { const r = CODES[c] || ['thermo', '—']; return [HD.I(r[0], 'wx-ic wx-' + r[0]), r[1]]; };
  const FT = 3.28084;

  let toast = (m) => console.log(m);
  let target = null;          // { name, lat, lng, ele?, summit?: { lat, lng, ele, name } }
  let getCenter = () => null;

  const cacheKey = (lat, lng) => `hd:wx:${lat.toFixed(2)},${lng.toFixed(2)}`;
  const t = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const hr = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric' });
  const day = (iso) => new Date(iso + 'T12:00').toLocaleDateString(undefined, { weekday: 'short' });
  const ago = (ms) => ms < 3600000 ? `${Math.max(1, Math.round(ms / 60000))} min ago` : ms < 86400000 ? `${Math.round(ms / 3600000)} h ago` : `${Math.round(ms / 86400000)} days ago`;

  // ---------- Fetching ----------
  async function fetchForecast(tg) {
    const pts = [{ lat: tg.lat, lng: tg.lng, ele: tg.ele }];
    if (tg.summit) pts.push(tg.summit);
    const q = new URLSearchParams({
      latitude: pts.map((p) => p.lat.toFixed(4)).join(','),
      longitude: pts.map((p) => p.lng.toFixed(4)).join(','),
      current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,precipitation,relative_humidity_2m',
      hourly: 'temperature_2m,precipitation_probability,weather_code,wind_speed_10m,wind_gusts_10m',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_gusts_10m_max,sunrise,sunset',
      temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', precipitation_unit: 'inch',
      timezone: 'auto', forecast_days: '3', forecast_hours: '12'
    });
    // Temperatures are adjusted to the given elevation (summits are colder than valleys)
    if (pts.every((p) => p.ele != null && isFinite(p.ele))) q.set('elevation', pts.map((p) => Math.round(p.ele)).join(','));
    const r = await fetch('https://api.open-meteo.com/v1/forecast?' + q);
    if (!r.ok) throw new Error('Forecast HTTP ' + r.status);
    const j = await r.json();
    const arr = Array.isArray(j) ? j : [j];
    return { base: arr[0], summit: arr[1] || null };
  }
  async function fetchAlerts(lat, lng) {
    try {
      const r = await fetch(`https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lng.toFixed(4)}`, { headers: { Accept: 'application/geo+json' } });
      if (!r.ok) return [];                                 // outside the US, or service busy
      const j = await r.json();
      return (j.features || []).map((f) => ({ event: f.properties.event, headline: f.properties.headline, severity: f.properties.severity, ends: f.properties.ends || f.properties.expires }));
    } catch { return []; }
  }

  // ---------- Screen ----------
  async function show(tg) {
    if (tg) target = tg;
    if (!target) {
      const c = getCenter();
      if (!c) { toast('Open the map first'); return; }
      target = { name: 'Map center', lat: c.lat, lng: c.lng };
    }
    $('weatherView').classList.remove('hidden');
    $('wxTitle').textContent = target.name || 'Weather';
    $('wxWhere').textContent = `${target.lat.toFixed(4)}, ${target.lng.toFixed(4)}${target.ele != null ? ' · ' + Math.round(target.ele * FT).toLocaleString() + ' ft' : ''}`;
    const key = cacheKey(target.lat, target.lng);
    const cached = load(key, null);
    if (cached) render(cached, true);
    else $('wxBody').innerHTML = '<p class="empty">Loading forecast…</p>';
    if (!navigator.onLine) {
      if (!cached) $('wxBody').innerHTML = '<p class="empty">No signal, and no saved forecast for this spot yet. Check the weather before you lose signal: it’s saved for offline reading.</p>';
      return;
    }
    try {
      const [fc, alerts] = await Promise.all([fetchForecast(target), fetchAlerts(target.lat, target.lng)]);
      const data = { fetchedAt: Date.now(), target, fc, alerts };
      save(key, data);
      if (!$('weatherView').classList.contains('hidden')) render(data, false);
    } catch (e) {
      console.warn(e);
      if (!cached) $('wxBody').innerHTML = '<p class="empty">Couldn’t reach the weather service. Try again in a moment.</p>';
      else toast('Couldn’t refresh — showing the saved forecast');
    }
  }
  const hide = () => $('weatherView').classList.add('hidden');

  function render(d, fromCache) {
    const b = d.fc.base, s = d.fc.summit, cur = b.current, h = b.hourly, dl = b.daily;
    const [ic, words] = code(cur.weather_code);
    const age = Date.now() - d.fetchedAt;
    let html = '';
    html += `<p class="wx-age${fromCache && age > 3 * 3600000 ? ' old' : ''}">${fromCache ? 'Saved forecast from ' + ago(age) : 'Updated just now'}</p>`;
    for (const a of d.alerts || []) {
      html += `<div class="wx-alert sev-${esc((a.severity || '').toLowerCase())}"><b>${HD.I('warning')} ${esc(a.event)}</b><span>${esc(a.headline || '')}</span></div>`;
    }
    html += `<div class="wx-now"><span class="wx-big">${ic}</span>
      <div><span class="wx-temp">${Math.round(cur.temperature_2m)}°F</span><span class="dlabel">${esc(words)} · feels ${Math.round(cur.apparent_temperature)}°</span>
      <span class="dlabel">Wind ${Math.round(cur.wind_speed_10m)} mph, gusts ${Math.round(cur.wind_gusts_10m)} · humidity ${Math.round(cur.relative_humidity_2m)}%</span></div></div>`;
    if (s) {
      const diff = Math.round(s.current.temperature_2m - cur.temperature_2m);
      html += `<div class="wx-summit">${HD.I('mountain')} <b>${esc(d.target.summit.name || 'High point')}</b> (${Math.round((d.target.summit.ele || 0) * FT).toLocaleString()} ft):
        <b>${Math.round(s.current.temperature_2m)}°F</b>, feels ${Math.round(s.current.apparent_temperature)}°, gusts ${Math.round(s.current.wind_gusts_10m)} mph
        <span class="dlabel">${diff <= 0 ? Math.abs(diff) + '° colder' : diff + '° warmer'} than the start</span></div>`;
    }
    html += `<p class="wx-sun">${HD.I('sunrise')} ${t(dl.sunrise[0])} · ${HD.I('sunset')} ${t(dl.sunset[0])}</p>`;
    html += '<h2 class="d-h2">Next 12 hours</h2><div class="wx-hours">';
    for (let i = 0; i < h.time.length && i < 12; i++) {
      const [hi] = code(h.weather_code[i]);
      const p = h.precipitation_probability[i];
      html += `<div class="wx-hour"><span class="dlabel">${hr(h.time[i])}</span><span class="wx-hicon">${hi}</span><b>${Math.round(h.temperature_2m[i])}°</b>
        <span class="wx-rain${p >= 50 ? ' hi' : ''}">${p == null ? '' : p + '%'}</span><span class="dlabel">${Math.round(h.wind_gusts_10m[i])} mph</span></div>`;
    }
    html += '</div><h2 class="d-h2">Next 3 days</h2><div class="wx-days">';
    for (let i = 0; i < dl.time.length; i++) {
      const [di, dw] = code(dl.weather_code[i]);
      html += `<div class="wx-day"><b>${i === 0 ? 'Today' : day(dl.time[i])}</b><span class="wx-hicon">${di}</span><span>${esc(dw)}</span>
        <span><b>${Math.round(dl.temperature_2m_max[i])}°</b> / ${Math.round(dl.temperature_2m_min[i])}°</span>
        <span class="dlabel">Rain ${dl.precipitation_probability_max[i] ?? '–'}% · ${(dl.precipitation_sum[i] || 0).toFixed(2)} in · gusts ${Math.round(dl.wind_gusts_10m_max[i])} mph</span></div>`;
    }
    html += '</div><p class="ele-note">Forecast: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0). Warnings: US National Weather Service. Mountain weather changes fast — check again at the trailhead.</p>';
    $('wxBody').innerHTML = html;
  }

  function init(o) {
    toast = o.toast || toast;
    getCenter = o.getCenter || getCenter;
    $('wxBack').addEventListener('click', () => history.back());
    $('wxRefresh').addEventListener('click', () => show());
    $('wxBtn').addEventListener('click', () => {
      const c = getCenter();
      if (!c) return;
      target = { name: 'Map center', lat: c.lat, lng: c.lng };
      location.hash = '#/weather';
    });
  }
  /** Open the weather screen for a spot (used by hike pages, waypoints, trail search). */
  function open(tg) { target = tg; location.hash = '#/weather'; }

  return { init, show, hide, open, fetchForecast, CODES };
})();
