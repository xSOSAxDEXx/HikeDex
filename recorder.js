/* HikeDex — the hike recorder.
   Start / pause / resume / stop, saves every kept GPS point immediately,
   keeps the screen awake while recording, and recovers unfinished hikes. */
window.HD = window.HD || {};

HD.Recorder = (() => {
  'use strict';

  // ---- Keep-screen-awake (Screen Wake Lock API, supported by Chrome on Android) ----
  let wakeLock = null, wantWake = false;
  async function grabWake() {
    if (HD.Native && HD.Native.available) return;          // Android app: GPS keeps running with the screen off
    if (!wantWake || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch { /* e.g. battery saver on */ }
  }
  function keepAwake(on) {
    wantWake = on;
    if (on) grabWake();
    else if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  }
  // The phone drops the wake lock whenever the app is hidden; take it back when we return.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') grabWake(); });

  class Recorder {
    constructor({ onChange, onPoint } = {}) {
      this.state = 'idle';          // 'idle' | 'recording' | 'paused'
      this.hike = null;
      this.stats = new HD.Stats();
      this.segments = [];           // [[ [lat,lng], ... ], ...] one list per stretch between pauses
      this.onChange = onChange || (() => {});
      this.onPoint = onPoint || (() => {});
    }

    get screenAwake() { return !!wakeLock; }

    elapsedMs() {
      if (!this.hike) return 0;
      const end = this.hike.pausedAt || Date.now();
      return Math.max(0, end - this.hike.startedAt - this.hike.pausedMs);
    }

    async start() {
      const now = Date.now();
      this.hike = { id: 'h' + now, name: '', startedAt: now, pausedMs: 0, pausedAt: null, seg: 0, status: 'recording', updatedAt: now };
      this.stats = new HD.Stats();
      this.segments = [[]];
      this.state = 'recording';
      await HD.db.putHike(this.hike);
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); // ask the phone not to auto-delete our data
      keepAwake(true);
      this.onChange();
    }

    /** Called with every GPS reading from the browser. */
    async handlePosition(pos) {
      if (this.state !== 'recording') return;
      const c = pos.coords;
      const raw = {
        hikeId: this.hike.id, t: pos.timestamp || Date.now(),
        lat: c.latitude, lng: c.longitude,
        alt: (c.altitude == null ? null : c.altitude), altAcc: c.altitudeAccuracy || null,
        acc: c.accuracy, seg: this.hike.seg
      };
      const p = this.stats.process(raw);   // smoothed point, or null if we haven't really moved
      if (!p) return;
      this.stats.add(p);
      this.segments[this.segments.length - 1].push([p.lat, p.lng]);
      this.onPoint(p);
      try { await HD.db.addPoint(p); } catch (e) { console.warn('Could not save point', e); }
    }

    async pause() {
      if (this.state !== 'recording') return;
      this.state = 'paused';
      this.hike.status = 'paused';
      this.hike.pausedAt = Date.now();
      await this._saveHike();
      keepAwake(false);
      this.onChange();
    }

    async resume() {
      if (this.state !== 'paused') return;
      this.hike.pausedMs += Date.now() - this.hike.pausedAt;
      this.hike.pausedAt = null;
      this.hike.seg += 1;
      this.segments.push([]);
      this.hike.status = 'recording';
      this.state = 'recording';
      await this._saveHike();
      keepAwake(true);
      this.onChange();
    }

    /** Finish and keep the hike. */
    async save(name) {
      if (!this.hike) return null;
      if (this.state === 'recording') { this.hike.pausedAt = Date.now(); }
      const elapsedMs = this.elapsedMs();
      Object.assign(this.hike, {
        name: (name || '').trim() || defaultName(this.hike.startedAt),
        status: 'saved',
        endedAt: this.hike.pausedAt || Date.now(),
        stats: { ...this.stats.summary(), elapsedMs }
      });
      await this._saveHike();
      const saved = this.hike;
      this._reset();
      return saved;
    }

    /** Throw the hike away. */
    async discard() {
      if (this.hike) await HD.db.deleteHike(this.hike.id);
      this._reset();
    }

    /** Look for a hike that was still recording when the app closed. Returns it (paused) or null. */
    async recover() {
      const open = (await HD.db.allHikes()).filter((h) => h.status === 'recording' || h.status === 'paused');
      if (!open.length) return null;
      open.sort((a, b) => b.startedAt - a.startedAt);
      const hike = open[0];
      const pts = await HD.db.pointsFor(hike.id);

      // Rebuild totals and the track line by replaying the saved points
      this.stats = new HD.Stats();
      this.segments = [];
      let seg = null;
      for (const p of pts) {
        if (p.seg !== seg) { this.segments.push([]); seg = p.seg; }
        this.stats.add(p);
        this.segments[this.segments.length - 1].push([p.lat, p.lng]);
      }
      if (!this.segments.length) this.segments.push([]);

      // The time the app was closed counts as paused
      if (hike.status === 'recording') {
        hike.pausedAt = pts.length ? pts[pts.length - 1].t : (hike.updatedAt || hike.startedAt);
        hike.status = 'paused';
      }
      this.hike = hike;
      this.state = 'paused';
      await this._saveHike();
      this.onChange();
      return hike;
    }

    async _saveHike() {
      this.hike.updatedAt = Date.now();
      await HD.db.putHike(this.hike);
    }

    _reset() {
      keepAwake(false);
      this.state = 'idle';
      this.hike = null;
      this.stats = new HD.Stats();
      this.segments = [];
      this.onChange();
    }
  }

  function defaultName(t) {
    const d = new Date(t);
    const h = d.getHours();
    const part = h < 11 ? 'Morning' : h < 14 ? 'Midday' : h < 18 ? 'Afternoon' : 'Evening';
    return `${part} hike – ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  }
  Recorder.defaultName = defaultName;

  return Recorder;
})();
