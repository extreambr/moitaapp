// Acha o balão de fala que contém o ponto tocado, só olhando os pixels (sem internet, sem IA).
// Ideia: pega a cor de fundo ao redor do toque, espalha essa cor até o contorno do balão,
// preenche as letras e confere se o resultado parece um balão (tamanho, forma e texto dentro).
export function acharBalao(img, px, py) {
  const { data, width: w, height: h } = img;
  px = Math.round(px); py = Math.round(py);
  if (px < 0 || py < 0 || px >= w || py >= h) return null;
  const R = Math.max(8, Math.round(w * 0.02));
  const x0 = Math.max(0, px - R), x1 = Math.min(w - 1, px + R), y0 = Math.max(0, py - R), y1 = Math.min(h - 1, py + R);

  // cor mais comum na vizinhança: funciona mesmo se o dedo cair em cima de uma letra
  const caixas = new Map();
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = (y * w + x) * 4, k = (data[i] >> 5) << 6 | (data[i + 1] >> 5) << 3 | data[i + 2] >> 5;
    let c = caixas.get(k); if (!c) caixas.set(k, c = [0, 0, 0, 0]);
    c[0]++; c[1] += data[i]; c[2] += data[i + 1]; c[3] += data[i + 2];
  }
  const total = (x1 - x0 + 1) * (y1 - y0 + 1);
  const cores = [...caixas.values()].sort((a, b) => b[0] - a[0]).slice(0, 3).filter((c, i) => !i || c[0] > total * 0.12);
  for (const T of [46, 24]) for (const m of cores) { // em texto denso a cor mais comum pode ser a da letra: tenta também a segunda
    const b = tentarCor(img, m, T, px, py, x0, x1, y0, y1);
    if (b) return b;
  }
  return null;
}

function tentarCor({ data, width: w, height: h }, m, T, px, py, x0, x1, y0, y1) {
  const N = w * h;
  const cr = m[1] / m[0], cg = m[2] / m[0], cb = m[3] / m[0]; // T: tolerância de cor; a menor separa legenda clara de fundo claro

  const base = new Uint8Array(N);
  for (let i = 0, j = 0; i < N; i++, j += 4)
    base[i] = Math.abs(data[j] - cr) < T && Math.abs(data[j + 1] - cg) < T && Math.abs(data[j + 2] - cb) < T ? 1 : 0;

  // contorno falhado deixa a cor vazar: repete engrossando os traços até fechar
  for (const r of T > 30 ? [0, 1, 2, 3, 5] : [0, 1]) {
    let livre = r ? encolher(base, w, h, r) : base;
    let reg = null;
    for (let t = 0; t < 8; t++) { // o miolo de um "a" ou "o" também tem a cor do fundo: pula e tenta o vizinho
      const s = semente(livre, w, px, py, x0, x1, y0, y1);
      if (s < 0) break;
      const cont = { n: 0 }; reg = espalhar(livre, w, h, s, N * 0.22, cont);
      if (!reg || cont.n > N * 0.0006) break;
      if (livre === base && r === 0 && t === 0) livre = base.slice();
      for (let y = Math.max(0, y0 - 40); y <= Math.min(h - 1, y1 + 40); y++) for (let x = Math.max(0, x0 - 40); x <= Math.min(w - 1, x1 + 40); x++) if (reg[y * w + x]) livre[y * w + x] = 0;
      reg = null;
    }
    if (!reg) continue;
    if (r) recuperar(reg, base, w, h, r);
    const b = conferir(reg, w, h, px, py, data, T < 30);
    if (b !== 'forma') return b; // fechou direito: ou é balão ou não é. Forma estranha: tenta engrossar mais
  }
  return null;
}

function semente(m, w, px, py, x0, x1, y0, y1) {
  let melhor = -1, d = Infinity;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (m[y * w + x]) {
    const q = (x - px) ** 2 + (y - py) ** 2; if (q < d) { d = q; melhor = y * w + x; }
  }
  return melhor;
}
// zera os pixels a até r de distância de um traço
function encolher(m, w, h, r) {
  const a = new Uint8Array(m.length), b = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) for (let x = 0, seg = 0; x < w + r; x++) { // seg: pixels livres seguidos
    seg = x < w ? (m[y * w + x] ? seg + 1 : 0) : seg + 1;
    const c = x - r; if (c >= 0 && c < w) a[y * w + c] = seg > Math.min(2 * r, x) ? 1 : 0;
  }
  for (let x = 0; x < w; x++) for (let y = 0, seg = 0; y < h + r; y++) {
    seg = y < h ? (a[y * w + x] ? seg + 1 : 0) : seg + 1;
    const c = y - r; if (c >= 0 && c < h) b[c * w + x] = seg > Math.min(2 * r, y) ? 1 : 0;
  }
  return b;
}
function espalhar(m, w, h, s, limite, cont) {
  const reg = new Uint8Array(m.length), pilha = [s]; reg[s] = 1;
  let n = 0, lados = 0;
  while (pilha.length) {
    const i = pilha.pop(), x = i % w, y = (i - x) / w;
    if (++n > limite) return null;
    if (x === 0) lados |= 1; if (x === w - 1) lados |= 2; if (y === 0) lados |= 4; if (y === h - 1) lados |= 8;
    if (x > 0 && m[i - 1] && !reg[i - 1]) { reg[i - 1] = 1; pilha.push(i - 1); }
    if (x < w - 1 && m[i + 1] && !reg[i + 1]) { reg[i + 1] = 1; pilha.push(i + 1); }
    if (y > 0 && m[i - w] && !reg[i - w]) { reg[i - w] = 1; pilha.push(i - w); }
    if (y < h - 1 && m[i + w] && !reg[i + w]) { reg[i + w] = 1; pilha.push(i + w); }
  }
  cont.n = n;
  return lados & (lados - 1) ? null : reg; // encostou em dois lados da página: é margem, não balão
}
function recuperar(reg, base, w, h, r) {
  for (let k = 0; k < r; k++) {
    const novos = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * w + 1; x < w - 1; x++, i++)
      if (!reg[i] && base[i] && (reg[i - 1] || reg[i + 1] || reg[i - w] || reg[i + w])) novos.push(i);
    for (const i of novos) reg[i] = 1;
  }
}
function conferir(reg, w, h, px, py, data, soLegenda) {
  let x0 = w, x1 = -1, y0 = h, y1 = -1, area = 0;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (reg[i]) {
    area++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const bw = x1 - x0 + 3, bh = y1 - y0 + 3; // uma borda vazia em volta
  if (bw < w * 0.03 || bh < h * 0.01 || bw > w * 0.9 || bh > h * 0.6) return bw > w * 0.5 ? 'forma' : null;
  // 0 = desconhecido, 1 = balão, 2 = fora; o que sobrar em 0 são buracos (letras)
  const c = new Uint8Array(bw * bh);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (reg[y * w + x]) c[(y - y0 + 1) * bw + x - x0 + 1] = 1;
  let caixa; const furos = [];
  const preencher = (s, v) => {
    const p = [s]; let n = 0; c[s] = v; caixa = [bw, bh, 0, 0];
    while (p.length) {
      const i = p.pop(), x = i % bw, y = (i - x) / bw; n++;
      if (x < caixa[0]) caixa[0] = x; if (x > caixa[2]) caixa[2] = x; if (y < caixa[1]) caixa[1] = y; if (y > caixa[3]) caixa[3] = y;
      if (x > 0 && !c[i - 1]) { c[i - 1] = v; p.push(i - 1); }
      if (x < bw - 1 && !c[i + 1]) { c[i + 1] = v; p.push(i + 1); }
      if (i >= bw && !c[i - bw]) { c[i - bw] = v; p.push(i - bw); }
      if (i < c.length - bw && !c[i + bw]) { c[i + bw] = v; p.push(i + bw); }
    }
    return n;
  };
  preencher(0, 2);
  let letras = 0, tinta = 0, maior = 0;
  for (let i = 0; i < c.length; i++) if (c[i] === 0) { const n = preencher(i, 3); tinta += n; if (n > 3) { letras++; furos.push(caixa); } if (n > maior) maior = n; }
  const cheia = area + tinta, pag = w * h;
  if (cheia < pag * 0.0012 || cheia > pag * 0.25) return null;
  if (soLegenda && cheia / ((bw - 2) * (bh - 2)) < 0.88) return null; // tolerância fina: só caixa de legenda
  if (cheia / (bw * bh) < 0.4) return 'forma';                      // recortado demais para ser balão
  if (letras < 2 || tinta < cheia * 0.02 || tinta > cheia * 0.62) return null; // sem texto dentro
  if (!temEscrita(furos)) return null; // olhos e boca não são texto
  if (maior > cheia * 0.3) return null;                           // um desenho dentro, não letras
  if (!corLisa(reg, w, x0, x1, y0, y1, data)) return null;        // pintura, pele, céu: balão tem cor chapada
  if (cheia / areaConvexa(c, bw, bh) < 0.78) return null;         // contorno irregular: é pedaço de desenho
  if (!tintaForte(c, bw, bh, x0 - 1, y0 - 1, w, reg, data)) return null;
  const tx = px - x0 + 1, ty = py - y0 + 1;                       // o toque precisa ter sido dentro
  if (tx < 0 || ty < 0 || tx >= bw || ty >= bh || c[ty * bw + tx] === 2) return null;
  for (let i = 0; i < c.length; i++) c[i] = c[i] === 2 ? 0 : 1;
  const tb = furos.reduce((t, f) => [Math.min(t[0], f[0]), Math.min(t[1], f[1]), Math.max(t[2], f[2]), Math.max(t[3], f[3])], [bw, bh, 0, 0]);
  const texto = { x: tb[0], y: tb[1], w: tb[2] - tb[0] + 1, h: tb[3] - tb[1] + 1 }; // relativo à caixa do balão
  return { x: x0 - 1, y: y0 - 1, w: bw, h: bh, mascara: c, texto };
}

// Letras andam em fila, coladas umas nas outras; olhos, bochechas e janelas não.
function temEscrita(furos) {
  const f = furos.map((b) => [...b]).sort((a, b) => a[0] - b[0]), linhas = [];
  for (const b of f) {
    const alt = b[3] - b[1] + 1;
    const l = linhas.find((q) => { const ql = q.ult, qa = ql[3] - ql[1] + 1, m = Math.max(alt, qa);
      return b[0] - q.x1 < m * 0.55 && Math.min(b[3], ql[3]) - Math.max(b[1], ql[1]) + 1 > Math.min(alt, qa) * 0.4; });
    if (l) { l.n++; l.x1 = Math.max(l.x1, b[2]); l.alt = Math.max(l.alt, alt); l.ult = b; }
    else linhas.push({ n: 1, x0: b[0], x1: b[2], alt, ult: b });
  }
  const boas = linhas.filter((l) => l.x1 - l.x0 + 1 > l.alt * 1.3);
  return boas.some((l) => l.n >= 2) || boas.length >= 2;
}

// quase todos os pontos do fundo do balão têm a mesma cor
function corLisa(reg, w, x0, x1, y0, y1, d) {
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)]; let n = 0;
  const cada = (f) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (reg[y * w + x]) f((y * w + x) * 4); };
  cada((i) => { n++; for (let c = 0; c < 3; c++) hist[c][d[i + c]]++; });
  const med = hist.map((h) => { let s = 0, v = 0; while ((s += h[v]) < n / 2) v++; return v; });
  let perto = 0; cada((i) => { if (Math.abs(d[i] - med[0]) < 20 && Math.abs(d[i + 1] - med[1]) < 20 && Math.abs(d[i + 2] - med[2]) < 20) perto++; });
  if (perto < n * 0.78) return false;
  // sombreado: a média de cada pedaço muda de um canto para outro; no balão ela é igual em todos
  const G = 5, cel = Array.from({ length: G * G }, () => [0, 0, 0, 0]);
  const miolo = (n) => reg[n] && reg[n - 2] && reg[n + 2] && reg[n - 2 * w] && reg[n + 2 * w]; let dentro = 0; // longe das letras, que borram a cor em volta
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (miolo(y * w + x)) {
    dentro++;
    const i = (y * w + x) * 4, c = cel[Math.min(G - 1, ((y - y0) * G / (y1 - y0 + 1)) | 0) * G + Math.min(G - 1, ((x - x0) * G / (x1 - x0 + 1)) | 0)];
    c[0]++; c[1] += d[i]; c[2] += d[i + 1]; c[3] += d[i + 2];
  }
  const cheias = cel.filter((c) => c[0] > (dentro / (G * G)) * 0.35);
  return cheias.filter((c) => [1, 2, 3].every((k) => Math.abs(c[k] / c[0] - med[k - 1]) < 11)).length >= cheias.length * 0.85;
}
// área do contorno esticado em volta da forma (como um elástico)
function areaConvexa(c, bw, bh) {
  const p = [];
  for (let y = 0; y < bh; y++) { let a = -1, b = -1; for (let x = 0; x < bw; x++) if (c[y * bw + x] !== 2) { if (a < 0) a = x; b = x; } if (a >= 0) p.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1]); }
  p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const meia = (l) => { const h = []; for (const q of l) { while (h.length > 1 && (h.at(-1)[0] - h.at(-2)[0]) * (q[1] - h.at(-2)[1]) - (h.at(-1)[1] - h.at(-2)[1]) * (q[0] - h.at(-2)[0]) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  const h = [...meia(p), ...meia(p.reverse())]; let s = 0;
  for (let i = 0; i < h.length; i++) { const a = h[i], b = h[(i + 1) % h.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return Math.abs(s) / 2 || 1;
}
// letra contrasta bem com o fundo
function tintaForte(c, bw, bh, ox, oy, w, reg, d) {
  let f = [0, 0, 0], n = 0, forte = 0, t = 0;
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (c[y * bw + x] === 1) { const i = ((y + oy) * w + x + ox) * 4; f[0] += d[i]; f[1] += d[i + 1]; f[2] += d[i + 2]; n++; }
  f = f.map((v) => v / n);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (c[y * bw + x] === 3) { const i = ((y + oy) * w + x + ox) * 4; t++; if (Math.abs(d[i] - f[0]) + Math.abs(d[i + 1] - f[1]) + Math.abs(d[i + 2] - f[2]) > 240) forte++; }
  return forte > t * 0.3;
}
