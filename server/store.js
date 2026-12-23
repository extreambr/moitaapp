// Guarda o catálogo em um único arquivo JSON (gravação atômica + cópia .bak).
// Só ficam aqui: link, título, descrição, capa e metadados. Nunca o quadrinho.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const VAZIO = { versao: 1, atualizadoEm: null, prateleiras: [], itens: {}, soltos: [] };

export function abrirStore(pasta) {
  fs.mkdirSync(path.join(pasta, 'capas'), { recursive: true });
  const arquivo = path.join(pasta, 'catalogo.json');
  let db = structuredClone(VAZIO);
  if (fs.existsSync(arquivo)) {
    // Se o arquivo estiver corrompido, melhor parar com erro do que começar vazio e sobrescrever.
    try { db = { ...db, ...JSON.parse(fs.readFileSync(arquivo, 'utf8')) }; }
    catch (e) { throw new Error(`Não consegui ler ${arquivo} (${e.message}). Há uma cópia em ${arquivo}.bak`); }
  }

  let adiar = false;
  function gravar() {
    if (adiar) return;
    db.atualizadoEm = new Date().toISOString();
    const tmp = arquivo + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    if (fs.existsSync(arquivo)) fs.copyFileSync(arquivo, arquivo + '.bak');
    fs.renameSync(tmp, arquivo);
  }

  const erro = (status, msg) => Object.assign(new Error(msg), { status });
  const lista = (prateleiraId) => {
    if (!prateleiraId) return db.soltos;
    const p = db.prateleiras.find((x) => x.id === prateleiraId);
    if (!p) throw erro(404, 'Prateleira não encontrada');
    return p.itens;
  };
  const tirar = (id) => {
    for (const l of [db.soltos, ...db.prateleiras.map((p) => p.itens)]) {
      const i = l.indexOf(id);
      if (i >= 0) l.splice(i, 1);
    }
  };
  const item = (id) => {
    if (!Object.hasOwn(db.itens, id)) throw erro(404, 'Quadrinho não encontrado');
    return db.itens[id];
  };
  const apagarCapa = (nome) => { if (nome) fs.rmSync(path.join(pasta, 'capas', nome), { force: true }); };

  return {
    juntar(f) { adiar = true; try { f(); } finally { adiar = false; gravar(); } }, // várias mudanças, uma gravação
    pastaCapas: path.join(pasta, 'capas'),
    tudo: () => db,
    item,
    porLink: (link) => Object.values(db.itens).find((i) => i.link === link),

    // o que ainda não foi lido (ou deu erro) não aparece no app com título provisório, a não ser que o admin mande mostrar (mostrarAssim)
    catalogoPublico() {
      const pub = (ids) => ids.map((id) => db.itens[id]).filter((i) => i?.publicado && (i.arquivo || i.editado.titulo || i.mostrarAssim || i.situacao === 'pronto')).map((i) => ({
        id: i.id, titulo: i.titulo, descricao: i.descricao, link: i.link,
        capa: i.capa ? `/capas/${i.capa}` : null, arquivo: i.arquivo, tamanho: i.tamanho,
      }));
      // pasta escondida esconde também o que está dentro dela; pasta sem nada publicado não aparece
      const filhas = (id) => db.prateleiras.filter((p) => (p.paiId || null) === id);
      const saida = [];
      const visitar = (p, caminho) => {
        if (!p.visivel) return false;
        const eu = { id: p.id, nome: p.nome, paiId: p.paiId || null, caminho: [...caminho, p.nome], descricao: p.descricao || '', itens: pub(p.itens) }, pos = saida.push(eu) - 1;
        const tem = filhas(p.id).map((f) => visitar(f, eu.caminho)).some(Boolean) || eu.itens.length > 0;
        if (!tem) saida.splice(pos, 1); return tem;
      };
      filhas(null).forEach((p) => visitar(p, []));
      const soltos = pub(db.soltos);
      if (soltos.length) saida.push({ id: 'soltos', nome: 'Outros', paiId: null, caminho: ['Outros'], descricao: '', itens: soltos });
      return { atualizadoEm: db.atualizadoEm, prateleiras: saida };
    },

    criarPrateleira(nome, paiId = null) {
      if (paiId) lista(paiId); // confere se existe
      const p = { id: randomUUID(), nome, visivel: true, paiId, descricao: '', itens: [] };
      db.prateleiras.push(p); gravar(); return p;
    },
    editarPrateleira(id, { nome, visivel, descricao, paiId }) {
      const acha = (x) => db.prateleiras.find((p) => p.id === x), p = acha(id);
      if (!p) throw erro(404, 'Pasta não encontrada');
      if (paiId !== undefined) {
        if (paiId && !acha(paiId)) throw erro(404, 'Pasta de destino não encontrada');
        for (let q = paiId; q; q = acha(q)?.paiId) if (q === id) throw erro(400, 'Uma pasta não pode ficar dentro dela mesma');
        p.paiId = paiId || null;
      }
      if (nome !== undefined) p.nome = nome;
      if (visivel !== undefined) p.visivel = visivel;
      if (descricao !== undefined) p.descricao = descricao;
      gravar(); return p;
    },
    excluirPrateleira(id) { // o que está dentro sobe um nível: vai para a pasta de cima ou "sem pasta"
      const itens = lista(id), pai = db.prateleiras.find((p) => p.id === id).paiId || null;
      lista(pai).push(...itens);
      for (const f of db.prateleiras) if (f.paiId === id) f.paiId = pai;
      db.prateleiras = db.prateleiras.filter((p) => p.id !== id);
      gravar();
    },

    criarItem(dados, prateleiraId) {
      const destino = lista(prateleiraId);
      const i = { id: randomUUID(), titulo: 'Sem título', descricao: '', link: '', capa: null, arquivo: null,
        tamanho: null, publicado: true, situacao: 'fila', aviso: null, editado: {}, criadoEm: new Date().toISOString(), ...dados };
      db.itens[i.id] = i; destino.push(i.id); gravar(); return i;
    },
    atualizarItem(id, dados) { Object.assign(item(id), dados); gravar(); return db.itens[id]; },
    moverItem(id, prateleiraId) {
      item(id); const destino = lista(prateleiraId);
      if (destino.includes(id)) return;
      tirar(id); destino.push(id); gravar();
    },
    excluirItem(id) { const i = item(id); tirar(id); delete db.itens[id]; gravar(); apagarCapa(i.capa); },
    trocarCapa(id, buffer) {
      const i = item(id), antiga = i.capa;
      const nome = `${id}-${Date.now().toString(36)}.jpg`;
      fs.writeFileSync(path.join(pasta, 'capas', nome), buffer);
      i.capa = nome; gravar(); apagarCapa(antiga); return i;
    },

    // Recebe a ordem completa vinda da tela. Nada se perde: o que a tela não conhecia
    // (importado em outra aba, por exemplo) continua onde estava.
    ordenar({ prateleiras, soltos }) {
      const vistos = new Set();
      const limpar = (ids) => (Array.isArray(ids) ? ids : []).filter((id) =>
        typeof id === 'string' && Object.hasOwn(db.itens, id) && !vistos.has(id) && vistos.add(id));
      const novas = [];
      for (const p of Array.isArray(prateleiras) ? prateleiras : []) {
        const atual = db.prateleiras.find((x) => x.id === p?.id);
        if (atual && !novas.some((n) => n.p === atual)) novas.push({ p: atual, itens: limpar(p.itens) });
      }
      const novosSoltos = limpar(soltos);
      for (const p of db.prateleiras) {
        let n = novas.find((x) => x.p === p);
        if (!n) novas.push(n = { p, itens: [] });
        n.itens.push(...limpar(p.itens));
      }
      novosSoltos.push(...limpar(db.soltos));
      db.prateleiras = novas.map((n) => ({ ...n.p, itens: n.itens }));
      db.soltos = novosSoltos; gravar();
    },
  };
}
