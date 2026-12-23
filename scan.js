// The receipt scanner. Everything happens on the device, so it works offline and photos are never uploaded.
//
// reader.js (in background workers) finds every receipt in the photo and reads its lines. This file runs those
// workers, puts the words back into printed rows, and turns the rows into store, date, items, tax and total.
// A receipt checks itself: its items and tax have to add up to its total. That catches most misreads, and
// when one digit or one missing price is all that's wrong, the sum says what it must be.
window.Scan = (() => {
  const r2 = (x) => Math.round(x * 100) / 100;

  // ---------- the workers ----------
  const FILES = { engine: ['vendor/reader/reader-fma.wasm', 'vendor/reader/reader-simd.wasm', 'vendor/reader/reader-plain.wasm'], find: 'vendor/reader/find.bin', read: 'vendor/reader/read.bin' };
  // does this browser have the faster math? (two tiny programs that only load if it does)
  const can = (b) => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, ...b])); } catch { return false; } };
  const SIMD = () => can([10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]), FMA = () => can([15, 1, 13, 0, 65, 1, 253, 15, 65, 2, 253, 15, 253, 128, 2, 11]);
  let crew = null, starting = null, idle = 0, joined = null, scans = 0;
  const bytes = async (u) => { const r = await fetch(u); if (!r.ok && r.status !== 0) throw { code: 'ocr_load' }; return new Uint8Array(await r.arrayBuffer()); };
  function hire(url) {
    return new Promise((res, rej) => {
      let w; try { w = new Worker(url); } catch (e) { rej(e); return; }
      const wait = new Map(); let n = 0;
      const me = { busy: 0, end: () => w.terminate(), ask: (op, args, move) => new Promise((ok, no) => { const id = ++n; wait.set(id, [ok, no]); me.busy++; w.postMessage({ id, op, args }, move || []); }).finally(() => { me.busy--; }) };
      w.onmessage = (e) => { const { id, ok, err } = e.data, p = wait.get(id); if (!p) return; wait.delete(id); if (err != null) p[1](new Error(err)); else p[0](ok); };
      w.onerror = (e) => { if (e && e.preventDefault) e.preventDefault(); const x = new Error('worker failed'); for (const p of wait.values()) p[1](x); wait.clear(); rej(x); };
      res(me);
    });
  }
  // no workers here (very old or locked-down browsers): the same code on the page itself
  async function alone() {
    if (!window.TillyReader) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'reader.js'; s.onload = res; s.onerror = () => rej({ code: 'ocr_load' }); document.head.append(s); });
    const R = window.TillyReader, rest = () => new Promise((r) => setTimeout(r));
    return { busy: 0, end() {}, ask: async (op, a) => { await rest(); return op === 'open' ? (await R.open(a.wasm, a.files), true) : op === 'prepare' ? R.prepare(a.g, a.w, a.h, a.id) : op === 'cut' ? R.cut(a) : a.map((l) => R.read(l.img, l.w, l.part)); } };
  }
  function start() {
    clearTimeout(idle);
    if (!starting) starting = (async () => {
      const wasm = FILES.engine[FMA() ? 0 : SIMD() ? 1 : 2], [e, find, read] = await Promise.all([bytes(wasm), bytes(FILES.find), bytes(FILES.read)]);
      const cores = navigator.hardwareConcurrency || 2, size = Math.min(navigator.deviceMemory && navigator.deviceMemory <= 2 ? 1 : 4, Math.max(2, cores - 1)), open = async (w) => { await w.ask('open', { wasm: e, files: [find, read] }); return w; };
      let team = [];
      const src = new URL('reader.js', location.href).href;
      try { team = [await open(await hire(src))]; for (let i = 1; i < size; i++) team.push(await hire(src)); } catch {
        for (const w of team) w.end();
        // some app shells only start workers from memory
        try { const u = URL.createObjectURL(new Blob([await fetch(src).then((r) => r.text())], { type: 'text/javascript' })); team = [await open(await hire(u))]; for (let i = 1; i < size; i++) team.push(await hire(u)); } catch { team = [await open(await alone())]; }
      }
      const first = team[0]; crew = [first];
      // the others join as they're ready
      for (const w of team.slice(1)) open(w).then(() => { if (crew && crew[0] === first) { crew.push(w); if (joined) joined(w); } else w.end(); }).catch(() => w.end());
      return crew;
    })().catch((x) => { starting = null; crew = null; throw x && x.code ? x : { code: 'ocr_load' }; });
    return starting;
  }
  // give the memory back when nobody has scanned for a while
  const rest = () => { clearTimeout(idle); idle = setTimeout(() => { if (crew) for (const w of crew) w.end(); crew = null; starting = null; }, 150e3); };

  // ---------- the photo ----------
  function loadImage(file) {
    const url = URL.createObjectURL(file);
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej({ code: 'image_rejected' }); i.src = url; }).finally(() => setTimeout(() => URL.revokeObjectURL(url), 0));
  }
  async function grayPhoto(file) {
    const img = await loadImage(file), W = img.naturalWidth, H = img.naturalHeight; if (!W || !H) throw { code: 'image_rejected' };
    const k = Math.min(1, 3000 / Math.max(W, H)), up = Math.max(W, H) < 900 ? 900 / Math.max(W, H) : 1, w = Math.max(32, Math.round(W * k * up)), h = Math.max(32, Math.round(H * k * up)), c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, w, h);
    const g = new Uint8Array(w * h), band = 256; for (let y = 0, o = 0; y < h; y += band) { const d = x.getImageData(0, y, w, Math.min(band, h - y)).data; for (let i = 0; i < d.length; i += 4) g[o++] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; }
    c.width = c.height = 0; return { g, w, h };
  }

  // two looks at the same receipt: the one that adds up, or the parts of each that do together
  function better(a, b) {
    const sum = (r) => r2(r.items.reduce((s, x) => s + x.price, 0)), fill = (x, y) => ({ ...x, store: x.store || y.store, date: x.date || y.date, returnBy: x.returnBy || y.returnBy, returnDays: x.returnDays || y.returnDays });
    const rank = (r) => (!r.sure ? 0 : r.filled ? 1 : 2);      // adding up on its own beats adding up with a filled-in price
    if (rank(b) !== rank(a)) return rank(b) > rank(a) ? fill(b, a) : fill(a, b);
    for (const [x, y] of [[a, b], [b, a]]) for (const tax of [x.tax, y.tax]) if (x.items.length && y.total != null && Math.abs(r2(sum(x) + tax) - y.total) < 0.015) return fill({ ...x, tax, total: y.total, sure: true }, y);
    const off = (r) => (r.total == null ? 1e6 : Math.abs(r2(sum(r) + r.tax) - r.total)) + (r.items.length ? 0 : 1e5); return off(b) < off(a) - 0.005 ? fill(b, a) : fill(a, b);
  }

  // ---------- scanning ----------
  // A list of tasks shared by the crew. Each gets a worker and may add more tasks (put first in line).
  const share = (tasks) => new Promise((done, fail) => {
    const q = tasks.slice(), free = new Set(crew); let open = 0, over = false;
    const go = () => {
      if (over) return; if (!q.length && !open) { over = true; joined = null; done(); return; }
      for (const w of [...free]) { if (!q.length) break; const t = q.shift(); free.delete(w); open++; t(w).then((more) => { open--; free.add(w); if (more) q.unshift(...more); go(); }, (e) => { over = true; joined = null; fail(e); }); }
    };
    joined = (w) => { free.add(w); go(); }; go();
  });
  // opts.on(event): {found: [outline]} once the receipts are found, then {line: outline, of, done} as each line is
  // read (done: 0 to 1), and {again: i} for a second look. Outlines are four corners as fractions of the photo.
  // opts.known: words from things bought before.
  async function scan(file, opts = {}) {
    const say = opts.on || (() => {}), ready = start(); ready.catch(() => {});
    try {
      const t0 = performance.now(), ph = await grayPhoto(file), { w, h } = ph, id = ++scans; await ready;
      const quad = (r, x0, y0, x1, y1, s = 0) => { const m = r.map, d = s * (x1 - x0) / 2; return [[x0, y0 - d], [x1, y0 + d], [x1, y1 + d], [x0, y1 - d]].map(([x, y]) => [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / h]); };
      const t1 = performance.now(); let base = null, t2 = t1, all = 0, n = 0; const got = [];
      // reading a receipt's lines: a handful at a time, top to bottom
      const readers = (r, i, quiet) => {
        const out = r.lines.map((l) => l.got || null), jobs = []; let cur = [], width = 0; got[i] = { ...r, n: i, out }; if (!quiet) all += r.lines.length;
        const seen = (l, o) => { if (quiet) return; n++; if (o.c > 0.5 && o.words.length) say({ line: quad(r, l.x0, l.y - l.h / 2, l.x1, l.y + l.h / 2, l.s), of: i, done: n / Math.max(all, base.recs.length * 40) }); };
        const batch = (set) => (wk) => wk.ask('read', set.map((j) => ({ img: r.lines[j].img, w: r.lines[j].w, part: r.lines[j].part }))).then((res) => { res.forEach((o, k) => { out[set[k]] = o; seen(r.lines[set[k]], o); }); });
        r.lines.map((l, j) => j).sort((a, b) => r.lines[a].y - r.lines[b].y).forEach((j) => { const l = r.lines[j]; if (l.got) { seen(l, l.got); return; } cur.push(j); width += l.w; if (width > 900) { jobs.push(batch(cur)); cur = []; width = 0; } }); if (cur.length) jobs.push(batch(cur)); return jobs;
      };
      const has = new Map(), cut = (i, set) => (wk) => { const send = has.get(wk) === id ? {} : { g: ph.g, w, h }; has.set(wk, id); return wk.ask('cut', { ...send, id, turn: base.turn, recs: base.recs, n: i, set }).then((r) => { if (!set) say({ box: quad(r, 0, 0, r.w, r.h), of: i }); return readers(r, i, !!set); }); };
      await share([(wk) => { has.set(wk, id); return wk.ask('prepare', { g: ph.g, w, h, id }).then((r) => {
        base = r; t2 = performance.now(); if (!r.first) return null; say({ found: r.recs.length }); say({ box: quad(r.first, 0, 0, r.first.w, r.first.h), of: 0 });
        return r.recs.slice(1).map((_, k) => cut(k + 1)).concat(readers(r.first, 0));
      }); }]);
      const items = (r) => ({ ...r, lines: undefined, items: r.lines.map((l, j) => ({ x0: l.x0, x1: l.x1, y: l.y, h: l.h, s: l.s, ...r.out[j] })) });
      const make = (r) => { const lines = rowsFrom(r.items, r.row), text = lines.map((l) => l.map((q) => q.t).join(' ')).join('\n'); return { ...parseReceipt(text, { lines, today: opts.today, known: opts.known }), text, lines, outline: quad(r, 0, 0, r.w, r.h), angle: r.angle, n: r.n }; };
      const pieces = joinPieces(got.map(items)), list = pieces.map(make), t3 = performance.now();
      // one that doesn't add up gets a second, closer look, and the two are held against each other
      const doubt = pieces.length === got.length ? list.map((r, i) => i).filter((i) => (!list[i].sure || list[i].filled) && (list[i].total != null || list[i].items.length > 1)).slice(0, 3) : [];
      if (doubt.length) { say({ again: doubt.length }); await share(doubt.map((i) => cut(list[i].n, { print: 48, look: 40, narrow: 0.8 }))); for (const i of doubt) list[i] = better(list[i], make(items(got[list[i].n]))); }
      // something else in the photo with print on it isn't a receipt: no prices
      const good = list.filter((r) => r.total != null || r.items.length), out = good.length ? good : list.slice(0, 1);
      out.sort((a, b) => a.outline[0][0] + a.outline[1][0] - b.outline[0][0] - b.outline[1][0]);
      return { receipts: out, w, h, ms: { photo: Math.round(t1 - t0), find: Math.round(t2 - t1), read: Math.round(t3 - t2), again: Math.round(performance.now() - t3), all: Math.round(performance.now() - t0) } };
    } finally { rest(); }
  }

  // ---------- words back into printed rows ----------
  // lines read -> rows of words, top to bottom
  function rowsFrom(items, row) {
    const W = (q) => q.x1 - q.x0, it = items.filter((q) => q.words.length && q.c > 0.5).map((q) => ({ ...q })); if (!it.length) return [];
    // Paper curls, so a printed row bends. Its slope changes smoothly down and across the receipt: read it from
    // the lines long enough to show one, a few rows at a time, then follow it to bring every box level.
    const X0 = Math.min(...it.map((q) => q.x0)), X1 = Math.max(...it.map((q) => q.x1)), xc = (X0 + X1) / 2, half = Math.max(1, (X1 - X0) / 2), STEP = 12, n = Math.ceil(Math.max(...it.map((q) => q.y)) / STEP) + 2;
    const L = it.filter((q) => W(q) > 2.2 * q.h).map((q) => ({ s: q.s, y: q.y, u: ((q.x0 + q.x1) / 2 - xc) / half, k: Math.min(150, (W(q) / q.h) ** 2) }));
    const fit = (y, reach, tilt) => {      // slope = a + b (y - here) + c u, near this height
      const P = []; for (const q of L) { const d = (q.y - y) / reach, k = q.k * Math.exp(-d * d / 2) * (q.good == null ? 1 : q.good); if (k > 1e-3) P.push([q, k, d]); }
      let S = 1e-6, Sd = 0, Su = 0, Sdd = 0, Suu = 0, Sdu = 0, T = 0, Td = 0, Tu = 0; for (const [q, k, d] of P) { S += k; Sd += k * d; Su += k * q.u; Sdd += k * d * d; Suu += k * q.u * q.u; Sdu += k * d * q.u; T += k * q.s; Td += k * d * q.s; Tu += k * q.u * q.s; }
      Sdd += 0.3 * S + 20; Suu += 0.12 * S + 20; if (tilt) Tu += (0.12 * S + 20) * tilt;
      const m = [[S, Sd, Su, T], [Sd, Sdd, Sdu, Td], [Su, Sdu, Suu, Tu]]; for (let i = 0; i < 3; i++) for (let r = 0; r < 3; r++) if (r !== i) { const f = m[r][i] / m[i][i]; for (let c = i; c < 4; c++) m[r][c] -= f * m[i][c]; }
      return [m[0][3] / m[0][0], m[2][3] / m[2][2], S];
    };
    const A = new Float64Array(n), C = new Float64Array(n);
    if (L.length >= 3) for (let r = 0; r < 3; r++) {
      for (let i = 0; i < n; i++) { let f = fit(i * STEP, 2.6 * row); if (f[2] < 60) f = fit(i * STEP, 7 * row); A[i] = f[0]; C[i] = f[1]; }
      const err = L.map((q) => { const i = Math.min(n - 1, Math.max(0, Math.round(q.y / STEP))); return Math.abs(q.s - A[i] - C[i] * q.u) * Math.sqrt(q.k); }), cut = Math.max(0.03, 2.5 * Float64Array.from(err).sort()[err.length >> 1]);
      L.forEach((q, i) => { q.good = 1 / (1 + (err[i] / cut) ** 4); });
    }
    const slope = (x, y) => { const t = Math.min(n - 1.001, Math.max(0, y / STEP)), i = t | 0, f = t - i, u = Math.max(-1.1, Math.min(1.1, (x - xc) / half)); return (A[i] + C[i] * u) * (1 - f) + (A[i + 1] + C[i + 1] * u) * f; };
    // the height of the row a point is on, measured at the middle of the receipt
    const level = (x, y) => { const k = Math.max(1, Math.ceil(Math.abs(x - xc) / 24)), d = (xc - x) / k; for (let i = 0; i < k; i++) { const m = slope(x, y); y += d * slope(x + d / 2, y + m * d / 2); x += d; } return y; };
    for (const q of it) q.v = level((q.x0 + q.x1) / 2, q.y);
    // Then nudge the slope, a few rows at a time, to where names and prices line up best. Small nudges are
    // likelier than big ones, and neighboring stretches should agree.
    const mids = it.map((q) => ({ x: (q.x0 + q.x1) / 2 - xc, v: q.v, a: q.x0, b: q.x1 })).sort((p, q) => p.v - q.v), TRY = []; for (let a = -0.1; a < 0.1001; a += 0.005) TRY.push(a);
    const pairs = []; for (let i = 0; i < mids.length; i++) for (let j = i + 1; j < mids.length && mids[j].v - mids[i].v < 2.6 * row; j++) { const p = mids[i], q = mids[j], gap = Math.max(p.a, q.a) - Math.min(p.b, q.b); if (gap > 0.4 * row) pairs.push({ v: (p.v + q.v) / 2, d: q.v - p.v, x: q.x - p.x, k: Math.min(1, Math.abs(q.x - p.x) / (7 * row)) }); }
    const V0 = mids[0].v, wins = Math.max(1, Math.ceil((mids[mids.length - 1].v - V0) / (2 * row)) + 1), cost = [];
    for (let w = 0; w < wins; w++) {
      const c = V0 + w * 2 * row, near = []; for (const p of pairs) { const g = Math.exp(-(((p.v - c) / (3.2 * row)) ** 2) / 2); if (g > 0.02) near.push([p, g * p.k]); }
      cost.push(TRY.map((a) => { let t = 0; for (const [p, g] of near) { const d = (p.d + a * p.x) / (0.2 * row); if (d > -3 && d < 3) t -= g * Math.exp(-d * d); } return t + 0.55 * (a / 0.03) ** 2; }));
    }
    const back = []; for (let w = 1; w < wins; w++) { back.push(TRY.map((a, i) => { let bi = 0, bv = 1e9; for (let j = Math.max(0, i - 6); j < Math.min(TRY.length, i + 7); j++) { const v = cost[w - 1][j] + 0.35 * ((TRY[j] - a) / 0.012) ** 2; if (v < bv) { bv = v; bi = j; } } cost[w][i] += bv; return bi; })); }
    let bi = 0; cost[wins - 1].forEach((v, i) => { if (v < cost[wins - 1][bi]) bi = i; }); const nudge = new Float64Array(wins); for (let w = wins - 1; w >= 0; w--) { nudge[w] = TRY[bi]; if (w) bi = back[w - 1][bi]; }
    const nudged = (x, v) => { const t = Math.min(wins - 1.001, Math.max(0, (v - V0) / (2 * row))), i = t | 0, f = t - i; return v + (nudge[i] * (1 - f) + (wins > 1 ? nudge[i + 1] * f : 0)) * (x - xc); };
    for (const q of it) q.v = nudged((q.x0 + q.x1) / 2, q.v);
    it.sort((a, b) => a.x0 - b.x0); const rows = [];
    for (const q of it) {
      let best = null;
      for (const r of rows) {
        const e = r[r.length - 1]; if (q.x0 < e.x1 - 0.35 * Math.min(W(q), W(e))) continue;
        const d = Math.abs(e.v - q.v) * 0.6 + Math.abs(r[0].v - q.v) * 0.4; if (d < 0.42 * row && (!best || d < best.d)) best = { d, r };
      }
      if (best) best.r.push(q); else rows.push([q]);
    }
    const mid = (r) => { let s = 0, n = 0; for (const q of r) { s += q.v * W(q); n += W(q); } return s / n; };
    return rows.sort((a, b) => mid(a) - mid(b)).map((r) => r.flatMap((q) => q.words.map((k) => { const x0 = q.x0 + k.a * W(q), x1 = q.x0 + k.b * W(q), y = q.y + q.s * ((x0 + x1) / 2 - (q.x0 + q.x1) / 2); return { t: k.t, alt: k.alt, c: k.c * 100, x0: Math.round(x0), x1: Math.round(x1), y0: Math.round(y - q.h * 0.4), y1: Math.round(y + q.h * 0.4) }; })));
  }

  // Two pieces of one receipt: names in one, their prices in the other. Seen only after reading, when a piece
  // has rows of bare amounts and the piece to its left has names with none. The right one moves into the left one's frame.
  const AMT = /^[-$S]*\d{1,4}[.,]\d{2}[-A-Z*\s]*$/i, HAS = /\d[.,]\d{2}/;
  function joinPieces(recs) {
    const out = recs.slice(), corner = (r, x, y) => [r.map[0] * x + r.map[1] * y + r.map[2], r.map[3] * x + r.map[4] * y + r.map[5]];
    const text = (r) => rowsFrom(r.items, r.row).map((l) => ({ t: l.map((q) => q.t).join(' '), y: l.reduce((a, q) => a + (q.y0 + q.y1) / 2, 0) / Math.max(1, l.length), x: Math.min(...l.map((q) => q.x0)) }));
    for (let i = 0; i < out.length; i++) {
      const B = out[i], tb = text(B), bare = tb.filter((l) => AMT.test(l.t)); if (bare.length < 3 || bare.length < 0.6 * tb.filter((l) => HAS.test(l.t)).length) continue;
      let best = null;
      for (const A of out) {
        if (A === B) continue;
        const [a, b, c, d, e, f] = A.map, det = a * e - b * d, into = (x, y) => { const [px, py] = corner(B, x, y), u = px - c, v = py - f; return [(e * u - b * v) / det, (a * v - d * u) / det]; };
        const names = text(A).filter((l) => !HAS.test(l.t) && (l.t.match(/[A-Za-z]/g) || []).length >= 4), hit = bare.filter((l) => { const [x, y] = into(l.x, l.y); return names.some((q) => Math.abs(q.y - y) < 0.7 * A.row && x > q.x); });
        if (hit.length >= 0.6 * bare.length && (!best || hit.length > best.n)) best = { A, into, n: hit.length };
      }
      if (!best) continue;
      const { A, into } = best, da = B.angle - A.angle, k = Math.hypot(B.map[0], B.map[3]) / Math.hypot(A.map[0], A.map[3]);
      const moved = B.items.map((q) => { const [x, y] = into((q.x0 + q.x1) / 2, q.y), w = (q.x1 - q.x0) * k / 2; return { ...q, x0: x - w, x1: x + w, y, h: q.h * k, s: q.s + da }; });
      out[out.indexOf(A)] = { ...A, items: A.items.concat(moved) }; out.splice(i, 1); i = -1;
    }
    return out;
  }

  // ---------- words ----------
  const letters = (s) => (s.match(/[A-Za-z]/g) || []).length;
  // everyday words on receipts, to settle a letter the print or the photo spoiled ("OMEGRANATE", "SEEDLSS")
  const WORDS = new Set(('ACAI ACETAMINOPHEN ACTIVE ADAPTER ADULT AGAVE AIR ALE ALFREDO ALL ALMOND ALMONDMILK ALMONDS ALOE ALUMINUM AMERICAN ANCHOVY ANGEL ANGUS ANTACID ANTIBACTERIAL APPLE APPLES APPLESAUCE APRICOT APRON ARTICHOKE ARUGULA ASIAN ASPARAGUS ASPIRIN ASSORTED ATLANTIC AUBERGINE AVOCADO AVOCADOS BABY BACON BAG BAGEL BAGELS BAGS BAGUETTE BAKED BAKERY BAKING BALLOONS BALLS BALSAMIC BANANA BANANAS BANDAGE BAR BARBECUE BARLEY BARS BASIL BASKET BASMATI BATH BATTER BATTERIES BATTERY BEANIE BEANS BEDDING BEE BEEF BEER BEET BEETS BELL BELT BERRIES BERRY BEVERAGE BIG BIRTHDAY BISCUIT BISCUITS BITES BLACK BLACKBERRIES BLADES BLANKET BLAZER BLEACH BLEND BLENDER BLOOD BLOUSE BLUE BLUEBERRIES BLUEBERRY BOARD BODY BOLOGNA BOLTS BONE BONELESS BOOTS BOTTLE BOTTLED BOWL BOWLS BOX BRACELET BRAISED BRAN BREAD BREAKFAST BREAST BREASTS BRIOCHE BRISKET BRITTLE BROCCOLI BROTH BROWN BROWNIE BRUSH BRUSSELS BUBBLE BUCKET BUDS BUILDERS BULBS BULK BUN BUNCH BUNS BURGER BURGERS BURRATA BURRITO BUTTER BUTTERNUT CABBAGE CABERNET CABLE CAESAR CAKE CAKES CALCIUM CAN CANDLE CANDY CANNED CANOLA CANTALOUPE CAPERS CAPPUCCINO CAPSULES CARAMEL CARD CARDAMOM CARDIGAN CARDS CARNE CAROB CARROT CARROTS CARRY CASE CASHEW CASHEWS CAT CATFISH CATSUP CAULIFLOWER CAYENNE CELERY CENTER CEREAL CHAI CHAMOMILE CHARCOAL CHARD CHARDONNAY CHARGE CHARGER CHEDDAR CHEESE CHEESECAKE CHERRIES CHERRY CHERRYWOOD CHEWS CHEX CHICKEN CHICKPEA CHICKPEAS CHIFFON CHILI CHILLED CHILLI CHINOS CHIPOTLE CHIPS CHIVES CHOCOLATE CHOPPED CHOPS CHORIZO CHOW CHOWDER CHUNKS CIDER CILANTRO CINNAMON CITRUS CLAM CLAMS CLASSIC CLEAN CLEANER CLEANSER CLEMENTINE CLEMENTINES CLOTH CLOTHES CLOVES CLUB COCKTAIL COCOA COCONUT COD COFFEE COLA COLBY COLD COLESLAW COLLARD COLOGNE COLOR COMFORTER CONCENTRATE CONDITIONER CONTACT COOKIE COOKIES COOKING CORIANDER CORN CORNED CORNMEAL CORNSTARCH COTTAGE COTTON COUGH COUNT COURGETTE COUSCOUS CRAB CRACKER CRACKERS CRANBERRIES CRANBERRY CREAM CREAMER CREAMSICLE CREAMY CREPE CREW CRISP CROISSANT CROUTONS CROWN CROWNS CRUMBS CRUNCH CRUNCHY CRUSHED CRUST CRUSTED CUBED CUBES CUCUMBER CUCUMBERS CUKES CUMIN CUP CUPS CURD CURED CURRY CURTAIN CUTLET CUTLETS CUTTER DAIKON DAILY DAIRY DARK DATES DECAF DEEP DELI DELIGHT DELIVERY DENTAL DEODORANT DESSERT DETERGENT DIAPERS DICED DIET DIGESTIVE DIJON DILL DINNER DIP DISH DISHWASHER DISPOSABLE DOG DOLL DONATION DONATIONS DONUT DONUTS DOUBLE DOUGH DOWNY DRAGONFRUIT DRAWER DRESS DRESSING DRIED DRILL DRINK DRINKS DRIP DROPS DRUMSTICK DRUMSTICKS DRY DUMPLINGS DUST DUTCH EAR ECLAIR EDAMAME EGG EGGNOG EGGPLANT EGGS ELBOW ELBOWS EMPANADA ENCHILADA ENDIVE ENERGY ENGLISH ENTREE ENVELOPES ESPRESSO EVAPORATED EVERYTHING EXTRA EXTRACT EYE FABRIC FACIAL FAJITA FALAFEL FAMILY FARM FARMS FARRO FAT FEE FENNEL FETA FETTUCCINE FIG FILLET FILTER FILTERS FINGERLING FISH FLAKES FLANK FLANNEL FLAT FLAVOR FLAVORED FLAVORS FLAX FLEECE FLOSS FLOUNDER FLOUR FLOWER FLOWERS FOAM FOIL FOLDERS FOOD FORK FORKS FORMULA FRAME FREE FRENCH FRESH FRIED FRIES FRITTATA FROSTED FROSTING FROZEN FRUIT FRUITS FUDGE FULL FUSILLI GALLON GARBAGE GARDEN GARLIC GAS GATORADE GELATIN GELATO GHEE GIFT GIN GINGER GINGERBREAD GLASS GLOVES GLUE GLUTEN GNOCCHI GOAT GOLD GOLDEN GOUDA GRADE GRAHAM GRAIN GRANNY GRANOLA GRANULATED GRAPE GRAPEFRUIT GRAPES GRATED GRAVY GREEK GREEN GREENHOUSE GREENS GRILL GRILLED GRITS GROCERY GROUND GROUPER GUACAMOLE GUAVA GUM GUMMIES GUMMY HABANERO HADDOCK HAIR HALAL HALF HALIBUT HALLOUMI HALOGEN HAM HAMMER HAND HANDLE HANGERS HARVEST HAT HAZELNUT HEADPHONES HEALTHY HEART HEARTS HEAVY HENNA HERB HERBAL HERBS HERRING HIBISCUS HICKORY HOAGIE HOISIN HOLIDAY HONEY HONEYCRISP HONEYDEW HONEYGLOW HOODIE HORSERADISH HOT HOUSEHOLD HUMMUS IBUPROFEN ICE ICEBERG ICED ICING IMPORTED INFANT INSOLES INSTANT IRISH ISLAND ITALIAN JACK JACKET JALAPENO JAM JAPANESE JAR JASMINE JEANS JELLY JERKY JICAMA JOGGERS JUICE JUICED JUICY JUMBO KABOB KALE KASHA KEFIR KERNELS KETCHUP KETTLE KEY KIDNEY KIDS KIELBASA KIMCHI KIT KITCHEN KIWI KNIFE KNIT KOMBUCHA KOREAN KOSHER LACES LADIES LAMB LAMP LARGE LASAGNA LATTE LAUNDRY LEAF LEAN LEASH LEEKS LEG LEGGINGS LEGS LEMON LEMONADE LEMONGRASS LEMONS LENTIL LENTILS LETTUCE LIGHT LIME LIMEADE LIMES LINEN LINER LINERS LINGUINE LIP LIPSTICK LIQUID LITTER LOAF LOBSTER LOLLIPOP LONG LOOSE LOTION LOW LOZENGES LUNCH LYCHEE MACARONI MACKEREL MAGAZINE MAGNESIUM MAHI MANCHEGO MANDARIN MANDARINS MANGO MANGOS MANICOTTI MAPLE MARBLE MARGARINE MARINADE MARINARA MARINATED MARKER MARKERS MARSHMALLOW MASALA MASCARA MASHED MATCHA MATTRESS MAYONNAISE MEAL MEALS MEAT MEATBALLS MEDIUM MEDJOOL MELATONIN MELON MENS MERLOT MEXICAN MICROWAVE MILD MILK MILLET MINCE MINCED MINERAL MINI MINT MISO MIX MIXED MIXER MOCHA MOCHI MOISTURIZER MOLASSES MONTEREY MOP MOUTHWASH MOZZARELLA MUESLI MUFFIN MUFFINS MUG MULTIGRAIN MULTIVITAMIN MUNG MUSCLE MUSHROOM MUSHROOMS MUSSELS MUSTARD NACHO NAIL NAILS NAPKINS NATURAL NAVEL NECTAR NECTARINE NECTARINES NEUTRAL NEW NOODLE NOODLES NOTEBOOK NUT NUTELLA NUTMEG NUTRITION NUTS NYLON OAT OATMEAL OATMILK OATS OCTOPUS OIL OKRA OLD OLIVE OLIVES OMEGA ONESIE ONION ONIONS ORANGE ORANGES OREGANO ORGANIC ORIGINAL ORZO OUNCE OUTDOOR OXFORD OYSTER PACK PACKAGE PAD PADS PAINT PAJAMA PAN PANCAKE PANEER PANKO PANTRY PANTS PAPAYA PAPER PAPRIKA PARCHMENT PARFAIT PARMESAN PARSLEY PARSNIP PASTA PASTE PASTRAMI PASTRY PATTIES PATTY PEACH PEACHES PEANUT PEANUTS PEAR PEARS PEAS PECAN PECANS PECORINO PEELED PEN PENCIL PENCILS PENNE PENS PEPPER PEPPERCORN PEPPERMINT PEPPERONI PEPPERS PERCH PERFUME PERSIMMON PERSIMMONS PESTO PET PHARMACY PICKLE PICKLES PIE PIECE PIECES PIEROGI PILLOW PINEAPPLE PINEAPPLES PINK PINTO PISTACHIO PISTACHIOS PITA PIZZA PLAIN PLANT PLANTAIN PLANTAINS PLASTIC PLATE PLATES PLATTER PLUM PLUMS POBLANO POLENTA POLISH POLLOCK POLO POLY POMEGRANATE POMEGRANATES POMELO PONZU POP POPCORN PORK PORTABELLA PORTION PORTOBELLO POT POTATO POTATOES POTS POUCH POULTRY POWDER PRAWNS PREMIUM PRESERVES PRETZEL PRETZELS PRIME PROBIOTIC PRODUCE PROMO PROMPT PROSCIUTTO PROTEIN PROVOLONE PRUNES PUDDING PULLED PUMPKIN PUREE PURIFIED PURPLE PURSE QUAKER QUESADILLA QUESO QUICHE QUINOA RADICCHIO RADISH RAGU RAINBOW RAISIN RAISINS RAMEN RANCH RAPINI RASPBERRIES RASPBERRY RAVIOLI RAW RAZOR RAZORS READY RED REDUCED REESES REFILL REGULAR RELIEF RELISH RENTAL REUSABLE RHUBARB RIB RIBBON RIBEYE RIBS RICE RICECAKE RICOTTA RIESLING RIGATONI RIPE RISOTTO ROAST ROASTED ROCKET ROD ROLL ROLLS ROMAINE ROMANO ROOT ROSEMARY ROTISSERIE ROUND RUGS RUM RUSSET RUSTIC RYE SACK SAFFRON SAGE SALAD SALAMI SALMON SALSA SALT SALTED SANDALS SANDPAPER SANDWICH SANDWICHES SANGRIA SANITIZER SARDINES SATSUMA SAUCE SAUERKRAUT SAUSAGE SCALLIONS SCALLOP SCALLOPS SCARF SCENTED SCISSORS SCONE SCREEN SCREWS SCRUB SEA SEAFOOD SEASONING SEAWEED SEEDED SEEDLESS SEEDS SELTZER SEMOLINA SERRANO SERUM SERVICE SESAME SET SHALLOT SHALLOTS SHAMPOO SHARP SHAVED SHAVING SHEETS SHELL SHELLS SHERBET SHIITAKE SHINING SHIRT SHIRTS SHOES SHORTBREAD SHORTS SHOULDER SHOWER SHREDDED SHRIMP SIDE SILICONE SINGLE SIRLOIN SKILLET SKIM SKIN SKINLESS SKIRT SLAW SLEEP SLICED SLICES SLIPPERS SLOW SMALL SMOKED SMOKY SMOOTHIE SNACK SNACKS SNAP SNEAKERS SNICKERS SOAP SOCKS SODA SOFT SORBET SOUP SOUR SOURDOUGH SOUTHERN SOY SOYMILK SPAGHETTI SPARE SPARKLING SPATULA SPEAKER SPEARMINT SPEARS SPECIAL SPICE SPICY SPINACH SPINDRIFT SPIRAL SPLENDA SPONGE SPOON SPOONS SPRAY SPREAD SPRING SPRINKLES SPROUTS SQUASH SRIRACHA STAIN STEAK STEEL STICK STICKS STIR STOCK STONE STORAGE STRAINER STRAWBERRIES STRAWBERRY STRAWS STREET STREUSEL STRING STRIPS STROMBOLI STUFFED STYLE SUCKERS SUGAR SUNFLOWER SUNSCREEN SUPREME SUSHI SWEATER SWEATSHIRT SWEET SWEETENER SWISH SWISS SWORDFISH SYRUP TABLE TABLECLOTH TABLETS TACO TAHINI TAMALE TAMARIND TANGERINE TAPE TAPIOCA TARRAGON TART TAX TEA TEARS TEMPEH TENDERLOIN TENDERS TERIYAKI THAI THERMOMETER THICK THIGH THIGHS THIN THYME TIGHTS TILAPIA TILE TIN TISSUE TISSUES TOAST TOFFEE TOFU TOILET TOMATILLO TOMATO TOMATOES TONIC TOOL TOOTHBRUSH TOOTHPASTE TOP TOPPING TORTELLINI TORTILLA TORTILLAS TOTE TOWEL TOWELETTE TOWELS TOYS TRAIL TRASH TRAVEL TREAT TREATS TRIPLE TROPICAL TROUT TRUFFLE TRUFFLES TUBE TUMBLER TUNA TURKEY TURMERIC TURNIP TURNIPS TYLENOL UDON UMBRELLA UNBLEACHED UNDERWEAR UNSALTED UNSCENTED UNSWEETENED VANILLA VEAL VEGAN VEGETABLE VEGETABLES VEGGIE VELVET VENISON VERMICELLI VEST VINAIGRETTE VINEGAR VITAMIN VODKA WAFER WAFFLE WAFFLES WALNUT WALNUTS WASABI WASH WATER WATERCRESS WATERMELON WHEAT WHEY WHIPPED WHISK WHITE WHITENING WHOLE WICKS WILD WILDFLOWER WINDEX WINE WINGS WINTER WIPES WOMENS WOOD WOOL WRAP WRAPPING WRAPS WRENCH YAMS YEAST YELLOW YOGURT YUCCA ZATAR ZITI ZUCCHINI ZUCCHINIS').split(' '));
  // letters that print or photograph alike cost less to swap
  const LOOK = {}; for (const g of ['O0QDC', 'IL1TJ', 'B8RE', 'S5', 'EFC', 'UVWY', 'MNHW', 'A4', 'Z2', 'G6C', 'KXR', 'PRF', 'TY', '3B', 'AR', 'OU']) for (const a of g) for (const b of g) if (a !== b) (LOOK[a] = LOOK[a] || {})[b] = 1;
  // how different two words are, up to max. alt: for each letter of a, what else the reader thought it could be
  function apart(a, b, max, alt) {
    if (Math.abs(a.length - b.length) > max + 0.5) return 99;
    let prev = new Float64Array(b.length + 1), cur = new Float64Array(b.length + 1); for (let j = 1; j <= b.length; j++) prev[j] = prev[j - 1] + (j === 1 ? 0.6 : 1);   // a first letter off the edge of the photo
    for (let i = 1; i <= a.length; i++) {
      cur[0] = i; let low = i; const la = LOOK[a[i - 1]], o = alt && alt[i - 1];
      for (let j = 1; j <= b.length; j++) {
        // a letter it was sure of costs more to change; an unsure first one, at the edge of the paper, a little less
        const c = b[j - 1], like = la && la[c]; let sw = a[i - 1] === c ? 0 : !alt ? (like ? 0.55 : 1) : o ? (like ? 0.5 : i === 1 ? 0.85 : 1) : like ? 0.7 : 1.15;
        if (sw && o) for (let k = 0; k < 4; k += 2) if (o[k] && o[k].toUpperCase() === c) sw = Math.min(sw, 0.12 + 0.22 * -Math.log(Math.max(1e-4, o[k + 1])));
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + sw); if (cur[j] < low) low = cur[j];
      }
      if (low > max) return 99; [prev, cur] = [cur, prev];
    }
    return prev[b.length];
  }
  // w: {t, c, alt}. A clear word is left alone; an unsure one that is nearly a known word becomes that word.
  function settle(w, known) {
    const m = w.t.match(/^([^A-Za-z0-9]*)([A-Za-z0-9'"!|]{3,})([^A-Za-z0-9]*)$/);
    // read clearly, but its first letter is missing: off the edge of the paper or the photo ("ERSIMMON")
    if (m && w.c >= 98.5 && m[2].length >= 5 && /^[A-Z]+$/.test(m[2]) && !WORDS.has(m[2]) && !(known && known.has(m[2]))) { const whole = [...WORDS].filter((k) => k.length === m[2].length + 1 && k.endsWith(m[2])); if (whole.length === 1) return m[1] + whole[0] + m[3]; }
    if (!m || w.c >= 98.5 || /\d{3}/.test(m[2]) || letters(m[2]) < m[2].length * 0.6) return w.t;
    const up = m[2].toUpperCase().replace(/[^A-Z0-9]/g, ''), n = up.length; if (n < 3 || WORDS.has(up) || (known && known.has(up))) return w.t;
    const alt = w.alt ? w.alt.filter((_, i) => i >= m[1].length && i < m[1].length + m[2].length && /[A-Za-z0-9]/.test(w.t[i])) : null; if (n < 4 && !alt) return w.t;
    const max = n < 4 ? 0.5 : Math.min(2.2, n * (w.c < 85 ? 0.24 : 0.18)); let best = null, bd = max + 1e-9, tie = false;
    const look = (k, bonus) => { if (k.length < 3 || (n < 4 && k.length !== n) || Math.abs(k.length - n) > 2) return; const d = apart(up, k, max + bonus, alt) - bonus; if (d < bd - 1e-9) { bd = d; best = k; tie = false; } else if (best && k !== best && Math.abs(d - bd) < 1e-9) tie = true; };
    if (known) for (const k of known) look(k, 0.2); for (const k of WORDS) if (n < 4 || k.length > 3) look(k, 0); for (const k in ABBR) if (k.length > 2) look(k, 0);
    if (!best || tie) return w.t;
    return m[1].replace(/["']/g, '') + (/[a-z]/.test(m[2]) && !/^[A-Z]{2}/.test(m[2]) ? best[0] + best.slice(1).toLowerCase() : best) + m[3];
  }

  // ---------- rows into a receipt ----------
  // stores, and how their names show up in print (short names only count as whole words near the top)
  const STORES = [
    ['Harris Teeter', 'harristeeter yourneighborhoodmarket vicsavings viccustomer'], ['Costco', 'costco costcowholesale'], ['Sprouts', 'sprouts sproutsfarmersmarket'], ['Lotte Mart', 'lottemart lotteplaza lottemarket lottema LOTTE'],
    ["MOM's Organic Market", 'momsorganicmarket MOM'], ['Food Lion', 'foodlion talktofoodlion'], ['Giant', 'giantfood GIANT'], ['Safeway', 'safeway'], ['Whole Foods', 'wholefoods wholefoodsmarket'], ["Trader Joe's", 'traderjoes'], ['Walmart', 'walmart'], ['Target', 'TARGET targetcom'],
    ['Aldi', 'ALDI'], ['Wegmans', 'wegmans'], ['H Mart', 'HMART'], ['Patel Brothers', 'patelbrothers patelbros'], ['CVS', 'cvspharmacy CVS'], ['Walgreens', 'walgreens'], ['Rite Aid', 'riteaid'], ['Kroger', 'kroger'], ['Lidl', 'LIDL'], ['Publix', 'publix'], ['Shoppers', 'shoppersfood'], ['Weis Markets', 'weismarkets'],
    ['ShopRite', 'shoprite'], ['Stop & Shop', 'stopandshop stopshop'], ['Meijer', 'meijer'], ['H-E-B', 'HEB'], ['Great Wall', 'greatwallsupermarket'], ['99 Ranch', 'ranchmarket'], ['Home Depot', 'homedepot'], ["Lowe's", 'LOWES lowescom'], ['Ace Hardware', 'acehardware'], ['IKEA', 'IKEA'], ['Best Buy', 'bestbuy'], ['Staples', 'staples'],
    ['Amazon', 'amazon amazonfresh'], ['Dollar Tree', 'dollartree'], ['Dollar General', 'dollargeneral'], ['Family Dollar', 'familydollar'], ['Five Below', 'fivebelow'], ["Sam's Club", 'samsclub'], ["BJ's", 'bjswholesale'], ['HomeGoods', 'homegoods'], ['TJ Maxx', 'tjmaxx'], ['Marshalls', 'marshalls'], ['Ross', 'rossdressforless'], ['Burlington', 'burlington'],
    ["Kohl's", 'kohls'], ["Macy's", 'macys'], ['Nordstrom', 'nordstrom'], ['Old Navy', 'oldnavy'], ['Sephora', 'sephora'], ['Ulta', 'ultabeauty'], ['Michaels', 'michaelsstores'], ['Petco', 'PETCO'], ['PetSmart', 'petsmart'], ['AutoZone', 'autozone'], ["Dick's", 'dickssporting'], ['GameStop', 'gamestop'], ['Barnes & Noble', 'barnesnoble'],
    ['Starbucks', 'starbucks'], ["Dunkin'", 'DUNKIN dunkindonuts'], ["McDonald's", 'mcdonalds'], ['Chipotle', 'chipotle'], ['Chick-fil-A', 'chickfila'], ['Panera', 'panera panerabread'], ['Subway', 'SUBWAY'], ["Wendy's", 'wendys'], ['Burger King', 'burgerking'], ['Taco Bell', 'tacobell'], ['Five Guys', 'fiveguys'], ["Domino's", 'dominos'], ['Popeyes', 'popeyes'], ['Cava', 'CAVA'], ['Olive Garden', 'olivegarden'], ['IHOP', 'IHOP'],
    ['Wawa', 'WAWA'], ['Sheetz', 'SHEETZ'], ['7-Eleven', '7eleven'], ['Shell', 'SHELL'], ['Exxon', 'EXXON'], ['Sunoco', 'SUNOCO'],
  ].map(([n, h]) => [n, h.split(' ')]);
  const ABBR = { ORG: 'Organic', ORGANC: 'Organic', ORNG: 'Orange', SWT: 'Sweet', GRD: 'Grade', WHT: 'White', LG: 'Large', BNLS: 'Boneless', SKNLS: 'Skinless', CHKN: 'Chicken', CHK: 'Chicken', BRST: 'Breast', PRTN: 'Portion', NPR: '', VP: '', FL: '', HT: '', BLK: 'Black', GRN: 'Green', YLW: 'Yellow', BNNA: 'Banana', BNNAS: 'Bananas', TOM: 'Tomato', POT: 'Potato', CRM: 'Cream', CHS: 'Cheese', MLK: 'Milk', WHL: 'Whole', VEG: 'Vegetable', FRZ: 'Frozen', PK: 'Pack', CT: 'Count', OZ: 'oz', LB: 'lb', EA: '', CUCS: 'Cucumbers', SDLS: 'Seedless', SEEDLSS: 'Seedless', CHOC: 'Chocolate', CNDY: 'Candy', THGH: 'Thigh', THGHS: 'Thighs', GRK: 'Greek', YGRT: 'Yogurt', PLN: 'Plain', BUN: 'Bunch', OG: 'Organic', NF: 'Nonfat', FF: 'Fat free', LF: 'Low fat', GF: 'Gluten free', BTR: 'Butter', BTTR: 'Butter', KSHR: 'Kosher', CRSE: 'Coarse', SSALT: 'Sea salt', ASST: 'Assorted', ASSTD: 'Assorted', CHED: 'Cheddar', MOZZ: 'Mozzarella', PARM: 'Parmesan', SHRD: 'Shredded', SHRED: 'Shredded', SLCD: 'Sliced', SMKD: 'Smoked', SPNCH: 'Spinach', STRWB: 'Strawberry', STRAWB: 'Strawberry', TRKY: 'Turkey', TKY: 'Turkey', SAUSG: 'Sausage', VANL: 'Vanilla', VNLA: 'Vanilla', WTR: 'Water', JCE: 'Juice', DRSG: 'Dressing', PPR: 'Pepper', TWLS: 'Towels', UNSWT: 'Unsweetened', AVO: 'Avocado', CUC: 'Cucumber', CUKE: 'Cucumber', MUSH: 'Mushrooms', BROC: 'Broccoli', CAUL: 'Cauliflower', LETT: 'Lettuce', TOMS: 'Tomatoes', PNUT: 'Peanut', PNT: 'Peanut', CHOCO: 'Chocolate' };
  const MONTHS3 = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  // marks beside the receipt come back as words too: keep the column the clear words span
  function cleanWords(lines) {
    const all = lines.flat(), alnum = (t) => (t.match(/[A-Za-z0-9]/g) || []).length, anchors = all.filter((w) => w.c >= 80 && alnum(w.t) >= 2);
    if (anchors.length < 8) return lines;
    const q = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))]; }, hMed = q(anchors.map((w) => w.y1 - w.y0), 0.5);
    const lo = q(anchors.map((w) => w.x0), 0.02) - 1.5 * hMed, hi = q(anchors.map((w) => w.x1), 0.98) + 1.5 * hMed;
    return lines.map((ws) => ws.filter((w) => { const cx = (w.x0 + w.x1) / 2, h = w.y1 - w.y0; if (cx < lo || cx > hi || h < hMed * 0.4) return false; if (h > hMed * 2.2 && w.c < 60) return false; return w.c >= 45 || /\d[.,]\d{2}/.test(w.t); }));
  }
  const normLine = (l) => l.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[“”„«»]/g, '"').replace(/[‘’`´]/g, "'").replace(/[—–−]/g, '-').replace(/[|¦]/g, ' ').replace(/(?:\b(?:USD|CAD|AUD|NZD|SGD|HKD|MYR|EUR|GBP|PHP|INR|RM|Rs)\.?|[£€¥₹])\s?(?=\$?\s?-?[\d.]*\d[.,]\s?\d{2})/gi, '$').replace(/([A-Za-z])(?:RM|USD)(?=\s?-?\d[\d.]*[.,]\d{2})/g, '$1 $').replace(/\$\s?\$/g, '$').replace(/×/g, 'x').replace(/\s+/g, ' ').trim();

  // money amounts on a line, left to right: "12.34", "$12.34", "S12.34", "3.00-A", "-4.00"
  function amounts(line) {
    const out = [], re = /(-\s?)?(\$\s?|\bS(?=\d))?(\d{1,4})\s?[.,]\s?(\d{2})(?!\d)(\s?-(?!\d|\.)|-(?=8(?![\d.,])))?/g; let m;
    while ((m = re.exec(line))) {
      const s = m.index, e = s + m[0].length, before = line[s - 1] || ' ', after = line.slice(e);
      if (/[\d.,]/.test(before) || /^[.,/]\d/.test(after) || /^\s?(lb|1b|ib|kg|oz|%|\/\s?(lb|1b|ib|kg|b\b))/i.test(after)) { re.lastIndex = s + 1; continue; }
      out.push({ v: (m[1] || m[5] ? -1 : 1) * Number(`${m[3]}.${m[4]}`), s, e, trail: !!m[5] });
    }
    return out;
  }
  // slips in the price at the end of an item line: "B.O3TF" -> "8.03TF", "7:61" -> "7.61", "299TF" -> "2.99TF"
  // (the point didn't print), "5.998 E" -> "5.99 E" (the flag ran into the price)
  const FLAGS = '(?:T\\s?[1I]?\\s?F|TIF|TF|TT|B|A|E|N|NP|X)';
  const END_PRICE = new RegExp(`(^|\\s)(\\$?)([\\dOBSIlZ]{1,4})\\s?[.,:]\\s?([\\dOBSIlZ]{2})(?=\\s*(?:-|${FLAGS})?\\b\\s*\\S{0,3}\\s*$)`, 'i');
  const NO_POINT = new RegExp(`(^|\\s)(\\$?)(\\d{1,2})(\\d{2})(?=\\s?${FLAGS}\\b\\s*\\S{0,3}\\s*$)`, 'i');
  const DIGIT = { O: '0', o: '0', B: '8', S: '5', I: '1', l: '1', Z: '2' };
  function fixDigits(line) {
    if (letters(line) < 3) return line;
    let m = line.match(/^(.*[A-Za-z].*\s)(\$?\d{1,3}\.\d{2})[0-9](\s*[A-Z*]{0,2}\s*[A-Z*]?)$/); if (m && !/[@/]|\bgal|\blb/i.test(line)) return `${m[1]}${m[2]}${m[3]}`;
    if (/\b(date|time)\b|\d\s?[ap]m\b/i.test(line)) return line;
    m = line.match(END_PRICE);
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
    const line = fixDigits(line0), all = amounts(line);
    for (let i = all.length - 1; i >= 0; i--) { const a = all[i], tail = line.slice(a.e).trim(); if (tail.length <= 16 && !/\d{3,}/.test(tail)) return { v: a.v, name: line.slice(0, a.s).trim(), tail, trail: a.trail }; }
    let m = line.match(/\$\s?(\d{1,3}) (\d{2})(?!\d)\s*(\S{0,6})\s*$/); // "$2 99": the point didn't come through
    if (m) return { v: Number(`${m[1]}.${m[2]}`), name: line.slice(0, m.index).trim(), tail: m[3] };
    // "8.9 TF", "$4.6 T1F": a price that lost its last digit, still followed by the item's tax flags
    m = line.match(/(^|\s)\$?(\d{1,3})[.,](\d)['"°]?\s*(T\s?[1I]?\s?F|TIF|TF|B|A|E|F|N)\b\s*\S{0,3}\s*$/i);
    if (m && letters(line.slice(0, m.index)) >= 3) return { v: Number(`${m[2]}.${m[3]}0`), name: line.slice(0, m.index).trim(), tail: m[4], rough: true };
    return null;
  }

  const LB = '(?:lb|1b|ib|kg)', AT = '[@©€]', EACH = /\s\d{1,3}\s*[@©€xX]\s*\$?\s*\d+[.,]\d{2}\b/;
  const RX = {
    weight: new RegExp(`\\b${LB}s?\\s*(?:${AT}|[0OoGQe]\\s)\\s*\\$?\\s*\\d|${AT}\\s*\\$?\\s*\\d+\\s?[.,]\\s?\\d{2}\\s*\\/\\s*(?:${LB}|b)\\b|\\d[.,]\\d+\\s*(?:${LB}|\\|b)\\b.*\\/\\s*(?:${LB}|b)\\b|^\\W*\\d+\\s?[.,]\\s?\\d+\\s*\\)?\\s*(?:\\([^)]*\\)?\\s*)?${LB}\\b|\\d[.,]\\d{2}\\s*\\/\\s*${LB}\\b`, 'i'),
    rate: new RegExp(`\\/\\s*(?:${LB}|b|oz|ea)\\b`, 'i'),
    qty: /^\W{0,3}(?:[A-Z]{1,3}\s+)?\d{1,3}\s*(?:[@©€xX]|[0OoGQ](?=\s*\$?\s*\d))\s*\$?\s*\d{1,4}[.,]\s?\d{2}/i,
    youPay: /pr[il1]ce\s*you\b|\byou\s*pa[yv]\b|r[il1]ce\s*you\s*pa|^\W*(\S\s)?pr[il1]ce\b/i,
    tax: /\btax\b|\bt[ae][xk]\s*\d|^\W*t?a[xk]\b|\bhst\b|\bgst\b|\bvat\b/i,
    taxSkip: /taxable|exempt|non\s*-?\s*tax|pre\s*-?\s*tax|tax\s*report|tax\s*id|tax\s*inv|\bbag\b|carry\s*out/i,
    totalTax: /total\s*ta[xk]/i,
    // "Total incl. tax 26.10" is a total; "tax included in total 1.48" is only information
    taxIn: /\b(?:t[o0]t\w*|am(?:oun)?t|net)\b.*(\b[il1]n[cdgq][l1i]?\b|\binclu\w*|\bwith\b|\bw\/|\bafter\b).*(\btax|\bgst|\bvat|\bhst)|\bt[o0]t\w*\b.*\b(tax|gst|vat|hst)\W*[il1]ncl|\bafter\s*tax\b|\btax\s*[il1]ncl\w*.*\btotal\b/i, taxInfo: /(\btax|\bgst|\bvat|\bhst)\b.*\b[il1]nclu\w*(\s*(in|above)\b.*)?|\bincludes\b.*\b(tax|gst|vat|hst)\b/i, taxOut: /\bt[o0]t\w*\b.*\b(exc\w*|before|without|w\/o)\b/i,
    rounding: /\bround(ing|ed|\s*(off|adj))/i,
    sub: /\bs[ub]\w?\s*["'-]?\s*t[o0]t|\b\w{1,3}t\s*sales\b|\bn\w{0,2}\s+sales\b|merchandise\s*total/i,
    total: /\btotals?\b|\bbalance\b|\bdue\b|\btot\b|\bto\s*(be\s*)?(pay|paid)\b|\bnet\s*(am(oun)?t|payable)\b|\bam(oun)?t\W*(due|payable|owed|owing)\b/i,
    notTotal: /sav|coupon|discount|number|\bitems?\b|\bsold\b|point|reward|\bsub|count|annual|\bbag\b|markdown|suppl|tender|accepted|t[o0]ta[l1i]?\s*(paid|cash|payment)|paid\s*total|\bqty\b|quantity|previous|owed\s*before/i, final: /payable|grand|\bnet\b|\bdue\b|\bto\s*(be\s*)?(pay|paid)\b|after\s*adj/i,
    pay: /\bvi[s5][a-z4]{0,2}\b|master\s*card|\bmaster\b|\bmc\b|\bamex\b|american\s*express|discover|\bdebit\b|\bcredit\b|\bcash\b|\bebt\b|\bcharge\b(?!.*[A-Z]{4,}.*[A-Z]{4,})|tender|\bam(oun)?t\b|wallet|\bpaid\b|payment|\busd\b|accepted|received/i,
    change: /\bchange\b(?!\s*(of|the|your|filter|oil))|\bchg\b|cash\s*back/i,
    info: /sav(e|ing)|coupons?\b|discounts?\b|points?\b|mark\s*:?\s*down|\b\W?[a-z]{1,4}\W?k?\s?down\b|reg\.?\s*price|\bauth|approv|\bref\b|ref\s*#|\baid\b|\btc\b|\brrn\b|\bmid\b|\btid\b|terminal|sequence|invoice|account|items?\s*sold|number\s*of|item\s*count|survey|thank|www|\.com|customer|manager|store\s*#|phone|cashier|receipt\s*#|member|\bvic\b|fuel|redeem|expir|entry\s*method|\bmode\b|\btvr\b|\biad\b|\btsi\b|\barc\b|balance\s*:|\bchange\b|you\s*saved|year\s*to\s*date|\bdate\b|\btime\b|\btare\b/i,
    extra: /\bbag\b|bottle|deposit|donation|\bcrv\b|\btip\b|gratuity|delivery|service\s*(fee|charge)/i,
    coupon: /^\W*(sc|cpn|coupon|disc(ount)?)\b/i,
    head: /^\W*(produce|grocery|dairy|deli|bakery|meat|poultry|fish|seafood|frozen|frozen\s*\/\s*dairy|service\s*center|crv|donations|bulk|floral|health|beauty|savings|vitamins|household|general|beverages?|snacks?|liquor|beer|wine|tax\s*(paid|report)|voided\s*item)\W*$/i,
  };
  // the words that say what a line is, repaired: "TITAL SALES", "\"OTAL", "Bilance", "laster"
  const KEYS = ['SUBTOTAL', 'TOTAL', 'BALANCE', 'MASTERCARD', 'MASTER', 'AMOUNT', 'CHANGE', 'CREDIT', 'SAVINGS', 'SAVING', 'COUPONS', 'COUPON', 'DISCOUNT', 'DISCOUNTS', 'CUSTOMER', 'POINTS', 'MARKDOWN', 'PURCHASE', 'TENDERED', 'NUMBER', 'PAYMENT', 'CASHIER', 'MANAGER'];
  const REAL = new Set(['LUMBER', 'PINTS', 'PAINT', 'PAINTS', 'PLASTER', 'CUMBER', 'JOINTS', 'TOTES', 'BUTTER', 'OYSTER', 'CHARGE', 'ORANGE', 'POINT', 'TOTAL', 'LOCAL', 'PETAL', 'METAL', 'COASTER', 'EASTER', 'TOASTER', 'MASTERS', 'CREDITS']);
  function fixKeys(line) {
    return line.replace(/["']?[A-Za-z0-9]{4,}/g, (w) => {
      if (/\d{2}/.test(w) || letters(w) < 3) return w;
      const up = w.replace(/["']/g, '').toUpperCase().replace(/0/g, 'O').replace(/1/g, 'I').replace(/4/g, 'A').replace(/5/g, 'S').replace(/8/g, 'B'); if (KEYS.includes(up)) return up;
      if (WORDS.has(up) || REAL.has(up)) return w;
      let best = null, bd = 99; for (const k of KEYS) { const max = k.length >= 8 ? 2 : k.length >= 5 ? 1 : 0.6, d = apart(up, k, max); if (d <= max && d < bd) { bd = d; best = k; } }
      return best || w;
    });
  }

  // "BNLS" and "BNIS" are both boneless: what an abbreviation stands for, one look-alike letter forgiven
  function longFor(w) {
    const k = w.replace(/[^A-Za-z]/g, '').toUpperCase(); if (Object.hasOwn(ABBR, k)) return ABBR[k]; if (k.length < 4 || WORDS.has(k)) return w;
    const near = Object.keys(ABBR).filter((a) => { if (a.length !== k.length) return false; let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== k[i]) { n++; if (!(LOOK[a[i]] && LOOK[a[i]][k[i]])) return false; } return n <= 2; }); return near.length === 1 ? ABBR[near[0]] : w;
  }
  function cleanName(raw) {
    let s = ` ${raw} `
      .replace(/code\s*:?\s*\d+/ig, ' ').replace(/\d+\s?[.,]\s?\d+\s*(\([^)]*\))?\s*(lb|1b|ib|kg)s?\b.*$/i, ' ').replace(/[|_~^`"{}<>[\]\\©®°«»§¥€£=]/g, ' ')
      .replace(/\s\/\s?\d+/g, ' ').replace(/\b\d{4,}\b/g, ' ').replace(/\b\d{6,}[A-Z]?\b/g, ' ').replace(/\s\$\s?/g, ' ').replace(/(\d)\s?0z\b/gi, '$1 oz').replace(/(\d)oz\b/gi, '$1 oz').replace(/\b(\d{1,2})#(?=\s)/g, '$1 lb').replace(/\bBAG [T7]?AX\b/i, 'BAG TAX').replace(/\b([A-Z])\s+(?=\1[A-Z]{2,})/g, '').replace(/\s+/g, ' ').trim();
    s = s.replace(/^((WT|MT|VT|SC|MR|PC|NP|TF|RX|FX|[A-Z]?\d{1,3}|[A-Z]\d{3,}|\S|\*+|#+|-+|\.+)\s+)+(?=\S{2})/i, '').replace(/(\s+(PC|NP|TF|T|F|N|B|A|E|X|W|WM|EA|\*+|-+|\.+))+$/i, '');
    let ws = s.split(' ').filter(Boolean);
    // receipts print in capitals: lower-case scraps at either end come from something else in the photo
    const caps = ws.filter((w) => /[A-Z]/.test(w) && !/[a-z]/.test(w)).length;
    if (caps >= 2 && caps >= ws.length * 0.6) { while (ws.length && /[a-z]/.test(ws[0])) ws = ws.slice(1); while (ws.length && /[a-z]/.test(ws[ws.length - 1])) ws = ws.slice(0, -1); }
    ws = ws.map((w) => (w.length <= 7 ? longFor(w) : w)).filter(Boolean);
    if (ws.length > 1 && /^lb$/i.test(ws[ws.length - 1]) && !/^[\d.]+$/.test(ws[ws.length - 2])) ws.pop();      // "BEET LB": sold by the pound
    s = ws.join(' ').replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9)%]+$/g, '').toLowerCase().replace(/\b([a-z]+)\s+\1\b/g, '$1').replace(/\s+/g, ' ').trim();
    return s ? s[0].toUpperCase() + s.slice(1) : '';
  }

  // smallest edit distance between pat and any stretch of txt (Sellers' algorithm)
  function fuzzyFind(pat, txt) {
    const m = pat.length; let prev = new Array(m + 1), cur = new Array(m + 1), best = m, at = -1;
    for (let i = 0; i <= m; i++) prev[i] = i;
    for (let j = 1; j <= txt.length; j++) { cur[0] = 0; for (let i = 1; i <= m; i++) cur[i] = Math.min(prev[i] + 1, cur[i - 1] + 1, prev[i - 1] + (pat[i - 1] === txt[j - 1] ? 0 : 1)); if (cur[m] < best) { best = cur[m]; at = j; } [prev, cur] = [cur, prev]; }
    return { d: best, at };
  }
  function findStore(lines, tall) {
    const head = lines.slice(0, 5).join(' ').toLowerCase().replace(/[^a-z0-9]/g, '');
    const flat = lines.join(' ').toLowerCase().replace(/[^a-z0-9]/g, ''), top = lines.slice(0, 6).map((l) => l.replace(/[^A-Za-z0-9 ]/g, '')), words = new Set(top.flatMap((l) => [...l.toUpperCase().split(' '), l.toUpperCase().replace(/ /g, '')])); let best = null;
    for (const [store, hints] of STORES) for (const h of hints) {
      let d = 0, at;
      if (/[A-Z]/.test(h)) { if (!words.has(h)) continue; at = 40; }   // a short name: a whole word near the top
      else { at = flat.indexOf(h); if (at < 0) { if (h.length < 7) continue; ({ d, at } = fuzzyFind(h, h.length < 10 ? head : flat)); if (d > (h.length < 12 ? 1 : Math.floor((h.length - 1) / 4))) continue; } }
      const score = d / h.length + (at / Math.max(1, flat.length)) * 0.05 + (/[A-Z]/.test(h) ? 0.04 : 0); if (!best || score < best.score) best = { store, score };
    }
    if (best) return best.store;
    // no known store: the line near the top that looks most like a name, which is often the biggest print
    let pick = null; const mid = tall ? [...tall].sort((x, y) => x - y)[tall.length >> 1] : 0;
    for (let i = 0; i < Math.min(8, lines.length); i++) {
      const l = lines[i].replace(/\(.*?(\)|$)/g, ' ').replace(/\b(sdn|bhd|s\/?b|llc|l\.l\.c|inc|corp|co|ltd|limited|plc|pty|gmbh)\b\.?/gi, ' ').replace(/\s[#*]?\s?\d{2,}\s*$/, ' ').replace(/^\W+|[\s,.\-:#]+$/g, '').replace(/\s+/g, ' ').trim(), n = letters(l);
      if (n < 3 || n < l.replace(/\s/g, '').length * 0.6 || !/[A-Za-z]{2}/.test(l) || /^\d{5}\s/.test(l)) continue;
      if (/\d{3}\D{0,3}\d{3,4}|\b(st|street|rd|road|dr|drive|ave|avenue|blvd|boulevard|hwy|highway|pkwy|ln|lane|ct|suite|ste|unit|floor|flr|level|lot|jalan|jln|jin|taman|mall|plaza)\b\.?|^\W*(no|p\.?o)\b|\b[A-Z]{2}\s+\d{5}\b|\b(tel|phone|fax|email|www|http|gst|vat|abn|ein|reg|hours|open|welcome|thank|receipt|invoice|order|table|server|guest|cashier|clerk|register|terminal|date|time|sale|sales|total|subtotal|tax|qty|description|customer|copy|counter|company\s*no|co\.?\s*no|biz|dine|take\s?out|to\s?go|duplicate|posted|paid|visa|manager|store\s*#?)\b|^\W*cash\W*$|\.com|@/i.test(l)) continue;
      const score = 3 - i * 0.55 + (mid ? Math.min(2, Math.max(0, tall[i] / mid - 1) * 2.4) : 0) + (/^[A-Z0-9 .,'&\-]+$/.test(l) || /^([A-Z][\w'&.\-]*\s?)+$/.test(l) ? 0.6 : -0.4) + (lineAmount(lines[i]) ? -3 : 0) + (n < 5 ? -0.6 : 0)
        + (/\b(sdn|bhd|s\/b|llc|l\.l\.c|inc|corp|ltd|limited|plc|pty|gmbh)\b/i.test(lines[i]) ? 1.3 : 0) + (/\b(shop|store|market|mart|supermarket|cafe|coffee|restaurant|grill|kitchen|pizza|pizzeria|bakery|deli|diner|bistro|bar|pub|pharmacy|hardware|foods?|grocery|grocer|farms?|books?|stationery|salon|cleaners|auto|gas|fuel|liquor|wine|wines|hotel|inn|enterprise|trading|cent(er|re)|co|company|outlet|boutique|florist|garden|toys|pets?|sports?|spa|gym)\b/i.test(l) ? 0.8 : 0);
      if (!pick || score > pick.score) pick = { score, l };
    }
    if (pick && pick.score > 0.4) return pick.l.toLowerCase().replace(/(^|[\s&\-/.])[a-z]/g, (c) => c.toUpperCase()).replace(/\b(Bbq|Tv|Usa|Ii|Iii|Diy)\b/g, (c) => c.toUpperCase());
    return '';
  }

  function findDate(text, today) {
    const num = (s) => +s.replace(/[OCQD]/g, '0').replace(/[IL|]/g, '1').replace(/Z/g, '2').replace(/S/g, '5').replace(/B/g, '8').replace(/G/g, '6');
    const t = text.toUpperCase().replace(/[\dOIL|]{1,2}[/\-.][\dOIL|]{1,2}[/\-.][\dOIL|]{2,4}/g, (m) => m.replace(/O/g, '0').replace(/[IL|]/g, '1')), now = today ? new Date(today + 'T12:00:00') : new Date();
    const max = new Date(now.getTime() + 36 * 3600e3), min = new Date(now.getTime() - 3 * 365 * 86400e3), found = new Map();
    const add = (y, mo, d, at) => {
      const ls = t.lastIndexOf('\n', at) + 1, le = t.indexOf('\n', at), row = t.slice(ls, le < 0 ? undefined : le), onDate = /DATE/.test(row); if (/(\bEXP\w*|\bVALID\w*|\bSINCE|\bBIRTH\w*|\bDOB|\b(RETURN|REFUND)\w*\s*(BY|BEFORE|UNTIL)|BEST BEFORE|\bUNTIL|\bTHRU|\bTHROUGH)(\s*DATE)?[^\d]{0,6}$/.test(t.slice(ls, at))) return false;
      if (y < 100) y += 2000; if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
      const dt = new Date(y, mo - 1, d, 12); if (dt.getMonth() !== mo - 1 || dt > max || dt < min) return false;
      const k = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`, o = found.get(k) || { k, n: 0, at, age: (now - dt) / 86400e3 }; o.n += onDate ? 1.5 : 1; found.set(k, o); return true;
    };
    let m;
const slash = /\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}(?!\d)|20\d{2}(?=\d{1,2}:\d)|\d{2}(?!\d))/g, nums = [...t.matchAll(slash)].map((x) => [+x[1], +x[2], +x[3], x.index]);
    // month first, unless this receipt shows it writes the day first (a 13th or later in front, or another country's tax or money)
    const dayFirst = nums.some(([p, q]) => p > 12 && p <= 31 && q <= 12) || (!nums.some(([p, q]) => q > 12 && p <= 12) && /£|€|\bVAT\b|\bGST\b|\bSDN\b|\bPTY\b|\bABN\b/.test(t));
    for (const [p, q, y, at] of nums) if (dayFirst) add(y, q, p, at) || add(y, p, q, at); else add(y, p, q, at) || add(y, q, p, at);
    // "3003/2018": one of the slashes didn't come through
    const glued = /\b(\d{2})(\d{2})[/\-.](20\d{2})(?!\d)|\b(\d{2})[/\-.](\d{2})(20\d{2})(?!\d)|\b(\d{2})(\d{2})(20\d{2})(?=\s+\d{1,2}:\d{2})/g; while ((m = glued.exec(t))) { const p = +(m[1] || m[4] || m[7]), q = +(m[2] || m[5] || m[8]), y = +(m[3] || m[6] || m[9]); if (dayFirst || p > 12) add(y, q, p, m.index); else add(y, p, q, m.index); }
    const iso = /\b(20\d{2})[/\-.](\d{1,2})[/\-.](\d{1,2})(?!\d)/g; while ((m = iso.exec(t))) add(+m[1], +m[2], +m[3], m.index);
    const mon = MONTHS3.join('|'), D = '[\\dOCQDILZSBG]';
    const mdy = new RegExp(`\\b(${mon})[A-Z]*[\\s\\-.]*(${D}{1,2})[\\s\\-,.']*([2Z]${D}{3})\\b`, 'g'); while ((m = mdy.exec(t))) add(num(m[3]), MONTHS3.indexOf(m[1]) + 1, num(m[2]), m.index);
    const dmy = new RegExp(`\\b(\\d{1,2})[\\s\\-./]*(${mon})[A-Z]*[\\s\\-./,']*(20\\d{2}|\\d{2})(?![\\d:])`, 'g'); while ((m = dmy.exec(t))) add(+m[3], MONTHS3.indexOf(m[2]) + 1, +m[1], m.index);
    // seen more often wins; a faded year usually makes a receipt look a year old
    const w = (o) => o.n - (o.age > 330 ? 1.2 : o.age > 150 ? 0.3 : 0), all = [...found.values()].sort((a, b) => w(b) - w(a) || a.at - b.at);
    return all.length ? all[0].k : null;
  }

  // A return deadline printed on the receipt: "RETURN BY 01/15/2027", or "returns within 90 days".
  function findReturn(lines) {
    const t = lines.join('\n').toUpperCase().replace(/[\dOIL|]{1,2}[/\-.][\dOIL|]{1,2}[/\-.][\dOIL|]{2,4}/g, (m) => m.replace(/O/g, '0').replace(/[IL|]/g, '1')), pad = (n) => String(n).padStart(2, '0');
    let m = t.match(/RETURN[A-Z]*\s*(?:BY|BEFORE|UNTIL|THROUGH|DATE|DEADLINE|ELIGIBLE (?:THROUGH|UNTIL|BY))\s*[:#.\-]?\s*(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})(?!\d)/);
    if (m) { let y = +m[3]; if (y < 100) y += 2000; const mo = +m[1], d = +m[2], dt = new Date(y, mo - 1, d, 12); if (mo >= 1 && mo <= 12 && dt.getMonth() === mo - 1) return { returnBy: `${y}-${pad(mo)}-${pad(d)}` }; }
    m = t.match(/(?:RETURN|REFUND|EXCHANGE)[\s\S]{0,80}?WITHIN\s+(\d{1,3})\s*DAYS/) || t.match(/WITHIN\s+(\d{1,3})\s*DAYS[^\n]{0,60}?(?:RETURN|REFUND|EXCHANGE)/) || t.match(/\b(\d{1,3})[\- ]DAY\s+(?:RETURN|REFUND|MONEY[\- ]BACK|EXCHANGE)/);
    if (m) { const n = +m[1]; if (n >= 7 && n <= 365) return { returnDays: n }; }
    return {};
  }

  // opts.lines: the words read, [[{t, c, x0, y0, x1, y1}, ...], ...] one list per printed row
  // The answer's `sure` is true when the items and tax add up to the printed total.
  function parseReceipt(text, opts = {}) {
    const rows = opts.lines && opts.lines.length ? cleanWords(opts.lines) : null, known = opts.known;
    const high = (ws) => { const v = ws.map((w) => w.y1 - w.y0).sort((a, b) => a - b); return v[v.length >> 1] || 0; };
    const got = (rows ? rows.map((ws) => [normLine(ws.map((w) => settle(w, known)).join(' ')), high(ws)]) : String(text || '').split('\n').map((l) => [normLine(l), 0])).filter(([l]) => /[A-Za-z0-9]/.test(l)), lines = got.map((x) => x[0]), tall = rows ? got.map((x) => x[1]) : null;
    if (lines.some((l) => /^(SC \d+ )?HT [A-Z]/.test(l))) lines.forEach((l, i) => { lines[i] = l.replace(/^HI (?=[A-Z])/, 'HT '); });      // Harris Teeter's own brand
    for (let i = 0; i < lines.length - 1; i++) {
      const a = lineAmount(lines[i]); if (!a || !/^\W*(produce|grocery|dairy|deli|bakery|meat|poultry|fish|seafood|frozen|bulk|floral|household|beverages?)\W*$/i.test(a.name) || !/^(T\s?[1I]?\s?F|TF|T|F|B|A|E|N|X)\b/i.test(a.tail || '')) continue;
      let j = i + 1; while (j < lines.length && j < i + 40) { const b = lineAmount(lines[j]); if (!b || !letters(b.name)) break; j++; }
      if (j >= lines.length || lineAmount(lines[j]) || letters(lines[j]) < 3 || RX.head.test(lines[j]) || RX.weight.test(lines[j])) continue;
      for (let k = j; k > i; k--) { const up = lineAmount(lines[k - 1]), own = k === j ? lines[k] : lineAmount(lines[k]).name; lines[k] = `${own} ${up.v.toFixed(2)} ${up.tail || ''}`.trim(); } lines[i] = a.name;
    }
    for (let i = 0; i < lines.length - 1; i++) {
      const k = fixKeys(lines[i]); if (lineAmount(lines[i]) || letters(lines[i]) > 18 || !(RX.total.test(k) || RX.sub.test(k) || RX.tax.test(k) || RX.change.test(k) || /\b(cash|visa|mastercard|amex|debit|credit|paid|payment)\b/i.test(k)) || RX.notTotal.test(k) && !RX.sub.test(k) || RX.taxSkip.test(k)) continue;
      const a = lineAmount(lines[i + 1]); if (!a || letters(lines[i + 1].replace(/\b(USD|CAD)\b/gi, '')) > 0) continue;
      lines[i] = `${lines[i]} ${lines[i + 1]}`; lines.splice(i + 1, 1); if (tall) tall.splice(i + 1, 1);
    }
    const items = [], totals = [], taxes = [], subs = [], changes = [], rounds = [], unpriced = [], every = [];
    let lastName = null, pendingWeight = null, lastItemAt = -9, taxUnread = false, saved = false;
    const words = (s) => s.toLowerCase().split(/\s+/).filter((w) => w.length >= 4), low = (s) => s.toLowerCase();
    const take = (name, price, i, more = {}) => { items.push({ item: name, price, weight: null, i, ...more }); lastItemAt = i; lastName = null; };
    const named = () => { const n = lastName ? cleanName(lastName.t) : ''; return letters(n) >= 2 ? n : ''; };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i], key = fixKeys(line), amt = lineAmount(line), done = totals.some((t) => t.strong);
      if (amt && amt.v > 0) every.push({ v: amt.v, i });
      if (RX.weight.test(line)) {
        const wm = line.match(new RegExp(`(\\d*)\\s?[.,]\\s?(\\d+)\\s*(?:\\S\\s)?(?:\\([^)]*\\)?\\s*)?(?:${LB}|\\|b)\\b`, 'i')), w = wm ? Number(`${wm[1] || 0}.${wm[2]}`) : null, rate = line.search(RX.rate), rest = rate >= 0 ? line.slice(rate).replace(RX.rate, ' ') : '', own = rest && !/=/.test(rest) ? lineAmount(rest) : null;
        // all on one line: "BANANAS 1.38 lb @ 1 lb /0.58  0.80 N"
        const mw = line.match(new RegExp(`^(.*?[A-Za-z]{3}.*?)\\s(\\d+[.,]\\d+)\\s*${LB}\\b(.*)$`, 'i'));
        if (mw && !/^\W*(WT|SC)\b/i.test(line)) { const all = amounts(mw[3]), last = all[all.length - 1]; if (last && last.v > 0 && letters(mw[3].slice(last.e)) <= 3 && !/=/.test(mw[3]) && letters(cleanName(mw[1])) >= 3) { take(cleanName(mw[1]), last.v, i, { weight: Number(mw[2].replace(',', '.')) }); continue; } }
        // or a name and a rate: "SALMON 19.99/LB  20.39"
        const before = rate > 0 ? cleanName(line.slice(0, rate).replace(/[@$]?\s*\d[\d.,\s]*$/, ' ')) : '';
        if (own && own.v > 0 && letters(before) >= 4 && !/\d[.,]\d+\s*(lb|1b)/i.test(line.slice(0, rate))) { take(before, own.v, i); continue; }
        // the item's price can sit on this line, under its name ("BROCCOLI" / "1.89 lb @ 2.39/lb  4.52")
        if (own && own.v > 0 && lastName && i - lastName.i <= 2) { take(named() || 'Item', own.v, i, { weight: w }); continue; }
        // the weight prints just above a "WT" item (Harris Teeter) or just under its item (Sprouts)
        if (/^\W*WT\b/i.test(lines[i + 1] || '')) pendingWeight = w;
        else if (lastItemAt === i - 1 && items.length && !items[items.length - 1].weight) items[items.length - 1].weight = w;
        continue;
      }
      if (RX.qty.test(line) && letters(line) <= 5) {
        const a = amounts(fixDigits(line)); // "2 @ 2.49  4.98": how many, each, and what they come to
        if (a.length >= 2 && a[a.length - 1].v > 0 && lastName && i - lastName.i <= 2) take(named() || 'Item', a[a.length - 1].v, i);
        // under an item already priced: some stores print the price of one on the item's line
        else if (a.length === 1 && lastItemAt === i - 1 && items.length && Math.abs(items[items.length - 1].price - a[0].v) < 0.005) items[items.length - 1].times = parseInt(line.replace(/^\D*/, ''), 10) || 1;
        continue;
      }
      if (RX.youPay.test(line)) { const it = [...items].reverse().find((x) => x.price > 0); if (amt && amt.v > 0 && it) it.price = amt.v; continue; }
      // cash and its change: what was handed over, less what came back, is the total
      if (RX.change.test(key) && !RX.sub.test(key)) { const gone = line.match(/\b(\d{1,4}) (\d{2})\s*$/), c = amt || (amounts(line)[0] ? { v: amounts(line)[0].v } : gone ? { v: +`${gone[1]}.${gone[2]}` } : null); if (c && c.v) changes.push({ v: Math.abs(c.v), i }); continue; }
      if (RX.rounding.test(key)) { if (amt && Math.abs(amt.v) <= 0.05) rounds.push({ v: amt.v, i }); else if (amt && amt.v > 0) totals.push({ v: amt.v, i, strong: true, final: true }); continue; }
      if (RX.taxIn.test(key) && !RX.taxOut.test(key) && !RX.sub.test(key)) { if (amt && amt.v && !amt.rough) totals.push({ v: Math.abs(amt.v), i, strong: true }); continue; }
      if (RX.taxOut.test(key)) { if (amt && !amt.rough) subs.push({ v: Math.abs(amt.v), i }); continue; }
      if (RX.taxInfo.test(key) && !RX.sub.test(key) && !/^\W*(grand\s*)?t[o0]tal/i.test(key)) continue;
      if (((RX.tax.test(key) && !RX.taxSkip.test(key)) || /\[\s*\$?\s*\d+[.,]\d{2}\s*\]/.test(line) || (amt && /\bTT\s*$/.test(line) && amounts(line).length >= 2)) && (items.length || done || amt)) { if (amt && !amt.rough) taxes.push({ v: Math.abs(amt.v), i, all: RX.totalTax.test(key) }); else if (!RX.head.test(line)) taxUnread = true; continue; }
      if (RX.sub.test(key) && !RX.extra.test(key)) { if (amt && !amt.rough) subs.push({ v: Math.abs(amt.v), i }); continue; }
      if (/\b[a-z]?[o0]u\W?\s*saved\s*:?\s*$|^\W*savings\W*$/i.test(line)) { saved = true; continue; }
      if (!RX.extra.test(key)) {
        if (RX.total.test(key) && !RX.notTotal.test(key)) { if (amt && amt.v && !amt.rough) totals.push({ v: Math.abs(amt.v), i, strong: true, final: RX.final.test(key) }); continue; }
        if (RX.pay.test(key)) { if (amt && amt.v && !amt.rough) totals.push({ v: Math.abs(amt.v), i, strong: false }); continue; }
        if (RX.info.test(key) && !(amt && amt.v < 0 && /coupon|discount|reward|deal|member|promo|\boff\b/i.test(line) && !/sav|total/i.test(line))) continue;
      }
      if (!amt) { if (letters(line) >= 3 && !/code\s*:/i.test(line)) { if (!RX.head.test(line)) { if (lastName && !done) unpriced.push(lastName); lastName = { t: line, i }; } } continue; }
      // a discount: a negative amount, or a store-coupon line ("SC 1309 HT BNLS THIGHS 3.88-B")
      if (amt.v < 0 || RX.coupon.test(line)) {
        if (!items.length) continue;
        const code = (line.match(/\b\d{4,}\b/g) || []).pop(), nm = cleanName(letters(amt.name) >= 3 || !lastName ? amt.name : lastName.t); let it = code && [...items].reverse().find((x) => x.code === code);
        if (!it) it = [...items].reverse().find((x) => x.price > 0 && nm && low(x.item) === low(nm));
        if (!it) { const nw = words(nm); if (nw.length) it = [...items].reverse().find((x) => x.price > 0 && (saved || RX.coupon.test(line) || items[items.length - 1] === x) && nw.filter((w) => words(x.item).includes(w)).length >= Math.max(1, nw.length * 0.6)); }
        // "0.58-B" (minus after) takes money off the item above; "-4.00" with a name of its own is for the whole order
        if (!it && (RX.coupon.test(line) || amt.trail || letters(nm) < 3)) it = items[items.length - 1];
        if (it && Math.abs(amt.v) <= it.price + 0.005) it.price = r2(it.price - Math.abs(amt.v)); else items.push({ item: nm || 'Discount', price: -Math.abs(amt.v), weight: null, i });
        lastName = null; continue;
      }
      let name = cleanName(amt.name.replace(EACH, ' '));
      if (letters(name) < 2 && lastName && i - lastName.i <= 2) name = named();
      else if (lastName && !done) unpriced.push(lastName);
      lastName = null;
      if (letters(name) < 2) {
        // a bare amount is only an item when the item's tax flags follow it ("$2.99 T1F")
        if (!/^(T\s?[1I]?\s?F|TIF|TF|T|F|B|8|A|E|N|NP|X)\b/i.test(amt.tail || '')) continue;
        name = '';
      }
      take(name, amt.v, i, { weight: pendingWeight, code: (amt.name.match(/\b\d{4,}\b/) || [])[0], rough: amt.rough }); pendingWeight = null;
    }

    // A fill-up: gallons times the price of one comes to an amount on the receipt, however the pump lays it out.
    if (/\b(gal|gals|gallons?|pump|fuel|unlead\w*|unl|diesel|dsl|ppg)\b|\d[.,]\d{3}\s?G\b/i.test(lines.join('\n'))) {
      const n3 = lines.flatMap((l, i) => [...l.matchAll(/(?<![\d.,])(\d{1,3})[.,](\d{3})(?!\d)/g)].map((m) => ({ v: +`${m[1]}.${m[2]}`, i }))); let f = null;
      for (const g of n3) for (const p of n3) if (g !== p && p.v >= 1.2 && p.v <= 9.999 && g.v >= 0.3 && g.v <= 150) { const e = every.find((x) => Math.abs(x.v - g.v * p.v) < 0.016); if (e && (!f || e.v > f.v)) f = { v: e.v, a: Math.min(g.i, p.i), at: new Set([g.i, p.i]) }; }
      if (f) {
        const m = lines.join('\n').match(/\b(regular|reg|unleaded|unlead|unl|plus|midgrade|mid-?grade|premium|prem|super|supreme|v-?power|diesel|dsl|e-?85)\b/i), g = m ? m[1].toLowerCase() : '', kind = /^dsl|^diesel/.test(g) ? 'Diesel' : /^prem|^sup|^v/.test(g) ? 'Premium gas' : /^plus|^mid/.test(g) ? 'Plus gas' : /^e/.test(g) ? 'E85 gas' : 'Regular gas';
        for (let k = items.length - 1; k >= 0; k--) if (f.at.has(items[k].i) || Math.abs(items[k].price - f.v) < 0.005 || /\b(pump|fuel|gal|gallons?|unl\w*|regular|diesel)\b/i.test(lines[items[k].i])) items.splice(k, 1);
        for (let k = unpriced.length - 1; k >= 0; k--) if (/\b(pump|fuel|gal|gallons?|unl\w*|regular|plus|premium|diesel|price)\b/i.test(unpriced[k].t)) unpriced.splice(k, 1);
        items.push({ item: kind, price: f.v, weight: null, i: f.a }); items.sort((x, y) => x.i - y.i);
      }
    }
    // The total: what the total and payment lines agree on. Receipts print it over and over, so an amount that
    // keeps coming back below the items counts too, even where the words beside it didn't read.
    const votes = new Map(), vote = (v, n, strong) => { if (v > 20000) return; const k = v.toFixed(2), o = votes.get(k) || { v, n: 0, strong: 0 }; o.n += n; o.strong += strong ? 1 : 0; votes.set(k, o); };
    for (const t of totals) vote(t.v, t.final ? 1.9 : t.strong ? 1.5 : 1, t.strong);
    // cash: the amount handed over isn't the total. Take the change off it, and see if that's printed too.
    for (const c of changes) for (const p of totals.filter((t) => !t.strong && t.v > c.v + 0.005)) { const v = r2(p.v - c.v), seen = every.some((e) => Math.abs(e.v - v) < 0.005); vote(v, seen ? 4 : 1.2, seen); if (seen) { const o = votes.get(p.v.toFixed(2)); if (o && !o.strong) votes.delete(p.v.toFixed(2)); } }
    for (const c of changes) { const o = votes.get(c.v.toFixed(2)); if (o && !o.strong) votes.delete(c.v.toFixed(2)); }
    // rounded to the nearest five cents: what's paid is the total after it
    for (const x of rounds) if (x.v) for (const o of [...votes.values()]) { const v = r2(o.v + x.v); if (every.some((t) => Math.abs(t.v - v) < 0.005)) vote(v, 2, true); }
    const count = new Map(); for (const e of every) count.set(e.v.toFixed(2), (count.get(e.v.toFixed(2)) || 0) + 1);
    const top = items.reduce((m, x) => Math.max(m, x.price), 0); for (const [k, n] of count) if (n >= 2 && +k >= top - 0.005 && votes.has(k)) vote(+k, 0.35 * (n - 1), false); else if (n >= 3 && +k >= top - 0.005 && !votes.has(k) && !changes.some((c) => totals.some((t) => !t.strong && t.v === +k && t.v > c.v))) vote(+k, 0.6 * n, false);
    let total = votes.size ? [...votes.values()].sort((a, b) => b.n - a.n || b.strong - a.strong || b.v - a.v)[0].v : null;

    // tax: a "total tax" line, else the separate tax lines (a repeated value counts once)
    let tax = 0; const allTax = taxes.filter((t) => t.all);
    if (allTax.length) tax = allTax[allTax.length - 1].v; else { const seen = new Set(); for (const t of taxes) { const k = t.v.toFixed(2); if (!seen.has(k)) { seen.add(k); tax = r2(tax + t.v); } } }
    const sumOf = (a) => r2(a.reduce((s, x) => s + x.price, 0));
    // the before-tax line that the total and the tax agree with ("SUB TOTAL" sometimes already includes tax)
    const sub = subs.length ? (total != null && subs.find((s) => Math.abs(s.v + tax - total) < 0.015) || subs.find((s) => total == null || s.v <= total) || subs[subs.length - 1]).v : null;
    if (total != null && sub != null) { const d = r2(total - sub); if (d >= 0 && d <= sub * 0.2 + 0.01 && Math.abs(d - tax) > 0.01 && (d > 0 || !taxes.length) && (!taxes.length || taxes.some((t) => Math.abs(t.v - d) < 0.01))) tax = d; }
    if (total == null && sub != null) total = r2(sub + tax);
    if (total != null && tax > total * 0.25) tax = 0;          // not a tax that could be right

    // stores that round to the nearest five cents print it, and it comes off the target
    const round = rounds.reduce((a, x) => (a === 0 || Math.abs(a) === Math.abs(x.v) ? x.v : a), 0);
    // the items end where the receipt's total is printed; pick the end that makes them add up
    let list = items, target = total != null ? r2(total - tax) : sub, end = lines.length;
    const ends = [...new Set([...totals.filter((t) => total != null && Math.abs(t.v - total) < 0.005).map((t) => t.i), ...subs.map((t) => t.i), ...every.filter((e) => total != null && e.v === total).map((e) => e.i)])];
    if (ends.length) {
      let best = null;
      for (const e of ends) { const before = items.filter((x) => x.i < e); if (!before.length) continue; const off = Math.abs(sumOf(before) - target); if (!best || off < best.off - 0.005 || (Math.abs(off - best.off) < 0.005 && e > best.e)) best = { e, off, before }; }
      if (best) { list = best.before; end = best.e; }
    }
    // prices that already include the tax: the items alone come to the total
    if (total != null && tax > 0 && Math.abs(sumOf(list) + tax - total) > 0.015) {
      const e = [...ends, lines.length].find((x) => { const b = items.filter((y) => y.i < x); return b.length && (Math.abs(sumOf(b) - total) < 0.005 || (round && Math.abs(sumOf(b) + round - total) < 0.005)); });
      if (e != null) { list = items.filter((x) => x.i < e); end = e; tax = 0; target = total; }
    }
    if (round && target != null && Math.abs(r2(target - round) - sumOf(list)) < 0.005) target = r2(target - round);
    const gap = () => r2(target - sumOf(list));
    if (target != null && Math.abs(gap()) > 0.005) {
      // one stray line that is exactly the difference (a misread summary line): drop it
      const k = list.findIndex((x) => Math.abs(x.price + gap()) < 0.005); if (k >= 0 && list.length > 1) list = list.filter((_, j) => j !== k);
    }
    // a tax line that didn't read: whatever the total leaves after the items, when that's a plausible tax
    if (taxUnread && !taxes.length && total != null && list.length) { const d = r2(total - sumOf(list)); if (d > 0 && d <= total * 0.12) { tax = d; target = r2(total - tax); } }
    // The sum can finish a price: one that lost its last digit, one name whose price didn't read, or one wrong digit.
    let filled = null;
    if (target != null && list.length && Math.abs(gap()) > 0.005) {
      const g = gap(), rough = list.filter((x) => x.rough), miss = unpriced.filter((u) => u.i < end && !/^\W*(take\s*away|take\s*out|to\s*go|dine\s*in|eat\s*in|here|order|table|guest|server|items?|description|qty)\b/i.test(u.t) && letters(cleanName(u.t)) >= 4 && !RX.info.test(fixKeys(u.t)) && u.i > (list[0] ? list[0].i - 3 : 0));
      const each = list.filter((x) => x.times > 1 && Math.abs(x.price * (x.times - 1) - g) < 0.005);
      if (each.length === 1) { each[0].price = r2(each[0].price * each[0].times); }
      else if (rough.length === 1 && g > 0 && g < 0.1) { rough[0].price = r2(rough[0].price + g); filled = 'digit'; }
      else if (miss.length === 1 && g > 0 && g < 400) { list = list.concat({ item: cleanName(miss[0].t), price: g, weight: null, i: miss[0].i, guess: true }).sort((a, b) => a.i - b.i); filled = 'price'; }
      else {
        const one = (a, b) => { const x = a.toFixed(2), y = b.toFixed(2); if (x.length !== y.length) return false; let n = 0, alike = true; for (let j = 0; j < x.length; j++) if (x[j] !== y[j]) { n++; if (!(LOOK[x[j]] && LOOK[x[j]][y[j]]) && !/^(38|83|68|86|56|65|89|98|17|71|49|94|08|80|06|60|35|53)$/.test(x[j] + y[j])) alike = false; } return n === 1 && alike; };
        const c = list.filter((x) => x.price > 0 && x.price + g > 0 && one(x.price, r2(x.price + g))); if (c.length === 1) { c[0].price = r2(c[0].price + g); c[0].guess = true; filled = 'digit'; }
      }
    }
    const made = list.find((x) => x.guess && filled === 'price'), sure = target != null && total != null && list.length > 0 && Math.abs(gap()) < 0.015 && !(made && made.price > 0.4 * total);
    // nothing itemised but a total: one line for the whole receipt, so the total still comes through
    if (!list.length && total != null && total - tax > 0) list = [{ item: 'Purchase', price: r2(total - tax), weight: null }];

    // combine repeats into one line with ×N
    const merged = new Map();
    for (const it of list) {
      if (it.price === 0) continue;       // bought and voided
      const name = it.item || 'Item', k = name.toLowerCase().replace(/s$/, '') + (it.price < 0 ? '-' : ''), m = merged.get(k);
      if (m && it.item) { m.n++; m.price = r2(m.price + it.price); m.weight = m.weight || it.weight ? r2((m.weight || 0) + (it.weight || 0)) : null; m.guess = m.guess || it.guess; }
      else merged.set(m ? k + merged.size : k, { item: name, price: r2(it.price), weight: it.weight, n: 1, guess: it.guess });
    }
    const out = [...merged.values()].map((m) => ({ item: m.weight ? `${m.item} (${m.weight} lb)` : m.n > 1 ? `${m.item} ×${m.n}` : m.item, price: m.price, ...(m.guess ? { guess: true } : {}) }));
    return { store: findStore(lines, tall), date: findDate(lines.join('\n'), opts.today), items: out, tax: r2(tax), total, sure, ...(filled ? { filled } : {}), ...findReturn(lines) };
  }

  // for testing: one receipt per photo, as text and times too
  async function debugScan(file, opts = {}) {
    if (typeof file === 'string') file = await fetch(file).then((r) => r.blob());
    const r = await scan(file, opts); return { ...r, parsed: r.receipts[0] || null, prepMs: r.ms.photo + r.ms.find, ocrMs: r.ms.read };
  }
  return { scan, warm: () => { start().then(rest).catch(() => {}); }, parseReceipt, debugScan, rowsFrom, joinPieces, settle };
})();
