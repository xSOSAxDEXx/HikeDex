/* HikeDex — line icons (drawn for HikeDex; no library) + light/dark theme switching.
   Use in HTML strings:  HD.I('pin')          → <svg class="ic"><use href="#i-pin"/></svg>
   In index.html:        <i data-i="pin"></i>  (swapped for the SVG when the page loads)
   Badge medallions:     HD.medal('trophy', 'gold') or HD.medal('num:10')                      */
window.HD = window.HD || {};

(() => {
  'use strict';
  const P = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9v11.5h4.5v-6h4v6h4.5V9"/>',
    map: '<path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
    play: '<path d="M7.5 4.8v14.4L19 12z" fill="currentColor" stroke-linejoin="round"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
    pause: '<path d="M8.5 5v14M15.5 5v14" stroke-width="3"/>',
    book: '<path d="M4.5 5.5A2 2 0 0 1 6.5 3.5H19.5v14H6.5a2 2 0 0 0-2 2z"/><path d="M4.5 19.5a2 2 0 0 0 2 2h13v-4"/><path d="M8.5 7.5h7M8.5 11h5"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M15.5 4.7a3.5 3.5 0 0 1 0 6.6M18 14.4c2.1.8 3.5 2.8 3.5 5.6"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.3-4.3"/>',
    cloud: '<path d="M7 18.5h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 9.6 4.5 4.5 0 0 0 7 18.5z"/>',
    download: '<path d="M12 3.5v11.5M7.5 10.5 12 15l4.5-4.5"/><path d="M4.5 17v3.5h15V17"/>',
    upload: '<path d="M12 15V3.5M7.5 8 12 3.5 16.5 8"/><path d="M4.5 17v3.5h15V17"/>',
    pin: '<path d="M12 21.5s-7-6.2-7-11.5a7 7 0 0 1 14 0c0 5.3-7 11.5-7 11.5z"/><circle cx="12" cy="10" r="2.5"/>',
    locate: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    heart: '<path d="M12 20.3s-8-4.6-8-10.6A4.4 4.4 0 0 1 12 7.1a4.4 4.4 0 0 1 8 2.6c0 6-8 10.6-8 10.6z"/>',
    chat: '<path d="M4 5h16v11.5H9.5L4 20.5z"/><path d="M8 9.5h8M8 12.5h5"/>',
    send: '<path d="M21 3 10.5 13.5"/><path d="M21 3 14.5 21l-4-7.5L3 9.5z"/>',
    save: '<path d="M5 3.5h11.5L20 7v13.5H5z"/><path d="M8.5 3.5v5h7v-5M8.5 20.5V14h8v6.5"/>',
    restore: '<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v5h5"/>',
    camera: '<path d="M3.5 7.5h4l2-3h5l2 3h4v12h-17z"/><circle cx="12" cy="13" r="3.5"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="9.5" r="1.8"/><path d="m20.5 15.5-5-5-9.5 9"/>',
    flag: '<path d="M5.5 21.5v-18"/><path d="M5.5 4h12l-2.5 4.2 2.5 4.3h-12"/>',
    mountain: '<path d="m2.5 20 7-12 4 6.5 2.5-3.5 5.5 9z"/><path d="m7.3 11.8 2.2 1.4 2-1.4"/>',
    boot: '<path d="M6.5 3.5h5.5v7l5.6 2.3a3.5 3.5 0 0 1 2.4 3.3v2.4H4.5V11z"/><path d="M4.5 18.5h15.5M8.5 7h3.5M8.5 10h3.5"/>',
    binoculars: '<circle cx="6.5" cy="16" r="3.5"/><circle cx="17.5" cy="16" r="3.5"/><path d="M10 16h4M4.3 13.3 6 5.5h3.5v8M19.7 13.3 18 5.5h-3.5v8"/>',
    drop: '<path d="M12 3s6.5 7 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 10 12 3 12 3z"/>',
    tent: '<path d="M3 20 12 5l9 15z"/><path d="M12 20v-6.5L8.5 20M12 13.5l3.5 6.5M1.5 20h21"/>',
    signpost: '<path d="M12 21.5v-18"/><path d="M12 5h6.5l2.5 2.5-2.5 2.5H12M12 12H5.5L3 14.5 5.5 17H12"/>',
    warning: '<path d="M12 3.5 21.5 20h-19z"/><path d="M12 10v4.5M12 17.2v.3"/>',
    parking: '<rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/><path d="M9.5 17V7.5h3.3a2.8 2.8 0 0 1 0 5.6H9.5"/>',
    check: '<path d="m4.5 12.5 5 5 10-11"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    back: '<path d="M15 4.5 7.5 12l7.5 7.5"/>',
    chevron: '<path d="m9 4.5 7.5 7.5L9 19.5"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2.2 4.8-4.8 2.2 2.2-4.8z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
    timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 1.5M9.5 2.5h5M12 2.5V6"/>',
    car: '<path d="M3.5 16.5v-4l2-5.5h13l2 5.5v4z"/><path d="M3.5 12.5h17M5 16.5v2.5M19 16.5v2.5"/><circle cx="7.5" cy="14.5" r=".9" fill="currentColor"/><circle cx="16.5" cy="14.5" r=".9" fill="currentColor"/>',
    thumbsup: '<path d="M7 10.5v10H3.5v-10z"/><path d="M7 10.5 11 3a2.5 2.5 0 0 1 2.5 2.5V9H19a2 2 0 0 1 2 2.3l-1.3 7.5a2 2 0 0 1-2 1.7H7"/>',
    nosignal: '<path d="M2 8.6a15 15 0 0 1 4.2-2.5M10.3 5.1A15 15 0 0 1 22 8.6M5 12.4a10 10 0 0 1 3.6-2M14.3 10.6A10 10 0 0 1 19 12.4M8.5 16a5 5 0 0 1 7 0"/><path d="M12 19.6v.4M3 3l18 18"/>',
    trophy: '<path d="M8 3.5h8v6a4 4 0 0 1-8 0z"/><path d="M8 5.5H4.5a3.5 3.5 0 0 0 3.7 4.4M16 5.5h3.5a3.5 3.5 0 0 1-3.7 4.4M12 13.5v4M8.5 20.5h7M9.5 17.5h5v3h-5z"/>',
    medal: '<circle cx="12" cy="15" r="5.5"/><path d="M8.6 10.6 5.5 3h4l2.5 5.5M15.4 10.6 18.5 3h-4L12 8.5"/>',
    ruler: '<path d="M3 16.5 16.5 3 21 7.5 7.5 21z"/><path d="m7.5 12 2 2M10.5 9l2 2M13.5 6l2 2"/>',
    route: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/>',
    climb: '<path d="m3 17.5 6-6 4 4 8-8"/><path d="M15 7.5h6v6"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    sunrise: '<path d="M12 2.5v4.5M9.5 4.8 12 2.5l2.5 2.3M4.9 10.4l1.4 1.4M19.1 10.4l-1.4 1.4M2.5 17.5h19M7.5 17.5a4.5 4.5 0 0 1 9 0M5 21h14"/>',
    sunset: '<path d="M12 2.5v4.5M9.5 4.7 12 7l2.5-2.3M4.9 10.4l1.4 1.4M19.1 10.4l-1.4 1.4M2.5 17.5h19M7.5 17.5a4.5 4.5 0 0 1 9 0M5 21h14"/>',
    snowflake: '<path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6"/><path d="m9.5 4 2.5 2 2.5-2M9.5 20l2.5-2 2.5 2"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    halfmoon: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>',
    crown: '<path d="m3.5 8 4.2 4L12 5l4.3 7 4.2-4-2 11h-13z"/>',
    star: '<path d="m12 3.2 2.7 5.6 6.1.8-4.4 4.3 1.1 6.1L12 17.1 6.5 20l1.1-6.1-4.4-4.3 6.1-.8z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    cloudsun: '<path d="M8 2.5V4M3 7.5h1.5M4.5 4l1 1M12.3 5.3a4 4 0 0 0-6.8 3.9"/><path d="M8.5 19.5h9a3.5 3.5 0 0 0 .4-7A5 5 0 0 0 8.2 12a3.8 3.8 0 0 0 .3 7.5z"/>',
    rain: '<path d="M7 14.5h10a3.8 3.8 0 0 0 .5-7.5A5.5 5.5 0 0 0 6.9 6.5 4 4 0 0 0 7 14.5z"/><path d="m8.5 17.5-1 3M12.5 17.5l-1 3M16.5 17.5l-1 3"/>',
    snow: '<path d="M7 14.5h10a3.8 3.8 0 0 0 .5-7.5A5.5 5.5 0 0 0 6.9 6.5 4 4 0 0 0 7 14.5z"/><path d="M8 18v.4M12 19v.4M16 18v.4M10 21.2v.3M14 21.2v.3"/>',
    storm: '<path d="M7 14.5h10a3.8 3.8 0 0 0 .5-7.5A5.5 5.5 0 0 0 6.9 6.5 4 4 0 0 0 7 14.5z"/><path d="m12.8 15.5-2.3 3.5h3L11.2 22.5"/>',
    fog: '<path d="M7 11.5h10a3.8 3.8 0 0 0 .5-7.5" opacity=".6"/><path d="M3.5 14.5h17M2.5 18h19M5.5 21.5h13"/>',
    thermo: '<path d="M10 14.5V5a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0z"/><path d="M12 9.5v7.5"/>',
    sliders: '<path d="M4 7h9.5M18.5 7H20M4 17h3.5M12.5 17H20"/><circle cx="16" cy="7" r="2.3"/><circle cx="10" cy="17" r="2.3"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.4"/>',
    refresh: '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v5h-5"/>',
    layers: '<path d="m12 3.5 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    tree: '<path d="M12 2.5 7 9h2.8L5.5 14.5h3.8L5 20h14l-4.3-5.5h3.8L14.2 9H17z"/><path d="M12 20v2.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    edit: '<path d="M4 20h4L19.5 8.5a2.8 2.8 0 0 0-4-4L4 16z"/>',
    trash: '<path d="M4 6.5h16M9.5 6.5V4h5v2.5M6.5 6.5l1 14h9l1-14"/>',
    shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.3 7.5 9.5 4.3-1.2 7.5-4.9 7.5-9.5V6z"/>',
    activity: '<path d="M3 12h4l2.5-6.5 5 13L17 12h4"/>'
  };
  const sprite = '<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>' +
    Object.entries(P).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${v}</symbol>`).join('') +
    '</defs></svg>';
  document.body.insertAdjacentHTML('afterbegin', sprite);

  HD.I = (name, cls) => `<svg class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  HD.I.has = (n) => !!P[n];

  /** Round badge medallion: icon (or a number) on a colored disc with a ring. */
  const TONES = { spruce: ['#2f6b43', '#e5b323'], gold: ['#b8862b', '#f6dc8a'], maple: ['#a8331c', '#f3b3a0'], granite: ['#56605a', '#c9cfca'], sky: ['#2f5f86', '#a9cbe6'] };
  HD.medal = (icon, tone) => {
    const [bg, ring] = TONES[tone] || TONES.spruce;
    const inner = String(icon).startsWith('num:')
      ? `<b class="medal-num">${icon.slice(4)}</b>`
      : HD.I(icon);
    return `<span class="medal" style="--m-bg:${bg};--m-ring:${ring}">${inner}</span>`;
  };

  // Swap <i data-i="name"></i> placeholders in the page
  HD.I.hydrate = (root) => (root || document).querySelectorAll('i[data-i]').forEach((el) => {
    el.outerHTML = HD.I(el.dataset.i, el.className);
  });
  HD.I.hydrate();

  // ---------- Theme: auto (follow phone) / light / dark ----------
  const mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  const pref = () => { try { return localStorage.getItem('hd:theme') || 'auto'; } catch { return 'auto'; } };
  function apply() {
    const p = pref(), dark = p === 'dark' || (p === 'auto' && mq && mq.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.themePref = p;
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', dark ? '#141a17' : '#24452f');
    window.dispatchEvent(new Event('hd-theme'));
  }
  HD.theme = {
    get pref() { return pref(); },
    get dark() { return document.documentElement.dataset.theme === 'dark'; },
    set(p) { try { localStorage.setItem('hd:theme', p); } catch { /* ignore */ } apply(); },
    css: (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim()
  };
  if (mq) (mq.addEventListener ? mq.addEventListener('change', apply) : mq.addListener(apply));
  apply();
})();
