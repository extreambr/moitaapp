// Acha balões de fala e quadros só olhando os pixels (RGBA). Compilado para WebAssembly por compilar.sh.
#include <stdint.h>
#include <stddef.h>
typedef struct { int x, y, w, h; int tx, ty, tw, th; uint8_t *mascara; } DetBalao;   // mascara: w*h, liberar com free
typedef struct { int x, y, w, h; } DetQuadro;
int det_balao(const uint8_t *rgba, int w, int h, double px, double py, DetBalao *saida);     // o balão que contém o ponto; 1 = achou
int det_todos(const uint8_t *rgba, int w, int h, DetBalao *saida, int cabe, const volatile int *parar);   // todos os da página, sem ordem; *parar != 0 interrompe (pode ser NULL)
int det_ponto(const uint8_t *rgba, int w, int h, double px, double py, DetBalao *saida);     // como det_balao, com as contas leves da varredura
int det_quadros(const uint8_t *rgba, int w, int h, int direitaEsquerda, DetQuadro *saida, int cabe);   // já na ordem de leitura
