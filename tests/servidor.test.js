import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadImage, createCanvas } from '@napi-rs/canvas';
import { lerLink, lerPaginaPublica } from '../server/telegram.js';
import { limparTitulo } from '../server/titulo.js';
import { extrairCapa } from '../server/capa.js';
import { criarApp } from '../server/app.js';
import { acharBalao, acharTodos, iniciar, listarQuadros as quadrosDe } from '../leitor/src/nativo.js';
import { ordenarBaloes, ordenarQuadros, comAjuste } from '../leitor/src/ordem.js';
await iniciar(fs.readFileSync(new URL('../leitor/detector.wasm', import.meta.url)));
const listarQuadros = (img, de) => ordenarQuadros(quadrosDe(img, false), de);
const acharQuadro = (img, x, y) => quadrosDe(img, false).filter((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h).sort((a, b) => a.w * a.h - b.w * b.h)[0] || null;

const aqui = path.dirname(new URL(import.meta.url).pathname);
const arq = (n) => path.join(aqui, 'arquivos', n);

test('links do Telegram', () => {
  assert.equal(lerLink('t.me/canal_x/123?single').link, 'https://t.me/canal_x/123');
  assert.equal(lerLink('https://t.me/s/canal/9').link, 'https://t.me/canal/9');
  assert.equal(lerLink('https://t.me/c/1234567/88/99').canal, '-1001234567');
  assert.equal(lerLink('https://t.me/grupo/5/77').msg, 77);
  for (const ruim of ['https://evil.com/canal/1', 'https://t.me/+abc', 'https://t.me/canal', 'javascript:alert(1)', 'https://t.me.evil.com/canal/1', 'https://t.me/c/abc/1']) assert.equal(lerLink(ruim), null, ruim);
});
test('título pelo nome do arquivo', () => {
  assert.equal(limparTitulo('Nina_e_o_balão_-_001_(2026)_[scan]_@meucanal.cbr'), 'Nina e o balão - 001 (2026)');
  assert.equal(limparTitulo('Nina.e.o.Balao.02.cbz'), 'Nina e o Balao 02');
  assert.equal(limparTitulo('[x].pdf'), 'Sem título');
});
test('página pública do Telegram', () => {
  const d = lerPaginaPublica(`<a class="tgme_widget_message_document_wrap"><div class="tgme_widget_message_document_thumb" style="background-image:url('https://cdn4.telesco.pe/file/a.jpg')"></div>
    <div class="tgme_widget_message_document_title accent_color" dir="auto">Nina &amp; Cia.cbr</div><div class="tgme_widget_message_document_extra" dir="auto">12.5 MB</div></a>
    <div class="tgme_widget_message_text js-message_text" dir="auto">Uma <b>história</b><br/>curta</div>`);
  assert.deepEqual(d, { arquivo: 'Nina & Cia.cbr', tamanhoTexto: '12.5 MB', legenda: 'Uma história\ncurta', miniatura: 'https://cdn4.telesco.pe/file/a.jpg' });
});
for (const f of ['exemplo.pdf', 'exemplo.cbr', 'exemplo.cbz']) test(`capa de ${f}`, async () => {
  const im = await loadImage(await extrairCapa(arq(f)));
  assert.equal(im.width, 480);
  const c = createCanvas(im.width, im.height), g = c.getContext('2d'); g.drawImage(im, 0, 0);
  const [r, v, b] = g.getImageData(300, 20, 1, 1).data; // topo amarelo da página 1
  assert.ok(r > 230 && v > 190 && b < 70, `${r},${v},${b}`);
});

async function pagina(n, preparar) {
  const im = await loadImage(path.join(aqui, '../leitor/exemplo', `${n}.jpg`)), c = createCanvas(733, 1100), g = c.getContext('2d');
  g.drawImage(im, 0, 0, 733, 1100); preparar?.(g);
  if (preparar) { const j = await loadImage(await c.encode('jpeg', 45)); g.drawImage(j, 0, 0); }
  return { img: g.getImageData(0, 0, 733, 1100), k: 733 / 1200 };
}
const DENTRO = { 1: [[890, 610, 500]], 2: [[800, 230, 580], [390, 770, 320], [960, 770, 330], [420, 1420, 640], [330, 1706, 560], [260, 90, 420]], 3: [[330, 190, 440], [885, 190, 450], [380, 960, 580]] };
const FORA = { 1: [[560, 1030], [100, 600], [600, 1500]], 2: [[25, 900], [300, 330], [600, 630], [900, 1100], [1100, 1300]], 3: [[930, 980], [600, 1300], [600, 1770]] };
for (const n of [1, 2, 3]) test(`balões da página ${n}`, async () => {
  const { img, k } = await pagina(n);
  for (const [x, y, larg] of DENTRO[n]) for (const [dx, dy] of [[0, 0], [-60, 12], [70, -14]]) {
    const b = acharBalao(img, (x + dx) * k, (y + dy) * k);
    assert.ok(b, `não achou em ${x + dx},${y + dy}`); assert.ok(Math.abs(b.w / k - larg) < larg * 0.35, `largura ${b.w / k} para ${larg}`);
  }
  for (const [x, y] of FORA[n]) assert.ok(!acharBalao(img, x * k, y * k), `falso balão em ${x},${y}`);
});
test('balão com contorno falhado e JPEG ruim', async () => {
  const { img, k } = await pagina(2, (g) => { g.fillStyle = '#fff'; const e = 733 / 1200; g.fillRect(1085 * e, 226 * e, 12 * e, 7 * e); });
  assert.ok(acharBalao(img, 800 * k, 230 * k));
});
test('pintura não é balão; legenda chapada sobre pintura é', () => { // caso real relatado
  const c = createCanvas(733, 1100), g = c.getContext('2d'); let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.fillStyle = '#fff'; g.fillRect(0, 0, 733, 1100);
  for (const [x, y, w, h] of [[25, 25, 683, 300], [25, 345, 683, 330], [25, 695, 683, 380]]) { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    const f = g.createLinearGradient(x, y, x + w, y + h); f.addColorStop(0, '#dfe8b8'); f.addColorStop(0.5, '#8ea24a'); f.addColorStop(1, '#1d2c1c'); g.fillStyle = f; g.fillRect(x, y, w, h);
    for (let i = 0; i < 14; i++) { const cx = x + rnd() * w, cy = y + rnd() * h, r = 30 + rnd() * 80, q = g.createRadialGradient(cx - r / 3, cy - r / 3, 4, cx, cy, r); q.addColorStop(0, '#f1cf9e'); q.addColorStop(1, '#a0703c'); g.fillStyle = q; g.strokeStyle = '#2a1c10'; g.lineWidth = 2; g.beginPath(); g.ellipse(cx, cy, r, r * 0.5, rnd() * 3, 0, 7); g.fill(); g.stroke();
      for (let k = 0; k < 12; k++) { g.beginPath(); const a = cx - r / 2 + rnd() * r, b = cy - r / 4 + rnd() * r / 2; g.moveTo(a, b); g.lineTo(a + 8, b + 5); g.stroke(); } }
    for (let i = 0; i < 300; i++) { g.fillStyle = '#e8eeb0'; g.fillRect(x + rnd() * w, y + rnd() * h, 1.5, 1.5); } g.restore(); }
  const L = [[60, 50, 130, 44], [300, 370, 150, 50], [500, 720, 140, 60]];
  for (const [x, y, w, h] of L) { g.fillStyle = '#f7dcc4'; g.fillRect(x, y, w, h); g.strokeStyle = '#1a120c'; g.lineWidth = 2; g.strokeRect(x, y, w, h); g.fillStyle = '#1a120c'; for (let l = 0; l < 2; l++) for (let i = 0; i < 10; i++) g.fillRect(x + 14 + i * 10, y + 10 + l * 16, 6, 10); }
  const d = g.getImageData(0, 0, 733, 1100), dentro = (x, y) => L.some(([a, b, w, h]) => x > a - 4 && x < a + w + 4 && y > b - 4 && y < b + h + 4);
  for (const [x, y, w, h] of L) { const b = acharBalao(d, x + w / 2, y + h / 2); assert.ok(b && Math.abs(b.w - w) < 12 && Math.abs(b.h - h) < 12, `legenda ${x},${y}`); }
  for (let y = 12; y < 1100; y += 41) for (let x = 12; x < 733; x += 41) if (!dentro(x, y)) assert.ok(!acharBalao(d, x, y), `falso balão em ${x},${y}`);
});
test('balões emendados e com ponta comprida: abre o conjunto inteiro', () => { // caso real relatado
  const c = createCanvas(733, 1100), g = c.getContext('2d'), f = g.createLinearGradient(0, 0, 733, 1100); f.addColorStop(0, '#16404f'); f.addColorStop(1, '#6fb7c4'); g.fillStyle = f; g.fillRect(0, 0, 733, 1100);
  const B = [[450, 200, 125, 65], [440, 335, 125, 80], [345, 420, 65, 42]];
  const forma = () => { g.beginPath(); for (const [x, y, a, b] of B) { g.moveTo(x + a, y); g.ellipse(x, y, a, b, 0, 0, 7); } g.moveTo(290, 405); g.lineTo(20, 380); g.lineTo(290, 430); g.closePath(); };
  forma(); g.strokeStyle = '#000'; g.lineWidth = 5; g.stroke(); g.fillStyle = '#fff'; forma(); g.fill();
  g.fillStyle = '#111'; for (const [x, y, a] of B) for (let l = -1; l <= 1; l++) for (let i = 0; i < a / 6; i++) g.fillRect(x - a * 0.65 + i * 8, y + l * 16 - 5, 5, 10);
  const d = g.getImageData(0, 0, 733, 1100);
  for (const [x, y] of B) { const r = acharBalao(d, x, y + 7); assert.ok(r, `não achou ${x},${y}`); for (const [p, q] of B) assert.ok(r.mascara[(q - r.y) * r.w + p - r.x], `faltou a fala em ${p},${q}`); assert.ok(r.texto.h > 250 && r.texto.w > 200); }
});
test('fala curta com as letras coladas abre; boca em rosto não', () => {
  const c = createCanvas(733, 1100), g = c.getContext('2d'); g.fillStyle = '#6a8a9a'; g.fillRect(0, 0, 733, 1100); g.lineWidth = 2; g.strokeStyle = '#000';
  for (const [y, cor] of [[200, '#fff'], [500, '#e8b48a']]) { g.fillStyle = cor; g.beginPath(); g.ellipse(300, y, 34, 19, 0, 0, 7); g.fill(); g.stroke(); g.fillStyle = '#111'; g.fillRect(280, y - 3, 40, 7); g.fillStyle = cor; for (let i = 0; i < 8; i++) g.fillRect(283 + i * 5, y - 3, 1, 4); }
  const d = g.getImageData(0, 0, 733, 1100); assert.ok(acharBalao(d, 300, 188)); assert.ok(!acharBalao(d, 300, 488));
});
test('balão preto com letra branca', () => {
  const c = createCanvas(700, 1000), g = c.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, 700, 1000);
  g.fillStyle = '#000'; g.beginPath(); g.ellipse(350, 300, 130, 70, 0, 0, 7); g.fill();
  g.fillStyle = '#fff'; for (let i = 0; i < 8; i++) g.fillRect(270 + i * 20, 290, 10, 22);
  assert.ok(acharBalao(g.getImageData(0, 0, 700, 1000), 350, 300));
});

test('API: login, importação, edição, ordem e catálogo público', async (t) => {
  const dados = fs.mkdtempSync(path.join(os.tmpdir(), 'gib-t-'));
  let extra = {};
  const telegram = { configurado: true, buscar: async (a) => { if (a.msg === 13) throw new Error('Mensagem não encontrada');
    return { titulo: `Gibi ${a.msg}`, descricao: 'auto', arquivo: `g${a.msg}.cbr`, tamanho: 1000, capa: await extrairCapa(arq('exemplo.cbr')), aviso: null, ...extra }; } };
  const srv = criarApp({ dados, senha: 'senha-de-teste', segredo: 'x', telegram }).listen(0);
  t.after(() => { srv.close(); fs.rmSync(dados, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${srv.address().port}`; let ck = '';
  const api = async (m, r, corpo, tipo = 'application/json') => { const x = await fetch(`${base}/api${r}`, { method: m, headers: { cookie: ck, ...(corpo ? { 'Content-Type': tipo } : {}) }, body: corpo && (tipo.includes('json') ? JSON.stringify(corpo) : corpo) });
    if (x.headers.get('set-cookie')) ck = x.headers.get('set-cookie').split(';')[0]; return { s: x.status, d: await x.json(), h: x.headers }; };
  assert.equal((await api('GET', '/admin/estado')).s, 401);
  assert.equal((await api('POST', '/admin/login', { senha: 'errada' })).s, 401);
  ck = 'gib_adm=9999999999999.aa.bb'; assert.equal((await api('GET', '/admin/estado')).s, 401);
  assert.equal((await api('POST', '/admin/login', { senha: 'senha-de-teste' })).s, 200);
  const p1 = (await api('POST', '/admin/prateleiras', { nome: 'Terror' })).d, p2 = (await api('POST', '/admin/prateleiras', { nome: 'Humor' })).d;
  const imp = await api('POST', '/admin/importar', { links: 't.me/canal/1\nhttps://t.me/canal/2 https://t.me/canal/1 http://x.com/1 t.me/canal/13', prateleiraId: p1.id });
  assert.equal(imp.d.criados.length, 3); assert.equal(imp.d.recusados.length, 2);
  let e; for (let i = 0; i < 60; i++) { e = (await api('GET', '/admin/estado')).d; if (Object.values(e.itens).every((x) => ['pronto', 'erro'].includes(x.situacao))) break; await new Promise((r) => setTimeout(r, 50)); }
  const [a, b, c] = imp.d.criados; assert.equal(e.itens[a].titulo, 'Gibi 1'); assert.equal(e.itens[c].situacao, 'erro');
  assert.ok(!(await api('GET', '/catalogo')).d.prateleiras.some((p) => p.itens.some((i) => i.id === c))); // erro de leitura: fora até o admin decidir
  await api('POST', '/admin/itens/lote', { ids: [c], acao: 'mostrar' });
  assert.ok((await api('GET', '/catalogo')).d.prateleiras.some((p) => p.itens.some((i) => i.id === c)));
  await api('PUT', `/admin/itens/${a}`, { titulo: 'Título meu', prateleiraId: p2.id });
  await api('PUT', `/admin/itens/${c}`, { publicado: false });
  await api('PUT', '/admin/ordem', { prateleiras: [{ id: p2.id, itens: [b, a, 'inventado', '__proto__'] }, { id: p1.id, itens: [b] }], soltos: [] });
  let cat = await api('GET', '/catalogo'); assert.equal(cat.h.get('access-control-allow-origin'), '*');
  assert.deepEqual(cat.d.prateleiras.map((p) => [p.nome, p.itens.map((i) => i.titulo)]), [['Humor', ['Gibi 2', 'Título meu']]]);
  assert.ok(!('situacao' in cat.d.prateleiras[0].itens[0]));
  assert.equal((await fetch(base + cat.d.prateleiras[0].itens[0].capa)).headers.get('content-type'), 'image/jpeg');
  assert.equal((await api('POST', `/admin/itens/${a}/capa`, Buffer.from('não é imagem'), 'image/png')).s, 400);
  assert.equal((await api('PUT', `/admin/itens/${b}`, { link: 'https://t.me/canal/1' })).s, 409);
  await api('PUT', `/admin/prateleiras/${p2.id}`, { visivel: false }); assert.equal((await api('GET', '/catalogo')).d.prateleiras.length, 0);
  await api('DELETE', `/admin/prateleiras/${p2.id}`); assert.equal((await api('GET', '/catalogo')).d.prateleiras[0].nome, 'Outros');
  await api('DELETE', `/admin/itens/${a}`); assert.equal((await api('GET', '/catalogo')).d.prateleiras[0].itens.length, 1);
  assert.equal(fs.readdirSync(path.join(dados, 'capas')).length, 1);
  assert.deepEqual(fs.readdirSync(dados).sort(), ['capas', 'catalogo.json', 'catalogo.json.bak']); // nenhum quadrinho guardado
});

test('casar arquivo baixado com o quadrinho do catálogo', async () => {
  const { casar } = await import('../leitor/src/casar.js');
  const itens = [{ id: 'a', arquivo: 'Guerras Secretas 01 de 09 (2015).pdf', tamanho: 10066329 }, { id: 'b', arquivo: 'Outro.cbr', tamanho: null }, { id: 'c', arquivo: 'Outro.cbr', tamanho: 5000 }];
  assert.equal(casar({ name: 'Guerras Secretas 01 de 09 (2015) (1).pdf', size: 10070000 }, itens)?.id, 'a');
  assert.equal(casar({ name: 'guerras_secretas_01_de_09_(2015).PDF', size: 10066329 }, itens)?.id, 'a');
  assert.equal(casar({ name: 'Guerras Secretas 01 de 09 (2015).pdf', size: 3e6 }, itens), null);
  assert.equal(casar({ name: 'Outro.cbr', size: 5100 }, itens)?.id, 'c');
  assert.equal(casar({ name: 'Nada.pdf', size: 1 }, itens), null);
  const { casarTodos } = await import('../leitor/src/casar.js');
  assert.deepEqual([...casarTodos([{ name: 'Guerras Secretas 01 de 09 (2015) (2).pdf', size: 10066000 }, { name: 'Outro.cbr', size: 5000 }, { name: 'x.pdf', size: 1 }], itens).keys()], ['a', 'c']);
});

test('quadros: exemplo, vão preto, sem margem, balão por cima do vão e scan amarelado', async () => {
  const perto = (b, q, t, msg) => { assert.ok(b, `não achou: ${msg}`); for (const [k, v] of Object.entries({ x: q[0], y: q[1], w: q[2], h: q[3] })) assert.ok(Math.abs(b[k] - v) < t, `${msg}: ${k} ${b[k]} esperado ${v}`); };
  const Q = { 2: [[50, 50, 1100, 560], [50, 650, 530, 560], [620, 650, 530, 560], [50, 1250, 1100, 500]], 3: [[50, 50, 530, 700], [620, 50, 530, 700], [50, 790, 1100, 960]] };
  for (const n of [2, 3]) for (const jpeg of [undefined, () => {}]) { const { img, k } = await pagina(n, jpeg);
    for (const q of Q[n]) for (const [u, v] of [[0.5, 0.5], [0.1, 0.9], [0.9, 0.15]]) perto(acharQuadro(img, (q[0] + q[2] * u) * k, (q[1] + q[3] * v) * k), q.map((z) => z * k), 14, `página ${n} ${q}`);
    assert.ok(!acharQuadro(img, 600 * k, 8 * k)); }
  const { img: capa, k } = await pagina(1); perto(acharQuadro(capa, 600 * k, 1100 * k), [0, 432 * k, 733, 1100 - 432 * k], 14, 'cena da capa'); assert.ok(!acharQuadro(capa, 140 * k, 150 * k) || acharQuadro(capa, 140 * k, 150 * k).w > 600);
  const montar = (fundo, quadros, extra) => { const c = createCanvas(700, 1000), g = c.getContext('2d'); g.fillStyle = fundo; g.fillRect(0, 0, 700, 1000);
    quadros.forEach((q, i) => { const gr = g.createLinearGradient(q[0], q[1], q[0] + q[2], q[1] + q[3]); gr.addColorStop(0, ['#357', '#a53', '#583', '#739'][i % 4]); gr.addColorStop(1, '#dca'); g.fillStyle = gr; g.fillRect(...q); }); extra?.(g); return g.getImageData(0, 0, 700, 1000); };
  const grade = [[30, 30, 310, 450], [360, 30, 310, 450], [30, 500, 640, 470]];
  for (const f of ['#000', '#fff', '#efe3c4']) { const im = montar(f, grade); for (const q of grade) perto(acharQuadro(im, q[0] + q[2] / 2, q[1] + q[3] / 2), q, 8, `fundo ${f}`); }
  const sangra = [[0, 0, 342, 490], [358, 0, 342, 490], [0, 506, 700, 494]], s = montar('#fff', sangra); for (const q of sangra) perto(acharQuadro(s, q[0] + q[2] / 2, q[1] + q[3] / 2), q, 8, 'sem margem');
  const b = montar('#fff', grade, (g) => { g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 3; g.beginPath(); g.ellipse(350, 120, 90, 45, 0, 0, 7); g.fill(); g.stroke(); });
  for (const q of grade) perto(acharQuadro(b, q[0] + q[2] / 2, q[1] + q[3] * 0.7), q, 10, 'balão no vão');
});
test('subpastas: árvore, descrição, ciclo, ocultar e excluir', async (t) => {
  const { abrirStore } = await import('../server/store.js');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gib-s-')); t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  fs.writeFileSync(path.join(d, 'catalogo.json'), JSON.stringify({ versao: 1, itens: {}, soltos: [], prateleiras: [{ id: 'velha', nome: 'Da versão 1.3', visivel: true, itens: [] }] }));
  const s = abrirStore(d), hb = s.criarPrateleira('Histórias Brasileiras'), cu = s.criarPrateleira('Curupira', hb.id), sa = s.criarPrateleira('Saci', hb.id), vz = s.criarPrateleira('Vazia', hb.id);
  s.criarItem({ titulo: 'C1', situacao: 'pronto', link: 'a' }, cu.id); s.criarItem({ titulo: 'S1', situacao: 'pronto', link: 'b' }, sa.id); s.criarItem({ titulo: 'V', situacao: 'pronto', link: 'c' }, 'velha');
  s.editarPrateleira(cu.id, { descricao: 'Protetor das matas' });
  let c = s.catalogoPublico().prateleiras;
  assert.deepEqual(c.map((p) => p.caminho.join('/')), ['Da versão 1.3', 'Histórias Brasileiras', 'Histórias Brasileiras/Curupira', 'Histórias Brasileiras/Saci']);
  assert.equal(c[2].descricao, 'Protetor das matas'); assert.equal(c[2].paiId, hb.id);
  assert.throws(() => s.editarPrateleira(hb.id, { paiId: cu.id }), /dentro dela mesma/); assert.throws(() => s.editarPrateleira(hb.id, { paiId: hb.id }), /dentro dela mesma/);
  assert.throws(() => s.criarPrateleira('x', 'nada'), /não encontrada/);
  s.ordenar({ prateleiras: [{ id: sa.id, itens: sa.itens }, { id: hb.id, itens: [] }], soltos: [] }); assert.equal(s.tudo().prateleiras.find((p) => p.id === cu.id).paiId, hb.id);
  s.editarPrateleira(hb.id, { visivel: false }); assert.deepEqual(s.catalogoPublico().prateleiras.map((p) => p.nome), ['Da versão 1.3']); s.editarPrateleira(hb.id, { visivel: true });
  s.excluirPrateleira(cu.id); c = s.catalogoPublico().prateleiras.find((p) => p.id === hb.id); assert.equal(c.itens[0].titulo, 'C1');
  s.excluirPrateleira(hb.id); assert.equal(s.tudo().prateleiras.find((p) => p.id === sa.id).paiId, null); assert.equal(s.tudo().soltos.length, 1); assert.ok(vz);
});
test('cenas em ordem de leitura, também para mangá', async () => {
  const { img, k } = await pagina(2);
  const o = (de) => listarQuadros(img, de).map((q) => [Math.round(q.x / k / 100), Math.round(q.y / k / 100)].join());
  assert.equal(o(false).length, 4);
  const e = o(false), d = o(true); assert.deepEqual([d[0], d[1], d[2], d[3]], [e[0], e[2], e[1], e[3]]);
});

test('todos os balões da página, na ordem de leitura e com ajuste da pessoa', async () => {
  const { img, k } = await pagina(2), w = img.width, h = img.height, q = listarQuadros(img, false), achados = acharTodos(img), l = ordenarBaloes(achados, q, false, w);
  const onde = (v) => v.map((b) => [(b.x + b.w / 2) / k, (b.y + b.h / 2) / k].map((n) => Math.round(n / 200)).join());
  assert.equal(l.length, 6); assert.deepEqual(new Set(onde(l)).size, 6);
  const topo = l.map((b) => Math.round(b.y / k)); assert.ok(topo[0] < topo[1] && topo[1] < topo[2] && topo[3] < topo[4] && topo[4] < topo[5], topo.join()); assert.ok(l[2].x < l[3].x);
  const m = ordenarBaloes(achados, listarQuadros(img, true), true, w); assert.ok(m.indexOf(l[3]) < m.indexOf(l[2]), 'mangá');
  const c = (b) => [(b.x + b.w / 2) / w, (b.y + b.h / 2) / h]; assert.deepEqual(comAjuste(l, [c(l[4]), c(l[0])], w, h), [l[4], l[0], l[1], l[2], l[3], l[5]]);
});
test('páginas sem quadros: separa os balões pelos espaços', () => {
  const b = (x, y, w = 80, h = 40) => ({ x, y, w, h, texto: { x: 5, y: 5, w: w - 10, h: h - 10 } }), a = [b(480, 840, 110, 60), b(225, 908), b(230, 960), b(340, 970), b(95, 750)];
  assert.deepEqual(ordenarBaloes(a, [], false, 716), [a[4], a[1], a[2], a[3], a[0]]);
});
