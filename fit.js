/* HikeDex — Phase 3.4: Garmin FIT file reader.
   FIT is the compact binary format Garmin watches record ("Export Original" in Garmin Connect).
   Unlike GPX it keeps heart rate, cadence and temperature. This reader pulls out the GPS track
   ("record" messages), pauses ("event" messages) and the activity type ("session" message).
   It follows the published FIT protocol: file header → definition + data messages → CRC.        */
window.HD = window.HD || {};

HD.FIT = (() => {
  'use strict';

  const FIT_EPOCH = 631065600;                    // 1989-12-31 00:00 UTC, in Unix seconds
  const SEMI = 180 / 2 ** 31;                     // "semicircles" → degrees
  const SPORTS = { 0: 'Activity', 1: 'Run', 2: 'Ride', 11: 'Walk', 17: 'Hike', 13: 'Workout', 10: 'Training' };

  // Base types: size, reader, invalid value
  const BASE = {
    0x00: [1, 'u8', 0xFF], 0x01: [1, 's8', 0x7F], 0x02: [1, 'u8', 0xFF], 0x83: [2, 's16', 0x7FFF], 0x84: [2, 'u16', 0xFFFF],
    0x85: [4, 's32', 0x7FFFFFFF], 0x86: [4, 'u32', 0xFFFFFFFF], 0x07: [1, 'str', null], 0x88: [4, 'f32', null], 0x89: [8, 'f64', null],
    0x0A: [1, 'u8', 0x00], 0x8B: [2, 'u16', 0x0000], 0x8C: [4, 'u32', 0x00000000], 0x0D: [1, 'u8', null],
    0x8E: [8, 's64', null], 0x8F: [8, 'u64', null], 0x90: [8, 'u64', null]
  };

  function isFit(buf) {
    if (buf.byteLength < 14) return false;
    const b = new Uint8Array(buf, 8, 4);
    return String.fromCharCode(...b) === '.FIT';
  }

  function readVal(dv, off, type, size, little) {
    const bt = BASE[type] || [1, 'u8', null];
    const [bsize, kind, invalid] = bt;
    if (kind === 'str') { let s = ''; for (let i = 0; i < size; i++) { const c = dv.getUint8(off + i); if (!c) break; s += String.fromCharCode(c); } return s; }
    if (size < bsize) return null;
    let v;
    switch (kind) {
      case 'u8': v = dv.getUint8(off); break;
      case 's8': v = dv.getInt8(off); break;
      case 'u16': v = dv.getUint16(off, little); break;
      case 's16': v = dv.getInt16(off, little); break;
      case 'u32': v = dv.getUint32(off, little); break;
      case 's32': v = dv.getInt32(off, little); break;
      case 'f32': v = dv.getFloat32(off, little); break;
      case 'f64': v = dv.getFloat64(off, little); break;
      default: return null;                          // 64-bit ints not needed here
    }
    return invalid !== null && v === invalid ? null : v;
  }

  /** Parse a FIT file → { sport, start, tracks: [{ name, points, timed: true }] } */
  function parse(buf) {
    if (!isFit(buf)) throw new Error('Not a FIT file');
    const dv = new DataView(buf);
    const headerSize = dv.getUint8(0);
    const dataSize = dv.getUint32(4, true);
    const end = Math.min(buf.byteLength, headerSize + dataSize);
    const defs = {};                                // local message type → definition
    let off = headerSize, lastTs = 0;
    let seg = 0, paused = false, sport = null, start = null;
    const points = [];

    while (off < end) {
      const h = dv.getUint8(off++);
      if (h & 0x80) {                               // compressed-timestamp data message
        const local = (h >> 5) & 0x03, tOff = h & 0x1F;
        let ts = (lastTs & ~0x1F) + tOff;
        if (tOff < (lastTs & 0x1F)) ts += 0x20;
        lastTs = ts;
        off = readData(local, ts);
        continue;
      }
      const local = h & 0x0F;
      if (h & 0x40) {                               // definition message
        const devFlag = h & 0x20;
        off++;                                      // reserved
        const little = dv.getUint8(off++) === 0;
        const global = dv.getUint16(off, little); off += 2;
        const n = dv.getUint8(off++);
        const fields = [];
        for (let i = 0; i < n; i++) { fields.push({ num: dv.getUint8(off), size: dv.getUint8(off + 1), type: dv.getUint8(off + 2) }); off += 3; }
        let devSize = 0;
        if (devFlag) { const nd = dv.getUint8(off++); for (let i = 0; i < nd; i++) { devSize += dv.getUint8(off + 1); off += 3; } }
        defs[local] = { little, global, fields, devSize };
      } else {
        off = readData(local, null);
      }
    }

    function readData(local, compressedTs) {
      const d = defs[local];
      if (!d) throw new Error('FIT file is damaged (data before its definition)');
      const v = {};
      for (const f of d.fields) { v[f.num] = readVal(dv, off, f.type, f.size, d.little); off += f.size; }
      off += d.devSize;
      if (v[253] != null) lastTs = v[253];
      const ts = v[253] != null ? v[253] : compressedTs;
      if (d.global === 20) {                        // record (one GPS/sensor sample)
        if (v[0] != null && v[1] != null && ts != null) {
          const altRaw = v[78] != null ? v[78] : v[2];
          points.push({
            lat: v[0] * SEMI, lng: v[1] * SEMI,
            alt: altRaw != null ? altRaw / 5 - 500 : null,
            t: (ts + FIT_EPOCH) * 1000, acc: null, seg,
            hr: v[3] ?? null, cad: v[4] ?? null, temp: v[13] ?? null
          });
          paused = false;
        }
      } else if (d.global === 21) {                 // event: timer stop/start = pause
        if (v[0] === 0 && (v[1] === 1 || v[1] === 4)) paused = true;
        if (v[0] === 0 && v[1] === 0 && paused && points.length) { seg++; paused = false; }
      } else if (d.global === 18) {                 // session
        if (v[5] != null) sport = v[5];
        if (v[2] != null) start = (v[2] + FIT_EPOCH) * 1000;
      } else if (d.global === 0 && v[4] != null && !start) {
        start = (v[4] + FIT_EPOCH) * 1000;          // file created
      }
      return off;
    }

    const kind = SPORTS[sport] || 'Activity';
    const t0 = points.length ? points[0].t : start;
    const when = t0 ? new Date(t0).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
    return {
      sport: kind, start: t0,
      tracks: points.length >= 2 ? [{ name: `${kind} – ${when}`, points, timed: true }] : [],
      waypoints: []
    };
  }

  return { parse, isFit };
})();
