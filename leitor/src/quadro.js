// Acha o quadro (cena) que contém o ponto tocado, só olhando os pixels.
// Ideia: o espaço entre os quadros tem a cor da margem e chega até a beirada da página.
// Espalhando essa cor a partir das beiradas, o que sobra são os quadros.
const guardado = new WeakMap(); // por página: a parte demorada é feita só no primeiro toque

export function acharQuadro(img, px, py) {
  const b = achar(img, px, py); if (b) return b;
  return listarQuadros(img).find((q) => q.faixa && px >= q.x && px <= q.x + q.w && py >= q.y && py <= q.y + q.h) || null;
}
function achar(img, px, py) {
  const w = img.width, h = img.height, x = Math.floor(px), y = Math.floor(py);
  if (x < 0 || y < 0 || x >= w || y >= h) return null;
  let g = guardado.get(img); if (!g) guardado.set(img, g = { cores: coresDeVao(img), fora: new Map() });
  for (let i = 0; i < g.cores.length; i++) for (const r of [1, 0, 3]) {
    const k = i * 10 + r; let fora = g.fora.get(k);
    if (fora === undefined) { const m = vaos(img, g.cores[i], r); g.fora.set(k, fora = m && { m, ...pedacos(m, w, h) }); }
    const b = fora && recortar(fora, w, h, x, y, g.cores[i]);
    if (b) return { x: b[0], y: b[1], w: b[2] - b[0] + 1, h: b[3] - b[1] + 1 };
  }
  return null;
}

/** Todos os quadros da página, na ordem de leitura. */
export function listarQuadros(img, direitaEsquerda) {
  const g = guardado.get(img), k = direitaEsquerda ? 'de' : 'ed'; if (g?.[k]) return g[k];
  const w = img.width, h = img.height, l = [], dentro = (x, y) => l.some((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h);
  for (let j = 0; j < 18; j++) for (let i = 0; i < 9; i++) {
    const x = ((i + 0.5) / 9) * w, y = ((j + 0.5) / 18) * h; if (dentro(x, y)) continue;
    const q = achar(img, x, y); if (!q) continue;
    // o mesmo quadro visto de outro ponto, ou uma faixa que engloba outros: não repete
    const a = q.w * q.h; if (l.some((o) => { const c = Math.max(0, Math.min(q.x + q.w, o.x + o.w) - Math.max(q.x, o.x)) * Math.max(0, Math.min(q.y + q.h, o.y + o.h) - Math.max(q.y, o.y)); return c > Math.min(a, o.w * o.h) * 0.4; })) continue;
    l.push(q);
  }
  // moldura achada só em um cantinho é coincidência do desenho: a página é uma arte só
  if (l.reduce((t, o) => t + o.w * o.h, 0) < w * h * 0.35) l.length = 0; else l.push(...faixasSemMoldura(img, l));
  const ordenar = (v) => { // separa em faixas de cima para baixo; dentro da faixa, em colunas
    if (v.length < 2) return v;
    const cortar = (ini, fim) => { const s = [...v].sort((a, b) => ini(a) - ini(b)); let max = fim(s[0]); for (let i = 1; i < s.length; i++) { const folga = Math.min(...s.map((q) => fim(q) - ini(q))) * 0.12; if (ini(s[i]) >= max - folga) return [s.slice(0, i), s.slice(i)]; max = Math.max(max, fim(s[i])); } return null; };
    const f = cortar((q) => q.y, (q) => q.y + q.h); if (f) return [...ordenar(f[0]), ...ordenar(f[1])];
    const c = cortar((q) => q.x, (q) => q.x + q.w); if (c) return direitaEsquerda ? [...ordenar(c[1]), ...ordenar(c[0])] : [...ordenar(c[0]), ...ordenar(c[1])];
    return [...v].sort((a, b) => a.y - b.y || (a.x - b.x) * (direitaEsquerda ? -1 : 1));
  };
  const o = ordenar(l), gg = guardado.get(img); if (gg) gg[k] = o; return o;
}

// Desenho solto entre os quadros, sem moldura: a faixa inteira vira uma cena
function faixasSemMoldura({ data: d, width: w, height: h }, l) {
  const livre = new Uint8Array(h).fill(1), saida = [];
  for (const q of l) livre.fill(0, Math.max(0, q.y), Math.min(h, q.y + q.h));
  for (let y = 0, s = -1; y <= h; y++) {
    if (y < h && livre[y]) { if (s < 0) s = y; continue; }
    if (s >= 0 && y - s >= h * 0.08) {
      let a = w, c = 0, b = y, e = s, n = 0; // onde há desenho
      const k0 = (Math.min(h - 1, s + 2) * w + 2) * 4;
      for (let j = s; j < y; j += 2) for (let i = 0; i < w; i += 2) { const k = (j * w + i) * 4; if (Math.abs(d[k] - d[k0]) + Math.abs(d[k + 1] - d[k0 + 1]) + Math.abs(d[k + 2] - d[k0 + 2]) > 120) { n++; if (i < a) a = i; if (i > c) c = i; if (j < b) b = j; if (j > e) e = j; } }
      if (n * 4 > (y - s) * w * 0.03 && e - b > h * 0.06) { const m = Math.round(w * 0.02); a = Math.max(0, a - m); c = Math.min(w - 1, c + m); saida.push({ x: a, y: s, w: c - a + 1, h: y - s, faixa: true }); }
    }
    s = -1;
  }
  return saida;
}

function coresDeVao({ data: d, width: w, height: h }) {
  // papel branco e vão preto primeiro: em página sem margem, a cor da beirada é do desenho
  const neutras = [[252, 252, 252], [6, 6, 6]], faixa = Math.max(3, Math.round(w * 0.015)), cont = new Map(); let total = 0;
  for (let j = 0; j < h; j += 2) for (let i = 0; i < w; i += 2) {
    if (i >= faixa && i < w - faixa && j >= faixa && j < h - faixa) { i = w - faixa - 2; continue; }
    const k = (j * w + i) * 4, q = (d[k] >> 4) << 8 | (d[k + 1] >> 4) << 4 | d[k + 2] >> 4;
    let c = cont.get(q); if (!c) cont.set(q, c = [0, 0, 0, 0]);
    total++; c[0]++; c[1] += d[k]; c[2] += d[k + 1]; c[3] += d[k + 2];
  }
  const outras = [...cont.values()].filter((c) => c[0] > total * 0.3).sort((a, b) => b[0] - a[0]).slice(0, 2).map((c) => [c[1] / c[0], c[2] / c[0], c[3] / c[0]]);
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

// numera cada pedaço que não é vão e guarda a caixa dele, para não percorrer de novo a cada toque
function pedacos(fora, w, h) {
  const N = w * h, marca = new Int32Array(N).fill(-1), p = new Int32Array(N), caixas = [];
  for (let s = 0; s < N; s++) {
    if (fora[s] || marca[s] >= 0) continue;
    const id = caixas.length; let topo = 0, a = w, b = h, c = 0, e = 0;
    const poe = (n) => { if (!fora[n] && marca[n] < 0) { marca[n] = id; p[topo++] = n; } };
    poe(s);
    while (topo) {
      const n = p[--topo], i = n % w, j = (n - i) / w;
      if (i < a) a = i; if (i > c) c = i; if (j < b) b = j; if (j > e) e = j;
      if (i) poe(n - 1); if (i < w - 1) poe(n + 1); if (j) poe(n - w); if (j < h - 1) poe(n + w);
    }
    caixas.push([a, b, c, e]);
  }
  return { marca, caixas };
}

function recortar(v, w, h, x, y, cor) {
  const id = v.marca[y * w + x]; v.prontos ??= new Map();
  if (id >= 0 && v.prontos.has(id)) return v.prontos.get(id); // este pedaço não tem vão no meio: a resposta é a mesma em qualquer ponto
  const r = recortarMesmo(v, w, h, x, y, cor);
  if (id >= 0 && !r.vaos) v.prontos.set(id, r.caixa);
  return r.caixa;
}
function recortarMesmo({ m: fora, marca, caixas }, w, h, x, y, cor) {
  const colorido = Math.max(...cor) - Math.min(...cor) > 24 || (cor[0] > 40 && cor[0] < 215); let vaosNoMeio = 0;
  const caixaFinal = calcular(); return { caixa: caixaFinal, vaos: vaosNoMeio };
  function calcular() {
  let caixa, corte = 0.7;
  if (fora[y * w + x]) { // tocou no fundo: cena sem contorno, separa pelos vãos
    if (Math.max(...cor) - Math.min(...cor) > 60) return null;
    caixa = [0, 0, w - 1, h - 1]; corte = 0.985;
  } else {
    caixa = [...caixas[marca[y * w + x]]];
  }
  // um balão por cima do vão junta dois quadros: corta de novo pelos vãos
  for (let v = 0; v < 8; v++) if (!cortar(1) && !cortar(0)) break;
  if (!bom()) return null;
  const [a, b, c, e] = caixa; aparar(); return caixa[2] - caixa[0] > (c - a) * 0.6 && caixa[3] - caixa[1] > (e - b) * 0.6 && x >= caixa[0] && x <= caixa[2] && y >= caixa[1] && y <= caixa[3] ? caixa : [a, b, c, e];

  function aparar() {
    for (let v = 0; v < 2; v++) for (const eixo of [0, 1]) { while (fracao(eixo, caixa[eixo]) > 0.93 && caixa[eixo] < caixa[eixo + 2]) caixa[eixo]++; while (fracao(eixo, caixa[eixo + 2]) > 0.93 && caixa[eixo] < caixa[eixo + 2]) caixa[eixo + 2]--; }
  }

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
    vaosNoMeio += faixas.length; const minimo = (eixo ? h : w) * 0.04; let a = ini, b = fim;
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
    const lado = (eixo, n, max) => n < 0 || n >= max || n < max * 0.012 || n > max * 0.988 || fracao(eixo, n) >= (colorido ? 0.88 : 0.55); // cor que não é papel branco nem vão preto: só vale se o vão for limpo
    return lado(1, b - 1, h) && lado(1, e + 1, h) && lado(0, a - 1, w) && lado(0, c + 1, w);
  }
  }
}
