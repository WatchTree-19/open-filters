/**
 * Flash and strobe detector (from Eyes).
 *
 * Follows the WCAG "three flashes" idea: a flash is a pair of opposite
 * changes in relative luminance of at least 10% where the darker side is
 * below 0.80, or a change into or out of saturated red. Each frame is read
 * at 128 x 72 and averaged, in linear light, into a 32 x 18 grid. A flashing
 * stretch is found these ways:
 *  - whole picture: enough of the picture changes the same way at once (a
 *    cell counts for 0.1 s after it changes; a camera pan, where some cells
 *    brighten and others darken, does not count), too often in one second;
 *  - per cell: enough cells each flash too often in one second, in any
 *    phase (two halves strobing against each other); changes made while
 *    the picture scrolls or pans are not counted;
 *  - extended: 2 to 3 flashes a second for 4 of the last 5 seconds;
 *  - turning patterns: stripes or checks whose light and dark parts swap
 *    (a reversing grating), read in 8 x 8 tiles and counted like the
 *    per-cell rule; a scroll or pan does not count;
 *  - still stripes: strong, even stripes (5 or more light and dark pairs,
 *    light at least 3 times the dark) held for 0.4 s over 40% of the picture
 *    (25% strict, 60% relaxed); text, blinds and small stripes do not count.
 * Red flashes are counted on their own. A cell's reference resets after a
 * second, so a slow fade is never a flash. A sudden jump from dark to very
 * bright is marked on its own. Compared against EA's IRIS during development.
 *
 * Works in Node and in browsers (sets FlashCheck when loaded as a script).
 * Licence: MIT (see LICENSE).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FlashCheck = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const W = 32, H = 18, N = W * H, RING = 12;
  const GW = 128, GH = 72;           // what is read from the video
  const LEVELS = {
    //        share of picture  changes per second  dark-to-bright jump  extended rule  share in strong stripes
    strict:  { area: 0.06, count: 5, jump: 0.30, ext: true, pat: 0.25 },
    normal:  { area: 0.10, count: 7, jump: 0.45, ext: true, pat: 0.40 },
    relaxed: { area: 0.15, count: 9, jump: 0.60, ext: false, pat: 0.60 },
    // "Extra gentle" (for migraines and light sensitivity): 2 flashes a second, smaller areas
    gentle:  { area: 0.05, count: 4, jump: 0.25, ext: true, pat: 0.20 },
  };

  const LIN = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  /** Grid luminance and red from RGBA pixels (w x h), averaged in linear light. */
  function measure(rgba, w, h, lum, red) {
    let sum = 0;
    for (let gy = 0; gy < H; gy++) {
      const y0 = Math.floor(gy * h / H), y1 = Math.min(h, Math.max(y0 + 1, Math.floor((gy + 1) * h / H)));
      for (let gx = 0; gx < W; gx++) {
        const x0 = Math.floor(gx * w / W), x1 = Math.min(w, Math.max(x0 + 1, Math.floor((gx + 1) * w / W)));
        let r = 0, gg = 0, b = 0, c = 0;
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const j = (y * w + x) * 4;
            r += LIN[rgba[j]]; gg += LIN[rgba[j + 1]]; b += LIN[rgba[j + 2]]; c++;
          }
        }
        c = c || 1; r /= c; gg /= c; b /= c;
        const i = gy * W + gx;
        const L = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
        lum[i] = L; sum += L;
        const tot = r + gg + b;
        red[i] = tot > 0 && r / tot >= 0.8 ? Math.max(0, (r - gg - b) * 320) : 0;
      }
    }
    return sum / N;
  }

  // One luminance (or red) channel: per-cell state and whole-picture events.
  class Chan {
    start(v, t) {
      this.ref = Float32Array.from(v); this.refT = new Float64Array(N).fill(t);
      this.dir = new Int8Array(N);
      this.upT = new Float64Array(N).fill(-1e9); this.downT = new Float64Array(N).fill(-1e9);
      this.ring = new Float64Array(N * RING).fill(-1e9); this.ringN = new Uint32Array(N);
      this.events = []; this.lastDir = 0;
    }
    step(i, v, t, thr, dark) {
      if (t - this.refT[i] > 1.0) { this.ref[i] = v; this.refT[i] = t; return 0; }
      const r = this.ref[i], d = this.dir[i];
      if (d === 1 && v > r) { this.ref[i] = v; this.refT[i] = t; return 0; }
      if (d === -1 && v < r) { this.ref[i] = v; this.refT[i] = t; return 0; }
      if (d !== -1 && r - v >= thr && Math.min(r, v) < dark) { this.dir[i] = -1; this.ref[i] = v; this.refT[i] = t; return -1; }
      if (d !== 1 && v - r >= thr && Math.min(r, v) < dark) { this.dir[i] = 1; this.ref[i] = v; this.refT[i] = t; return 1; }
      return 0;
    }
    /** Returns the number of cells flashing too often (this.busyFrom: when their flashing began). */
    feed(v, t, thr, dark, p, win, mov) {
      let up = 0, down = 0, busy = 0;
      this.busyFrom = t;
      for (let i = 0; i < N; i++) {
        const s = this.step(i, v[i], t, thr, dark);
        if (s) {
          if (s > 0) this.upT[i] = t; else this.downT[i] = t;
          if (!mov) { this.ring[i * RING + (this.ringN[i] % RING)] = t; this.ringN[i]++; }
        }
        const u = t - this.upT[i] <= 0.1, d = t - this.downT[i] <= 0.1;
        if (u && (!d || this.upT[i] >= this.downT[i])) up++; else if (d) down++;
        let n = 0, first = t;
        for (let k = 0; k < RING; k++) { const x = this.ring[i * RING + k]; if (x >= t - win) { n++; if (x < first) first = x; } }
        if (n >= p.count) { busy++; if (first < this.busyFrom) this.busyFrom = first; }
      }
      const fu = up / N, fd = down / N;
      let dirNow = 0;
      if (fu >= p.area && fd < fu / 2) dirNow = 1;
      else if (fd >= p.area && fu < fd / 2) dirNow = -1;
      if (dirNow && dirNow !== this.lastDir) { this.lastDir = dirNow; if (!mov) this.events.push(t); }
      while (this.events.length && this.events[0] < t - win) this.events.shift();
      return busy;
    }
  }

  // Motion is judged on a finer 64 x 36 picture, against 1, 2, 4 and 8
  // frames back, so even a slow scroll (less than a cell a frame) is seen.
  const FW = 64, FH = 36, R = 8, LAGS = [1, 2, 4, 8];
  function fineGrid(rgba, w, h) {
    const f = new Float32Array(FW * FH);
    for (let gy = 0; gy < FH; gy++) {
      const y0 = Math.floor(gy * h / FH), y1 = Math.min(h, Math.max(y0 + 1, Math.floor((gy + 1) * h / FH)));
      for (let gx = 0; gx < FW; gx++) {
        const x0 = Math.floor(gx * w / FW), x1 = Math.min(w, Math.max(x0 + 1, Math.floor((gx + 1) * w / FW)));
        let s = 0, c = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          const j = (y * w + x) * 4; s += 0.2126 * rgba[j] + 0.7152 * rgba[j + 1] + 0.0722 * rgba[j + 2]; c++;
        }
        f[gy * FW + gx] = s / (c || 1) / 255;
      }
    }
    return f;
  }
  // Is the picture just moving (a scroll or pan)? True when parts got
  // brighter and parts got darker (a flash goes all one way), and sliding an
  // earlier picture straight up, down, left or right matches this one far
  // better than leaving it where it was.
  function moving(cur, hist) {
    const sad = (b, dx, dy) => {
      let s = 0;
      for (let y = R; y < FH - R; y++) for (let x = R; x < FW - R; x++) s += Math.abs(cur[y * FW + x] - b[(y + dy) * FW + x + dx]);
      return s;
    };
    for (const lag of LAGS) {
      const b = hist[hist.length - lag];
      if (!b) break;
      let up = 0, down = 0;
      for (let y = R; y < FH - R; y++) for (let x = R; x < FW - R; x++) {
        const d = cur[y * FW + x] - b[y * FW + x];
        if (d > 0) up += d; else down -= d;
      }
      const still = up + down;
      if (still < 0.5) continue;           // nothing changed
      if (Math.min(up, down) < 0.25 * Math.max(up, down)) continue;
      let best = Infinity;
      for (let d = -R; d <= R; d++) if (d) best = Math.min(best, sad(b, d, 0), sad(b, 0, d));
      if (best < 0.5 * still) return true;
    }
    return false;
  }

  // Patterns (stripes, checks) are read on a 128 x 72 picture in linear
  // light, in 8 x 8 tiles. In a grating that turns over, every light band
  // goes dark and every dark band goes light while the cell averages stay
  // the same, so the cell rules above cannot see it.
  const PW = 128, PH = 72, TS = 8, TX = PW / TS, TY = PH / TS, NT = TX * TY, TN = TS * TS;
  function patGrid(rgba, w, h) {
    const f = new Float32Array(PW * PH);
    if (w === PW && h === PH) {          // the usual case: one pixel each
      for (let i = 0, j = 0; i < PW * PH; i++, j += 4) f[i] = 0.2126 * LIN[rgba[j]] + 0.7152 * LIN[rgba[j + 1]] + 0.0722 * LIN[rgba[j + 2]];
      return f;
    }
    for (let gy = 0; gy < PH; gy++) {
      const y0 = Math.floor(gy * h / PH), y1 = Math.min(h, Math.max(y0 + 1, Math.floor((gy + 1) * h / PH)));
      for (let gx = 0; gx < PW; gx++) {
        const x0 = Math.floor(gx * w / PW), x1 = Math.min(w, Math.max(x0 + 1, Math.floor((gx + 1) * w / PW)));
        let s = 0, c = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          const j = (y * w + x) * 4; s += 0.2126 * LIN[rgba[j]] + 0.7152 * LIN[rgba[j + 1]] + 0.0722 * LIN[rgba[j + 2]]; c++;
        }
        f[gy * PW + gx] = s / (c || 1);
      }
    }
    return f;
  }
  // Did the picture slide (a scroll or pan) rather than turn over in place?
  // A grating that turns over matches itself slid half a stripe either way;
  // a slide matches one way far better than the other. Checked against 1,
  // 2, 4 and 8 frames back, as moving() is: sideways on every other row, up
  // and down on every other column (so both ways of a slide read alike).
  function slid(cur, hist) {
    const M = 6;
    for (const lag of LAGS) {
      const prev = hist[hist.length - lag];
      if (!prev) break;
      for (const side of [true, false]) {
        const sx = side ? 1 : 2, sy = side ? 2 : 1;
        const sad = (d) => {
          const dx = side ? d : 0, dy = side ? 0 : d;
          let s = 0;
          for (let y = M; y < PH - M; y += sy) for (let x = M; x < PW - M; x += sx) s += Math.abs(cur[y * PW + x] - prev[(y + dy) * PW + x + dx]);
          return s;
        };
        const s0 = sad(0);
        if (s0 < 0.5) continue;            // nothing changed
        for (let d = 1; d <= M; d++) {
          const a = sad(d), b = sad(-d), lo = Math.min(a, b);
          if (lo < 0.5 * s0 && lo < 0.6 * Math.max(a, b)) return true;
        }
      }
    }
    return false;
  }

  // Tiles whose detail turns over (light parts go dark, dark parts go light,
  // by at least 10% with the darker side below 0.80), counted like flashes.
  // A turn counts only if the tile comes back to the picture it had before
  // the last turn, and not while the picture slides.
  class Turns {
    constructor() {
      this.ref = new Float32Array(NT * TN); this.alt = new Float32Array(NT * TN);
      this.has = new Uint8Array(NT); this.refT = new Float64Array(NT); this.altT = new Float64Array(NT);
      this.ring = new Float64Array(NT * RING).fill(-1e9); this.ringN = new Uint32Array(NT);
      this.hist = []; this.slidT = -1e9; this.h = new Float32Array(TN); this.busyFrom = 0;
    }
    /** Returns the number of tiles turning over too often (this.busyFrom: since when). */
    feed(P, t, p, win) {
      const h = this.h, cand = [];
      for (let i = 0; i < NT; i++) {
        const ox = (i % TX) * TS, oy = Math.floor(i / TX) * TS;
        let m = 0;
        for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) { const v = P[(oy + y) * PW + ox + x]; h[y * TS + x] = v; m += v; }
        m /= TN;
        let hi = 0, nh = 0, lo = 0, nl = 0, hn = 0;
        for (let k = 0; k < TN; k++) {
          const v = h[k]; if (v > m) { hi += v; nh++; } else { lo += v; nl++; }
          h[k] = v - m; hn += h[k] * h[k];
        }
        if (!nh || !nl) continue;
        hi /= nh; lo /= nl;
        if (hi - lo < 0.1 || lo >= 0.8) continue;      // no strong detail here
        const o = i * TN, ref = this.ref, alt = this.alt;
        if (!this.has[i]) { ref.set(h, o); this.has[i] = 1; this.refT[i] = t; continue; }
        let dot = 0, rn = 0;
        for (let k = 0; k < TN; k++) { dot += h[k] * ref[o + k]; rn += ref[o + k] * ref[o + k]; }
        const c = dot / Math.sqrt(hn * rn + 1e-12);
        if (c >= 0.8) { ref.set(h, o); this.refT[i] = t; }
        else if (c <= -0.6) {
          let back = true;
          if (this.has[i] === 2 && t - this.altT[i] <= 1.0) {
            let da = 0, dr = 0;
            for (let k = 0; k < TN; k++) { const a = h[k] - alt[o + k], r = h[k] - ref[o + k]; da += a * a; dr += r * r; }
            back = da <= 0.05 * dr;
          }
          alt.set(ref.subarray(o, o + TN), o); this.altT[i] = this.refT[i]; this.has[i] = 2;
          ref.set(h, o); this.refT[i] = t;
          if (back) cand.push(i);
        } else if (t - this.refT[i] > 0.5) { ref.set(h, o); this.refT[i] = t; this.has[i] = 1; }
      }
      // nothing counts for 0.25 s after the picture was seen sliding
      if (cand.length && slid(P, this.hist)) this.slidT = t;
      if (t - this.slidT > 0.25) for (const i of cand) { this.ring[i * RING + (this.ringN[i] % RING)] = t; this.ringN[i]++; }
      this.hist.push(P);
      if (this.hist.length > 8) this.hist.shift();
      let busy = 0;
      this.busyFrom = t;
      for (let i = 0; i < NT; i++) {
        let n = 0, first = t;
        for (let k = 0; k < RING; k++) { const x = this.ring[i * RING + k]; if (x >= t - win) { n++; if (x < first) first = x; } }
        if (n >= p.count) { busy++; if (first < this.busyFrom) this.busyFrom = first; }
      }
      return busy;
    }
  }

  // Strong still (or slow) stripes: share of the picture covered by runs of
  // at least 5 light and dark pairs of steady and like width, light at least
  // 3 times the dark and 0.25 brighter, dark below 0.80, each band even along
  // its length (so lines of text, which vary along the line, do not count).
  // Read in strips 8 pixels thick, both ways, straight or slanted up to 45
  // degrees; the larger of the two ways is returned. A strip is only read
  // when it has that much contrast somewhere.
  const SLOPES = [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1, -1];
  function stripeShare(P) {
    // brightest and darkest pixel of each tile, for the quick look
    const tmax = new Float32Array(NT), tmin = new Float32Array(NT).fill(Infinity);
    for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
      const val = P[y * PW + x], i = (y >> 3) * TX + (x >> 3);
      if (val > tmax[i]) tmax[i] = val;
      if (val < tmin[i]) tmin[i] = val;
    }
    const v = new Float32Array(PW), res = new Float32Array(PW), cls = new Int8Array(PW);
    const cs = new Float32Array(PW + 1), cq = new Float32Array(PW + 1);
    const sh = new Int32Array(TS), off = new Int32Array(TS);
    let best = 0;
    for (const across of [true, false]) {
      // across: bands lie along x, so the profile runs down a strip of 8 columns
      const L = across ? PH : PW, strips = across ? TX : TY, stride = across ? PW : 1;
      let area = 0;
      for (let s = 0; s < strips; s++) {
        let strong = 0;
        for (let j = 0; j < L / TS; j++) {
          const i = across ? j * TX + s : s * TX + j;
          if (tmax[i] - tmin[i] >= 0.25 && tmax[i] >= 3 * tmin[i]) strong++;
        }
        if (strong < 2) continue;
        let most = 0;
        for (const slope of SLOPES) {
          let smin = 0, smax = 0;
          for (let q = 0; q < TS; q++) {
            sh[q] = Math.floor(slope * q); smin = Math.min(smin, sh[q]); smax = Math.max(smax, sh[q]);
            off[q] = across ? sh[q] * PW + s * TS + q : (s * TS + q) * PW + sh[q];
          }
          const k0 = -smin, k1 = L - smax;
          cs[k0] = 0; cq[k0] = 0;
          for (let k = k0; k < k1; k++) {
            let sum = 0, sq = 0;
            for (let q = 0; q < TS; q++) { const x = P[k * stride + off[q]]; sum += x; sq += x * x; }
            v[k] = sum / TS; res[k] = Math.max(0, sq - sum * sum / TS);
            cs[k + 1] = cs[k] + v[k]; cq[k + 1] = cq[k] + v[k] * v[k];
          }
          // light or dark against the nearby average, where the nearby
          // spread is that of bands 0.25 apart or more
          cls.fill(-1);
          let nseg = 0;
          for (let k = k0; k < k1; k++) {
            const j0 = Math.max(k0, k - 8), j1 = Math.min(k1, k + 9), n = j1 - j0;
            const m = (cs[j1] - cs[j0]) / n, sd2 = (cq[j1] - cq[j0]) / n - m * m;
            if (sd2 >= 0.125 * 0.125) cls[k] = v[k] > m ? 1 : 0;
            if (k > k0 && cls[k] !== cls[k - 1]) nseg++;
          }
          if (nseg < 10) continue;
          // runs of alternating bands, each read at its peak (light) or floor (dark)
          const segs = [];
          for (let k = 0; k < L;) {
            let e = k, top = -Infinity, bot = Infinity;
            while (e < L && cls[e] === cls[k]) { top = Math.max(top, v[e]); bot = Math.min(bot, v[e]); e++; }
            segs.push([k, e - k, cls[k], cls[k] === 1 ? top : bot]);
            k = e;
          }
          let got = 0;
          for (let a = 0; a < segs.length;) {
            if (segs[a][2] < 0) { a++; continue; }
            let b = a + 1, mn = segs[a][1], mx = segs[a][1];
            const len = [0, 0];
            len[segs[a][2]] += segs[a][1];
            while (b < segs.length && segs[b][2] >= 0) {
              const g = segs[b], f = segs[b - 1];
              const lt = Math.max(g[3], f[3]), dk = Math.min(g[3], f[3]);
              if (lt - dk < 0.25 || dk >= 0.8 || lt < 3 * dk) break;
              const nmn = Math.min(mn, g[1]), nmx = Math.max(mx, g[1]);
              if (nmx > 2 * nmn + 1) break;
              mn = nmn; mx = nmx; len[g[2]] += g[1]; b++;
            }
            // 5 pairs or more, light and dark bands of like width (not thin
            // lines) and at least 2 pixels wide (finer ones are not read reliably)
            let thin = false;
            for (let k = a + 1; k < b - 1; k++) if (segs[k][1] < 2) thin = true;
            if (b - a >= 10 && !thin && len[0] * 2 >= len[1] && len[1] * 2 >= len[0]) {
              const ka = segs[a][0], kb = segs[b - 1][0] + segs[b - 1][1];
              let m = 0, e = 0, r = 0;
              for (let k = ka; k < kb; k++) m += v[k];
              m /= kb - ka;
              for (let k = ka; k < kb; k++) { e += TS * (v[k] - m) * (v[k] - m); r += res[k]; }
              if (r <= 0.15 * (e + r)) got += (kb - ka) * TS;
            }
            a = b;
          }
          most = Math.max(most, got);
        }
        area += most;
      }
      best = Math.max(best, area);
    }
    return Math.min(1, best / (PW * PH));
  }

  class FlashDetector {
    constructor(strength) { this.setStrength(strength); this.reset(); }
    setStrength(s) { this.p = LEVELS[s] || LEVELS.normal; }
    reset() {
      this.started = false; this.lastT = null; this.dt = 1 / 30;
      this.means = []; this.ext = [];
      this.lum = new Chan(); this.red = new Chan(); this.hist = [];
      this.turns = new Turns(); this.stripeOn = -1e9; this.stripeLast = -1e9; this.stripeT = -1e9;
    }

    /**
     * Feed one frame (time in seconds, RGBA w x h, default 32 x 18). Returns
     * { flash: [a, b] | null, jump: [a, b] | null }.
     */
    push(t, rgba, w = W, h = H) {
      if (this.lastT !== null) {
        if (t < this.lastT - 0.05 || t - this.lastT > 1.0) this.reset();
        else if (t > this.lastT) this.dt = this.dt * 0.9 + Math.min(0.2, t - this.lastT) * 0.1;
      }
      const frameLen = this.lastT === null ? 0 : Math.max(0, Math.min(0.2, t - this.lastT));
      this.lastT = t;
      const lum = new Float32Array(N), red = new Float32Array(N);
      const mean = measure(rgba, w, h, lum, red);
      const out = { flash: null, jump: null };

      // dark-to-bright jump within 0.15 s
      this.means.push([t, mean]);
      while (this.means.length && this.means[0][0] < t - 0.15) this.means.shift();
      const low = Math.min(...this.means.map(m => m[1]));
      if (low < 0.5 && mean - low >= this.p.jump) out.jump = [t - 0.05, t + 0.5];

      const fine = fineGrid(rgba, w, h);
      const mov = this.started && moving(fine, this.hist);
      this.hist.push(fine);
      if (this.hist.length > 8) this.hist.shift();
      if (!this.started) {
        this.lum.start(lum, t); this.red.start(red, t); this.started = true;
        return out;
      }
      const p = this.p, win = 1.0 + 0.5 * this.dt;
      // changes seen while the picture is scrolling are movement, not flashing
      const busyL = this.lum.feed(lum, t, 0.1, 0.8, p, win, mov);
      const busyR = this.red.feed(red, t, 20, Infinity, p, win, mov);

      for (const c of [this.lum, this.red]) if (c.events.length >= p.count) out.flash = [c.events[0], t];
      if (Math.max(busyL, busyR) / N >= p.area) out.flash = [Math.min(this.lum.busyFrom, this.red.busyFrom), t];
      // patterns: stripes or checks turning over, and strong stripes held for 0.4 s
      const P = patGrid(rgba, w, h);
      if (this.turns.feed(P, t, p, win) / NT >= p.area && !(out.flash && out.flash[0] <= this.turns.busyFrom)) out.flash = [this.turns.busyFrom, t];
      // (read every 0.1 s: still stripes do not need every frame)
      if (p.pat && t - this.stripeT >= 0.09) {
        this.stripeT = t;
        if (stripeShare(P) >= p.pat) {
          if (t - this.stripeLast > 0.25) this.stripeOn = t;
          this.stripeLast = t;
        }
      }
      if (p.pat && this.stripeLast === this.stripeT && t - this.stripeOn >= 0.4 && !(out.flash && out.flash[0] <= this.stripeOn)) out.flash = [this.stripeOn, t];
      if (p.ext) {
        const n = Math.max(this.lum.events.length, this.red.events.length);
        this.ext.push([t, frameLen, n >= 4]);
        while (this.ext.length && this.ext[0][0] < t - 5) this.ext.shift();
        let held = 0;
        for (const e of this.ext) if (e[2]) held += e[1];
        if (held >= 4 && n >= 4) out.flash = [t - 5, t];
      }
      return out;
    }
  }

  return { FlashDetector, LEVELS, W, H, GW, GH };
});
