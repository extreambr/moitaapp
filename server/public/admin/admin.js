const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...filhos) => { const e = Object.assign(document.createElement(tag), props); e.append(...filhos); return e; };
let estado, arrastando = false, relogio;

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
const tentar = async (f) => { try { await f(); } catch (e) { toast(e.message); } };
function mostrarLogin() { clearTimeout(relogio); $('painel').hidden = true; $('login').hidden = false; $('senha').focus(); }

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
  estado = novo;
  $('login').hidden = true; $('painel').hidden = false; $('avisoTelegram').hidden = estado.telegram;
  desenhar();
  if (Object.values(estado.itens).some((i) => ['fila', 'lendo'].includes(i.situacao))) relogio = setTimeout(() => tentar(carregar), 2000);
}

function preencherSelect(s, valor) {
  s.replaceChildren(el('option', { value: '', textContent: 'Sem prateleira' }), ...estado.prateleiras.map((p) => el('option', { value: p.id, textContent: p.nome })));
  s.value = valor ?? ''; if (s.selectedIndex < 0) s.value = '';
}
function pintarCapa(d, i) {
  d.style.backgroundImage = i.capa ? `url("../capas/${encodeURIComponent(i.capa)}")` : '';
  d.textContent = i.capa ? '' : i.titulo;
}
function cartao(i) {
  const capa = el('span', { className: 'capa' }); pintarCapa(capa, i);
  const s = i.situacao === 'fila' ? 'Na fila' : i.situacao === 'lendo' ? `Lendo${i.progresso ? ` ${i.progresso}%` : '…'}`
    : i.situacao === 'erro' ? 'Erro ao ler' : !i.publicado ? 'Escondido do app' : i.aviso ? 'Ver aviso' : '';
  const b = el('button', { className: `item${i.publicado ? '' : ' rascunho'}`, onclick: () => abrirItem(i.id) }, capa,
    el('span', { className: 't', textContent: i.titulo }), el('span', { className: `s${i.situacao === 'erro' ? ' ruim' : ''}`, textContent: s }));
  b.dataset.id = i.id; return b;
}
function desenhar() {
  const q = $('busca').value.trim().toLowerCase();
  preencherSelect($('destino'), $('destino').value);
  const bloco = (p, ids, i) => {
    const itens = el('div', { className: 'itens' }, ...ids.map((id) => estado.itens[id]).filter((x) => x && x.titulo.toLowerCase().includes(q)).map(cartao));
    itens.dataset.prateleira = p?.id || '';
    const h = el('h2', { textContent: p ? p.nome : 'Sem prateleira' }, el('small', { textContent: `${ids.length}${p && !p.visivel ? ', oculta' : ''}` }));
    const topo = el('div', {}, h);
    if (p) {
      const bt = (t, rotulo, f, off) => el('button', { textContent: t, title: rotulo, ariaLabel: `${rotulo}: ${p.nome}`, onclick: () => tentar(f), disabled: !!off });
      topo.append(
        bt('↑', 'Subir', () => moverPrateleira(i, -1), i === 0), bt('↓', 'Descer', () => moverPrateleira(i, 1), i === estado.prateleiras.length - 1),
        bt(p.visivel ? 'Ocultar' : 'Mostrar', p.visivel ? 'Ocultar do app' : 'Mostrar no app', async () => { await api(`/prateleiras/${p.id}`, 'PUT', { visivel: !p.visivel }); await carregar(); }),
        bt('Renomear', 'Renomear', async () => { const n = await perguntar('Renomear prateleira', { campo: p.nome, ok: 'Salvar' }); if (n) { await api(`/prateleiras/${p.id}`, 'PUT', { nome: n }); await carregar(); } }),
        bt('Excluir', 'Excluir', async () => { if (await perguntar(`Excluir "${p.nome}"?`, { texto: 'Os quadrinhos dela não são apagados: vão para "Sem prateleira".', ok: 'Excluir prateleira' })) { await api(`/prateleiras/${p.id}`, 'DELETE'); await carregar(); } }));
    }
    if (!q) new Sortable(itens, { group: 'capas', animation: 120, delay: 180, delayOnTouchOnly: true,
      onStart: () => { arrastando = true; }, onEnd: () => { arrastando = false; tentar(salvarOrdem); } });
    return el('section', { className: `prateleira${p && !p.visivel ? ' oculta' : ''}` }, topo, itens);
  };
  $('estante').replaceChildren(...(estado.soltos.length || !estado.prateleiras.length ? [bloco(null, estado.soltos)] : []), ...estado.prateleiras.map((p, i) => bloco(p, p.itens, i)));
}
async function salvarOrdem() {
  for (const d of document.querySelectorAll('.itens')) {
    const ids = [...d.children].map((x) => x.dataset.id), p = estado.prateleiras.find((x) => x.id === d.dataset.prateleira);
    if (p) p.itens = ids; else estado.soltos = ids;
  }
  await enviarOrdem();
}
async function enviarOrdem() {
  try { await api('/ordem', 'PUT', { prateleiras: estado.prateleiras.map(({ id, itens }) => ({ id, itens })), soltos: estado.soltos }); }
  finally { await carregar(); }
}
async function moverPrateleira(i, d) {
  const l = estado.prateleiras; [l[i], l[i + d]] = [l[i + d], l[i]]; await enviarOrdem();
}

$('busca').oninput = desenhar;
$('novaPrateleira').onclick = () => tentar(async () => {
  const n = await perguntar('Nova prateleira', { campo: '', ok: 'Criar' });
  if (n) { await api('/prateleiras', 'POST', { nome: n }); await carregar(); }
});
$('importar').onsubmit = (ev) => { ev.preventDefault(); tentar(async () => {
  const d = await api('/importar', 'POST', { links: $('links').value, prateleiraId: $('destino').value || null, publicar: $('publicar').checked });
  $('resultado').replaceChildren(`${d.criados.length} ${d.criados.length === 1 ? 'link adicionado' : 'links adicionados'}.`);
  if (d.recusados.length) $('resultado').append(` ${d.recusados.length} ${d.recusados.length === 1 ? 'ficou' : 'ficaram'} de fora:`, el('ul', {}, ...d.recusados.map((r) => el('li', { textContent: `${r.link}: ${r.motivo}` }))));
  $('links').value = d.recusados.filter((r) => !r.motivo.includes('já está')).map((r) => r.link).join('\n');
  await carregar();
}); };

function perguntar(titulo, { campo, texto = '', ok }) {
  $('pTitulo').textContent = titulo; $('pTexto').textContent = texto; $('pTexto').hidden = !texto; $('pOk').textContent = ok;
  $('pCampo').hidden = campo === undefined; $('pCampo').value = campo ?? '';
  const d = $('dlgPergunta'); d.returnValue = ''; d.showModal();
  return new Promise((res) => { d.onclose = () => res(d.returnValue !== 'ok' ? null : campo === undefined ? true : $('pCampo').value.trim() || null); });
}
document.querySelectorAll('.fecha').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });

let atual;
const tam = (b) => (b ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : '');
function abrirItem(id) {
  const i = atual = estado.itens[id];
  pintarCapa($('dCapa'), i);
  $('dTitulo').value = i.titulo; $('dDescricao').value = i.descricao; $('dLink').value = i.link; $('dPublicado').checked = i.publicado;
  preencherSelect($('dPrateleira'), estado.prateleiras.find((p) => p.itens.includes(id))?.id);
  $('dMeta').textContent = [i.arquivo, tam(i.tamanho)].filter(Boolean).join(', ');
  $('dErro').textContent = i.aviso || ''; $('dArquivo').value = '';
  $('dlgItem').showModal();
}
const noDialogo = async (f) => { try { await f(); } catch (e) { $('dErro').textContent = e.message; } };
$('dArquivo').onchange = () => noDialogo(async () => {
  const f = $('dArquivo').files[0]; if (!f) return;
  const i = await api(`/itens/${atual.id}/capa`, 'POST', f);
  pintarCapa($('dCapa'), i); $('dErro').textContent = ''; carregar();
});
$('formItem').onsubmit = (ev) => { ev.preventDefault(); noDialogo(async () => {
  await api(`/itens/${atual.id}`, 'PUT', { titulo: $('dTitulo').value, descricao: $('dDescricao').value, link: $('dLink').value, publicado: $('dPublicado').checked, prateleiraId: $('dPrateleira').value || null });
  $('dlgItem').close(); await carregar();
}); };
$('dReler').onclick = async () => {
  if (await perguntar('Ler do Telegram de novo?', { texto: 'Título, descrição e capa voltam para os automáticos.', ok: 'Ler de novo' })) noDialogo(async () => { await api(`/itens/${atual.id}/reler`, 'POST', {}); $('dlgItem').close(); await carregar(); });
};
$('dExcluir').onclick = async () => {
  if (await perguntar(`Excluir "${atual.titulo}"?`, { texto: 'Ele sai do site e do app. O arquivo no Telegram não é afetado.', ok: 'Excluir' })) noDialogo(async () => { await api(`/itens/${atual.id}`, 'DELETE'); $('dlgItem').close(); await carregar(); });
};
carregar().catch(() => mostrarLogin());
