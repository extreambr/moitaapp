// Instalador e painel da Gibimania para Windows Server. Roda com o Node que vem junto.
//   instalar.js            instala ou atualiza
//   instalar.js painel     menu de manutenção
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import { parseEnv } from 'node:util';
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { ZipReader, Uint8ArrayReader, Uint8ArrayWriter, configure } from '@zip.js/zip.js';
import { xmlTarefa } from './tarefa.js';

configure({ useWebWorkers: false });
const VERSAO = process.env.VERSAO_PACOTE; // preenchida ao montar o pacote
const TAREFA = 'Gibiteca', REGRA = 'Gibiteca', MARCA = 'gibiteca.marca';
const teste = process.env.GIBITECA_TESTE; // pasta que faz o papel do Windows nos testes automáticos
const programData = teste ? path.join(teste, 'ProgramData') : process.env.ProgramData || 'C:\\ProgramData';
const areaPublica = teste ? path.join(teste, 'Desktop') : path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'Desktop');
const registro = path.join(programData, 'Gibiteca', 'instalacao.json');
const aqui = path.dirname(process.argv[1]);

/* ---------- tela ---------- */
const diz = (t = '') => console.log(t);
const ok = (t) => diz(`  [ok] ${t}`);
const aviso = (t) => diz(`  [!]  ${t}`);
class Parar extends Error {}
const linhas = []; let esperando = null, rl = null, escondido = false, fimEntrada = false;
function abrirTeclado() {
  if (rl) return;
  rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
  const escreve = rl._writeToOutput?.bind(rl);
  if (escreve) rl._writeToOutput = (s) => escreve(escondido && !s.includes('\n') && !s.startsWith('\r') ? '*' : escondido && !s.includes('\n') ? '' : s);
  rl.on('line', (l) => { if (esperando) { const f = esperando; esperando = null; f(l); } else linhas.push(l); });
  rl.on('SIGINT', () => { diz('\nCancelado.'); process.exit(1); });
  rl.on('close', () => { if (rl) { fimEntrada = true; esperando?.(''); } });
}
function fecharTeclado() { const r = rl; rl = null; r?.close(); }
function perguntar(texto, segredo) {
  abrirTeclado();
  process.stdout.write(texto);
  if (linhas.length) { const l = linhas.shift(); diz(); return Promise.resolve(l.trim()); }
  if (fimEntrada) throw new Parar('Sem resposta do teclado.');
  escondido = Boolean(segredo);
  return new Promise((r) => { esperando = (l) => { escondido = false; r(l.trim()); }; });
}
async function simNao(texto, padrao) {
  for (;;) {
    const r = (await perguntar(`${texto} [${padrao ? 'S/n' : 's/N'}]: `)).toLowerCase();
    if (!r) return padrao;
    if (/^s(im)?$/.test(r)) return true;
    if (/^n([aã]o)?$/.test(r)) return false;
  }
}

/* ---------- comandos do Windows ---------- */
function rodar(cmd, args) {
  if (teste) { fs.appendFileSync(path.join(teste, 'comandos.log'), `${JSON.stringify([cmd, ...args])}\n`); return simular(cmd, args); }
  const r = spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', cmd), args, { encoding: 'latin1', windowsHide: true });
  return { ok: r.status === 0, saida: `${r.stdout || ''}${r.stderr || ''}${r.error ? r.error.message : ''}`.trim() };
}
function simular(cmd, args) { // só nos testes: o "agendador" liga e desliga o processo de verdade
  const pid = path.join(teste, 'pid'), casa = lerRegistro()?.casa;
  const matar = () => { if (fs.existsSync(pid)) { try { process.kill(Number(fs.readFileSync(pid))); } catch { /* já parou */ } fs.rmSync(pid); } };
  if (args[0] === '/run') { matar(); const p = spawn(noDe(casa), [path.join(casa, 'app', 'windows', 'servico.js')], { detached: true, stdio: 'ignore', env: { PATH: process.env.PATH } }); p.unref(); fs.writeFileSync(pid, String(p.pid)); }
  if (args[0] === '/end' || args[0] === '/delete') matar();
  return { ok: true, saida: '' };
}
const lerRegistro = () => { try { return JSON.parse(fs.readFileSync(registro, 'utf8')); } catch { return null; } };
const noDe = (casa) => path.join(casa, 'node', 'node.exe');
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- configuração (.env) ---------- */
const lerEnv = (casa) => { try { return parseEnv(fs.readFileSync(path.join(casa, '.env'), 'utf8')); } catch { return {}; } };
function gravarEnv(casa, mudancas) {
  const arq = path.join(casa, '.env');
  let t = fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8') : '# Configuração da Gibimania. Não compartilhe este arquivo.\n';
  for (const [k, v] of Object.entries(mudancas)) {
    const aspas = ["'", '"', '`'].find((a) => !String(v).includes(a));
    const linha = `${k}=${aspas}${v}${aspas}`, re = new RegExp(`^${k}=.*$`, 'm');
    t = re.test(t) ? t.replace(re, () => linha) : `${t.replace(/\n*$/, '\n')}${linha}\n`;
  }
  const lido = parseEnv(t);
  for (const [k, v] of Object.entries(mudancas)) if (lido[k] !== String(v)) throw new Parar('Essa senha tem uma combinação de símbolos que não dá para guardar. Tente outra.');
  fs.writeFileSync(arq + '.novo', t); fs.renameSync(arq + '.novo', arq);
}
async function pedirSenha() {
  for (;;) {
    const s = await perguntar('Crie a senha do admin (mínimo 8 caracteres; Enter para eu gerar uma): ', true);
    if (!s) { const g = randomBytes(9).toString('base64url'); return { senha: g, gerada: true }; }
    if (s.length < 8) { aviso('Muito curta: use pelo menos 8 caracteres.'); continue; }
    if (s.includes('\\') || ["'", '"', '`'].every((a) => s.includes(a))) { aviso('Não use barra invertida ( \\ ) na senha.'); continue; }
    if (s === await perguntar('Repita a senha: ', true)) return { senha: s };
    aviso('As duas não são iguais. Vamos de novo.');
  }
}

/* ---------- rede ---------- */
const livreEm = (porta, host) => new Promise((r) => { const s = net.createServer().once('error', (e) => r(e.code === 'EAFNOSUPPORT' || e.code === 'EADDRNOTAVAIL')).listen({ port: porta, host, exclusive: true }, () => s.close(() => r(true))); });
const responde = (porta) => new Promise((r) => { const s = net.connect(porta, '127.0.0.1'); s.setTimeout(700, () => { s.destroy(); r(false); }); s.once('connect', () => { s.destroy(); r(true); }).once('error', () => r(false)); });
const livre = async (p) => !(await responde(p)) && (await livreEm(p, '0.0.0.0')) && (await livreEm(p, '::'));
async function portaAdmin(porta) { let p = porta + 1; while (!(await livre(p))) p++; return p; }
async function pedirPorta() {
  let sugestao = 3790; while (sugestao < 3890 && !(await livre(sugestao))) sugestao++;
  if (sugestao !== 3790) aviso(`A porta 3790 já está em uso por outro programa. Sugiro a ${sugestao}.`);
  for (;;) {
    const r = await perguntar(`Porta do site [${sugestao}]: `), p = r ? Number(r) : sugestao;
    if (!Number.isInteger(p) || p < 1024 || p > 65535) { aviso('Digite um número entre 1024 e 65535.'); continue; }
    if (await livre(p)) return p;
    aviso(`A porta ${p} já está em uso por outro programa.`);
  }
}
const enderecos = () => Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')).map((i) => i.address);
function abrirFirewall(casa) { const e = lerEnv(casa); firewall([e.PORT, e.ADMIN_EXTERNO === 'sim' && e.PORT_ADMIN].filter(Boolean).join(','), e.FIREWALL === 'sim'); }
function firewall(porta, liberar) {
  rodar('netsh.exe', ['advfirewall', 'firewall', 'delete', 'rule', `name=${REGRA}`]);
  if (!liberar) return;
  const r = rodar('netsh.exe', ['advfirewall', 'firewall', 'add', 'rule', `name=${REGRA}`, 'dir=in', 'action=allow', 'protocol=TCP', `localport=${porta}`]);
  if (r.ok) ok(`Liberado no firewall do Windows: ${porta.replace(',', ' e ')}`); else aviso(`Não consegui liberar a porta ${porta} no firewall: ${r.saida}`);
}

/* ---------- serviço ---------- */
const ligar = () => rodar('schtasks.exe', ['/run', '/tn', TAREFA]);
async function desligar(casa) {
  rodar('schtasks.exe', ['/end', '/tn', TAREFA]);
  const porta = Number(lerEnv(casa).PORT) || 3790;
  for (let i = 0; i < 30 && await nossa(porta); i++) await dorme(500);
  await dorme(500);
}
async function nossa(porta) {
  try { return (await (await fetch(`http://127.0.0.1:${porta}/health`, { signal: AbortSignal.timeout(1500) })).json()).app === 'gibiteca'; } catch { return false; }
}
async function esperarNoAr(casa) {
  const porta = Number(lerEnv(casa).PORT) || 3790;
  for (let i = 0; i < 60; i++) { if (await nossa(porta)) return true; await dorme(700); }
  return false;
}
function mostrarLog(casa, n = 25) {
  try { diz(fs.readFileSync(path.join(casa, 'dados', 'gibiteca.log'), 'utf8').trimEnd().split('\n').slice(-n).map((l) => `    ${l}`).join('\n')); }
  catch { diz('    (sem registros ainda)'); }
}
async function reiniciar(casa) {
  diz('  Reiniciando...'); await desligar(casa); ligar();
  if (await esperarNoAr(casa)) ok('Gibimania no ar'); else { aviso('Não subiu. Últimas linhas do registro:'); mostrarLog(casa); }
}
function criarTarefa(casa) {
  const xml = path.join(casa, 'tarefa.xml');
  fs.writeFileSync(xml, '\ufeff' + xmlTarefa(noDe(casa), path.join(casa, 'app', 'windows', 'servico.js'), casa), 'utf16le');
  const r = rodar('schtasks.exe', ['/create', '/tn', TAREFA, '/xml', xml, '/f']);
  fs.rmSync(xml, { force: true });
  if (!r.ok) throw new Parar(`Não consegui criar a tarefa que inicia a Gibimania com o Windows: ${r.saida}`);
}
function permissoes(casa) { // só administradores mexem; o serviço (Serviço Local) lê o programa e grava em dados
  const a = rodar('icacls.exe', [casa, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', '*S-1-5-19:(OI)(CI)RX', '/q']);
  const b = rodar('icacls.exe', [path.join(casa, 'dados'), '/grant:r', '*S-1-5-19:(OI)(CI)M', '/q']);
  if (!a.ok || !b.ok) throw new Parar(`Não consegui ajustar as permissões da pasta: ${a.saida} ${b.saida}`);
}

/* ---------- arquivos ---------- */
async function extrair(pacote, destino) {
  const z = new ZipReader(new Uint8ArrayReader(new Uint8Array(fs.readFileSync(pacote))));
  const itens = (await z.getEntries()).filter((e) => !e.directory); let n = 0, ultimo = -1;
  for (const e of itens) {
    const alvo = path.resolve(destino, e.filename);
    if (!alvo.startsWith(path.resolve(destino) + path.sep)) throw new Parar('Pacote inválido.');
    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    fs.writeFileSync(alvo, await e.getData(new Uint8ArrayWriter()));
    const p = Math.floor((++n / itens.length) * 10) * 10;
    if (p !== ultimo && process.stdout.isTTY) process.stdout.write(`\r  Copiando arquivos... ${p}%`); ultimo = p;
  }
  if (process.stdout.isTTY) process.stdout.write('\r');
  await z.close();
}
const insistir = async (f) => { for (let i = 0; ; i++) try { return f(); } catch (e) { // antivírus pode segurar arquivo recém-criado
  if (i > 20 || !['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY'].includes(e.code)) throw e; await dorme(500); } };
const mover = (a, b) => insistir(() => fs.renameSync(a, b));
const apagar = (p) => insistir(() => fs.rmSync(p, { recursive: true, force: true }));
function conferirNode(arq) {
  if (teste) return;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-AuthenticodeSignature -LiteralPath $env:GIB_ARQ).Status'], { encoding: 'utf8', env: { ...process.env, GIB_ARQ: arq }, windowsHide: true });
  if (/HashMismatch/.test(r.stdout || '')) throw new Parar('O arquivo node.exe do pacote está alterado ou danificado. Baixe o instalador de novo.');
}
async function pedirPasta() {
  for (;;) {
    const r = await perguntar('Pasta de instalação [C:\\Gibiteca]: ');
    const casa = path.resolve(teste ? path.join(teste, r || 'Gibiteca') : r || 'C:\\Gibiteca');
    if (!teste && !/^[a-z]:\\/i.test(casa)) { aviso('Use uma pasta em um disco local, como C:\\Gibiteca.'); continue; }
    if (/["%]/.test(casa) || casa === path.parse(casa).root) { aviso('Escolha uma pasta própria, como C:\\Gibiteca.'); continue; }
    // nunca mistura com a pasta de outra aplicação
    if (fs.existsSync(casa) && fs.readdirSync(casa).length && !fs.existsSync(path.join(casa, MARCA))) { aviso('Essa pasta já tem arquivos de outro programa. Escolha outra.'); continue; }
    return casa;
  }
}
function atalhos(casa, porta) {
  const bat = `@echo off\r\nchcp 65001 >nul\r\nset "GIB_BAT=%~f0"\r\nfltmc >nul 2>&1 || (powershell -NoProfile -Command "Start-Process -FilePath $env:GIB_BAT -Verb RunAs" & exit /b)\r\n"${noDe(casa)}" "${path.join(casa, 'painel.mjs')}" painel\r\n`;
  fs.writeFileSync(path.join(casa, 'Painel Gibimania.bat'), bat);
  try {
    fs.mkdirSync(areaPublica, { recursive: true });
    fs.writeFileSync(path.join(areaPublica, 'Painel Gibimania.bat'), bat);
    for (const f of ['Painel Gibiteca.bat', 'Admin Gibiteca.url']) fs.rmSync(path.join(areaPublica, f), { force: true }); // atalhos do nome antigo
    fs.rmSync(path.join(casa, 'Painel Gibiteca.bat'), { force: true });
    fs.writeFileSync(path.join(areaPublica, 'Admin Gibimania.url'), `[InternetShortcut]\r\nURL=http://localhost:${porta}/admin/\r\n`);
  } catch (e) { aviso(`Não consegui criar os atalhos na área de trabalho (${e.message}). O painel está em ${casa}.`); }
}

/* ---------- instalar / atualizar ---------- */
async function instalar() {
  const pacote = path.join(aqui, 'gibiteca.pacote'), nodeNovo = path.join(aqui, 'node.exe');
  for (const f of [pacote, nodeNovo]) if (!fs.existsSync(f)) throw new Parar('Faltam arquivos do instalador. Extraia o ZIP inteiro para uma pasta e tente de novo.');
  conferirNode(nodeNovo);
  const reg = lerRegistro(), antes = reg && fs.existsSync(path.join(reg.casa, MARCA)) && fs.existsSync(path.join(reg.casa, '.env')) ? reg : null;
  let casa, cfg = {}, senhaGerada = null;
  diz(`\n  GIBIMANIA ${VERSAO}\n  ----------------`);
  if (antes) {
    casa = antes.casa;
    diz(`  Já existe uma instalação em ${casa} (versão ${antes.versao}).\n  Vou atualizar o programa e manter senha, Telegram, prateleiras e capas.\n`);
    if (!await simNao('Continuar?', true)) throw new Parar('Nada foi alterado.');
    const e = lerEnv(casa), porta = Number(e.PORT) || 3790;
    if (!e.PORT_ADMIN) { // versões até 1.1 não tinham o acesso criptografado
      const adm = await simNao('Abrir o admin de fora da VPS, com conexão criptografada?', true);
      cfg = { PORT: porta, PORT_ADMIN: await portaAdmin(porta), ADMIN_EXTERNO: adm ? 'sim' : 'nao', FIREWALL: adm ? 'sim' : e.FIREWALL || 'nao' };
    }
  } else {
    diz('  Aperte Enter para aceitar o que está entre colchetes.\n');
    casa = await pedirPasta();
    const porta = await pedirPorta(), s = await pedirSenha(); if (s.gerada) senhaGerada = s.senha;
    const externo = await simNao('Liberar o site para celulares fora da VPS (abre a porta no firewall)?', true);
    const adm = externo && await simNao('Abrir também o admin de fora, com conexão criptografada?', true);
    cfg = { ADMIN_SENHA: s.senha, PORT: porta, PASTA_DADOS: 'dados', PORT_ADMIN: await portaAdmin(porta), ADMIN_EXTERNO: adm ? 'sim' : 'nao', FIREWALL: externo ? 'sim' : 'nao' };
  }

  diz();
  fs.mkdirSync(path.join(casa, 'dados'), { recursive: true });
  fs.writeFileSync(path.join(casa, MARCA), 'Pasta criada pelo instalador da Gibimania.\r\n');
  permissoes(casa); // antes de gravar a senha
  const novo = path.join(casa, 'app.novo'), app = path.join(casa, 'app'), velho = path.join(casa, 'app.antigo');
  await apagar(velho); await apagar(noDe(casa) + '.antigo'); // sobras de antes, com o site ainda no ar
  await apagar(novo); await extrair(pacote, novo); ok('Arquivos copiados');

  if (antes) {
    await desligar(casa);
    const copia = path.join(casa, 'copias', new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-'));
    fs.mkdirSync(copia, { recursive: true });
    for (const [de, para] of [['.env', '.env'], [path.join('dados', 'catalogo.json'), 'catalogo.json']]) if (fs.existsSync(path.join(casa, de))) fs.copyFileSync(path.join(casa, de), path.join(copia, para));
    ok(`Cópia de segurança em ${copia}`);
  }
  if (Object.keys(cfg).length) gravarEnv(casa, cfg);
  const porta = Number(lerEnv(casa).PORT) || 3790;

  const noDestino = noDe(casa), noVelho = noDestino + '.antigo';
  const voltar = async () => { // desfaz: volta o programa que funcionava
    if (!fs.existsSync(velho)) return false;
    await desligar(casa); await apagar(app); await mover(velho, app);
    if (fs.existsSync(noVelho)) { await apagar(noDestino); await mover(noVelho, noDestino); }
    ligar(); return esperarNoAr(casa);
  };
  try {
    if (fs.existsSync(app)) await mover(app, velho);
    await mover(novo, app);
    fs.mkdirSync(path.dirname(noDestino), { recursive: true });
    if (fs.existsSync(noDestino)) await mover(noDestino, noVelho);
    fs.copyFileSync(nodeNovo, noDestino); if (teste) fs.chmodSync(noDestino, 0o755);
    fs.mkdirSync(path.dirname(registro), { recursive: true });
    fs.writeFileSync(registro, JSON.stringify({ casa, versao: antes?.versao || VERSAO }));
    criarTarefa(casa); ok('Programada para iniciar junto com o Windows');
    if (Object.keys(cfg).length) abrirFirewall(casa);
    ligar();
    if (!await esperarNoAr(casa)) throw new Parar('O servidor não respondeu.');
  } catch (e) {
    aviso(e.message); diz('  Últimas linhas do registro:'); mostrarLog(casa);
    if (antes) throw new Parar(await voltar() ? 'A atualização falhou e a versão anterior voltou ao ar. Mande uma foto desta tela.' : 'A atualização falhou e a versão anterior também não subiu. Mande uma foto desta tela.');
    throw new Parar('A instalação não terminou. Mande uma foto desta tela; pode rodar o INSTALAR de novo depois.');
  }
  fs.copyFileSync(path.join(aqui, 'instalar.mjs'), path.join(casa, 'painel.mjs'));
  fs.writeFileSync(registro, JSON.stringify({ casa, versao: VERSAO }));
  atalhos(casa, porta);
  for (const p of [velho, noVelho]) await apagar(p).catch(() => {});
  ok(`Gibimania ${VERSAO} no ar`);

  resumo(casa, senhaGerada);
}
function resumo(casa, senha) {
  const e = lerEnv(casa), p = e.PORT, ips = enderecos();
  diz('\n  ================ PRONTO ================');
  diz(`  Admin (dentro da VPS): http://localhost:${p}/admin/`);
  if (senha) diz(`  Senha do admin:        ${senha}   <- anote agora`);
  if (e.FIREWALL === 'sim') {
    for (const ip of ips) diz(`  Endereço para o app:   http://${ip}:${p}`);
    if (e.ADMIN_EXTERNO === 'sim') {
      for (const ip of ips) diz(`  Admin de fora da VPS:  https://${ip}:${e.PORT_ADMIN}/admin/`);
      diz('  O navegador vai avisar que não conhece o certificado: escolha Avançado e\n  continue. A conexão é criptografada mesmo assim.');
    }
    diz(`  Se não abrir de fora, libere ${[p, e.ADMIN_EXTERNO === 'sim' && e.PORT_ADMIN].filter(Boolean).join(' e ')} (TCP) também no painel do\n  provedor da VPS e confira se o IP acima é o público.`);
  }
  diz('  Para vincular o Telegram, abra o admin e toque em "Vincular Telegram".');
  diz('  Na área de trabalho: "Admin Gibimania" e "Painel Gibimania".');
}
/* ---------- painel ---------- */
async function painel() {
  const reg = lerRegistro(); if (!reg) throw new Parar('A Gibimania não está instalada.');
  const casa = reg.casa;
  for (;;) {
    const e = lerEnv(casa), porta = Number(e.PORT) || 3790, noAr = await nossa(porta);
    diz(`\n  PAINEL GIBIMANIA ${reg.versao}\n  Situação: ${noAr ? 'no ar' : 'PARADA'} | porta ${porta}\n`);
    diz('  1  Ver endereços\n  2  Reiniciar\n  3  Parar\n  5  Trocar a senha do admin');
    diz(`  6  Admin de fora da VPS: ${e.ADMIN_EXTERNO === 'sim' ? 'liberado' : 'bloqueado'} (mudar)\n  7  Firewall do Windows: ${e.FIREWALL === 'sim' ? 'liberado' : 'fechado'} (mudar)\n  8  Ver registro de erros\n  9  Desinstalar\n  0  Sair`);
    const o = await perguntar('\nEscolha: ');
    try {
      if (o === '0' || o === '') return;
      else if (o === '1') resumo(casa);
      else if (o === '2') await reiniciar(casa);
      else if (o === '3') { await desligar(casa); ok('Parada. Ela volta quando o Windows reiniciar ou pela opção 2.'); }
      else if (o === '5') { const s = await pedirSenha(); gravarEnv(casa, { ADMIN_SENHA: s.senha }); if (s.gerada) diz(`  Nova senha: ${s.senha}   <- anote agora`); await reiniciar(casa); }
      else if (o === '6') {
        const abrir = e.ADMIN_EXTERNO !== 'sim';
        gravarEnv(casa, { ADMIN_EXTERNO: abrir ? 'sim' : 'nao', PORT_ADMIN: e.PORT_ADMIN || await portaAdmin(porta), ...(abrir ? { FIREWALL: 'sim' } : {}) });
        abrirFirewall(casa); await reiniciar(casa); if (abrir) resumo(casa);
      } else if (o === '7') { gravarEnv(casa, { FIREWALL: e.FIREWALL === 'sim' ? 'nao' : 'sim' }); abrirFirewall(casa); if (e.FIREWALL === 'sim') ok('Portas fechadas para fora'); }
      else if (o === '8') mostrarLog(casa, 40);
      else if (o === '9') { if (await desinstalar(casa)) return; }
    } catch (x) { aviso(x.message); }
  }
}
async function desinstalar(casa) {
  if (!fs.existsSync(path.join(casa, MARCA))) throw new Parar('Não reconheci a pasta de instalação; nada foi apagado.');
  if (!await simNao('Desinstalar a Gibimania desta VPS?', false)) return false;
  const tudo = await perguntar('Digite APAGAR para apagar também prateleiras, capas e senha, ou Enter para guardar: ') === 'APAGAR';
  await desligar(casa);
  rodar('schtasks.exe', ['/delete', '/tn', TAREFA, '/f']); firewall('', false);
  for (const f of ['Painel Gibimania.bat', 'Admin Gibimania.url']) fs.rmSync(path.join(areaPublica, f), { force: true });
  fs.rmSync(registro, { force: true });
  for (const f of ['app', 'app.novo', 'app.antigo', 'painel.mjs']) await apagar(path.join(casa, f));
  if (tudo) for (const f of ['dados', 'copias', '.env', MARCA]) await apagar(path.join(casa, f));
  // este programa roda pelo node.exe instalado: a pasta dele sai alguns segundos depois de fechar
  const alvos = [path.join(casa, 'node')];
  if (teste) { for (const a of alvos) await apagar(a); fs.rmSync(path.join(casa, 'Painel Gibimania.bat'), { force: true }); }
  else spawn('cmd.exe', ['/d', '/s', '/c', `"ping -n 6 127.0.0.1 >nul & rmdir /s /q "${alvos[0]}" & del /q "${path.join(casa, 'Painel Gibimania.bat')}"${tudo ? ` & rmdir "${casa}"` : ''}"`],
    { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true, cwd: os.tmpdir() }).unref();
  ok(tudo ? 'Tudo removido.' : `Programa removido. Seus dados continuam em ${casa}.`);
  if (!tudo) diz('  Para voltar, rode o INSTALAR e escolha a mesma pasta.');
  return true;
}

let codigo = 0;
try { await (process.argv[2] === 'painel' ? painel() : instalar()); }
catch (e) { codigo = 1; diz(); aviso(e instanceof Parar ? e.message : `Erro inesperado: ${e.stack}`); }
try { await perguntar('\nAperte Enter para fechar.'); } catch { /* sem teclado */ }
fecharTeclado(); process.exit(codigo);
