// Acha o balão de fala que contém o ponto tocado, só olhando os pixels (sem internet, sem IA).
// Ideia: pega a cor de fundo ao redor do toque, espalha essa cor até o contorno do balão,
// preenche as letras e confere se o resultado parece um balão (tamanho, forma e texto dentro).
// mem: na varredura da página inteira, guarda o que já foi calculado para cada cor e as regiões já descartadas
export function acharBalao(img, px, py, mem) {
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
  for (const T of [46, 24]) for (const m of mem ? cores.slice(0, 2) : cores) { // em texto denso a cor mais comum pode ser a da letra: tenta também a segunda
    const b = tentarCor(img, m, T, px, py, x0, x1, y0, y1, mem);
    if (b) return b;
  }
  return null;
}

function tentarCor({ data, width: w, height: h }, m, T, px, py, x0, x1, y0, y1, mem) {
  if (mem) return tentarComMemoria({ data, width: w, height: h }, m, T, px, py, x0, x1, y0, y1, mem);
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
      const cont = { n: 0 }; reg = espalhar(livre, w, h, s, N * 0.4, cont);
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

// Igual a tentarCor, mas com a cor arredondada, para um cálculo servir a todos os pontos de mesmo fundo
function tentarComMemoria({ data, width: w, height: h }, m, T, px, py, x0, x1, y0, y1, mem) {
  const N = w * h, P = 16, q = [1, 2, 3].map((k) => Math.round(m[k] / m[0] / P)), chave = `${T},${q}`;
  const luz = (q[0] * 3 + q[1] * 6 + q[2]) * P / 10; if (luz > 48 && luz < 100) return null; // meio-tom escuro nunca é papel
  let c = mem.get(chave);
  if (!c) {
    const [A, B, C] = q.map((v) => Uint8Array.from({ length: 256 }, (_, i) => (Math.abs(i - v * P) < T ? 1 : 0))), base = new Uint8Array(N);
    for (let i = 0, j = 0; i < N; i++, j += 4) base[i] = A[data[j]] & B[data[j + 1]] & C[data[j + 2]];
    mem.set(chave, c = { base, raios: new Map() });
  }
  for (const r of T > 30 ? [0, 1, 2, 3, 5] : [0, 1]) {
    let g = c.raios.get(r); if (!g) c.raios.set(r, g = { livre: r ? encolher(c.base, w, h, r) : c.base.slice(), fim: new Uint8Array(N) }); // fim: 1 = tenta engrossar mais, 2 = não é balão
    let reg = null, s;
    for (let t = 0; t < 8; t++) {
      s = semente(g.livre, w, px, py, x0, x1, y0, y1);
      if (s < 0 || g.fim[s]) break;
      const cont = { n: 0, fim: g.fim }; reg = espalhar(g.livre, w, h, s, N * 0.4, cont);
      if (!reg || cont.n > N * 0.0006) break;
      for (const i of cont.pilha) g.livre[i] = 0;
      reg = null;
    }
    if (s >= 0 && g.fim[s] === 2) return null;
    if (!reg) continue;
    const pontos = reg.pontos; if (r) recuperarPerto(reg, c.base, w, h, r, pontos);
    const b = conferir(reg, w, h, s % w, (s / w) | 0, data, T < 30, { pontos, r }); // confere a partir da região, não do ponto: vale para qualquer outro ponto dela
    if (b && b !== 'forma') return b;
    for (const i of pontos) g.fim[i] = b ? 1 : 2;
    if (!b) return null;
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
  if (cont.fim) return espalharAnotando(m, w, h, s, limite, cont);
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
// anota as regiões grandes demais, para o próximo ponto que cair nelas nem começar
function espalharAnotando(m, w, h, s, limite, cont) {
  const reg = new Uint8Array(m.length), p = [s]; reg[s] = 1; let lados = 0, ruim = false;
  for (let k = 0; k < p.length; k++) {
    const i = p[k], x = i % w, y = (i - x) / w;
    if (cont.fim[i]) { ruim = true; break; }
    if (x === 0) lados |= 1; if (x === w - 1) lados |= 2; if (y === 0) lados |= 4; if (y === h - 1) lados |= 8;
    if (k >= limite || lados & (lados - 1)) { ruim = true; break; }
    if (x > 0 && m[i - 1] && !reg[i - 1]) { reg[i - 1] = 1; p.push(i - 1); }
    if (x < w - 1 && m[i + 1] && !reg[i + 1]) { reg[i + 1] = 1; p.push(i + 1); }
    if (y > 0 && m[i - w] && !reg[i - w]) { reg[i - w] = 1; p.push(i - w); }
    if (y < h - 1 && m[i + w] && !reg[i + w]) { reg[i + w] = 1; p.push(i + w); }
  }
  cont.n = p.length; cont.pilha = p;
  if (ruim) { for (const i of p) cont.fim[i] = 1; return null; }
  reg.pontos = p; return reg;
}
function recuperar(reg, base, w, h, r) {
  for (let k = 0; k < r; k++) {
    const novos = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * w + 1; x < w - 1; x++, i++)
      if (!reg[i] && base[i] && (reg[i - 1] || reg[i + 1] || reg[i - w] || reg[i + w])) novos.push(i);
    for (const i of novos) reg[i] = 1;
  }
}
// o mesmo que recuperar, andando só pela beirada da região
function recuperarPerto(reg, base, w, h, r, pontos) {
  let beira = pontos;
  for (let k = 0; k < r; k++) {
    const novos = [];
    for (const i of beira) for (const v of [i - 1, i + 1, i - w, i + w]) {
      const x = v % w; if (v < w || v >= (h - 1) * w || x === 0 || x === w - 1 || reg[v] || !base[v]) continue;
      reg[v] = 1; novos.push(v);
    }
    beira = novos;
  }
}
function conferir(reg, w, h, px, py, data, soLegenda, area) { // area: os pontos da região, se já forem conhecidos
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  if (area) {
    for (const i of area.pontos) { const x = i % w, y = (i - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    x0 = Math.max(0, x0 - area.r); y0 = Math.max(0, y0 - area.r); x1 = Math.min(w - 1, x1 + area.r); y1 = Math.min(h - 1, y1 + area.r);
  } else for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (reg[i]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const bw = x1 - x0 + 3, bh = y1 - y0 + 3; // uma borda vazia em volta
  if (bw < w * 0.03 || bh < h * 0.01) return null;
  // 0 = desconhecido, 1 = balão, 2 = fora; o que sobrar em 0 são buracos (letras), que viram 3
  let c = new Uint8Array(bw * bh);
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
  for (let i = 0; i < c.length; i++) if (c[i] === 0) { const n = preencher(i, 3); furos.push([...caixa, n]); }
  if (area && !temEscrita(furos.filter((f) => f[4] > 3), true)) // nenhuma linha de letras: nem precisa separar. Letras coladas em um fundo cheio podem se soltar com outro ajuste
    return furos.filter((f) => f[4] > 40).length >= 2 && furos.length < 12 && bw * bh < w * h * 0.1 && c.reduce((n, v) => n + (v !== 2), 0) > (bw - 2) * (bh - 2) * 0.8 ? 'forma' : null;
  const tx = px - x0 + 1, ty = py - y0 + 1; // o toque precisa ter sido dentro
  if (tx < 0 || ty < 0 || tx >= bw || ty >= bh || c[ty * bw + tx] === 2) return null;

  // fica só com o balão tocado: tira pontas compridas e separa os que estão emendados
  const inteiro = c, toque = ty * bw + tx, partes = separar(c, bw, bh, toque, furos); let forma = null;
  // normalmente vale o balão tocado; num conjunto torto, basta um deles ser balão de verdade
  for (const parte of partes.slice(0, 4)) {
    c = inteiro.slice(); const b = validar(parte);
    if (b === 'forma') forma ??= b; else if (b) return b;
  }
  return forma;

  function validar(parte) {
  for (let i = 0; i < c.length; i++) if (!parte[i]) c[i] = 2;
  let area = 0, tinta = 0, a0 = bw, a1 = -1, b0 = bh, b1 = -1;
  for (let y = 0, i = 0; y < bh; y++) for (let x = 0; x < bw; x++, i++) if (c[i] !== 2) {
    if (c[i] === 1) area++; else tinta++;
    if (x < a0) a0 = x; if (x > a1) a1 = x; if (y < b0) b0 = y; if (y > b1) b1 = y;
  }
  const cw = a1 - a0 + 3, ch = b1 - b0 + 3, cheia = area + tinta, pag = w * h;
  const meus = furos.filter((f) => parte[(((f[1] + f[3]) / 2) | 0) * bw + (((f[0] + f[2]) / 2) | 0)]), letras = meus.filter((f) => f[4] > 3);
  if (cw < w * 0.03 || ch < h * 0.01 || cw > w * 0.92 || ch > h * 0.6) return cw > w * 0.5 ? 'forma' : null;
  if (cheia < pag * 0.0009 || cheia > pag * 0.25) return null;
  if (soLegenda && cheia / ((cw - 2) * (ch - 2)) < 0.88) return null; // tolerância fina: só caixa de legenda
  if (cheia / (cw * ch) < 0.4) return 'forma';                    // recortado demais para ser balão
  const luz = media(c, reg, w, bw, bh, x0 - 1, y0 - 1, data), escuro = luz < 80, claro = luz > 222;
  if (letras.length < (escuro ? 5 : 1) || tinta < cheia * 0.02 || tinta > cheia * 0.62) return null; // sem texto dentro
  if (!temEscrita(letras, claro)) return null;                           // olhos e boca não são texto
  // um desenho ou uma legenda inteira dentro, não letras (linha de texto com as letras coladas é comprida e baixa)
  if (meus.some((f) => f[4] > cheia * 0.14 && f[2] - f[0] + 1 < (f[3] - f[1] + 1) * 3.5)) return null;
  const tb = letras.reduce((t, f) => [Math.min(t[0], f[0]), Math.min(t[1], f[1]), Math.max(t[2], f[2]), Math.max(t[3], f[3])], [bw, bh, 0, 0]);
  if (letras.reduce((t, f) => t + f[4], 0) < (tb[2] - tb[0] + 1) * (tb[3] - tb[1] + 1) * 0.2) return null; // riscos espalhados, não um bloco de texto
  const meu = new Uint8Array(w * h);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (c[y * bw + x] === 1) meu[(y + y0 - 1) * w + x + x0 - 1] = 1;
  if (!corLisa(meu, w, a0 + x0 - 1, a1 + x0 - 1, b0 + y0 - 1, b1 + y0 - 1, data)) return null; // pintura, pele, céu: balão tem cor chapada
  if (cheia / areaConvexa(c, bw, bh) < 0.78) return null;         // contorno irregular: é pedaço de desenho
  if (!tintaForte(c, bw, bh, x0 - 1, y0 - 1, w, reg, data)) return null;

  // balão conjunto: junta as falas emendadas, para ler tudo de uma vez
  const todos = parte.slice(); let soma = cheia;
  for (const o of partes) {
    if (o === parte) continue;
    const fs = furos.filter((f) => f[4] > 3 && o[meioDe(f, bw)]); let n = 0; for (let i = 0; i < o.length; i++) n += o[i];
    const t = fs.reduce((v, f) => v + f[4], 0), b = caixaDe(fs);
    if (!fs.length || !temEscrita(fs, claro) || t < b.w * b.h * 0.2 || t > n * 0.62) continue;
    soma += n; for (let i = 0; i < o.length; i++) if (o[i]) todos[i] = 1;
  }
  // com pontas e emendas, se não houver mais nada grudado (balão aberto para o desenho, por exemplo)
  let total = 0; for (let i = 0; i < inteiro.length; i++) if (inteiro[i] !== 2) total++;
  if (total < soma * 1.35) for (let i = 0; i < inteiro.length; i++) if (inteiro[i] !== 2) todos[i] = 1;
  if (!todos[toque]) return null;
  let e0 = bw, e1 = 0, f0 = bh, f1 = 0;
  for (let y = 0, i = 0; y < bh; y++) for (let x = 0; x < bw; x++, i++) if (todos[i]) { if (x < e0) e0 = x; if (x > e1) e1 = x; if (y < f0) f0 = y; if (y > f1) f1 = y; }
  const mw = e1 - e0 + 3, mh = f1 - f0 + 3, mascara = new Uint8Array(mw * mh);
  for (let y = f0; y <= f1; y++) for (let x = e0; x <= e1; x++) if (todos[y * bw + x]) mascara[(y - f0 + 1) * mw + x - e0 + 1] = 1;
  const tx2 = caixaDe(furos.filter((f) => f[4] > 3 && todos[meioDe(f, bw)]));
  return { x: x0 + e0 - 2, y: y0 + f0 - 2, w: mw, h: mh, mascara, texto: { x: tx2.x - e0 + 1, y: tx2.y - f0 + 1, w: tx2.w, h: tx2.h } }; // texto: relativo à caixa
  }
}
function media(c, reg, w, bw, bh, ox, oy, d) {
  let s = 0, n = 0;
  for (let y = 0; y < bh; y += 2) for (let x = 0; x < bw; x += 2) if (c[y * bw + x] === 1) { const i = ((y + oy) * w + x + ox) * 4; s += d[i] + d[i + 1] + d[i + 2]; n += 3; }
  return n ? s / n : 255;
}

// Mede a distância de cada ponto até o contorno. Balão é um "morro" largo; ponta é uma crista baixa;
// dois balões emendados são dois morros com um vale (o pescoço) no meio.
const meioDe = (f, bw) => (((f[1] + f[3]) / 2) | 0) * bw + (((f[0] + f[2]) / 2) | 0);
function caixaDe(fs) {
  const t = fs.reduce((t, f) => [Math.min(t[0], f[0]), Math.min(t[1], f[1]), Math.max(t[2], f[2]), Math.max(t[3], f[3])], [1e9, 1e9, 0, 0]);
  return { x: t[0], y: t[1], w: t[2] - t[0] + 1, h: t[3] - t[1] + 1 };
}
function separar(c, bw, bh, toque, furos) {
  const N = bw * bh, D = new Uint16Array(N); // distância x3 (aproximação 3-4)
  for (let i = 0; i < N; i++) D[i] = c[i] === 2 ? 0 : 60000;
  for (let i = bw + 1; i < N; i++) if (D[i]) D[i] = Math.min(D[i], D[i - 1] + 3, D[i - bw] + 3, D[i - bw - 1] + 4, D[i - bw + 1] + 4);
  for (let i = N - bw - 2; i >= 0; i--) if (D[i]) D[i] = Math.min(D[i], D[i + 1] + 3, D[i + bw] + 3, D[i + bw + 1] + 4, D[i + bw - 1] + 4);
  let max = 0; for (let i = 0; i < N; i++) if (D[i] > max) max = D[i];
  const baldes = Array.from({ length: max + 1 }, () => []); for (let i = 0; i < N; i++) if (D[i]) baldes[D[i]].push(i);
  const dono = new Int32Array(N).fill(-1), pai = [], pico = [];
  const raiz = (a) => { while (pai[a] !== a) a = pai[a] = pai[pai[a]]; return a; };
  const unir = (a, b) => { a = raiz(a); b = raiz(b); if (a === b) return; if (pico[a] < pico[b]) [a, b] = [b, a]; pai[b] = a; };
  for (let d = max; d > 0; d--) {
    let fila = baldes[d]; // do vizinho já marcado para fora; quem sobra sem vizinho é um morro novo
    while (fila.length) {
      const resto = []; let andou = false;
      for (const i of fila) {
        const viz = []; for (const k of [i - 1, i + 1, i - bw, i + bw]) if (dono[k] >= 0) { const r = raiz(dono[k]); if (!viz.includes(r)) viz.push(r); }
        if (!viz.length) { resto.push(i); continue; }
        andou = true; dono[i] = viz[0];
        for (let a = 0; a < viz.length; a++) for (let b = a + 1; b < viz.length; b++) {
          const m = Math.min(pico[raiz(viz[a])], pico[raiz(viz[b])]);
          if (m < 24 || m < max * 0.2 || d > m * 0.8) unir(viz[a], viz[b]);
        }
      }
      if (!andou) { const i = resto.pop(); dono[i] = pai.length; pai.push(pai.length); pico.push(d); }
      fila = resto;
    }
  }
  // uma linha de texto não pode ficar metade em cada balão
  const de = (f) => { const k = dono[(((f[1] + f[3]) / 2) | 0) * bw + (((f[0] + f[2]) / 2) | 0)]; return k < 0 ? -1 : raiz(k); };
  for (const l of linhasDe(furos.filter((f) => f[4] > 3))) {
    const q = new Map(); for (const f of l.membros) { const r = de(f); if (r >= 0) q.set(r, (q.get(r) || 0) + 1); }
    const fortes = [...q].filter(([, n]) => n >= 2).map(([r]) => r); for (let k = 1; k < fortes.length; k++) unir(fortes[0], fortes[k]);
  }
  const miolo = (eu) => {
    const corte = pico[eu] * 0.22, perto = new Uint8Array(N); let p = [];
    for (let i = 0; i < N; i++) if (dono[i] >= 0 && raiz(dono[i]) === eu && D[i] > corte) { perto[i] = 1; p.push(i); }
    for (let v = Math.ceil((corte / 3) * 1.25); v > 0; v--) { // devolve a beirada; ponta mais comprida que isso fica de fora
      const novo = [];
      for (const i of p) for (const k of [i - 1, i + 1, i - bw, i + bw]) if (!perto[k] && dono[k] >= 0 && raiz(dono[k]) === eu) { perto[k] = 1; novo.push(k); }
      p = novo;
    }
    return perto;
  };
  const eu = raiz(dono[toque]), comTexto = new Map();
  for (const f of furos) if (f[4] > 3) { const r = de(f); if (r >= 0) comTexto.set(r, (comTexto.get(r) || 0) + 1); }
  // primeiro o tocado; depois os outros, do que tem mais letras para o que tem menos
  return [...comTexto].sort((a, b) => (b[0] === eu) - (a[0] === eu) || b[1] - a[1]).slice(0, 12).map(([r]) => miolo(r));
}

// Letras andam em fila, coladas umas nas outras; olhos, bochechas e janelas não.
function linhasDe(furos) {
  const f = furos.map((b) => [...b]).sort((a, b) => a[0] - b[0]), linhas = [];
  for (const b of f) {
    const alt = b[3] - b[1] + 1;
    const l = linhas.find((q) => { const ql = q.ult, qa = ql[3] - ql[1] + 1, m = Math.max(alt, qa);
      return b[0] - q.x1 < m * 0.55 && Math.min(b[3], ql[3]) - Math.max(b[1], ql[1]) + 1 > Math.min(alt, qa) * 0.4; });
    if (l) { l.n++; l.membros.push(b); l.x1 = Math.max(l.x1, b[2]); l.alt = Math.max(l.alt, alt); l.ult = b; }
    else linhas.push({ membros: [b], n: 1, x0: b[0], x1: b[2], alt, ult: b });
  }
  return linhas;
}
function temEscrita(furos, claro) {
  const boas = linhasDe(furos).filter((l) => l.x1 - l.x0 + 1 > l.alt * 1.3);
  // letras coladas em uma linha só (texto pequeno): uma mancha comprida e baixa. Só em fundo claro, senão uma boca passa por texto
  return boas.some((l) => l.n >= 2) || boas.length >= 2 || claro && furos.some((f) => f[2] - f[0] + 1 >= (f[3] - f[1] + 1) * 4 && f[4] > (f[2] - f[0] + 1) * (f[3] - f[1] + 1) * 0.5);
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
