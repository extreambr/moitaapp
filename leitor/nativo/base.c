// O mínimo da biblioteca padrão de que o detector precisa, para não depender de nada de fora.
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
typedef struct Bloco { size_t tam; struct Bloco *prox; } Bloco;   // livres em ordem de endereço, para juntar vizinhos
extern uint8_t __heap_base; static uint8_t *topo; static Bloco *livres;
#define CAB 16
void *malloc(size_t n) {
    n = (n + 15) & ~(size_t)15; if (!n) n = 16;
    for (Bloco **p = &livres; *p; p = &(*p)->prox) if ((*p)->tam >= n) {
        Bloco *b = *p;
        if (b->tam >= n + CAB + 16) { Bloco *r = (Bloco *)((uint8_t *)b + CAB + n); r->tam = b->tam - n - CAB; r->prox = b->prox; b->tam = n; *p = r; } else *p = b->prox;
        return (uint8_t *)b + CAB;
    }
    if (!topo) topo = (uint8_t *)(((uintptr_t)&__heap_base + 15) & ~(uintptr_t)15);
    size_t fim = (size_t)topo + CAB + n, tem = __builtin_wasm_memory_size(0) * 65536;
    if (fim > tem && __builtin_wasm_memory_grow(0, (fim - tem + 65535) / 65536) == (size_t)-1) __builtin_trap();
    Bloco *b = (Bloco *)topo; b->tam = n; topo += CAB + n; return (uint8_t *)b + CAB;
}
void free(void *v) {
    if (!v) return;
    Bloco *b = (Bloco *)((uint8_t *)v - CAB), *a = NULL, *p = livres;
    while (p && p < b) { a = p; p = p->prox; }
    b->prox = p; if (a) a->prox = b; else livres = b;
    if (p && (uint8_t *)b + CAB + b->tam == (uint8_t *)p) { b->tam += CAB + p->tam; b->prox = p->prox; }
    if (a && (uint8_t *)a + CAB + a->tam == (uint8_t *)b) { a->tam += CAB + b->tam; a->prox = b->prox; }
}
void *calloc(size_t a, size_t b) { return memset(malloc(a * b), 0, a * b); }
void *realloc(void *v, size_t n) {
    if (!v) return malloc(n);
    size_t t = ((Bloco *)((uint8_t *)v - CAB))->tam; if (t >= n) return v;
    void *r = malloc(n); memcpy(r, v, t); free(v); return r;
}
// heapsort: sem recursão e sem memória extra (as comparações do detector nunca empatam ou o empate não importa)
static void trocar(uint8_t *a, uint8_t *b, size_t t) { while (t--) { uint8_t x = *a; *a++ = *b; *b++ = x; } }
static void descer(uint8_t *v, size_t i, size_t n, size_t t, int (*c)(const void *, const void *)) {
    for (size_t f; (f = 2 * i + 1) < n; i = f) { if (f + 1 < n && c(v + f * t, v + (f + 1) * t) < 0) f++; if (c(v + i * t, v + f * t) >= 0) return; trocar(v + i * t, v + f * t, t); }
}
void qsort(void *b, size_t n, size_t t, int (*c)(const void *, const void *)) {
    if (n < 2) return; uint8_t *v = b;
    for (size_t i = n / 2; i-- > 0;) descer(v, i, n, t, c);
    for (size_t i = n - 1; i > 0; i--) { trocar(v, v + i * t, t); descer(v, 0, i, t, c); }
}
// viram uma instrução só (memory.copy / memory.fill)
void *memcpy(void *d, const void *s, size_t n) { __builtin_memcpy(d, s, n); return d; }
void *memset(void *d, int v, size_t n) { __builtin_memset(d, v, n); return d; }
