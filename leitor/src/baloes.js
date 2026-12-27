// Passar de um balão ao outro: acha o próximo na ordem de leitura sem varrer a página inteira.
import { acharBalao } from './balao.js';

// Onde há texto: manchas do tamanho de letra (bem diferentes da vizinhança), juntadas em blocos.
function blocosDeTexto({ data: d, width: w, height: h }) {
  const N = w * h, g = new Uint8Array(N), soma = new Int32Array((w + 1) * (h + 1)), r = Math.max(4, Math.round(w * 0.012));
  for (let y = 0; y < h; y++) for (let x = 0, s = 0; x < w; x++) { const i = y * w + x; g[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10; s += g[i]; soma[(y + 1) * (w + 1) + x + 1] = soma[y * (w + 1) + x + 1] + s; }
  const tinta = new Uint8Array(N);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = x > r ? x - r : 0, x1 = x + r < w ? x + r + 1 : w, y0 = y > r ? y - r : 0, y1 = y + r < h ? y + r + 1 : h;
    const m = (soma[y1 * (w + 1) + x1] - soma[y0 * (w + 1) + x1] - soma[y1 * (w + 1) + x0] + soma[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
    const v = g[y * w + x] - m; tinta[y * w + x] = v < -45 ? 1 : v > 45 ? 3 : 0; // 1 = letra escura, 3 = letra clara
  }
  const letras = [], pilha = new Int32Array(N);
  for (let s = 0; s < N; s++) {
    const cor = tinta[s]; if (cor !== 1 && cor !== 3) continue;
    let topo = 0, n = 0, a = w, b = h, c = 0, e = 0; pilha[topo++] = s; tinta[s] = 0;
    while (topo) {
      const i = pilha[--topo], x = i % w, y = (i - x) / w; n++;
      if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > e) e = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h && tinta[Y * w + X] === cor) { tinta[Y * w + X] = 0; pilha[topo++] = Y * w + X; } }
    }
    const lw = c - a + 1, lh = e - b + 1;
    if (n >= 6 && lh >= h * 0.005 && lh <= h * 0.045 && lw <= w * 0.12 && lw <= lh * 7) letras.push({ a, b, c, e, cor });
  }
  letras.sort((p, q) => p.b - q.b || p.a - q.a);
  const pai = letras.map((_, i) => i), raiz = (i) => { while (pai[i] !== i) i = pai[i] = pai[pai[i]]; return i; };
  for (let i = 0; i < letras.length; i++) {
    const p = letras[i], ph = p.e - p.b + 1;
    for (let j = i + 1; j < letras.length && letras[j].b <= p.e + ph; j++) {
      const q = letras[j], m = Math.max(ph, q.e - q.b + 1), dx = Math.max(q.a - p.c, p.a - q.c), dy = Math.max(q.b - p.e, p.b - q.e);
      if (q.cor === p.cor && ((dx < m * 0.9 && dy < 0) || (dx < 0 && dy < m * 0.8))) pai[raiz(j)] = raiz(i);
    }
  }
  const blocos = new Map();
  letras.forEach((p, i) => { const k = raiz(i), t = blocos.get(k); if (!t) blocos.set(k, { ...p, n: 1, h: p.e - p.b + 1 }); else { t.a = Math.min(t.a, p.a); t.b = Math.min(t.b, p.b); t.c = Math.max(t.c, p.c); t.e = Math.max(t.e, p.e); t.n++; } });
  return [...blocos.values()].filter((t) => t.n >= 3 || (t.n === 2 && t.c - t.a > t.h * 2));
}
const dentro = (b, x, y) => { const i = x - b.x, j = y - b.y; return i >= 0 && j >= 0 && i < b.w && j < b.h && b.mascara[j * b.w + i] === 1; };
const lido = (b, x, y) => x >= b.x + b.texto.x && x <= b.x + b.texto.x + b.texto.w && y >= b.y + b.texto.y && y <= b.y + b.texto.y + b.texto.h;
const comum = (a, b) => (Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))) / Math.min(a.w * a.h, b.w * b.h);

/** Ordem de leitura de caixas {x,y,w,h}: quadro a quadro; dentro dele, por linhas (mangá: da direita para a esquerda). */
function emOrdem(caixas, quadros, direitaEsquerda) {
  const grupos = new Map(); // fora de qualquer quadro: entra antes do primeiro quadro que fica mais abaixo
  for (const c of caixas) {
    const x = c.x + c.w / 2, y = c.y + c.h / 2;
    let k = quadros.findIndex((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h);
    if (k < 0) { const depois = quadros.findIndex((q) => q.y + q.h / 2 > y); k = depois < 0 ? quadros.length : depois - 0.5; }
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(c);
  }
  return [...grupos.keys()].sort((a, b) => a - b).flatMap((k) => {
    const resto = grupos.get(k).sort((a, b) => a.y - b.y || a.x - b.x), saida = [];
    while (resto.length) {
      const t = resto[0], linha = resto.filter((c) => c.y < t.y + t.h * 0.6);
      linha.sort((a, b) => (a.x - b.x) * (direitaEsquerda ? -1 : 1));
      saida.push(...linha); for (const c of linha) resto.splice(resto.indexOf(c), 1);
    }
    return saida;
  });
}

/** Lugares da página onde há texto. Calcula uma vez por página. */
export function prepararVarredura(img) {
  const blocos = blocosDeTexto(img).sort((a, b) => b.n - a.n).slice(0, 130);
  return { blocos: blocos.map((t) => ({ x: t.a, y: t.b, w: t.c - t.a + 1, h: t.e - t.b + 1, letra: t.h, n: t.n, nada: false, balao: null })) };
}

// o fundo de um balão é claro (ou preto); um meio-tom escuro é parede, céu de noite, prédio
function papel({ data: d, width: w }, b) {
  const luz = [];
  for (let y = 0; y < b.h; y += 3) for (let x = 0; x < b.w; x += 3) if (b.mascara[y * b.w + x] === 1) { const i = ((y + b.y) * w + x + b.x) * 4; luz.push((d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10); }
  luz.sort((a, c) => a - c);
  const m = luz[luz.length >> 1];
  return m > 110 || m < 40;
}

// o meio do texto e, se o toque cair em cima de uma letra, um pouco acima e abaixo
function tentar(img, t) {
  const x = Math.round(t.x + t.w / 2), p = (v) => Math.min(img.height - 1, Math.max(0, Math.round(v)));
  for (const y of [p(t.y + t.h / 2), p(t.y - t.letra * 0.5), p(t.y + t.h + t.letra * 0.5)]) {
    const b = acharBalao(img, x, y, true); if (b) return b;
  }
  return null;
}

/**
 * O balão seguinte a `atual` (ou o primeiro, se não houver). `vistos`: os já mostrados.
 * Devolve null quando não há mais nenhum na página.
 */
export function proximoBalao(img, v, quadros, direitaEsquerda, atual, vistos = []) {
  const marco = atual && { x: atual.x + atual.texto.x, y: atual.y + atual.texto.y, w: atual.texto.w, h: atual.texto.h, marco: true };
  const meio = (t) => [Math.round(t.x + t.w / 2), Math.round(t.y + t.h / 2)];
  const fila = emOrdem(marco ? [marco, ...v.blocos.filter((t) => !dentro(atual, ...meio(t)))] : v.blocos, quadros, direitaEsquerda);
  const ja = atual ? [atual, ...vistos] : vistos;
  for (const t of fila.slice(marco ? fila.indexOf(marco) + 1 : 0)) {
    if (t.nada || ja.some((b) => dentro(b, ...meio(t)))) continue;
    t.balao ??= tentar(img, t);
    // só vale se o que ele leu como texto tem mesmo cara de texto (rosto e janela de prédio enganam o toque)
    if (!t.balao || !papel(img, t.balao) || v.blocos.reduce((s, o) => s + (lido(t.balao, ...meio(o)) ? o.n : 0), 0) < 5) { t.nada = true; continue; }
    if (!ja.some((b) => comum(b, t.balao) > 0.6)) return t.balao;
  }
  return null;
}
