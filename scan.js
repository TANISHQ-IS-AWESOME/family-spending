// Free on-device receipt scanner: reads the photo with Tesseract (bundled in vendor/, so it
// works offline on the web and inside the phone app), then turns the text into store, date,
// items, tax and total.
//
// Before Tesseract sees the photo, the receipt is found and cleaned up:
//  1. the photo is turned so the printed lines run level (the angle that makes the rows of ink sharpest);
//  2. the receipt is found: the blank gaps between printed lines are long, clean, bright runs,
//     which a speckled counter, a hand or a table never has;
//  3. the height of the printed text is measured from those gaps, so the receipt can be cut out
//     and scaled to the text size Tesseract reads best, whatever the distance of the photo;
//  4. curled and bent receipts are straightened band by band (each band gets its own tilt);
//  5. shadows and uneven light are evened out.
window.Scan = (() => {
  const r2 = (x) => Math.round(x * 100) / 100;
  const TARGET = 40;          // printed text height (px) Tesseract gets
  const MAX_PX = 7e6;         // biggest image handed to Tesseract

  // ---------- Tesseract ----------
  let ocrWorker = null, ocrProgress = null;
  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'vendor/tesseract/tesseract.min.js';
      s.onload = res; s.onerror = () => rej({ code: 'ocr_load' });
      document.head.appendChild(s);
    });
  }
  async function getWorker() {
    if (ocrWorker) return ocrWorker;
    await loadTesseract();
    const local = (p) => new URL('vendor/tesseract/' + p, location.href).href;
    ocrWorker = await Tesseract.createWorker('eng', 1, {
      workerPath: local('worker.min.js'),
      corePath: local('core'),
      langPath: local('lang'),
      logger: (m) => { if (ocrProgress && m.status) ocrProgress(m.status, m.progress || 0); },
    });
    await ocrWorker.setParameters({ preserve_interword_spaces: '1', tessedit_pageseg_mode: '6' });
    return ocrWorker;
  }

  // ---------- image helpers (grey levels in Float32Array, edges clamp) ----------
  function loadImage(file) {
    const url = URL.createObjectURL(file);
    return new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej({ code: 'image_rejected' });
      i.src = url;
    }).finally(() => setTimeout(() => URL.revokeObjectURL(url), 0));
  }
  function grayOf(w, h, draw) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    draw(ctx);
    const d = ctx.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
    for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    c.width = c.height = 0;
    return g;
  }
  // running max over 2r+1 pixels along rows, then columns (van Herk / Gil-Werman)
  function maxFilter(src, w, h, r) {
    const k = 2 * r + 1, n = Math.max(w, h) + 2 * r;
    const a = new Float32Array(n), g = new Float32Array(n), hh = new Float32Array(n);
    const pass = (inp, out, len, count, stride, step) => {
      for (let c = 0; c < count; c++) {
        const base = c * stride, L = len + 2 * r;
        for (let i = 0; i < L; i++) a[i] = inp[base + Math.min(len - 1, Math.max(0, i - r)) * step];
        for (let i = 0; i < L; i++) g[i] = i % k === 0 ? a[i] : Math.max(g[i - 1], a[i]);
        for (let i = L - 1; i >= 0; i--) hh[i] = i === L - 1 || (i + 1) % k === 0 ? a[i] : Math.max(hh[i + 1], a[i]);
        for (let i = 0; i < len; i++) out[base + i * step] = Math.max(hh[i], g[i + k - 1]);
      }
    };
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    pass(src, tmp, w, h, w, 1);
    pass(tmp, out, h, w, 1, w);
    return out;
  }
  // mean over (2r+1)² pixels
  function boxFilter(src, w, h, r) {
    const k = 2 * r + 1, tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const o = y * w; let s = 0;
      for (let i = -r; i <= r; i++) s += src[o + Math.min(w - 1, Math.max(0, i))];
      for (let x = 0; x < w; x++) {
        tmp[o + x] = s / k;
        s += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += tmp[Math.min(h - 1, Math.max(0, i)) * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = s / k;
        s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
    return out;
  }
  // how much darker than the local paper each pixel is (0..1)
  function inkMap(g, w, h, stroke) {
    const bg = boxFilter(maxFilter(g, w, h, stroke), w, h, stroke), ink = new Float32Array(w * h);
    for (let i = 0; i < ink.length; i++) { const v = (bg[i] - g[i]) / Math.max(bg[i], 20); ink[i] = v < 0 ? 0 : v > 1 ? 1 : v; }
    return ink;
  }
  function percentile(arr, p) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < arr.length; i++) { const v = arr[i]; hist[v < 0 ? 0 : v > 255 ? 255 : v | 0]++; }
    let acc = 0; const want = p * arr.length;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= want) return v; }
    return 255;
  }

  // ---------- 1. tilt ----------
  // sharp edges between rows of ink and the gaps between them, after turning the points by deg
  function rowScore(xs, ys, ws, n, deg, prof) {
    const a = (deg * Math.PI) / 180, s = Math.sin(a), c = Math.cos(a);
    let lo = Infinity, hi = -Infinity;
    const v = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = xs[i] * s + ys[i] * c; v[i] = t; if (t < lo) lo = t; if (t > hi) hi = t; }
    const len = Math.floor(hi - lo) + 2;
    prof.fill(0, 0, len);
    for (let i = 0; i < n; i++) prof[Math.floor(v[i] - lo)] += ws[i];
    let sc = 0;
    for (let i = 1; i < len; i++) { const d = prof[i] - prof[i - 1]; sc += d * d; }
    return sc;
  }
  function findTilt(ink, w, h) {
    const xs = [], ys = [], ws = [];
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { const v = ink[y * w + x]; if (v > 0.25) { xs.push(x / 2 - w / 4); ys.push(y / 2 - h / 4); ws.push(v); } }
    const n = xs.length;
    if (n < 50) return 0;
    const X = Float32Array.from(xs), Y = Float32Array.from(ys), Wt = Float32Array.from(ws), prof = new Float64Array(w + h + 8);
    let best = 0, bs = -1;
    for (let a = -30; a <= 30; a += 1) { const s = rowScore(X, Y, Wt, n, a, prof); if (s > bs) { bs = s; best = a; } }
    const a0 = best;
    for (let a = a0 - 1; a <= a0 + 1.0001; a += 0.2) { const s = rowScore(X, Y, Wt, n, a, prof); if (s > bs) { bs = s; best = a; } }
    return best;
  }

  // ---------- 2-3. the receipt and its text height ----------
  function findReceipt(g, ink, w, h) {
    const hi = percentile(g, 0.97), N = w * h;
    const A = new Uint8Array(N);                 // pixels in a long clean bright run along the row
    const R = Math.max(20, Math.round(0.1 * Math.min(w, h)));
    for (let y = 0; y < h; y++) {
      const o = y * w; let x = 0;
      while (x < w) {
        const i = o + x;
        if (!(ink[i] < 0.12 && g[i] > 0.55 * hi)) { x++; continue; }
        let e = x + 1;
        while (e < w && ink[o + e] < 0.12 && g[o + e] > 0.55 * hi) e++;
        if (e - x >= R) A.fill(1, o + x, o + e);
        x = e;
      }
    }
    // paper: the gaps, with the printed lines between them filled in
    const K = Math.max(5, Math.round(0.03 * h));
    const P = A.slice();
    for (let x = 0; x < w; x++) {
      let last = -1;
      for (let y = 0; y < h; y++) {
        if (!A[y * w + x]) continue;
        const gap = y - last - 1;
        if (last >= 0 && gap > 0 && gap < K) for (let t = last + 1; t < y; t++) P[t * w + x] = 1;
        last = y;
      }
    }
    // pieces of paper (runs joined across rows)
    const runs = [], parent = [];
    const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    let prevStart = 0;
    for (let y = 0; y < h; y++) {
      const o = y * w, rowStart = runs.length;
      let x = 0;
      while (x < w) {
        if (!P[o + x]) { x++; continue; }
        let e = x + 1; while (e < w && P[o + e]) e++;
        const id = runs.length; runs.push({ y, x0: x, x1: e - 1, id }); parent.push(id);
        for (let j = prevStart; j < rowStart; j++) {
          const q = runs[j];
          if (q.x0 <= e - 1 && x <= q.x1) { const ra = find(id), rb = find(q.id); if (ra !== rb) parent[ra] = rb; }
        }
        x = e;
      }
      prevStart = rowStart;
    }
    if (!runs.length) return null;
    const comps = new Map();
    for (const r of runs) {
      const root = find(r.id); r.root = root;
      let c = comps.get(root);
      if (!c) { c = { root, area: 0, text: 0, x0: r.x0, x1: r.x1, y0: r.y, y1: r.y }; comps.set(root, c); }
      c.area += r.x1 - r.x0 + 1;
      const o = r.y * w;
      for (let x = r.x0; x <= r.x1; x++) if (!A[o + x]) c.text++;
      if (r.x0 < c.x0) c.x0 = r.x0; if (r.x1 > c.x1) c.x1 = r.x1; if (r.y > c.y1) c.y1 = r.y;
    }
    const list = [...comps.values()];
    const best = list.reduce((a, b) => (b.text > a.text ? b : a));
    if (best.text < 50) return null;
    // pieces of the same receipt split by a logo or barcode: same column, close above or below
    const chosen = new Set([best.root]);
    let changed = true;
    while (changed) {
      changed = false;
      const cs = list.filter((c) => chosen.has(c.root));
      const cx0 = Math.min(...cs.map((c) => c.x0)), cx1 = Math.max(...cs.map((c) => c.x1) ) + 1;
      const cy0 = Math.min(...cs.map((c) => c.y0)), cy1 = Math.max(...cs.map((c) => c.y1)) + 1;
      for (const c of list) {
        if (chosen.has(c.root) || c.area < 0.001 * N) continue;
        const ov = Math.min(c.x1 + 1, cx1) - Math.max(c.x0, cx0);
        if (ov < 0.5 * Math.min(c.x1 + 1 - c.x0, cx1 - cx0)) continue;
        const gap = Math.max(c.y0 - cy1, cy0 - (c.y1 + 1), 0);
        if (gap > 0.12 * h) continue;
        chosen.add(c.root); changed = true;
      }
    }
    const M = new Uint8Array(N), xh = new Uint32Array(w), yh = new Uint32Array(h);
    let tn = 0;
    for (const r of runs) {
      if (!chosen.has(r.root)) continue;
      const o = r.y * w;
      M.fill(1, o + r.x0, o + r.x1 + 1);
      for (let x = r.x0; x <= r.x1; x++) if (!A[o + x]) { xh[x]++; yh[r.y]++; tn++; }
    }
    if (tn < 50) return null;
    const cut = (hist, p) => { let acc = 0; const want = p * tn; for (let i = 0; i < hist.length; i++) { acc += hist[i]; if (acc > want) return i; } return hist.length - 1; };
    let x0 = cut(xh, 0.003), x1 = cut(xh, 0.997) + 1;
    const y0 = cut(yh, 0.002), y1 = cut(yh, 0.998) + 1;
    // text height: the not-clean runs down each column between two clean gaps, inside the paper
    const lens = [];
    for (let x = x0; x < x1; x += 2) {
      let y = y0, start = -1;
      while (y < y1 && !A[y * w + x]) y++;          // must start after a gap
      for (; y < y1; y++) {
        const a = A[y * w + x];
        if (!a && start < 0) start = y;
        else if (a && start >= 0) {
          const L = y - start;
          let inside = true;
          for (let t = start; t < y; t++) if (!M[t * w + x]) { inside = false; break; }
          if (inside && L >= 2 && L <= 0.08 * h) lens.push(L);
          start = -1;
        }
      }
    }
    let band = null;
    if (lens.length >= 20) {
      const mx = Math.max(...lens) + 2, hist = new Float64Array(mx);
      for (const L of lens) hist[L] += Math.sqrt(L);
      for (let i = 0; i < 4 && i < mx; i++) hist[i] = 0;
      let bi = 0, bv = -1;
      for (let i = 0; i < mx; i++) {
        const r = Math.max(1, Math.floor(i / 10)); let s = 0;
        for (let j = Math.max(0, i - r); j <= Math.min(mx - 1, i + r); j++) s += hist[j];
        if (s > bv) { bv = s; bi = i; }
      }
      band = bi;
    }
    // a wide stretch beside the print with hardly any ink (fruit, a flyer, another receipt): leave it out
    {
      const bw = band || 14, col = new Float64Array(w);
      for (let y = y0; y < y1; y++) { const o = y * w; for (let x = x0; x < x1; x++) if (M[o + x] && ink[o + x] > 0.3) col[x]++; }
      const r = Math.max(1, Math.round(bw / 2)), sm = new Float64Array(w);
      let pk = x0;
      for (let x = x0; x < x1; x++) { let s = 0; for (let t = Math.max(x0, x - r); t <= Math.min(x1 - 1, x + r); t++) s += col[t]; sm[x] = s; if (s > sm[pk]) pk = x; }
      const thr = 0.08 * sm[pk], reach = Math.round(2 * bw);
      const dense = (from, to) => { for (let t = Math.max(x0, from); t <= Math.min(x1 - 1, to); t++) if (sm[t] >= thr) return true; return false; };
      let a = pk; while (a > x0 && dense(a - reach, a - 1)) a--;
      let b = pk; while (b < x1 - 1 && dense(b + 1, b + reach)) b++;
      if (a - x0 > 0.25 * (x1 - x0)) x0 = a;
      if (x1 - 1 - b > 0.25 * (x1 - x0)) x1 = b + 1;
    }
    return { x0, y0, x1, y1, band, M };
  }

  // ---------- 4. line slope, band by band down the receipt ----------
  function lineSlopes(ink, M, w, h, box, band) {
    const xc = (box.x0 + box.x1) / 2, T = new Float32Array(h);
    const win = Math.max(30, Math.floor(10 * band)), step = Math.max(10, Math.floor(4 * band));
    const centers = [], ts = [];
    const cand = []; for (let d = -10; d <= 10.001; d += 0.25) cand.push(Math.tan((d * Math.PI) / 180));
    const prof = new Float64Array(h * 2 + w + 8);
    const score = (xs, ys, ws, n, t) => {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < n; i++) { const v = ys[i] - t * xs[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      const len = Math.floor(hi - lo) + 2; prof.fill(0, 0, len);
      for (let i = 0; i < n; i++) prof[Math.floor(ys[i] - t * xs[i] - lo)] += ws[i];
      let s = 0; for (let i = 1; i < len; i++) { const d = prof[i] - prof[i - 1]; s += d * d; }
      return s;
    };
    const last = Math.max(box.y0 + (win >> 1), box.y1 - (win >> 1));
    for (let yc = box.y0 + (win >> 1); yc <= last; yc += step) {
      const a = Math.max(0, yc - (win >> 1)), b = Math.min(h, yc + (win >> 1));
      const xs = [], ys = [], ws = [];
      for (let y = a; y < b; y++) for (let x = box.x0; x < box.x1; x++) {
        const i = y * w + x;
        if (M[i] && ink[i] > 0.25) { xs.push(x - xc); ys.push(y); ws.push(ink[i]); }
      }
      if (xs.length < 200) continue;
      const X = Float32Array.from(xs), Y = Float32Array.from(ys), Wt = Float32Array.from(ws), n = X.length;
      let bt = 0, bs = -1;
      for (const t of cand) { const s = score(X, Y, Wt, n, t); if (s > bs) { bs = s; bt = t; } }
      const ang = Math.atan(bt);
      for (let d = -0.25; d <= 0.2501; d += 0.05) { const t = Math.tan(ang + (d * Math.PI) / 180), s = score(X, Y, Wt, n, t); if (s > bs) { bs = s; bt = t; } }
      centers.push(yc); ts.push(bt);
    }
    if (!ts.length) return { T, xc };
    const sm = ts.length >= 3 ? ts.map((t, i) => { const v = [ts[Math.max(0, i - 1)], t, ts[Math.min(ts.length - 1, i + 1)]].sort((p, q) => p - q); return v[1]; }) : ts;
    for (let y = 0; y < h; y++) {
      if (y <= centers[0]) T[y] = sm[0];
      else if (y >= centers[centers.length - 1]) T[y] = sm[sm.length - 1];
      else {
        let j = 1; while (centers[j] < y) j++;
        const f = (y - centers[j - 1]) / (centers[j] - centers[j - 1]);
        T[y] = sm[j - 1] + f * (sm[j] - sm[j - 1]);
      }
    }
    return { T, xc };
  }

  // ---------- 5. even out the light ----------
  function flatten(g, w, h, stroke) {
    const bg = boxFilter(maxFilter(g, w, h, stroke), w, h, stroke * 2);
    const f = new Float32Array(w * h);
    for (let i = 0; i < f.length; i++) { const v = (g[i] / Math.max(bg[i], 25)) * 255; f[i] = v > 255 ? 255 : v; }
    const lo = percentile(f, 0.01), hi = percentile(f, 0.7), span = Math.max(1, hi - lo);
    const out = new Uint8ClampedArray(w * h);
    for (let i = 0; i < f.length; i++) out[i] = ((f[i] - lo) * 255) / span;
    return out;
  }

  async function prepImage(file) {
    const img = await loadImage(file);
    const W = img.naturalWidth, H = img.naturalHeight;
    if (!W || !H) throw { code: 'image_rejected' };
    // 1. tilt, on a small copy
    const k1 = Math.min(1, 900 / Math.max(W, H)), w1 = Math.round(W * k1), h1 = Math.round(H * k1);
    const tilt = findTilt(inkMap(grayOf(w1, h1, (c) => c.drawImage(img, 0, 0, w1, h1)), w1, h1, 3), w1, h1);
    const a = (tilt * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    // 2-3. the receipt, in a level copy about 1600px long
    const k2 = Math.min(1, 1600 / Math.max(W, H));
    const Ww = Math.round(Math.abs(W * k2 * ca) + Math.abs(H * k2 * sa)), Hw = Math.round(Math.abs(W * k2 * sa) + Math.abs(H * k2 * ca));
    const gw = grayOf(Ww, Hw, (c) => { c.fillStyle = '#000'; c.fillRect(0, 0, Ww, Hw); c.translate(Ww / 2, Hw / 2); c.rotate(a); c.drawImage(img, (-W * k2) / 2, (-H * k2) / 2, W * k2, H * k2); });
    const ink = inkMap(gw, Ww, Hw, 3);
    const rec = findReceipt(gw, ink, Ww, Hw);
    let box = { x0: 0, y0: 0, x1: Ww, y1: Hw }, band = 14, T = new Float32Array(Hw), xc = Ww / 2;
    if (rec) {
      box = rec;
      if (rec.band) { band = rec.band; ({ T, xc } = lineSlopes(ink, rec.M, Ww, Hw, rec, band)); }
    }
    // 4-5. cut the receipt out of the full-size photo, level and straighten each row, scale the text
    const m = 2 * band;
    const bx0 = Math.max(0, box.x0 - m), by0 = Math.max(0, box.y0 - m), bx1 = Math.min(Ww, box.x1 + m), by1 = Math.min(Hw, box.y1 + m);
    let sig = Math.min(TARGET / band, 3 / k2);                    // output px per level-copy px
    if ((bx1 - bx0) * (by1 - by0) * sig * sig > MAX_PX) sig = Math.sqrt(MAX_PX / ((bx1 - bx0) * (by1 - by0)));
    const ow = Math.max(1, Math.round((bx1 - bx0) * sig)), oh = Math.max(1, Math.round((by1 - by0) * sig));
    // level-copy point -> photo point
    const toPhoto = (xw, yw) => { const u = (xw - Ww / 2) / k2, v = (yw - Hw / 2) / k2; return [u * ca + v * sa + W / 2, -u * sa + v * ca + H / 2]; };
    let maxT = 0; for (let y = by0; y < by1; y++) maxT = Math.max(maxT, Math.abs(T[y]));
    const dm = maxT * Math.max(xc - bx0, bx1 - xc) + 2;
    let rx0 = Infinity, ry0 = Infinity, rx1 = -Infinity, ry1 = -Infinity;
    for (const [px, py] of [[bx0, by0 - dm], [bx1, by0 - dm], [bx0, by1 + dm], [bx1, by1 + dm]]) {
      const [x, y] = toPhoto(px, py);
      rx0 = Math.min(rx0, x); ry0 = Math.min(ry0, y); rx1 = Math.max(rx1, x); ry1 = Math.max(ry1, y);
    }
    rx0 = Math.max(0, Math.floor(rx0) - 2); ry0 = Math.max(0, Math.floor(ry0) - 2); rx1 = Math.min(W, Math.ceil(rx1) + 2); ry1 = Math.min(H, Math.ceil(ry1) + 2);
    const q = Math.min(1, sig * k2 * 1.25);                       // keep the photo's detail, but no more than needed
    const rw = Math.max(1, Math.round((rx1 - rx0) * q)), rh = Math.max(1, Math.round((ry1 - ry0) * q));
    const src = grayOf(rw, rh, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, rw, rh); c.drawImage(img, rx0, ry0, rx1 - rx0, ry1 - ry0, 0, 0, rw, rh); });
    const out = new Float32Array(ow * oh);
    for (let v = 0; v < oh; v++) {
      const yw0 = by0 + v / sig, t = T[Math.min(Hw - 1, Math.max(0, Math.round(yw0)))];
      for (let u = 0; u < ow; u++) {
        const xw = bx0 + u / sig, yw = yw0 + t * (xw - xc);
        const uu = (xw - Ww / 2) / k2, vv = (yw - Hw / 2) / k2;
        const sx = (uu * ca + vv * sa + W / 2 - rx0) * q, sy = (-uu * sa + vv * ca + H / 2 - ry0) * q;
        const ix = Math.floor(sx), iy = Math.floor(sy);
        if (ix < 0 || iy < 0 || ix >= rw - 1 || iy >= rh - 1) { out[v * ow + u] = 255; continue; }
        const fx = sx - ix, fy = sy - iy, i = iy * rw + ix;
        out[v * ow + u] = (src[i] * (1 - fx) + src[i + 1] * fx) * (1 - fy) + (src[i + rw] * (1 - fx) + src[i + rw + 1] * fx) * fy;
      }
    }
    const flat = flatten(out, ow, oh, Math.max(2, Math.round(TARGET / 8)));
    const c = document.createElement('canvas'); c.width = ow; c.height = oh;
    const ctx = c.getContext('2d'), id = ctx.createImageData(ow, oh);
    for (let i = 0, j = 0; i < flat.length; i++, j += 4) { id.data[j] = id.data[j + 1] = id.data[j + 2] = flat[i]; id.data[j + 3] = 255; }
    ctx.putImageData(id, 0, 0);
    return { canvas: c, info: { tilt, band, found: !!rec, w: ow, h: oh } };
  }

  // ---------- reading the text ----------
  const letters = (s) => (s.match(/[A-Za-z]/g) || []).length;
  const STORE_HINTS = [
    ['Harris Teeter', ['harristeeter', 'yourneighborhoodmarket', 'vicsavings', 'viccustomer']],
    ['Costco', ['costco', 'costcowholesale', 'wholesale']],
    ['Sprouts', ['sprouts', 'sproutsfarmersmarket', 'farmersmarket']],
    ['Lotte Mart', ['lotte', 'lottemart', 'lotteplaza']],
    ["MOM's Organic Market", ['momsorganicmarket', 'organicmarket', 'momsorganic']],
    ['Food Lion', ['foodlion']],
    ['Giant', ['giantfood']],
    ['Safeway', ['safeway']],
    ['Whole Foods', ['wholefoods', 'wholefoodsmarket']],
    ["Trader Joe's", ['traderjoes', 'traderjoe']],
    ['Walmart', ['walmart']],
    ['Target', ['target']],
    ['Aldi', ['aldi']],
    ['Wegmans', ['wegmans']],
    ['H Mart', ['hmart']],
    ['Patel Brothers', ['patelbrothers', 'patelbros']],
    ['CVS', ['cvspharmacy', 'cvs']],
    ['Walgreens', ['walgreens']],
    ['Kroger', ['kroger']],
    ['Lidl', ['lidl']],
    ['Publix', ['publix']],
    ['Shoppers', ['shoppersfood']],
    ['Home Depot', ['homedepot']],
    ["Lowe's", ['lowes']],
    ['Amazon', ['amazon', 'amazonfresh']],
    ['Dollar Tree', ['dollartree']],
    ["Sam's Club", ['samsclub']],
    ["BJ's", ['bjswholesale']],
  ];
  const ABBR = { ORG: 'Organic', ORGANC: 'Organic', ORNG: 'Orange', SWT: 'Sweet', GRD: 'Grade', WHT: 'White', LG: 'Large', BNLS: 'Boneless', SKNLS: 'Skinless', CHKN: 'Chicken', CHK: 'Chicken', BRST: 'Breast', PRTN: 'Portion', NPR: '', VP: '', FL: '', BLK: 'Black', GRN: 'Green', YLW: 'Yellow', BNNA: 'Banana', BNNAS: 'Bananas', TOM: 'Tomato', POT: 'Potato', CRM: 'Cream', CHS: 'Cheese', MLK: 'Milk', WHL: 'Whole', VEG: 'Vegetable', FRZ: 'Frozen', PK: 'Pack', CT: 'Count', OZ: 'oz', LB: 'lb', CUCS: 'Cucumbers', SDLS: 'Seedless', CHOC: 'Chocolate', CNDY: 'Candy', THGH: 'Thigh', THGHS: 'Thighs', GRK: 'Greek', YGRT: 'Yogurt' };
  const MONTHS3 = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  // Speckles beside the receipt come back as words too: keep the words inside the column the
  // confident words span, and drop slivers and near-zero-confidence scraps.
  function cleanWords(lines) {
    const all = lines.flat();
    const alnum = (t) => (t.match(/[A-Za-z0-9]/g) || []).length;
    const anchors = all.filter((w) => w.c >= 80 && alnum(w.t) >= 2);
    if (anchors.length < 8) return lines.map((ws) => ws.map((w) => w.t).join(' '));
    const q = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))]; };
    const hMed = q(anchors.map((w) => w.y1 - w.y0), 0.5);
    const lo = q(anchors.map((w) => w.x0), 0.02) - 1.5 * hMed, hi = q(anchors.map((w) => w.x1), 0.98) + 1.5 * hMed;
    return lines.map((ws) => ws.filter((w) => {
      const cx = (w.x0 + w.x1) / 2, h = w.y1 - w.y0;
      if (cx < lo || cx > hi || h < hMed * 0.4) return false;
      if (h > hMed * 2.2 && w.c < 60) return false;
      return w.c >= 20 || /\d[.,]\d{2}/.test(w.t);
    }).map((w) => w.t).join(' '));
  }
  const normLine = (l) => l.replace(/[“”„«»]/g, '"').replace(/[‘’`´]/g, "'").replace(/[—–−]/g, '-').replace(/[|¦]/g, ' ').replace(/\s+/g, ' ').trim();

  // money amounts on a line, left to right: "12.34", "$12.34", "S12.34", "3.00-A", "-4.00"
  function amounts(line) {
    const out = [], re = /(-\s?)?(\$\s?|\bS(?=\d))?(\d{1,4})\s?[.,]\s?(\d{2})(?!\d)(\s?-(?!\d))?/g;
    let m;
    while ((m = re.exec(line))) {
      const s = m.index, e = s + m[0].length, before = line[s - 1] || ' ', after = line.slice(e);
      if (/[\d.,]/.test(before) || /^[.,/]\d/.test(after) || /^\s?(lb|1b|ib|kg|oz|%|\/\s?(lb|1b|ib|kg))/i.test(after)) { re.lastIndex = s + 1; continue; }
      out.push({ v: (m[1] || m[5] ? -1 : 1) * Number(`${m[3]}.${m[4]}`), s, e, trail: !!m[5] });
    }
    return out;
  }
  // OCR slips in the price at the end of an item line: "B.O3TF" -> "8.03TF", "7:61" -> "7.61",
  // "299TF" -> "2.99TF" (the point didn't print through)
  const FLAGS = '(?:T\\s?[1I]?\\s?F|TIF|TF|TT|B|A|E|N|NP|X)';
  const END_PRICE = new RegExp(`(^|\\s)(\\$?)([\\dOBSIlZ]{1,4})\\s?[.,:]\\s?([\\dOBSIlZ]{2})(?=\\s*(?:-|${FLAGS})?\\b\\s*\\S{0,3}\\s*$)`, 'i');
  const NO_POINT = new RegExp(`(^|\\s)(\\$?)(\\d{1,2})(\\d{2})(?=\\s?${FLAGS}\\b\\s*\\S{0,3}\\s*$)`, 'i');
  const DIGIT = { O: '0', o: '0', B: '8', S: '5', I: '1', l: '1', Z: '2' };
  function fixDigits(line) {
    if (letters(line) < 3) return line;
    let m = line.match(END_PRICE);
    if (m && /\d/.test(m[3] + m[4]) && /[^\d]/.test(m[3] + m[4] + line.slice(m.index).replace(/^\s*\$?[\dOBSIlZ]{1,4}\s?([.,:])\s?.*$/, '$1').replace('.', ''))) {
      const fix = (s) => s.replace(/[OoBSIlZ]/g, (c) => DIGIT[c]);
      return line.slice(0, m.index) + `${m[1]}${m[2]}${fix(m[3])}.${fix(m[4])}` + line.slice(m.index + m[0].length);
    }
    m = line.match(NO_POINT);
    if (m && letters(line.slice(0, m.index)) >= 3) return line.slice(0, m.index) + `${m[1]}${m[2]}${m[3]}.${m[4]}` + line.slice(m.index + m[0].length);
    return line;
  }
  // the line's price: the right-most amount, with at most a few flag letters after it
  function lineAmount(line0) {
    const line = fixDigits(line0);
    const all = amounts(line);
    for (let i = all.length - 1; i >= 0; i--) {
      const a = all[i], tail = line.slice(a.e).trim();
      if (tail.length <= 16 && !/\d{3,}/.test(tail)) return { v: a.v, name: line.slice(0, a.s).trim(), tail, trail: a.trail };
    }
    let m = line.match(/\$\s?(\d{1,3}) (\d{2})(?!\d)\s*(\S{0,6})\s*$/); // "$2 99": the point didn't come through
    if (m) return { v: Number(`${m[1]}.${m[2]}`), name: line.slice(0, m.index).trim(), tail: m[3] };
    // "8.9 TF": a price that lost its last digit, still followed by the item's tax flags
    m = line.match(/(^|\s)\$?(\d{1,3})[.,](\d)\s*(T\s?[1I]?\s?F|TIF|TF|B|A|E|F|N)\b\s*\S{0,3}\s*$/i);
    if (m && letters(line.slice(0, m.index)) >= 3) return { v: Number(`${m[2]}.${m[3]}0`), name: line.slice(0, m.index).trim(), tail: m[4], rough: true };
    return null;
  }

  const RX = {
    weight: /\b(lb|1b|ib|kg)s?\s*[@©€]\s*\$?\s*\d|[@©€]\s*\$?\s*\d+\s?[.,]\s?\d{2}\s*\/\s*(lb|1b|ib|kg)\b|\d[.,]\d+\s*(lb|1b|ib|kg)\b.*\/\s*(lb|1b|ib|kg)\b|^\W*\d+\s?[.,]\s?\d+\s*\)?\s*(\([^)]*\)?\s*)?(lb|1b|ib|kg)\b/i,
    qty: /^\W{0,3}\d{1,3}\s*[@©€]\s*\$?\s*\d{1,4}[.,]\s?\d{2}/,
    youPay: /pr[il1]ce\s*you\b|\byou\s*pa[yv]\b|r[il1]ce\s*you\s*pa|^\W*(\S\s)?pr[il1]ce\b/i,
    tax: /\bta[xk]\b|\bt[ae][xk]\s*\d|\bhst\b|\bgst\b|\bvat\b/i,
    taxSkip: /taxable|exempt|non\s*-?\s*tax|pre\s*-?\s*tax|tax\s*report|tax\s*id|tax\s*inv/i,
    totalTax: /t[o0]ta[l1]\s*ta[xk]/i,
    sub: /sub\s*-?\s*t[o0]t|\bnet\s*sales\b|merchandise\s*total/i,
    total: /\bt[o0]ta[l1]s?\b|\bbal[a@]nce\b|amount\s*due|\bdue\b|\btot\b/i,
    notTotal: /sav|coupon|discount|number|\bitems?\b|\bsold\b|point|reward|\bsub|count|annual|\bbag\b/i,
    pay: /\bvi[s5][a-z]{0,2}\b|master\s*card|\bmc\b|\bamex\b|american\s*express|discover|\bdebit\b|\bcredit\b|\bcash\b|\bebt\b|\bcharge\b|tender|\bamount\b|wallet|\bpaid\b|payment/i,
    change: /\bchange\b|\bchg\b|cash\s*back/i,
    info: /sav(e|ing)|coupons?\b|discounts?\b|points?\b|\bauth|approv|\bref\b|ref\s*#|\baid\b|\btc\b|\brrn\b|\bmid\b|\btid\b|terminal|sequence|invoice|account|items?\s*sold|number\s*of|item\s*count|survey|thank|www|\.com|customer|manager|store\s*#|phone|cashier|receipt\s*#|member|\bvic\b|fuel|redeem|expir|entry\s*method|\bmode\b|\btvr\b|\biad\b|\btsi\b|\barc\b|balance\s*:|\bchange\b|you\s*saved/i,
    extra: /\bbag\b|bottle|deposit|donation|\bcrv\b|\btip\b|gratuity|delivery|service\s*(fee|charge)/i,
    coupon: /^\W*(sc|cpn|coupon|disc(ount)?)\b/i,
  };

  function cleanName(raw) {
    let s = ` ${raw} `
      .replace(/code\s*:?\s*\d+/ig, ' ')
      .replace(/\d+\s?[.,]\s?\d+\s*(\([^)]*\))?\s*(lb|1b|ib|kg)s?\b.*$/i, ' ')
      .replace(/[|_~^`"{}<>[\]\\©®°«»§¥€£=]/g, ' ')
      .replace(/\s\/\s?\d+/g, ' ')
      .replace(/\b\d{4,}\b/g, ' ')
      .replace(/\s+/g, ' ').trim();
    s = s.replace(/^((WT|SC|MR|PC|NP|TF|[A-Z]?\d{1,3}|[A-Z]\d{3,}|\S|\*+|#+|-+|\.+)\s+)+(?=\S{2})/i, '').replace(/(\s+(PC|NP|TF|T|F|N|B|A|E|X|W|WM|EA|\*+|-+|\.+))+$/i, '');
    let ws = s.split(' ').filter(Boolean);
    // receipts print in capitals: lower-case scraps at either end are speckles read as words
    const caps = ws.filter((w) => /[A-Z]/.test(w) && !/[a-z]/.test(w)).length;
    if (caps >= 2 && caps >= ws.length * 0.6) {
      while (ws.length && /[a-z]/.test(ws[0])) ws = ws.slice(1);
      while (ws.length && /[a-z]/.test(ws[ws.length - 1])) ws = ws.slice(0, -1);
    }
    ws = ws.map((w) => { const k = w.replace(/[^A-Za-z]/g, '').toUpperCase(); return k in ABBR && w.length <= 7 ? ABBR[k] : w; }).filter(Boolean);
    s = ws.join(' ').replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9)%]+$/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    return s ? s[0].toUpperCase() + s.slice(1) : '';
  }

  // smallest edit distance between pat and any stretch of txt (Sellers' algorithm)
  function fuzzyFind(pat, txt) {
    const m = pat.length; let prev = new Array(m + 1), cur = new Array(m + 1), best = m, at = -1;
    for (let i = 0; i <= m; i++) prev[i] = i;
    for (let j = 1; j <= txt.length; j++) {
      cur[0] = 0;
      for (let i = 1; i <= m; i++) cur[i] = Math.min(prev[i] + 1, cur[i - 1] + 1, prev[i - 1] + (pat[i - 1] === txt[j - 1] ? 0 : 1));
      if (cur[m] < best) { best = cur[m]; at = j; }
      [prev, cur] = [cur, prev];
    }
    return { d: best, at };
  }
  function findStore(lines) {
    const flat = lines.join(' ').toLowerCase().replace(/[^a-z]/g, '');
    let best = null;
    for (const [store, hints] of STORE_HINTS) {
      for (const h of hints) {
        let d = 0, at = flat.indexOf(h);
        if (at < 0) {
          if (h.length < 7) continue;
          ({ d, at } = fuzzyFind(h, flat));
          if (d > Math.floor((h.length - 3) / 4)) continue;
        }
        const score = d / h.length + (at / Math.max(1, flat.length)) * 0.05;
        if (!best || score < best.score) best = { store, score };
      }
    }
    if (best) return best.store;
    // no known store: the first line near the top that reads like a name
    for (const l of lines.slice(0, 6)) {
      const words = l.split(' ').filter((w) => /^[A-Za-z'&]{2,}$/.test(w));
      if (words.length && words.join('').length >= 4 && words.every((w) => /[aeiouyAEIOUY]/.test(w)) && words.length >= l.split(' ').length * 0.7
        && !/\d{3}.*\d{4}|street|\bst\b|\brd\b|\bdr\b|ave|suite|hours|welcome|receipt|cashier/i.test(l)) return cleanName(l).replace(/\b\w/g, (c) => c.toUpperCase());
    }
    return '';
  }

  function findDate(text, today) {
    const t = text.toUpperCase().replace(/[\dOIL|]{1,2}[/\-.][\dOIL|]{1,2}[/\-.][\dOIL|]{2,4}/g, (m) => m.replace(/O/g, '0').replace(/[IL|]/g, '1'));
    const now = today ? new Date(today + 'T12:00:00') : new Date();
    const max = new Date(now.getTime() + 36 * 3600e3), min = new Date(now.getTime() - 3 * 365 * 86400e3);
    const found = new Map();
    const add = (y, mo, d, at) => {
      const ls = t.lastIndexOf('\n', at) + 1, le = t.indexOf('\n', at), onDate = /DATE/.test(t.slice(ls, le < 0 ? undefined : le));
      if (y < 100) y += 2000;
      if (mo < 1 || mo > 12 || d < 1 || d > 31) return;
      const dt = new Date(y, mo - 1, d, 12);
      if (dt.getMonth() !== mo - 1 || dt > max || dt < min) return;
      const k = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const o = found.get(k) || { k, n: 0, at };
      o.n += onDate ? 1.5 : 1; found.set(k, o);
    };
    let m;
    const us = /\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})(?!\d)/g;
    while ((m = us.exec(t))) add(+m[3], +m[1], +m[2], m.index);
    const iso = /\b(20\d{2})[/\-.](\d{1,2})[/\-.](\d{1,2})(?!\d)/g;
    while ((m = iso.exec(t))) add(+m[1], +m[2], +m[3], m.index);
    const mon = MONTHS3.join('|');
    const mdy = new RegExp(`\\b(${mon})[A-Z]*\\.?\\s*(\\d{1,2}),?\\s*(20\\d{2})\\b`, 'g');
    while ((m = mdy.exec(t))) add(+m[3], MONTHS3.indexOf(m[1]) + 1, +m[2], m.index);
    const dmy = new RegExp(`\\b(\\d{1,2})\\s*(${mon})[A-Z]*\\.?,?\\s*(20\\d{2})\\b`, 'g');
    while ((m = dmy.exec(t))) add(+m[3], MONTHS3.indexOf(m[2]) + 1, +m[1], m.index);
    const all = [...found.values()].sort((a, b) => b.n - a.n || a.at - b.at);
    return all.length ? all[0].k : null;
  }

  // A return deadline printed on the receipt: "RETURN BY 01/15/2027", or "returns within 90 days".
  function findReturn(lines) {
    const t = lines.join('\n').toUpperCase().replace(/[\dOIL|]{1,2}[/\-.][\dOIL|]{1,2}[/\-.][\dOIL|]{2,4}/g, (m) => m.replace(/O/g, '0').replace(/[IL|]/g, '1'));
    const pad = (n) => String(n).padStart(2, '0');
    let m = t.match(/RETURN[A-Z]*\s*(?:BY|BEFORE|UNTIL|THROUGH|DATE|DEADLINE|ELIGIBLE (?:THROUGH|UNTIL|BY))\s*[:#.\-]?\s*(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})(?!\d)/);
    if (m) {
      let y = +m[3]; if (y < 100) y += 2000;
      const mo = +m[1], d = +m[2], dt = new Date(y, mo - 1, d, 12);
      if (mo >= 1 && mo <= 12 && dt.getMonth() === mo - 1) return { returnBy: `${y}-${pad(mo)}-${pad(d)}` };
    }
    m = t.match(/(?:RETURN|REFUND|EXCHANGE)[\s\S]{0,80}?WITHIN\s+(\d{1,3})\s*DAYS/) || t.match(/WITHIN\s+(\d{1,3})\s*DAYS[^\n]{0,60}?(?:RETURN|REFUND|EXCHANGE)/) || t.match(/\b(\d{1,3})[\- ]DAY\s+(?:RETURN|REFUND|MONEY[\- ]BACK|EXCHANGE)/);
    if (m) { const n = +m[1]; if (n >= 7 && n <= 365) return { returnDays: n }; }
    return {};
  }

  // opts.lines: Tesseract's words, [[{t, c, x0, y0, x1, y1}, ...], ...] one list per line
  function parseReceipt(text, opts = {}) {
    const raw = opts.lines && opts.lines.length ? cleanWords(opts.lines) : String(text || '').split('\n');
    const lines = raw.map(normLine).filter((l) => /[A-Za-z0-9]/.test(l));
    const items = [], totals = [], taxes = [], subs = [];
    let lastName = null, pendingWeight = null, lastItemAt = -9, taxUnread = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const amt = lineAmount(line);
      if (RX.weight.test(line)) {
        const wm = line.match(/(\d+)\s?[.,]\s?(\d+)/);
        const w = wm ? Number(`${wm[1]}.${wm[2]}`) : null;
        // the weight prints just above a "WT" item (Harris Teeter) or just under its item (Sprouts)
        if (/^\W*WT\b/i.test(lines[i + 1] || '')) pendingWeight = w;
        else if (lastItemAt === i - 1 && items.length && !items[items.length - 1].weight) items[items.length - 1].weight = w;
        continue;
      }
      if (RX.qty.test(line)) continue;
      if (RX.youPay.test(line)) { const it = [...items].reverse().find((x) => x.price > 0); if (amt && amt.v > 0 && it) it.price = amt.v; continue; }
      if ((RX.tax.test(line) && !RX.taxSkip.test(line)) || (amt && /\bTT\s*$/.test(line) && amounts(line).length >= 2)) { if (amt && !amt.rough) taxes.push({ v: Math.abs(amt.v), i, all: RX.totalTax.test(line) }); else taxUnread = true; continue; }
      if (RX.sub.test(line)) { if (amt && !amt.rough) subs.push({ v: Math.abs(amt.v), i }); continue; }
      if (!RX.extra.test(line)) {
        if (RX.total.test(line) && !RX.notTotal.test(line)) { if (amt && amt.v && !amt.rough) totals.push({ v: Math.abs(amt.v), i, strong: true }); continue; }
        if (RX.change.test(line)) continue;
        if (RX.pay.test(line)) { if (amt && amt.v && !amt.rough) totals.push({ v: Math.abs(amt.v), i, strong: false }); continue; }
        if (RX.info.test(line) && !(amt && amt.v < 0 && /coupon|discount/i.test(line) && !/sav|total/i.test(line))) continue;
      }
      if (!amt) { if (letters(line) >= 3 && !/code\s*:/i.test(line)) lastName = { t: line, i }; continue; }
      // a discount: a negative amount, or a store-coupon line ("SC 1309 HT BNLS THIGHS 3.88-B")
      if (amt.v < 0 || RX.coupon.test(line)) {
        if (!items.length) continue;
        const code = (line.match(/\b\d{4,}\b/g) || []).pop(), nm = cleanName(amt.name);
        let it = code && [...items].reverse().find((x) => x.code === code);
        if (!it) {
          const prev = items[items.length - 1], words = (s) => s.toLowerCase().split(/\s+/).filter((w) => w.length >= 4);
          // "0.58-B" (minus after) takes money off the item above; "-4.00" with a name of its own is for the whole order
          if (RX.coupon.test(line) || amt.trail || letters(nm) < 3 || words(nm).some((w) => words(prev.item).includes(w))) it = prev;
        }
        if (it && Math.abs(amt.v) <= it.price + 0.005) it.price = r2(it.price - Math.abs(amt.v));
        else items.push({ item: nm || 'Discount', price: -Math.abs(amt.v), weight: null, i });   // an order-wide discount
        continue;
      }
      let name = cleanName(amt.name);
      if (letters(name) < 2 && lastName && i - lastName.i <= 2) name = cleanName(lastName.t);
      lastName = null;
      if (letters(name) < 2) {
        // a bare amount is only an item when the item's tax flags follow it ("$2.99 T1F")
        if (!/^(T\s?[1I]?\s?F|TIF|TF|T|F|B|8|A|E|N|NP|X)\b/i.test(amt.tail || '')) continue;
        name = '';
      }
      items.push({ item: name, price: amt.v, weight: pendingWeight, i, code: (amt.name.match(/\b\d{4,}\b/) || [])[0] });
      pendingWeight = null; lastItemAt = i;
    }

    // the total: the amount the total and payment lines agree on
    const votes = new Map();
    for (const t of totals) {
      if (t.v > 20000) continue;
      const k = t.v.toFixed(2), o = votes.get(k) || { v: t.v, n: 0, strong: 0 };
      o.n += t.strong ? 1.5 : 1; o.strong += t.strong ? 1 : 0; votes.set(k, o);
    }
    let total = votes.size ? [...votes.values()].sort((a, b) => b.n - a.n || b.strong - a.strong || b.v - a.v)[0].v : null;

    // tax: a "total tax" line, else the separate tax lines (a repeated value counts once)
    let tax = 0;
    const allTax = taxes.filter((t) => t.all);
    if (allTax.length) tax = allTax[allTax.length - 1].v;
    else { const seen = new Set(); for (const t of taxes) { const k = t.v.toFixed(2); if (!seen.has(k)) { seen.add(k); tax = r2(tax + t.v); } } }
    const sub = subs.length ? subs[subs.length - 1].v : null;
    if (total != null && sub != null) {
      const d = r2(total - sub);
      if (d >= 0 && d <= sub * 0.2 + 0.01 && Math.abs(d - tax) > 0.01 && (!taxes.length || taxes.some((t) => Math.abs(t.v - d) < 0.01))) tax = d;
    }
    if (total == null && sub != null) total = r2(sub + tax);
    if (total != null && tax > total * 0.25) tax = 0;          // not a tax that could be right
    const sumOf = (a) => r2(a.reduce((s, x) => s + x.price, 0));

    // the items end where the receipt's total is printed; pick the end that makes them add up
    let list = items;
    let target = total != null ? r2(total - tax) : sub;
    const ends = totals.filter((t) => total != null && Math.abs(t.v - total) < 0.005).map((t) => t.i);
    if (ends.length) {
      let best = null;
      for (const e of ends) {
        const before = items.filter((x) => x.i < e);
        if (!before.length) continue;
        const off = Math.abs(sumOf(before) - target);
        if (!best || off < best.off - 0.005 || (Math.abs(off - best.off) < 0.005 && e > best.e)) best = { e, off, before };
      }
      if (best) list = best.before;
    }
    // one stray line that is exactly the difference (a misread summary line): drop it
    if (target != null && Math.abs(sumOf(list) - target) > 0.01) {
      const diff = r2(sumOf(list) - target);
      const k = list.findIndex((x) => Math.abs(x.price - diff) < 0.005);
      if (k >= 0) list = list.filter((_, j) => j !== k);
    }
    // a tax line that didn't read: whatever the total leaves after the items, when that's a plausible tax
    if (taxUnread && !taxes.length && total != null && list.length) {
      const d = r2(total - sumOf(list));
      if (d > 0 && d <= total * 0.12) { tax = d; target = r2(total - tax); }
    }
    // nothing itemised but a total: one line for the whole receipt, so the total still comes through
    if (!list.length && total != null && total - tax > 0) list = [{ item: 'Purchase', price: r2(total - tax), weight: null }];

    // combine repeats into one line with ×N
    const merged = new Map();
    for (const it of list) {
      const name = it.item || 'Item', k = name.toLowerCase(), m = merged.get(k);
      if (m && it.item) { m.n++; m.price = r2(m.price + it.price); m.weight = m.weight || it.weight ? r2((m.weight || 0) + (it.weight || 0)) : null; }
      else merged.set(m ? k + merged.size : k, { item: name, price: r2(it.price), weight: it.weight, n: 1 });
    }
    const out = [...merged.values()].map((m) => ({
      item: m.weight ? `${m.item} (${m.weight} lb)` : m.n > 1 ? `${m.item} ×${m.n}` : m.item,
      price: m.price,
    }));
    return { store: findStore(lines), date: findDate(lines.join('\n'), opts.today), items: out, tax: r2(tax), total, ...findReturn(lines) };
  }

  // Tesseract's result -> [[{t, c, x0, y0, x1, y1}]] one list of words per line
  function wordLines(data) {
    const out = [];
    for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
      const ws = (l.words || []).filter((w) => w.text && w.text.trim()).map((w) => ({ t: w.text, c: w.confidence, x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 }));
      if (ws.length) out.push(ws);
    }
    return out;
  }

  // the old, simple preparation: grey, contrast stretched, long side ~2000px (if the new one fails)
  async function simplePrep(file) {
    const img = await loadImage(file);
    const scale = Math.min(2, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height), px = d.data, g = new Float32Array(px.length / 4);
    for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114;
    const lo = percentile(g, 0.02), hi = percentile(g, 0.98), span = Math.max(1, hi - lo);
    for (let i = 0, j = 0; j < g.length; i += 4, j++) px[i] = px[i + 1] = px[i + 2] = ((g[j] - lo) * 255) / span;
    ctx.putImageData(d, 0, 0);
    return { canvas: c, info: { simple: true, w: c.width, h: c.height } };
  }
  async function read(file) {
    if (typeof file === 'string') file = await fetch(file).then((r) => r.blob());
    const t0 = performance.now();
    const prepare = async () => {
      try { return await prepImage(file); } catch (e) {
        if (e && e.code === 'image_rejected') throw e;
        return simplePrep(file).catch(() => { throw { code: 'image_rejected' }; });
      }
    };
    const [worker, prep] = await Promise.all([getWorker(), prepare()]);
    const t1 = performance.now();
    const { data } = await worker.recognize(prep.canvas);
    const t2 = performance.now();
    return { data, prep, ms: { prep: Math.round(t1 - t0), ocr: Math.round(t2 - t1) } };
  }
  async function scan(file, onProgress) {
    ocrProgress = onProgress || null;
    try {
      const { data, prep } = await read(file);
      prep.canvas.width = prep.canvas.height = 0;
      return parseReceipt(data.text || '', { lines: wordLines(data) });
    } finally { ocrProgress = null; }
  }
  // for testing: everything the scanner saw
  async function debugScan(file, opts = {}) {
    const { data, prep, ms } = await read(file);
    const lines = wordLines(data);
    const img = opts.image ? prep.canvas.toDataURL('image/jpeg', 0.85) : null;
    return { text: data.text || '', lines, parsed: parseReceipt(data.text || '', { lines, today: opts.today }), ...prep.info, tilt: prep.info.tilt || 0, band: prep.info.band || 0, prepMs: ms.prep, ocrMs: ms.ocr, conf: data.confidence, img };
  }
  return { scan, parseReceipt, debugScan, cleanWords };
})();
