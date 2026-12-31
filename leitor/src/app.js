import * as B from './banco.js';
import { abrirLivro, preparar, miniatura, primeiraPagina } from './arquivo.js';
import { Leitura } from './leitura.js';
import { casar, casarTodos } from './casar.js';
import { analisarPagina } from './analise.js';
import { criarArrumacao } from './arrumar.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...f) => { const e = Object.assign(document.createElement(tag), props); e.append(...f.filter((x) => x != null)); return e; };
const uid = () => crypto.randomUUID?.() ?? [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
const porNome = new Intl.Collator('pt', { numeric: true, sensitivity: 'base' });
const chave = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const noApp = Boolean(window.AppAndroid);

let livros = [], prateleiras = [], catalogo = { prateleiras: [] }, erroRede = '';
let conf = { interna: true, externa: true, balao: true, quadro: true, qualidade: 'alta', direitaEsquerda: false, continua: false };
const capas = new Map(); // id -> objectURL

/* ---------- utilidades ---------- */
let tT;
function toast(t, fixo) { $('toast').textContent = t; clearTimeout(tT); if (!fixo) tT = setTimeout(() => { $('toast').textContent = ''; }, 4000); }
const tentar = async (f) => { try { return await f(); } catch (e) { console.error(e); toast(e.message || 'Algo deu errado'); } };
const salvarConf = () => B.gravarConfig('ajustes', conf);
const servidor = () => (noApp ? window.GIBITECA?.servidor || '' : new URL('..', document.baseURI).href).replace(/\/+$/, ''); // fonte única, definida em config.js
function limparTitulo(nome) {
  let t = nome.replace(/\.(cbr|cbz|pdf|rar|zip)$/i, '').replace(/\[[^\]]*\]|\{[^}]*\}/g, ' ').replace(/(^|[\s_(-])@\w+/g, '$1').replace(/_/g, ' ');
  if (!/\s/.test(t.trim())) t = t.replace(/[.+]/g, ' ');
  return t.replace(/\s+/g, ' ').replace(/^[\s\-–.]+|[\s\-–.]+$/g, '') || nome;
}
const externos = () => catalogo.prateleiras.flatMap((p) => p.itens);
const baixado = (x) => livros.find((l) => l.externoId === x.id);
function urlCapa(o) {
  if (o.capaUrl) return o.capaUrl; // iPad: a capa fica em arquivo, fora da memória
  if (o.link) return o.capa ? new URL(o.capa, window.GIBITECA?.demo ? document.baseURI : `${servidor()}/`).href : '';
  if (!o.capaBlob) return '';
  if (!capas.has(o.id)) capas.set(o.id, URL.createObjectURL(o.capaBlob));
  return capas.get(o.id);
}
function capaDe(o) {
  const c = el('span', { className: 'capa' }), u = urlCapa(o);
  if (u) { const im = new Image(); im.onload = () => { c.style.backgroundImage = `url("${CSS.escape ? u.replace(/["\\\n]/g, encodeURIComponent) : u}")`; }; im.onerror = () => c.prepend(o.titulo); im.src = u; }
  else c.append(o.titulo);
  return c;
}

/* ---------- biblioteca externa (espelho do site) ---------- */
async function sincronizar() {
  const s = servidor(); erroRede = '';
  if (window.GIBITECA?.demo) { catalogo = window.GIBITECA.demo; return; }
  try {
    const r = await fetch(`${s}/api/catalogo`, { signal: AbortSignal.timeout?.(12000) });
    if (!r.ok) throw new Error();
    const d = await r.json(); if (!Array.isArray(d.prateleiras)) throw new Error();
    d.prateleiras.forEach((p) => p.itens = p.itens.filter((i) => /^https:\/\/t\.me\//.test(i.link)));
    catalogo = d; await B.gravarConfig('catalogo', d); await ligarBaixados(); casarPasta();
  } catch { erroRede = catalogo.prateleiras.length ? 'antigo' : 'falhou'; }
}

// quadrinho que já está na estante e só agora entrou no site: liga os dois, para não aparecer duas vezes
async function ligarBaixados() {
  const livres = externos().filter((x) => !baixado(x));
  for (const l of livros) if (!l.externoId) { const x = casar({ name: l.arquivo, size: l.tamanho }, livres.filter((i) => !baixado(i))); if (x) { l.externoId = x.id; await B.gravar('livros', l); } }
}

/* ---------- arquivos que já estão na pasta do Telegram (só no APK) ---------- */
let naPasta = null, jaBaixados = new Map(); // null: pasta ainda não autorizada
const lePasta = Boolean(window.AppAndroid?.listarPasta);
function casarPasta() { jaBaixados = casarTodos(naPasta || [], externos()); }
const relerPasta = () => { if (lePasta) window.AppAndroid.listarPasta(); };
window.pastaLida = (l) => {
  const antes = JSON.stringify([naPasta === null, [...jaBaixados.keys()]]);
  const tinha = naPasta !== null; naPasta = l; casarPasta();
  if (folha.open && excluindo && tinha !== (l !== null)) telaExcluir(excluindo);
  if (antes === JSON.stringify([naPasta === null, [...jaBaixados.keys()]]) || lendo) return;
  desenhar(); if (folha.open && fichaAtual) fichaExterna(fichaAtual); // baixou e voltou: a janela já oferece "Ler agora"
};

/* ---------- estante ---------- */
// Árvore de pastas: { nome, chave, descricao, itens, filhas }. Nas duas bibliotecas, pastas de mesmo nome viram uma só.
const SEM_PASTA = 'Sem pasta';
const ajustes = () => conf;
// Todas as pastas em que dá para guardar, as minhas e as do site, seja qual for o filtro: [nó, nível]
const achatar = (n, nivel = 0) => n.filhas.filter((f) => !f.soltos).flatMap((f) => [[f, nivel], ...achatar(f, nivel + 1)]);
const todasAsPastas = () => achatar(montarArvore({ interna: true, externa: true }));
const destinoDe = (n) => (n.soltos ? { pasta: null } : n.minha ? { pasta: n.minha } : { caminho: n.nomes });
const mesmaPasta = (a, b) => JSON.stringify(a.map(chave)) === JSON.stringify(b.map(chave));
const pastaDe = (nomes) => todasAsPastas().find(([n]) => mesmaPasta(n.nomes, nomes))?.[0] || null;
/** Pasta aberta na tela, ou null na estante. */
const pastaAberta = () => (caminho.length ? todasAsPastas().find(([n]) => n.nomes.length === caminho.length && n.nomes.every((x, i) => chave(x) === caminho[i]))?.[0] || null : null);
// pasta do site ganha uma igual no aparelho, para poder guardar coisas dentro
const idDoDestino = async (d) => (d?.caminho ? (await garantirCaminho(d.caminho)).id : d?.pasta ?? null);
const filhasDe = (paiId) => prateleiras.filter((p) => (p.paiId && prateleiras.some((x) => x.id === p.paiId) ? p.paiId : null) === paiId);
const caminhoDe = (id) => { const l = []; for (let p = prateleiras.find((x) => x.id === id); p; p = prateleiras.find((x) => x.id === p.paiId)) l.unshift(p.nome); return l; };
function montarArvore(conf = ajustes()) {
  const raiz = { itens: [], filhas: [] }, usados = new Set();
  const no = (pai, nome) => { const k = chave(nome); let n = pai.filhas.find((f) => f.chave === k); if (!n) pai.filhas.push(n = { nome, nomes: [...(pai.nomes || []), nome], chave: k, descricao: '', itens: [], filhas: [] }); return n; };
  const porTitulo = (l) => l.sort((a, b) => porNome.compare(a.titulo, b.titulo));
  if (conf.interna) (function ver(paiId, pai) {
    for (const p of filhasDe(paiId)) {
      const l = porTitulo(livros.filter((x) => x.prateleiraId === p.id)), n = no(pai, p.nome); n.minha = p.id;
      l.forEach((x) => usados.add(x.id)); n.itens.push(...l); ver(p.id, n);
    }
  })(null, raiz);
  const doSite = [];
  for (const p of catalogo.prateleiras) { // só "No aparelho": as mesmas pastas do site, com o que já foi baixado
    const it = [];
    for (const x of p.itens) { const b = baixado(x); if (b && conf.interna && usados.has(b.id)) continue; if (b) usados.add(b.id); if (b || conf.externa) it.push(b || x); }
    doSite.push([p, it]);
  }
  const soltos = conf.interna ? porTitulo(livros.filter((l) => !usados.has(l.id))) : [];
  if (soltos.length) { const n = no(raiz, SEM_PASTA); n.soltos = true; n.itens.push(...soltos); }
  for (const [p, it] of doSite) { let n = raiz; for (const nome of p.caminho || [p.nome]) n = no(n, nome); n.itens.push(...it); n.descricao ||= p.descricao || ''; }
  const podar = (n) => { n.filhas = n.filhas.filter(podar); return n.itens.length || n.filhas.length || n.minha; }; // pasta criada aqui aparece mesmo vazia
  podar(raiz); return raiz;
}
const todosDe = (n) => [...(n.itens || []), ...n.filhas.flatMap(todosDe)];
let caminho = []; // pasta aberta: lista de chaves, da de fora para a de dentro
const abrirPasta = (c) => { for (let i = caminho.length; i < c.length; i++) marcarVolta(); caminho = c; // um "voltar" por nível
  desenhar(); scrollTo(0, 0); };
const comDestino = (e, n) => { e.dataset.destino = JSON.stringify(destinoDe(n)); return e; };
function cartaoPasta(n, c) {
  const l = todosDe(n), o = l.find((x) => urlCapa(x)) || l[0] || { titulo: '' };
  const d = el('div', { className: 'gibi pasta' }, el('button', { ariaLabel: `Abrir a pasta ${n.nome}`, onclick: () => abrirPasta(c) }, capaDe(o), el('b', { textContent: n.nome })),
    el('span', { className: 'tabua', style: 'display:block;margin:0 -7px' }), el('div', { className: 'rotulo' }, el('span', { textContent: l.length ? `Pasta com ${l.length} ${l.length === 1 ? 'quadrinho' : 'quadrinhos'}` : 'Pasta vazia' })));
  return comDestino(d, n);
}
const textoDescricao = (t) => (t ? el('p', { className: 'descricao', textContent: t }) : null);

function desenhar() {
  if (arrumar.ocupada) { setTimeout(desenhar, 400); return; } // não troca as capas embaixo do dedo
  $('fInterna').setAttribute('aria-pressed', conf.interna); $('fExterna').setAttribute('aria-pressed', conf.externa);
  $('organizar').hidden = !conf.interna;
  const av = $('avisoRede'); av.hidden = !conf.externa || !erroRede;
  if (!av.hidden) {
    const b = (t, f) => el('button', { textContent: t, onclick: f });
    av.replaceChildren(erroRede === 'antigo' ? 'Sem conexão com o site: mostrando a última versão salva. ' : 'Não consegui buscar a biblioteca externa agora. ', b('Tentar de novo', atualizar));
  }
  const raiz = montarArvore(), busca = $('busca').value.trim(), filhos = [];
  const trilha = []; let n = raiz;
  for (const k of caminho) { n = n.filhas.find((f) => f.chave === k); if (!n) break; trilha.push(n); }
  caminho = trilha.map((x) => x.chave);
  if (busca) desenharBusca(raiz, chave(busca), filhos);
  else if (trilha.length) desenharPasta(trilha, filhos);
  else desenharInicio(raiz, filhos);
  if (!filhos.length) filhos.push(el('div', { className: 'vazio' },
    el('h2', { textContent: busca ? 'Nada com esse nome' : conf.interna ? 'Sua estante está vazia' : 'Nada por aqui ainda' }),
    el('p', { textContent: busca ? 'Confira a escrita ou ligue a outra biblioteca nos filtros acima.' : conf.interna ? 'Toque em "Abrir arquivo" e escolha um PDF, CBR ou CBZ do aparelho.' : 'Quando o administrador publicar quadrinhos no site, eles aparecem aqui.' })));
  $('estante').replaceChildren(...filhos); if (arrumar.ativa) arrumar.pintar();
}
function desenharInicio(raiz, filhos) {
  const [ultimo, ...outros] = livros.filter((l) => l.lidoEm && !l.lido && l.pagina < l.total - 1).sort((a, b) => b.lidoEm - a.lidoEm);
  if (ultimo && conf.interna) filhos.push(el('button', { id: 'continuar', onclick: () => ler(ultimo) }, capaDe(ultimo),
    el('div', {}, el('h2', { textContent: ultimo.titulo }), el('p', { textContent: `Continuar da página ${ultimo.pagina + 1} de ${ultimo.total}` }), trilho(ultimo))));
  const fila = (nome, l) => { if (l.length && conf.interna) filhos.push(el('section', {}, el('div', { className: 'cab' }, el('h2', { textContent: nome }, el('small', { textContent: l.length }))), el('div', { className: 'fila' }, ...l.map(gibi)))); };
  fila('Continuar lendo', outros.slice(0, 12));
  fila('Favoritos', livros.filter((l) => l.favorito).sort((a, b) => porNome.compare(a.titulo, b.titulo)));
  for (const p of raiz.filhas) {
    const total = todosDe(p).length, abre = p.minha || p.filhas.length || p.descricao || total > 6;
    filhos.push(comDestino(el('section', {}, el('div', { className: 'cab' }, el('h2', { textContent: p.nome }, el('small', { textContent: total })), abre ? el('button', { textContent: 'Ver tudo', ariaLabel: `Ver tudo de ${p.nome}`, onclick: () => abrirPasta([p.chave]) }) : null),
      total || p.filhas.length ? el('div', { className: 'fila' }, ...p.filhas.map((f) => cartaoPasta(f, [p.chave, f.chave])), ...p.itens.map(gibi)) : el('p', { className: 'pastaVazia', textContent: 'Pasta vazia. Segure uma capa e arraste para cá.' })), p));
  }
}
function desenharPasta(trilha, filhos) {
  const n = trilha.at(-1), subir = trilha.at(-2);
  filhos.push(el('div', { className: 'cabPasta' },
    el('button', { onclick: () => history.back(), innerHTML: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>' }, subir ? subir.nome : 'Estante'),
    el('h2', { textContent: n.nome }), textoDescricao(n.descricao), n.soltos ? null : el('div', { className: 'acoesPasta' }, el('button', { className: 'editarPasta', textContent: 'Nova subpasta', onclick: () => pedirNome(destinoDe(n)) }),
      n.minha ? el('button', { className: 'editarPasta', textContent: 'Editar pasta', onclick: () => fichaPasta(prateleiras.find((p) => p.id === n.minha)) }) : null)));
  if (n.filhas.length) filhos.push(el('div', { className: 'grade' }, ...n.filhas.map((f) => cartaoPasta(f, [...caminho, f.chave]))));
  if (n.itens.length) filhos.push(el('div', { className: 'grade' }, ...n.itens.map(gibi)));
  if (!n.itens.length && !n.filhas.length) filhos.push(el('p', { className: 'pastaVazia', textContent: 'Pasta vazia. Na estante, segure uma capa e arraste para esta pasta.' }));
}
function desenharBusca(raiz, q, filhos) { // acha pelo título e também pelo nome da pasta
  const ver = (n, nomes, dentro) => {
    const bate = dentro || (nomes.length && chave(nomes.at(-1)).includes(q)), it = (n.itens || []).filter((o) => bate || chave(o.titulo).includes(q));
    if (it.length) filhos.push(el('section', {}, el('div', { className: 'cab' }, el('h2', { textContent: nomes.join(' / ') }, el('small', { textContent: it.length }))), el('div', { className: 'grade' }, ...it.map(gibi))));
    n.filhas.forEach((f) => ver(f, [...nomes, f.nome], bate));
  };
  ver(raiz, [], false);
}
const trilho = (l) => el('span', { className: 'trilho' }, el('i', { style: `width:${Math.round(((l.pagina + 1) / l.total) * 100)}%` }));
const ESTRELA = '<svg viewBox="0 0 24 24"><path d="m12 3.5 2.6 5.5 6 .8-4.4 4.2 1.1 6-5.3-2.9L6.7 20l1.1-6L3.4 9.8l6-.8z"/></svg>';
function gibi(o) {
  const c = capaDe(o);
  if (o.link) c.append(el('span', { className: 'selo', textContent: jaBaixados.has(o.id) ? 'Já baixado' : 'Telegram' })); else if (o.lido) c.append(el('span', { className: 'selo lido', textContent: 'Lido' })); else if (o.lidoEm) c.append(trilho(o));
  if (o.favorito) c.append(el('span', { className: 'estrela', innerHTML: ESTRELA }));
  if (!o.link) c.append(el('span', { className: 'marca' }));
  const d = el('div', { className: 'gibi' },
    el('button', { ariaLabel: `${o.link ? 'Ver' : 'Ler'} ${o.titulo}`, onclick: () => (arrumar.ativa ? !o.link && arrumar.alternar(o.id) : o.link ? fichaExterna(o) : ler(o)) }, c),
    el('span', { className: 'tabua', style: 'display:block;margin:0 -7px' }),
    el('div', { className: 'rotulo' }, el('span', { textContent: o.titulo }),
      o.link ? null : el('button', { ariaLabel: `Opções de ${o.titulo}`, onclick: () => fichaInterna(o), innerHTML: '<svg viewBox="0 0 24 24"><path d="M12 5.5v.01M12 12v.01M12 18.5v.01"/></svg>' })));
  if (!o.link) d.dataset.id = o.id; return d;
}

/* ---------- folhas (painéis de baixo) ---------- */
const folha = $('folha');
function abrirFolha(...f) { excluindo = null; $('conteudo').replaceChildren(...f.filter(Boolean)); if (!folha.open) { folha.showModal(); $('conteudo').focus(); marcarVolta(); } // foco no painel, não no primeiro campo: senão o teclado abre sozinho
  folha.scrollTop = 0; }
let tocouFora = false; // o toque que abriu o painel não pode fechá-lo: só vale se começou fora dele
folha.addEventListener('pointerdown', (e) => { tocouFora = e.target === folha; });
folha.addEventListener('click', (e) => { if (e.target === folha && tocouFora) folha.close(); tocouFora = false; });
const bt = (t, cls, f) => el('button', { type: 'button', textContent: t, className: cls, onclick: () => tentar(f) });
const tam = (b) => (b ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : '');

let fichaAtual = null;
function fichaExterna(x) {
  fichaAtual = x;
  const a = el('a', { className: 'cheio', href: x.link, target: '_blank', rel: 'noopener', textContent: 'Baixar no Telegram' });
  const lado = el('div', { className: 'ladoCapa' }, capaDe(x));
  souAdmin().then((sim) => { // só o administrador vê a troca de capa
    if (!sim || !lado.isConnected) return;
    const i = el('input', { type: 'file', accept: 'image/*,.pdf,.cbr,.cbz', ariaLabel: `Trocar a capa de ${x.titulo}` });
    i.onchange = () => { const f = i.files[0]; if (f) tentar(() => trocarCapa(x, f)); };
    lado.classList.add('troca-capa'); lado.append(el('span', { textContent: 'Arraste a capa aqui ou toque para escolher' }), i);
  });
  abrirFolha(el('div', { className: 'ficha' }, lado, el('div', {}, el('h2', { textContent: x.titulo }), el('p', { className: 'nota', textContent: [x.arquivo?.split('.').pop().toUpperCase(), tam(x.tamanho)].filter(Boolean).join(', ') }))),
    textoDescricao(x.descricao),
    ...(jaBaixados.has(x.id) ? [
      el('p', { className: 'aviso', textContent: 'Você já baixou este arquivo. Não precisa baixar de novo.' }),
      el('div', { className: 'pe' }, bt('Ler agora', 'cheio', () => { const id = jaBaixados.get(x.id).id; folha.close(); window.AppAndroid.abrirDaPasta(id); }))] : [
      el('ol', { className: 'passos' },
        el('li', { textContent: noApp ? 'Baixe o arquivo no Telegram, toque nos três pontos dele e em "Salvar em Downloads".' : 'Baixe o arquivo no Telegram.' }),
        el('li', { textContent: naPasta ? 'Volte aqui: o app reconhece o arquivo sozinho.' : noApp ? 'Volte aqui e toque em "Já baixei": abre direto na pasta do Telegram.' : 'Volte aqui e toque em "Já baixei", ou arraste o arquivo para esta janela.' }),
        el('li', { textContent: 'Ele entra na sua estante com esta capa e este título.' })),
      el('div', { className: 'pe' }, a, bt('Já baixei', 'contorno', () => { ligando = x; $('arquivo').click(); })),
      lePasta && !naPasta ? el('div', { className: 'pe' }, bt('Reconhecer o que já baixei', 'contorno', () => window.AppAndroid.definirPasta('outra'))) : null,
      lePasta && !naPasta ? el('p', { className: 'nota', textContent: 'Uma vez só: na tela que abrir, toque em "Usar esta pasta" na pasta Telegram. O app só mexe nela se você pedir para excluir um arquivo.' }) : null]));
}
let ligando = null;

/* ---------- preparar para leitura: acha os balões de todas as páginas antes de ler ---------- */
let filaPreparo = [], preparando = null; // { l, feito, parar }
const textoPreparo = (l) => (preparando?.l === l ? `Preparando… ${preparando.feito} de ${l.total} páginas` : filaPreparo.includes(l) ? 'Na fila para preparar' : l.preparado ? 'Pronto: os balões deste quadrinho já foram achados.' : 'Acha os balões de todas as páginas antes, para a leitura não esperar.');
function blocoPreparo(l) {
  const caixa = el('div', { className: 'preparo' }), nota = el('p', { className: 'nota' });
  const pinta = () => {
    const ativo = preparando?.l === l || filaPreparo.includes(l); nota.textContent = textoPreparo(l);
    caixa.replaceChildren(...(l.preparado && !ativo ? [] : [el('div', { className: 'pe' }, bt(ativo ? 'Parar de preparar' : 'Preparar para leitura', 'contorno', () => {
      if (!ativo) { filaPreparo.push(l); preparar1(); } else if (preparando?.l === l) preparando.parar = true; else filaPreparo = filaPreparo.filter((x) => x !== l);
      avisarPreparo();
    }))]), nota);
  };
  caixa.pinta = pinta; pinta(); return caixa;
}
const avisarPreparo = () => document.querySelectorAll('.preparo').forEach((c) => c.pinta());
async function preparar1() {
  if (preparando) return; const l = filaPreparo.shift(); if (!l) return;
  const p = preparando = { l, feito: 0, parar: false }; let livro;
  const parou = () => p.parar || !livros.includes(l), folga = async () => { while ((lendo || window.gibLendo) && !parou()) await new Promise((r) => setTimeout(r, 700)); }; // lendo: a página da tela tem prioridade
  try {
    livro = await abrirLivro(await B.lerArquivo(l.id), l.formato); window.AppAndroid?.manterAcesa?.(true);
    for (let i = 0; i < livro.total && !parou(); i++) {
      await folga(); if (parou()) break;
      if (livro.analisar) await livro.analisar(l.id, i); // iPad: em código nativo
      else if (!(await B.lerAnalise(`${l.id}:${i}`))) { const c = await livro.desenhar(i); await analisarPagina(`${l.id}:${i}`, c); c.width = c.height = 0; }
      p.feito = i + 1; avisarPreparo();
    }
    if (!parou()) { l.preparado = true; await B.gravar('livros', l); if (!lendo) toast(`${l.titulo} está pronto para ler`); }
  } catch (e) { console.error(e); toast(`Não consegui preparar ${l.titulo}`); }
  finally { livro?.fechar(); preparando = null; window.AppAndroid?.manterAcesa?.(false); avisarPreparo(); preparar1(); }
}
const caixinha = (t, v, f) => { const i = el('input', { type: 'checkbox', checked: Boolean(v) }); i.onchange = () => tentar(() => f(i.checked)); return el('label', { className: 'troca' }, i, t); };

const pastaDoSite = (l) => { const p = l.externoId && catalogo.prateleiras.find((x) => x.itens.some((i) => i.id === l.externoId)); return p ? p.caminho || [p.nome] : null; };
function fichaInterna(l) {
  const marca = (t, ler1, por) => caixinha(t, ler1(), async (v) => { por(v); await B.gravar('livros', l); desenhar(); });
  const nome = el('input', { type: 'text', value: l.titulo, maxLength: 200 });
  const desc = el('textarea', { value: l.descricao || '', rows: 4, maxLength: 4000 });
  const sel = el('select', {}, el('option', { value: '', textContent: pastaDoSite(l) ? `Do site: ${pastaDoSite(l).join(' / ')}` : SEM_PASTA }), ...opcoesDePasta(), el('option', { value: '+', textContent: 'Nova pasta…' }));
  sel.value = l.prateleiraId ? JSON.stringify({ pasta: l.prateleiraId }) : '';
  const nova = el('input', { type: 'text', placeholder: 'Nome da nova pasta', ariaLabel: 'Nome da nova pasta', hidden: true, maxLength: 80 });
  sel.onchange = () => { nova.hidden = sel.value !== '+'; if (!nova.hidden) nova.focus(); };
  abrirFolha(el('h2', { textContent: 'Editar quadrinho' }), el('label', {}, 'Título', nome), el('label', {}, 'Descrição', desc), el('label', {}, 'Pasta', sel, nova),
    el('p', { className: 'nota', textContent: `${l.total} ${l.total === 1 ? 'página' : 'páginas'}, ${tam(l.tamanho)}` }),
    marca('Favorito', () => l.favorito, (v) => { l.favorito = v; }), marca('Já li', () => l.lido, (v) => { l.lido = v; }), blocoPreparo(l),
    window.AppAndroid?.procurarAparelhos ? el('div', { className: 'pe' }, bt('Procurar outro dispositivo', 'contorno', () => telaEnviar(l))) : null,
    el('div', { className: 'pe' }, bt('Excluir', 'contorno perigo', () => telaExcluir(l)), bt('Salvar', 'cheio', async () => {
      let p = sel.value;
      if (p === '+') { p = nova.value.trim() ? (await criarPrateleira(nova.value.trim())).id : l.prateleiraId; } else p = p ? await idDoDestino(JSON.parse(p)) : null;
      l.titulo = nome.value.trim() || l.titulo; l.descricao = desc.value.trim(); l.prateleiraId = p || null;
      await B.gravar('livros', l); folha.close(); desenhar();
    })));
}
/* ---------- enviar para outro Gibimania por perto (Android ou iPad) ---------- */
let envio = null; // { livro, estado: elemento do texto, ocupado }
function telaEnviar(l) {
  const estado = el('p', { className: 'aviso', textContent: 'Procurando dispositivos…' }), lista = el('div', {});
  envio = { l, estado, lista, ocupado: false };
  abrirFolha(el('h2', { textContent: 'Enviar para outro dispositivo' }), el('p', { textContent: `"${l.titulo}"` }), estado, lista,
    el('p', { className: 'nota', textContent: 'No outro aparelho, deixe o Gibimania aberto e no mesmo Wi-Fi. Se for Android, ligue lá, em Ajustes, "Receber quadrinhos de outros dispositivos". No iPad, basta estar aberto.' }),
    el('div', { className: 'pe' }, bt('Procurar de novo', 'contorno', () => telaEnviar(l)), bt('Fechar', 'cheio', () => folha.close())));
  window.AppAndroid.procurarAparelhos();
}
window.aparelhosAchados = (achados) => {
  if (!envio || envio.ocupado || !envio.lista.isConnected) return;
  envio.estado.textContent = achados.length ? 'Toque no dispositivo para enviar.' : 'Nenhum dispositivo encontrado.';
  envio.lista.replaceChildren(...achados.map((a) => el('div', { className: 'pe' }, bt(a.nome, 'cheio', () => enviarPara(a)))));
};
const emBase64 = (b) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(b); });
async function enviarPara(a) {
  const e = envio; if (!e || e.ocupado) return;
  e.ocupado = true; e.lista.replaceChildren(); e.estado.textContent = 'Preparando o arquivo…';
  try {
    if (window.AppAndroid.enviarDireto) { window.AppAndroid.enviarDireto(a.id, a.ip, a.porta, e.l.arquivo, e.l.tamanho); return; } // iPad: o arquivo já está do lado nativo
    const arq = await B.lerArquivo(e.l.id);
    window.AppAndroid.comecarArquivo();
    for (let i = 0; i < arq.size; i += 524288) {
      if (!window.AppAndroid.pedacoDoArquivo(await emBase64(arq.slice(i, i + 524288)))) throw new Error('Falta espaço para preparar o envio');
    }
    window.AppAndroid.enviarArquivo(a.id, a.ip, a.porta, e.l.arquivo);
  } catch (x) { e.ocupado = false; throw x; }
}
window.envioAviso = (t) => { if (envio?.estado.isConnected) envio.estado.textContent = t; else toast(t, true); };
window.envioFim = (ok, t) => { if (envio) { envio.ocupado = false; if (envio.estado.isConnected) envio.estado.textContent = t; } toast(t); };

/* ---------- receber de outro Gibimania ---------- */
const chegadas = []; let guardando = false;
window.recebendo = (nome, pc) => { if (lendo) return; if (pc < 0) toast(`${nome}: o envio parou no meio`); else toast(`Recebendo ${nome}… ${pc}%`, pc < 100); };
window.chegouQuadrinho = (nome, id, url = `/recebido/${id}`) => { chegadas.push([nome, id, url]); if (lendo) toast('Chegou um quadrinho. Ele entra na estante quando você fechar a leitura.'); guardarChegadas(); };
async function guardarChegadas() {
  if (guardando || lendo || window.gibLendo || importando) return; guardando = true; const novos = [];
  while (chegadas.length && !lendo) {
    const [nome, id, url] = chegadas.shift();
    try { const r = await fetch(url); if (!r.ok) throw new Error('Não consegui abrir o arquivo recebido'); novos.push(await importarUm(new File([await r.blob()], nome))); }
    catch (e) { console.error(e); toast(`${nome}: ${e.message}`); } finally { window.AppAndroid?.soltarRecebido?.(id); }
  }
  guardando = false; if (!novos.length) return;
  if (!lendo) desenhar(); toast(novos.length === 1 ? `${novos[0].titulo} chegou na sua estante` : `${novos.length} quadrinhos chegaram na sua estante`);
}
function campoReceber() {
  if (!window.AppAndroid?.ligarRecebe) return [];
  return [caixinha('Receber quadrinhos de outros dispositivos', window.AppAndroid.recebeLigado(), (v) => window.AppAndroid.ligarRecebe(v)),
    el('p', { className: 'nota', textContent: `Com o Gibimania aberto, outros no mesmo Wi-Fi veem este aparelho como "${window.AppAndroid.meuNome()}". Na primeira vez, você precisa aceitar.` })];
}

/* ---------- excluir da estante e, se a pessoa quiser, também o arquivo baixado ---------- */
let excluindo = null; // quadrinho na tela de exclusão
const arquivosDe = (l) => (naPasta || []).filter((f) => f.size === l.tamanho && casar(f, [{ id: 1, arquivo: l.arquivo, tamanho: l.tamanho }]));
function telaExcluir(l, marcado) {
  const fs = arquivosDe(l), c = el('input', { type: 'checkbox', checked: Boolean(marcado) });
  abrirFolha(el('h2', { textContent: `Excluir "${l.titulo}"?` }), el('p', { textContent: 'Ele sai da sua estante, junto com a página em que você parou.' }),
    fs.length ? el('label', { className: 'troca' }, c, `Excluir também do dispositivo (${tam(l.tamanho)})`) : null,
    fs.length ? el('p', { className: 'nota', textContent: `${fs.map((f) => f.name).join(', ')}. Não dá para desfazer.` }) : null,
    lePasta && naPasta === null ? el('p', { className: 'nota', textContent: 'O arquivo baixado continua no dispositivo. Para poder excluir os dois juntos, autorize a pasta do Telegram uma vez.' }) : null,
    lePasta && naPasta === null ? el('div', { className: 'pe' }, bt('Autorizar a pasta', 'contorno', () => window.AppAndroid.definirPasta('outra'))) : null,
    lePasta && naPasta && !fs.length ? el('p', { className: 'nota', textContent: 'O arquivo original não está na pasta autorizada, então nada mais será excluído do dispositivo.' }) : null,
    el('div', { className: 'pe' }, bt('Cancelar', 'contorno', () => folha.close()), bt('Excluir', 'cheio', async () => {
      if (c.checked && !window.AppAndroid.podeExcluir()) { // autorizou antes, só para leitura
        aposPasta = () => { if (window.AppAndroid.podeExcluir()) telaExcluir(l, true); else toast('Sem essa permissão, só dá para excluir da estante'); };
        toast('Confirme a pasta de novo para permitir a exclusão'); window.AppAndroid.definirPasta('outra'); return;
      }
      await B.apagarLivro(l.id); livros = livros.filter((x) => x !== l); URL.revokeObjectURL(capas.get(l.id)); capas.delete(l.id);
      folha.close(); desenhar(); toast('Excluído da estante');
      if (c.checked) window.AppAndroid.excluirDaPasta(JSON.stringify(fs));
    })));
  excluindo = l;
}
window.excluidos = (ok, total) => { toast(ok === total ? 'Excluído da estante e do dispositivo' : 'Saiu da estante, mas não consegui excluir o arquivo do dispositivo'); relerPasta(); };
function confirmar(titulo, texto, ok, f) {
  abrirFolha(el('h2', { textContent: titulo }), el('p', { textContent: texto }), el('div', { className: 'pe' }, bt('Cancelar', 'contorno', () => folha.close()), bt(ok, 'cheio', async () => { await f(); folha.close(); })));
}
async function criarPrateleira(nome, paiId = null) {
  const ja = filhasDe(paiId).find((p) => chave(p.nome) === chave(nome)); if (ja) return ja;
  const p = { id: uid(), nome, paiId, ordem: 1 + Math.max(-1, ...prateleiras.map((x) => x.ordem)) }; await B.gravar('prateleiras', p); prateleiras.push(p); return p;
}
async function garantirCaminho(nomes) { let p = null; for (const n of nomes) p = await criarPrateleira(n, p?.id ?? null); return p; }
const emArvore = (paiId = null, nivel = 0) => filhasDe(paiId).flatMap((p) => [[p, nivel], ...emArvore(p.id, nivel + 1)]);
const opcoesDePasta = (dentroDe = null) => todasAsPastas().filter(([n]) => !dentroDe || !mesmaPasta(n.nomes.slice(0, dentroDe.length), dentroDe)).map(([n]) => el('option', { value: JSON.stringify(destinoDe(n)), textContent: n.nomes.join(' / ') }));
const totalDe = (id) => livros.filter((l) => l.prateleiraId === id).length + filhasDe(id).reduce((s, p) => s + totalDe(p.id), 0);

// campo "nova pasta": dentro de uma pasta, cria a subpasta nela
function novaPasta(rotulo, dentro, botao, depois) {
  const nome = el('input', { type: 'text', placeholder: rotulo, ariaLabel: rotulo, maxLength: 80 });
  return el('div', { className: 'dupla' }, nome, bt(botao, 'cheio', async () => { if (!nome.value.trim()) { nome.focus(); return; } await depois(await criarPrateleira(nome.value.trim(), await idDoDestino(dentro))); }));
}
function organizar() {
  const aqui = pastaAberta(), criou = () => { organizar(); desenhar(); };
  abrirFolha(el('h2', { textContent: 'Pastas' }), aqui ? novaPasta(`Nova subpasta em ${aqui.nome}`, destinoDe(aqui), 'Criar', criou) : null,
    el('ul', { className: 'ordem' }, ...todasAsPastas().map(([n, nivel]) => { const p = prateleiras.find((x) => x.id === n.minha);
      return el('li', { style: `padding-left:${nivel * 20}px` }, el('span', { textContent: n.nome }, el('small', { textContent: p ? '' : ' do site' })), Object.assign(bt('+ subpasta', '', () => pedirNome(destinoDe(n), null, organizar)), { ariaLabel: `Nova subpasta em ${n.nome}` }), p ? Object.assign(bt('Editar', '', () => fichaPasta(p, organizar)), { ariaLabel: `Editar ${n.nome}` }) : null); })),
    novaPasta(aqui ? 'Nova pasta na estante' : 'Nova pasta', null, 'Criar', criou),
    el('p', { className: 'nota', textContent: 'Para guardar quadrinhos em uma pasta, segure uma capa e arraste. O que você organiza aqui vale só neste aparelho; o site não muda.' }));
}
function fichaPasta(p, voltar) {
  const pronto = () => { desenhar(); if (voltar) voltar(); else folha.close(); };
  const nome = el('input', { type: 'text', value: p.nome, maxLength: 80 }), sub = el('input', { type: 'text', placeholder: 'Nova subpasta', ariaLabel: 'Nome da nova subpasta', maxLength: 80 });
  const pai = el('select', {}, el('option', { value: '', textContent: 'Nenhuma (fica na estante)' }), ...opcoesDePasta(caminhoDe(p.id))); pai.value = prateleiras.some((x) => x.id === p.paiId) ? JSON.stringify({ pasta: p.paiId }) : '';
  const mover = async (d) => { const l = filhasDe(prateleiras.some((x) => x.id === p.paiId) ? p.paiId : null), i = l.indexOf(p), o = l[i + d]; if (!o) return; const a = prateleiras.indexOf(p), b = prateleiras.indexOf(o); [prateleiras[a], prateleiras[b]] = [o, p]; for (const [k, x] of prateleiras.entries()) if (x.ordem !== k) { x.ordem = k; await B.gravar('prateleiras', x); } desenhar(); toast(d < 0 ? 'Pasta subiu' : 'Pasta desceu'); };
  abrirFolha(el('h2', { textContent: 'Editar pasta' }), el('label', {}, 'Nome', nome), el('label', {}, 'Dentro de', pai),
    el('div', { className: 'pe' }, bt('Subir', 'contorno', () => mover(-1)), bt('Descer', 'contorno', () => mover(1))),
    el('div', { className: 'dupla' }, sub, bt('Criar', 'contorno', async () => { if (sub.value.trim()) { await criarPrateleira(sub.value.trim(), p.id); desenhar(); toast('Subpasta criada'); sub.value = ''; } })),
    el('div', { className: 'pe' }, bt('Excluir', 'contorno perigo', () => confirmar(`Excluir "${p.nome}"?`, `Os quadrinhos e as subpastas dela continuam no aparelho${p.paiId ? ', na pasta de fora' : ', na estante'}.`, 'Excluir', async () => {
      const fora = prateleiras.some((x) => x.id === p.paiId) ? p.paiId : null;
      const dela = livros.filter((l) => l.prateleiraId === p.id); for (const l of dela) l.prateleiraId = fora; await B.gravarVarios('livros', dela);
      for (const f of filhasDe(p.id)) { f.paiId = fora; await B.gravar('prateleiras', f); }
      await B.apagar('prateleiras', p.id); prateleiras = prateleiras.filter((x) => x !== p); desenhar(); })),
    bt('Salvar', 'cheio', async () => {
      const n = nome.value.trim() || p.nome, dono = pai.value ? await idDoDestino(JSON.parse(pai.value)) : null;
      if (filhasDe(dono).some((x) => x !== p && chave(x.nome) === chave(n))) throw new Error(`Já existe uma pasta "${n}" nesse lugar`);
      p.nome = n; p.paiId = dono; await B.gravar('prateleiras', p); pronto();
    })));
}

/* ---------- selecionar e mover ---------- */
const arrumar = criarArrumacao({ estante: $('estante'), el, aoTocar: () => window.AppAndroid?.vibrar?.(),
  pastas: (nomes) => { const l = todasAsPastas().map(([n]) => n); return l.filter((n) => n.nomes.length === nomes.length + 1 && mesmaPasta(n.nomes.slice(0, -1), nomes)).map((n) => ({ nomes: n.nomes, nome: n.nome, destino: destinoDe(n), total: todosDe(n).filter((x) => !x.link).length, filhas: n.filhas.length })); },
  inicio: () => { const n = pastaAberta(); return n ? n.nomes.map((nome, i) => { const nomes = n.nomes.slice(0, i + 1); return { nome, nomes, destino: destinoDe(pastaDe(nomes)) }; }) : []; }, // já abre onde a pessoa está
  soltar: (ids, d) => tentar(() => moverPara(ids, d)),
  aoMudar: ({ ativa, quantos, todos }) => {
    if ($('barraSel').hidden === ativa) { $('barraSel').hidden = $('peSel').hidden = !ativa; $('adicionar').hidden = ativa; if (ativa) marcarVolta(); else if (!fechandoSel) ignorar(); }
    $('selQuantos').textContent = quantos === 1 ? '1 selecionado' : `${quantos} selecionados`; $('selTodos').textContent = todos ? 'Limpar' : 'Selecionar tudo'; $('selMover').disabled = !quantos;
  } });
let fechandoSel = false; // saiu pelo botão Voltar: o histórico já andou
function sairSelecao(peloVoltar) { fechandoSel = Boolean(peloVoltar); arrumar.sair(); fechandoSel = false; }
$('selSair').onclick = () => sairSelecao(); $('selTodos').onclick = () => arrumar.todos(); $('selMover').onclick = () => escolherDestino(arrumar.ids);
function escolherDestino(ids) {
  const ir = (d) => { folha.close(); setTimeout(() => tentar(() => moverPara(ids, d)), 60); }, aqui = pastaAberta(), criou = (p) => ir({ pasta: p.id });
  abrirFolha(el('h2', { textContent: ids.length === 1 ? 'Mover para' : `Mover ${ids.length} quadrinhos para` }), aqui ? novaPasta(`Nova subpasta em ${aqui.nome}`, destinoDe(aqui), 'Criar e mover', criou) : null,
    el('ul', { className: 'ordem destinos' }, ...todasAsPastas().map(([n, nivel]) => el('li', { style: `padding-left:${nivel * 20}px` }, bt(n.nome, '', () => ir(destinoDe(n))), Object.assign(bt('+ subpasta', '', () => pedirNome(destinoDe(n), ids)), { ariaLabel: `Nova subpasta em ${n.nome}` }))), el('li', {}, bt(SEM_PASTA, '', () => ir({ pasta: null })))),
    novaPasta(aqui ? 'Nova pasta na estante' : 'Nova pasta', null, 'Criar e mover', criou));
}
function pedirNome(dentro, ids, voltar) { // ids: move esses para a pasta criada
  const nome = el('input', { type: 'text', maxLength: 80, ariaLabel: 'Nome da pasta' }), onde = dentro?.caminho || (dentro?.pasta ? caminhoDe(dentro.pasta) : null);
  abrirFolha(el('h2', { textContent: onde ? `Nova subpasta em ${onde.join(' / ')}` : 'Nova pasta' }), el('label', {}, 'Nome', nome),
    el('div', { className: 'pe' }, bt('Cancelar', 'contorno', () => (voltar ? voltar() : folha.close())), bt(ids ? 'Criar e mover' : 'Criar', 'cheio', async () => {
      if (!nome.value.trim()) { nome.focus(); return; }
      const p = await criarPrateleira(nome.value.trim(), await idDoDestino(dentro)); desenhar(); if (voltar) { voltar(); return; }
      folha.close(); if (ids) setTimeout(() => tentar(() => moverPara(ids, { pasta: p.id })), 60); else toast(`Pasta ${p.nome} criada`);
    })));
  nome.focus();
}
async function moverPara(ids, d) {
  if ('nova' in d) { pedirNome(d.nova, ids); return; }
  const id = await idDoDestino(d), antes = [];
  for (const l of livros) if (ids.includes(l.id) && (l.prateleiraId || null) !== id) { antes.push([l, l.prateleiraId || null]); l.prateleiraId = id; }
  await B.gravarVarios('livros', antes.map(([l]) => l));
  sairSelecao(); desenhar(); const volta = !id && ids.length && pastaDoSite(livros.find((l) => l.id === ids[0]) || {}), onde = id ? caminhoDe(id).join(' / ') : volta ? volta.join(' / ') : SEM_PASTA; // sem pasta minha, vale a do site
  if (!antes.length) { toast(`Já estava em ${onde}`); return; }
  toast(`${antes.length === 1 ? antes[0][0].titulo : `${antes.length} quadrinhos`} em ${onde}`);
  $('toast').append(el('button', { textContent: 'Desfazer', onclick: () => tentar(async () => { for (const [l, p] of antes) l.prateleiraId = prateleiras.some((x) => x.id === p) ? p : null; await B.gravarVarios('livros', antes.map(([l]) => l)); desenhar(); toast('Desfeito'); }) }));
}
const chaveLiga = (t, k, f) => { const i = el('input', { type: 'checkbox', checked: conf[k] }); i.onchange = () => tentar(async () => { conf[k] = i.checked; await salvarConf(); f?.(); }); return el('label', { className: 'troca' }, i, t); };
let aoMudarPasta = null, aposPasta = null;
window.pastaMudou = () => { aoMudarPasta?.(); relerPasta(); const f = aposPasta; aposPasta = null; f?.(); };
// Só no APK: pasta em que o "Abrir arquivo" começa
function campoPasta() {
  if (!noApp || !window.AppAndroid.pasta) return null;
  const s = el('select', {}), pinta = () => {
    const [modo, nome] = window.AppAndroid.pasta().split('|');
    s.replaceChildren(...[['telegram', 'Telegram (padrão)'], ['downloads', 'Downloads'], ['ultima', 'Última pasta usada'], ...(nome ? [['escolhida', nome]] : []), ['outra', 'Escolher outra pasta…']].map(([value, textContent]) => el('option', { value, textContent })));
    s.value = modo === 'outra' ? 'escolhida' : modo;
  };
  s.onchange = () => window.AppAndroid.definirPasta(s.value);
  aoMudarPasta = pinta; pinta();
  return el('label', {}, 'Pasta dos quadrinhos baixados', s);
}
function campoQualidade(depois) {
  const s = el('select', {}, ...[['alta', 'Alta (padrão)'], ['nitida', 'Alta com letras realçadas'], ['rapida', 'Rápida, para celular mais lento']].map(([value, textContent]) => el('option', { value, textContent })));
  s.value = conf.qualidade; s.onchange = () => tentar(async () => { conf.qualidade = s.value; await salvarConf(); depois?.(); });
  return el('label', {}, 'Qualidade do zoom', s);
}
/* ---------- backup ---------- */
const arqBackup = el('input', { type: 'file' });
arqBackup.onchange = () => { const f = arqBackup.files[0]; arqBackup.value = ''; if (f) tentar(async () => restaurar(await f.text())); };
const CAMPOS = ['titulo', 'descricao', 'pagina', 'lidoEm', 'lido', 'favorito', 'ordens'];
function dadosBackup() {
  return { app: 'gibimania', versao: 1, feitoEm: new Date().toISOString(), ajustes: conf, prateleiras: emArvore().map(([p]) => caminhoDe(p.id)),
    livros: [...livros.map((l) => ({ arquivo: l.arquivo, tamanho: l.tamanho, total: l.total, prateleira: l.prateleiraId ? caminhoDe(l.prateleiraId) : null, ...Object.fromEntries(CAMPOS.map((k) => [k, l[k] ?? null])) })), ...porVir] };
}
function salvarBackup() {
  const h = new Date(), nome = `Gibimania backup ${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}-${String(h.getDate()).padStart(2, '0')}.json`, t = JSON.stringify(dadosBackup());
  if (window.AppAndroid?.salvarTexto) { window.AppAndroid.salvarTexto(nome, t); return; }
  if (noApp) throw new Error('Atualize o aplicativo para salvar o backup');
  const u = URL.createObjectURL(new Blob([t], { type: 'application/json' })); el('a', { href: u, download: nome }).click(); setTimeout(() => URL.revokeObjectURL(u), 9000);
}
window.textoSalvo = (r) => toast(r === 'ok' ? 'Backup salvo' : r === 'erro' ? 'Não consegui salvar o backup' : '');
let porVir = []; // do backup, à espera de o quadrinho ser aberto neste aparelho
const mesmoArquivo = (a, l) => a.arquivo === l.arquivo && a.tamanho === l.tamanho;
const nomesDoBackup = (c) => (Array.isArray(c) ? c : [c]).filter((n) => typeof n === 'string' && n.trim()).map((n) => n.trim().slice(0, 80)); // versões antigas guardavam só um nome
async function aplicarBackup(b, l) {
  const novo = (b.lidoEm || 0) >= (l.lidoEm || 0); // vale a leitura mais recente
  if (novo) { l.pagina = Math.min(Math.max(0, b.pagina | 0), l.total - 1); l.lidoEm = b.lidoEm || l.lidoEm || null; }
  l.lido = Boolean(l.lido || b.lido); l.favorito = Boolean(l.favorito || b.favorito); l.ordens = { ...(b.ordens || {}), ...(l.ordens || {}) };
  if (typeof b.titulo === 'string' && b.titulo) l.titulo = b.titulo; if (typeof b.descricao === 'string' && b.descricao) l.descricao = b.descricao;
  const c = nomesDoBackup(b.prateleira); if (c.length) l.prateleiraId = (await garantirCaminho(c)).id;
  await B.gravar('livros', l);
}
window.restaurarTexto = (t) => tentar(() => restaurar(t));
async function restaurar(texto) {
  let d; try { d = JSON.parse(texto); } catch { d = null; }
  if (d?.app !== 'gibimania' || !Array.isArray(d.livros)) throw new Error('Esse arquivo não é um backup do Gibimania');
  for (const n of Array.isArray(d.prateleiras) ? d.prateleiras : []) await garantirCaminho(nomesDoBackup(n));
  for (const k of Object.keys(conf)) if (typeof d.ajustes?.[k] === typeof conf[k]) conf[k] = d.ajustes[k];
  await salvarConf(); let ja = 0; const faltam = [];
  for (const b of d.livros) { if (!b || typeof b.arquivo !== 'string') continue; const l = livros.find((x) => mesmoArquivo(b, x)); if (l) { await aplicarBackup(b, l); ja++; } else faltam.push(b); }
  porVir = [...porVir.filter((b) => !faltam.some((x) => mesmoArquivo(x, b))), ...faltam]; await B.gravarConfig('porVir', porVir);
  folha.close(); desenhar(); toast(`Backup restaurado em ${ja} ${ja === 1 ? 'quadrinho' : 'quadrinhos'}.${faltam.length ? ` Outros ${faltam.length} voltam ao lugar quando você abrir os arquivos.` : ''}`);
}

const versao = '__VERSAO_APP__';
function abrirAjustes() {
  abrirFolha(el('h2', { textContent: 'Ajustes' }), chaveLiga('Ampliar o balão com um toque', 'balao'), chaveLiga('Ampliar o quadro com um toque', 'quadro'), chaveLiga('Ler da direita para a esquerda (mangá)', 'direitaEsquerda'), chaveLiga('Depois do último balão, ir para a próxima página', 'continua'), campoQualidade(), campoPasta(), ...campoReceber(),
    el('h3', { textContent: 'Backup' }), el('p', { className: 'nota', textContent: 'Guarda pastas, favoritos, a página em que você parou e as ordens de balões ajustadas. Os quadrinhos não vão junto.' }),
    el('div', { className: 'pe' }, bt('Salvar backup', 'contorno', salvarBackup), bt('Restaurar', 'contorno', () => (window.AppAndroid?.escolherBackup ? window.AppAndroid.escolherBackup() : arqBackup.click()))),
    el('p', { className: 'nota', textContent: `Versão ${versao}` }),
    temAtualizacao ? el('div', { className: 'pe' }, bt('Procurar atualização', 'contorno', () => procurarAtualizacao(true))) : null,
    el('div', { className: 'pe' }, bt('Ver o tour', 'contorno', () => { folha.close(); tour(); }), bt('Fechar', 'cheio', () => folha.close())));
}

/* ---------- atualização do app (Android) ---------- */
const temAtualizacao = Boolean(window.AppAndroid?.procurarAtualizacao);
const maisNova = (a, b) => { const [x, y] = [a, b].map((v) => String(v).split('.').map(Number)); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
let pedida = false, procurou = 0, tNova, atu = null; // atu: { v, estado: elemento do texto, pe }
function procurarAtualizacao(pediu) {
  if (!temAtualizacao) return;
  pedida = Boolean(pediu); procurou = Date.now(); if (pedida) toast('Procurando atualização…', true); window.AppAndroid.procurarAtualizacao();
}
function telaAtualizacao(v) {
  const estado = el('p', { className: 'aviso' }), pe = el('div', { className: 'pe' }); estado.hidden = true; atu = { v, estado, pe };
  abrirFolha(el('h2', { textContent: 'Atualização disponível' }), el('p', { textContent: `Versão ${v.versao} (${(v.tamanho / 1048576).toFixed(1).replace('.', ',')} MB). A sua é a ${versao}.` }),
    v.notas ? el('p', { textContent: v.notas }) : null, el('p', { className: 'nota', textContent: 'Sua biblioteca continua no aparelho. O app fecha no fim da instalação e é só abrir de novo.' }), estado, pe);
  pe.append(bt('Agora não', 'contorno', () => folha.close()), bt('Baixar e instalar', 'cheio', baixarAtualizacao));
}
// não interrompe a leitura nem outra janela aberta: espera a estante ficar livre
function oferecerAtualizacao(v) {
  clearTimeout(tNova); if (lendo || importando || folha.open || $('tour') || document.hidden) { tNova = setTimeout(oferecerAtualizacao, 1500, v); return; }
  telaAtualizacao(v);
}
function fase(texto, ...botoes) { if (!atu?.estado.isConnected) return false; atu.estado.hidden = false; atu.estado.textContent = texto; atu.pe.replaceChildren(...botoes); return true; }
const depois = (t = 'Fechar') => bt(t, 'contorno', () => folha.close());
function baixarAtualizacao() { fase('Baixando…', depois('Continuar usando o app')); window.AppAndroid.baixarAtualizacao(); }
const instalarAtualizacao = () => { fase('Preparando a instalação…', depois()); window.AppAndroid.instalarAtualizacao(); };
window.atualizacao = (estado, x) => {
  if (estado === 'achou') {
    if (maisNova(x.versao, versao)) { toast(''); if (pedida) telaAtualizacao(x); else oferecerAtualizacao(x); } else if (pedida) toast('Você já está com a versão mais nova');
  } else if (estado === 'erro') { if (pedida) toast('Não consegui procurar. Confira a internet e tente de novo.'); }
  else if (estado === 'baixando') fase(`Baixando… ${x}%`, depois('Continuar usando o app'));
  else if (estado === 'pronta') { if (atu?.estado.isConnected && folha.open) instalarAtualizacao(); else toast('Atualização baixada. Para instalar, abra Ajustes e toque em "Procurar atualização".'); }
  else if (estado === 'confirmar') fase('Confirme a instalação na tela do Android.', depois(), bt('Tentar de novo', 'cheio', instalarAtualizacao));
  else if (estado === 'semPermissao') fase('O Android só instala se você permitir que o Gibimania instale apps.', depois('Agora não'), bt('Permitir', 'cheio', instalarAtualizacao));
  else { const t = estado === 'erroBaixar' ? 'O download não terminou. Confira a internet e tente de novo.' : 'Não consegui instalar a atualização.'; if (!fase(t, depois(), bt('Tentar de novo', 'cheio', baixarAtualizacao))) toast(t); }
};
document.addEventListener('visibilitychange', () => { if (!document.hidden && procurou && Date.now() - procurou > 6 * 3600e3) procurarAtualizacao(); }); // app que ficou aberto em segundo plano

/* ---------- importar ---------- */
// Item sem capa no site: se o admin estiver logado neste navegador, a primeira página vira a capa do site.
// Para os demais leitores (e no APK) não faz nada. Só a imagem é enviada, nunca o quadrinho.
const mesmoSite = () => { const s = servidor(); return Boolean(s) && !noApp && !window.GIBITECA?.demo && new URL(s).origin === location.origin; };
async function souAdmin() { try { return mesmoSite() && (await fetch(`${servidor()}/api/admin/telegram`)).ok; } catch { return false; } }
/** Troca a capa no site: aceita imagem ou o próprio quadrinho (usa só a primeira página). */
async function trocarCapa(x, f) {
  toast('Preparando a capa…', true);
  const c = await primeiraPagina(f), b = await miniatura(c, 600); c.width = c.height = 0;
  const r = await fetch(`${servidor()}/api/admin/itens/${encodeURIComponent(x.id)}/capa`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: b });
  if (!r.ok) throw new Error([401, 403].includes(r.status) ? 'Para trocar a capa, entre no admin neste navegador e abra o app por "Ver no app"' : 'Não consegui enviar a capa');
  await atualizar(); toast(`Capa de "${x.titulo}" atualizada`);
  const novo = externos().find((i) => i.id === x.id); if (novo && folha.open && fichaAtual?.id === x.id) fichaExterna(novo);
}
async function enviarCapaAoSite(id, blob) {
  try {
    if (!mesmoSite()) return; const s = servidor();
    const r = await fetch(`${s}/api/admin/itens/${encodeURIComponent(id)}/capa`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
    if (r.ok) { toast('A capa também foi enviada para o site'); atualizar(); }
  } catch { /* sem admin: segue normal */ }
}
const filaImp = []; let importando = false;
async function importar(arquivos, externo) {
  filaImp.push(...arquivos.map((a) => [a, externo])); if (importando) return; importando = true;
  let ultimo = null, ok = 0;
  while (filaImp.length) {
    const [a, ext] = filaImp.shift();
    try { toast(`Abrindo ${a.name}…`, true); ultimo = await importarUm(a, ext); ok++; }
    catch (e) { console.error(e); toast(`${a.name}: ${e.name === 'QuotaExceededError' ? 'falta espaço no aparelho' : e.message}`); await new Promise((r) => setTimeout(r, filaImp.length ? 2500 : 0)); ultimo = ok ? ultimo : null; }
  }
  importando = false; desenhar(); setTimeout(guardarChegadas, 0);
  if (ok) { toast(ok === 1 ? `${ultimo.titulo} está na sua estante` : `${ok} quadrinhos na sua estante`); if (ok === 1) ler(ultimo); }
}
async function importarUm(a, ext) {
  const repetido = livros.find((l) => l.arquivo === a.name && l.tamanho === a.size); if (repetido) return repetido;
  const { formato, blob } = await preparar(a, (p) => toast(`Abrindo ${a.name}… ${Math.round(p * 100)}%`, true));
  const livro = await abrirLivro(blob, formato);
  try {
    const c = await livro.desenhar(0);
    ext ||= casar(a, externos()); // reconhece o arquivo que veio da biblioteca externa
    const l = { id: uid(), titulo: ext?.titulo || limparTitulo(a.name), descricao: ext?.descricao || '', arquivo: a.name, tamanho: a.size, formato, total: livro.total, pagina: 0,
      prateleiraId: null, externoId: ext && !baixado(ext) ? ext.id : null, capaBlob: await miniatura(c), lidoEm: null, criadoEm: Date.now() };
    await B.gravarLivro(l, new Blob([blob])); livros.push(l);
    const b = porVir.find((x) => mesmoArquivo(x, l)); if (b) { await aplicarBackup(b, l); porVir = porVir.filter((x) => x !== b); await B.gravarConfig('porVir', porVir); }
    if (ext && !ext.capa) enviarCapaAoSite(ext.id, l.capaBlob);
    return l;
  } finally { livro.fechar(); }
}
$('arquivo').onclick = (e) => { if (e.isTrusted) ligando = null; };
$('arquivo').onchange = (e) => { const f = [...e.target.files], x = ligando; e.target.value = ''; ligando = null; if (folha.open) folha.close(); if (f.length) importar(f, f.length === 1 ? x : null); };
const comArquivo = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('resize', () => { if (lendo) $('toast').textContent = ''; });
addEventListener('dragover', (e) => { if (!comArquivo(e)) return; e.preventDefault(); folha.classList.toggle('soltando', folha.open); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) folha.classList.remove('soltando'); });
addEventListener('drop', (e) => {
  if (!comArquivo(e)) return; e.preventDefault(); folha.classList.remove('soltando');
  const f = [...e.dataTransfer.files]; if (!f.length) return;
  const x = folha.open ? fichaAtual : null;
  // imagem, ou qualquer arquivo solto em cima da capa: troca a capa. No resto da janela: abre o quadrinho
  const imagem = /^image\//.test(f[0].type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f[0].name);
  if (x && (imagem || e.target.closest?.('.troca-capa'))) { tentar(() => trocarCapa(x, f[0])); return; }
  if (folha.open) folha.close(); // solto na ficha: o arquivo é desse quadrinho
  importar(f, f.length === 1 ? x : null);
});

/* ---------- leitura ---------- */
let lendo = null, trava = null, tGrava;
const leitura = new Leitura($('palco'), {
  aoAviso: (t) => toast(t),
  aoFim: (n) => { if (n > 0) telaFim(); else toast('Esta é a primeira cena'); },
  aoLarga: async () => { if (await B.lerConfig('dicaLarga')) return; toast('Cena larga: vire o celular de lado para ver maior.'); B.gravarConfig('dicaLarga', true); },
  aoTocar: () => $('leitor').classList.toggle('imersivo'),
  aoMudar: (i) => {
    if (!lendo) return; lendo.pagina = i; lendo.lidoEm = Date.now(); if (i === lendo.total - 1) lendo.lido = true;
    $('regua').value = i + 1; $('contagem').textContent = `${i + 1} / ${lendo.total}`;
    clearTimeout(tGrava); const l = lendo; tGrava = setTimeout(() => B.gravar('livros', l).catch(console.error), 400);
  },
});
async function ler(l, seguida) { // seguida: já está no leitor, vinda da edição anterior
  await tentar(async () => {
    const livro = await abrirLivro(await B.lerArquivo(l.id), l.formato);
    lendo = l; leitura.ordens = l.ordens ||= {}; leitura.id = l.id; leitura.continua = conf.continua;
    if (l.lido && l.pagina >= livro.total - 1) l.pagina = 0; // já terminou: lê de novo do começo
    l.total = livro.total; $('nomeLivro').textContent = l.titulo;
    const r = $('regua'); r.max = l.total; r.disabled = l.total < 2; r.style.direction = conf.direitaEsquerda ? 'rtl' : '';
    $('leitor').hidden = false; $('leitor').classList.add('imersivo'); document.body.style.overflow = 'hidden'; if (!seguida) marcarVolta();
    leitura.ligado = conf.balao; leitura.quadros = conf.quadro; leitura.qualidade = conf.qualidade; leitura.abrir(livro, l.pagina, conf.direitaEsquerda);
    window.AppAndroid?.tela(true); navigator.wakeLock?.request('screen').then((t) => { trava = t; }).catch(() => {});
    if (!(await B.lerConfig('dica2')) && !(await B.lerConfig('tour'))) { toast('Toque em um balão ou em um quadro para ampliar. Toque no topo da tela para ver os controles.'); B.gravarConfig('dica2', true); }
  });
}
/* fim da revista: oferece a próxima da mesma pasta */
function proximaDe(l) {
  let achou = null;
  const ver = (n) => { const i = n.itens.indexOf(l); if (i >= 0) achou = [n, i]; n.filhas.forEach(ver); }; ver(montarArvore());
  if (!achou) return null;
  const [n, i] = achou, serie = (t) => chave(t).replace(/\d+/g, '').replace(/[^a-z]+/g, ' ').trim(), solto = n.nome === SEM_PASTA;
  return n.itens.slice(i + 1).find((x) => !solto || serie(x.titulo) === serie(l.titulo)) || null; // solto na estante: só se for da mesma série
}
function telaFim() {
  const l = lendo, x = l && proximaDe(l); if (!l) return;
  abrirFolha(el('h2', { textContent: 'Fim do quadrinho' }),
    x ? el('div', { className: 'ficha' }, el('div', { className: 'ladoCapa' }, capaDe(x)), el('div', {}, el('p', { className: 'nota', textContent: 'A próxima desta pasta' }), el('h2', { textContent: x.titulo }), x.link && !jaBaixados.has(x.id) ? el('p', { className: 'nota', textContent: 'Ainda não está no aparelho.' }) : null)) : el('p', { textContent: 'Não há outra depois desta na mesma pasta.' }),
    el('div', { className: 'pe' }, bt('Voltar à estante', 'contorno', () => { folha.close(); setTimeout(() => history.back(), 80); }), x ? bt(x.link ? 'Ver a próxima' : 'Ler a próxima', 'cheio', () => { folha.close(); setTimeout(() => { if (x.link) { history.back(); setTimeout(() => fichaExterna(x), 120); } else trocarLivro(x); }, 80); }) : null));
}
async function trocarLivro(x) { clearTimeout(tGrava); await B.gravar('livros', lendo).catch(console.error); await ler(x, true); }
function fecharLeitor() {
  fecharOrdem();
  leitura.fechar(); lendo = null; $('leitor').hidden = true; document.body.style.overflow = ''; $('toast').textContent = '';
  window.AppAndroid?.tela(false); trava?.release?.().catch(() => {}); trava = null; desenhar(); guardarChegadas();
}
$('regua').oninput = (e) => { $('contagem').textContent = `${e.target.value} / ${lendo.total}`; };
/* arrastar a régua sai do modo de cenas */
$('regua').onchange = (e) => leitura.vai(e.target.value - 1);
$('voltar').onclick = () => history.back();
$('opcoesLivro').onclick = () => {
  const refaz = () => { leitura.ligado = conf.balao; leitura.quadros = conf.quadro; leitura.qualidade = conf.qualidade; leitura.continua = conf.continua; leitura.fecharBalao(); if (leitura.quadro) leitura.sairQuadro(); leitura.dir = conf.direitaEsquerda ? -1 : 1; leitura.paginas.forEach((p) => { if (p.tela) leitura.preparar(p); }); leitura.pintar(); $('regua').style.direction = conf.direitaEsquerda ? 'rtl' : ''; };
  abrirFolha(el('h2', { textContent: 'Leitura' }), chaveLiga('Ampliar o balão com um toque', 'balao', refaz), chaveLiga('Ampliar o quadro com um toque', 'quadro', refaz), chaveLiga('Ler da direita para a esquerda (mangá)', 'direitaEsquerda', refaz), chaveLiga('Depois do último balão, ir para a próxima página', 'continua', refaz), campoQualidade(refaz),
    conf.balao ? el('div', { className: 'pe' }, bt('Ajustar ordem dos balões', 'contorno', () => { folha.close(); setTimeout(ajustarOrdem, 60); })) : null,
    el('p', { className: 'nota', textContent: 'Toque no topo da tela para ver estes controles. Balão ou quadro que não abre com um toque? Segure o dedo no lugar ou use a pinça para dar zoom.' }), el('div', { className: 'pe' }, bt('Fechar', 'cheio', () => folha.close())));
};
/* ordem dos balões ajustada à mão: toca em dois balões e eles trocam de número */
let ordem = null; // { p, l: balões na ordem, um: o primeiro escolhido, mudou, trocados: os dois da última troca }
function fecharOrdem() { if (!ordem) return; ordem = null; $('ordem').hidden = true; $('ordemPagina').replaceChildren(); $('leitor').classList.remove('ordenando'); if (leitura.livro) { leitura.zerar(); leitura.pintar(); } }
async function ajustarOrdem() {
  const p = leitura.atual; if (!lendo || !p?.tela) return;
  $('leitor').classList.add('imersivo', 'ordenando'); leitura.mostrarInteira();
  const o = ordem = { p, l: null, um: null, mudou: false, trocados: [] };
  $('ordem').hidden = false; $('ordemSalva').disabled = $('ordemAuto').disabled = true; $('ordemTexto').textContent = 'Procurando os balões da página…';
  await p.baloes; if (ordem !== o) return;
  o.l = [...(p.lista || [])]; $('ordemAuto').disabled = !lendo.ordens[p.i]; desenharOrdem();
}
const centroDe = (b, p) => [(b.x + b.texto.x + b.texto.w / 2) / p.aw, (b.y + b.texto.y + b.texto.h / 2) / p.ah];
function desenharOrdem() {
  const { p, l, um, trocados } = ordem, r = p.tela.getBoundingClientRect(), R = $('ordem').getBoundingClientRect(), k = r.width / p.aw;
  $('ordemPagina').replaceChildren(...l.map((b, i) => {
    const e = el('div', { className: `ordemBalao${b === um ? ' foi' : trocados.includes(b) ? ' trocou' : ''}` }, el('b', { textContent: i + 1 }));
    Object.assign(e.style, { left: `${r.left - R.left + b.x * k}px`, top: `${r.top - R.top + b.y * k}px`, width: `${b.w * k}px`, height: `${b.h * k}px` }); return e;
  }));
  $('ordemSalva').disabled = !ordem.mudou;
  const [a, c] = trocados.map((b) => l.indexOf(b) + 1);
  $('ordemTexto').textContent = um ? `Balão ${l.indexOf(um) + 1} escolhido. Toque no que troca com ele.` : a && c ? `Troquei o ${Math.min(a, c)} com o ${Math.max(a, c)}.` : l.length ? 'Toque nos dois balões que quer trocar.' : 'Não achei balões. Toque no texto de um para incluir.';
}
$('ordemPagina').onclick = (e) => tentar(async () => {
  const o = ordem; if (!o?.l) return;
  const { p } = o, r = p.tela.getBoundingClientRect(), u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
  // o número fica na quina do balão: tocar nele também vale
  const R = $('ordem').getBoundingClientRect(), k = r.width / p.aw, X = e.clientX - R.left, Y = e.clientY - R.top;
  const noNumero = o.l.map((q) => [q, Math.hypot(X - (r.left - R.left + q.x * k + 4), Y - (r.top - R.top + q.y * k + 2))]).filter(([, d]) => d <= 14).sort((a, c) => a[1] - c[1])[0]?.[0];
  const x = u * p.aw, y = v * p.ah, folga = p.aw * 0.012;
  let b = noNumero || o.l.filter((q) => x >= q.x - folga && x <= q.x + q.w + folga && y >= q.y - folga && y <= q.y + q.h + folga).sort((a, c) => a.w * a.h - c.w * c.h)[0];
  if (!b) {
    if (u < 0 || v < 0 || u > 1 || v > 1) return;
    b = await leitura.balaoEm(p, u, v); if (ordem !== o) return;
    if (!b) { $('ordemTexto').textContent = 'Não achei um balão aí. Toque bem no texto dele.'; return; }
    o.l = leitura.encaixar(p, o.l, b); o.mudou = true; o.trocados = []; desenharOrdem(); $('ordemTexto').textContent = `Balão incluído como número ${o.l.indexOf(b) + 1}.`; return;
  }
  if (!o.um) { o.um = b; o.trocados = []; } else if (o.um === b) o.um = null;
  else { const i = o.l.indexOf(o.um), j = o.l.indexOf(b); [o.l[i], o.l[j]] = [o.l[j], o.l[i]]; o.trocados = [o.um, b]; o.um = null; o.mudou = true; }
  desenharOrdem();
});
$('ordemSai').onclick = fecharOrdem;
$('ordemSalva').onclick = () => tentar(async () => {
  const { p } = ordem; lendo.ordens[p.i] = ordem.l.map((b) => centroDe(b, p)); ordem.l.filter((b) => !p.analise.baloes.includes(b)).forEach((b) => leitura.acrescentar(p, b)); leitura.relistar(p);
  await B.gravar('livros', lendo); fecharOrdem(); toast('Ordem salva para esta página');
});
$('ordemAuto').onclick = () => tentar(async () => {
  const { p } = ordem; delete lendo.ordens[p.i]; leitura.relistar(p); await B.gravar('livros', lendo); fecharOrdem(); toast('Esta página voltou à ordem automática');
});
addEventListener('resize', () => { if (ordem?.l) { leitura.mostrarInteira(); desenharOrdem(); } });
addEventListener('keydown', (e) => {
  if (!lendo || folha.open || $('tour')) return;
  if (ordem) { if (e.key === 'Escape') fecharOrdem(); return; }
  if (e.key === 'ArrowRight') leitura.virar(leitura.dir); else if (e.key === 'ArrowLeft') leitura.virar(-leitura.dir); else if (e.key === ' ') { e.preventDefault(); leitura.virar(1); } else if (e.key === 'Escape') history.back();
});

/* Voltar do aparelho: fecha balão, painel ou leitura antes de sair */
let voltas = 0;
function marcarVolta() { voltas++; history.pushState({ v: voltas }, ''); }
addEventListener('popstate', () => {
  voltas = Math.max(0, voltas - 1);
  if (aIgnorar) { aIgnorar--; return; }
  if (folha.open) { folha.dataset.volta = 1; folha.close(); return; }
  if (ordem) { fecharOrdem(); marcarVolta(); return; }
  if (lendo) { if (leitura.balao || leitura.quadro) { if (leitura.balao) leitura.fecharBalao(); else leitura.sairQuadro(); marcarVolta(); return; } fecharLeitor(); return; }
  if (arrumar.ativa) { sairSelecao(true); return; }
  if (caminho.length) { caminho = caminho.slice(0, -1); desenhar(); }
});
folha.addEventListener('close', () => { fichaAtual = null; excluindo = null; if (folha.dataset.volta) delete folha.dataset.volta; else if (voltas) { ignorar(); } });
let aIgnorar = 0; // voltas pedidas pelo próprio app (ao fechar um painel): não são o botão Voltar
function ignorar() { aIgnorar++; history.back(); }

/* ---------- filtros e início ---------- */
const filtro = (k, outro) => () => tentar(async () => { conf[k] = !conf[k]; if (!conf[k] && !conf[outro]) conf[outro] = true; desenhar(); await salvarConf(); });
$('fInterna').onclick = filtro('interna', 'externa'); $('fExterna').onclick = filtro('externa', 'interna');
$('rodape').textContent = `Versão ${versao}`; $('busca').oninput = desenhar; $('organizar').onclick = organizar; $('ajustes').onclick = abrirAjustes;
$('abrirBusca').onclick = (e) => { const f = $('faixaBusca'); f.hidden = !f.hidden; e.currentTarget.setAttribute('aria-expanded', !f.hidden); if (f.hidden) { $('busca').value = ''; desenhar(); } else $('busca').focus(); };
async function atualizar() { await sincronizar(); desenhar(); }
setInterval(() => { if (document.visibilityState === 'visible' && conf.externa && !lendo && !folha.open && !importando) { const v = catalogo.atualizadoEm; sincronizar().then(() => { if (v !== catalogo.atualizadoEm && !lendo && !folha.open) desenhar(); }); } }, 30000); // mudanças do admin chegam sozinhas
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') relerPasta(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !lendo && !folha.open) atualizar(); });

// arquivos entregues pelo Android ("Abrir com" / "Compartilhar")
window.receberDoAndroid = (lista) => tentar(async () => {
  const fs = [];
  for (const { nome, url } of lista) { const r = await fetch(url); if (!r.ok) throw new Error('Não consegui receber o arquivo'); fs.push(new File([await r.blob()], nome)); }
  if (lendo) fecharLeitor(); $('tour')?.close();
  await importar(fs); window.AppAndroid?.recebido();
});

/* ---------- mini tour ---------- */
const PASSOS = [
  ['Sua estante', 'Os botões do topo mostram os quadrinhos do aparelho, da biblioteca externa ou os dois juntos.', 'estante'],
  ['Toque no balão', 'O texto cresce. Toque à direita para o próximo balão, à esquerda para voltar, e nele para fechar.', 'balao'],
  ['Toque na cena', 'Ela abre sozinha. Deslize o dedo para ir à próxima cena.', 'cena'],
  ['Mostre os controles', 'Durante a leitura, toque no topo da tela para mudar de página, ajustar o zoom ou sair.', 'topo'],
];
function desenhoTour(t) {
  const img = (c) => el('span', { className: `tImg ${c}` });
  if (t === 'estante') return el('div', { className: 'tCena tEstante' }, el('span', { className: 'tBt', textContent: 'No aparelho' }), el('span', { className: 'tBt', textContent: 'Externa' }), el('div', {}, img('t1'), img('t2'), img('t3')));
  if (t === 'balao') return el('div', { className: 'tCena' }, img('tPag'), img('tBalao'), el('i', { className: 'tDedo' }));
  if (t === 'cena') return el('div', { className: 'tCena tPreto' }, el('div', { className: 'tTrilho' }, img('tQ1'), img('tQ2')), el('i', { className: 'tDedo tDesliza' }));
  return el('div', { className: 'tCena' }, img('tPag'), el('div', { className: 'tTopo', textContent: 'Nina e o balão' }), el('i', { className: 'tDedo tCima' }));
}
function tour() {
  const d = el('dialog', { id: 'tour', ariaLabel: 'Tour pelo app' }); let k = 0;
  const fim = () => { if (d.open) d.close(); };
  const passo = () => {
    const [t, x, v] = PASSOS[k], ultimo = k === PASSOS.length - 1;
    d.replaceChildren(desenhoTour(v), el('h2', { textContent: t }), el('p', { textContent: x }),
      el('p', { className: 'nota', textContent: `${k + 1} de ${PASSOS.length}` }),
      el('div', { className: 'pe' }, ultimo ? null : bt('Pular tour', 'contorno', fim), bt(ultimo ? 'Começar' : 'Próximo', 'cheio', () => { if (ultimo) fim(); else { k++; passo(); } })));
  };
  d.addEventListener('close', () => { d.remove(); B.gravarConfig('tour', true).catch(console.error); });
  passo(); document.body.append(d); d.showModal();
}

async function exemplo() { // um gibi curto que ensina a usar o app, só na primeira vez
  if (await B.lerConfig('exemplo')) return;
  const { ZipWriter, BlobWriter, BlobReader } = await import('@zip.js/zip.js');
  const z = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
  for (let i = 1; i <= 3; i++) { const r = await fetch(`exemplo/${i}.jpg`); if (!r.ok) return; await z.add(`${i}.jpg`, new BlobReader(await r.blob())); }
  await importarUm(new File([await z.close()], 'Nina e o balão.cbz')); await B.gravarConfig('exemplo', true);
}
(async () => {
const guarda = await B.abrirBanco();
  conf = { ...conf, ...(await B.lerConfig('ajustes', {})) };
  livros = await B.listar('livros'); prateleiras = (await B.listar('prateleiras')).sort((a, b) => a.ordem - b.ordem);
  catalogo = await B.lerConfig('catalogo', catalogo); porVir = await B.lerConfig('porVir', []);
  desenhar();
  await exemplo().catch(console.error); $('toast').textContent = '';
  if (!(await B.lerConfig('tour')) && !lendo && !importando) tour();
  procurarAtualizacao();
  if (!guarda) toast('O navegador bloqueou o armazenamento: o que você abrir some ao fechar.');
  await atualizar();
  if (!noApp && !window.GIBITECA?.demo && 'serviceWorker' in navigator && isSecureContext) {
    navigator.serviceWorker.register('sw.js').catch(console.error);
    if (location.search.includes('recebido')) { // compartilhado para a versão instalada pelo navegador
      const c = await caches.open('recebidos'), fs = [];
      for (const k of await c.keys()) { const r = await c.match(k); fs.push(new File([await r.blob()], decodeURIComponent(r.headers.get('x-nome')))); await c.delete(k); }
      history.replaceState(null, '', './'); if (fs.length) importar(fs);
    }
  }
  window.launchQueue?.setConsumer(async (p) => { if (p.files?.length) importar(await Promise.all(p.files.map((h) => h.getFile()))); });
  window.AppAndroid?.pronto(); relerPasta();
})();
