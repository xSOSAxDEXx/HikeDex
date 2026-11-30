/* HikeDex — hike statistics.
   Feed it raw GPS readings one at a time. It
     1. throws out inaccurate readings,
     2. smooths out GPS jitter (a simple Kalman filter — a running average that
        trusts accurate readings more than sloppy ones),
     3. keeps a point only when you've actually moved,
   and adds up distance, moving time and elevation gain/loss.            */
window.HD = window.HD || {};

HD.Stats = (() => {
  'use strict';

  // Tuning knobs (metres, seconds, milliseconds)
  const MAX_ACCURACY_M = 20;    // ignore readings worse than ±20 m (≈ ±65 ft)
  const MIN_MOVE_M     = 3;     // keep a point once you've moved 3 m (≈ 10 ft) from the last kept point…
  const MOVE_VS_ACC    = 0.5;   // …or half the reported accuracy, whichever is bigger
  const MAX_GAP_MS     = 30000; // gaps over 30 s between kept points don't count as moving time
  const MIN_SPEED_MS   = 0.25;  // slower than 0.25 m/s (≈ 0.6 mph) between kept points = standing around, not moving
  const ELE_STEP_M     = 3;     // count a climb/descent once it adds up to 3 m (≈ 10 ft)
  const Q_HORIZ        = 2;     // how fast position can really change (m/s) — walking pace
  const Q_VERT         = 0.3;   // how fast elevation can really change (m/s)
  const DEFAULT_ALT_ACC = 10;   // assumed GPS elevation accuracy when the phone doesn't say (m)

  function haversine(a, b) {
    const R = 6371008.8, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  // One-number Kalman filter: blends each new reading in, weighted by how accurate it is.
  class Smoother {
    constructor(q) { this.q = q; this.reset(); }
    reset() { this.v = -1; }
    update(value, acc, t) {
      const r = acc * acc;
      if (this.v < 0) { this.x = value; this.v = r; this.t = t; return this.x; }
      const dt = Math.max(0, (t - this.t) / 1000);
      this.t = t;
      this.v += dt * this.q * this.q;
      const k = this.v / (this.v + r);
      this.x += k * (value - this.x);
      this.v *= (1 - k);
      return this.x;
    }
  }

  class Stats {
    constructor() {
      this.distM = 0; this.movingMs = 0;
      this.gainM = 0; this.lossM = 0;
      this.eleRef = null; this.eleNow = null;
      this.last = null; this.count = 0;
      this._n = new Smoother(Q_HORIZ); this._e = new Smoother(Q_HORIZ); this._a = new Smoother(Q_VERT);
      this._seg = null; this._lat0 = null;
    }

    /** Raw reading in → smoothed point to keep, or null to skip.
        raw = {t, lat, lng, alt, altAcc, acc, seg} */
    process(raw) {
      if (!(raw.acc <= MAX_ACCURACY_M)) return null;
      if (raw.seg !== this._seg) { this._n.reset(); this._e.reset(); this._a.reset(); this._seg = raw.seg; }

      // Smooth in metres (north/east), then convert back to lat/lng
      if (this._lat0 == null) this._lat0 = raw.lat;
      const mLat = 111132, mLng = 111320 * Math.cos(this._lat0 * Math.PI / 180);
      const lat = this._n.update(raw.lat * mLat, raw.acc, raw.t) / mLat;
      const lng = this._e.update(raw.lng * mLng, raw.acc, raw.t) / mLng;
      const alt = (raw.alt == null || !isFinite(raw.alt)) ? null
        : this._a.update(raw.alt, raw.altAcc || DEFAULT_ALT_ACC, raw.t);

      const p = { ...raw, lat, lng, alt };
      if (this.last && this.last.seg === p.seg) {
        const minMove = Math.max(MIN_MOVE_M, raw.acc * MOVE_VS_ACC);
        if (haversine(this.last, p) < minMove) return null;
      }
      return p;
    }

    /** Add a kept point to the totals. */
    add(p) {
      if (this.last && this.last.seg === p.seg) {   // no distance across a pause
        const d = haversine(this.last, p);
        this.distM += d;
        const dt = p.t - this.last.t;
        if (dt > 0 && dt <= MAX_GAP_MS && d / (dt / 1000) >= MIN_SPEED_MS) this.movingMs += dt;
      }
      if (p.alt != null && isFinite(p.alt)) {
        this.eleNow = p.alt;
        if (this.eleRef == null) this.eleRef = p.alt;
        const diff = p.alt - this.eleRef;
        if (diff >= ELE_STEP_M)       { this.gainM += diff;  this.eleRef = p.alt; }
        else if (diff <= -ELE_STEP_M) { this.lossM += -diff; this.eleRef = p.alt; }
      }
      this.last = p;
      this.count++;
    }

    summary() {
      return { distM: this.distM, movingMs: this.movingMs, gainM: this.gainM, lossM: this.lossM, points: this.count };
    }
  }

  Stats.haversine = haversine;
  Stats.ELE_STEP_M = ELE_STEP_M;

  /** Gain and loss (m) for a list of elevations, using the same 3 m dead-band as live recording. */
  Stats.gainLoss = function (elevations, step = ELE_STEP_M) {
    let ref = null, gain = 0, loss = 0;
    for (const e of elevations) {
      if (e == null || !isFinite(e)) continue;
      if (ref == null) { ref = e; continue; }
      const d = e - ref;
      if (d >= step)       { gain += d;  ref = e; }
      else if (d <= -step) { loss += -d; ref = e; }
    }
    return { gainM: gain, lossM: loss };
  };
  return Stats;
})();

if (typeof module !== 'undefined') module.exports = HD.Stats; // lets the stats be tested outside a browser
