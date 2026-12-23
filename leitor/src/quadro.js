// Acha o quadro (cena) que contém o ponto tocado, só olhando os pixels.
// Ideia: o espaço entre os quadros tem a cor da margem e chega até a beirada da página.
// Espalhando essa cor a partir das beiradas, o que sobra são os quadros.
const guardado = new WeakMap(); // por página: a parte demorada é feita só no primeiro toque

export function acharQuadro(img, px, py) {
  const w = img.width, h = img.height, x = Math.floor(px), y = Math.floor(py);
  if (x < 0 || y < 0 || x >= w || y >= h) return null;
  let g = guardado.get(img); if (!g) guardado.set(img, g = { cores: coresDeVao(img), fora: new Map() });
  for (let i = 0; i < g.cores.length; i++) for (const r of [1, 0, 3]) {
    const k = i * 10 + r; let fora = g.fora.get(k);
    if (fora === undefined) g.fora.set(k, fora = vaos(img, g.cores[i], r));
    const b = fora && recortar(fora, w, h, x, y, g.cores[i]);
    if (b) return { x: b[0], y: b[1], w: b[2] - b[0] + 1, h: b[3] - b[1] + 1 };
  }
  return null;
}

function coresDeVao({ data: d, width: w, height: h }) {
  // papel branco e vão preto primeiro: em página sem margem, a cor da beirada é do desenho
  const neutras = [[252, 252, 252], [6, 6, 6]], faixa = Math.max(3, Math.round(w * 0.015)), cont = new Map();
  for (let j = 0; j < h; j += 2) for (let i = 0; i < w; i += 2) {
    if (i >= faixa && i < w - faixa && j >= faixa && j < h - faixa) { i = w - faixa - 2; continue; }
    const k = (j * w + i) * 4, q = (d[k] >> 4) << 8 | (d[k + 1] >> 4) << 4 | d[k + 2] >> 4;
    let c = cont.get(q); if (!c) cont.set(q, c = [0, 0, 0, 0]);
    c[0]++; c[1] += d[k]; c[2] += d[k + 1]; c[3] += d[k + 2];
  }
  const outras = [...cont.values()].sort((a, b) => b[0] - a[0]).slice(0, 2).map((c) => [c[1] / c[0], c[2] / c[0], c[3] / c[0]]);
  return [...neutras, ...outras.filter((c) => !neutras.some((n) => c.every((v, i) => Math.abs(v - n[i]) < 14)))];
}

// 1 = vão ligado à beirada da página. null se essa cor quase não aparece na beirada
function vaos({ data: d, width: w, height: h }, c, r) {
  const N = w * h, T = 44, a0 = c[0], a1 = c[1], a2 = c[2];
  let m = new Uint8Array(N);
  for (let n = 0, k = 0; n < N; n++, k += 4) m[n] = Math.abs(d[k] - a0) < T && Math.abs(d[k + 1] - a1) < T && Math.abs(d[k + 2] - a2) < T ? 1 : 0;
  if (r) { // engrossa os traços, para a cor não vazar por falhas na linha do quadro
    const t = new Uint8Array(N);
    for (let j = 0; j < h; j++) for (let i = 0, n = j * w; i < w; i++, n++) { let v = 1; for (let q = Math.max(0, i - r), e = Math.min(w - 1, i + r); q <= e; q++) if (!m[j * w + q]) { v = 0; break; } t[n] = v; }
    m = new Uint8Array(N);
    for (let j = 0; j < h; j++) { const s = Math.max(0, j - r), e = Math.min(h - 1, j + r); for (let i = 0; i < w; i++) { let v = 1; for (let q = s; q <= e; q++) if (!t[q * w + i]) { v = 0; break; } m[j * w + i] = v; } }
  }
  const fora = new Uint8Array(N), p = new Int32Array(N); let topo = 0;
  const poe = (n) => { if (m[n] && !fora[n]) { fora[n] = 1; p[topo++] = n; } };
  for (let i = 0; i < w; i++) { poe(i); poe((h - 1) * w + i); }
  for (let j = 0; j < h; j++) { poe(j * w); poe(j * w + w - 1); }
  if (topo < (w + h) * 0.01) return null;
  while (topo) { const n = p[--topo], i = n % w; if (i) poe(n - 1); if (i < w - 1) poe(n + 1); if (n >= w) poe(n - w); if (n < N - w) poe(n + w); }
  return fora;
}

function recortar(fora, w, h, x, y, cor) {
  let caixa, corte = 0.7;
  if (fora[y * w + x]) { // tocou no fundo: cena sem contorno, separa pelos vãos
    if (Math.max(...cor) - Math.min(...cor) > 60) return null;
    caixa = [0, 0, w - 1, h - 1]; corte = 0.985;
  } else {
    const visto = new Uint8Array(w * h), p = new Int32Array(w * h); let topo = 0, a = w, b = h, c = 0, e = 0;
    const poe = (n) => { if (!fora[n] && !visto[n]) { visto[n] = 1; p[topo++] = n; } };
    poe(y * w + x);
    while (topo) {
      const n = p[--topo], i = n % w, j = (n - i) / w;
      if (i < a) a = i; if (i > c) c = i; if (j < b) b = j; if (j > e) e = j;
      if (i) poe(n - 1); if (i < w - 1) poe(n + 1); if (j) poe(n - w); if (j < h - 1) poe(n + w);
    }
    caixa = [a, b, c, e];
  }
  // um balão por cima do vão junta dois quadros: corta de novo pelos vãos
  for (let v = 0; v < 8; v++) if (!cortar(1) && !cortar(0)) break;
  return bom() ? caixa : null;

  function fracao(eixo, n) { // quanto da linha (eixo 1) ou coluna (eixo 0) é vão
    let s = 0; const a = caixa[1 - eixo], b = caixa[3 - eixo];
    if (eixo) for (let t = a, k = n * w + a; t <= b; t++, k++) s += fora[k]; else for (let t = a, k = a * w + n; t <= b; t++, k += w) s += fora[k];
    return s / (b - a + 1);
  }
  function cortar(eixo) {
    const ini = caixa[eixo], fim = caixa[eixo + 2], alvo = eixo ? y : x, faixas = [];
    for (let n = ini, s = -1; n <= fim + 1; n++) {
      if (n <= fim && fracao(eixo, n) >= corte) { if (s < 0) s = n; } else if (s >= 0) { faixas.push([s, n - 1]); s = -1; }
    }
    const minimo = (eixo ? h : w) * 0.04; let a = ini, b = fim;
    for (const [s, e] of faixas) {
      if (alvo >= s && alvo <= e) return false;
      if (corte < 0.9 && (s - ini < minimo || fim - e < minimo)) continue;
      if (e < alvo) a = Math.max(a, e + 1); else b = Math.min(b, s - 1);
    }
    if (a === ini && b === fim) return false;
    caixa[eixo] = a; caixa[eixo + 2] = b; return true;
  }
  function bom() {
    const [a, b, c, e] = caixa, bw = c - a + 1, bh = e - b + 1;
    if (x < a || x > c || y < b || y > e) return false;
    if (bw < w * 0.16 || bh < h * 0.08 || bw * bh < w * h * 0.03 || bw * bh > w * h * 0.88) return false;
    // cada lado precisa dar em um vão ou na beirada da página; senão é recorte do desenho
    const lado = (eixo, n, max) => n < 0 || n >= max || n < max * 0.012 || n > max * 0.988 || fracao(eixo, n) >= 0.5;
    return lado(1, b - 1, h) && lado(1, e + 1, h) && lado(0, a - 1, w) && lado(0, c + 1, w);
  }
}
