// Conecta uma conta do Telegram e grava a sessão no .env. Rode uma vez: npm run telegram-login
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import tg from 'telegram';

const env = path.join(process.env.GIBITECA_CASA || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), '.env');
if (fs.existsSync(env)) process.loadEnvFile(env);
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
console.log('Pegue api_id e api_hash em https://my.telegram.org > API development tools\n');
const apiId = process.env.TELEGRAM_API_ID || (await rl.question('api_id: ')).trim();
const apiHash = process.env.TELEGRAM_API_HASH || (await rl.question('api_hash: ')).trim();
const c = new tg.TelegramClient(new tg.sessions.StringSession(''), Number(apiId), apiHash, { connectionRetries: 5 });
await c.start({
  phoneNumber: () => rl.question('Telefone com DDI (ex.: +5521999999999): '),
  phoneCode: () => rl.question('Código que chegou no Telegram: '),
  password: () => rl.question('Senha da verificação em duas etapas: '),
  onError: (e) => console.error('Erro:', e.message),
});
const novo = { TELEGRAM_API_ID: apiId, TELEGRAM_API_HASH: apiHash, TELEGRAM_SESSION: c.session.save() };
let t = fs.existsSync(env) ? fs.readFileSync(env, 'utf8') : '';
for (const [k, v] of Object.entries(novo)) {
  const re = new RegExp(`^${k}=.*$`, 'm');
  t = re.test(t) ? t.replace(re, () => `${k}=${v}`) : `${t.replace(/\n*$/, '\n')}${k}=${v}\n`;
}
fs.writeFileSync(env, t, { mode: 0o600 });
console.log('\nPronto: sessão gravada no .env. Reinicie o servidor. Não compartilhe esse arquivo: ele dá acesso à conta.');
await c.disconnect(); rl.close(); process.exit(0);
