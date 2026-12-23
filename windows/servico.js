// Mantém o servidor no ar: grava o log e religa se ele cair. Quem inicia é o Agendador de Tarefas.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const casa = process.env.GIBITECA_CASA || path.join(app, '..');
const log = path.join(casa, 'dados', 'gibiteca.log');
fs.mkdirSync(path.dirname(log), { recursive: true });
function anotar(t) {
  try {
    if (fs.existsSync(log) && fs.statSync(log).size > 5e6) fs.renameSync(log, log + '.antigo');
    fs.appendFileSync(log, t);
  } catch { /* disco cheio ou arquivo em uso: o servidor continua */ }
}
const hora = () => new Date().toLocaleString('pt-BR');
let quedas = 0;
function ligar() {
  const inicio = Date.now();
  anotar(`\n[${hora()}] Iniciando\n`);
  // o canal ipc faz o servidor sair junto se este processo for encerrado
  const f = spawn(process.execPath, ['--import', "data:text/javascript,process.on('disconnect',()=>process.exit(0))", path.join(app, 'server', 'index.js')],
    { cwd: app, env: { ...process.env, GIBITECA_CASA: casa }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true });
  f.stdout.on('data', anotar); f.stderr.on('data', anotar);
  f.on('error', (e) => anotar(`${e.message}\n`));
  f.on('close', (c) => {
    quedas = Date.now() - inicio > 60000 ? 1 : quedas + 1;
    const espera = Math.min(60, 3 * quedas);
    anotar(`[${hora()}] O servidor parou (código ${c}). Religando em ${espera} s\n`);
    setTimeout(ligar, espera * 1000);
  });
}
ligar();
