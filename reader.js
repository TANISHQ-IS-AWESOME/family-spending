// Tilly's receipt reader. Runs in a background worker, on the device: photos never leave it.
//
//   1. a quick look at the whole photo finds every line of text (a small neural network, find.bin);
//   2. lines stacked on top of each other make a receipt, so one photo can hold several;
//   3. each receipt is turned level and enlarged until its print is a set height, then looked at again;
//   4. boxes that caught two rows are split at the blank gap between them;
//   5. every line is read by a second network (read.bin).
//
// The networks run on reader-*.wasm, built from engine/reader.c. scan.js turns the words into a receipt.
(() => {
  const PRINT = 40;            // height of a printed line in the close-up (px), and
  const TALL = 1.35;           // how much taller its box is, margins included
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const median = (v) => { const s = Float64Array.from(v).sort(); return s.length ? s[s.length >> 1] : 0; };
  // the middle value when each one counts for its weight
  function weighted(vals, ws) {
    const o = vals.map((v, i) => i).sort((a, b) => vals[a] - vals[b]); let tot = 0, acc = 0;
    for (const w of ws) tot += w;
    for (const i of o) { acc += ws[i]; if (acc >= tot / 2) return vals[i]; }
    return 0;
  }

  // ---------- the engine ----------
  let E = null;
  // wasm: bytes of the engine; files: bytes of find.bin and read.bin
  async function open(wasm, files) {
    const { instance } = await WebAssembly.instantiate(wasm, {}), e = instance.exports, ids = [];
    let chars = '';
    for (const f of files) {
      const p = e.room(f.length); new Uint8Array(e.memory.buffer).set(f, p);
      const id = e.load(p); if (id < 0) throw new Error('bad network file'); ids.push(id);
      const h = new DataView(f.buffer, f.byteOffset, 24), n = h.getInt32(20, true); if (n) chars = new TextDecoder().decode(f.subarray(f.length - n));
    }
    E = { e, find: ids[0], read: ids[1], chars: [''].concat([...chars]) };
  }
  // gray picture in, the network's output (a view into its memory: use it before the next call)
  function net(id, img, w, h) {
    const e = E.e, p = e.plan(id, h, w), F = new Float32Array(e.memory.buffer, p, w * h);
    for (let i = 0; i < F.length; i++) F[i] = img[i];
    const q = e.run(id); return new Float32Array(e.memory.buffer, q, e.size(id, 0) * e.size(id, 1) * e.size(id, 2));
  }

  // ---------- pictures: gray, one byte a pixel ----------
  // shrink or enlarge; shrinking averages every source pixel
  function resize(g, w, h, W, H) {
    if (w === W && h === H) return g;
    const axis = (n, N) => {   // for each output pixel: first source pixel, and the weights
      const k = n / N, out = [];
      for (let i = 0; i < N; i++) {
        if (k <= 1) { const c = (i + 0.5) * k - 0.5, a = clamp(Math.floor(c), 0, n - 1), b = Math.min(n - 1, a + 1), f = clamp(c - a, 0, 1); out.push([a, b > a ? [1 - f, f] : [1]]); continue; }
        const s = i * k, t = (i + 1) * k, a = Math.floor(s), z = Math.min(n, Math.ceil(t - 1e-6)), ws = [];
        for (let j = a; j < z; j++) ws.push((Math.min(t, j + 1) - Math.max(s, j)) / k);
        out.push([a, ws]);
      }
      return out;
    };
    const ax = axis(w, W), ay = axis(h, H), out = new Uint8Array(W * H), rows = new Map();
    const xa = new Int32Array(W), xn = new Int32Array(W), xw = []; ax.forEach(([a, ws], i) => { xa[i] = a; xn[i] = ws.length; xw.push(...ws); });
    const XW = Float32Array.from(xw);
    const row = (y) => {
      let r = rows.get(y); if (r) return r;
      r = new Float32Array(W); const o = y * w;
      for (let x = 0, q = 0; x < W; x++) { let s = 0; for (let j = 0, i = o + xa[x]; j < xn[x]; j++) s += g[i + j] * XW[q++]; r[x] = s; }
      rows.set(y, r); return r;
    };
    const acc = new Float32Array(W);
    for (let y = 0; y < H; y++) {
      const [a, ws] = ay[y]; acc.fill(0.5);
      for (let j = 0; j < ws.length; j++) { const r = row(a + j), k = ws[j]; for (let x = 0; x < W; x++) acc[x] += r[x] * k; }
      const o = y * W; for (let x = 0; x < W; x++) out[o + x] = acc[x];
      for (const k of rows.keys()) if (k < a) rows.delete(k);
    }
    return out;
  }
  // out(x, y) = g(m0 x + m1 y + m2, m3 x + m4 y + m5), edges repeated
  function warp(g, w, h, m, W, H) {
    const out = new Uint8Array(W * H), [a, b, c, d, e, f] = m, wx = w - 1.001, hy = h - 1.001;
    for (let y = 0, o = 0; y < H; y++) {
      let sx = b * y + c, sy = e * y + f;
      for (let x = 0; x < W; x++, o++, sx += a, sy += d) {
        const px = sx < 0 ? 0 : sx > wx ? wx : sx, py = sy < 0 ? 0 : sy > hy ? hy : sy, ix = px | 0, iy = py | 0, fx = px - ix, fy = py - iy, i = iy * w + ix;
        const t = g[i] + (g[i + 1] - g[i]) * fx, u = g[i + w] + (g[i + w + 1] - g[i + w]) * fx;
        out[o] = t + (u - t) * fy + 0.5;
      }
    }
    return out;
  }

  const FAINT = 78;      // print this faint (of 255) gets developed before it's read

  // ---------- 1. where the text is ----------
  // the network's map of "text here" -> boxes {x0, x1, y, h, s}: s is the slope, y the middle of the box
  function boxesOf(P, W, H, kx, ky) {
    const THR = 0.25, runs = [], par = [], root = (i) => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
    let prev = 0;
    for (let y = 0; y < H; y++) {
      const o = y * W, start = runs.length; let j = prev;
      for (let x = 0; x < W;) {
        if (P[o + x] <= THR) { x++; continue; }
        let z = x + 1, s = P[o + x]; while (z < W && P[o + z] > THR) s += P[o + z++];
        const id = runs.length; runs.push({ y, a: x, b: z, s }); par.push(id);
        while (j < start && runs[j].b < x) j++;
        for (let k = j; k < start && runs[k].a <= z; k++) { const p = root(id), q = root(k); if (p !== q) par[p] = q; }
        x = z;
      }
      prev = start;
    }
    const blobs = new Map();
    runs.forEach((r, i) => { const k = root(i); let b = blobs.get(k); if (!b) blobs.set(k, b = { runs: [], n: 0, s: 0, x0: 1e9, x1: 0, y0: r.y, y1: r.y }); b.runs.push(r); b.n += r.b - r.a; b.s += r.s; if (r.a < b.x0) b.x0 = r.a; if (r.b > b.x1) b.x1 = r.b; b.y1 = r.y; });
    const out = [];
    for (const b of blobs.values()) {
      const w = b.x1 - b.x0, h = b.y1 - b.y0 + 1; if (w < 3 || h < 3 || b.n < 9 || b.s / b.n < 0.4) continue;
      const cx = (b.x0 + b.x1) / 2; let s = 0;
      if (w > 2.2 * h) {   // the slope of the line of text
        let mx = 0, my = 0, xx = 0, xy = 0; for (const r of b.runs) { const n = r.b - r.a; mx += n * (r.a + r.b) / 2; my += n * r.y; } mx /= b.n; my /= b.n;
        for (const r of b.runs) { const n = r.b - r.a, c = (r.a + r.b) / 2 - mx; xx += n * (c * c + (n * n - 1) / 12); xy += n * c * (r.y - my); }
        s = xx > 0 ? clamp(xy / xx, -0.6, 0.6) : 0;
      }
      // its top and bottom once leveled, leaving out the outer 2%
      const off = Math.ceil(Math.abs(s) * w) + 2, hist = new Float32Array((h + 2 * off) * 2 + 4);
      for (const r of b.runs) for (let x = r.a; x < r.b; x++) hist[((r.y - b.y0 + 0.5 - s * (x + 0.5 - cx) + off) * 2) | 0]++;
      let lo = 0, hi = hist.length - 1, acc = 0; const cut = 0.02 * b.n; while (lo < hi && (acc += hist[lo]) <= cut) lo++; acc = 0; while (hi > lo && (acc += hist[hi]) <= cut) hi--;
      const top = lo / 2 - off, bot = (hi + 1) / 2 - off, hh = Math.max(1, bot - top), d = w * hh * 1.8 / (2 * (w + hh));   // the map marks the core of each line: grow it back
      out.push({ x0: (b.x0 - d) * kx, x1: (b.x1 + d) * kx, y: (b.y0 + (top + bot) / 2) * ky, h: (hh + 2 * d) * ky, s: s * ky / kx, c: b.s / b.n });
    }
    return out;
  }
  const at = (b, x) => b.y + b.s * (x - (b.x0 + b.x1) / 2);      // the middle of a line at x
  const wide = (b) => b.x1 - b.x0;
  // a tall picture goes through in overlapping pieces, so memory stays small
  function find(g, w, h) {
    const PIECE = 1088, LAP = 96;
    if (w * h <= 1300 * 1000) return boxesOf(net(E.find, g, w, h), w, h, 1, 1);
    const map = new Float32Array(w * h), side = w > 1300;   // pieces are stacked top to bottom
    if (side) return boxesOf(net(E.find, g, w, h), w, h, 1, 1);
    for (let y = 0; ;) {
      const ph = Math.min(PIECE, h - y), P = net(E.find, g.subarray(y * w, (y + ph) * w), w, ph), from = y ? LAP / 2 : 0;
      map.set(P.subarray(from * w), (y + from) * w);
      if (y + ph >= h) break;
      y = Math.min(h - PIECE, y + PIECE - LAP);
    }
    return boxesOf(map, w, h, 1, 1);
  }
  const to32 = (v) => Math.max(32, Math.round(v / 32) * 32);

  // ---------- 2. which lines belong to which receipt ----------
  function receiptsOf(bx, w, h) {
    const lines = bx.filter((b) => wide(b) > 2.5 * b.h); if (lines.length < 3) return [];
    const tilt = weighted(lines.map((b) => b.s), lines.map(wide)), a = Math.atan(tilt), c = Math.cos(a), s = Math.sin(a), H = weighted(lines.map((b) => b.h), lines.map(wide));
    const q = bx.map((b) => { const x = (b.x0 + b.x1) / 2, r = wide(b) / 2 / c; return { b, x: x * c + b.y * s, y: b.y * c - x * s, r, h: b.h, line: wide(b) > 2.5 * b.h }; });
    q.forEach((k) => { k.x0 = k.x - k.r; k.x1 = k.x + k.r; });
    const par = q.map((_, i) => i), root = (i) => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
    // stacked closely, one above the other
    for (let i = 0; i < q.length; i++) for (let j = 0; j < i; j++) {
      const A = q[i], B = q[j], over = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0), gap = Math.abs(A.y - B.y) - (A.h + B.h) / 2, small = Math.min(A.h, B.h);
      if (over > 0.3 * Math.min(A.x1 - A.x0, B.x1 - B.x0) && gap < 2.6 * Math.max(H, small) && Math.max(A.h, B.h) < 6 * small) par[root(i)] = root(j);
    }
    const G = new Map(); q.forEach((k, i) => { const r = root(i); if (!G.has(r)) G.set(r, []); G.get(r).push(k); });
    let list = [...G.values()].map((m) => ({ m, n: m.filter((k) => k.line).length, x0: Math.min(...m.map((k) => k.x0)), x1: Math.max(...m.map((k) => k.x1)), y0: Math.min(...m.map((k) => k.y - k.h / 2)), y1: Math.max(...m.map((k) => k.y + k.h / 2)) }));
    // a column of prices, or a piece cut off by a barcode, goes with the receipt it lines up with
    const body = (g) => g.n >= 5 && g.x1 - g.x0 > 7 * H;
    for (let again = true; again;) {
      again = false; list.sort((x, y) => x.m.length - y.m.length);
      for (const g of list) {
        let best = null;
        for (const t of list) {
          if (t === g || !body(t)) continue;
          const vy = Math.min(g.y1, t.y1) - Math.max(g.y0, t.y0), vx = Math.min(g.x1, t.x1) - Math.max(g.x0, t.x0), gw = g.x1 - g.x0, tw = t.x1 - t.x0;
          let score = null;
          if (body(g) && vy > 2 * H && vx > 0.6 * Math.min(gw, tw)) score = 0;      // two halves that share the same stretch of paper
          else if (vy > 0.5 * (g.y1 - g.y0) && !body(g)) {
            // beside it: prices sit to the right of the names, on the same rows
            const y0 = Math.max(g.y0, t.y0), y1 = Math.min(g.y1, t.y1), side = g.m.filter((k) => k.y > y0 && k.y < y1), short = median(side.map((k) => k.x1 - k.x0)) < 7.5 * H;
            let near = 1e9, hit = 0;
            for (const k of side) { let d = 1e9; for (const l of t.m) if (Math.abs(k.y - l.y) < 0.8 * H) d = Math.min(d, k.x0 >= l.x1 ? k.x0 - l.x1 : k.x1 <= l.x0 ? (l.x0 - k.x1) * 2 : 0); if (d < 18 * H) hit++; if (d < near) near = d; }
            if (short && side.length && hit >= 0.6 * side.length && near < 16 * H) score = near;
          } else if (vy <= 0 && vx > 0.6 * Math.min(gw, tw) && -vy < 7 * H && Math.max(g.x1, t.x1) - Math.min(g.x0, t.x0) < 1.35 * Math.max(gw, tw)) score = -vy;   // above or below it
          if (score != null && (!best || score < best.score)) best = { t, score };
        }
        if (best) { const t = best.t; t.m.push(...g.m); t.n += g.n; t.x0 = Math.min(t.x0, g.x0); t.x1 = Math.max(t.x1, g.x1); t.y0 = Math.min(t.y0, g.y0); t.y1 = Math.max(t.y1, g.y1); list = list.filter((x) => x !== g); again = true; break; }
      }
    }
    list = list.filter((g) => g.n >= 4 && g.m.length >= 5);
    list.sort((x, y) => y.m.length - x.m.length);
    return list.slice(0, 6).map((g) => ({ boxes: g.m.map((k) => k.b), area: g.m.reduce((t, k) => t + (k.x1 - k.x0) * k.h, 0) }));
  }

  // ---------- 3. one receipt, level and at a set size ----------
  // PR: how tall to make the print
  function closeup(g, w, h, rec, PR) {
    const L = rec.boxes.filter((b) => wide(b) > 2.5 * b.h), W = L.map(wide), a = Math.atan(weighted(L.map((b) => b.s), W)), c = Math.cos(a), s = Math.sin(a), print = weighted(L.map((b) => b.h * c), W);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const b of rec.boxes) for (const [x, y] of [[b.x0, at(b, b.x0)], [b.x1, at(b, b.x1)]]) { const u = x * c + y * s, v = y * c - x * s; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v - b.h / 2); y1 = Math.max(y1, v + b.h / 2); }
    const m = 1.4 * print; x0 -= m; x1 += m; y0 -= m; y1 += m;
    let k = Math.min(3.4, PR * TALL / print); if ((x1 - x0) * (y1 - y0) * k * k > 9e6) k = Math.sqrt(9e6 / ((x1 - x0) * (y1 - y0)));
    const cw = Math.max(32, Math.round((x1 - x0) * k)), ch = Math.max(32, Math.round((y1 - y0) * k));
    let src = g, sw = w, sh = h, q = 1;
    if (k < 0.7) { q = k * 1.25; sw = Math.round(w * q); sh = Math.round(h * q); src = resize(g, w, h, sw, sh); }
    const map = [c / k, -s / k, c * x0 - s * y0, s / k, c / k, s * x0 + c * y0];       // close-up -> photo
    return { g: warp(src, sw, sh, map.map((v) => v * q), cw, ch), w: cw, h: ch, map, k, angle: a, print };
  }

  // ---------- 4. boxes with one row each ----------
  // the ink in a level strip: how much darker than the paper around it each pixel is
  function strip(C, b) {
    const H = Math.max(6, Math.round(b.h)), W = Math.max(4, Math.round(wide(b))), g = warp(C.g, C.w, C.h, [1, 0, b.x0, b.s, 1, b.y - b.s * wide(b) / 2 - b.h / 2], W, H), R = 9, ink = new Uint8Array(W * H);
    // the paper: the brightest nearby pixel, across then down
    const t = new Uint8Array(W * H), p = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let m = 0; for (let i = Math.max(0, x - R), z = Math.min(W - 1, x + R); i <= z; i += 2) { const v = g[y * W + i]; if (v > m) m = v; } t[y * W + x] = m; }
    for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) { let m = 0; for (let i = Math.max(0, y - R), z = Math.min(H - 1, y + R); i <= z; i += 2) { const v = t[i * W + x]; if (v > m) m = v; } p[y * W + x] = m; }
    for (let i = 0; i < ink.length; i++) ink[i] = (p[i] - g[i]) > 0.26 * Math.max(20, p[i]) ? 1 : 0;
    return { ink, W, H };
  }
  const profile = ({ ink, W, H }) => { const pr = new Float32Array(H); for (let y = 0; y < H; y++) { let n = 0; for (let x = 0; x < W; x++) n += ink[y * W + x]; pr[y] = n / W; } return pr; };
  // s: the slope of the print around this box, which a short box can't show by itself. Try a few near it and
  // keep the one that leaves the cleanest gaps.
  function splitRows(C, b, row, s) {
    let best = null;
    for (const d of wide(b) > 5 * row ? [0] : [0, -0.03, 0.03, -0.06, 0.06, -0.09, 0.09]) {
      const q = { ...b, s: s + d }, k = strip(C, q), pr = profile(k); let v = 0; for (let y = 1; y < k.H; y++) v += (pr[y] - pr[y - 1]) ** 2;
      v *= 1 - Math.abs(d); if (!best || v > best.v) best = { v, k, pr, q };
    }
    b = best.q; const { ink, W, H } = best.k, pr = best.pr, sm = new Float32Array(H);
    for (let y = 0; y < H; y++) sm[y] = (pr[Math.max(0, y - 1)] + pr[y] + pr[Math.min(H - 1, y + 1)]) / 3;
    const hi = Float32Array.from(sm).sort()[Math.floor(H * 0.92)], thr = Math.max(0.012, 0.12 * hi), print = row / TALL, rows = [];
    for (let y = 0; y < H;) { if (sm[y] <= thr) { y++; continue; } let z = y; while (z < H && sm[z] > thr) z++; const last = rows[rows.length - 1]; if (last && y - last[1] < Math.max(2, 0.12 * print) && z - last[0] < 1.05 * print) last[1] = z; else rows.push([y, z]); y = z; }
    const good = rows.filter(([y, z]) => z - y >= 0.27 * print); if (good.length < 2) return null;
    return good.map(([y, z]) => {
      // pull the ends in to where this row's ink starts and stops
      let a = W, e = -1; for (let x = 0; x < W; x++) { let n = 0; for (let i = y; i < z; i++) n += ink[i * W + x]; if (n >= Math.max(1, 0.06 * (z - y))) { if (x < a) a = x; e = x; } }
      const hh = Math.min(row * 1.05, z - y + 0.35 * print), pad = 0.22 * row; if (e - a < 0.2 * row) return null;
      const x0 = b.x0 + a - pad, x1 = b.x0 + e + 1 + pad, mid = b.y - b.h / 2 + (y + z) / 2; return { x0, x1, y: mid + b.s * ((x0 + x1) / 2 - (b.x0 + b.x1) / 2), h: hh, s: b.s, c: b.c };
    }).filter(Boolean);
  }
  function rowsOf(C, bx) {
    const L = bx.filter((b) => wide(b) > 3 * b.h), row = L.length >= 4 ? median(L.map((b) => b.h)) : PRINT * TALL; let out = [];
    const near = (b) => { if (wide(b) > 2.2 * b.h || L.length < 3) return b.s; const v = L.map((q) => [Math.abs(q.y - b.y), q.s]).sort((p, q) => p[0] - q[0]).slice(0, 5).map((q) => q[1]); return median(v); };
    for (const b of bx) { const r = b.h > 1.22 * row ? splitRows(C, b, row, near(b)) : null; if (r && r.length) out.push(...r); else out.push(b); }
    // the same print boxed twice: keep the longer box
    out.sort((a, b) => wide(b) - wide(a)); const keep = [];
    for (const b of out) if (!keep.some((k) => { const o = Math.min(b.x1, k.x1) - Math.max(b.x0, k.x0); if (o <= 0.6 * wide(b)) return false; const x = (Math.max(b.x0, k.x0) + Math.min(b.x1, k.x1)) / 2; return Math.abs(at(b, x) - at(k, x)) < 0.45 * Math.min(b.h, k.h); })) keep.push(b);
    return { boxes: keep, row };
  }

  // dark print on light paper? (most of a box is paper, so its middle gray sits near the paper's)
  function dark(C, b) {
    const v = [], n = 40, x0 = Math.max(0, b.x0), x1 = Math.min(C.w - 1, b.x1);
    for (let i = 0; i < n; i++) for (let j = 0; j < 12; j++) { const x = x0 + (x1 - x0) * (i + 0.5) / n, y = Math.round(at(b, x) + b.h * 0.42 * (j / 5.5 - 1)); if (y >= 0 && y < C.h) v.push(C.g[y * C.w + (x | 0)]); }
    v.sort((p, q) => p - q); const q = (f) => v[Math.min(v.length - 1, Math.floor(v.length * f))]; return !v.length || q(0.5) - q(0.06) >= q(0.94) - q(0.5);
  }

  // how much darker the print is than its paper, on the middle line
  function inkOf(C, bx) {
    const v = []; for (const b of bx) { const s = [], x0 = Math.max(0, b.x0), x1 = Math.min(C.w - 1, b.x1); if (x1 - x0 < 2 * b.h) continue; for (let i = 0; i < 60; i++) for (let j = 0; j < 14; j++) { const x = x0 + (x1 - x0) * (i + 0.5) / 60, y = Math.round(at(b, x) + b.h * 0.4 * (j / 6.5 - 1)); if (y >= 0 && y < C.h) s.push(C.g[y * C.w + (x | 0)]); } if (s.length > 100) { s.sort((p, q) => p - q); v.push(s[Math.floor(s.length * 0.8)] - s[Math.floor(s.length * 0.04)]); } }
    return v.length ? median(v) : 255;
  }
  // Faded print comes back like a photo in the developer: the paper goes white, shadows and all, and the ink goes dark.
  function develop(C, ink) {
    const B = 64, nx = Math.max(1, Math.ceil(C.w / B)), ny = Math.max(1, Math.ceil(C.h / B)), P = new Float32Array(nx * ny), n = new Uint32Array(256), gain = Math.min(3.2, 150 / Math.max(20, ink));
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { n.fill(0); let t = 0; for (let y = j * B, y1 = Math.min(C.h, y + B); y < y1; y += 2) for (let x = i * B, x1 = Math.min(C.w, x + B); x < x1; x += 2) { n[C.g[y * C.w + x]]++; t++; } let k = 255, a = 0; while (k > 0 && (a += n[k]) < t * 0.2) k--; P[j * nx + i] = k; }
    for (let y = 0, o = 0; y < C.h; y++) { const v = clamp(y / B - 0.5, 0, ny - 1), j = Math.min(ny - 1, v | 0), jj = Math.min(ny - 1, j + 1), fy = v - j; for (let x = 0; x < C.w; x++, o++) { const u = clamp(x / B - 0.5, 0, nx - 1), i = u | 0, ii = Math.min(nx - 1, i + 1), fx = u - i, a = P[j * nx + i] * (1 - fx) + P[j * nx + ii] * fx, b = P[jj * nx + i] * (1 - fx) + P[jj * nx + ii] * fx; C.g[o] = clamp(255 - (a + (b - a) * fy - C.g[o]) * gain, 0, 255); } }
  }

  // the photo, turned a quarter, half or three quarters clockwise, and the way back: [x, y] = m (x', y')
  function turned(g, w, h, t) {
    if (!t) return { g, w, h, m: [1, 0, 0, 0, 1, 0] };
    const W = t === 2 ? w : h, H = t === 2 ? h : w, out = new Uint8Array(w * h), m = t === 1 ? [0, 1, 0, -1, 0, h - 1] : t === 2 ? [-1, 0, w - 1, 0, -1, h - 1] : [0, -1, w - 1, 1, 0, 0];
    for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++) out[o++] = g[(m[3] * x + m[4] * y + m[5]) * w + m[0] * x + m[1] * y + m[2]];
    return { g: out, w: W, h: H, m };
  }
  // where the text is in the whole photo, in photo pixels
  function look(g, w, h) {
    const k = Math.min(1, 1280 / Math.max(w, h)), W = to32(w * k), H = to32(h * k), kx = w / W, ky = h / H;
    return find(resize(g, w, h, W, H), W, H).map((b) => ({ x0: b.x0 * kx, x1: b.x1 * kx, y: b.y * ky, h: b.h * ky, s: b.s * ky / kx, c: b.c }));
  }
  // one receipt's lines, cut out and ready to read
  function cut(P, recs, n, { print = PRINT, look = 34, narrow = 0.7 } = {}) {
    const C = closeup(P.g, P.w, P.h, recs[n], print), [a, b, c, d, e, f] = C.map, kk = Math.min(1, look / print), fw = to32(C.w * kk), fh = to32(C.h * kk), sx = C.w / fw, sy = C.h / fh;
    const spot = () => find(resize(C.g, C.w, C.h, fw, fh), fw, fh).map((q) => ({ x0: q.x0 * sx, x1: q.x1 * sx, y: q.y * sy, h: q.h * sy, s: q.s * sy / sx, c: q.c }));
    let bx = spot(); const faint = inkOf(C, bx); if (faint < FAINT) { develop(C, faint); bx = spot(); }
    // print from the receipt next door that shows in the corner of this close-up
    if (recs.length > 1) bx = bx.filter((q) => {
      const x = (q.x0 + q.x1) / 2, px = a * x + b * q.y + c, py = d * x + e * q.y + f; let best = 1e18, own = true;
      recs.forEach((o, i) => { for (const z of o.boxes) { const dx = Math.max(0, z.x0 - px, px - z.x1), dy = Math.max(0, Math.abs(at(z, clamp(px, z.x0, z.x1)) - py) - z.h / 2), t = dx * dx + dy * dy; if (t < best) { best = t; own = i === n; } } });
      return own;
    });
    // Light print on dark: a whole screenshot of it gets flipped. A line of it inside the receipt (a total in a
    // black bar) is kept and flipped; beside the receipt it's something else in the photo.
    let ink = bx.map((q) => dark(C, q));
    if (bx.length > 5 && ink.filter(Boolean).length < bx.length * 0.35) { for (let i = 0; i < C.g.length; i++) C.g[i] = 255 - C.g[i]; ink = ink.map((v) => !v); }
    const mine = bx.filter((q, i) => ink[i]), lo = mine.length ? Math.min(...mine.map((q) => q.x0)) : 0, hi = mine.length ? Math.max(...mine.map((q) => q.x1)) : C.w;
    bx = bx.filter((q, i) => ink[i] || ((q.x0 + q.x1) / 2 > lo && (q.x0 + q.x1) / 2 < hi));
    const { boxes, row } = rowsOf(C, bx);
    const lines = boxes.filter((q) => wide(q) > 0.4 * row).map((q) => {
      const cw = clamp(Math.round(48 * wide(q) / q.h * narrow), 8, 2400), pw = Math.max(24, Math.ceil(cw / 8) * 8), kx = wide(q) / cw, ky = q.h / 48, img = warp(C.g, C.w, C.h, [kx, 0, q.x0 + kx / 2, q.s * kx, ky, q.y - q.h / 2 - q.s * wide(q) / 2 + ky / 2], pw, 48);
      if (!dark(C, q)) for (let i = 0; i < img.length; i++) img[i] = 255 - img[i];
      return { x0: q.x0, x1: q.x1, y: q.y, h: q.h, s: q.s, c: q.c, w: pw, part: cw / pw, img };
    });
    const m = P.m, map = [m[0] * a + m[1] * d, m[0] * b + m[1] * e, m[0] * c + m[1] * f + m[2], m[3] * a + m[4] * d, m[3] * b + m[4] * e, m[3] * c + m[4] * f + m[5]];
    return { row, lines, map, w: C.w, h: C.h, angle: C.angle, size: C.print, C };
  }

  // The photo's receipts, whichever way up it is, and the first one's lines. The others are cut out by cut(),
  // which any worker can do once it has the photo.
  let photo = null;
  const plain = (r) => { const { C, ...rest } = r; return rest; };
  function prepare(g, w, h, id) {
    const first = look(g, w, h); let tall = 0, flat = 0; for (const b of first) if (b.h > 2.2 * wide(b)) tall++; else if (wide(b) > 2.2 * b.h) flat++;   // lines running up the page: a sideways photo
    let turn = tall > 1.3 * flat ? 1 : 0; const go = (bx) => { const P = turned(g, w, h, turn), recs = receiptsOf(bx || look(P.g, P.w, P.h), P.w, P.h); photo = { id, turn, P }; return recs; };
    let recs = go(turn ? null : first), one = recs.length ? cut(photo.P, recs, 0) : null;
    if (one) {
      // The right way up? Upside-down lines read as nonsense, and the network says so: try a few lines both ways.
      const L = one.lines.filter((l) => wide(l) > 4 * l.h && wide(l) < 16 * l.h).sort((a, b) => b.c - a.c).slice(0, 5), mean = (v) => v.reduce((a, l) => a + l.c, 0) / Math.max(1, v.length), up = L.map((l) => (l.got = read(l.img, l.w, l.part)));
      if (L.length && mean(up) < 0.85 && mean(L.map((l) => read(Uint8Array.from(l.img).reverse(), l.w, 1))) > mean(up) + 0.05) { turn += 2; recs = go(null); one = recs.length ? cut(photo.P, recs, 0) : null; }
    }
    return { turn, recs: recs.map((r) => ({ boxes: r.boxes })), first: one };
  }
  function cutOne({ g, w, h, id, turn, recs, n, set }) {
    if (!photo || photo.id !== id) photo = { id, turn, P: turned(g, w, h, turn) };
    return cut(photo.P, recs, n, set);
  }

  // ---------- 5. reading a line ----------
  // The network gives, for each step along the line, how likely every character is. Repeats and blanks collapse.
  // Where it wasn't certain, the runners-up are kept too, so a misprinted word can be settled later on.
  function read(img, w, part) {
    const P = net(E.read, img, w, 48), N = E.chars.length, T = P.length / N, words = []; let cur = null, prev = 0, sum = 0, n = 0;
    const others = (o, k, v) => { if (v > 0.985) return 0; let a = 0, b = 0; for (let i = 1; i < N; i++) if (i !== k) { if (!a || P[o + i] > P[o + a]) { b = a; a = i; } else if (!b || P[o + i] > P[o + b]) b = i; } return [E.chars[a], P[o + a] / v, E.chars[b], P[o + b] / v]; };
    for (let t = 0; t < T; t++) {
      const o = t * N; let k = 0, v = P[o]; for (let i = 1; i < N; i++) if (P[o + i] > v) { v = P[o + i]; k = i; }
      if (k && k !== prev) {
        const c = E.chars[k]; sum += v; n++;
        if (c === ' ') cur = null; else { if (!cur) words.push(cur = { t: '', p: [], alt: [], a: t, b: t }); cur.t += c; cur.p.push(v); cur.alt.push(others(o, k, v)); cur.b = t; }
      } else if (k && cur && k === prev && E.chars[k] !== ' ') { cur.b = t; if (v > cur.p[cur.p.length - 1]) { const e = cur.p.length - 1; sum += v - cur.p[e]; cur.p[e] = v; cur.alt[e] = others(o, k, v); } }
      prev = k;
    }
    return { c: n ? sum / n : 0, words: words.map((q) => ({ t: q.t, c: q.p.reduce((a, b) => a + b, 0) / q.p.length, a: q.a / T / part, b: Math.min(1, (q.b + 1) / T / part), alt: q.alt.some(Boolean) ? q.alt : null })) };
  }

  const api = { open, prepare, cut: cutOne, read, resize, find, receiptsOf, closeup, net: (n, img, w, h) => net(E[n], img, w, h) };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  if (typeof WorkerGlobalScope === 'undefined') { self.TillyReader = api; return; }
  self.onmessage = async (ev) => {
    const { id, op, args } = ev.data;
    try {
      if (op === 'open') { await open(args.wasm, args.files); self.postMessage({ id, ok: true }); }
      else if (op === 'prepare') { const r = prepare(args.g, args.w, args.h, args.id); if (r.first) r.first = plain(r.first); self.postMessage({ id, ok: r }, r.first ? r.first.lines.map((l) => l.img.buffer) : []); }
      else if (op === 'cut') { const r = plain(cutOne(args)); self.postMessage({ id, ok: r }, r.lines.map((l) => l.img.buffer)); }
      else if (op === 'read') self.postMessage({ id, ok: args.map((l) => read(l.img, l.w, l.part)) });
    } catch (e) { self.postMessage({ id, err: String((e && e.message) || e) }); }
  };
})();
