// Tilly's receipt reader: runs two small neural networks on the phone itself, one that finds lines of
// text and one that reads them. No libraries: this file is the whole engine.
// Networks: PP-OCRv6 (PaddleOCR, Apache-2.0), converted by export.py to a list of steps and 8-bit weights.
// Everything is channels-last floats, so most of the work is one matrix multiply (kern below).
typedef unsigned char u8; typedef signed char i8; typedef unsigned int u32; typedef __SIZE_TYPE__ usize;
typedef float v4 __attribute__((vector_size(16), aligned(4)));
typedef int i4 __attribute__((vector_size(16), aligned(4)));
#define IN static inline __attribute__((always_inline))
#define UNROLL _Pragma("clang loop unroll(full)")
#if defined(__wasm_relaxed_simd__)
#define MADD(a, b, c) ((v4)__builtin_wasm_relaxed_madd_f32x4((a), (b), (c)))
#else
#define MADD(a, b, c) ((a) * (b) + (c))
#endif
#ifndef MR
#define MR 4                     // pixels handled at once
#endif
#define NR 8                     // outputs handled at once
#define BLOCK (MR * 8)           // pixels kept in the cache together

// ---------- memory: weights at the bottom, working space above ----------
#ifdef __wasm__
#define EXPORT(n) __attribute__((export_name(#n)))
extern u8 __heap_base; static usize top;
static void need(usize end) { usize have = __builtin_wasm_memory_size(0) << 16; if (end > have) __builtin_wasm_memory_grow(0, (end - have + 65535) >> 16); }
static usize base(void) { if (!top) top = ((usize)&__heap_base + 15) & ~(usize)15; return top; }
#else
#define EXPORT(n)
#include <stdlib.h>
static u8 *arena; static usize top;
static void need(usize end) {}
static usize base(void) { if (!arena) { arena = aligned_alloc(64, (usize)1 << 30); top = (usize)arena; } return top; }
#endif
static usize take(usize n) { usize p = base(); top = (p + n + 63) & ~(usize)63; need(top); return p; }
static void copyf(float *d, const float *s, int n) { int i = 0; for (; i + 4 <= n; i += 4) *(v4 *)(d + i) = *(const v4 *)(s + i); for (; i < n; i++) d[i] = s[i]; }
static void fillf(float *d, float v, int n) { for (int i = 0; i < n; i++) d[i] = v; }

// ---------- small math ----------
IN v4 dup(float x) { return (v4){x, x, x, x}; }
IN v4 pick(i4 m, v4 a, v4 b) { return (v4)(((i4)a & m) | ((i4)b & ~m)); }
IN v4 vmax(v4 a, v4 b) { return pick(a > b, a, b); }
IN v4 vmin(v4 a, v4 b) { return pick(a < b, a, b); }
IN v4 vexp(v4 x) {
  x = vmin(vmax(x, dup(-87.f)), dup(88.f));
  v4 f = x * dup(1.44269504088896341f) + dup(.5f); i4 n = __builtin_convertvector(f, i4); v4 t = __builtin_convertvector(n, v4); i4 lt = t > f; n += lt; t = __builtin_convertvector(n, v4);
  x = x - t * dup(.693359375f) + t * dup(2.12194440e-4f);
  v4 y = dup(1.9875691500e-4f); y = MADD(y, x, dup(1.3981999507e-3f)); y = MADD(y, x, dup(8.3334519073e-3f)); y = MADD(y, x, dup(4.1665795894e-2f)); y = MADD(y, x, dup(1.6666665459e-1f)); y = MADD(y, x, dup(5.0000001201e-1f));
  y = y * x * x + x + dup(1.f);
  return y * (v4)((n + 127) << 23);
}
IN v4 vsig(v4 x) { return dup(1.f) / (dup(1.f) + vexp(-x)); }
// x * (chance a normal number is below x), as max(x, 0) minus a small bump that dies out by 5.4
IN v4 vgelu(v4 x) {
  v4 u = vmin(vmax(x, -x), dup(5.4f)), t = u * dup(2.f / 5.4f) - dup(1.f), p = dup(-.0179440789f);
  p = MADD(p, t, dup(.0946247131f)); p = MADD(p, t, dup(-.022154944f)); p = MADD(p, t, dup(-.333573908f)); p = MADD(p, t, dup(.337376803f)); p = MADD(p, t, dup(.281488806f)); p = MADD(p, t, dup(-.655044019f));
  p = MADD(p, t, dup(.330999583f)); p = MADD(p, t, dup(.14786616f)); p = MADD(p, t, dup(-.307043165f)); p = MADD(p, t, dup(.200532183f)); p = MADD(p, t, dup(-.0664869249f)); p = MADD(p, t, dup(.00936481822f));
  return vmax(x, dup(0.f)) - p;
}
enum { NONE, RELU, GELU, SWISH, SIGMOID };
IN v4 act1(int a, v4 x) { return a == RELU ? vmax(x, dup(0.f)) : a == GELU ? vgelu(x) : a == SWISH ? x * vsig(x) : a == SIGMOID ? vsig(x) : x; }
static void activate(int a, float *p, int n) {
  if (a == NONE) return;
  int i = 0;
#define EACH(A) for (; i + 4 <= n; i += 4) *(v4 *)(p + i) = act1(A, *(v4 *)(p + i));
  if (a == RELU) { EACH(RELU) } else if (a == GELU) { EACH(GELU) } else if (a == SWISH) { EACH(SWISH) } else { EACH(SIGMOID) }
  if (i < n) { v4 t = {0}; for (int k = i; k < n; k++) ((float *)&t)[k - i] = p[k]; t = act1(a, t); for (int k = i; k < n; k++) p[k] = ((float *)&t)[k - i]; }
}

// ---------- the matrix multiply ----------
// out[m][8] = add[m][8] + bias[8] + sum over k of in[m][k] * w[k][8], for m rows at once
IN void kern(const int m, const float *in, int is, const float *w, const float *bias, int K, const float *add, int as, float *out, int os) {
  v4 a[MR], b[MR];
  UNROLL for (int r = 0; r < m; r++) { a[r] = *(const v4 *)bias; b[r] = *(const v4 *)(bias + 4); }
  if (add) { UNROLL for (int r = 0; r < m; r++) { a[r] += *(const v4 *)(add + r * as); b[r] += *(const v4 *)(add + r * as + 4); } }
  for (int k = 0; k < K; k++, w += NR) {
    const v4 w0 = *(const v4 *)w, w1 = *(const v4 *)(w + 4);
    UNROLL for (int r = 0; r < m; r++) { const v4 x = dup(in[r * is + k]); a[r] = MADD(x, w0, a[r]); b[r] = MADD(x, w1, b[r]); }
  }
  UNROLL for (int r = 0; r < m; r++) { *(v4 *)(out + r * os) = a[r]; *(v4 *)(out + r * os + 4) = b[r]; }
}
static __attribute__((noinline)) void kernM(const float *in, int is, const float *w, const float *b, int K, const float *add, int as, float *out, int os) { kern(MR, in, is, w, b, K, add, as, out, os); }
static __attribute__((noinline)) void kern1(const float *in, int is, const float *w, const float *b, int K, const float *add, int as, float *out, int os) { kern(1, in, is, w, b, K, add, as, out, os); }
// n rows of K inputs -> n rows of C outputs; weights are packed 8 outputs at a time
static void gemm(const float *in, int is, int n, int K, int C, const float *W, const float *B, const float *add, int as, float *out, int os) {
  float tmp[MR * NR], ad[MR * NR];
  for (int j = 0; j < C; j += NR, W += K * NR, B += NR) {
    int full = C - j >= NR;
    for (int r = 0; r < n;) {
      int m = n - r >= MR ? MR : 1; float *o = full ? out + r * os + j : tmp; const float *a = add ? add + r * as + j : 0; int s = full ? os : NR, q = as;
      if (!full && a) { for (int i = 0; i < m; i++) for (int k = 0; k < NR; k++) ad[i * NR + k] = k < C - j ? a[i * as + k] : 0; a = ad; q = NR; }
      if (m == MR) kernM(in + r * is, is, W, B, K, a, q, o, s); else kern1(in + r * is, is, W, B, K, a, q, o, s);
      if (!full) for (int i = 0; i < m; i++) for (int k = 0; k < C - j; k++) out[(r + i) * os + j + k] = tmp[i * NR + k];
      r += m;
    }
  }
}

// ---------- the file ----------
enum { CONV = 1, PW, MLP, DW, ADD, MAXP, AVGP, SE, CONVT, LN, ATT, SOFTMAX };
typedef struct { int type, out, in[4], p[13]; float f[2]; int w[2]; } Rec;
typedef struct { Rec r; const float *W[2], *B[2]; } Op;
typedef struct { int h, w, c, last; usize size, off; float *p; } Ten;
typedef struct { int nops, nt, out; Op *ops; Ten *t; } Net;
static Net nets[4]; static int nnet;
static const float *pack(const u8 *blob, int off, int K, int C, const float **B) {
  const int two = *(const int *)(blob + off) == 2; const float *sc = (const float *)(blob + off + 4), *bi = sc + C; const i8 *q = (const i8 *)(bi + C); const short *q2 = (const short *)q;
  int P = (C + NR - 1) / NR; float *w = (float *)take(sizeof(float) * P * NR * (usize)K), *b = (float *)take(sizeof(float) * P * NR);
  for (int j = 0; j < P * NR; j++) b[j] = j < C ? bi[j] : 0;
  for (int p = 0; p < P; p++) for (int k = 0; k < K; k++) for (int j = 0; j < NR; j++) { int c = p * NR + j; w[(p * K + k) * NR + j] = c < C ? (two ? q2[k * C + c] : q[k * C + c]) * sc[c] : 0; }
  *B = b; return w;
}
static const float *flat(const u8 *blob, int off, int K, int C, const float **B) {
  const int two = *(const int *)(blob + off) == 2; const float *sc = (const float *)(blob + off + 4), *bi = sc + C; const i8 *q = (const i8 *)(bi + C); const short *q2 = (const short *)q; float *w = (float *)take(sizeof(float) * K * (usize)C), *b = (float *)take(sizeof(float) * C);
  for (int c = 0; c < C; c++) b[c] = bi[c];
  for (int k = 0; k < K; k++) for (int c = 0; c < C; c++) w[k * C + c] = (two ? q2[k * C + c] : q[k * C + c]) * sc[c];
  *B = b; return w;
}
// where to put a file before load() unpacks it below
EXPORT(room) u8 *room(int bytes) { usize p = base() + (usize)bytes * 5 + (1 << 20); p = (p + 63) & ~(usize)63; need(p + bytes); return (u8 *)p; }
EXPORT(load) int load(const u8 *f) {
  const int *h = (const int *)f; if (h[0] != 0x31594C54 || nnet == 4) return -1;
  int nops = h[1], nt = h[2]; const Rec *rc = (const Rec *)(f + 24); const u8 *blob = f + ((24 + nops * sizeof(Rec) + 15) & ~(usize)15);
  Net *n = &nets[nnet]; n->nops = nops; n->nt = nt; n->out = h[3]; n->ops = (Op *)take(sizeof(Op) * nops); n->t = (Ten *)take(sizeof(Ten) * nt);
  for (int i = 0; i < nops; i++) {
    Op *o = &n->ops[i]; o->r = rc[i]; const int *p = o->r.p, *w = o->r.w;
    switch (o->r.type) {
      case CONV: o->W[0] = pack(blob, w[0], p[0] * p[2] * p[3], p[1], &o->B[0]); break;
      case PW: o->W[0] = pack(blob, w[0], p[0], p[1], &o->B[0]); break;
      case MLP: case SE: { int out = o->r.type == SE ? p[0] : p[2]; o->W[0] = pack(blob, w[0], p[0], p[1], &o->B[0]); o->W[1] = pack(blob, w[1], p[1], out, &o->B[1]); break; }
      case CONVT: o->W[0] = pack(blob, w[0], p[0], p[1] * 4, &o->B[0]); break;
      case DW: o->W[0] = flat(blob, w[0], p[1] * p[2], p[0], &o->B[0]); break;
      case LN: { float *s = (float *)take(sizeof(float) * p[0] * 2); copyf(s, (const float *)(blob + w[0]), p[0] * 2); o->W[0] = s; o->B[0] = s + p[0]; break; }
    }
  }
  return nnet++;
}

// ---------- the steps ----------
// the same multiply, reading its inputs where they lie: ns stretches of floats for each of the MR pixels
static __attribute__((noinline)) void kernS(const float *const *at, const int *len, int ns, const float *w, const float *bias, float *out, int os) {
  v4 a[MR], b[MR]; UNROLL for (int r = 0; r < MR; r++) { a[r] = *(const v4 *)bias; b[r] = *(const v4 *)(bias + 4); }
  for (int s = 0; s < ns; s++, at += MR) {
    const float *p[MR]; UNROLL for (int r = 0; r < MR; r++) p[r] = at[r];
    for (int k = 0, K = len[s]; k < K; k++, w += NR) { const v4 w0 = *(const v4 *)w, w1 = *(const v4 *)(w + 4); UNROLL for (int r = 0; r < MR; r++) { const v4 x = dup(p[r][k]); a[r] = MADD(x, w0, a[r]); b[r] = MADD(x, w1, b[r]); } }
  }
  UNROLL for (int r = 0; r < MR; r++) { *(v4 *)(out + r * os) = a[r]; *(v4 *)(out + r * os + 4) = b[r]; }
}
static void conv(Net *n, Op *o, float *scratch) {
  const int *p = o->r.p, kh = p[2], kw = p[3], sh = p[4], sw = p[5], pt = p[6], pl = p[7], act = p[8]; Ten *out = &n->t[o->r.out]; int K = p[0] * kh * kw, C = p[1];
  int ni = 0; while (ni < 4 && o->r.in[ni] >= 0) ni++;
  int H = n->t[o->r.in[0]].h << p[9], Wd = n->t[o->r.in[0]].w << p[9];
  // pixels whose whole window is inside the picture
  int x0i = (pl + sw - 1) / sw, x1i = (Wd - kw + pl) / sw + 1; if (x1i > out->w) x1i = out->w; if (x1i < x0i) x1i = x0i;
  const float *at[kh * kw * 4 * MR]; int len[kh * kw * 4]; int inside = C % NR == 0;
  for (int y = 0; y < out->h; y++) {
    int y0 = y * sh - pt, mid = inside && y0 >= 0 && y0 + kh <= H, x = 0; float *row = out->p + (usize)y * out->w * C;
    while (x < out->w) {
      if (mid && x >= x0i && x + MR <= x1i) {
        int ns = 0;
        for (int ky = 0; ky < kh; ky++) {
          if (ni == 1 && !p[9]) { Ten *t = &n->t[o->r.in[0]]; for (int r = 0; r < MR; r++) at[ns * MR + r] = t->p + ((usize)(y0 + ky) * t->w + (x + r) * sw - pl) * t->c; len[ns++] = kw * t->c; }
          else for (int kx = 0; kx < kw; kx++) for (int i = 0; i < ni; i++) { Ten *t = &n->t[o->r.in[i]]; int s = p[9 + i]; for (int r = 0; r < MR; r++) at[ns * MR + r] = t->p + ((usize)((y0 + ky) >> s) * t->w + (((x + r) * sw - pl + kx) >> s)) * t->c; len[ns++] = t->c; }
        }
        for (int j = 0; j < C; j += NR) kernS(at, len, ns, o->W[0] + (usize)j * K, o->B[0] + j, row + (usize)x * C + j, C);
        x += MR; continue;
      }
      int m = mid && x < x0i ? x0i - x : mid && x < x1i && x + MR > x1i ? x1i - x : out->w - x; if (mid && x < x0i && m > x0i - x) m = x0i - x; if (m > BLOCK) m = BLOCK; if (m < 1) m = 1; float *g = scratch;
      for (int q = x; q < x + m; q++) for (int ky = 0; ky < kh; ky++) for (int kx = 0; kx < kw; kx++) {
        int yy = y0 + ky, xx = q * sw - pl + kx, in = yy >= 0 && yy < H && xx >= 0 && xx < Wd;
        for (int i = 0; i < ni; i++) { Ten *t = &n->t[o->r.in[i]]; int s = p[9 + i], c = t->c; if (!in) fillf(g, o->r.f[0], c); else copyf(g, t->p + ((usize)(yy >> s) * t->w + (xx >> s)) * c, c); g += c; }
      }
      gemm(scratch, K, m, K, C, o->W[0], o->B[0], 0, 0, row + (usize)x * C, C); x += m;
    }
    for (int q = 0; q < out->w; q += BLOCK) activate(act, row + (usize)q * C, (out->w - q < BLOCK ? out->w - q : BLOCK) * C);
  }
}
static void pw(Net *n, Op *o) {
  const int *p = o->r.p; Ten *a = &n->t[o->r.in[0]], *d = &n->t[o->r.out]; int N = a->h * a->w, K = p[0], C = p[1];
  for (int r = 0; r < N; r += BLOCK) { int m = N - r < BLOCK ? N - r : BLOCK; float *q = d->p + (usize)r * C; gemm(a->p + (usize)r * K, K, m, K, C, o->W[0], o->B[0], 0, 0, q, C); activate(p[2], q, m * C); }
}
// widen, bend, narrow, and add the shortcut: a few pixels at a time so the wide part stays in the fastest cache
static void mlp(Net *n, Op *o, float *mid) {
  const int *p = o->r.p; Ten *a = &n->t[o->r.in[0]], *d = &n->t[o->r.out]; const float *res = o->r.in[1] >= 0 ? n->t[o->r.in[1]].p : 0; int N = a->h * a->w, K = p[0], M = p[1], C = p[2];
  for (int r = 0; r < N; r += BLOCK) {
    int m = N - r < BLOCK ? N - r : BLOCK; gemm(a->p + (usize)r * K, K, m, K, M, o->W[0], o->B[0], 0, 0, mid, M); activate(p[3], mid, m * M);
    gemm(mid, M, m, M, C, o->W[1], o->B[1], res ? res + (usize)r * C : 0, C, d->p + (usize)r * C, C);
  }
}
IN void dwrow(const int kh, const int kw, float **row, const float *W, const float *B, int C, int sw, int w, float *d) {
  for (int x = 0; x < w; x++, d += C) {
    const float *s[7]; UNROLL for (int k = 0; k < kh; k++) s[k] = row[k] + x * sw * C;
    int c = 0;
    for (; c + 8 <= C; c += 8) {
      v4 a = *(const v4 *)(B + c), b = *(const v4 *)(B + c + 4);
      UNROLL for (int k = 0; k < kh; k++) UNROLL for (int q = 0; q < kw; q++) { const float *w0 = W + (k * kw + q) * C + c, *i0 = s[k] + q * C + c; a = MADD(*(const v4 *)i0, *(const v4 *)w0, a); b = MADD(*(const v4 *)(i0 + 4), *(const v4 *)(w0 + 4), b); }
      *(v4 *)(d + c) = a; *(v4 *)(d + c + 4) = b;
    }
    for (; c < C; c++) { float a = B[c]; for (int k = 0; k < kh; k++) for (int q = 0; q < kw; q++) a += s[k][q * C + c] * W[(k * kw + q) * C + c]; d[c] = a; }
  }
}
static void dw(Net *n, Op *o, float *scratch) {
  const int *p = o->r.p, C = p[0], kh = p[1], kw = p[2], sh = p[3], sw = p[4], pt = p[5], pl = p[6]; Ten *a = &n->t[o->r.in[0]], *d = &n->t[o->r.out]; int pw_ = a->w + kw; usize rs = (usize)pw_ * C;
  int tag[7]; for (int i = 0; i < 7; i++) tag[i] = -1; float *zero = scratch + rs * kh; fillf(zero, 0, (int)rs);
  for (int y = 0; y < d->h; y++) {
    float *row[7];
    for (int k = 0; k < kh; k++) {
      int yy = y * sh - pt + k; if (yy < 0 || yy >= a->h) { row[k] = zero; continue; }
      int s = yy % kh; row[k] = scratch + rs * s;
      if (tag[s] != yy) { tag[s] = yy; fillf(row[k], 0, pl * C); copyf(row[k] + pl * C, a->p + (usize)yy * a->w * C, a->w * C); fillf(row[k] + (pl + a->w) * C, 0, (kw - pl) * C); }
    }
    float *q = d->p + (usize)y * d->w * C;
    if (kh == 3 && kw == 3) dwrow(3, 3, row, o->W[0], o->B[0], C, sw, d->w, q); else if (kh == 5 && kw == 5) dwrow(5, 5, row, o->W[0], o->B[0], C, sw, d->w, q); else dwrow(1, 7, row, o->W[0], o->B[0], C, sw, d->w, q);
    activate(p[7], q, d->w * C);
  }
}
static void se(Net *n, Op *o) {
  const int *p = o->r.p, C = p[0]; Ten *a = &n->t[o->r.in[0]], *d = &n->t[o->r.out]; float tot[512], line[512], m1[256], s[512]; fillf(tot, 0, C);
  for (int y = 0; y < a->h; y++) { fillf(line, 0, C); const float *q = a->p + (usize)y * a->w * C; for (int x = 0; x < a->w; x++, q += C) for (int c = 0; c < C; c++) line[c] += q[c]; for (int c = 0; c < C; c++) tot[c] += line[c]; }
  float k = 1.f / ((float)a->h * a->w); for (int c = 0; c < C; c++) tot[c] *= k;
  gemm(tot, C, 1, C, p[1], o->W[0], o->B[0], 0, 0, m1, p[1]); activate(RELU, m1, p[1]); gemm(m1, p[1], 1, p[1], C, o->W[1], o->B[1], 0, 0, s, C);
  for (int c = 0; c < C; c++) { float v = s[c] * o->r.f[0] + o->r.f[1]; v = v < 0 ? 0 : v > 1 ? 1 : v; s[c] = p[2] ? 1 + v : v; }
  const float *q = a->p; float *z = d->p; for (int i = a->h * a->w; i > 0; i--, q += C, z += C) for (int c = 0; c < C; c++) z[c] = q[c] * s[c];
}
static void convt(Net *n, Op *o, float *scratch) {
  const int *p = o->r.p, K = p[0], C = p[1]; Ten *a = &n->t[o->r.in[0]], *d = &n->t[o->r.out];
  for (int y = 0; y < a->h; y++) {
    gemm(a->p + (usize)y * a->w * K, K, a->w, K, 4 * C, o->W[0], o->B[0], 0, 0, scratch, 4 * C); activate(p[2], scratch, a->w * 4 * C); const float *s = scratch; float *u = d->p + (usize)(2 * y) * d->w * C, *v = u + (usize)d->w * C;
    if (C == 1) for (int x = 0; x < a->w; x++, s += 4, u += 2, v += 2) { u[0] = s[0]; u[1] = s[1]; v[0] = s[2]; v[1] = s[3]; }
    else for (int x = 0; x < a->w; x++, s += 4 * C, u += 2 * C, v += 2 * C) { copyf(u, s, 2 * C); copyf(v, s + 2 * C, 2 * C); }
  }
}
static void maxp(Net *n, Op *o) {
  Ten *a = &n->t[o->r.in[0]], *d = &n->t[o->r.out]; int C = a->c, w = a->w;
  for (int y = 0; y < a->h; y++) for (int x = 0; x < w; x++) {
    const float *q = a->p + ((usize)y * w + x) * C, *r = x + 1 < w ? q + C : q, *s = y + 1 < a->h ? q + (usize)w * C : q, *t = y + 1 < a->h ? r + (usize)w * C : r; float *z = d->p + ((usize)y * w + x) * C;
    int c = 0; for (; c + 4 <= C; c += 4) *(v4 *)(z + c) = vmax(vmax(*(const v4 *)(q + c), *(const v4 *)(r + c)), vmax(*(const v4 *)(s + c), *(const v4 *)(t + c)));
    for (; c < C; c++) { float m = q[c] > r[c] ? q[c] : r[c]; m = m > s[c] ? m : s[c]; z[c] = m > t[c] ? m : t[c]; }
  }
}
static void avgp(Net *n, Op *o) {
  Ten *a = &n->t[o->r.in[0]], *d = &n->t[o->r.out]; int C = a->c, kh = o->r.p[0], kw = o->r.p[1]; float k = 1.f / (kh * kw);
  for (int y = 0; y < d->h; y++) for (int x = 0; x < d->w; x++) { float *z = d->p + ((usize)y * d->w + x) * C; fillf(z, 0, C); for (int i = 0; i < kh; i++) for (int j = 0; j < kw; j++) { const float *q = a->p + ((usize)(y * kh + i) * a->w + x * kw + j) * C; for (int c = 0; c < C; c++) z[c] += q[c]; } for (int c = 0; c < C; c++) z[c] *= k; }
}
static void add(Net *n, Op *o) {
  Ten *a = &n->t[o->r.in[0]], *b = &n->t[o->r.in[1]], *d = &n->t[o->r.out]; int C = a->c, s = o->r.p[0];
  for (int y = 0; y < a->h; y++) for (int x = 0; x < a->w; x++) { usize i = ((usize)y * a->w + x) * C; const float *q = a->p + i, *r = b->p + ((usize)(y >> s) * b->w + (x >> s)) * C; float *z = d->p + i; for (int c = 0; c < C; c++) z[c] = q[c] + r[c]; }
}
static float root(float x) { return __builtin_sqrtf(x); }
static void ln(Net *n, Op *o) {
  Ten *a = &n->t[o->r.in[0]], *d = &n->t[o->r.out]; int C = a->c;
  for (int i = 0; i < a->h * a->w; i++) { const float *q = a->p + (usize)i * C; float *z = d->p + (usize)i * C, m = 0, v = 0; for (int c = 0; c < C; c++) m += q[c]; m /= C; for (int c = 0; c < C; c++) v += (q[c] - m) * (q[c] - m); float k = 1.f / root(v / C + o->r.f[0]); for (int c = 0; c < C; c++) z[c] = (q[c] - m) * k * o->W[0][c] + o->B[0][c]; }
}
static void softrow(float *p, int n) {
  v4 mx = dup(-1e30f); int i = 0; for (; i + 4 <= n; i += 4) mx = vmax(mx, *(v4 *)(p + i)); float m = mx[0]; for (int k = 1; k < 4; k++) m = mx[k] > m ? mx[k] : m; for (int k = i; k < n; k++) m = p[k] > m ? p[k] : m;
  v4 s = dup(0.f); float t = 0; for (i = 0; i + 4 <= n; i += 4) { v4 e = vexp(*(v4 *)(p + i) - dup(m)); *(v4 *)(p + i) = e; s += e; } for (; i < n; i++) { v4 e = vexp(dup(p[i] - m)); p[i] = e[0]; t += e[0]; }
  float k = 1.f / (s[0] + s[1] + s[2] + s[3] + t); for (i = 0; i < n; i++) p[i] *= k;
}
// each letter looks at the rest of the line
static void att(Net *n, Op *o, float *scratch) {
  Ten *a = &n->t[o->r.in[0]], *d = &n->t[o->r.out]; int T = a->h * a->w, H = o->r.p[0], D = o->r.p[1], C = H * D, T4 = (T + 3) & ~3; float sc = o->r.f[0], *kt = scratch, *row = kt + (usize)D * T4;
  for (int h = 0; h < H; h++) {
    for (int t = 0; t < T; t++) for (int i = 0; i < D; i++) kt[i * T4 + t] = a->p[(usize)t * 3 * C + C + h * D + i];
    for (int t = 0; t < T; t++) {
      const float *q = a->p + (usize)t * 3 * C + h * D; float *z = d->p + (usize)t * C + h * D; fillf(row, 0, T4);
      for (int i = 0; i < D; i++) { v4 x = dup(q[i] * sc); const float *k = kt + i * T4; for (int s = 0; s < T4; s += 4) *(v4 *)(row + s) = MADD(x, *(const v4 *)(k + s), *(v4 *)(row + s)); }
      softrow(row, T); float acc[16]; fillf(acc, 0, 16);
      for (int s = 0; s < T; s++) { const float *v = a->p + (usize)s * 3 * C + 2 * C + h * D; float w = row[s]; for (int i = 0; i < D; i++) acc[i] += w * v[i]; }
      for (int i = 0; i < D; i++) z[i] = acc[i];
    }
  }
}

// ---------- running a network ----------
// plan(): sizes of everything for an h x w picture, and a place for each in memory. Returns where to put the picture.
static float *scratchp;
EXPORT(plan) float *plan(int id, int h, int w) {
  Net *n = &nets[id]; Ten *t = n->t; t[0] = (Ten){h, w, 1, 0, 0, 0, 0}; usize work = 1 << 16;
  for (int i = 0; i < n->nops; i++) {
    Rec *r = &n->ops[i].r; int *p = r->p; Ten *a = &t[r->in[0]], *d = &t[r->out]; d->last = i;
    for (int k = 0; k < 4 && r->in[k] >= 0; k++) t[r->in[k]].last = i;
    d->h = a->h; d->w = a->w; d->c = a->c;
    switch (r->type) {
      case CONV: { int H = a->h << p[9], W = a->w << p[9]; d->h = (H + p[4] - 1) / p[4]; d->w = (W + p[5] - 1) / p[5]; d->c = p[1]; usize q = (usize)BLOCK * p[0] * p[2] * p[3]; if (q > work) work = q; break; }
      case PW: d->c = p[1]; break;
      case MLP: d->c = p[2]; { usize q = (usize)BLOCK * p[1]; if (q > work) work = q; } break;
      case DW: d->h = (a->h + p[3] - 1) / p[3]; d->w = (a->w + p[4] - 1) / p[4]; { usize q = (usize)(a->w + p[2]) * p[0] * (p[1] + 1); if (q > work) work = q; } break;
      case AVGP: d->h = a->h / p[0]; d->w = a->w / p[1]; break;
      case CONVT: d->h = 2 * a->h; d->w = 2 * a->w; d->c = p[1]; { usize q = (usize)a->w * 4 * p[1]; if (q > work) work = q; } break;
      case ATT: d->c = p[0] * p[1]; { usize q = (usize)(a->h * a->w + 4) * (p[1] + 1); if (q > work) work = q; } break;
    }
  }
  t[n->out].last = n->nops;
  usize peak = 0; int born[256]; born[0] = -1; for (int i = 0; i < n->nops; i++) born[n->ops[i].r.out] = i;
  for (int i = -1; i < n->nops; i++) {
    int x = i < 0 ? 0 : n->ops[i].r.out; Ten *d = &t[x]; d->size = ((usize)d->h * d->w * d->c * sizeof(float) + 95) & ~(usize)63;
    // some steps can write over what they read when nothing needs it afterwards
    if (i >= 0) { Rec *r = &n->ops[i].r; int s = r->type == SE || r->type == LN || r->type == SOFTMAX || (r->type == ADD) ? r->in[0] : r->type == MLP && r->in[1] >= 0 ? r->in[1] : -1; if (s >= 0 && t[s].last == i && t[s].size == d->size) { d->off = t[s].off; continue; } }
    usize off = 0; for (int again = 1; again;) { again = 0; for (int k = 0; k < n->nt; k++) { Ten *q = &t[k]; if (k == x || born[k] >= i || q->last < i) continue; if (off < q->off + q->size && q->off < off + d->size) { off = q->off + q->size; again = 1; } } }
    d->off = off; if (off + d->size > peak) peak = off + d->size;
  }
  usize b = base(); need(b + peak + work * sizeof(float) + 64); for (int k = 0; k < n->nt; k++) t[k].p = (float *)(b + t[k].off); scratchp = (float *)(b + peak); return t[0].p;
}
EXPORT(run) float *run(int id) {
  Net *n = &nets[id]; float *s = scratchp;
  for (int i = 0; i < n->nops; i++) {
    Op *o = &n->ops[i];
    switch (o->r.type) {
      case CONV: conv(n, o, s); break; case PW: pw(n, o); break; case MLP: mlp(n, o, s); break; case DW: dw(n, o, s); break; case ADD: add(n, o); break; case MAXP: maxp(n, o); break; case AVGP: avgp(n, o); break;
      case SE: se(n, o); break; case CONVT: convt(n, o, s); break; case LN: ln(n, o); break; case ATT: att(n, o, s); break; case SOFTMAX: { Ten *a = &n->t[o->r.in[0]], *d = &n->t[o->r.out]; int N = a->h * a->w; for (int k = 0; k < N; k++) { float *z = d->p + (usize)k * a->c; if (d->p != a->p) copyf(z, a->p + (usize)k * a->c, a->c); softrow(z, a->c); } break; }
    }
#ifdef TRACE
    TRACE(i, n, o);
#endif
  }
  return n->t[n->out].p;
}
EXPORT(size) int size(int id, int what) { Ten *t = &nets[id].t[nets[id].out]; return what == 0 ? t->h : what == 1 ? t->w : t->c; }
EXPORT(gray) u8 *gray(int bytes) { return (u8 *)room(bytes); }
