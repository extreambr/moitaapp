// Todos os balões de uma página, já na ordem de leitura.
import { acharBalao } from './balao.js';

// Fundo liso com traços bem diferentes dele por perto: só aí vale a pena procurar
function parecePapel({ data: d, width: w, height: h }, cx, cy, R) {
  const x0 = Math.max(0, cx - R), x1 = Math.min(w - 1, cx + R), y0 = Math.max(0, cy - R), y1 = Math.min(h - 1, cy + R);
  const n = new Uint16Array(512); let total = 0, maior = 0, k = 0;
  for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) {
    const i = (y * w + x) * 4, q = (d[i] >> 5) << 6 | (d[i + 1] >> 5) << 3 | d[i + 2] >> 5;
    total++; if (++n[q] > maior) { maior = n[q]; k = q; }
  }
  if (maior < total * 0.25) return false;
  const r = (k >> 6) * 32 + 16, g = ((k >> 3) & 7) * 32 + 16, b = (k & 7) * 32 + 16; let fora = 0;
  for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) {
    const i = (y * w + x) * 4; if (Math.abs(d[i] - r) + Math.abs(d[i + 1] - g) + Math.abs(d[i + 2] - b) > 200) fora++;
  }
  return fora >= total * 0.05;
}

// Num toque a pessoa já escolheu o balão; aqui é preciso separar de rosto, janela de prédio e céu estrelado
function falaMesmo({ data: d, width: w, height: h }, b) {
  const L = (x, y) => { const i = (y * w + x) * 4; return (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10; };
  const luz = []; let menor = 255, n = 0;
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (b.mascara[y * b.w + x] === 1) { n++; if (x % 3 === 0 && y % 3 === 0) { const X = x + b.x, Y = y + b.y, i = (Y * w + X) * 4; luz.push([L(X, Y), Math.min(d[i], d[i + 1], d[i + 2])]); } }
  if (!luz.length) return false;
  luz.sort((a, c) => a[0] - c[0]); const papel = luz[luz.length >> 1][0]; menor = luz[luz.length >> 1][1];
  if (papel >= 40 && papel <= 110) return false;
  // letras: manchas do lado oposto do papel (escuras no claro, claras no escuro)
  const T = b.texto, visto = new Uint8Array(T.w * T.h); let letras = 0, tinta = 0, avesso = 0;
  const e = (x, y) => { const v = L(b.x + T.x + x, b.y + T.y + y) - papel; return papel > 110 ? v < -60 : v > 60; };
  for (let y = 0; y < T.h; y++) for (let x = 0; x < T.w; x++) {
    const X = b.x + T.x + x, Y = b.y + T.y + y; if (X < 0 || Y < 0 || X >= w || Y >= h) { visto[y * T.w + x] = 1; continue; }
    if (papel > 110 && papel < 225 && L(X, Y) > papel + 15) avesso++;
  }
  for (let s = 0; s < visto.length; s++) {
    if (visto[s] || !e(s % T.w, (s / T.w) | 0)) continue;
    const p = [s]; visto[s] = 1; let k = 0;
    while (p.length) { const i = p.pop(), x = i % T.w, y = (i - x) / T.w; k++;
      for (const [X, Y] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) if (X >= 0 && Y >= 0 && X < T.w && Y < T.h && !visto[Y * T.w + X] && e(X, Y)) { visto[Y * T.w + X] = 1; p.push(Y * T.w + X); } }
    if (k > 3) { letras++; tinta += k; }
  }
  if (!letras || avesso > tinta) return false;
  if (papel < 40) return b.w * b.h < w * h * 0.12 && letras >= 5;
  return menor > 200 || n > (b.w - 2) * (b.h - 2) * 0.9 || letras >= 7; // papel colorido: caixa de legenda ou bastante letra
}

const sobre = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
export const mesmoBalao = (a, b) => sobre(a, b) / Math.min(a.w * a.h, b.w * b.h) > 0.6;

export function acharTodos(img) {
  const { width: w, height: h } = img, passo = w > h ? h / 48 : w / 34, R = Math.max(8, Math.round(w * 0.02)), l = [], mem = new Map();
  for (let y = passo / 2; y < h; y += passo) for (let x = passo / 2; x < w; x += passo) {
    const px = Math.round(x), py = Math.round(y);
    if (l.some((b) => px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) || !parecePapel(img, px, py, R)) continue;
    const b = acharBalao(img, px, py, mem);
    if (b && falaMesmo(img, b) && !l.some((o) => mesmoBalao(o, b))) l.push(b);
  }
  return l;
}

/**
 * Quadro a quadro; dentro do quadro, o mais alto primeiro, dando preferência a quem está do lado em que a leitura começa.
 * Uma nota única por balão: a ordem não muda conforme o balão em que a pessoa está.
 */
export function ordenarBaloes(l, quadros, direitaEsquerda, w, h) {
  const nota = (b) => {
    const t = { x: b.x + b.texto.x, y: b.y + b.texto.y, w: b.texto.w, h: b.texto.h };
    let q = -1, maior = 0; // o balão pode invadir o quadro vizinho: vale o quadro onde está a maior parte do texto
    quadros.forEach((o, i) => { const s = sobre(t, o); if (s > maior) { maior = s; q = i; } });
    if (q < 0) { const depois = quadros.findIndex((o) => o.y + o.h / 2 > t.y + t.h / 2); q = depois < 0 ? quadros.length : depois - 0.5; }
    const lado = direitaEsquerda ? w - t.x - t.w : t.x;
    return [q, t.y + lado * 0.25];
  };
  if (!quadros.length) return porEspacos(l, direitaEsquerda);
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
  if (!f && !c) return [...l].sort((a, b) => a.y - b.y || a.x - b.x);
  const g = f && (!c || f.v * 3 >= c.v) ? [f.a, f.b] : direitaEsquerda ? [c.b, c.a] : [c.a, c.b];
  return [...porEspacos(g[0], direitaEsquerda), ...porEspacos(g[1], direitaEsquerda)];
}
