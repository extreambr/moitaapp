import * as B from './banco.js';
import { abrirLivro, preparar, miniatura, primeiraPagina } from './arquivo.js';
import { Leitura } from './leitura.js';
import { casar } from './casar.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...f) => { const e = Object.assign(document.createElement(tag), props); e.append(...f.filter((x) => x != null)); return e; };
const uid = () => crypto.randomUUID?.() ?? [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
const porNome = new Intl.Collator('pt', { numeric: true, sensitivity: 'base' });
const chave = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const noApp = Boolean(window.AppAndroid);

let livros = [], prateleiras = [], catalogo = { prateleiras: [] }, erroRede = '';
let conf = { interna: true, externa: true, servidor: '', balao: true, direitaEsquerda: false };
const capas = new Map(); // id -> objectURL

/* ---------- utilidades ---------- */
let tT;
function toast(t, fixo) { $('toast').textContent = t; clearTimeout(tT); if (!fixo) tT = setTimeout(() => { $('toast').textContent = ''; }, 4000); }
const tentar = async (f) => { try { return await f(); } catch (e) { console.error(e); toast(e.message || 'Algo deu errado'); } };
const salvarConf = () => B.gravarConfig('ajustes', conf);
const servidor = () => (conf.servidor || window.GIBITECA?.servidor || (noApp ? '' : new URL('..', document.baseURI).href)).replace(/\/+$/, '');
function limparTitulo(nome) {
  let t = nome.replace(/\.(cbr|cbz|pdf|rar|zip)$/i, '').replace(/\[[^\]]*\]|\{[^}]*\}/g, ' ').replace(/(^|[\s_(-])@\w+/g, '$1').replace(/_/g, ' ');
  if (!/\s/.test(t.trim())) t = t.replace(/[.+]/g, ' ');
  return t.replace(/\s+/g, ' ').replace(/^[\s\-–.]+|[\s\-–.]+$/g, '') || nome;
}
const externos = () => catalogo.prateleiras.flatMap((p) => p.itens);
const baixado = (x) => livros.find((l) => l.externoId === x.id);
function urlCapa(o) {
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
  if (!s) { erroRede = 'sem-endereco'; return; }
  try {
    const r = await fetch(`${s}/api/catalogo`, { signal: AbortSignal.timeout?.(12000) });
    if (!r.ok) throw new Error();
    const d = await r.json(); if (!Array.isArray(d.prateleiras)) throw new Error();
    d.prateleiras.forEach((p) => p.itens = p.itens.filter((i) => /^https:\/\/t\.me\//.test(i.link)));
    catalogo = d; await B.gravarConfig('catalogo', d);
  } catch { erroRede = catalogo.prateleiras.length ? 'antigo' : 'falhou'; }
}

/* ---------- estante ---------- */
function montarPrateleiras() {
  const q = chave($('busca').value), acha = (o) => !q || chave(o.titulo).includes(q);
  const saida = [], mapa = new Map(), usados = new Set();
  const por = (nome, itens) => { // nas duas bibliotecas, prateleiras de mesmo nome viram uma só
    itens = itens.filter(acha); if (!itens.length) return;
    const k = chave(nome); if (mapa.has(k)) mapa.get(k).itens.push(...itens); else { const p = { nome, itens }; mapa.set(k, p); saida.push(p); }
  };
  if (conf.interna) for (const p of prateleiras) {
    const l = livros.filter((x) => x.prateleiraId === p.id).sort((a, b) => porNome.compare(a.titulo, b.titulo));
    l.forEach((x) => usados.add(x.id)); por(p.nome, l);
  }
  const externas = [];
  if (conf.externa) for (const p of catalogo.prateleiras) {
    const it = [];
    for (const x of p.itens) { const b = baixado(x); if (b && conf.interna && usados.has(b.id)) continue; if (b) usados.add(b.id); it.push(b || x); }
    externas.push([p.nome, it]);
  }
  if (conf.interna) por('Sem prateleira', livros.filter((l) => !usados.has(l.id)).sort((a, b) => porNome.compare(a.titulo, b.titulo)));
  externas.forEach(([n, i]) => por(n, i));
  return saida;
}
function desenhar() {
  $('fInterna').setAttribute('aria-pressed', conf.interna); $('fExterna').setAttribute('aria-pressed', conf.externa);
  $('organizar').hidden = !conf.interna;
  const av = $('avisoRede'); av.hidden = !conf.externa || !erroRede;
  if (!av.hidden) {
    const b = (t, f) => el('button', { textContent: t, onclick: f });
    if (erroRede === 'sem-endereco') av.replaceChildren('A biblioteca externa ainda não tem endereço. ', b('Informar endereço', abrirAjustes));
    else av.replaceChildren(erroRede === 'antigo' ? 'Sem conexão com o site: mostrando a última versão salva. ' : 'Não consegui falar com o site da biblioteca externa. ', b('Tentar de novo', atualizar));
  }
  const alvo = $('estante'), ps = montarPrateleiras(), filhos = [], busca = $('busca').value.trim();
  const ultimo = livros.filter((l) => l.lidoEm && l.pagina < l.total - 1).sort((a, b) => b.lidoEm - a.lidoEm)[0];
  if (ultimo && conf.interna && !busca) filhos.push(el('button', { id: 'continuar', onclick: () => ler(ultimo) }, capaDe(ultimo),
    el('div', {}, el('h2', { textContent: ultimo.titulo }), el('p', { textContent: `Continuar da página ${ultimo.pagina + 1} de ${ultimo.total}` }), trilho(ultimo))));
  for (const p of ps) filhos.push(el('section', {}, el('h2', { textContent: p.nome }, el('small', { textContent: p.itens.length })),
    el('div', { className: 'fila' }, ...p.itens.map(gibi))));
  if (!ps.length) filhos.push(el('div', { className: 'vazio' },
    el('h2', { textContent: busca ? 'Nada com esse título' : conf.interna ? 'Sua estante está vazia' : 'Nada por aqui ainda' }),
    el('p', { textContent: busca ? 'Confira a escrita ou ligue a outra biblioteca nos filtros acima.' : conf.interna ? 'Toque em "Abrir arquivo" e escolha um PDF, CBR ou CBZ do aparelho.' : 'Quando o administrador publicar quadrinhos no site, eles aparecem aqui.' })));
  alvo.replaceChildren(...filhos);
}
const trilho = (l) => el('span', { className: 'trilho' }, el('i', { style: `width:${Math.round(((l.pagina + 1) / l.total) * 100)}%` }));
function gibi(o) {
  const c = capaDe(o);
  if (o.link) c.append(el('span', { className: 'selo', textContent: 'Telegram' })); else if (o.lidoEm) c.append(trilho(o));
  return el('div', { className: 'gibi' },
    el('button', { ariaLabel: `${o.link ? 'Ver' : 'Ler'} ${o.titulo}`, onclick: () => (o.link ? fichaExterna(o) : ler(o)) }, c),
    el('span', { className: 'tabua', style: 'display:block;margin:0 -7px' }),
    el('div', { className: 'rotulo' }, el('span', { textContent: o.titulo }),
      o.link ? null : el('button', { ariaLabel: `Opções de ${o.titulo}`, onclick: () => fichaInterna(o), innerHTML: '<svg viewBox="0 0 24 24"><path d="M12 5.5v.01M12 12v.01M12 18.5v.01"/></svg>' })));
}

/* ---------- folhas (painéis de baixo) ---------- */
const folha = $('folha');
function abrirFolha(...f) { $('conteudo').replaceChildren(...f.filter(Boolean)); if (!folha.open) { folha.showModal(); marcarVolta(); } folha.scrollTop = 0; }
folha.addEventListener('click', (e) => { if (e.target === folha) folha.close(); });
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
    x.descricao ? el('p', { className: 'descricao', textContent: x.descricao }) : null,
    el('ol', { className: 'passos' }, el('li', { textContent: 'Baixe o arquivo no Telegram.' }), el('li', { textContent: noApp ? 'Toque nele e escolha Gibiteca, ou use Compartilhar.' : 'Volte aqui e toque em "Já baixei", ou arraste o arquivo para esta janela.' }), el('li', { textContent: 'Ele entra na sua estante com esta capa e este título.' })),
    el('div', { className: 'pe' }, a, bt('Já baixei', 'contorno', () => { ligando = x; $('arquivo').click(); })));
}
let ligando = null;

function fichaInterna(l) {
  const nome = el('input', { type: 'text', value: l.titulo, maxLength: 200 });
  const sel = el('select', {}, el('option', { value: '', textContent: 'Sem prateleira' }), ...prateleiras.map((p) => el('option', { value: p.id, textContent: p.nome })), el('option', { value: '+', textContent: 'Nova prateleira…' }));
  sel.value = l.prateleiraId || '';
  const nova = el('input', { type: 'text', placeholder: 'Nome da nova prateleira', ariaLabel: 'Nome da nova prateleira', hidden: true, maxLength: 80 });
  sel.onchange = () => { nova.hidden = sel.value !== '+'; if (!nova.hidden) nova.focus(); };
  abrirFolha(el('h2', { textContent: 'Editar quadrinho' }), el('label', {}, 'Título', nome), el('label', {}, 'Prateleira', sel, nova),
    el('p', { className: 'nota', textContent: `${l.total} páginas, ${tam(l.tamanho)}` }),
    l.descricao ? el('p', { className: 'descricao', textContent: l.descricao }) : null,
    el('div', { className: 'pe' }, bt('Remover', 'contorno perigo', () => confirmar(`Remover "${l.titulo}" do aparelho?`, 'A cópia guardada no app será apagada.', 'Remover', async () => {
      await B.apagarLivro(l.id); livros = livros.filter((x) => x !== l); URL.revokeObjectURL(capas.get(l.id)); capas.delete(l.id); desenhar();
    })), bt('Salvar', 'cheio', async () => {
      let p = sel.value;
      if (p === '+') { p = nova.value.trim() ? (await criarPrateleira(nova.value.trim())).id : l.prateleiraId; }
      l.titulo = nome.value.trim() || l.titulo; l.prateleiraId = p || null;
      await B.gravar('livros', l); folha.close(); desenhar();
    })));
}
function confirmar(titulo, texto, ok, f) {
  abrirFolha(el('h2', { textContent: titulo }), el('p', { textContent: texto }), el('div', { className: 'pe' }, bt('Cancelar', 'contorno', () => folha.close()), bt(ok, 'cheio', async () => { await f(); folha.close(); })));
}
async function criarPrateleira(nome) {
  const ja = prateleiras.find((p) => chave(p.nome) === chave(nome)); if (ja) return ja;
  const p = { id: uid(), nome, ordem: prateleiras.length }; await B.gravar('prateleiras', p); prateleiras.push(p); return p;
}
function organizar() {
  const nome = el('input', { type: 'text', placeholder: 'Nova prateleira', ariaLabel: 'Nome da nova prateleira', maxLength: 80 });
  const mover = async (i, d) => { [prateleiras[i], prateleiras[i + d]] = [prateleiras[i + d], prateleiras[i]]; for (const [k, p] of prateleiras.entries()) { p.ordem = k; await B.gravar('prateleiras', p); } organizar(); desenhar(); };
  abrirFolha(el('h2', { textContent: 'Minhas prateleiras' }), el('p', { className: 'nota', textContent: 'Aqui você organiza só o que está no aparelho. A biblioteca externa é organizada no site.' }),
    el('ul', { className: 'ordem' }, ...prateleiras.map((p, i) => {
      const s = el('span', { textContent: p.nome });
      return el('li', {}, s,
        Object.assign(bt('↑', '', () => mover(i, -1)), { disabled: i === 0, ariaLabel: `Subir ${p.nome}` }), Object.assign(bt('↓', '', () => mover(i, 1)), { disabled: i === prateleiras.length - 1, ariaLabel: `Descer ${p.nome}` }),
        bt('Renomear', '', () => { const c = el('input', { type: 'text', value: p.nome, maxLength: 80, ariaLabel: 'Novo nome' });
          abrirFolha(el('h2', { textContent: 'Renomear prateleira' }), c, el('div', { className: 'pe' }, bt('Cancelar', 'contorno', organizar), bt('Salvar', 'cheio', async () => { if (c.value.trim()) { p.nome = c.value.trim(); await B.gravar('prateleiras', p); } organizar(); desenhar(); }))); c.focus(); }),
        bt('Excluir', 'perigo', () => confirmar(`Excluir "${p.nome}"?`, 'Os quadrinhos dela continuam no aparelho, sem prateleira.', 'Excluir', async () => {
          for (const l of livros) if (l.prateleiraId === p.id) { l.prateleiraId = null; await B.gravar('livros', l); }
          await B.apagar('prateleiras', p.id); prateleiras = prateleiras.filter((x) => x !== p); desenhar(); })));
    })),
    el('div', { className: 'dupla' }, nome, bt('Criar', 'cheio', async () => { if (nome.value.trim()) { await criarPrateleira(nome.value.trim()); organizar(); desenhar(); } })));
}
const chaveLiga = (t, k, f) => { const i = el('input', { type: 'checkbox', checked: conf[k] }); i.onchange = () => tentar(async () => { conf[k] = i.checked; await salvarConf(); f?.(); }); return el('label', { className: 'troca' }, i, t); };
function abrirAjustes() {
  const end = el('input', { type: 'url', value: conf.servidor, placeholder: window.GIBITECA?.servidor || (noApp ? 'https://seu-site.com.br' : servidor()), autocapitalize: 'off', spellcheck: false });
  abrirFolha(el('h2', { textContent: 'Ajustes' }), chaveLiga('Ampliar o balão com um toque', 'balao'), chaveLiga('Ler da direita para a esquerda (mangá)', 'direitaEsquerda'),
    window.GIBITECA?.demo ? null : el('label', {}, 'Endereço da biblioteca externa', end),
    el('div', { className: 'pe' }, bt('Fechar', 'cheio', async () => {
      let v = end.value.trim().replace(/\/(admin|app)?\/*$/, ''); if (v && !/^https?:\/\//i.test(v)) v = `https://${v}`;
      if (v && !URL.canParse(v)) throw new Error('Esse endereço não parece válido');
      const mudou = v !== conf.servidor; conf.servidor = v; await salvarConf(); folha.close(); if (mudou) await atualizar();
    })));
}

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
  importando = false; desenhar();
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
    if (ext && !ext.capa) enviarCapaAoSite(ext.id, l.capaBlob);
    return l;
  } finally { livro.fechar(); }
}
$('arquivo').onclick = (e) => { if (e.isTrusted) ligando = null; };
$('arquivo').onchange = (e) => { const f = [...e.target.files], x = ligando; e.target.value = ''; ligando = null; if (folha.open) folha.close(); if (f.length) importar(f, f.length === 1 ? x : null); };
const comArquivo = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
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
  aoTocar: () => $('leitor').classList.toggle('imersivo'),
  aoMudar: (i) => {
    if (!lendo) return; lendo.pagina = i; lendo.lidoEm = Date.now();
    $('regua').value = i + 1; $('contagem').textContent = `${i + 1} / ${lendo.total}`;
    clearTimeout(tGrava); const l = lendo; tGrava = setTimeout(() => B.gravar('livros', l).catch(console.error), 400);
  },
});
async function ler(l) {
  await tentar(async () => {
    const livro = await abrirLivro(await B.lerArquivo(l.id), l.formato);
    lendo = l; l.total = livro.total; $('nomeLivro').textContent = l.titulo;
    const r = $('regua'); r.max = l.total; r.disabled = l.total < 2; r.style.direction = conf.direitaEsquerda ? 'rtl' : '';
    $('leitor').hidden = false; $('leitor').classList.add('imersivo'); document.body.style.overflow = 'hidden'; marcarVolta();
    leitura.ligado = conf.balao; leitura.abrir(livro, l.pagina, conf.direitaEsquerda);
    window.AppAndroid?.tela(true); navigator.wakeLock?.request('screen').then((t) => { trava = t; }).catch(() => {});
    if (!(await B.lerConfig('dica'))) { toast('Toque em um balão para ampliar. Toque no meio da página para ver os controles.'); B.gravarConfig('dica', true); }
  });
}
function fecharLeitor() {
  leitura.fechar(); lendo = null; $('leitor').hidden = true; document.body.style.overflow = ''; $('toast').textContent = '';
  window.AppAndroid?.tela(false); trava?.release?.().catch(() => {}); trava = null; desenhar();
}
$('regua').oninput = (e) => { $('contagem').textContent = `${e.target.value} / ${lendo.total}`; };
$('regua').onchange = (e) => leitura.vai(e.target.value - 1);
$('voltar').onclick = () => history.back();
$('opcoesLivro').onclick = () => {
  const refaz = () => { leitura.ligado = conf.balao; leitura.fecharBalao(); leitura.dir = conf.direitaEsquerda ? -1 : 1; leitura.pintar(); $('regua').style.direction = conf.direitaEsquerda ? 'rtl' : ''; };
  abrirFolha(el('h2', { textContent: 'Leitura' }), chaveLiga('Ampliar o balão com um toque', 'balao', refaz), chaveLiga('Ler da direita para a esquerda (mangá)', 'direitaEsquerda', refaz),
    el('p', { className: 'nota', textContent: 'Balão que não abre com um toque? Segure o dedo no lugar ou use a pinça para dar zoom.' }), el('div', { className: 'pe' }, bt('Fechar', 'cheio', () => folha.close())));
};
addEventListener('keydown', (e) => {
  if (!lendo || folha.open) return;
  if (e.key === 'ArrowRight') leitura.virar(leitura.dir); else if (e.key === 'ArrowLeft') leitura.virar(-leitura.dir); else if (e.key === ' ') { e.preventDefault(); leitura.virar(1); } else if (e.key === 'Escape') history.back();
});

/* Voltar do aparelho: fecha balão, painel ou leitura antes de sair */
let voltas = 0;
function marcarVolta() { voltas++; history.pushState({ v: voltas }, ''); }
addEventListener('popstate', () => {
  voltas = Math.max(0, voltas - 1);
  if (folha.open) { folha.dataset.volta = 1; folha.close(); return; }
  if (lendo) { if (leitura.balao) { leitura.fecharBalao(); marcarVolta(); return; } fecharLeitor(); }
});
folha.addEventListener('close', () => { fichaAtual = null; if (folha.dataset.volta) delete folha.dataset.volta; else if (voltas) { ignorar(); } });
function ignorar() { const f = (e) => { e.stopImmediatePropagation(); voltas = Math.max(0, voltas - 1); removeEventListener('popstate', f, true); }; addEventListener('popstate', f, true); history.back(); }

/* ---------- filtros e início ---------- */
const filtro = (k, outro) => () => tentar(async () => { conf[k] = !conf[k]; if (!conf[k] && !conf[outro]) conf[outro] = true; desenhar(); await salvarConf(); });
$('fInterna').onclick = filtro('interna', 'externa'); $('fExterna').onclick = filtro('externa', 'interna');
$('busca').oninput = desenhar; $('organizar').onclick = organizar; $('ajustes').onclick = abrirAjustes;
$('abrirBusca').onclick = (e) => { const f = $('faixaBusca'); f.hidden = !f.hidden; e.currentTarget.setAttribute('aria-expanded', !f.hidden); if (f.hidden) { $('busca').value = ''; desenhar(); } else $('busca').focus(); };
async function atualizar() { await sincronizar(); desenhar(); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !lendo && !folha.open) atualizar(); });

// arquivos entregues pelo Android ("Abrir com" / "Compartilhar")
window.receberDoAndroid = (lista) => tentar(async () => {
  const fs = [];
  for (const { nome, url } of lista) { const r = await fetch(url); if (!r.ok) throw new Error('Não consegui receber o arquivo'); fs.push(new File([await r.blob()], nome)); }
  if (lendo) fecharLeitor();
  await importar(fs); window.AppAndroid?.recebido();
});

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
  catalogo = await B.lerConfig('catalogo', catalogo);
  desenhar();
  await exemplo().catch(console.error); $('toast').textContent = '';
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
  window.AppAndroid?.pronto();
})();
