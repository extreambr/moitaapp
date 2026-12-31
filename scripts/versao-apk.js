// Descreve o APK publicado, para o app saber que há versão nova: node scripts/versao-apk.js Gibimania.apk > versao.json
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const ler = (c) => fs.readFileSync(new URL(`../${c}`, import.meta.url), 'utf8'), apk = fs.readFileSync(process.argv[2]);
console.log(JSON.stringify({ versao: JSON.parse(ler('package.json')).version, tamanho: apk.length, sha256: createHash('sha256').update(apk).digest('hex'), notas: ler('android/novidades.txt').trim() }));
