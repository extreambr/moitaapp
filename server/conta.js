// Conta do Telegram: guarda a sessão em dados/telegram.json e faz a vinculação passo a passo pelo admin.
import fs from 'node:fs';
import { criarTelegram } from './telegram.js';

const ERROS = {
  PHONE_NUMBER_INVALID: 'Telefone inválido. Use DDI e DDD, como +5521999999999.', PHONE_NUMBER_BANNED: 'O Telegram bloqueou esse número.',
  API_ID_INVALID: 'O api_id e o api_hash não conferem. Copie os dois de novo em my.telegram.org.', PHONE_CODE_INVALID: 'Código errado. Confira e tente de novo.',
  PHONE_CODE_EXPIRED: 'O código venceu. Comece de novo para receber outro.', PASSWORD_HASH_INVALID: 'Senha errada. Tente de novo.',
};
const traduzir = (e) => {
  const s = /FLOOD/.test(e.errorMessage || e.message || '') ? Number(e.seconds) : 0;
  if (s) return `Muitas tentativas. O Telegram pede para esperar ${Math.ceil(s / 60)} min.`;
  return ERROS[e.errorMessage] || `O Telegram respondeu: ${e.errorMessage || e.message}`;
};
async function clientePadrao(apiId, apiHash) {
  const m = await import('telegram'), { TelegramClient, sessions, Logger } = m.default ?? m;
  return new TelegramClient(new sessions.StringSession(''), apiId, apiHash, { connectionRetries: 3, baseLogger: new Logger('error') });
}

export function abrirConta({ arquivo, env = {}, maxMB, novoCliente = clientePadrao, criar = criarTelegram, prazo = 10 * 60e3 }) {
  let cred = null;
  try { cred = JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { /* ainda não vinculada por aqui */ }
  if (!cred && env.sessao) cred = env; // vinculada pelo painel da VPS (.env)
  let tg = criar({ ...cred, maxMB }), fluxo = null;
  const ouvintes = [];
  const guardar = (c) => {
    fs.writeFileSync(arquivo + '.novo', JSON.stringify(c), { mode: 0o600 }); fs.renameSync(arquivo + '.novo', arquivo);
    tg.encerrar?.(); cred = c; tg = criar({ ...c, maxMB });
  };
  const ruim = (m) => Object.assign(new Error(m), { status: 400 });

  function encerrar(f) { clearTimeout(f.relogio); f.fim = true; f.resposta?.(null); f.cliente?.disconnect?.().catch(() => {}); }
  // espera a próxima etapa pedida pelo Telegram (código, senha, pronto ou erro)
  const proxima = (f) => new Promise((r) => { f.avisar = r; });
  function etapa(f, nome, erro) { f.etapa = nome; if (erro !== undefined) f.erro = erro; f.avisar?.(); f.avisar = null; }
  const pedir = (f, nome) => new Promise((r) => { f.resposta = r; etapa(f, nome); });

  return {
    get configurado() { return tg.configurado; },
    buscar: (...a) => tg.buscar(...a),
    aoVincular: (f) => ouvintes.push(f),
    situacao: () => ({ vinculada: tg.configurado, conta: cred?.conta || null, etapa: fluxo?.etapa || null, erro: fluxo?.erro || null, viaApp: fluxo?.viaApp ?? null }),

    async iniciar({ apiId, apiHash, telefone }) {
      apiId = String(apiId || '').trim(); apiHash = String(apiHash || '').trim(); telefone = String(telefone || '').replace(/[^\d+]/g, '');
      if (!/^\d{3,12}$/.test(apiId)) throw ruim('O api_id tem só números.');
      if (!/^[a-f\d]{32}$/i.test(apiHash)) throw ruim('O api_hash tem 32 letras e números.');
      if (/^\d{10,11}$/.test(telefone)) telefone = `+55${telefone}`;
      if (!/^\+?\d{11,15}$/.test(telefone)) throw ruim('Escreva o telefone com DDD, como 21999999999.');
      if (!telefone.startsWith('+')) telefone = `+${telefone}`;
      if (fluxo) encerrar(fluxo);
      const f = fluxo = { etapa: 'enviando', erro: null }, pronto = proxima(f);
      f.relogio = setTimeout(() => { encerrar(f); if (fluxo === f) fluxo = null; }, prazo); f.relogio.unref?.();
      (async () => {
        f.cliente = await novoCliente(Number(apiId), apiHash);
        await f.cliente.start({
          phoneNumber: telefone,
          phoneCode: (viaApp) => { f.viaApp = viaApp; return pedir(f, 'codigo'); },
          password: () => pedir(f, 'senha'),
          firstAndLastNames: async () => { f.semConta = true; f.fim = true; throw new Error('sem conta'); }, // nunca cria conta nova
          onError: async (e) => { if (f.fim) return true; f.erro = traduzir(e); return /EXPIRED|FLOOD/.test(e.errorMessage || ''); },
        });
        if (f.fim) return;
        const eu = await f.cliente.getMe().catch(() => null);
        guardar({ apiId, apiHash, sessao: f.cliente.session.save(), conta: eu ? [eu.firstName, eu.username && `@${eu.username}`].filter(Boolean).join(' ') : telefone });
        clearTimeout(f.relogio); if (fluxo === f) fluxo = null;
        ouvintes.forEach((g) => g()); etapa(f, 'pronto', null); await f.cliente.disconnect().catch(() => {});
      })().catch((e) => {
        encerrar(f); if (fluxo === f) fluxo = null;
        etapa(f, 'erro', f.semConta ? 'Esse número não tem conta no Telegram.' : e.message === 'AUTH_USER_CANCEL' ? f.erro || 'Vinculação cancelada.' : traduzir(e));
      });
      await pronto; return { etapa: f.etapa, erro: f.erro, viaApp: f.viaApp };
    },
    async responder(tipo, valor) { // tipo: codigo | senha
      const f = fluxo;
      if (!f || f.etapa !== tipo || !f.resposta) throw ruim('Essa etapa venceu. Comece a vinculação de novo.');
      valor = tipo === 'codigo' ? String(valor || '').replace(/\D/g, '') : String(valor || '');
      if (!valor) throw ruim(tipo === 'codigo' ? 'Digite o código.' : 'Digite a senha.');
      const p = proxima(f), r = f.resposta; f.resposta = null; f.erro = null; r(valor);
      await p; return { etapa: f.etapa, erro: f.erro };
    },
    cancelar() { if (fluxo) { encerrar(fluxo); fluxo = null; } },
    async desvincular() {
      this.cancelar(); await tg.sair?.().catch(() => {}); // encerra a sessão também no Telegram
      guardar({ desligada: true });
    },
  };
}
