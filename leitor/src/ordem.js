// Ordem de leitura dos quadros e dos balões de uma página. As caixas vêm do detector sem depender da direção de leitura.
const sobre = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
export const mesmoBalao = (a, b) => sobre(a, b) / Math.min(a.w * a.h, b.w * b.h) > 0.6;
/** O balão que contém o ponto (o menor, se houver mais de um). */
export function balaoNoPonto(l, x, y) {
  return l.filter((b) => { const i = Math.round(x) - b.x, j = Math.round(y) - b.y; return i >= 0 && j >= 0 && i < b.w && j < b.h && b.mascara[j * b.w + i]; }).sort((a, b) => a.w * a.h - b.w * b.h)[0] || null;
}

export function ordenarQuadros(v, direitaEsquerda) { // separa em faixas de cima para baixo; dentro da faixa, em colunas
  if (v.length < 2) return v;
  const cortar = (ini, fim) => {
    const s = [...v].sort((a, b) => ini(a) - ini(b)), folga = Math.min(...s.map((q) => fim(q) - ini(q))) * 0.12; let max = fim(s[0]);
    for (let i = 1; i < s.length; i++) { if (ini(s[i]) >= max - folga) return [s.slice(0, i), s.slice(i)]; max = Math.max(max, fim(s[i])); }
    return null;
  };
  const ordenar = (l) => ordenarQuadros(l, direitaEsquerda), f = cortar((q) => q.y, (q) => q.y + q.h); if (f) return [...ordenar(f[0]), ...ordenar(f[1])];
  const c = cortar((q) => q.x, (q) => q.x + q.w); if (c) return direitaEsquerda ? [...ordenar(c[1]), ...ordenar(c[0])] : [...ordenar(c[0]), ...ordenar(c[1])];
  return [...v].sort((a, b) => a.y - b.y || (a.x - b.x) * (direitaEsquerda ? -1 : 1));
}

/**
 * Quadro a quadro; dentro do quadro, o mais alto primeiro, dando preferência a quem está do lado em que a leitura começa.
 * Uma nota única por balão: a ordem não muda conforme o balão em que a pessoa está.
 */
export function ordenarBaloes(l, quadros, direitaEsquerda, w) {
  if (!quadros.length) return porEspacos(l, direitaEsquerda);
  const nota = (b) => {
    const t = { x: b.x + b.texto.x, y: b.y + b.texto.y, w: b.texto.w, h: b.texto.h };
    let q = -1, maior = 0; // o balão pode invadir o quadro vizinho: vale o quadro onde está a maior parte do texto
    quadros.forEach((o, i) => { const s = sobre(t, o); if (s > maior) { maior = s; q = i; } });
    if (q < 0) { const depois = quadros.findIndex((o) => o.y + o.h / 2 > t.y + t.h / 2); q = depois < 0 ? quadros.length : depois - 0.5; }
    return [q, t.y + (direitaEsquerda ? w - t.x - t.w : t.x) * 0.25];
  };
  return l.map((b) => [b, nota(b)]).sort(([, a], [, b]) => a[0] - b[0] || a[1] - b[1]).map(([b]) => b);
}
// Página sem quadros reconhecidos (moldura inclinada, arte única): separa pelo maior espaço vazio entre os balões,
// dando mais peso ao espaço entre uma faixa e a de baixo do que ao espaço entre colunas.
function porEspacos(l, direitaEsquerda) {
  if (l.length < 2) return l;
  const corte = (ini, tam) => {
    const s = [...l].sort((a, b) => a[ini] - b[ini]); let fim = s[0][ini] + s[0][tam], melhor = null;
    for (let i = 1; i < s.length; i++) { const v = s[i][ini] - fim; if (v > 0 && (!melhor || v > melhor.v)) melhor = { v, a: s.slice(0, i), b: s.slice(i) }; fim = Math.max(fim, s[i][ini] + s[i][tam]); }
    return melhor;
  };
  const f = corte('y', 'h'), c = corte('x', 'w');
  if (!f && !c) return [...l].sort((a, b) => a.y - b.y || (a.x - b.x) * (direitaEsquerda ? -1 : 1));
  const g = f && (!c || f.v * 3 >= c.v) ? [f.a, f.b] : direitaEsquerda ? [c.b, c.a] : [c.a, c.b];
  return [...porEspacos(g[0], direitaEsquerda), ...porEspacos(g[1], direitaEsquerda)];
}

/** pontos: a ordem ajustada pela pessoa, em frações da página. Quem não foi ajustado continua depois, na ordem automática. */
export function comAjuste(l, pontos, w, h) {
  const resto = [...l], escolhidos = [];
  for (const q of pontos) { const k = resto.findIndex((b) => noBalao(b, q, w, h)); if (k >= 0) escolhidos.push(...resto.splice(k, 1)); }
  return [...escolhidos, ...resto];
}
export const noBalao = (b, [x, y], w, h) => x * w >= b.x && x * w <= b.x + b.w && y * h >= b.y && y * h <= b.y + b.h;
