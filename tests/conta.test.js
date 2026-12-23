import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import { createRequire } from 'node:module';
import { abrirConta } from '../server/conta.js';
import { certificado } from '../server/tls.js';
import { criarApp } from '../server/app.js';
const auth = createRequire(import.meta.url)('telegram/client/auth.js');
const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gib-c-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const E = (m) => Object.assign(new Error(m), { errorMessage: m });
// usa o fluxo de login verdadeiro da biblioteca; só as respostas do Telegram são simuladas
const falso = ({ duasEtapas, semConta } = {}) => async (apiId, apiHash) => {
  if (apiId === 999) return { start: async () => { throw E('API_ID_INVALID'); }, disconnect: async () => {} };
  const { Api } = (await import('telegram')).default;
  const c = { apiId, apiHash, connected: true, session: { save: () => 'SESSAO' }, disconnect: async () => {}, getMe: async () => ({ firstName: 'Teste', username: 'teste' }),
    sendCode: async () => ({ phoneCodeHash: 'h', isCodeViaApp: true }),
    invoke: async (q) => { if (!(q instanceof Api.auth.SignIn)) throw E('INESPERADO'); if (q.phoneCode !== '12345') throw E('PHONE_CODE_INVALID'); if (semConta) return new Api.auth.AuthorizationSignUpRequired({}); if (duasEtapas) throw E('SESSION_PASSWORD_NEEDED'); return { user: {} }; },
    signInWithPassword: async (_a, p) => { while (await p.password() !== 'certa') await p.onError(E('PASSWORD_HASH_INVALID')); return {}; } };
  c.start = (p) => auth.signInUser(c, { apiId, apiHash }, p); return c;
};
const dados = { apiId: '12345', apiHash: 'a'.repeat(32), telefone: '(21) 99999-9999' };

test('vincular: código errado, senha errada, sucesso e desvincular', async (t) => {
  const arquivo = path.join(tmp(t), 'telegram.json'); let avisou = 0;
  const c = abrirConta({ arquivo, novoCliente: falso({ duasEtapas: true }) }); c.aoVincular(() => avisou++);
  assert.equal(c.configurado, false);
  await assert.rejects(c.iniciar({ ...dados, apiHash: 'x' }), /api_hash/);
  assert.equal((await c.iniciar({ ...dados, apiId: '999' })).erro.includes('não conferem'), true);
  assert.equal((await c.iniciar(dados)).etapa, 'codigo');
  let r = await c.responder('codigo', '00000'); assert.equal(r.etapa, 'codigo'); assert.match(r.erro, /Código errado/);
  r = await c.responder('codigo', '1 2 3 4 5'); assert.equal(r.etapa, 'senha'); assert.equal(r.erro, null);
  r = await c.responder('senha', 'nao'); assert.match(r.erro, /Senha errada/);
  r = await c.responder('senha', 'certa'); assert.equal(r.etapa, 'pronto'); assert.equal(c.configurado, true); assert.equal(avisou, 1);
  const s = c.situacao(); assert.equal(s.conta, 'Teste @teste'); assert.ok(!JSON.stringify(s).includes('SESSAO') && !JSON.stringify(s).includes(dados.apiHash));
  assert.equal(abrirConta({ arquivo }).configurado, true);
  const env = { apiId: 1, apiHash: 'x', sessao: 'velha' };
  const d = abrirConta({ arquivo, env, criar: (x) => ({ configurado: Boolean(x.sessao) }) }); await d.desvincular(); assert.equal(d.configurado, false);
  assert.equal(abrirConta({ arquivo, env }).configurado, false); // continua desvinculada após reiniciar
});
test('vincular: cancelar, e número sem conta nunca cria conta', async (t) => {
  const arquivo = path.join(tmp(t), 'telegram.json'), c = abrirConta({ arquivo, novoCliente: falso({ semConta: true }) });
  await c.iniciar(dados); c.cancelar(); await assert.rejects(c.responder('codigo', '1'), /venceu/);
  await c.iniciar(dados); const r = await c.responder('codigo', '12345'); assert.equal(r.etapa, 'erro'); assert.match(r.erro, /não tem conta/); assert.equal(fs.existsSync(arquivo), false);
});
test('admin de fora: http redireciona, https entra, API por http é recusada', async (t) => {
  const pasta = tmp(t), ip = Object.values(os.networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal)?.address; if (!ip) return t.skip('sem rede');
  const par = await certificado(pasta); assert.deepEqual(await certificado(pasta), par);
  const telegram = { configurado: false, situacao: () => ({}) };
  for (const adminExterno of [true, false]) {
    const app = criarApp({ dados: pasta, senha: 'senha-de-teste', segredo: 's', telegram, adminExterno, portaSegura: 4999 }), h = app.listen(0), s = https.createServer(par, app).listen(0);
    const f = await fetch(`http://${ip}:${h.address().port}/admin/`, { redirect: 'manual' }); assert.equal(f.status, adminExterno ? 302 : 403);
    if (adminExterno) assert.equal(f.headers.get('location'), `https://${ip}:4999/admin/`);
    assert.equal((await fetch(`http://${ip}:${h.address().port}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"senha":"senha-de-teste"}' })).status, 403);
    assert.equal((await fetch(`http://127.0.0.1:${h.address().port}/admin/`)).status, 200);
    const r = await new Promise((ok, no) => { const q = https.request({ host: ip, port: s.address().port, path: '/api/admin/login', method: 'POST', ca: par.cert, headers: { 'Content-Type': 'application/json' } }, ok).on('error', no); q.end('{"senha":"senha-de-teste"}'); });
    assert.equal(r.statusCode, adminExterno ? 200 : 403); if (adminExterno) assert.match(r.headers['set-cookie'][0], /Secure/); r.resume();
    h.close(); s.close();
  }
});
