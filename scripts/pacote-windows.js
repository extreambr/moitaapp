// Monta o instalador do Windows: npm run pacote-windows  ->  saida/Gibimania-Instalador-Windows.zip
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), saida = path.join(raiz, 'saida');
const NODE = '22.24.0', SHA = 'f691be7921d1e32d13307f3ed4ef16958d2ea36b69586c5a51043cbd220ca825';
const sh = (c, a, cwd) => execFileSync(c, a, { cwd, stdio: ['ignore', 'pipe', 'inherit'] }).toString();
const { version } = JSON.parse(fs.readFileSync(path.join(raiz, 'package.json')));
fs.rmSync(saida, { recursive: true, force: true });
const app = path.join(saida, 'app'), kit = path.join(saida, 'Gibimania-Instalador'), arq = path.join(kit, 'arquivos');
fs.mkdirSync(app, { recursive: true }); fs.mkdirSync(arq, { recursive: true });
for (const f of ['package.json', 'package-lock.json', 'server', 'scripts/telegram-login.js', 'windows/servico.js']) fs.cpSync(path.join(raiz, f), path.join(app, f), { recursive: true });
fs.rmSync(path.join(app, 'server/public/app/pdf'), { recursive: true, force: true }); // servido pela dependência
sh('npm', ['ci', '--omit=dev', '--ignore-scripts', '--os=win32', '--cpu=x64'], app);
// tira o que não roda no servidor
const nm = path.join(app, 'node_modules');
for (const d of ['pdfjs-dist/build', 'pdfjs-dist/web', 'pdfjs-dist/types', 'pdfjs-dist/image_decoders', 'node-unrar-js/esm', '.bin']) fs.rmSync(path.join(nm, d), { recursive: true, force: true });
for (const f of fs.readdirSync(nm, { recursive: true })) if (/\.(map|d\.[mc]?ts)$/.test(f)) fs.rmSync(path.join(nm, f), { force: true });
sh('zip', ['-qr9', path.join(arq, 'gibiteca.pacote'), '.'], app);
sh('npm', ['pack', `node-win-x64@${NODE}`, '--pack-destination', saida], raiz);
sh('tar', ['xzf', path.join(saida, `node-win-x64-${NODE}.tgz`), '-C', saida, 'package/bin/node.exe']);
fs.renameSync(path.join(saida, 'package/bin/node.exe'), path.join(arq, 'node.exe'));
if (createHash('sha256').update(fs.readFileSync(path.join(arq, 'node.exe'))).digest('hex') !== SHA) throw new Error('node.exe diferente do esperado');
await build({ entryPoints: [path.join(raiz, 'windows/instalar.js')], outfile: path.join(arq, 'instalar.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node22', charset: 'utf8', define: { 'process.env.VERSAO_PACOTE': JSON.stringify(version) } });
for (const f of ['INSTALAR.bat', 'LEIA-ME.txt']) fs.copyFileSync(path.join(raiz, 'windows', f), path.join(kit, f));
sh('zip', ['-qr9', '../Gibimania-Instalador-Windows.zip'.slice(3), 'Gibimania-Instalador'], saida);
console.log('Pronto: saida/Gibimania-Instalador-Windows.zip');
