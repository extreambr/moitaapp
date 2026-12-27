#include "detector.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

#define MIN(a, b) ((a) < (b) ? (a) : (b))
#define MAX(a, b) ((a) > (b) ? (a) : (b))
typedef struct { int *v; int n, c; } Vetor;
static void por(Vetor *a, int x) { if (a->n == a->c) { a->c = a->c ? a->c * 2 : 64; a->v = realloc(a->v, a->c * sizeof(int)); } a->v[a->n++] = x; }
static int arredonda(double x) { return (int)floor(x + 0.5); }

/* ===================== balão ===================== */
typedef struct { int a, b, c, d, n; } Furo;                 // caixa e quantidade de pontos
typedef struct { Furo *v; int n, c; } Furos;
static void porFuro(Furos *f, Furo x) { if (f->n == f->c) { f->c = f->c ? f->c * 2 : 64; f->v = realloc(f->v, f->c * sizeof(Furo)); } f->v[f->n++] = x; }
static int meioDe(Furo f, int bw) { return ((f.b + f.d) / 2) * bw + (f.a + f.c) / 2; }

typedef struct { Vetor m; int x0, x1, alt; Furo ult; } Linha;
typedef struct { Linha *v; int n; } Linhas;
typedef struct { Furo f; int i; } Ordem;
static int porX(const void *p, const void *q) { const Ordem *a = p, *b = q; return a->f.a != b->f.a ? a->f.a - b->f.a : a->i - b->i; }
static void soltarLinhas(Linhas l) { for (int i = 0; i < l.n; i++) free(l.v[i].m.v); free(l.v); }
// Letras andam em fila, coladas umas nas outras. idx: quais furos; os membros guardam esses índices
static Linhas linhasDe(const Furo *fs, const int *idx, int n) {
    Ordem *o = malloc((n + 1) * sizeof(Ordem));
    for (int i = 0; i < n; i++) { o[i].f = fs[idx[i]]; o[i].i = i; }
    qsort(o, n, sizeof(Ordem), porX);
    Linhas L = {malloc((n + 1) * sizeof(Linha)), 0};
    for (int k = 0; k < n; k++) {
        Furo b = o[k].f; int alt = b.d - b.b + 1; Linha *l = NULL;
        for (int j = 0; j < L.n; j++) {
            Linha *q = &L.v[j]; Furo u = q->ult; int qa = u.d - u.b + 1, m = MAX(alt, qa);
            if (b.a - q->x1 < m * 0.55 && MIN(b.d, u.d) - MAX(b.b, u.b) + 1 > MIN(alt, qa) * 0.4) { l = q; break; }
        }
        if (l) { por(&l->m, idx[o[k].i]); l->x1 = MAX(l->x1, b.c); l->alt = MAX(l->alt, alt); l->ult = b; }
        else { Linha nova = {{0, 0, 0}, b.a, b.c, alt, b}; por(&nova.m, idx[o[k].i]); L.v[L.n++] = nova; }
    }
    free(o);
    return L;
}
static int temEscrita(const Furo *fs, const int *idx, int n, int claro) {
    Linhas L = linhasDe(fs, idx, n); int boas = 0, dupla = 0;
    for (int i = 0; i < L.n; i++) if (L.v[i].x1 - L.v[i].x0 + 1 > L.v[i].alt * 1.3) { boas++; if (L.v[i].m.n >= 2) dupla = 1; }
    soltarLinhas(L);
    if (dupla || boas >= 2) return 1;
    if (claro) for (int i = 0; i < n; i++) { Furo f = fs[idx[i]]; int fw = f.c - f.a + 1, fh = f.d - f.b + 1; if (fw >= fh * 4 && f.n > (double)fw * fh * 0.5) return 1; }
    return 0;
}

static int semente(const uint8_t *m, int w, int px, int py, int x0, int x1, int y0, int y1) {
    int melhor = -1; long d = -1;
    for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) if (m[y * w + x]) {
        long q = (long)(x - px) * (x - px) + (long)(y - py) * (y - py); if (d < 0 || q < d) { d = q; melhor = y * w + x; }
    }
    return melhor;
}
static uint8_t *encolher(const uint8_t *m, int w, int h, int r) {
    uint8_t *a = calloc(w, h), *b = calloc(w, h);
    for (int y = 0; y < h; y++) for (int x = 0, seg = 0; x < w + r; x++) {
        seg = x < w ? (m[y * w + x] ? seg + 1 : 0) : seg + 1;
        int c = x - r; if (c >= 0 && c < w) a[y * w + c] = seg > MIN(2 * r, x);
    }
    for (int x = 0; x < w; x++) for (int y = 0, seg = 0; y < h + r; y++) {
        seg = y < h ? (a[y * w + x] ? seg + 1 : 0) : seg + 1;
        int c = y - r; if (c >= 0 && c < h) b[c * w + x] = seg > MIN(2 * r, y);
    }
    free(a); return b;
}
static uint8_t *espalhar(const uint8_t *m, int w, int h, int s, double limite, int *cont, int *pilha) {
    uint8_t *reg = calloc(w, h); int topo = 0, n = 0, lados = 0; pilha[topo++] = s; reg[s] = 1;
    while (topo) {
        int i = pilha[--topo], x = i % w, y = i / w;
        if (++n > limite) { free(reg); return NULL; }
        if (x == 0) lados |= 1; if (x == w - 1) lados |= 2; if (y == 0) lados |= 4; if (y == h - 1) lados |= 8;
        if (x > 0 && m[i - 1] && !reg[i - 1]) { reg[i - 1] = 1; pilha[topo++] = i - 1; }
        if (x < w - 1 && m[i + 1] && !reg[i + 1]) { reg[i + 1] = 1; pilha[topo++] = i + 1; }
        if (y > 0 && m[i - w] && !reg[i - w]) { reg[i - w] = 1; pilha[topo++] = i - w; }
        if (y < h - 1 && m[i + w] && !reg[i + w]) { reg[i + w] = 1; pilha[topo++] = i + w; }
    }
    *cont = n;
    if (lados & (lados - 1)) { free(reg); return NULL; }   // encostou em dois lados: é margem
    return reg;
}
static void recuperar(uint8_t *reg, const uint8_t *base, int w, int h, int r, int *novos) {
    for (int k = 0; k < r; k++) {
        int n = 0;
        for (int y = 1; y < h - 1; y++) for (int x = 1, i = y * w + 1; x < w - 1; x++, i++)
            if (!reg[i] && base[i] && (reg[i - 1] || reg[i + 1] || reg[i - w] || reg[i + w])) novos[n++] = i;
        for (int j = 0; j < n; j++) reg[novos[j]] = 1;
    }
}

static int preencher(uint8_t *c, int bw, int bh, int s, uint8_t v, int *p, int *cx) {   // na pilha: y << 16 | x
    int topo = 0, n = 0, x0 = bw, y0 = bh, x1 = 0, y1 = 0; p[topo++] = (s / bw) << 16 | (s % bw); c[s] = v;
    while (topo) {
        int q = p[--topo], x = q & 0xffff, y = q >> 16, i = y * bw + x; n++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && !c[i - 1]) { c[i - 1] = v; p[topo++] = q - 1; }
        if (x < bw - 1 && !c[i + 1]) { c[i + 1] = v; p[topo++] = q + 1; }
        if (y > 0 && !c[i - bw]) { c[i - bw] = v; p[topo++] = q - 65536; }
        if (y < bh - 1 && !c[i + bw]) { c[i + bw] = v; p[topo++] = q + 65536; }
    }
    cx[0] = x0; cx[1] = y0; cx[2] = x1; cx[3] = y1;
    return n;
}

static int raiz(int *pai, int a) { while (pai[a] != a) { pai[a] = pai[pai[a]]; a = pai[a]; } return a; }
static void unir(int *pai, const int *pico, int a, int b) { a = raiz(pai, a); b = raiz(pai, b); if (a == b) return; if (pico[a] < pico[b]) { int t = a; a = b; b = t; } pai[b] = a; }
typedef struct { int r, n, i; } Cont;

// separa balões emendados e tira pontas; devolve até 12 máscaras, o tocado primeiro
static int separar(const uint8_t *c, int bw, int bh, int toque, const Furos *furos, uint8_t **partes) {
    int N = bw * bh; uint16_t *D = malloc(N * sizeof(uint16_t));
    for (int i = 0; i < N; i++) D[i] = c[i] == 2 ? 0 : 60000;
    for (int i = bw + 1; i < N; i++) if (D[i]) { int v = D[i]; v = MIN(v, D[i - 1] + 3); v = MIN(v, D[i - bw] + 3); v = MIN(v, D[i - bw - 1] + 4); v = MIN(v, D[i - bw + 1] + 4); D[i] = v; }
    for (int i = N - bw - 2; i >= 0; i--) if (D[i]) { int v = D[i]; v = MIN(v, D[i + 1] + 3); v = MIN(v, D[i + bw] + 3); v = MIN(v, D[i + bw + 1] + 4); v = MIN(v, D[i + bw - 1] + 4); D[i] = v; }
    int max = 0; for (int i = 0; i < N; i++) if (D[i] > max) max = D[i];
    int *ini = calloc(max + 2, sizeof(int)), *ordem = malloc(N * sizeof(int)), *pos = malloc((max + 2) * sizeof(int));
    for (int i = 0; i < N; i++) if (D[i]) ini[D[i] + 1]++;
    for (int d = 1; d <= max + 1; d++) ini[d] += ini[d - 1];
    memcpy(pos, ini, (max + 2) * sizeof(int));
    for (int i = 0; i < N; i++) if (D[i]) ordem[pos[D[i]]++] = i;
    int *dono = malloc(N * sizeof(int)); for (int i = 0; i < N; i++) dono[i] = -1;
    Vetor pai = {0, 0, 0}, pico = {0, 0, 0};
    int *fila = malloc(N * sizeof(int)), *resto = malloc(N * sizeof(int));
    for (int d = max; d > 0; d--) {
        int nf = ini[d + 1] - ini[d]; memcpy(fila, ordem + ini[d], nf * sizeof(int));
        while (nf) {
            int nr = 0, andou = 0;
            for (int j = 0; j < nf; j++) {
                int i = fila[j], viz[4], nv = 0, k[4] = {i - 1, i + 1, i - bw, i + bw};
                for (int t = 0; t < 4; t++) if (k[t] >= 0 && k[t] < N && dono[k[t]] >= 0) {
                    int r = raiz(pai.v, dono[k[t]]), ja = 0; for (int q = 0; q < nv; q++) ja |= viz[q] == r;
                    if (!ja) viz[nv++] = r;
                }
                if (!nv) { resto[nr++] = i; continue; }
                andou = 1; dono[i] = viz[0];
                for (int a = 0; a < nv; a++) for (int b = a + 1; b < nv; b++) {
                    int pa = pico.v[raiz(pai.v, viz[a])], pb = pico.v[raiz(pai.v, viz[b])], m = MIN(pa, pb);
                    if (m < 24 || m < max * 0.2 || d > m * 0.8) unir(pai.v, pico.v, viz[a], viz[b]);
                }
            }
            if (!andou) { int i = resto[--nr]; dono[i] = pai.n; por(&pai, pai.n); por(&pico, d); }
            int *t = fila; fila = resto; resto = t; nf = nr;
        }
    }
#define DE(f) (dono[meioDe(f, bw)] < 0 ? -1 : raiz(pai.v, dono[meioDe(f, bw)]))
    int *idx = malloc((furos->n + 1) * sizeof(int)), ni = 0;
    for (int i = 0; i < furos->n; i++) if (furos->v[i].n > 3) idx[ni++] = i;
    Linhas L = linhasDe(furos->v, idx, ni);   // uma linha de texto não pode ficar metade em cada balão
    Cont *q = malloc((ni + 1) * sizeof(Cont));
    for (int l = 0; l < L.n; l++) {
        int nq = 0;
        for (int j = 0; j < L.v[l].m.n; j++) {
            int r = DE(furos->v[L.v[l].m.v[j]]); if (r < 0) continue;
            int k = 0; while (k < nq && q[k].r != r) k++;
            if (k == nq) { q[nq] = (Cont){r, 0, nq}; nq++; } q[k].n++;
        }
        int prim = -1; for (int k = 0; k < nq; k++) if (q[k].n >= 2) { if (prim < 0) prim = q[k].r; else unir(pai.v, pico.v, prim, q[k].r); }
    }
    soltarLinhas(L);
    int saiu = 0;
    if (dono[toque] >= 0) {
        int eu = raiz(pai.v, dono[toque]), nq = 0;
        for (int i = 0; i < ni; i++) {
            int r = DE(furos->v[idx[i]]); if (r < 0) continue;
            int k = 0; while (k < nq && q[k].r != r) k++;
            if (k == nq) { q[nq] = (Cont){r, 0, nq}; nq++; } q[k].n++;
        }
        for (int a = 1; a < nq; a++) {   // inserção: estável, o tocado primeiro, depois quem tem mais letras
            Cont x = q[a]; int b = a - 1;
            while (b >= 0 && ((x.r == eu) > (q[b].r == eu) || ((x.r == eu) == (q[b].r == eu) && x.n > q[b].n))) { q[b + 1] = q[b]; b--; }
            q[b + 1] = x;
        }
        int *p = malloc(N * sizeof(int)), *novo = malloc(N * sizeof(int));
        for (int s = 0; s < nq && s < 12; s++) {
            int dele = q[s].r; double corte = pico.v[dele] * 0.22; uint8_t *perto = calloc(N, 1); int np = 0;
            for (int i = 0; i < N; i++) if (dono[i] >= 0 && D[i] > corte && raiz(pai.v, dono[i]) == dele) { perto[i] = 1; p[np++] = i; }
            for (int v = (int)ceil((corte / 3) * 1.25); v > 0 && np; v--) {   // devolve a beirada
                int nn = 0;
                for (int j = 0; j < np; j++) {
                    int i = p[j], k[4] = {i - 1, i + 1, i - bw, i + bw};
                    for (int t = 0; t < 4; t++) if (k[t] >= 0 && k[t] < N && !perto[k[t]] && dono[k[t]] >= 0 && raiz(pai.v, dono[k[t]]) == dele) { perto[k[t]] = 1; novo[nn++] = k[t]; }
                }
                int *t = p; p = novo; novo = t; np = nn;
            }
            partes[saiu++] = perto;
        }
        free(p); free(novo);
    }
    free(q); free(idx); free(fila); free(resto); free(pai.v); free(pico.v); free(dono); free(ini); free(ordem); free(pos); free(D);
    return saiu;
#undef DE
}

static double media(const uint8_t *c, int w, int bw, int bh, int ox, int oy, const uint8_t *d) {
    double s = 0; long n = 0;
    for (int y = 0; y < bh; y += 2) for (int x = 0; x < bw; x += 2) if (c[y * bw + x] == 1) { long i = ((long)(y + oy) * w + x + ox) * 4; s += d[i] + d[i + 1] + d[i + 2]; n += 3; }
    return n ? s / n : 255;
}
static int corLisa(const uint8_t *reg, int w, int h, int x0, int x1, int y0, int y1, const uint8_t *d) {
    long N = (long)w * h, n = 0, hist[3][256]; memset(hist, 0, sizeof hist);
    for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) if (reg[y * w + x]) { long i = (long)(y * w + x) * 4; n++; for (int c = 0; c < 3; c++) hist[c][d[i + c]]++; }
    int med[3];
    for (int c = 0; c < 3; c++) { double s = 0; int v = 0; while (v < 255 && (s += hist[c][v]) < n / 2.0) v++; med[c] = v; }
    long perto = 0;
    for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) if (reg[y * w + x]) { long i = (long)(y * w + x) * 4; if (abs(d[i] - med[0]) < 20 && abs(d[i + 1] - med[1]) < 20 && abs(d[i + 2] - med[2]) < 20) perto++; }
    if (perto < n * 0.78) return 0;
    double cel[25][4]; memset(cel, 0, sizeof cel); long dentro = 0;
    for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) {
        long k = (long)y * w + x;
        if (!(reg[k] && k - 2 >= 0 && reg[k - 2] && k + 2 < N && reg[k + 2] && k - 2L * w >= 0 && reg[k - 2 * w] && k + 2L * w < N && reg[k + 2 * w])) continue;
        dentro++;
        int cy = (int)((double)(y - y0) * 5 / (y1 - y0 + 1)), cx = (int)((double)(x - x0) * 5 / (x1 - x0 + 1));
        double *c = cel[MIN(4, cy) * 5 + MIN(4, cx)];
        c[0]++; c[1] += d[k * 4]; c[2] += d[k * 4 + 1]; c[3] += d[k * 4 + 2];
    }
    int cheias = 0, iguais = 0;
    for (int i = 0; i < 25; i++) if (cel[i][0] > (dentro / 25.0) * 0.35) {
        cheias++; int ok = 1; for (int k = 1; k <= 3; k++) ok &= fabs(cel[i][k] / cel[i][0] - med[k - 1]) < 11; iguais += ok;
    }
    return iguais >= cheias * 0.85;
}
typedef struct { int x, y; } P;
static int porXY(const void *p, const void *q) { const P *a = p, *b = q; return a->x != b->x ? a->x - b->x : a->y - b->y; }
static int meia(const P *l, int n, P *h) {
    int t = 0;
    for (int i = 0; i < n; i++) {
        P q = l[i];
        while (t > 1 && (long)(h[t - 1].x - h[t - 2].x) * (q.y - h[t - 2].y) - (long)(h[t - 1].y - h[t - 2].y) * (q.x - h[t - 2].x) <= 0) t--;
        h[t++] = q;
    }
    return t ? t - 1 : 0;
}
static double areaConvexa(const uint8_t *c, int bw, int bh) {
    P *p = malloc((bh + 1) * 4 * sizeof(P)); int n = 0;
    for (int y = 0; y < bh; y++) {
        int a = -1, b = -1; for (int x = 0; x < bw; x++) if (c[y * bw + x] != 2) { if (a < 0) a = x; b = x; }
        if (a >= 0) { p[n++] = (P){a, y}; p[n++] = (P){b + 1, y}; p[n++] = (P){a, y + 1}; p[n++] = (P){b + 1, y + 1}; }
    }
    qsort(p, n, sizeof(P), porXY);
    P *h = malloc((2 * n + 2) * sizeof(P)), *aux = malloc((n + 1) * sizeof(P)), *r = malloc((n + 1) * sizeof(P));
    int t = meia(p, n, aux); memcpy(h, aux, t * sizeof(P));
    for (int i = 0; i < n; i++) r[i] = p[n - 1 - i];
    int u = meia(r, n, aux); memcpy(h + t, aux, u * sizeof(P)); t += u;
    double s = 0; for (int i = 0; i < t; i++) { P a = h[i], b = h[(i + 1) % t]; s += (double)a.x * b.y - (double)b.x * a.y; }
    free(p); free(h); free(aux); free(r);
    s = fabs(s) / 2; return s > 0 ? s : 1;
}
static int tintaForte(const uint8_t *c, int bw, int bh, int ox, int oy, int w, const uint8_t *d) {
    double f[3] = {0, 0, 0}; long n = 0, forte = 0, t = 0;
    for (int y = 0; y < bh; y++) for (int x = 0; x < bw; x++) if (c[y * bw + x] == 1) { long i = ((long)(y + oy) * w + x + ox) * 4; f[0] += d[i]; f[1] += d[i + 1]; f[2] += d[i + 2]; n++; }
    if (!n) return 0;
    for (int k = 0; k < 3; k++) f[k] /= n;
    for (int y = 0; y < bh; y++) for (int x = 0; x < bw; x++) if (c[y * bw + x] == 3) { long i = ((long)(y + oy) * w + x + ox) * 4; t++; if (fabs(d[i] - f[0]) + fabs(d[i + 1] - f[1]) + fabs(d[i + 2] - f[2]) > 240) forte++; }
    return forte > t * 0.3;
}

enum { NADA, FORMA, ACHOU };
static int conferir(const uint8_t *reg, int w, int h, int px, int py, const uint8_t *data, int soLegenda, const int *pontos, int npontos, int folga, DetBalao *out) {   // pontos: os da região (y << 16 | x), quando já conhecidos (varredura)
    int x0 = w, x1 = -1, y0 = h, y1 = -1;
    if (pontos) {
        for (int k = 0; k < npontos; k++) { int x = pontos[k] & 0xffff, y = pontos[k] >> 16; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        x0 = MAX(0, x0 - folga); y0 = MAX(0, y0 - folga); x1 = MIN(w - 1, x1 + folga); y1 = MIN(h - 1, y1 + folga);
    } else for (int y = 0, i = 0; y < h; y++) for (int x = 0; x < w; x++, i++) if (reg[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    int bw = x1 - x0 + 3, bh = y1 - y0 + 3;
    if (bw < w * 0.03 || bh < h * 0.01) return NADA;
    int N = bw * bh; uint8_t *c = calloc(N, 1);
    for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) if (reg[y * w + x]) c[(y - y0 + 1) * bw + x - x0 + 1] = 1;
    int *pilha = malloc(N * sizeof(int)), cx[4]; Furos furos = {0, 0, 0};
    preencher(c, bw, bh, 0, 2, pilha, cx);
    for (int i = 0; i < N; i++) if (c[i] == 0) { int n = preencher(c, bw, bh, i, 3, pilha, cx); porFuro(&furos, (Furo){cx[0], cx[1], cx[2], cx[3], n}); }
    free(pilha);
    if (pontos) {   // nenhuma linha de letras: nem precisa separar. Letras coladas em um fundo cheio podem se soltar com outro ajuste
        int *idx = malloc((furos.n + 1) * sizeof(int)), n = 0, grandes = 0; for (int i = 0; i < furos.n; i++) { if (furos.v[i].n > 3) idx[n++] = i; if (furos.v[i].n > 40) grandes++; }
        int tem = temEscrita(furos.v, idx, n, 1); free(idx);
        long cheio = 0; for (int i = 0; i < N; i++) cheio += c[i] != 2;
        if (cheio < (double)w * h * 0.0009 && bw <= w * 0.5) { free(c); free(furos.v); return NADA; }   // pequeno demais, inteiro ou em partes
        if (!tem) {
            int r = grandes >= 2 && furos.n < 12 && N < (double)w * h * 0.1 && cheio > (double)(bw - 2) * (bh - 2) * 0.8 ? FORMA : NADA;
            free(c); free(furos.v); return r;
        }
    }
    int tx = px - x0 + 1, ty = py - y0 + 1;
    if (tx < 0 || ty < 0 || tx >= bw || ty >= bh || c[ty * bw + tx] == 2) { free(c); free(furos.v); return NADA; }

    uint8_t *inteiro = malloc(N); memcpy(inteiro, c, N);
    int toque = ty * bw + tx; uint8_t *partes[12]; int np = separar(c, bw, bh, toque, &furos, partes);
    int resultado = NADA, forma = NADA;
    int *meus = malloc((furos.n + 1) * sizeof(int)), *letras = malloc((furos.n + 1) * sizeof(int)), *fs = malloc((furos.n + 1) * sizeof(int));
    for (int s = 0; s < np && s < 4 && resultado == NADA; s++) {
        const uint8_t *parte = partes[s]; int r = NADA;
        memcpy(c, inteiro, N);
        do {
            for (int i = 0; i < N; i++) if (!parte[i]) c[i] = 2;
            long area = 0, tinta = 0; int a0 = bw, a1 = -1, b0 = bh, b1 = -1;
            for (int y = 0, i = 0; y < bh; y++) for (int x = 0; x < bw; x++, i++) if (c[i] != 2) {
                if (c[i] == 1) area++; else tinta++;
                if (x < a0) a0 = x; if (x > a1) a1 = x; if (y < b0) b0 = y; if (y > b1) b1 = y;
            }
            int cw = a1 - a0 + 3, ch = b1 - b0 + 3; long cheia = area + tinta; double pag = (double)w * h;
            int nm = 0, nl = 0;
            for (int i = 0; i < furos.n; i++) if (parte[meioDe(furos.v[i], bw)]) { meus[nm++] = i; if (furos.v[i].n > 3) letras[nl++] = i; }
            if (cw < w * 0.03 || ch < h * 0.01 || cw > w * 0.92 || ch > h * 0.6) { r = cw > w * 0.5 ? FORMA : NADA; break; }
            if (cheia < pag * 0.0009 || cheia > pag * 0.25) break;
            if (soLegenda && cheia / ((double)(cw - 2) * (ch - 2)) < 0.88) break;
            if (cheia / ((double)cw * ch) < 0.4) { r = FORMA; break; }
            double luz = media(c, w, bw, bh, x0 - 1, y0 - 1, data); int escuro = luz < 80, claro = luz > 222;
            if (nl < (escuro ? 5 : 1) || tinta < cheia * 0.02 || tinta > cheia * 0.62) break;
            if (!temEscrita(furos.v, letras, nl, claro)) break;
            int desenho = 0; for (int i = 0; i < nm; i++) { Furo f = furos.v[meus[i]]; if (f.n > cheia * 0.14 && f.c - f.a + 1 < (f.d - f.b + 1) * 3.5) desenho = 1; }
            if (desenho) break;
            int ta = bw, tb = bh, tc = 0, td = 0; long soma = 0;
            for (int i = 0; i < nl; i++) { Furo f = furos.v[letras[i]]; ta = MIN(ta, f.a); tb = MIN(tb, f.b); tc = MAX(tc, f.c); td = MAX(td, f.d); soma += f.n; }
            if (soma < (double)(tc - ta + 1) * (td - tb + 1) * 0.2) break;
            uint8_t *meu = calloc(w, h);
            for (int y = 0; y < bh; y++) for (int x = 0; x < bw; x++) if (c[y * bw + x] == 1) meu[(y + y0 - 1) * w + x + x0 - 1] = 1;
            int lisa = corLisa(meu, w, h, a0 + x0 - 1, a1 + x0 - 1, b0 + y0 - 1, b1 + y0 - 1, data); free(meu);
            if (!lisa) break;
            if (cheia / areaConvexa(c, bw, bh) < 0.78) break;
            if (!tintaForte(c, bw, bh, x0 - 1, y0 - 1, w, data)) break;

            uint8_t *todos = malloc(N); memcpy(todos, parte, N); long junto = cheia;   // balão conjunto
            for (int o = 0; o < np; o++) {
                if (o == s) continue;
                int nf = 0; long n = 0, t = 0; int ba = 1000000000, bb = 1000000000, bc = 0, bd = 0;
                for (int i = 0; i < furos.n; i++) if (furos.v[i].n > 3 && partes[o][meioDe(furos.v[i], bw)]) { Furo f = furos.v[i]; fs[nf++] = i; t += f.n; ba = MIN(ba, f.a); bb = MIN(bb, f.b); bc = MAX(bc, f.c); bd = MAX(bd, f.d); }
                for (int i = 0; i < N; i++) n += partes[o][i];
                if (!nf || !temEscrita(furos.v, fs, nf, claro) || t < (double)(bc - ba + 1) * (bd - bb + 1) * 0.2 || t > n * 0.62) continue;
                junto += n; for (int i = 0; i < N; i++) if (partes[o][i]) todos[i] = 1;
            }
            long total = 0; for (int i = 0; i < N; i++) if (inteiro[i] != 2) total++;
            if (total < junto * 1.35) for (int i = 0; i < N; i++) if (inteiro[i] != 2) todos[i] = 1;
            if (todos[toque]) {
                int e0 = bw, e1 = 0, f0 = bh, f1 = 0;
                for (int y = 0, i = 0; y < bh; y++) for (int x = 0; x < bw; x++, i++) if (todos[i]) { if (x < e0) e0 = x; if (x > e1) e1 = x; if (y < f0) f0 = y; if (y > f1) f1 = y; }
                int mw = e1 - e0 + 3, mh = f1 - f0 + 3; uint8_t *mascara = calloc(mw, mh);
                for (int y = f0; y <= f1; y++) for (int x = e0; x <= e1; x++) if (todos[y * bw + x]) mascara[(y - f0 + 1) * mw + x - e0 + 1] = 1;
                int ga = 1000000000, gb = 1000000000, gc = 0, gd = 0;
                for (int i = 0; i < furos.n; i++) if (furos.v[i].n > 3 && todos[meioDe(furos.v[i], bw)]) { Furo f = furos.v[i]; ga = MIN(ga, f.a); gb = MIN(gb, f.b); gc = MAX(gc, f.c); gd = MAX(gd, f.d); }
                *out = (DetBalao){x0 + e0 - 2, y0 + f0 - 2, mw, mh, ga - e0 + 1, gb - f0 + 1, gc - ga + 1, gd - gb + 1, mascara};
                r = ACHOU;
            }
            free(todos);
        } while (0);
        if (r == FORMA) forma = FORMA; else if (r == ACHOU) resultado = ACHOU;
    }
    for (int s = 0; s < np; s++) free(partes[s]);
    free(meus); free(letras); free(fs); free(inteiro); free(c); free(furos.v);
    return resultado != NADA ? resultado : forma;
}

static int tentarCor(const uint8_t *data, int w, int h, const double *m, int T, int px, int py, int x0, int x1, int y0, int y1, DetBalao *out) {
    int N = w * h; double cr = m[1] / m[0], cg = m[2] / m[0], cb = m[3] / m[0];
    uint8_t *base = malloc(N);
    for (long i = 0, j = 0; i < N; i++, j += 4) base[i] = fabs(data[j] - cr) < T && fabs(data[j + 1] - cg) < T && fabs(data[j + 2] - cb) < T;
    int *pilha = malloc(N * sizeof(int)); int resultado = 0;
    static const int raios[] = {0, 1, 2, 3, 5};
    int nr = T > 30 ? 5 : 2;
    for (int k = 0; k < nr && !resultado; k++) {
        int r = raios[k]; uint8_t *livre = r ? encolher(base, w, h, r) : memcpy(malloc(N), base, N), *reg = NULL;
        for (int t = 0; t < 8; t++) {
            int s = semente(livre, w, px, py, x0, x1, y0, y1); if (s < 0) break;
            int cont = 0; reg = espalhar(livre, w, h, s, N * 0.4, &cont, pilha);
            if (!reg || cont > N * 0.0006) break;
            for (int y = MAX(0, y0 - 40); y <= MIN(h - 1, y1 + 40); y++) for (int x = MAX(0, x0 - 40); x <= MIN(w - 1, x1 + 40); x++) if (reg[y * w + x]) livre[y * w + x] = 0;
            free(reg); reg = NULL;
        }
        free(livre);
        if (!reg) continue;
        if (r) recuperar(reg, base, w, h, r, pilha);
        int b = conferir(reg, w, h, px, py, data, T < 30, NULL, 0, 0, out); free(reg);
        if (b == ACHOU) resultado = 1; else if (b == NADA) break;
    }
    free(base); free(pilha);
    return resultado;
}

int det_balao(const uint8_t *data, int w, int h, double fx, double fy, DetBalao *out) {
    int px = arredonda(fx), py = arredonda(fy);
    if (px < 0 || py < 0 || px >= w || py >= h) return 0;
    int R = MAX(8, arredonda(w * 0.02)), x0 = MAX(0, px - R), x1 = MIN(w - 1, px + R), y0 = MAX(0, py - R), y1 = MIN(h - 1, py + R);
    double (*caixas)[4] = calloc(512, sizeof *caixas); int ordem[512], n = 0;
    for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) {
        long i = (long)(y * w + x) * 4; int k = (data[i] >> 5) << 6 | (data[i + 1] >> 5) << 3 | data[i + 2] >> 5;
        if (!caixas[k][0]) ordem[n++] = k;
        caixas[k][0]++; caixas[k][1] += data[i]; caixas[k][2] += data[i + 1]; caixas[k][3] += data[i + 2];
    }
    for (int a = 1; a < n; a++) { int x = ordem[a], b = a - 1; while (b >= 0 && caixas[ordem[b]][0] < caixas[x][0]) { ordem[b + 1] = ordem[b]; b--; } ordem[b + 1] = x; }
    double total = (double)(x1 - x0 + 1) * (y1 - y0 + 1); int achou = 0;
    for (int t = 0; t < 2 && !achou; t++) for (int i = 0; i < n && i < 3 && !achou; i++) {
        if (i && !(caixas[ordem[i]][0] > total * 0.12)) continue;
        achou = tentarCor(data, w, h, caixas[ordem[i]], t ? 24 : 46, px, py, x0, x1, y0, y1, out);
    }
    free(caixas);
    return achou;
}

/* ===================== quadros ===================== */
typedef struct { int w, h; const uint8_t *d; double cores[4][3]; int ncores; } Pag;
typedef struct { int feito; uint8_t *m; int *marca; int (*caixas)[4]; int ncaixas; int (*pronto)[4]; uint8_t *estado; } Fora;
typedef struct { int x, y, w, h, faixa; } Q;

static void coresDeVao(Pag *p) {
    const uint8_t *d = p->d; int w = p->w, h = p->h, faixa = MAX(3, arredonda(w * 0.015)), n = 0, total = 0;
    double (*cont)[4] = calloc(4096, sizeof *cont); int *ordem = malloc(4096 * sizeof(int));
    for (int j = 0; j < h; j += 2) for (int i = 0; i < w; i += 2) {
        if (i >= faixa && i < w - faixa && j >= faixa && j < h - faixa) { i = w - faixa - 2; continue; }
        long k = (long)(j * w + i) * 4; int q = (d[k] >> 4) << 8 | (d[k + 1] >> 4) << 4 | d[k + 2] >> 4;
        if (!cont[q][0]) ordem[n++] = q;
        total++; cont[q][0]++; cont[q][1] += d[k]; cont[q][2] += d[k + 1]; cont[q][3] += d[k + 2];
    }
    double neutras[2][3] = {{252, 252, 252}, {6, 6, 6}}; memcpy(p->cores, neutras, sizeof neutras); p->ncores = 2;
    int a = -1, b = -1;   // as duas mais comuns acima de 30%
    for (int i = 0; i < n; i++) { int q = ordem[i]; if (!(cont[q][0] > total * 0.3)) continue; if (a < 0 || cont[q][0] > cont[a][0]) { b = a; a = q; } else if (b < 0 || cont[q][0] > cont[b][0]) b = q; }
    int duas[2] = {a, b};
    for (int k = 0; k < 2; k++) if (duas[k] >= 0) {
        double c[3]; for (int i = 0; i < 3; i++) c[i] = cont[duas[k]][i + 1] / cont[duas[k]][0];
        int perto = 0; for (int m = 0; m < 2; m++) perto |= fabs(c[0] - neutras[m][0]) < 14 && fabs(c[1] - neutras[m][1]) < 14 && fabs(c[2] - neutras[m][2]) < 14;
        if (!perto) memcpy(p->cores[p->ncores++], c, sizeof c);
    }
    free(cont); free(ordem);
}
static uint8_t *vaos(const Pag *p, const double *c, int r) {
    const uint8_t *d = p->d; int w = p->w, h = p->h, N = w * h;
    uint8_t *m = malloc(N);
    for (long n = 0, k = 0; n < N; n++, k += 4) m[n] = fabs(d[k] - c[0]) < 44 && fabs(d[k + 1] - c[1]) < 44 && fabs(d[k + 2] - c[2]) < 44;
    if (r) {
        uint8_t *t = malloc(N);
        for (int j = 0; j < h; j++) for (int i = 0, n = j * w; i < w; i++, n++) { int v = 1; for (int q = MAX(0, i - r), e = MIN(w - 1, i + r); q <= e; q++) if (!m[j * w + q]) { v = 0; break; } t[n] = v; }
        for (int j = 0; j < h; j++) { int s = MAX(0, j - r), e = MIN(h - 1, j + r); for (int i = 0; i < w; i++) { int v = 1; for (int q = s; q <= e; q++) if (!t[q * w + i]) { v = 0; break; } m[j * w + i] = v; } }
        free(t);
    }
    uint8_t *fora = calloc(N, 1); int *pl = malloc(N * sizeof(int)), topo = 0;
#define POE(n_) do { int n2 = (n_); if (m[n2] && !fora[n2]) { fora[n2] = 1; pl[topo++] = n2; } } while (0)
    for (int i = 0; i < w; i++) { POE(i); POE((h - 1) * w + i); }
    for (int j = 0; j < h; j++) { POE(j * w); POE(j * w + w - 1); }
    if (topo < (w + h) * 0.01) { free(m); free(pl); free(fora); return NULL; }
    while (topo) { int n = pl[--topo], i = n % w; if (i) POE(n - 1); if (i < w - 1) POE(n + 1); if (n >= w) POE(n - w); if (n < N - w) POE(n + w); }
#undef POE
    free(m); free(pl);
    return fora;
}
static void pedacos(Fora *f, int w, int h) {
    int N = w * h, *pl = malloc(N * sizeof(int)), cap = 64; f->marca = malloc(N * sizeof(int)); f->caixas = malloc(cap * sizeof *f->caixas); f->ncaixas = 0;
    for (int i = 0; i < N; i++) f->marca[i] = -1;
    for (int s = 0; s < N; s++) {
        if (f->m[s] || f->marca[s] >= 0) continue;
        int id = f->ncaixas, topo = 0, a = w, b = h, c = 0, e = 0;
#define POE(n_) do { int n2 = (n_); if (!f->m[n2] && f->marca[n2] < 0) { f->marca[n2] = id; pl[topo++] = n2; } } while (0)
        POE(s);
        while (topo) {
            int n = pl[--topo], i = n % w, j = n / w;
            if (i < a) a = i; if (i > c) c = i; if (j < b) b = j; if (j > e) e = j;
            if (i) POE(n - 1); if (i < w - 1) POE(n + 1); if (j) POE(n - w); if (j < h - 1) POE(n + w);
        }
#undef POE
        if (f->ncaixas == cap) { cap *= 2; f->caixas = realloc(f->caixas, cap * sizeof *f->caixas); }
        int *cx = f->caixas[f->ncaixas++]; cx[0] = a; cx[1] = b; cx[2] = c; cx[3] = e;
    }
    free(pl);
    f->pronto = malloc((f->ncaixas + 1) * sizeof *f->pronto); f->estado = calloc(f->ncaixas + 1, 1);
}

typedef struct { const uint8_t *fora; int w, h, x, y, colorido, vaos; int caixa[4]; double corte; } Rec;
static double fracaoVao(const Rec *r, int eixo, int n) {
    int a = r->caixa[1 - eixo], b = r->caixa[3 - eixo]; long s = 0;
    if (eixo) for (long t = a, k = (long)n * r->w + a; t <= b; t++, k++) s += r->fora[k];
    else for (long t = a, k = (long)a * r->w + n; t <= b; t++, k += r->w) s += r->fora[k];
    return (double)s / (b - a + 1);
}
static int cortarVao(Rec *r, int eixo) {
    int ini = r->caixa[eixo], fim = r->caixa[eixo + 2], alvo = eixo ? r->y : r->x, nf = 0;
    int *fa = malloc((fim - ini + 3) * 2 * sizeof(int));
    for (int n = ini, s = -1; n <= fim + 1; n++) {
        if (n <= fim && fracaoVao(r, eixo, n) >= r->corte) { if (s < 0) s = n; }
        else if (s >= 0) { fa[nf * 2] = s; fa[nf * 2 + 1] = n - 1; nf++; s = -1; }
    }
    r->vaos += nf; double minimo = (eixo ? r->h : r->w) * 0.04; int a = ini, b = fim;
    for (int k = 0; k < nf; k++) {
        int s = fa[k * 2], e = fa[k * 2 + 1];
        if (alvo >= s && alvo <= e) { free(fa); return 0; }
        if (r->corte < 0.9 && (s - ini < minimo || fim - e < minimo)) continue;
        if (e < alvo) a = MAX(a, e + 1); else b = MIN(b, s - 1);
    }
    free(fa);
    if (a == ini && b == fim) return 0;
    r->caixa[eixo] = a; r->caixa[eixo + 2] = b; return 1;
}
static int lado(const Rec *r, int eixo, int n, int max) {
    return n < 0 || n >= max || n < max * 0.012 || n > max * 0.988 || fracaoVao(r, eixo, n) >= (r->colorido ? 0.88 : 0.55);
}
static int calcular(Rec *r, const Fora *f, const double *cor, int *out) {
    int w = r->w, h = r->h, x = r->x, y = r->y;
    double mx = MAX(cor[0], MAX(cor[1], cor[2])), mn = MIN(cor[0], MIN(cor[1], cor[2]));
    r->corte = 0.7;
    if (r->fora[y * w + x]) {
        if (mx - mn > 60) return 0;
        r->caixa[0] = 0; r->caixa[1] = 0; r->caixa[2] = w - 1; r->caixa[3] = h - 1; r->corte = 0.985;
    } else memcpy(r->caixa, f->caixas[f->marca[y * w + x]], sizeof r->caixa);
    for (int v = 0; v < 8; v++) if (!cortarVao(r, 1) && !cortarVao(r, 0)) break;
    {
        int a = r->caixa[0], b = r->caixa[1], c = r->caixa[2], e = r->caixa[3]; double bw = c - a + 1, bh = e - b + 1;
        if (x < a || x > c || y < b || y > e) return 0;
        if (bw < w * 0.16 || bh < h * 0.08 || bw * bh < (double)w * h * 0.03 || bw * bh > (double)w * h * 0.88) return 0;
        if (!(lado(r, 1, b - 1, h) && lado(r, 1, e + 1, h) && lado(r, 0, a - 1, w) && lado(r, 0, c + 1, w))) return 0;
        for (int v = 0; v < 2; v++) for (int eixo = 0; eixo < 2; eixo++) {
            while (fracaoVao(r, eixo, r->caixa[eixo]) > 0.93 && r->caixa[eixo] < r->caixa[eixo + 2]) r->caixa[eixo]++;
            while (fracaoVao(r, eixo, r->caixa[eixo + 2]) > 0.93 && r->caixa[eixo] < r->caixa[eixo + 2]) r->caixa[eixo + 2]--;
        }
        if (r->caixa[2] - r->caixa[0] > (c - a) * 0.6 && r->caixa[3] - r->caixa[1] > (e - b) * 0.6 && x >= r->caixa[0] && x <= r->caixa[2] && y >= r->caixa[1] && y <= r->caixa[3]) memcpy(out, r->caixa, sizeof r->caixa);
        else { out[0] = a; out[1] = b; out[2] = c; out[3] = e; }
        return 1;
    }
}
static int recortar(Fora *f, const Pag *p, int x, int y, const double *cor, int *out) {
    int id = f->marca[y * p->w + x];
    if (id >= 0 && f->estado[id]) { if (f->estado[id] == 2) memcpy(out, f->pronto[id], sizeof f->pronto[id]); return f->estado[id] == 2; }
    double mx = MAX(cor[0], MAX(cor[1], cor[2])), mn = MIN(cor[0], MIN(cor[1], cor[2]));
    Rec r = {f->m, p->w, p->h, x, y, mx - mn > 24 || (cor[0] > 40 && cor[0] < 215), 0, {0, 0, 0, 0}, 0.7};
    int ok = calcular(&r, f, cor, out);
    if (id >= 0 && !r.vaos) { f->estado[id] = ok ? 2 : 1; if (ok) memcpy(f->pronto[id], out, sizeof f->pronto[id]); }
    return ok;
}
static int achar(const Pag *p, Fora *foras, double px, double py, Q *q) {
    int w = p->w, h = p->h, x = (int)floor(px), y = (int)floor(py);
    if (x < 0 || y < 0 || x >= w || y >= h) return 0;
    static const int raios[] = {1, 0, 3};
    for (int i = 0; i < p->ncores; i++) for (int k = 0; k < 3; k++) {
        Fora *f = &foras[i * 3 + k];
        if (!f->feito) { f->feito = 1; f->m = vaos(p, p->cores[i], raios[k]); if (f->m) pedacos(f, w, h); }
        int cx[4];
        if (f->m && recortar(f, p, x, y, p->cores[i], cx)) { *q = (Q){cx[0], cx[1], cx[2] - cx[0] + 1, cx[3] - cx[1] + 1, 0}; return 1; }
    }
    return 0;
}
static int ini_(const Q *q, int eixo) { return eixo ? q->y : q->x; }
static int fim_(const Q *q, int eixo) { return eixo ? q->y + q->h : q->x + q->w; }
static void ordenarPor(Q *v, int n, int eixo) { for (int a = 1; a < n; a++) { Q x = v[a]; int b = a - 1; while (b >= 0 && ini_(&v[b], eixo) > ini_(&x, eixo)) { v[b + 1] = v[b]; b--; } v[b + 1] = x; } }
static int separarFaixas(Q *v, int n, int eixo) {   // ordena e devolve onde cortar (0 = não dá)
    ordenarPor(v, n, eixo); double max = fim_(&v[0], eixo);
    for (int i = 1; i < n; i++) {
        int menor = 1000000000; for (int k = 0; k < n; k++) menor = MIN(menor, fim_(&v[k], eixo) - ini_(&v[k], eixo));
        if (ini_(&v[i], eixo) >= max - menor * 0.12) return i;
        max = MAX(max, fim_(&v[i], eixo));
    }
    return 0;
}
static void ordenar(Q *v, int n, int de) {
    if (n < 2) return;
    Q *s = malloc(n * sizeof(Q)); memcpy(s, v, n * sizeof(Q));
    int k = separarFaixas(s, n, 1);
    if (k) { ordenar(s, k, de); ordenar(s + k, n - k, de); memcpy(v, s, n * sizeof(Q)); free(s); return; }
    memcpy(s, v, n * sizeof(Q)); k = separarFaixas(s, n, 0);
    if (k) {
        ordenar(s, k, de); ordenar(s + k, n - k, de);
        if (de) { memcpy(v, s + k, (n - k) * sizeof(Q)); memcpy(v + n - k, s, k * sizeof(Q)); } else memcpy(v, s, n * sizeof(Q));
        free(s); return;
    }
    free(s);
    for (int a = 1; a < n; a++) { Q x = v[a]; int b = a - 1; while (b >= 0 && (v[b].y > x.y || (v[b].y == x.y && (v[b].x - x.x) * (de ? -1 : 1) > 0))) { v[b + 1] = v[b]; b--; } v[b + 1] = x; }
}
static long comum(Q a, Q b) { return (long)MAX(0, MIN(a.x + a.w, b.x + b.w) - MAX(a.x, b.x)) * MAX(0, MIN(a.y + a.h, b.y + b.h) - MAX(a.y, b.y)); }

int det_quadros(const uint8_t *d, int w, int h, int de, DetQuadro *saida, int cabe) {
    Pag p = {w, h, d, {{0}}, 0}; coresDeVao(&p);
    Fora *foras = calloc(12, sizeof(Fora)); Q *l = malloc(400 * sizeof(Q)); int n = 0;
    for (int j = 0; j < 18; j++) for (int i = 0; i < 9; i++) {
        double x = ((i + 0.5) / 9) * w, y = ((j + 0.5) / 18) * h; int dentro = 0;
        for (int k = 0; k < n; k++) if (x >= l[k].x && x <= l[k].x + l[k].w && y >= l[k].y && y <= l[k].y + l[k].h) { dentro = 1; break; }
        if (dentro) continue;
        Q q; if (!achar(&p, foras, x, y, &q)) continue;
        long a = (long)q.w * q.h; int repetido = 0;
        for (int k = 0; k < n; k++) if (comum(q, l[k]) > MIN(a, (long)l[k].w * l[k].h) * 0.4) { repetido = 1; break; }
        if (!repetido) l[n++] = q;
    }
    for (int i = 0; i < 12; i++) { free(foras[i].m); free(foras[i].marca); free(foras[i].caixas); free(foras[i].pronto); free(foras[i].estado); }
    free(foras);
    double area = 0; for (int k = 0; k < n; k++) area += (double)l[k].w * l[k].h;
    if (area < (double)w * h * 0.35) n = 0;
    else {   // desenho solto entre os quadros: a faixa inteira vira uma cena
        uint8_t *livre = malloc(h); memset(livre, 1, h); int molduras = n;
        for (int k = 0; k < molduras; k++) for (int y = MAX(0, l[k].y); y < MIN(h, l[k].y + l[k].h); y++) livre[y] = 0;
        for (int y = 0, s = -1; y <= h; y++) {
            if (y < h && livre[y]) { if (s < 0) s = y; continue; }
            if (s >= 0 && y - s >= h * 0.08) {
                int a = w, c = 0, b = y, e = s; long q = 0, k0 = (long)(MIN(h - 1, s + 2) * w + 2) * 4;
                for (int j = s; j < y; j += 2) for (int i = 0; i < w; i += 2) {
                    long k = (long)(j * w + i) * 4;
                    if (abs(d[k] - d[k0]) + abs(d[k + 1] - d[k0 + 1]) + abs(d[k + 2] - d[k0 + 2]) > 120) { q++; if (i < a) a = i; if (i > c) c = i; if (j < b) b = j; if (j > e) e = j; }
                }
                if (q * 4 > (double)(y - s) * w * 0.03 && e - b > h * 0.06) { int m = arredonda(w * 0.02); a = MAX(0, a - m); c = MIN(w - 1, c + m); l[n++] = (Q){a, s, c - a + 1, y - s, 1}; }
            }
            s = -1;
        }
        free(livre);
    }
    ordenar(l, n, de);
    int t = MIN(n, cabe); for (int i = 0; i < t; i++) saida[i] = (DetQuadro){l[i].x, l[i].y, l[i].w, l[i].h};
    free(l);
    return t;
}

/* ===================== todos os balões da página ===================== */
// Mesmas decisões de det_balao, mas agrupando os pontos pela cor do fundo: cada cor é calculada uma vez só,
// e só uma fica na memória por vez.
enum { PASSO = 16 };
typedef struct { int px, py, cor; } Semente;   // cor: r,g,b divididos por PASSO
// Mapas de 1 bit por ponto, em linhas de "passo" palavras: engrossar e comparar cores vale 32 pontos por conta
typedef struct { int w, h, passo; const uint8_t *d; uint32_t *plano[2][3][17], *base, *livre[5], *fim1[5], *fim2[5]; uint8_t *reg; int *fila; } Cor;   // fim1: tenta engrossar mais; fim2: não é balão
#define BIT(m, x, y) ((m)[(y) * passo + ((x) >> 5)] >> ((x) & 31) & 1)
#define LIGA(m, x, y) ((m)[(y) * passo + ((x) >> 5)] |= 1u << ((x) & 31))
#define APAGA(m, x, y) ((m)[(y) * passo + ((x) >> 5)] &= ~(1u << ((x) & 31)))

static int parecePapel(const uint8_t *d, int w, int h, int cx, int cy, int R) {
    int x0 = MAX(0, cx - R), x1 = MIN(w - 1, cx + R), y0 = MAX(0, cy - R), y1 = MIN(h - 1, cy + R), n[512] = {0}, total = 0, maior = 0, k = 0;
    for (int y = y0; y <= y1; y += 2) for (int x = x0; x <= x1; x += 2) { const uint8_t *p = d + (y * w + x) * 4; int q = (p[0] >> 5) << 6 | (p[1] >> 5) << 3 | p[2] >> 5; total++; if (++n[q] > maior) { maior = n[q]; k = q; } }
    if (maior < total * 0.25) return 0;
    int r = (k >> 6) * 32 + 16, g = ((k >> 3) & 7) * 32 + 16, b = (k & 7) * 32 + 16, fora = 0;
    for (int y = y0; y <= y1; y += 2) for (int x = x0; x <= x1; x += 2) { const uint8_t *p = d + (y * w + x) * 4; if (abs(p[0] - r) + abs(p[1] - g) + abs(p[2] - b) > 200) fora++; }
    return fora >= total * 0.05;
}
// as duas cores mais comuns em volta do ponto; -1 quando não serve de papel
static void coresEm(const uint8_t *d, int w, int h, int px, int py, int R, int *cores) {
    int x0 = MAX(0, px - R), x1 = MIN(w - 1, px + R), y0 = MAX(0, py - R), y1 = MIN(h - 1, py + R), c[512][4]; memset(c, 0, sizeof c);
    for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) { const uint8_t *p = d + (y * w + x) * 4; int *q = c[(p[0] >> 5) << 6 | (p[1] >> 5) << 3 | p[2] >> 5]; q[0]++; q[1] += p[0]; q[2] += p[1]; q[3] += p[2]; }
    int a = -1, b = -1;
    for (int k = 0; k < 512; k++) if (c[k][0]) { if (a < 0 || c[k][0] > c[a][0]) { b = a; a = k; } else if (b < 0 || c[k][0] > c[b][0]) b = k; }
    if (b >= 0 && !(c[b][0] > (x1 - x0 + 1) * (y1 - y0 + 1) * 0.12)) b = -1;
    int dois[2] = {a, b};
    for (int i = 0; i < 2; i++) {
        cores[i] = -1; if (dois[i] < 0) continue;
        int *q = c[dois[i]], r = arredonda((double)q[1] / q[0] / PASSO), g = arredonda((double)q[2] / q[0] / PASSO), z = arredonda((double)q[3] / q[0] / PASSO);
        double luz = (r * 3 + g * 6 + z) * PASSO / 10.0; if (luz > 48 && luz < 100) continue;   // meio-tom escuro nunca é papel
        cores[i] = r << 10 | g << 5 | z;
    }
}
static void abrirCor(Cor *c, const uint8_t *d, int w, int h) {
    memset(c, 0, sizeof *c); c->w = w; c->h = h; c->d = d; c->passo = (w + 31) >> 5;
    size_t n = (size_t)c->passo * h * 4; c->base = malloc(n); c->reg = calloc((size_t)w * h, 1); c->fila = malloc((size_t)w * h * sizeof(int));
}
static void fecharCor(Cor *c) {
    for (int k = 0; k < 5; k++) { free(c->livre[k]); free(c->fim1[k]); free(c->fim2[k]); }
    for (int t = 0; t < 2; t++) for (int k = 0; k < 3; k++) for (int v = 0; v < 17; v++) free(c->plano[t][k][v]);
    free(c->base); free(c->reg); free(c->fila);
}
// pontos em que um canal está perto do nível v
static const uint32_t *plano(Cor *c, int T, int canal, int v) {
    uint32_t **p = &c->plano[T > 30][canal][v]; if (*p) return *p;
    *p = malloc((size_t)c->passo * c->h * 4); int lo = v * PASSO - T, vao = 2 * T - 1; const uint8_t *d = c->d + canal; uint32_t *o = *p;   // |cor - v| < T
    for (int y = 0; y < c->h; y++) for (int x = 0; x < c->w; x += 32) {
        uint32_t b = 0; int n = MIN(32, c->w - x); for (int k = 0; k < n; k++, d += 4) b |= (uint32_t)((unsigned)(*d - lo - 1) < (unsigned)vao) << k;
        *o++ = b;
    }
    return *p;
}
static void prepararCor(Cor *c, int cor, int T) {
    const uint32_t *r = plano(c, T, 0, cor >> 10), *g = plano(c, T, 1, (cor >> 5) & 31), *b = plano(c, T, 2, cor & 31);
    for (long i = 0, n = (long)c->passo * c->h; i < n; i++) c->base[i] = r[i] & g[i] & b[i];
    for (int k = 0; k < 5; k++) { free(c->livre[k]); c->livre[k] = NULL; }
}
// sobra o ponto que tem todos os vizinhos até r livres (fora da página conta como livre)
static uint32_t *encolherBits(const Cor *c, int r) {
    int P = c->passo, h = c->h; long n = (long)P * h; uint32_t *a = malloc(n * 4), *s = malloc(n * 4), resto = c->w & 31 ? ~0u << (c->w & 31) : 0;
    for (int y = 0; y < h; y++) {
        const uint32_t *m = c->base + (long)y * P; uint32_t *o = a + (long)y * P;
        for (int i = 0; i < P; i++) {
            uint32_t e = i ? m[i - 1] : ~0u, u = m[i] | (i == P - 1 ? resto : 0), d = i < P - 1 ? m[i + 1] | (i + 1 == P - 1 ? resto : 0) : ~0u, v = u;
            for (int k = 1; k <= r; k++) v &= (u << k | e >> (32 - k)) & (u >> k | d << (32 - k));
            o[i] = v;
        }
    }
    for (int y = 0; y < h; y++) {
        uint32_t *o = s + (long)y * P; memcpy(o, a + (long)y * P, P * 4);
        for (int k = MAX(0, y - r); k <= MIN(h - 1, y + r); k++) if (k != y) { const uint32_t *m = a + (long)k * P; for (int i = 0; i < P; i++) o[i] &= m[i]; }
        o[P - 1] &= ~resto;
    }
    free(a); return s;
}
static int sementeBits(const uint32_t *m, int passo, int px, int py, int x0, int x1, int y0, int y1, int *sx, int *sy) {
    long d = -1;
    for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) {
        if (!m[y * passo + (x >> 5)]) { x |= 31; continue; }
        if (!BIT(m, x, y)) continue;
        long q = (long)(x - px) * (x - px) + (long)(y - py) * (y - py); if (d < 0 || q < d) { d = q; *sx = x; *sy = y; }
    }
    return d >= 0;
}
static int balaoNaCor(Cor *c, int T, int px, int py, int R, DetBalao *out) {
    static const int raios[] = {0, 1, 2, 3, 5};
    int w = c->w, h = c->h, passo = c->passo, N = w * h, x0 = MAX(0, px - R), x1 = MIN(w - 1, px + R), y0 = MAX(0, py - R), y1 = MIN(h - 1, py + R), limite = (int)ceil(N * 0.4); size_t tam = (size_t)passo * h * 4;
    for (int k = 0; k < (T > 30 ? 5 : 2); k++) {
        int r = raios[k];
        if (!c->livre[k]) {
            c->livre[k] = r ? encolherBits(c, r) : memcpy(malloc(tam), c->base, tam);
            if (!c->fim1[k]) { c->fim1[k] = malloc(tam); c->fim2[k] = malloc(tam); } memset(c->fim1[k], 0, tam); memset(c->fim2[k], 0, tam);
        }
        uint32_t *m = c->livre[k], *f1 = c->fim1[k], *f2 = c->fim2[k]; uint8_t *reg = c->reg; int *p = c->fila, n = 0, sx = 0, sy = 0, tem = 0, achou = 0;
        for (int t = 0; t < 8 && !achou; t++) {
            tem = sementeBits(m, passo, px, py, x0, x1, y0, y1, &sx, &sy); if (!tem || BIT(f1, sx, sy) || BIT(f2, sx, sy)) break;
            int lados = 0, ruim = 0; n = 1; p[0] = sy << 16 | sx; reg[sy * w + sx] = 1;
            for (int j = 0; j < n; j++) {
                int q = p[j], x = q & 0xffff, y = q >> 16, i = y * w + x;
                if (BIT(f1, x, y) || BIT(f2, x, y)) { ruim = 1; break; }
                if (x == 0) lados |= 1; if (x == w - 1) lados |= 2; if (y == 0) lados |= 4; if (y == h - 1) lados |= 8;
                if (j >= limite || (lados & (lados - 1))) { ruim = 1; break; }   // grande demais ou margem
                if (x > 0 && !reg[i - 1] && BIT(m, x - 1, y)) { reg[i - 1] = 1; p[n++] = q - 1; }
                if (x < w - 1 && !reg[i + 1] && BIT(m, x + 1, y)) { reg[i + 1] = 1; p[n++] = q + 1; }
                if (y > 0 && !reg[i - w] && BIT(m, x, y - 1)) { reg[i - w] = 1; p[n++] = q - 65536; }
                if (y < h - 1 && !reg[i + w] && BIT(m, x, y + 1)) { reg[i + w] = 1; p[n++] = q + 65536; }
            }
            if (ruim) { for (int j = 0; j < n; j++) { int x = p[j] & 0xffff, y = p[j] >> 16; LIGA(f1, x, y); APAGA(f2, x, y); reg[y * w + x] = 0; } break; }
            if (n > N * 0.0006) { achou = 1; break; }
            for (int j = 0; j < n; j++) { int x = p[j] & 0xffff, y = p[j] >> 16; APAGA(m, x, y); reg[y * w + x] = 0; }   // miolo de letra: pula
        }
        if (tem && !achou && BIT(f2, sx, sy)) return 0;
        if (!achou) continue;
        int fila = n, ini = 0;   // devolve a beirada que o engrossamento tirou
        for (int v = 0; v < r; v++) {
            int ate = fila;
            for (int j = ini; j < ate; j++) { static const int dx[] = {-1, 1, 0, 0}, dy[] = {0, 0, -1, 1};
                for (int q = 0; q < 4; q++) { int x = (p[j] & 0xffff) + dx[q], y = (p[j] >> 16) + dy[q]; if (y < 1 || y >= h - 1 || x < 1 || x >= w - 1 || reg[y * w + x] || !BIT(c->base, x, y)) continue; reg[y * w + x] = 1; p[fila++] = y << 16 | x; } }
            ini = ate;
        }
        int b = conferir(reg, w, h, sx, sy, c->d, T < 30, p, n, r, out);
        for (int j = 0; j < fila; j++) reg[(p[j] >> 16) * w + (p[j] & 0xffff)] = 0;
        if (b == ACHOU) return 1;
        uint32_t *f = b == FORMA ? f1 : f2; for (int j = 0; j < n; j++) { int x = p[j] & 0xffff, y = p[j] >> 16; LIGA(f, x, y); }
        if (b == NADA) return 0;
    }
    return 0;
}

// Num toque a pessoa já escolheu o balão; aqui é preciso separar de rosto, janela de prédio e céu estrelado
typedef struct { double luz; int menor; } Tom;
static int porTom(const void *p, const void *q) { double a = ((const Tom *)p)->luz, b = ((const Tom *)q)->luz; return a < b ? -1 : a > b; }
static double luzEm(const uint8_t *d, long i) { return (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10.0; }
static int falaMesmo(const uint8_t *d, int w, int h, const DetBalao *b) {
    Tom *t = malloc((size_t)(b->w / 3 + 1) * (b->h / 3 + 1) * sizeof *t); int nt = 0; long n = 0;
    for (int y = 0; y < b->h; y++) for (int x = 0; x < b->w; x++) if (b->mascara[y * b->w + x]) { n++; if (x % 3 == 0 && y % 3 == 0) { long i = (long)(y + b->y) * w + x + b->x; t[nt++] = (Tom){luzEm(d, i), MIN(d[i * 4], MIN(d[i * 4 + 1], d[i * 4 + 2]))}; } }
    if (!nt) { free(t); return 0; }
    qsort(t, nt, sizeof *t, porTom); double papel = t[nt >> 1].luz; int menor = t[nt >> 1].menor; free(t);
    if (papel >= 40 && papel <= 110) return 0;
    // letras: manchas do lado oposto do papel (escuras no claro, claras no escuro)
    int W = b->tw, H = b->th, letras = 0; long tinta = 0, avesso = 0; if (W < 1 || H < 1) return 0;
    uint8_t *m = calloc(W, H); int *p = malloc((size_t)W * H * sizeof(int));
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
        int X = b->x + b->tx + x, Y = b->y + b->ty + y; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        double v = luzEm(d, (long)Y * w + X) - papel; m[y * W + x] = papel > 110 ? v < -60 : v > 60;
        if (papel > 110 && papel < 225 && v > 15) avesso++;
    }
    for (int s = 0; s < W * H; s++) if (m[s]) {
        int topo = 0, k = 0; p[topo++] = s; m[s] = 0;
        while (topo) { int i = p[--topo], x = i % W, y = i / W; k++;
            if (x > 0 && m[i - 1]) { m[i - 1] = 0; p[topo++] = i - 1; } if (x < W - 1 && m[i + 1]) { m[i + 1] = 0; p[topo++] = i + 1; }
            if (y > 0 && m[i - W]) { m[i - W] = 0; p[topo++] = i - W; } if (y < H - 1 && m[i + W]) { m[i + W] = 0; p[topo++] = i + W; } }
        if (k > 3) { letras++; tinta += k; }
    }
    free(m); free(p);
    if (!letras || avesso > tinta) return 0;
    if (papel < 40) return (double)b->w * b->h < (double)w * h * 0.12 && letras >= 5;
    return menor > 200 || n > (b->w - 2) * (b->h - 2) * 0.9 || letras >= 7;   // papel colorido: caixa de legenda ou bastante letra
}
static double emComum(const DetBalao *a, const DetBalao *b) { return (double)MAX(0, MIN(a->x + a->w, b->x + b->w) - MAX(a->x, b->x)) * MAX(0, MIN(a->y + a->h, b->y + b->h) - MAX(a->y, b->y)) / MIN((double)a->w * a->h, (double)b->w * b->h); }

int det_todos(const uint8_t *d, int w, int h, DetBalao *saida, int cabe, const volatile int *parar) {
    double passo = w > h ? h / 48.0 : w / 34.0; int R = MAX(8, arredonda(w * 0.02)), n = 0, ns = 0, na = 0;
    Semente *s = malloc(((size_t)(w / passo) + 2) * ((size_t)(h / passo) + 2) * 2 * sizeof *s);
    for (double y = passo / 2; y < h; y += passo) for (double x = passo / 2; x < w; x += passo) {
        int px = arredonda(x), py = arredonda(y), c[2]; if (px >= w || py >= h || !parecePapel(d, w, h, px, py, R)) continue;
        coresEm(d, w, h, px, py, R, c);
        for (int k = 0; k < 2; k++) if (c[k] >= 0 && !(k && c[1] == c[0])) s[ns++] = (Semente){px, py, c[k]};
    }
    Cor c; abrirCor(&c, d, w, h);
    int *conta = calloc(32768, sizeof(int)), *ordem = malloc(32768 * sizeof(int));
    for (int i = 0; i < ns; i++) if (!conta[s[i].cor]++) ordem[na++] = s[i].cor;
    for (int a = 1; a < na; a++) { int x = ordem[a], b = a - 1; while (b >= 0 && conta[ordem[b]] < conta[x]) { ordem[b + 1] = ordem[b]; b--; } ordem[b + 1] = x; }   // as cores mais comuns primeiro
    for (int t = 0; t < 2; t++) for (int a = 0; a < na; a++) {
        int pronta = 0, T = t ? 24 : 46; if (parar && *parar) break;
        for (int i = 0; i < ns; i++) {
            if (s[i].cor != ordem[a]) continue;
            int coberto = 0; for (int k = 0; k < n && !coberto; k++) coberto = s[i].px >= saida[k].x && s[i].px <= saida[k].x + saida[k].w && s[i].py >= saida[k].y && s[i].py <= saida[k].y + saida[k].h;
            if (coberto) continue;
            if (!pronta) { prepararCor(&c, ordem[a], T); pronta = 1; }
            DetBalao b; if (!balaoNaCor(&c, T, s[i].px, s[i].py, R, &b)) continue;
            int repetido = 0; for (int k = 0; k < n && !repetido; k++) repetido = emComum(&saida[k], &b) > 0.6;
            if (repetido || n >= cabe || !falaMesmo(d, w, h, &b)) { free(b.mascara); continue; }
            saida[n++] = b;
        }
    }
    fecharCor(&c); free(conta); free(ordem); free(s);
    return n;
}

// Um toque, com as mesmas contas da varredura: bem mais leve que det_balao em aparelho fraco
int det_ponto(const uint8_t *d, int w, int h, double fx, double fy, DetBalao *saida) {
    int px = arredonda(fx), py = arredonda(fy), R = MAX(8, arredonda(w * 0.02)), cores[2], achou = 0; if (px < 0 || py < 0 || px >= w || py >= h) return 0;
    coresEm(d, w, h, px, py, R, cores); if (cores[1] == cores[0]) cores[1] = -1;
    Cor c; abrirCor(&c, d, w, h);
    for (int t = 0; t < 2 && !achou; t++) for (int k = 0; k < 2 && !achou; k++) if (cores[k] >= 0) {
        prepararCor(&c, cores[k], t ? 24 : 46);
        if (balaoNaCor(&c, t ? 24 : 46, px, py, R, saida)) {   // o toque precisa cair no balão, não só perto dele
            int x = px - saida->x, y = py - saida->y; achou = x >= 0 && y >= 0 && x < saida->w && y < saida->h && saida->mascara[y * saida->w + x];
            if (!achou) free(saida->mascara);
        }
    }
    fecharCor(&c); return achou;
}
