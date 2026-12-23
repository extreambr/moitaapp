// Acha o quadro (cena) que contém o ponto tocado, só olhando os pixels.
// Ideia: o espaço entre os quadros tem a cor da margem e chega até a beirada da página.
// Espalhando essa cor a partir das beiradas, o que sobra são os quadros.
export function acharQuadro(img, px, py) {
  const passo = Math.max(1, Math.round(Math.max(img.width, img.height) / 560));
  const w = Math.floor(img.width / passo), h = Math.floor(img.height / passo), d = img.data;
  const x = Math.min(w - 1, Math.floor(px / passo)), y = Math.min(h - 1, Math.floor(py / passo));
  if (x < 0 || y < 0) return null;
  const cor = (i, j) => (j * passo * img.width + i * passo) * 4;

  // cores mais comuns na beirada; branco e preto entram sempre, por causa das páginas sem margem
  const faixa = Math.max(2, Math.round(w * 0.015)), cont = new Map();
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (i >= faixa && i < w - faixa && j >= faixa && j < h - faixa) { i = w - faixa - 1; continue; }
    const k = cor(i, j), q = (d[k] >> 4) << 8 | (d[k + 1] >> 4) << 4 | d[k + 2] >> 4;
    let c = cont.get(q); if (!c) cont.set(q, c = [0, 0, 0, 0]);
    c[0]++; c[1] += d[k]; c[2] += d[k + 1]; c[3] += d[k + 2];
  }
  const cores = [...cont.values()].sort((a, b) => b[0] - a[0]).slice(0, 2).map((c) => [c[1] / c[0], c[2] / c[0], c[3] / c[0]]);
  // papel branco e vão preto primeiro: em página sem margem, a cor da beirada é do desenho
  const neutras = [[252, 252, 252], [6, 6, 6]];
  cores.splice(0, cores.length, ...neutras, ...cores.filter((c) => !neutras.some((n) => c.every((v, i) => Math.abs(v - n[i]) < 20))));
  for (const c of cores) for (const r of [1, 2]) {
    const b = tentar(c, r);
    if (b) return { x: b[0] * passo, y: b[1] * passo, w: (b[2] - b[0] + 1) * passo, h: (b[3] - b[1] + 1) * passo };
  }
  return null;

  function tentar(c, r) {
    const T = 44, m = new Uint8Array(w * h);
    for (let j = 0, n = 0; j < h; j++) for (let i = 0; i < w; i++, n++) {
      const k = cor(i, j);
      m[n] = Math.abs(d[k] - c[0]) < T && Math.abs(d[k + 1] - c[1]) < T && Math.abs(d[k + 2] - c[2]) < T ? 1 : 0;
    }
    const livre = r ? engrossar(m, r) : m; // fecha falhas na linha do quadro
    const fora = new Uint8Array(w * h), p = [];
    const poe = (n) => { if (livre[n] && !fora[n]) { fora[n] = 1; p.push(n); } };
    for (let i = 0; i < w; i++) { poe(i); poe((h - 1) * w + i); }
    for (let j = 0; j < h; j++) { poe(j * w); poe(j * w + w - 1); }
    if (!p.length) return null;
    andar(p, poe);

    let caixa, corte = 0.7;
    if (fora[y * w + x]) { if (Math.max(...c) - Math.min(...c) > 60) return null; caixa = [0, 0, w - 1, h - 1]; corte = 0.985; } // cena sem contorno: separa pelos vãos
    else {
      const visto = new Uint8Array(w * h), q = [y * w + x]; visto[q[0]] = 1; caixa = [w, h, 0, 0];
      andar(q, (n) => { if (!fora[n] && !visto[n]) { visto[n] = 1; q.push(n); } }, (i, j) => {
        if (i < caixa[0]) caixa[0] = i; if (i > caixa[2]) caixa[2] = i; if (j < caixa[1]) caixa[1] = j; if (j > caixa[3]) caixa[3] = j;
      });
    }
    // um balão por cima do vão junta dois quadros: corta de novo pelos vãos
    for (let v = 0; v < 8; v++) if (!cortar(1) && !cortar(0)) break;
    return bom() ? caixa : null;

    function fracao(eixo, n) { // quanto da linha (eixo 1) ou coluna (eixo 0) é vão
      let s = 0; const a = caixa[1 - eixo], b = caixa[3 - eixo];
      for (let t = a; t <= b; t++) s += eixo ? fora[n * w + t] : fora[t * w + n];
      return s / (b - a + 1);
    }
    function cortar(eixo) {
      const ini = caixa[eixo], fim = caixa[eixo + 2], alvo = eixo ? y : x, vaos = [];
      for (let n = ini, s = -1; n <= fim + 1; n++) {
        if (n <= fim && fracao(eixo, n) >= corte) { if (s < 0) s = n; } else if (s >= 0) { vaos.push([s, n - 1]); s = -1; }
      }
      const minimo = (eixo ? h : w) * 0.04;
      let a = ini, b = fim;
      for (const [s, e] of vaos) {
        if (alvo >= s && alvo <= e) return false;
        if (s - ini < minimo && corte < 0.9) continue; if (fim - e < minimo && corte < 0.9) continue;
        if (e < alvo) a = Math.max(a, e + 1); else b = Math.min(b, s - 1);
      }
      if (a === ini && b === fim) return false;
      caixa[eixo] = a; caixa[eixo + 2] = b; return true;
    }
    function bom() {
      const [a, b, c2, e] = caixa, bw = c2 - a + 1, bh = e - b + 1;
      if (x < a || x > c2 || y < b || y > e) return false;
      if (bw < w * 0.16 || bh < h * 0.08 || bw * bh < w * h * 0.03 || bw * bh > w * h * 0.88) return false;
      // cada lado precisa dar em um vão ou na beirada da página; senão é recorte do desenho
      const lado = (eixo, n, max) => n < 0 || n >= max || n < max * 0.012 || n > max * 0.988 || fracao(eixo, n) >= 0.5;
      return lado(1, b - 1, h) && lado(1, e + 1, h) && lado(0, a - 1, w) && lado(0, c2 + 1, w);
    }
  }
  function andar(p, poe, ver) {
    while (p.length) {
      const n = p.pop(), i = n % w, j = (n - i) / w; ver?.(i, j);
      if (i > 0) poe(n - 1); if (i < w - 1) poe(n + 1); if (j > 0) poe(n - w); if (j < h - 1) poe(n + w);
    }
  }
  function engrossar(m, r) {
    const s = new Uint8Array(m);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (!m[j * w + i])
      for (let b = Math.max(0, j - r); b <= Math.min(h - 1, j + r); b++) for (let a = Math.max(0, i - r); a <= Math.min(w - 1, i + r); a++) s[b * w + a] = 0;
    return s;
  }
}
