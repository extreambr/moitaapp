// Arrumar a estante: segurar uma capa seleciona; com o dedo ainda na tela, arrastar leva para uma pasta.
const ESPERA = 420, ABRE = 650; // ms segurando a capa; ms parado sobre uma pasta até ela mostrar as subpastas

/**
 * estante: onde ficam as capas ([data-id]) e os destinos ([data-destino]).
 * pastas(nomes): subpastas desse caminho ([]: as de fora) como [{ nomes, nome, destino, total, filhas }]. inicio(): o caminho aberto na tela.
 * soltar(ids, destino): destino é { pasta: id|null }, { caminho: [nomes] } ou { nova: destino de fora | null }.
 */
export function criarArrumacao({ estante, el, pastas, inicio, soltar, aoMudar, aoTocar }) {
  const sel = new Set(); let ativa = false, g = null, arrasto = null, engolir = false;

  const ids = () => [...new Set([...estante.querySelectorAll('.gibi[data-id]')].map((e) => e.dataset.id))];
  const pintar = () => {
    document.body.classList.toggle('selecionando', ativa);
    for (const e of estante.querySelectorAll('.gibi[data-id]')) { const s = ativa && sel.has(e.dataset.id); e.classList.toggle('sel', s); const b = e.querySelector('button'); if (ativa) b.setAttribute('aria-pressed', s); else b.removeAttribute('aria-pressed'); }
    aoMudar({ ativa, quantos: sel.size, todos: ativa && ids().length > 0 && ids().every((i) => sel.has(i)) });
  };
  const entrar = (id) => { ativa = true; if (id) sel.add(id); pintar(); };
  const sair = () => { if (!ativa) return; ativa = false; sel.clear(); pintar(); };
  const alternar = (id) => { if (!sel.delete(id)) sel.add(id); pintar(); };
  const todos = () => { const l = ids(), tem = l.every((i) => sel.has(i)); for (const i of l) if (tem) sel.delete(i); else sel.add(i); pintar(); };

  /* ---------- gesto ---------- */
  estante.addEventListener('contextmenu', (e) => { if (e.target.closest('.gibi[data-id]')) e.preventDefault(); }); // o toque longo é nosso
  estante.addEventListener('dragstart', (e) => e.preventDefault());
  estante.addEventListener('click', (e) => { if (engolir) { engolir = false; e.stopPropagation(); e.preventDefault(); } }, true); // soltar depois de segurar não é um toque
  estante.addEventListener('pointerdown', (e) => {
    engolir = false; if (g || !e.isPrimary || e.button || e.target.closest('.rotulo button')) return;
    const c = e.target.closest('.gibi[data-id]'); if (!c) return;
    g = { id: c.dataset.id, p: e.pointerId, x: e.clientX, y: e.clientY, segurou: false, capa: c.querySelector('.capa') };
    g.t = setTimeout(() => { if (!g) return; g.segurou = engolir = true; aoTocar?.(); entrar(g.id); }, ESPERA);
  });
  addEventListener('pointermove', (e) => {
    if (!g || e.pointerId !== g.p) return;
    const longe = Math.hypot(e.clientX - g.x, e.clientY - g.y) > 9;
    if (!g.segurou) { if (longe) largar(); return; } // está rolando a tela
    if (!arrasto && longe) comecar();
    if (arrasto) { arrasto.x = e.clientX; arrasto.y = e.clientY; seguir(); }
  });
  // segurando, a tela não pode rolar junto com o dedo
  estante.addEventListener('touchmove', (e) => { if (g?.segurou && e.cancelable) e.preventDefault(); }, { passive: false });
  const fim = (cancelou) => (e) => {
    if (!g || e.pointerId !== g.p) return;
    const a = arrasto, alvo = a?.alvo; largar(); if (!a) return;
    if (!cancelou && alvo) { const l = [...sel]; soltar(l, JSON.parse(alvo.dataset.destino)); }
  };
  addEventListener('pointerup', fim(false)); addEventListener('pointercancel', fim(true));
  function largar() {
    clearTimeout(g?.t); g = null; if (!arrasto) return;
    clearTimeout(arrasto.t); cancelAnimationFrame(arrasto.q); arrasto.alvo?.classList.remove('alvo'); arrasto.fantasma.remove(); arrasto.bandeja.remove(); arrasto = null; document.body.classList.remove('arrastando');
  }

  /* ---------- arrastar ---------- */
  function comecar() {
    const fantasma = el('div', { className: 'fantasma' }, sel.size > 1 ? el('b', { textContent: sel.size }) : null); fantasma.style.backgroundImage = g.capa.style.backgroundImage;
    arrasto = { fantasma, bandeja: el('div', { className: 'bandeja' }), alvo: null, trilha: inicio() };
    document.body.append(arrasto.bandeja, fantasma); document.body.classList.add('arrastando'); encher(); rolar();
  }
  const destino = (d) => ({ 'data-destino': JSON.stringify(d) });
  const peca = (cls, d, abre, ...f) => { const e = el('div', { className: `peca ${cls}` }, ...f); if (d) for (const [k, v] of Object.entries(destino(d))) e.setAttribute(k, v); if (abre !== undefined) e.dataset.abre = JSON.stringify(abre); return e; };
  function encher() {
    const { bandeja, trilha } = arrasto, atual = trilha.at(-1), l = pastas(atual?.nomes || []);
    bandeja.replaceChildren(
      el('p', { textContent: atual ? `Dentro de ${trilha.map((x) => x.nome).join(' / ')}` : 'Solte em uma pasta. Pare em cima dela para ver as subpastas.' }),
      el('div', { className: 'pecas' },
        ...(atual ? [peca('volta', null, 'volta', '‹ Voltar'), peca('aqui', atual.destino, undefined, `Soltar em ${atual.nome}`)] : []),
        ...(atual ? [peca('nova', { nova: atual.destino }, undefined, `+ Nova subpasta em ${atual.nome}`)] : []),
        ...l.map((x) => peca('', x.destino, x, el('span', { textContent: x.nome }), el('small', { textContent: x.filhas ? `${x.total} ›` : x.total }))),
        ...(atual ? [] : [peca('nova', { nova: null }, undefined, '+ Nova pasta'), peca('', { pasta: null }, undefined, 'Sem pasta')])));
  }
  function seguir() {
    const a = arrasto; a.fantasma.style.transform = `translate(${a.x - 34}px,${a.y - 132}px)`;
    // a bandeja acabou de mudar embaixo do dedo: até ele se mexer, vale a pasta que se abriu, não o que caiu ali
    if (a.parado && Math.hypot(a.x - a.parado[0], a.y - a.parado[1]) > 14) a.parado = null;
    const e = a.parado ? a.bandeja.querySelector('.aqui') : document.elementFromPoint(a.x, a.y), alvo = e?.closest('[data-destino]') || null, porta = e?.closest('.peca[data-abre]') || null;
    if (alvo !== a.alvo) { a.alvo?.classList.remove('alvo'); a.alvo = alvo; alvo?.classList.add('alvo'); }
    if (porta !== a.porta) {
      clearTimeout(a.t); a.porta = porta;
      if (porta) a.t = setTimeout(() => {
        if (arrasto !== a) return; const x = JSON.parse(porta.dataset.abre);
        if (x === 'volta') a.trilha.pop(); else a.trilha.push(x);
        a.alvo = a.porta = null; a.parado = [a.x, a.y]; encher(); seguir();
      }, porta.dataset.abre === '"volta"' ? 400 : ABRE);
    }
  }
  function rolar() { // perto das beiradas, rola a estante ou a bandeja
    const a = arrasto; if (!a) return; a.q = requestAnimationFrame(rolar); if (a.y === undefined) return;
    const b = a.bandeja.getBoundingClientRect(), v = (d) => Math.ceil((60 - d) / 6);
    if (a.y >= b.top) { const d = a.y - b.top, f = b.bottom - a.y; if (d < 40) a.bandeja.scrollTop -= v(d); else if (f < 50) a.bandeja.scrollTop += v(f); else return; }
    else if (a.y < 60) scrollBy(0, -v(a.y)); else if (b.top - a.y < 60) scrollBy(0, v(b.top - a.y)); else return;
    seguir();
  }
  return { sair, alternar, todos, pintar, get ativa() { return ativa; }, get ids() { return [...sel]; }, get ocupada() { return Boolean(g?.segurou); } };
}
