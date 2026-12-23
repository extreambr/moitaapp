const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...f) => { const e = Object.assign(document.createElement(tag), props); e.append(...f.filter((x) => x != null)); return e; };
const chave = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const naturais = new Intl.Collator('pt', { numeric: true, sensitivity: 'base' });
window.GIBITECA_RECURSOS = new URL('../app/', location.href).href; // pdf.js e unrar vêm do app
let modCapa; const capaJs = () => (modCapa ??= import('./capa.js'));
let estado, vista = 'todas', arrastando = false, relogio, ultimoMarcado = null;
const marcados = new Set();
let fechadas = new Set(); try { fechadas = new Set(JSON.parse(localStorage.getItem('fechadas') || '[]')); } catch { /* sem armazenamento */ }

async function api(rota, metodo = 'GET', corpo) {
  const bruto = corpo instanceof Blob;
  const r = await fetch(`../api/admin${rota}`, { method: metodo,
    headers: corpo ? { 'Content-Type': bruto ? (corpo.type || 'application/octet-stream') : 'application/json' } : {},
    body: corpo ? (bruto ? corpo : JSON.stringify(corpo)) : undefined }).catch(() => { throw new Error('Sem conexão com o servidor'); });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && rota !== '/login') mostrarLogin();
  if (!r.ok) throw new Error(d.erro || `Erro ${r.status}`);
  return d;
}
let tToast;
const toast = (t) => { $('toast').textContent = t; clearTimeout(tToast); tToast = setTimeout(() => { $('toast').textContent = ''; }, 3500); };
const tentar = async (f) => { try { return await f(); } catch (e) { toast(e.message); } };
const bt = (t, f, props = {}) => el('button', { type: 'button', textContent: t, onclick: () => tentar(f), ...props });
function mostrarLogin() { clearTimeout(relogio); document.querySelectorAll('dialog[open]').forEach((d) => d.close()); $('painel').hidden = true; $('login').hidden = false; $('senha').focus(); }

$('login').onsubmit = async (ev) => {
  ev.preventDefault(); $('erroLogin').textContent = '';
  try { await api('/login', 'POST', { senha: $('senha').value }); $('senha').value = ''; await carregar(); }
  catch (e) { $('erroLogin').textContent = e.message; }
};
$('sair').onclick = () => tentar(async () => { await api('/logout', 'POST'); mostrarLogin(); });

async function carregar() {
  clearTimeout(relogio);
  const novo = await api('/estado');
  if (arrastando) { relogio = setTimeout(() => tentar(carregar), 1500); return; }
  estado = novo; for (const id of marcados) if (!estado.itens[id]) marcados.delete(id);
  if (!['todas', 'soltos', 'atencao'].includes(vista) && !estado.prateleiras.some((p) => p.id === vista)) vista = 'todas';
  $('login').hidden = true; $('painel').hidden = false;
  desenhar();
  if (Object.values(estado.itens).some((i) => ['fila', 'lendo'].includes(i.situacao))) relogio = setTimeout(() => tentar(carregar), 2000);
}

/* ---------- dados da tela ---------- */
const filhasDe = (id) => estado.prateleiras.filter((p) => (p.paiId || null) === (id || null));
const emArvore = (id = null, nivel = 0) => filhasDe(id).flatMap((p) => [{ p, nivel }, ...emArvore(p.id, nivel + 1)]);
const caminhoDe = (p) => { const n = []; for (let q = p; q; q = estado.prateleiras.find((x) => x.id === q.paiId)) n.unshift(q.nome); return n.join(' / '); };
const totalDe = (p) => p.itens.length + filhasDe(p.id).reduce((t, f) => t + totalDe(f), 0);
const dentroDe = (id) => [id, ...filhasDe(id).flatMap((f) => dentroDe(f.id))];
const prateleiraDe = (id) => estado.prateleiras.find((p) => p.itens.includes(id));
const pedeAtencao = (i) => i.situacao === 'erro' || i.aviso || (!i.capa && i.situacao === 'pronto');
const idsAtencao = () => Object.values(estado.itens).filter(pedeAtencao).map((i) => i.id);
function idsDaVista() {
  const q = chave($('busca').value), todos = [...estado.soltos, ...emArvore().flatMap(({ p }) => p.itens)];
  if (q) return todos.filter((id) => chave(estado.itens[id].titulo).includes(q) || chave(caminhoDe(prateleiraDe(id))).includes(q)); // acha também pelo nome da prateleira
  if (vista === 'atencao') return idsAtencao();
  if (vista === 'soltos') return estado.soltos;
  return vista === 'todas' ? todos : estado.prateleiras.find((p) => p.id === vista).itens;
}
function preencher(s, valor, nova) {
  s.replaceChildren(el('option', { value: '', textContent: 'Sem pasta' }), ...emArvore().map(({ p }) => el('option', { value: p.id, textContent: caminhoDe(p) })), ...(nova ? [el('option', { value: '+', textContent: 'Nova pasta…' })] : []));
  s.value = valor ?? ''; if (s.selectedIndex < 0) s.value = '';
}

/* ---------- desenho ---------- */
function desenhar() { desenharMenu(); desenharMiolo(); desenharLote(); const b = $('btTelegram'); b.textContent = estado.telegram ? 'Telegram vinculado' : 'Vincular Telegram'; b.className = estado.telegram ? '' : 'falta'; }
function desenharMenu() {
  const busca = $('busca').value.trim();
  const li = (id, nome, n, props = {}) => {
    const b = el('button', { type: 'button', onclick: () => { vista = id; $('busca').value = ''; ultimoMarcado = null; desenhar(); } }, el('span', { textContent: nome }), el('small', { textContent: n }));
    if (vista === id && !busca) b.setAttribute('aria-current', 'true');
    const l = el('li', props, b); l.dataset.id = id; return l;
  };
  const at = idsAtencao().length;
  $('menuFixo').replaceChildren(li('todas', 'Todos', Object.keys(estado.itens).length), li('soltos', 'Sem pasta', estado.soltos.length), ...(at ? [li('atencao', 'Pedem atenção', at)] : []));
  const linhas = [], abrir = (pai, nivel) => { for (const p of filhasDe(pai)) {
    const l = li(p.id, p.nome, totalDe(p), { className: p.visivel ? '' : 'apagada', title: p.visivel ? '' : 'Oculta no app' }), tem = filhasDe(p.id).length, f = fechadas.has(p.id);
    l.style.setProperty('--nivel', nivel);
    if (tem) l.prepend(el('button', { type: 'button', className: 'seta', textContent: f ? '▸' : '▾', ariaLabel: `${f ? 'Abrir' : 'Recolher'} ${p.nome}`, onclick: () => { if (f) fechadas.delete(p.id); else fechadas.add(p.id); try { localStorage.setItem('fechadas', JSON.stringify([...fechadas])); } catch { /* sem armazenamento */ } desenharMenu(); } }));
    linhas.push(l); if (tem && !f) abrir(p.id, nivel + 1);
  } };
  abrir(null, 0); $('menu').replaceChildren(...linhas);
}
// Situação real no app, com o motivo quando não aparece
function noApp(i) {
  if (!i.publicado) return { ok: false, t: 'Escondido do app' };
  for (let p = prateleiraDe(i.id); p; p = estado.prateleiras.find((x) => x.id === p.paiId)) if (!p.visivel) return { ok: false, t: `Fora do app: a pasta "${p.nome}" está oculta` };
  if (!(i.arquivo || i.editado?.titulo || i.mostrarAssim || i.situacao === 'pronto')) return { ok: false, t: i.situacao === 'erro' ? 'Fora do app: erro ao ler o link' : 'Aparece no app quando terminar de ler' };
  return { ok: true, t: 'No app' };
}
function resumoNoApp(ids) {
  const v = ids.map((id) => estado.itens[id]).filter(Boolean).map(noApp), sim = v.filter((x) => x.ok).length, nao = v.find((x) => !x.ok);
  return ids.length === 1 ? (nao ? nao.t : 'Aparece no app') : `${sim} de ${v.length} aparecem no app${nao ? `. ${nao.t}` : ''}`;
}
function pintarCapa(d, i) { d.style.backgroundImage = i.capa ? `url("../capas/${encodeURIComponent(i.capa)}")` : ''; d.textContent = i.capa ? '' : i.titulo; }
function cartao(i, lugar) {
  const capa = el('button', { type: 'button', className: 'capa', ariaLabel: `Editar ${i.titulo}`, onclick: () => (marcados.size ? marcar(i.id) : abrirItem(i.id)) }); pintarCapa(capa, i);
  const s = i.situacao === 'fila' ? 'Na fila' : i.situacao === 'lendo' ? `Lendo${i.progresso ? ` ${i.progresso}%` : '…'}` : `${noApp(i).t}${pedeAtencao(i) && noApp(i).ok ? (i.situacao === 'erro' ? ', erro ao ler' : i.capa ? ', capa provisória' : ', sem capa') : ''}`;
  const c = el('input', { type: 'checkbox', checked: marcados.has(i.id), ariaLabel: `Selecionar ${i.titulo}`, onclick: (e) => { e.preventDefault(); setTimeout(() => marcar(i.id, e.shiftKey)); } });
  const d = el('div', { className: `item${noApp(i).ok ? '' : ' rascunho'}` }, c, el('i'), capa,
    el('button', { type: 'button', className: 't', textContent: i.titulo, title: 'Editar título', onclick: (e) => editarTitulo(e.currentTarget, i) }), el('span', { className: `s${i.situacao === 'erro' ? ' ruim' : noApp(i).ok ? ' sim' : ''}`, textContent: s }), lugar ? el('span', { className: 's', textContent: lugar }) : null);
  d.dataset.id = i.id; return d;
}
function grade(ids, prateleiraId, ordenavel, comLugar) {
  const g = el('div', { className: 'itens' }, ...ids.map((id) => cartao(estado.itens[id], comLugar ? caminhoDe(prateleiraDe(id)) || 'Sem pasta' : '')));
  g.dataset.prateleira = prateleiraId || '';
  if (ordenavel) new Sortable(g, { group: 'capas', animation: 120, delay: 180, delayOnTouchOnly: true, handle: '.capa', forceFallback: true, fallbackTolerance: 6, fallbackOnBody: true,
    onStart: () => { arrastando = true; addEventListener('pointermove', realcar); addEventListener('touchmove', realcar); }, onEnd: soltar });
  return g;
}
function cabeca(nome, n, p, ids) {
  const irmas = p ? filhasDe(p.paiId) : [], i = irmas.indexOf(p);
  return el('div', { className: 'cab' }, el('h2', { textContent: nome }, el('small', { textContent: `${n}${p && !p.visivel ? ', oculta no app' : ''}` })),
    ...(ids?.length > 1 ? [bt('Ordenar por título', async () => { const l = [...ids].sort((a, b) => naturais.compare(estado.itens[a].titulo, estado.itens[b].titulo)); if (p) p.itens = l; else estado.soltos = l; await enviarOrdem(); toast('Em ordem de título'); })] : []),
    ...(p ? [bt('Nova subpasta', async () => { const x = await perguntar(`Nova pasta dentro de "${p.nome}"`, { campo: '', ok: 'Criar' }); if (x) { vista = (await criarPrateleira(x, p.id)).id; await carregar(); } }),
      bt('↑', () => moverPrateleira(p, -1), { ariaLabel: `Subir ${nome}`, title: 'Subir', disabled: i === 0 }), bt('↓', () => moverPrateleira(p, 1), { ariaLabel: `Descer ${nome}`, title: 'Descer', disabled: i === irmas.length - 1 }),
      bt(p.visivel ? 'Ocultar' : 'Mostrar', async () => { await api(`/prateleiras/${p.id}`, 'PUT', { visivel: !p.visivel }); await carregar(); }),
      bt('Editar', () => editarPasta(p)),
      bt('Excluir', async () => { const pai = estado.prateleiras.find((x) => x.id === p.paiId); if (await perguntar(`Excluir a pasta "${p.nome}"?`, { texto: `Os quadrinhos e as subpastas não são apagados: vão para ${pai ? `"${pai.nome}"` : 'fora dela'}.`, ok: 'Excluir pasta' })) { await api(`/prateleiras/${p.id}`, 'DELETE'); vista = pai?.id || 'todas'; await carregar(); } })] : []));
}
const vazio = (t, ...f) => el('div', { className: 'vazio' }, t, ...f);
function desenharMiolo() {
  const busca = $('busca').value.trim(), alvo = $('estante'), rola = scrollY; $('titulo').replaceChildren();
  if (busca) {
    const ids = idsDaVista(); $('titulo').append(cabeca(`Resultados para "${busca}"`, ids.length));
    alvo.replaceChildren(ids.length ? grade(ids, null, false, true) : vazio('Nenhum quadrinho ou pasta com esse nome.', bt('Limpar busca', () => { $('busca').value = ''; desenhar(); })));
  } else if (vista === 'atencao') {
    const ids = idsAtencao(); $('titulo').append(cabeca('Pedem atenção', ids.length));
    alvo.replaceChildren(vazio('Links com erro, sem capa ou com capa provisória. Arraste para esta página os arquivos que você baixou: cada um vira a capa do quadrinho com o mesmo nome de arquivo. Também dá para selecionar vários e usar "Ler de novo".'), grade(ids, null, false, true));
  } else {
    const geral = vista === 'todas';
    const uma = (p) => {
      const ids = p ? p.itens : estado.soltos, subs = p ? filhasDe(p.id) : [];
      const topo = geral ? el('div', { className: 'cab' }, el('h2', { textContent: p ? caminhoDe(p) : 'Sem pasta' }, el('small', { textContent: `${ids.length}${p && !p.visivel ? ', oculta no app' : ''}` })), bt('Organizar', () => { vista = p?.id || 'soltos'; desenhar(); scrollTo(0, 0); }))
        : cabeca(p ? p.nome : 'Sem pasta', ids.length, p, ids);
      const pai = p && !geral && estado.prateleiras.find((x) => x.id === p.paiId);
      return [...(pai ? [bt(`‹ ${caminhoDe(pai)}`, () => { vista = pai.id; desenhar(); }, { className: 'liso subir' })] : []), topo,
        ...(p && !geral ? [p.descricao ? el('p', { className: 'descPasta', textContent: p.descricao }) : bt('Adicionar descrição', () => editarPasta(p, true), { className: 'liso addDesc' })] : []),
        ...(subs.length && !geral ? [el('div', { className: 'subs' }, ...subs.map((f) => { const b = bt(f.nome, () => { vista = f.id; desenhar(); scrollTo(0, 0); }); b.append(el('small', { textContent: totalDe(f) })); return b; }))] : []),
        ...(ids.length || (geral && subs.length) ? [] : [vazio('Nenhum quadrinho aqui. Arraste capas para cá ou use "Adicionar links".')]), ...(geral && !ids.length ? [] : [grade(ids, p?.id, true)])];
    };
    if (vista === 'todas') alvo.replaceChildren(...(estado.soltos.length ? uma(null) : []), ...emArvore().filter(({ p }) => p.itens.length || !filhasDe(p.id).length).flatMap(({ p }) => uma(p)), ...(estado.prateleiras.length || estado.soltos.length ? [] : [vazio('Crie uma pasta na lista e depois toque em "Adicionar links".')]));
    else alvo.replaceChildren(...uma(estado.prateleiras.find((p) => p.id === vista) || null));
  }
  scrollTo(0, rola);
}

/* ---------- arrastar ---------- */
const ponto = (e) => { const t = e.touches?.[0] || e.changedTouches?.[0] || e; return [t.clientX, t.clientY]; };
const alvoEm = (x, y) => document.elementsFromPoint(x, y).map((n) => n.closest?.('nav li')).find((l) => l && !['todas', 'atencao'].includes(l.dataset.id));
let ondeSolta = null;
function realcar(e) { const [x, y] = ponto(e); if (x === undefined) return; ondeSolta = alvoEm(x, y) || null; document.querySelectorAll('nav li.alvo').forEach((l) => l !== ondeSolta && l.classList.remove('alvo')); ondeSolta?.classList.add('alvo'); }
function soltar(ev) {
  arrastando = false; removeEventListener('pointermove', realcar); removeEventListener('touchmove', realcar);
  const id = ev.item.dataset.id, l = ondeSolta; ondeSolta = null; l?.classList.remove('alvo');
  const grupo = marcados.has(id) ? [...marcados] : [id];
  tentar(async () => {
    if (l) return moverPara(grupo, l.dataset.id === 'soltos' ? null : l.dataset.id); // soltou em cima de uma prateleira da lista
    if (ev.from !== ev.to && grupo.length > 1) return moverPara(grupo, ev.to.dataset.prateleira || null);
    for (const d of document.querySelectorAll('.itens')) { const ids = [...d.children].map((x) => x.dataset.id), p = estado.prateleiras.find((x) => x.id === d.dataset.prateleira); if (p) p.itens = ids; else estado.soltos = ids; }
    await enviarOrdem();
  });
}
async function moverPara(ids, prateleiraId) {
  await api('/itens/lote', 'POST', { ids, acao: 'mover', prateleiraId }); marcados.clear(); await carregar();
  toast(`${ids.length === 1 ? 'Movido' : `${ids.length} movidos`} para ${estado.prateleiras.find((p) => p.id === prateleiraId)?.nome || 'Sem pasta'}`);
}
async function enviarOrdem() {
  try { await api('/ordem', 'PUT', { prateleiras: estado.prateleiras.map(({ id, itens }) => ({ id, itens })), soltos: estado.soltos }); } finally { await carregar(); }
}
async function moverPrateleira(p, d) { const l = estado.prateleiras, irmas = filhasDe(p.paiId), o = irmas[irmas.indexOf(p) + d], a = l.indexOf(p), b = l.indexOf(o); [l[a], l[b]] = [l[b], l[a]]; await enviarOrdem(); }
new Sortable($('menu'), { animation: 120, filter: '.seta', preventOnFilter: false, delay: 180, delayOnTouchOnly: true, onStart: () => { arrastando = true; }, onEnd: () => { arrastando = false; tentar(async () => {
  const o = [...$('menu').children].map((l) => l.dataset.id), v = (p) => { const k = o.indexOf(p.id); return k < 0 ? 1e6 : k; }; estado.prateleiras.sort((a, b) => v(a) - v(b)); await enviarOrdem(); }); } });

/* ---------- seleção ---------- */
function marcar(id, faixa) {
  const ids = idsDaVista(), liga = !marcados.has(id);
  const a = faixa && ultimoMarcado ? ids.indexOf(ultimoMarcado) : -1, b = ids.indexOf(id);
  for (const x of a >= 0 ? ids.slice(Math.min(a, b), Math.max(a, b) + 1) : [id]) if (liga) marcados.add(x); else marcados.delete(x);
  ultimoMarcado = id; atualizarMarcas();
}
function atualizarMarcas() { document.querySelectorAll('.item').forEach((d) => { d.querySelector('input').checked = marcados.has(d.dataset.id); }); desenharLote(); }
function desenharLote() {
  $('lote').hidden = !marcados.size; $('quantos').textContent = `${marcados.size} ${marcados.size === 1 ? 'selecionado' : 'selecionados'}`;
  preencher($('loteMover'), '', true); $('loteMover').prepend(el('option', { value: '-', textContent: 'Mover para…' })); $('loteMover').value = '-';
}
$('loteMover').onchange = () => tentar(async () => {
  let v = $('loteMover').value; if (v === '-') return; const ids = [...marcados];
  if (v === '+') { const n = await perguntar('Nova pasta', { texto: 'Para criar uma dentro da outra, use barra: Histórias Brasileiras/Curupira', campo: '', ok: 'Criar e mover' }); if (!n) return desenharLote(); v = (await criarPrateleira(n)).id; }
  await moverPara(ids, v || null);
});
document.querySelectorAll('[data-acao]').forEach((b) => { b.onclick = () => tentar(async () => {
  const ids = [...marcados], n = ids.length, acao = b.dataset.acao;
  if (acao === 'excluir' && !await perguntar(`Excluir ${n} ${n === 1 ? 'quadrinho' : 'quadrinhos'}?`, { texto: 'Saem do site e do app. Os arquivos no Telegram não são afetados.', ok: 'Excluir' })) return;
  const { feitos } = await api('/itens/lote', 'POST', { ids, acao }); marcados.clear(); await carregar();
  toast({ mostrar: resumoNoApp(ids), esconder: `${feitos} ${feitos === 1 ? 'escondido' : 'escondidos'} do app`, reler: `Lendo ${feitos} de novo`, excluir: `${feitos} ${feitos === 1 ? 'excluído' : 'excluídos'}` }[acao]);
}); });
$('loteTodos').onclick = () => { idsDaVista().forEach((id) => marcados.add(id)); atualizarMarcas(); };
$('loteLimpar').onclick = () => { marcados.clear(); atualizarMarcas(); };

/* ---------- edição rápida do título ---------- */
function editarTitulo(botao, i) {
  const c = el('textarea', { value: i.titulo, maxLength: 200, rows: 3, ariaLabel: 'Título' }); let feito = false; arrastando = true;
  const fim = (salvar) => { if (feito) return; feito = true; arrastando = false; const v = c.value.replace(/\s+/g, ' ').trim();
    if (salvar && v && v !== i.titulo) tentar(async () => { await api(`/itens/${i.id}`, 'PUT', { titulo: v }); await carregar(); }); else c.replaceWith(botao); };
  c.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); fim(true); } else if (e.key === 'Escape') fim(false); };
  c.onblur = () => fim(true); botao.replaceWith(c); c.focus(); c.select();
}

/* ---------- prateleiras e links ---------- */
async function criarPrateleira(caminho, paiId = null) { // aceita "Histórias Brasileiras/Curupira" e aproveita as que já existem
  let p = null;
  for (const nome of caminho.split('/').map((x) => x.trim()).filter(Boolean)) {
    const pai = p?.id || paiId; p = filhasDe(pai).find((x) => chave(x.nome) === chave(nome));
    if (!p) { p = await api('/prateleiras', 'POST', { nome, paiId: pai }); estado.prateleiras.push(p); }
  }
  if (!p) throw new Error('Dê um nome para a pasta.');
  return p;
}
let pastaAtual;
function editarPasta(p, naDescricao) {
  pastaAtual = p; $('fNome').value = p.nome; $('fDescricao').value = p.descricao || ''; $('fErro').textContent = '';
  const fora = new Set(dentroDe(p.id)); // não pode entrar nela mesma
  $('fPai').replaceChildren(el('option', { value: '', textContent: 'Nenhuma (fica na lista principal)' }), ...emArvore().filter(({ p: x }) => !fora.has(x.id)).map(({ p: x }) => el('option', { value: x.id, textContent: caminhoDe(x) })));
  $('fPai').value = p.paiId || ''; $('dlgPasta').showModal(); if (naDescricao) $('fDescricao').focus();
}
$('formPasta').onsubmit = async (e) => { e.preventDefault(); try {
  await api(`/prateleiras/${pastaAtual.id}`, 'PUT', { nome: $('fNome').value, descricao: $('fDescricao').value, paiId: $('fPai').value || null }); $('dlgPasta').close(); await carregar();
} catch (x) { $('fErro').textContent = x.message; } };
$('busca').oninput = desenhar;
$('novaPrateleira').onsubmit = (e) => { e.preventDefault(); tentar(async () => { const n = $('nomeNova').value.trim(); if (!n) return $('nomeNova').focus(); vista = (await criarPrateleira(n)).id; $('nomeNova').value = ''; $('busca').value = ''; await carregar(); }); };
$('btAdicionar').onclick = () => { preencher($('destino'), estado.prateleiras.some((p) => p.id === vista) ? vista : '', true); $('destinoNova').hidden = true; $('resultado').replaceChildren(); $('dlgAdicionar').showModal(); $('links').focus(); };
$('destino').onchange = () => { $('destinoNova').hidden = $('destino').value !== '+'; if (!$('destinoNova').hidden) $('destinoNova').focus(); };
$('importar').onsubmit = async (ev) => {
  ev.preventDefault();
  try {
    let p = $('destino').value;
    if (p === '+') { const n = $('destinoNova').value.trim(); if (!n) throw new Error('Dê um nome para a nova pasta.'); p = (await criarPrateleira(n)).id; }
    const d = await api('/importar', 'POST', { links: $('links').value, prateleiraId: p || null, publicar: $('publicar').checked });
    $('links').value = d.recusados.filter((r) => !r.motivo.includes('já está')).map((r) => r.link).join('\n');
    if (d.criados.length) { vista = p || 'soltos'; $('busca').value = ''; }
    await carregar();
    if (!d.recusados.length) { $('dlgAdicionar').close(); toast(`${d.criados.length} ${d.criados.length === 1 ? 'link adicionado' : 'links adicionados'}`); return; }
    preencher($('destino'), p, true); $('destinoNova').hidden = true;
    $('resultado').replaceChildren(`${d.criados.length} ${d.criados.length === 1 ? 'adicionado' : 'adicionados'}. Ficaram de fora:`, el('ul', {}, ...d.recusados.map((r) => el('li', { textContent: `${r.link}: ${r.motivo}` }))));
  } catch (e) { $('resultado').textContent = e.message; }
};
function perguntar(titulo, { campo, texto = '', ok, aviso }) {
  $('dlgPergunta').querySelector('.fecha').hidden = Boolean(aviso);
  $('pTitulo').textContent = titulo; $('pTexto').textContent = texto; $('pTexto').hidden = !texto; $('pOk').textContent = ok;
  $('pCampo').hidden = campo === undefined; $('pCampo').value = campo ?? '';
  const d = $('dlgPergunta'); d.returnValue = ''; d.showModal();
  return new Promise((res) => { d.onclose = () => res(d.returnValue !== 'ok' ? null : campo === undefined ? true : $('pCampo').value.trim() || null); });
}
document.querySelectorAll('.fecha').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });

/* ---------- Telegram ---------- */
$('btTelegram').onclick = () => tentar(async () => { telaTelegram(await api('/telegram')); $('dlgTelegram').showModal(); });
$('dlgTelegram').onclose = () => { $('tg').replaceChildren(); };
function telaTelegram(s) {
  const erro = el('p', { className: 'erro', role: 'alert', textContent: s.erro || '' });
  const fechar = () => bt('Fechar', () => $('dlgTelegram').close());
  const form = (campos, ok, enviar, ...antes) => {
    const b = el('button', { className: 'cheio', textContent: ok });
    return el('form', { onsubmit: async (e) => { e.preventDefault(); b.disabled = true; b.textContent = 'Aguarde…'; erro.textContent = '';
      try { const r = await enviar(); if (r.etapa === 'pronto') { await carregar(); toast('Telegram vinculado. Relendo as capas que faltavam.'); telaTelegram(await api('/telegram')); } else telaTelegram(r); }
      catch (x) { erro.textContent = x.message; b.disabled = false; b.textContent = ok; } } }, ...antes, ...campos, erro,
    el('div', { className: 'acoes' }, el('span'), bt('Cancelar', async () => { await api('/telegram/cancelar', 'POST'); $('dlgTelegram').close(); }), b));
  };
  const campo = (rotulo, props) => { const i = el('input', { required: true, autocomplete: 'off', ...props }); return [el('label', {}, rotulo, i), i]; };
  let tela;
  if (s.etapa === 'codigo') {
    const [l, i] = campo('Código', { inputMode: 'numeric', autocomplete: 'one-time-code' });
    tela = form([l], 'Confirmar', () => api('/telegram/responder', 'POST', { tipo: 'codigo', valor: i.value }), el('p', { textContent: s.viaApp === false ? 'O Telegram mandou um código por SMS.' : 'O Telegram mandou um código em uma mensagem dentro do próprio aplicativo.' }));
  } else if (s.etapa === 'senha') {
    const [l, i] = campo('Senha da verificação em duas etapas', { type: 'password' });
    tela = form([l], 'Confirmar', () => api('/telegram/responder', 'POST', { tipo: 'senha', valor: i.value }), el('p', { textContent: 'Sua conta tem verificação em duas etapas. A senha é usada só agora e não fica guardada.' }));
  } else if (s.vinculada) {
    tela = el('div', {}, el('p', { textContent: `Conta vinculada${s.conta ? `: ${s.conta}` : ''}. As capas vêm da primeira página, e canais privados dos quais ela participa também funcionam.` }), erro,
      el('div', { className: 'acoes' }, bt('Desvincular', async () => { if (await perguntar('Desvincular o Telegram?', { texto: 'O que já está na biblioteca continua. Links novos ficam só com os dados públicos.', ok: 'Desvincular' })) { await api('/telegram/desvincular', 'POST'); await carregar(); telaTelegram(await api('/telegram')); } }, { className: 'perigo' }), el('span'), fechar()));
  } else {
    const [l1, a] = campo('api_id', { inputMode: 'numeric' }), [l2, b] = campo('api_hash', {}), [l3, c] = campo('Seu telefone no Telegram, com DDD', { type: 'tel', placeholder: '21 99999-9999' });
    tela = form([l1, l2, l3], 'Receber código', () => api('/telegram/iniciar', 'POST', { apiId: a.value, apiHash: b.value, telefone: c.value }),
      el('ol', {}, el('li', {}, 'Abra ', el('a', { href: 'https://my.telegram.org/apps', target: '_blank', rel: 'noopener', textContent: 'my.telegram.org' }), ' e entre com seu telefone.'), el('li', { textContent: 'Em "API development tools", crie um app com qualquer nome.' }), el('li', { textContent: 'Copie o api_id e o api_hash para cá. É só uma vez.' })));
  }
  $('tg').replaceChildren(tela); tela.querySelector('input')?.focus();
}

/* ---------- edição completa ---------- */
let atual;
const tam = (b) => (b ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : '');
function abrirItem(id) {
  const i = atual = estado.itens[id]; pintarCapa($('dCapa'), i);
  $('dTitulo').value = i.titulo; $('dDescricao').value = i.descricao; $('dLink').value = i.link; $('dPublicado').checked = i.publicado;
  preencher($('dPrateleira'), prateleiraDe(id)?.id);
  $('dMeta').textContent = [i.arquivo, tam(i.tamanho)].filter(Boolean).join(', '); $('dNoApp').textContent = noApp(i).ok ? 'Agora: aparece no app.' : `Agora: ${noApp(i).t.replace(/^./, (x) => x.toLowerCase())}.`; $('dErro').textContent = i.aviso || ''; $('dArquivo').value = '';
  $('dlgItem').showModal();
}
const noDialogo = async (f) => { try { await f(); } catch (e) { $('dErro').textContent = e.message; } };
$('dArquivo').onchange = () => noDialogo(async () => { const f = $('dArquivo').files[0]; $('dArquivo').value = ''; if (f) await soltarArquivos([f], atual.id); });

/* ---------- capa a partir do arquivo baixado ---------- */
const IMG = /^image\//;
async function capaPara(id, f) { // imagem vai direto; quadrinho: só a primeira página, lida aqui no navegador
  const corpo = IMG.test(f.type) ? f : await (await capaJs()).capaDoArquivo(f);
  return api(`/itens/${id}/capa`, 'POST', corpo);
}
async function soltarArquivos(fs, alvo) {
  if (alvo) {
    toast('Lendo a primeira página…');
    const i = await capaPara(alvo, fs[0]);
    if ($('dlgItem').open && atual?.id === alvo) { pintarCapa($('dCapa'), i); $('dErro').textContent = ''; }
    await carregar(); toast(`Capa de "${i.titulo}" atualizada`); return;
  }
  const { casar } = await capaJs(), itens = Object.values(estado.itens), sem = [], falhas = []; let ok = 0;
  for (const [n, f] of fs.entries()) {
    const i = IMG.test(f.type) ? null : casar(f, itens);
    if (!i) { sem.push(f.name); continue; }
    toast(`Tirando capa ${n + 1} de ${fs.length}…`);
    try { await capaPara(i.id, f); ok++; } catch (e) { falhas.push(`${f.name}: ${e.message}`); }
  }
  await carregar();
  const titulo = `${ok} ${ok === 1 ? 'capa atualizada' : 'capas atualizadas'}`;
  if (!sem.length && !falhas.length) return toast(titulo);
  $('toast').textContent = '';
  await perguntar(titulo, { ok: 'Entendi', aviso: true, texto: [...(sem.length ? [`Nenhum quadrinho com o mesmo nome de arquivo:\n${sem.join('\n')}\nSolte esses em cima da capa certa.`] : []), ...falhas].join('\n\n') });
}
const comArquivo = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
let entradas = 0, sobre = null;
const limparSolta = () => { entradas = 0; $('soltar').hidden = true; sobre?.classList.remove('solta'); sobre = null; $('dlgItem').classList.remove('solta'); };
addEventListener('dragenter', (e) => { if (comArquivo(e) && !$('painel').hidden) { entradas++; $('soltar').hidden = $('dlgItem').open; $('dlgItem').classList.toggle('solta', $('dlgItem').open); } });
addEventListener('dragleave', (e) => { if (comArquivo(e) && --entradas <= 0) limparSolta(); });
addEventListener('dragover', (e) => {
  if (!comArquivo(e) || $('painel').hidden) return; e.preventDefault();
  const it = document.querySelector('dialog[open]') ? null : e.target.closest?.('.item');
  if (it !== sobre) { sobre?.classList.remove('solta'); sobre = it; it?.classList.add('solta'); }
});
addEventListener('drop', (e) => {
  if (!comArquivo(e)) return; e.preventDefault();
  const alvoItem = sobre?.dataset.id; limparSolta();
  const fs = [...e.dataTransfer.files], aberto = document.querySelector('dialog[open]');
  if (!fs.length || $('painel').hidden || (aberto && aberto !== $('dlgItem'))) return;
  const alvo = aberto ? atual.id : alvoItem;
  if (aberto) noDialogo(() => soltarArquivos(fs.slice(0, 1), alvo)); else tentar(() => soltarArquivos(fs, alvo));
});
$('formItem').onsubmit = (ev) => { ev.preventDefault(); noDialogo(async () => {
  await api(`/itens/${atual.id}`, 'PUT', { titulo: $('dTitulo').value, descricao: $('dDescricao').value, link: $('dLink').value, publicado: $('dPublicado').checked, mostrarAssim: true, prateleiraId: $('dPrateleira').value || null });
  const id = atual.id; $('dlgItem').close(); await carregar(); toast(`Salvo. ${resumoNoApp([id])}`);
}); };
$('dReler').onclick = async () => { if (await perguntar('Ler do Telegram de novo?', { texto: 'Título, descrição e capa voltam para os automáticos.', ok: 'Ler de novo' })) noDialogo(async () => { await api(`/itens/${atual.id}/reler`, 'POST', {}); $('dlgItem').close(); await carregar(); }); };
$('dExcluir').onclick = async () => { if (await perguntar(`Excluir "${atual.titulo}"?`, { texto: 'Ele sai do site e do app. O arquivo no Telegram não é afetado.', ok: 'Excluir' })) noDialogo(async () => { await api(`/itens/${atual.id}`, 'DELETE'); $('dlgItem').close(); await carregar(); }); };
carregar().catch(() => mostrarLogin());
