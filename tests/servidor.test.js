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
import { acharBalao } from '../leitor/src/balao.js';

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
});
