// Tela de leitura: virar página, pinça, e o zoom no balão com um toque.
import { acharBalao } from './balao.js';

const LADO_ANALISE = 1100;
const reduz = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
const lim = (v, a, b) => Math.min(b, Math.max(a, v));

export class Leitura {
  constructor(raiz, { aoMudar, aoTocar }) {
    this.raiz = raiz; this.aoMudar = aoMudar; this.aoTocar = aoTocar;
    this.paginas = new Map(); this.dedos = new Map(); this.livro = null; this.ligado = true;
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
    addEventListener('resize', () => { if (this.livro) { this.fecharBalao(); this.zerar(); this.pintar(); } });
  }
  abrir(livro, pagina, direitaEsquerda) {
    this.fechar(); this.livro = livro; this.dir = direitaEsquerda ? -1 : 1;
    this.z = { s: 1, x: 0, y: 0 }; this.i = lim(pagina, 0, livro.total - 1); this.dx = 0;
    this.vai(this.i);
  }
  fechar() {
    this.fecharBalao(); this.dedos.clear(); clearTimeout(this.segura);
    for (const p of this.paginas.values()) this.soltar(p);
    this.paginas.clear(); this.livro?.fechar(); this.livro = null;
  }
  soltar(p) { p.morta = true; p.el.remove(); if (p.tela) p.tela.width = p.tela.height = 0; p.tela = p.analise = null; }

  vai(i) {
    this.i = lim(i, 0, this.livro.total - 1); this.dx = 0;
    for (const [k, p] of this.paginas) if (Math.abs(k - this.i) > 1) { this.soltar(p); this.paginas.delete(k); }
    this.carregar(this.i).then(() => { if (this.livro) { this.carregar(this.i + 1); this.carregar(this.i - 1); } });
    this.zerar(); this.pintar(); this.aoMudar(this.i);
  }
  async carregar(i) {
    if (!this.livro || i < 0 || i >= this.livro.total || this.paginas.has(i)) return;
    const livro = this.livro, p = { el: document.createElement('div'), tela: null };
    p.el.className = 'pag'; p.el.textContent = 'Abrindo página…';
    this.paginas.set(i, p); this.raiz.insertBefore(p.el, this.veu); this.pintar();
    try {
      const c = await livro.desenhar(i);
      if (p.morta) { c.width = 0; return; }
      p.tela = c; p.el.replaceChildren(c);
      if (i === this.i) this.zerar();
      this.pintar();
    } catch (e) { if (!p.morta) p.el.textContent = `Não consegui abrir a página ${i + 1}`; console.error(e); }
  }
  get atual() { return this.paginas.get(this.i); }
  medidas(t) { const W = this.raiz.clientWidth, H = this.raiz.clientHeight, k = Math.min(W / t.width, H / t.height); return { W, H, w: t.width * k, h: t.height * k }; }
  zerar() { // de lado, começa ocupando a largura; em pé, a página inteira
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
      p.el.style.transform = `translate3d(${(k - this.i) * this.dir * W + this.dx}px,0,0)`;
      if (!p.tela) continue;
      const m = this.medidas(p.tela), st = p.tela.style;
      st.width = `${m.w}px`; st.height = `${m.h}px`;
      if (k === this.i) {
        const mx = Math.max(0, (m.w * this.z.s - m.W) / 2), my = Math.max(0, (m.h * this.z.s - m.H) / 2);
        this.z.x = lim(this.z.x, -mx, mx); this.z.y = lim(this.z.y, -my, my); this.folga = mx;
        st.transform = `translate(${this.z.x}px,${this.z.y}px) scale(${this.z.s})`;
      } else st.transform = '';
    }
  }
  virar(n) { // n: +1 próxima, -1 anterior
    this.fecharBalao();
    const alvo = this.i + n;
    if (alvo < 0 || alvo >= this.livro.total || this.virando) { if (!this.virando) { this.dx = 0; this.pintar(true); } return; }
    if (reduz()) return this.vai(alvo);
    this.virando = true; this.dx = -n * this.dir * this.raiz.clientWidth; this.pintar(true);
    setTimeout(() => { this.virando = false; if (this.livro) this.vai(alvo); }, 230);
  }
  zoomEm(s, cx, cy) {
    const r = this.raiz.getBoundingClientRect(), x = cx - r.left - r.width / 2, y = cy - r.top - r.height / 2;
    s = lim(s, 1, 6); const k = s / this.z.s;
    this.z.x = x - (x - this.z.x) * k; this.z.y = y - (y - this.z.y) * k; this.z.s = s; this.pintar();
  }

  /* ---------- toques ---------- */
  desce(e) {
    if (!this.livro || this.virando || (e.pointerType === 'mouse' && e.button)) return;
    e.preventDefault(); try { this.raiz.setPointerCapture(e.pointerId); } catch { /* já solto */ }
    this.dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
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
    if (!g.mexeu && Math.hypot(dx, dy) > 10) { g.mexeu = true; clearTimeout(this.segura); if (!g.usado) this.fecharBalao(); }
    if (!g.mexeu || g.usado) return;
    if (this.z.s > 1.01) {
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
  toque(x, y) {
    const tinha = Boolean(this.balao);
    if (this.ligado && this.balaoEm(x, y)) return;
    if (tinha) return this.fecharBalao();
    const r = this.raiz.getBoundingClientRect(), f = (x - r.left) / r.width;
    if (this.z.s <= (this.inicial || 1) + 0.05 && (f < 0.2 || f > 0.8)) this.virar((f > 0.5 ? 1 : -1) * this.dir);
    else this.aoTocar();
  }

  /* ---------- zoom no balão ---------- */
  balaoEm(x, y) {
    if (this.balao) { // tocou no próprio balão ampliado: fecha
      const b = this.balao.getBoundingClientRect();
      if (x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) return false;
    }
    const p = this.atual, t = p?.tela; if (!t) return false;
    const r = t.getBoundingClientRect(), u = (x - r.left) / r.width, v = (y - r.top) / r.height;
    if (u < 0 || v < 0 || u > 1 || v > 1) return false;
    if (!p.analise) {
      const k = Math.min(1, LADO_ANALISE / Math.max(t.width, t.height));
      const c = document.createElement('canvas'); c.width = Math.round(t.width * k); c.height = Math.round(t.height * k);
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(t, 0, 0, c.width, c.height);
      p.analise = g.getImageData(0, 0, c.width, c.height);
    }
    const a = p.analise, b = acharBalao(a, u * a.width, v * a.height);
    if (!b) return false;
    this.fecharBalao(); this.mostrarBalao(t, a, b, r); return true;
  }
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
    const amplia = Math.max(1.15, Math.min((W * 0.9) / tw, (H * 0.8) / th, 3.4));
    const dpr = Math.min(3, devicePixelRatio || 1), c = document.createElement('canvas');
    c.className = 'balao'; c.width = Math.round(lw * amplia * dpr); c.height = Math.round(lh * amplia * dpr);
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
    g.drawImage(m, 0, 0, c.width, c.height); g.globalCompositeOperation = 'source-in';
    g.drawImage(t, (b.x - borda) * k, (b.y - borda) * k, mw * k, mh * k, 0, 0, c.width, c.height);

    const R = this.raiz.getBoundingClientRect();
    const fw = lw * amplia, fh = lh * amplia;
    // posição do canto: perto do original, inteiro na tela se couber; se não couber, com o texto centralizado
    const encaixe = (centro, tam, tela, ini, larg) => (tam + 16 <= tela ? lim(centro - tam / 2, 8, tela - tam - 8)
      : tela / 2 - ((ini + borda) * naTela + larg / 2) * amplia);
    const ox = r.left - R.left + (b.x - borda) * naTela, oy = r.top - R.top + (b.y - borda) * naTela;
    const px = encaixe(ox + lw / 2, fw, W, b.texto.x, tw), py = encaixe(oy + lh / 2, fh, H, b.texto.y, th);
    Object.assign(c.style, { width: `${fw}px`, height: `${fh}px`, left: `${px}px`, top: `${py}px`, transformOrigin: '0 0' });
    this.raiz.append(c); this.balao = c; this.raiz.classList.add('com-balao');
    if (!reduz()) c.animate([{ transform: `translate(${ox - px}px,${oy - py}px) scale(${1 / amplia})` }, { transform: 'none' }], { duration: 170, easing: 'cubic-bezier(.2,.8,.3,1)' });
  }
  fecharBalao() { if (!this.balao) return; this.balao.remove(); this.balao = null; this.raiz.classList.remove('com-balao'); }
}
