// Lê links do Telegram de duas formas:
//  1) Com sessão configurada (npm run telegram-login): acessa a mensagem pela API oficial,
//     baixa o arquivo para uma pasta temporária, tira a capa e APAGA o arquivo.
//  2) Sem sessão: lê só a página pública t.me (título, tamanho, legenda e miniatura, se houver).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extrairCapa, capaDeImagem } from './capa.js';
import { limparTitulo } from './titulo.js';

const HOSTS = new Set(['t.me', 'www.t.me', 'telegram.me', 'telegram.dog']);

export function lerLink(texto) {
  let u;
  try { u = new URL(/^https?:\/\//i.test(texto) ? texto : `https://${texto}`); } catch { return null; }
  if (!HOSTS.has(u.hostname.toLowerCase())) return null;
  const p = u.pathname.split('/').filter(Boolean);
  if (p[0] === 's') p.shift();
  const num = (s) => /^\d{1,15}$/.test(s || '');
  if (p[0] === 'c') { // privado: /c/<id>/<msg> ou /c/<id>/<tópico>/<msg>
    if ((p.length !== 3 && p.length !== 4) || !p.slice(1).every(num)) return null;
    const msg = Number(p.at(-1));
    return { privado: true, canal: `-100${p[1]}`, msg, link: `https://t.me/c/${p[1]}/${msg}` };
  }
  if ((p.length !== 2 && p.length !== 3) || !/^[a-z]\w{3,31}$/i.test(p[0]) || !p.slice(1).every(num)) return null;
  const msg = Number(p.at(-1));
  return { privado: false, canal: p[0], msg, link: `https://t.me/${p[0]}/${msg}` };
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const texto = (h) => h.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => e[0] === '#'
    ? String.fromCodePoint(Math.min(0x10ffff, Number(e[1].toLowerCase() === 'x' ? '0' + e.slice(1) : e.slice(1)) || 32)) : ENT[e] ?? m).trim();

export function lerPaginaPublica(html) {
  const pega = (cls) => {
    const m = html.match(new RegExp(`<div class="[^"]*\\b${cls}\\b[^"]*"[^>]*>([\\s\\S]*?)</div>`));
    return m ? texto(m[1]) : null;
  };
  const thumb = html.match(/tgme_widget_message_(?:document_thumb|photo_wrap)[^>]*background-image:url\('([^']+)'\)/);
  return { arquivo: pega('tgme_widget_message_document_title'), tamanhoTexto: pega('tgme_widget_message_document_extra'),
    legenda: pega('tgme_widget_message_text'), miniatura: thumb ? thumb[1].replace(/&amp;/g, '&') : null };
}

function lerTamanho(t) {
  const m = /([\d.,]+)\s*(KB|MB|GB)/i.exec(t || '');
  return m ? Math.round(parseFloat(m[1].replace(',', '.')) * { KB: 1024, MB: 1048576, GB: 1073741824 }[m[2].toUpperCase()]) : null;
}

const CDN = /^https:\/\/([\w-]+\.)*(telesco\.pe|telegram-cdn\.org|cdn-telegram\.org|telegram\.org)\//i;

async function porPaginaPublica(alvo) {
  if (alvo.privado) throw new Error('Link de canal privado: só funciona com a conta do Telegram conectada');
  const r = await fetch(`${alvo.link}?embed=1&mode=tme`, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`O Telegram respondeu ${r.status}`);
  const d = lerPaginaPublica(await r.text());
  if (!d.arquivo && !d.legenda) throw new Error('Mensagem não encontrada ou canal sem visualização pública');
  let capa = null;
  if (d.miniatura && CDN.test(d.miniatura)) {
    try {
      const i = await fetch(d.miniatura, { signal: AbortSignal.timeout(20000) });
      if (i.ok) capa = await capaDeImagem(Buffer.from(await i.arrayBuffer()));
    } catch { /* segue sem capa */ }
  }
  return { titulo: limparTitulo(d.arquivo || d.legenda.split('\n')[0]), descricao: d.legenda || '', arquivo: d.arquivo,
    tamanho: lerTamanho(d.tamanhoTexto), capa,
    aviso: capa ? 'Capa em baixa qualidade: conecte a conta do Telegram para usar a primeira página' : 'Sem capa: conecte a conta do Telegram ou envie uma imagem' };
}

export function criarTelegram({ apiId, apiHash, sessao, maxMB = 600, extrair = extrairCapa } = {}) {
  let cliente = null;
  const configurado = Boolean(apiId && apiHash && sessao);

  async function conectar() {
    if (!cliente) {
      const { TelegramClient, sessions, Logger } = (await import('telegram')).default ?? await import('telegram');
      const c = new TelegramClient(new sessions.StringSession(sessao), Number(apiId), apiHash,
        { connectionRetries: 5, baseLogger: new Logger('error') });
      await c.connect();
      if (!(await c.checkAuthorization())) throw new Error('A sessão do Telegram expirou: rode "npm run telegram-login" de novo');
      cliente = c;
    } else if (!cliente.connected) await cliente.connect();
    return cliente;
  }

  async function porConta(alvo, aoProgredir) {
    const c = await conectar();
    let msgs;
    try { msgs = await c.getMessages(alvo.canal, { ids: [alvo.msg] }); }
    catch (e) {
      if (!alvo.privado) throw e;
      await c.getDialogs({ limit: 500 }); // canal privado precisa estar no cache da sessão
      msgs = await c.getMessages(alvo.canal, { ids: [alvo.msg] });
    }
    const m = msgs?.[0], doc = m?.document;
    if (!m) throw new Error('Mensagem não encontrada');
    if (!doc) throw new Error('Essa mensagem não tem arquivo anexado');
    const arquivo = doc.attributes?.find((a) => a.className === 'DocumentAttributeFilename')?.fileName || null;
    const tamanho = Number(doc.size);
    const base = { titulo: limparTitulo(arquivo || m.message?.split('\n')[0]), descricao: m.message || '', arquivo, tamanho };

    const miniatura = async (aviso) => {
      let capa = null;
      if (!doc.thumbs?.length) return { ...base, capa, aviso }; // sem miniatura, a biblioteca baixaria o arquivo inteiro
      try {
        const b = await c.downloadMedia(m, { thumb: doc.thumbs.length - 1 });
        if (b?.length) capa = await capaDeImagem(b);
      } catch { /* sem miniatura */ }
      return { ...base, capa, aviso };
    };
    if (tamanho > maxMB * 1048576) return miniatura(`Arquivo maior que ${maxMB} MB: usei a miniatura do Telegram`);

    const pasta = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'gibiteca-'));
    try {
      const destino = path.join(pasta, 'arquivo');
      const fd = await fs.promises.open(destino, 'w'); // gravação própria: garante o arquivo completo antes de abrir
      try {
        await c.downloadMedia(m, { outputFile: { write: (b) => fd.writeFile(b), close() {} },
          progressCallback: (feito) => aoProgredir?.(Math.min(99, Math.round((Number(feito) / tamanho) * 100))) });
      } finally { await fd.close(); }
      return { ...base, capa: await extrair(destino), aviso: null };
    } catch (e) {
      return miniatura(`Não consegui tirar a capa do arquivo: ${e.message}`);
    } finally { await fs.promises.rm(pasta, { recursive: true, force: true }); } // o quadrinho nunca fica no servidor
  }

  return {
    configurado,
    encerrar() { cliente?.disconnect().catch(() => {}); cliente = null; },
    async sair() { if (!configurado) return; const c = await conectar(), m = await import('telegram'), { Api } = m.default ?? m; await c.invoke(new Api.auth.LogOut()); this.encerrar(); },
    buscar: (alvo, p) => (configurado ? porConta(alvo, p) : porPaginaPublica(alvo)),
  };
}
