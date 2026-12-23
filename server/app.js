import express from 'express';
import { rateLimit } from 'express-rate-limit';
import path from 'node:path';
import { createHmac, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { abrirStore } from './store.js';
import { lerLink } from './telegram.js';
import { capaDeImagem } from './capa.js';

const publico = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const DIAS = 30;

export function criarApp({ dados, senha, segredo, telegram, adminExterno = true, portaSegura = 0 }) {
  const store = abrirStore(dados);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  /* ---------- sessão do admin ---------- */
  const chave = createHash('sha256').update(`${segredo}|${senha}`).digest(); // trocar a senha derruba as sessões
  const assinar = (t) => createHmac('sha256', chave).update(t).digest('base64url');
  const iguais = (a, b) => { const x = createHash('sha256').update(a).digest(), y = createHash('sha256').update(b).digest(); return timingSafeEqual(x, y); };
  const logado = (req) => {
    const c = /(?:^|;\s*)gib_adm=([^;]+)/.exec(req.headers.cookie || '')?.[1];
    if (!c) return false;
    const [exp, rnd, sig] = c.split('.');
    return Boolean(sig) && iguais(sig, assinar(`${exp}.${rnd}`)) && Number(exp) > Date.now();
  };
  const cookie = (req, res, valor, idade) => res.cookie('gib_adm', valor, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: idade, path: '/api/admin' });

  /* ---------- parte pública: o que o aplicativo lê ---------- */
  app.get('/health', (_q, r) => r.json({ ok: true, app: 'gibiteca' }));
  // Admin: na própria máquina ou por conexão criptografada. De fora, por http, vai para a porta segura.
  const daCasa = (q) => q.secure || /^(::ffff:)?127\.|^::1$/.test(q.ip || '');
  app.use(['/admin', '/api/admin'], (q, r, n) => {
    const diretoSeguro = q.socket.encrypted; // porta própria: só existe quando o acesso de fora está ligado
    if (diretoSeguro ? adminExterno : daCasa(q)) return n();
    if (adminExterno && portaSegura && q.method === 'GET' && q.baseUrl === '/admin') return r.redirect(`https://${q.hostname}:${portaSegura}/admin/`);
    r.status(403).type('text').send('O admin só abre dentro da VPS. Para liberar, use o Painel Gibimania (opção 6).');
  });
  app.use(['/api/catalogo', '/capas'], (_q, r, n) => { r.set('Access-Control-Allow-Origin', '*'); n(); });
  app.get('/api/catalogo', (_q, r) => { r.set('Cache-Control', 'no-cache'); r.json(store.catalogoPublico()); });
  app.use('/capas', express.static(store.pastaCapas, { maxAge: '30d', immutable: true, index: false }));
  app.use('/app', express.static(path.join(publico, 'app'), { setHeaders: (r) => r.set('Cache-Control', 'no-cache') }));
  // arquivos de apoio do leitor de PDF: vêm da dependência, para não pesar no repositório
  app.use('/app/pdf', express.static(path.join(path.dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json')))), { index: false }));
  app.use('/admin', express.static(path.join(publico, 'admin'), { setHeaders: (r) => r.set('Cache-Control', 'no-cache') }));
  app.get('/', (_q, r) => r.redirect('/app/'));

  /* ---------- admin ---------- */
  const adm = express.Router();
  adm.use((q, r, n) => { // bloqueia envio vindo de outro site
    r.set('Cache-Control', 'no-store');
    if (q.method !== 'GET' && q.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(q.headers['sec-fetch-site']))
      return r.status(403).json({ erro: 'Origem não permitida' });
    n();
  });
  adm.use(express.json({ limit: '2mb' }));
  adm.post('/login', rateLimit({ windowMs: 15 * 60e3, limit: 10, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false,
    message: { erro: 'Muitas tentativas. Aguarde 15 minutos.' } }), (q, r) => {
    if (typeof q.body?.senha !== 'string' || !iguais(q.body.senha, senha)) return r.status(401).json({ erro: 'Senha incorreta' });
    const t = `${Date.now() + DIAS * 864e5}.${randomBytes(12).toString('base64url')}`;
    cookie(q, r, `${t}.${assinar(t)}`, DIAS * 864e5);
    r.json({ ok: true });
  });
  adm.post('/logout', (q, r) => { cookie(q, r, '', 0); r.json({ ok: true }); });
  adm.use((q, r, n) => (logado(q) ? n() : r.status(401).json({ erro: 'Entre novamente' })));

  const str = (v, max, nome, obrig) => {
    if (typeof v !== 'string') throw Object.assign(new Error(`${nome} inválido`), { status: 400 });
    v = v.trim().slice(0, max);
    if (obrig && !v) throw Object.assign(new Error(`Preencha: ${nome}`), { status: 400 });
    return v;
  };
  const pasta = (v) => (typeof v === 'string' && v ? v : null);
  const progresso = new Map();

  adm.get('/estado', (_q, r) => {
    const { prateleiras, itens, soltos } = store.tudo();
    r.json({ prateleiras, soltos, telegram: telegram.configurado,
      itens: Object.fromEntries(Object.entries(itens).map(([k, v]) => [k, { ...v, progresso: progresso.get(k) }])) });
  });
  adm.post('/prateleiras', (q, r) => r.status(201).json(store.criarPrateleira(str(q.body?.nome, 80, 'nome da pasta', true), pasta(q.body?.paiId))));
  adm.put('/prateleiras/:id', (q, r) => {
    const d = {};
    if (q.body?.nome !== undefined) d.nome = str(q.body.nome, 80, 'nome da pasta', true);
    if (q.body?.descricao !== undefined) d.descricao = str(q.body.descricao, 4000, 'descrição');
    if (q.body?.paiId !== undefined) d.paiId = pasta(q.body.paiId);
    if (q.body?.visivel !== undefined) d.visivel = q.body.visivel === true;
    r.json(store.editarPrateleira(q.params.id, d));
  });
  adm.delete('/prateleiras/:id', (q, r) => { store.excluirPrateleira(q.params.id); r.json({ ok: true }); });
  adm.put('/ordem', (q, r) => { store.ordenar(q.body || {}); r.json({ ok: true }); });

  /* fila: um link por vez, para não estourar o limite do Telegram */
  const fila = []; let rodando = false;
  async function processar() {
    if (rodando) return; rodando = true;
    while (fila.length) {
      const id = fila.shift();
      try {
        const i = store.item(id);
        store.atualizarItem(id, { situacao: 'lendo', aviso: null });
        const d = await telegram.buscar(lerLink(i.link), (p) => progresso.set(id, p));
        const atual = store.item(id); // pode ter sido editado ou excluído enquanto baixava
        const novo = { situacao: 'pronto', aviso: d.aviso, arquivo: d.arquivo, tamanho: d.tamanho };
        if (!atual.editado.titulo) novo.titulo = d.titulo;
        if (!atual.editado.descricao) novo.descricao = d.descricao.slice(0, 4000);
        if (d.capa && !atual.editado.capa) store.trocarCapa(id, d.capa);
        store.atualizarItem(id, novo);
      } catch (e) {
        try { store.atualizarItem(id, { situacao: 'erro', aviso: e.message }); } catch { /* excluído */ }
      }
      progresso.delete(id);
    }
    rodando = false;
  }
  const enfileirar = (id) => { if (!fila.includes(id)) fila.push(id); processar(); };
  // retoma o que ficou pela metade se o servidor reiniciou
  for (const i of Object.values(store.tudo().itens)) if (i.situacao === 'fila' || i.situacao === 'lendo') enfileirar(i.id);

  adm.post('/importar', (q, r) => {
    const linhas = str(q.body?.links, 200000, 'links', true).split(/\s+/).filter(Boolean).slice(0, 500);
    const criados = [], recusados = [];
    for (const l of linhas) {
      const alvo = lerLink(l);
      if (!alvo) { recusados.push({ link: l, motivo: 'não é link de mensagem do Telegram' }); continue; }
      if (store.porLink(alvo.link)) { recusados.push({ link: l, motivo: 'já está na biblioteca' }); continue; }
      const i = store.criarItem({ link: alvo.link, titulo: `${alvo.canal} ${alvo.msg}`, publicado: q.body.publicar !== false }, q.body.prateleiraId || null);
      criados.push(i.id); enfileirar(i.id);
    }
    r.status(201).json({ criados, recusados });
  });
  adm.put('/itens/:id', (q, r) => {
    const i = store.item(q.params.id), b = q.body || {}, d = {}, editado = { ...i.editado };
    if (b.titulo !== undefined) { d.titulo = str(b.titulo, 200, 'título', true); if (d.titulo !== i.titulo) editado.titulo = true; }
    if (b.descricao !== undefined) { d.descricao = str(b.descricao, 4000, 'descrição'); if (d.descricao !== i.descricao) editado.descricao = true; }
    if (b.publicado !== undefined) { d.publicado = b.publicado === true; if (b.mostrarAssim === true && d.publicado) d.mostrarAssim = true; }
    if (b.link !== undefined) {
      const alvo = lerLink(str(b.link, 500, 'link', true));
      if (!alvo) return r.status(400).json({ erro: 'Use um link de mensagem do Telegram, como https://t.me/canal/123' });
      const outro = store.porLink(alvo.link);
      if (outro && outro.id !== i.id) return r.status(409).json({ erro: 'Esse link já está em outro quadrinho' });
      d.link = alvo.link;
    }
    if (b.prateleiraId !== undefined) store.moverItem(i.id, b.prateleiraId || null);
    r.json(store.atualizarItem(i.id, { ...d, editado }));
  });
  adm.delete('/itens/:id', (q, r) => { store.excluirItem(q.params.id); r.json({ ok: true }); });
  adm.post('/itens/:id/capa', express.raw({ type: ['image/*', 'application/octet-stream'], limit: '25mb' }), async (q, r) => {
    store.item(q.params.id);
    let jpg;
    try { jpg = await capaDeImagem(q.body); } catch { return r.status(400).json({ erro: 'Não consegui ler essa imagem' }); }
    const i = store.trocarCapa(q.params.id, jpg);
    r.json(store.atualizarItem(i.id, { editado: { ...i.editado, capa: true }, aviso: null }));
  });
  adm.post('/itens/lote', (q, r) => { // uma ação em vários de uma vez
    const { ids, acao, prateleiraId } = q.body || {};
    if (!Array.isArray(ids) || !ids.length || ids.length > 5000) return r.status(400).json({ erro: 'Selecione pelo menos um quadrinho' });
    const existem = ids.filter((id) => typeof id === 'string' && Object.hasOwn(store.tudo().itens, id));
    const f = { mover: (id) => store.moverItem(id, prateleiraId || null), mostrar: (id) => store.atualizarItem(id, { publicado: true, mostrarAssim: true }), esconder: (id) => store.atualizarItem(id, { publicado: false }),
      excluir: (id) => store.excluirItem(id), reler: (id) => { store.atualizarItem(id, { situacao: 'fila', aviso: null }); enfileirar(id); } }[Object.hasOwn({ mover: 1, mostrar: 1, esconder: 1, excluir: 1, reler: 1 }, acao) ? acao : ''];
    if (!f) return r.status(400).json({ erro: 'Ação inválida' });
    store.juntar(() => existem.forEach(f)); r.json({ feitos: existem.length });
  });

  /* vinculação do Telegram */
  const limite = rateLimit({ windowMs: 15 * 60e3, limit: 30, standardHeaders: true, legacyHeaders: false, message: { erro: 'Muitas tentativas. Aguarde 15 minutos.' } });
  adm.get('/telegram', (_q, r) => r.json(telegram.situacao()));
  adm.post('/telegram/iniciar', limite, async (q, r) => r.json(await telegram.iniciar(q.body || {})));
  adm.post('/telegram/responder', limite, async (q, r) => r.json(await telegram.responder(q.body?.tipo === 'senha' ? 'senha' : 'codigo', q.body?.valor)));
  adm.post('/telegram/cancelar', (_q, r) => { telegram.cancelar(); r.json({ ok: true }); });
  adm.post('/telegram/desvincular', async (_q, r) => { await telegram.desvincular(); r.json({ ok: true }); });
  telegram.aoVincular?.(() => { // com a conta nova, tenta de novo o que ficou com erro ou sem capa boa
    for (const i of Object.values(store.tudo().itens)) if (!i.editado.capa && (i.situacao === 'erro' || i.aviso)) { store.atualizarItem(i.id, { situacao: 'fila', aviso: null }); enfileirar(i.id); }
  });

  adm.post('/itens/:id/reler', (q, r) => { // volta para capa, título e descrição automáticos
    store.atualizarItem(q.params.id, { situacao: 'fila', aviso: null, editado: {} });
    enfileirar(q.params.id); r.json({ ok: true });
  });
  app.use('/api/admin', adm);

  app.use((_q, r) => r.status(404).json({ erro: 'Não encontrado' }));
  app.use((e, _q, r, _n) => {
    const s = e.status || 500;
    if (s >= 500) console.error(e);
    r.status(s).json({ erro: s >= 500 ? 'Erro no servidor' : e.type === 'entity.too.large' ? 'Arquivo grande demais' : e.message });
  });
  return app;
}
