// Tilly's engraved seals: the woven line patterns printed on banknotes, drawn from real spending.
//  - each ring is a category (or a person), thicker when more was spent, biggest on the outside;
//  - the edge has one petal a day, longer on days when more was spent;
//  - the inks come from the page's own colors, so a seal always matches its month.
// Nothing here touches the data: it gets numbers in and puts lines on a canvas.
window.Engrave = (() => {
  const TAU = Math.PI * 2, SLOTS = 6;
  // every ring position has its own weave: lobes, how fast the second wave runs, and how the two mix
  const WEAVE = [[18, 3, .72], [12, 2, .6], [24, 3, .8], [16, 2, .7], [28, 2, .75], [15, 3, .8]];
  const CLEAR = .5, EDGE = .87;                        // the open middle and where the petals start, as parts of the radius
  const still = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const mix = (a, b, t) => a + (b - a) * t;
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  const swing = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  // ---------- numbers in ----------
  // values: what each ring stands for (biggest first, at most 6); counts: how many purchases; days: spent per day
  function shape({ values = [], counts = [], days = [], upTo = Infinity }) {
    const v = values.slice(0, SLOTS).map((x) => Math.max(0, x)), tot = v.reduce((a, b) => a + b, 0), live = v.filter((x) => x > 0).length;
    const rings = [];
    for (let i = 0; i < SLOTS; i++) {
      const [p, q, a] = WEAVE[i], n = counts[i] || 0;
      rings.push({ share: tot > 0 ? v[i] / tot || 0 : 0, on: v[i] > 0, p: p + (n * 3 + i) % 7, q, a: a + ((n * 7) % 5) * .03 });
    }
    if (!live) rings[0] = { share: 1, on: true, p: 36, q: 2, a: .85, blank: true };
    const max = Math.max(...days, 0);
    return { rings, live, days: (days.length ? days : new Array(30).fill(0)).map((d, i) => ({ h: max > 0 && d > 0 ? .22 + .78 * Math.sqrt(d / max) : 0, ahead: i >= upTo })) };
  }
  // ring positions for a shape, outermost first
  function layout(rings, R) {
    const out = R * EDGE - 2.5, room = out - R * CLEAR, on = rings.filter((r) => r.on), gap = Math.max(1.6, R * .014), min = Math.max(2.2, R * .034);
    const flex = Math.max(0, room - (gap + min) * on.length);
    let r1 = out;
    return rings.map((r) => {
      if (!r.on) return { m: r1, w: 0 };
      const w = (r.blank ? room * .3 : min + flex * r.share), m = r1 - w / 2;
      r1 -= w + gap;
      return { m, w };
    });
  }

  // ---------- inks ----------
  const probe = document.createElement('canvas').getContext('2d');
  function safe(c, fallback) { probe.fillStyle = '#010203'; probe.fillStyle = c; return probe.fillStyle === '#010203' ? fallback : c; }
  // names: other page colors to use for the rings, like each person's own
  function inksOf(el, names) {
    const cs = getComputedStyle(el), get = (k, f) => safe(cs.getPropertyValue(k).trim() || f, f);
    return { own: !!names, ring: Array.from({ length: SLOTS }, (_, i) => get((names && names[i]) || '--i' + i, ['#dff3e6', '#7fd6ae', '#e8b07c', '#f3dcc2', '#5fae93', '#9db3a6'][i])), base: get('--i0', '#dff3e6'), turn: get('--i2', '#e8b07c') };
  }

  // ---------- lines out ----------
  function paint(g, S, st) {
    const { R, inks, sweep, tilt } = st, lw = st.lw;
    g.clearRect(-R - 2, -R - 2, R * 2 + 4, R * 2 + 4);
    g.lineWidth = lw; g.lineJoin = 'round'; g.lineCap = 'butt';
    const wash = (a, b, rot) => {
      if (!g.createConicGradient) return a;
      const c = g.createConicGradient(rot, 0, 0);
      c.addColorStop(0, a); c.addColorStop(.25, b); c.addColorStop(.5, a); c.addColorStop(.75, b); c.addColorStop(1, a);
      return c;
    };
    const ringsLeft = S.rings.length;
    for (let i = 0; i < ringsLeft; i++) {
      const r = S.rings[i], m = S.m[i], w = S.w[i];
      if (w < .3) continue;
      const lead = Math.min(1, Math.max(0, sweep * 1.5 - i * .08)), end = TAU * ease(lead);
      if (end <= 0) continue;
      const k = Math.max(3, Math.round(w / st.pitch)), N = Math.max(200, Math.round(r.p * Math.max(r.q, 2) * 7 * Math.min(1, R / 110 + .25)));
      const steps = Math.ceil(N * end / TAU), rot = st.spin * (i % 2 ? -1 : 1) - Math.PI / 2, amp = w / 2 * S.open;
      g.globalAlpha = mix(.14, 1, S.lit[i]) * (r.blank ? .5 : 1);
      g.strokeStyle = wash(inks.ring[i], inks.own || i % 2 ? inks.base : inks.turn, tilt + i * .55);
      g.beginPath();
      const strands = S.open < .04 ? 1 : k;
      for (let s = 0; s < strands; s++) {
        const ph = s / k * TAU;
        for (let n = 0; n <= steps; n++) {
          const t = n === steps ? end : n / N * TAU;
          const rr = m + amp * (r.a * Math.sin(r.p * t + ph) + (1 - r.a) * Math.sin(r.p * r.q * t - ph * 2));
          const x = Math.cos(t + rot) * rr, y = Math.sin(t + rot) * rr;
          if (n) g.lineTo(x, y); else g.moveTo(x, y);
        }
      }
      g.stroke();
    }
    // the edge: a petal for each day, clockwise from the top
    const D = S.days.length, rd = R * EDGE, H = R - rd - lw, slot = TAU / D, shown = D * ease(Math.min(1, Math.max(0, sweep * 1.4 - .4)));
    const petals = (pick, alpha) => {
      g.globalAlpha = alpha; g.beginPath();
      for (let d = 0; d < D && d < shown; d++) {
        const day = S.days[d];
        if (!pick(day, d)) continue;
        const tall = H * Math.max(.13, day.h), n = day.h ? Math.max(3, Math.round(tall / (st.pitch * 1.35))) : 1, a0 = -Math.PI / 2 + d * slot;
        for (let j = 1; j <= n; j++) for (let q = 0; q <= 14; q++) {
          const f = q / 14, rr = rd + tall * j / n * Math.pow(Math.sin(Math.PI * f), .55), a = a0 + f * slot, x = Math.cos(a) * rr, y = Math.sin(a) * rr;
          if (q) g.lineTo(x, y); else g.moveTo(x, y);
        }
      }
      g.stroke();
    };
    g.strokeStyle = wash(inks.base, inks.turn, tilt + 1);
    const lit = S.day;
    petals((x, d) => !x.ahead && (lit == null || d === lit), S.edge);
    if (lit != null) petals((x, d) => !x.ahead && d !== lit, .22);
    petals((x) => x.ahead, .3 * S.edge);
    g.globalAlpha = 1;
  }

  // ---------- a live seal ----------
  const live = new Set(), owner = new WeakMap();
  // a seal keeps itself sharp when its box changes size, whatever the reason
  const watch = window.ResizeObserver ? new ResizeObserver((list) => { for (const x of list) { const s = owner.get(x.target); if (s && s.cv === x.target) s.resize(); } }) : null;
  let tilt = .4, wanted = .4, moving = 0;
  class Seal {
    constructor() { this.cv = null; this.S = null; this.raf = 0; this.slow = 0; this.sweep = 1; this.spin = 0; }
    // the page is rebuilt on every change, so the seal moves to each new canvas and keeps its place
    attach(cv) { if (watch && this.cv && this.cv !== cv) watch.unobserve(this.cv); this.cv = cv; this.g = cv.getContext('2d'); live.add(this); this.measure(); if (watch && !this.fixed) { owner.set(cv, this); watch.observe(cv); } return this; }
    measure() {
      const css = this.fixed || this.cv.clientWidth || 300, dpr = this.fixed ? 1 : Math.min(3, window.devicePixelRatio || 1);
      this.R = css / 2 - 1; this.css = css;
      const px = Math.round(css * dpr);
      if (this.cv.width !== px || this.cv.height !== px) this.cv.width = this.cv.height = px;
      this.g.setTransform(dpr, 0, 0, dpr, css / 2 * dpr, css / 2 * dpr);
      this.inks = this.given || inksOf(this.cv, this.names);
      this.lw = this.fixed ? this.fixed / 560 : css < 120 ? .5 : css < 220 ? .55 : css > 460 ? .72 : .6; this.pitch = this.fixed ? this.fixed / 225 : css < 120 ? 2.1 : css > 460 ? 1.7 : 1.32;
    }
    place(shp) { const l = layout(shp.rings, this.R); return { rings: shp.rings, days: shp.days, m: l.map((x) => x.m), w: l.map((x) => x.w), open: 1, lit: shp.rings.map(() => 1), day: null, edge: 1 }; }
    set(data, how) {
      this.names = data.inks || null; if (this.names || this.inks.own) this.inks = this.given || inksOf(this.cv, this.names);
      const shp = shape(data), next = this.place(shp), from = this.S;
      cancelAnimationFrame(this.raf);
      if (still() || !how || (how === 'morph' && !from)) { this.S = next; this.sweep = 1; this.spin = 0; this.draw(); return; }
      if (how === 'draw') {
        this.S = next;
        this.play(1500, (t) => { this.sweep = t; this.spin = (1 - ease(t)) * .9; });
        return;
      }
      // morph: the weave closes to plain circles, slides to its new place, and opens again as the new pattern
      const same = from.rings.every((r, i) => r.p === next.rings[i].p && r.on === next.rings[i].on);
      const S = { ...from, lit: from.lit.slice(), day: null }; this.S = S; let swapped = false;
      this.play(760, (t) => {
        const k = swing(t);
        S.m = from.m.map((x, i) => mix(x, next.m[i], k)); S.w = from.w.map((x, i) => mix(x, next.w[i], k));
        S.lit = from.lit.map((x) => mix(x, 1, Math.min(1, t * 2)));
        if (!same) S.open = t < .45 ? 1 - ease(t / .45) : ease((t - .45) / .55);
        this.spin = Math.sin(Math.PI * t) * .12;
        if (!swapped && t >= .45) { swapped = true; S.rings = next.rings; }
        const a = from.days, b = next.days;
        if (a.length === b.length) S.days = b.map((d, i) => ({ h: mix(a[i].h, d.h, k), ahead: k < .5 ? a[i].ahead : d.ahead }));
        else { S.days = t < .45 ? a.map((d) => ({ h: d.h * (1 - t / .45), ahead: d.ahead })) : b.map((d) => ({ h: d.h * ease((t - .45) / .55), ahead: d.ahead })); }
      }, () => { this.S = next; this.spin = 0; });
    }
    play(ms, step, done) {
      cancelAnimationFrame(this.raf);
      const t0 = performance.now();
      const tick = (now) => {
        const t = Math.min(1, Math.max(0, (now - t0) / ms));
        step(t);
        if (t >= 1) { this.raf = 0; if (done) done(); }
        if (!this.given) this.inks = inksOf(this.cv, this.names);
        this.draw();
        if (t < 1 && this.cv.isConnected) this.raf = requestAnimationFrame(tick); else this.raf = 0;
      };
      step(0); this.draw(); this.raf = requestAnimationFrame(tick);
    }
    // light one ring (or one day) and quiet the rest; null lights everything
    light(ring, day) {
      if (!this.S) return;
      const to = this.S.lit.map((_, i) => (day != null ? .35 : ring == null || i === ring ? 1 : 0)), from = this.S.lit.slice(), e0 = this.S.edge, e1 = ring != null ? .3 : 1;
      this.S.day = day == null ? null : day;
      if (still()) { this.S.lit = to; this.S.edge = e1; this.draw(); return; }
      this.play(220, (t) => { this.S.lit = from.map((x, i) => mix(x, to[i], ease(t))); this.S.edge = mix(e0, e1, ease(t)); });
    }
    // which ring or day is under a point, in page pixels
    at(px, py) {
      const b = this.cv.getBoundingClientRect(), k = this.css / b.width, x = (px - b.left) * k - this.css / 2, y = (py - b.top) * k - this.css / 2, d = Math.hypot(x, y);
      if (d > this.R + 14) return null;
      if (d >= this.R * EDGE - 1) { const a = (Math.atan2(y, x) + Math.PI / 2 + TAU) % TAU, i = Math.floor(a / TAU * this.S.days.length); return this.S.days[i].ahead ? null : { day: i }; }
      for (let i = 0; i < SLOTS; i++) if (this.S.rings[i].on && !this.S.rings[i].blank && Math.abs(d - this.S.m[i]) <= this.S.w[i] / 2 + 2) return { ring: i };
      return null;
    }
    draw() {
      if (!this.S || !this.g) return;
      const t0 = performance.now();
      paint(this.g, this.S, { R: this.R, inks: this.inks, sweep: this.sweep, spin: this.spin, tilt, lw: this.lw, pitch: this.pitch * (this.raf && this.slow > 9 ? 1.8 : 1) });      // a slow phone draws fewer lines while it moves
      this.slow = this.slow * .8 + (performance.now() - t0) * .2;
    }
    tint() { if (this.cv && this.cv.isConnected) { this.measure(); if (this.S && !this.raf) this.draw(); } }
    resize() { if (this.cv && this.cv.isConnected && this.S && this.cv.clientWidth && this.cv.clientWidth !== this.css) { this.measure(); const l = layout(this.S.rings, this.R); this.S.m = l.map((x) => x.m); this.S.w = l.map((x) => x.w); this.draw(); } }
  }

  // ---------- color-shift ink ----------
  // Real banknote ink changes color as you tilt it. Here the wash follows the pointer, or the phone in your hand.
  function drift() {
    moving = 0;
    const d = wanted - tilt;
    if (Math.abs(d) < .004) return;
    tilt += d * .14;
    for (const s of [...live]) {
      if (!s.cv.isConnected) { live.delete(s); continue; }
      if (!s.raf && s.slow < 11 && s.cv.offsetParent) s.draw();   // skipped where drawing is slow
    }
    moving = requestAnimationFrame(drift);
  }
  function lean(v) { wanted = v; if (!moving && live.size && !still()) moving = requestAnimationFrame(drift); }
  window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') lean(.4 + (e.clientX / innerWidth - .5) * 1.8 + (e.clientY / innerHeight - .5) * .8); }, { passive: true });
  window.addEventListener('deviceorientation', (e) => { if (e.gamma != null) lean(.4 + Math.max(-45, Math.min(45, e.gamma)) / 45 * 1.5 + Math.max(-30, Math.min(30, (e.beta || 0) - 40)) / 60); });
  let rz = 0;
  window.addEventListener('resize', () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { for (const s of live) if (s.cv.isConnected) s.resize(); else live.delete(s); }); });

  // a seal that just sits there: month medals, badges, the lock screen
  function still_(cv, data, opts = {}) { const s = new Seal(); s.fixed = opts.size || 0; s.given = opts.inks || null; s.attach(cv); if (!opts.live) live.delete(s); s.set(data, opts.how); return s; }

  return { create: () => new Seal(), stamp: still_, tint: () => { for (const s of [...live]) if (s.cv.isConnected) s.tint(); else live.delete(s); }, inksOf, SLOTS };
})();
