// Tela de leitura: virar página, pinça, e o zoom no balão com um toque.
import { balaoEm, esquecer } from './detector.js';
import { analisarPagina, guardar, medida, pixels } from './analise.js';
import { balaoNoPonto, comAjuste, mesmoBalao, noBalao, ordenarBaloes, ordenarQuadros } from './ordem.js';

const reduz = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
let contador = 0;
const fracao = (o, p) => ({ x: o.x / p.aw, y: o.y / p.ah, w: o.w / p.aw, h: o.h / p.ah });
const comum = (a, b) => (Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))) / Math.max(a.w * a.h, b.w * b.h);
const lim = (v, a, b) => Math.min(b, Math.max(a, v));

export class Leitura {
  constructor(raiz, { aoMudar, aoTocar, aoLarga, aoFim, aoAviso }) {
    this.raiz = raiz; this.aoMudar = aoMudar; this.aoTocar = aoTocar; this.aoLarga = aoLarga; this.aoFim = aoFim; this.aoAviso = aoAviso;
    this.paginas = new Map(); this.dedos = new Map(); this.livro = null; this.ligado = true; this.quadros = true; this.quadro = null; this.qualidade = 'alta';
    this.veu = raiz.querySelector('.veu');
    const o = { passive: false };
    raiz.addEventListener('pointerdown', (e) => this.desce(e), o);
    raiz.addEventListener('pointermove', (e) => this.move(e), o);
    raiz.addEventListener('pointerup', (e) => this.sobe(e), o);
    raiz.addEventListener('pointercancel', (e) => this.sobe(e, true), o);
    raiz.addEventListener('wheel', (e) => { if (!this.livro) return; e.preventDefault(); this.fecharBalao();
      if (e.ctrlKey) this.zoomEm(this.z.s * Math.exp(-e.deltaY / 200), e.clientX, e.clientY);
      else if (this.z.s > 1.01) { this.z.x -= e.deltaX; this.z.y -= e.deltaY; this.pintar(); } }, o);
    raiz.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('resize', () => { if (!this.livro) return; const q = this.quadro; this.fecharBalao(); this.zerar(); if (q) { this.volta = null; this.focar(q); } this.pintar(); });
  }
  abrir(livro, pagina, direitaEsquerda) {
    this.fechar(); this.soltarQuadro(); this.cenas = null; this.livro = livro; this.dir = direitaEsquerda ? -1 : 1;
    this.z = { s: 1, x: 0, y: 0 }; this.i = lim(pagina, 0, livro.total - 1); this.dx = 0;
    this.vai(this.i);
  }
  fechar() {
    this.fecharBalao(); this.dedos.clear(); clearTimeout(this.segura);
    for (const p of this.paginas.values()) this.soltar(p);
    this.paginas.clear(); if (this.livro) esquecer(); this.vez = (this.vez || 0) + 1; this.livro?.fechar(); this.livro = null;
  }
  soltar(p) { p.morta = true; p.temCenas([]); p.temBaloes([]); p.falta = false; p.el.remove(); if (p.tela) p.tela.width = p.tela.height = 0; p.tela = null; }

  vai(i) {
    this.i = lim(i, 0, this.livro.total - 1); this.dx = 0;
    for (const [k, p] of this.paginas) if (Math.abs(k - this.i) > 1) { this.soltar(p); this.paginas.delete(k); }
    this.carregar(this.i).then(() => { if (this.livro) { this.carregar(this.i + 1); this.carregar(this.i - 1); } });
    this.zerar(); this.retomarCenas(); this.pintar(); this.aoMudar(this.i); this.listar(); this.entrar();
  }
  async carregar(i) {
    if (!this.livro || i < 0 || i >= this.livro.total || this.paginas.has(i)) return;
    const livro = this.livro, p = { i, el: document.createElement('div'), tela: null }; this.esperar(p);
    p.el.className = 'pag'; p.el.textContent = 'Abrindo página…';
    this.paginas.set(i, p); this.raiz.insertBefore(p.el, this.veu); this.pintar();
    try {
      const c = await livro.desenhar(i);
      if (p.morta) { c.width = 0; return; }
      p.tela = c; p.el.replaceChildren(c); this.preparar(p);
      if (i === this.i) { this.zerar(); this.retomarCenas(); }
      this.pintar();
    } catch (e) { p.temCenas([]); p.temBaloes([]); if (!p.morta) p.el.textContent = `Não consegui abrir a página ${i + 1}`; console.error(e); }
  }
  get atual() { return this.paginas.get(this.i); }
  medidas(t) { const W = this.raiz.clientWidth, H = this.raiz.clientHeight, k = Math.min(W / t.width, H / t.height); return { W, H, w: t.width * k, h: t.height * k }; }
  zerar() { this.soltarQuadro(); // de lado, começa ocupando a largura; em pé, a página inteira
    this.z = { s: 1, x: 0, y: 0 };
    const t = this.atual?.tela; if (!t) return;
    const m = this.medidas(t);
    if (m.W > m.H && m.w < m.W * 0.7) { this.z.s = Math.min(3, (m.W * 0.96) / m.w); this.z.y = 1e6; }
    this.inicial = this.z.s;
  }
  pintar(anima) {
    const W = this.raiz.clientWidth;
    for (const [k, p] of this.paginas) {
      p.el.style.transition = anima ? 'transform .22s ease-out' : 'none';
      p.el.style.transform = `translate3d(${(k - this.i) * this.dir * W + (this.quadro ? (k === this.i ? this.dx * 0.3 : 0) : this.dx)}px,0,0)`;
      if (!p.tela) continue;
      const m = this.medidas(p.tela), st = p.tela.style;
      st.width = `${m.w}px`; st.height = `${m.h}px`;
      if (k === this.i) {
        const mx = Math.max(0, (m.w * this.z.s - m.W) / 2), my = Math.max(0, (m.h * this.z.s - m.H) / 2);
        if (!this.quadro) { this.z.x = lim(this.z.x, -mx, mx); this.z.y = lim(this.z.y, -my, my); } this.folga = mx;
        st.transform = `translate(${this.z.x}px,${this.z.y}px) scale(${this.z.s})`;
        this.posicionarFoco(m);
      } else st.transform = '';
    }
  }
  virar(n) { // n: +1 próxima, -1 anterior
    if (this.quadro) return this.irCena(n);
    this.fecharBalao();
    const alvo = this.i + n;
    if (alvo < 0 || alvo >= this.livro.total || this.virando) { if (!this.virando) { this.dx = 0; this.pintar(true); if (alvo >= this.livro.total) this.aoFim?.(n); } return; }
    if (reduz()) return this.vai(alvo);
    this.virando = true; this.dx = -n * this.dir * this.raiz.clientWidth; this.pintar(true);
    setTimeout(() => { this.virando = false; if (this.livro) this.vai(alvo); }, 230);
  }
  zoomEm(s, cx, cy) {
    const r = this.raiz.getBoundingClientRect(), x = cx - r.left - r.width / 2, y = cy - r.top - r.height / 2;
    this.soltarQuadro(); s = lim(s, 1, 6); const k = s / this.z.s;
    this.z.x = x - (x - this.z.x) * k; this.z.y = y - (y - this.z.y) * k; this.z.s = s; this.pintar();
  }

  /* ---------- toques ---------- */
  desce(e) {
    if (!this.livro || this.virando || (e.pointerType === 'mouse' && e.button)) return;
    e.preventDefault(); try { this.raiz.setPointerCapture(e.pointerId); } catch { /* já solto */ }
    this.dedos.set(e.pointerId, { x: e.clientX, y: e.clientY }); this.vez = (this.vez || 0) + 1; // cancela o que ainda estava sendo procurado
    clearTimeout(this.segura);
    if (this.dedos.size === 1) {
      this.g = { x: e.clientX, y: e.clientY, t: e.timeStamp, zx: this.z.x, zy: this.z.y, mexeu: false };
      this.segura = setTimeout(() => { if (this.g && !this.g.mexeu && this.dedos.size === 1) { // toque longo: zoom livre
        this.g.usado = true; this.fecharBalao();
        if (this.z.s > (this.inicial || 1) + 0.05) { this.zerar(); this.pintar(); } else this.zoomEm(this.z.s * 2.4, this.g.x, this.g.y);
      } }, 480);
    } else if (this.dedos.size === 2) {
      this.fecharBalao(); this.dx = 0;
      const [a, b] = [...this.dedos.values()];
      this.g = { pinca: Math.hypot(a.x - b.x, a.y - b.y), s: this.z.s, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, usado: true, mexeu: true };
    }
  }
  move(e) {
    const d = this.dedos.get(e.pointerId); if (!d || !this.g) return;
    d.x = e.clientX; d.y = e.clientY; const g = this.g;
    if (g.pinca) {
      if (this.dedos.size < 2) return;
      const [a, b] = [...this.dedos.values()], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      this.zoomEm((g.s * Math.hypot(a.x - b.x, a.y - b.y)) / g.pinca, mx, my);
      this.z.x += mx - g.mx; this.z.y += my - g.my; g.mx = mx; g.my = my; this.pintar(); return;
    }
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (this.atual?.tela) this.atual.tela.style.transition = '';
    if (!g.mexeu && Math.hypot(dx, dy) > 10) { g.mexeu = true; clearTimeout(this.segura); if (!g.usado) this.fecharBalao(); }
    if (!g.mexeu || g.usado) return;
    if (this.z.s > 1.01 && !this.quadro) {
      const quer = g.zx + dx; this.z.x = quer; this.z.y = g.zy + dy;
      const passou = quer - lim(quer, -this.folga, this.folga); // puxou além da borda: vira a página
      this.dx = Math.abs(passou) > 24 && Math.abs(dx) > Math.abs(dy) * 1.5 ? passou * 0.6 : 0;
    } else this.dx = dx;
    this.pintar();
  }
  sobe(e, cancelou) {
    if (!this.dedos.delete(e.pointerId)) return;
    clearTimeout(this.segura); const g = this.g;
    if (g?.pinca) { if (!this.dedos.size) { this.g = null; if (this.z.s < 1.05) { this.zerar(); this.pintar(); } } return; }
    this.g = null; if (!g || g.usado) return;
    if (g.mexeu || cancelou) {
      const forte = Math.abs(this.dx) > 40 && e.timeStamp - g.t < 300;
      if (!cancelou && (forte || Math.abs(this.dx) > this.raiz.clientWidth * 0.25)) this.virar(-Math.sign(this.dx) * this.dir);
      else { this.dx = 0; this.pintar(true); }
      return;
    }
    this.toque(e.clientX, e.clientY);
  }
  async toque(x, y) {
    const vez = this.vez, p = this.atual, b = this.balao?.getBoundingClientRect(), tinha = Boolean(b);
    if (b && this.noDesenho(x - b.left, y - b.top)) return this.fecharBalao(); // tocou no balão ampliado
    if (tinha && this.seq?.p === p) { // tocou fora: no terço de onde a leitura vem, volta um balão; no resto, avança
      const R = this.raiz.getBoundingClientRect(), f = (x - R.left) / R.width; return this.seguinte(vez, (this.dir > 0 ? f : 1 - f) < 1 / 3 ? -1 : 1);
    }
    const r = p?.tela?.getBoundingClientRect(), u = r ? (x - r.left) / r.width : -1, v = r ? (y - r.top) / r.height : -1, naPagina = u >= 0 && v >= 0 && u <= 1 && v <= 1;
    if (this.ligado && naPagina) {
      const o = (p.lista && balaoNoPonto(p.lista, u * p.aw, v * p.ah)) || await this.balaoEm(p, u, v);
      if (vez !== this.vez || p !== this.atual || !p.tela) return;
      if (o) return this.abrirBalao(p, o);
    }
    if (tinha) return this.fecharBalao();
    if (!this.raiz.parentElement.classList.contains('imersivo')) return this.aoTocar(); // controles na tela: some com eles
    const R = this.raiz.getBoundingClientRect(), f = (x - R.left) / R.width, borda = this.quadros ? 0.13 : 0.2;
    if (!this.quadro) {
      if (this.z.s <= (this.inicial || 1) + 0.05 && (f < borda || f > 1 - borda)) return this.virar((f > 0.5 ? 1 : -1) * this.dir);
      if (y - R.top < R.height * 0.09) return this.aoTocar(); // topo da tela: sempre os controles
    }
    if (this.quadros && naPagina && await this.quadroEm(p, u, v, vez)) return;
    if (vez !== this.vez) return;
    if (this.quadro) this.sairQuadro(); else this.aoTocar();
  }

  // O balão tem cantos vazios em volta (ainda mais os emendados): só conta o desenho dele, com uma folga para o dedo
  noDesenho(x, y) {
    const { b, borda, escala } = this.formato, folga = 6;
    for (const [dx, dy] of [[0, 0], [folga, 0], [-folga, 0], [0, folga], [0, -folga]]) {
      const i = Math.floor((x + dx) / escala) - borda, j = Math.floor((y + dy) / escala) - borda;
      if (i >= 0 && j >= 0 && i < b.w && j < b.h && b.mascara[j * b.w + i]) return true;
    }
    return false;
  }
  abrirBalao(p, o) {
    this.fecharBalao(); this.mostrarBalao(p.tela, { width: p.aw, height: p.ah }, o, p.tela.getBoundingClientRect());
    this.seq = { p, o };
  }
  /** n: 1 próximo balão, -1 anterior. */
  async seguinte(vez, n) {
    const s = this.seq, p = s.p; await this.avisando(p.baloes, () => this.seq === s);
    if (vez !== this.vez || this.seq !== s || p !== this.atual || !p.tela) return;
    let k = p.lista.findIndex((b) => mesmoBalao(b, s.o));
    if (k < 0) { this.acrescentar(p, s.o); k = p.lista.indexOf(s.o); } // aberto pelo toque, mas fora da lista: entra nela
    if (p.lista[k + n]) { return this.irBalao(p, p.lista[k + n]); }
    this.fecharBalao(); // era o último: só tira o zoom
    const pag = this.i + n; if (!this.continua || pag < 0) return;
    if (pag >= this.livro.total) { this.aoFim?.(n); return; }
    this.soltarQuadro(); this.entrada = n; this.virar(n);
  }
  /** Vai para outro balão da leitura, levando a página junto quando ela está ampliada. */
  irBalao(p, b) {
    const t = p.tela, de = t.style.transform; this.largarCena(p, b);
    if (!this.quadro && this.z.s > 1.01) { // o balão no meio da tela, até onde a página alcança
      const m = this.medidas(t), s = this.z.s;
      this.z.x = (0.5 - (b.x + b.texto.x + b.texto.w / 2) / p.aw) * m.w * s; this.z.y = (0.5 - (b.y + b.texto.y + b.texto.h / 2) / p.ah) * m.h * s;
      clearTimeout(this.fimDesliza); t.style.transition = ''; this.pintar();
    }
    this.abrirBalao(p, b); // mede a página já no lugar novo; o deslize é só o desenho
    if (de !== t.style.transform && !reduz()) t.animate([{ transform: de }, { transform: t.style.transform }], { duration: 220, easing: 'cubic-bezier(.2,.8,.3,1)' });
  }
  // o balão é de outra cena: a que estava em destaque se fecha e a página volta, na hora (o balão é posicionado sobre ela)
  largarCena(p, b) {
    const q = this.quadro; if (!q) return;
    const x = (b.x + b.texto.x + b.texto.w / 2) / p.aw, y = (b.y + b.texto.y + b.texto.h / 2) / p.ah; if (x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h) return;
    const v = this.volta; this.soltarQuadro(); clearTimeout(this.fimDesliza); p.tela.style.transition = ''; if (v) this.z = v; this.pintar();
  }
  async avisando(promessa, vale) { // só avisa se demorar
    let avisou = false; const t = setTimeout(() => { if (vale()) { avisou = true; this.aoAviso?.('Procurando o próximo balão…'); } }, 350);
    try { return await promessa; } finally { clearTimeout(t); if (avisou) this.aoAviso?.(''); }
  }
  async entrar() { // leitura contínua: abre o primeiro balão da página nova (ou o último, se está voltando)
    const n = this.entrada, p = this.atual, vez = this.vez; this.entrada = 0; if (!n || !p) return;
    const vale = () => vez === this.vez && p === this.atual && !this.balao, espera = await this.avisando(p.baloes, vale), l = p.lista || espera;
    if (vale() && p.tela && l.length) this.irBalao(p, n > 0 ? l[0] : l.at(-1));
  }

  /* ---------- quadros e balões de cada página ---------- */
  esperar(p) { p.cenas = new Promise((ok) => { p.temCenas = ok; }); p.baloes = new Promise((ok) => { p.temBaloes = ok; }); }
  preparar(p) {
    [p.aw, p.ah] = medida(p.tela); p.chave = ++contador;
    if (p.lista) { p.lista = null; this.esperar(p); } // mudou uma opção de leitura
    p.falta = true; this.listar();
  }
  // uma página por vez, primeiro a que está na tela; quem saiu da memória nem começa
  async listar() {
    if (this.listando || !this.livro) return;
    const p = [this.i, this.i + 1, this.i - 1].map((i) => this.paginas.get(i)).find((q) => q?.tela && q.falta); if (!p) return;
    p.falta = false; this.listando = true;
    const { temCenas, temBaloes } = p, guarda = this.id ? `${this.id}:${p.i}` : null;
    try {
      const a = await analisarPagina(guarda, p.tela, (q) => temCenas(ordenarQuadros(q, this.dir < 0).map((o) => fracao(o, p))));
      if (p.morta) return;
      p.analise = a; let mudou = false; // balão que a pessoa pôs na ordem e a busca não achou sozinha
      for (const q of this.ordens?.[p.i] || []) if (p.tela && !a.baloes.some((b) => noBalao(b, q, p.aw, p.ah))) { const b = await this.balaoEm(p, ...q); if (b) { a.baloes.push(b); mudou = true; } }
      if (mudou && guarda) guardar(guarda, a);
      temBaloes(this.relistar(p));
    } catch (e) { console.error(e); p.analise = { quadros: [], baloes: [], w: p.aw, h: p.ah }; p.lista = []; temCenas([]); temBaloes(p.lista); }
    finally { this.listando = false; this.listar(); }
  }
  /** Põe na ordem de leitura o que já foi achado na página. */
  relistar(p) {
    const { quadros, baloes } = p.analise, de = this.dir < 0;
    return p.lista = comAjuste(ordenarBaloes(baloes, ordenarQuadros(quadros, de), de, p.aw), this.ordens?.[p.i] || [], p.aw, p.ah);
  }
  acrescentar(p, b) { p.analise.baloes.push(b); if (this.id) guardar(`${this.id}:${p.i}`, p.analise); this.relistar(p); }
  /** Põe um balão novo na lista, logo depois de quem vem antes dele na ordem automática. */
  encaixar(p, l, b) {
    const { quadros } = p.analise, de = this.dir < 0, auto = ordenarBaloes([...l, b], ordenarQuadros(quadros, de), de, p.aw), antes = auto[auto.indexOf(b) - 1], k = antes ? l.indexOf(antes) + 1 : 0;
    return [...l.slice(0, k), b, ...l.slice(k)];
  }
  /** Página inteira na tela, para ajustar a ordem. */
  mostrarInteira() { this.fecharBalao(); this.soltarQuadro(); this.z = { s: 1, x: 0, y: 0 }; this.dx = 0; this.pintar(); }
  balaoEm(p, u, v) { return balaoEm(p.chave, () => pixels(p.tela), u * p.aw, v * p.ah); }

  /* ---------- zoom no quadro (cena) ---------- */
  async quadroEm(p, u, v, vez) {
    const l = await Promise.race([p.cenas || [], new Promise((ok) => setTimeout(ok, 4000, []))]);
    if (vez !== this.vez || p !== this.atual || !p.tela) return true; // outra ação começou enquanto procurava
    const q = l.filter((o) => u >= o.x && u <= o.x + o.w && v >= o.y && v <= o.y + o.h).sort((a, b) => a.w * a.h - b.w * b.h)[0], at = this.quadro;
    if (!q) return false;
    if (at && Math.abs(at.x - q.x) + Math.abs(at.y - q.y) + Math.abs(at.w - q.w) + Math.abs(at.h - q.h) < 0.04) return false; // o mesmo: fecha
    const volta = at ? this.volta : { ...this.z };
    this.soltarQuadro(); this.volta = volta; this.deslizar(p.tela); this.focar(q); this.pintar(); return true;
  }
  /** Próxima cena (ou a anterior). No fim da página, segue para a primeira cena da página seguinte. */
  async irCena(n) {
    this.fecharBalao(); this.dx = 0; this.pintar(true); // a tela volta ao lugar na hora, sem esperar a busca
    const p = this.atual, q = this.quadro, vez = this.vez, espera = new Promise((ok) => setTimeout(ok, q?.h === 1 && q.w === 1 ? 60 : 1500, []));
    const l = await Promise.race([p?.cenas || [], espera]); // busca demorada não segura a leitura: segue para a próxima página
    if (vez !== this.vez || p !== this.atual || q !== this.quadro) return;
    let k = -1, m = 0.3; l.forEach((o, i) => { const c = comum(o, q); if (c > m) { m = c; k = i; } });
    if (k >= 0 && l[k + n]) { const v = this.volta; this.soltarQuadro(); this.volta = v; this.deslizar(p.tela); this.focar(l[k + n]); this.pintar(); return; }
    const pag = this.i + n;
    if (pag < 0 || pag >= this.livro.total) { this.aoFim?.(n); return; }
    this.cenas = n > 0 ? 'primeira' : 'ultima'; this.vai(pag);
  }
  async retomarCenas() { // página nova no modo de cenas: já entra na primeira (ou na última, se está voltando)
    const p = this.atual, qual = this.cenas; if (!qual || !p?.tela) return;
    this.cenas = null; const vez = this.vez;
    this.volta = { ...this.z }; this.focar({ x: 0, y: 0, w: 1, h: 1 }); this.pintar(); // página inteira enquanto procura
    const inteira = this.quadro, l = await p.cenas;
    if (vez !== this.vez || p !== this.atual || this.quadro !== inteira || !l.length) return; // sem cenas separadas: fica a página inteira
    const v = this.volta; this.soltarQuadro(); this.volta = v; this.deslizar(p.tela); this.focar(qual === 'primeira' ? l[0] : l.at(-1)); this.pintar();
  }
  /** Enquadra a cena inteira, centralizada; o resto da página fica preto. */
  focar(q) {
    const p = this.atual, t = p?.tela; if (!t) return;
    const m = this.medidas(t), s = Math.min((m.W * 0.98) / (q.w * m.w), (m.H * 0.96) / (q.h * m.h), 6);
    this.quadro = q; this.z = { s, x: (0.5 - q.x - q.w / 2) * m.w * s, y: (0.5 - q.y - q.h / 2) * m.h * s };
    const f = this.foco = document.createElement('div'); f.className = 'foco'; p.el.append(f);
    const larg = q.w * m.w * s; if (m.H > m.W && s < 1.35) this.aoLarga?.();
    this.emAlta(q, larg).then((c) => { if (c && this.foco === f) f.append(c); });
  }
  // Pedaço da página relido do arquivo original no tamanho em que vai aparecer. null: fica a imagem da tela
  async emAlta(q, larg) {
    if (this.qualidade === 'rapida' || !this.livro.recorte) return null;
    const dpr = Math.min(3, devicePixelRatio || 1), px = Math.round(Math.min(larg * dpr, 3000, 3000 * Math.max(1, larg / ((q.h / q.w) * larg * (this.atual.tela.height / this.atual.tela.width)))));
    try { const c = await this.livro.recorte(this.i, q, px); if (this.qualidade === 'nitida') realcar(c); return c; }
    catch (e) { console.warn('Sem recorte em alta:', e); return null; }
  }
  deslizar(t) { if (reduz()) return; t.style.transition = 'transform .22s cubic-bezier(.2,.8,.3,1)'; clearTimeout(this.fimDesliza); this.fimDesliza = setTimeout(() => { t.style.transition = ''; }, 240); }
  posicionarFoco(m) {
    if (!this.foco) return; const q = this.quadro, s = this.z.s, w = m.w * s, h = m.h * s;
    Object.assign(this.foco.style, { left: `${m.W / 2 + this.z.x - w / 2 + q.x * w}px`, top: `${m.H / 2 + this.z.y - h / 2 + q.y * h}px`, width: `${q.w * w}px`, height: `${q.h * h}px` });
  }
  soltarQuadro() { this.foco?.remove(); this.foco = this.quadro = null; }
  sairQuadro() { const v = this.volta, t = this.atual?.tela; this.soltarQuadro(); if (v) this.z = v; if (t) this.deslizar(t); this.pintar(); }

  /* ---------- zoom no balão ---------- */
  mostrarBalao(t, a, b, r) {
    const k = t.width / a.width, borda = Math.max(2, Math.round(a.width * 0.005)); // inclui o contorno preto
    const mw = b.w + borda * 2, mh = b.h + borda * 2;
    const m = document.createElement('canvas'); m.width = mw; m.height = mh;
    const mg = m.getContext('2d'), im = mg.createImageData(mw, mh);
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (b.mascara[y * b.w + x]) im.data[((y + borda) * mw + x + borda) * 4 + 3] = 255;
    const s = document.createElement('canvas'); s.width = mw; s.height = mh; s.getContext('2d').putImageData(im, 0, 0);
    for (let q = 0; q < 16; q++) mg.drawImage(s, Math.cos((q * Math.PI) / 8) * borda, Math.sin((q * Math.PI) / 8) * borda);

    const W = this.raiz.clientWidth, H = this.raiz.clientHeight, naTela = r.width / a.width; // px de tela por px de análise
    const lw = mw * naTela, lh = mh * naTela;
    // o que precisa caber na tela é o texto; a borda e o rabicho do balão podem passar um pouco
    const tw = b.texto.w * naTela, th = b.texto.h * naTela;
    const amplia = Math.max(0.5, Math.min((W * 0.92) / tw, (H * 0.86) / th, 3.4));
    const dpr = Math.min(3, devicePixelRatio || 1), c = document.createElement('canvas');
    c.className = 'balao'; c.width = Math.round(lw * amplia * dpr); c.height = Math.round(lh * amplia * dpr);
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
    const preencher = (fonte, sx, sy, sw, sh) => {
      g.globalCompositeOperation = 'copy'; g.drawImage(m, 0, 0, c.width, c.height); g.globalCompositeOperation = 'source-in';
      g.drawImage(fonte, sx, sy, sw, sh, 0, 0, c.width, c.height);
    };
    preencher(t, (b.x - borda) * k, (b.y - borda) * k, mw * k, mh * k);
    this.emAlta({ x: (b.x - borda) / a.width, y: (b.y - borda) / a.height, w: mw / a.width, h: mh / a.height }, lw * amplia)
      .then((f) => { if (f && this.balao === c) preencher(f, 0, 0, f.width, f.height); });

    const R = this.raiz.getBoundingClientRect();
    const fw = lw * amplia, fh = lh * amplia;
    // posição do canto: perto do original, inteiro na tela se couber; se não couber, com o texto centralizado
    const encaixe = (centro, tam, tela, ini, larg) => (tam + 16 <= tela ? lim(centro - tam / 2, 8, tela - tam - 8)
      : tela / 2 - ((ini + borda) * naTela + larg / 2) * amplia);
    const ox = r.left - R.left + (b.x - borda) * naTela, oy = r.top - R.top + (b.y - borda) * naTela;
    const px = encaixe(ox + lw / 2, fw, W, b.texto.x, tw), py = encaixe(oy + lh / 2, fh, H, b.texto.y, th);
    Object.assign(c.style, { width: `${fw}px`, height: `${fh}px`, left: `${px}px`, top: `${py}px`, transformOrigin: '0 0' });
    this.raiz.append(c); this.balao = c; this.formato = { b, borda, escala: naTela * amplia }; this.raiz.classList.add('com-balao');
    if (!reduz()) c.animate([{ transform: `translate(${ox - px}px,${oy - py}px) scale(${1 / amplia})` }, { transform: 'none' }], { duration: 170, easing: 'cubic-bezier(.2,.8,.3,1)' });
  }
  fecharBalao() { this.seq = null; if (!this.balao) return; this.balao.remove(); this.balao = null; this.raiz.classList.remove('com-balao'); }
}

// Realça as letras: aumenta a diferença entre cada ponto e a média da vizinhança
function realcar(c) {
  const g = c.getContext('2d'), w = c.width, h = c.height, im = g.getImageData(0, 0, w, h), d = im.data;
  const b = document.createElement('canvas'); b.width = w; b.height = h; const bg = b.getContext('2d', { willReadFrequently: true });
  const r = Math.max(1, Math.round(w / 500)), f = document.createElement('canvas'); f.width = Math.max(1, Math.round(w / (r * 2))); f.height = Math.max(1, Math.round(h / (r * 2)));
  const fg = f.getContext('2d'); fg.imageSmoothingQuality = bg.imageSmoothingQuality = 'high';
  fg.drawImage(c, 0, 0, f.width, f.height); bg.drawImage(f, 0, 0, w, h);
  const m = bg.getImageData(0, 0, w, h).data;
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) { const v = d[i + k] + (d[i + k] - m[i + k]) * 0.8; d[i + k] = (v - 128) * 1.08 + 128; }
  g.putImageData(im, 0, 0);
}
