import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { criarApp } from './app.js';
import https from 'node:https';
import { abrirConta } from './conta.js';
import { certificado } from './tls.js';

// Onde ficam .env e dados. O instalador do Windows separa isso do programa, para atualizar sem perder nada.
const raiz = process.env.GIBITECA_CASA || path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
if (fs.existsSync(path.join(raiz, '.env'))) process.loadEnvFile(path.join(raiz, '.env'));
const e = process.env;
if (!e.ADMIN_SENHA || e.ADMIN_SENHA.length < 8) {
  console.error('Defina ADMIN_SENHA (mínimo 8 caracteres) no arquivo .env. Veja o .env.example.');
  process.exit(1);
}
const dados = path.resolve(raiz, e.PASTA_DADOS || 'dados');
fs.mkdirSync(dados, { recursive: true });
const arqSegredo = path.join(dados, 'segredo.txt');
if (!fs.existsSync(arqSegredo)) fs.writeFileSync(arqSegredo, randomBytes(32).toString('hex'), { mode: 0o600 });

const telegram = abrirConta({ arquivo: path.join(dados, 'telegram.json'), maxMB: Number(e.TELEGRAM_MAX_MB) || 600,
  env: { apiId: e.TELEGRAM_API_ID, apiHash: e.TELEGRAM_API_HASH, sessao: e.TELEGRAM_SESSION } });
const adminExterno = e.ADMIN_EXTERNO !== 'nao', portaSegura = adminExterno ? Number(e.PORT_ADMIN) || 0 : 0;
const app = criarApp({ dados, senha: e.ADMIN_SENHA, segredo: fs.readFileSync(arqSegredo, 'utf8'), telegram, adminExterno, portaSegura });
const porta = Number(e.PORT) || 3790;
app.listen(porta, () => {
  console.log(`Gibimania no ar: http://localhost:${porta}/admin/  (app: /app/)`);
  console.log(telegram.configurado ? 'Telegram: conta conectada, capas pela primeira página.' : 'Telegram: sem conta conectada, só dados públicos. Vincule pelo admin.');
}).on('error', (err) => { console.error(err.code === 'EADDRINUSE' ? `A porta ${porta} já está em uso. Troque PORT no .env.` : err); process.exit(1); });
if (portaSegura) {
  https.createServer(await certificado(dados), app).listen(portaSegura, () => console.log(`Admin de fora, criptografado: porta ${portaSegura}`))
    .on('error', (err) => console.error(`Porta ${portaSegura} (admin de fora) não abriu: ${err.message}`)); // o app continua no ar
}
