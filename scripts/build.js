// Monta o app web em server/public/app (é também o conteúdo do APK).
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), de = (...p) => path.join(raiz, ...p);
const mod = (...p) => de('node_modules', ...p), saida = de('server/public/app');
fs.rmSync(saida, { recursive: true, force: true }); fs.mkdirSync(saida, { recursive: true });
await build({ entryPoints: [de('leitor/src/app.js')], outfile: path.join(saida, 'app.js'), bundle: true, format: 'esm', minify: true, target: 'chrome100', legalComments: 'none',
  external: ['module', 'fs', 'path', 'url'], define: { 'process.env.NODE_ENV': '"production"' } });
await build({ entryPoints: [de('leitor/src/detector-worker.js')], outfile: path.join(saida, 'detector.js'), bundle: true, format: 'iife', minify: true, target: 'chrome100', legalComments: 'none' });
const { version } = JSON.parse(fs.readFileSync(de('package.json')));
fs.writeFileSync(path.join(saida, 'app.js'), fs.readFileSync(path.join(saida, 'app.js'), 'utf8').replace('__VERSAO_APP__', version));
await build({ entryPoints: [de('leitor/src/capa-admin.js')], outfile: de('server/public/admin/capa.js'), bundle: true, format: 'esm', minify: true, target: 'chrome100', legalComments: 'none',
  external: ['module', 'fs', 'path', 'url'], define: { 'process.env.NODE_ENV': '"production"' } });
for (const f of ['index.html', 'app.css', 'config.js', 'manifest.webmanifest', 'detector.wasm']) fs.copyFileSync(de('leitor', f), path.join(saida, f));
for (const d of ['icones', 'exemplo']) fs.cpSync(de('leitor', d), path.join(saida, d), { recursive: true });
fs.copyFileSync(mod('pdfjs-dist/legacy/build/pdf.worker.min.mjs'), path.join(saida, 'pdf.worker.js'));
fs.copyFileSync(mod('node-unrar-js/esm/js/unrar.wasm'), path.join(saida, 'unrar.wasm'));
for (const d of ['cmaps', 'standard_fonts', 'wasm']) fs.cpSync(mod('pdfjs-dist', d), path.join(saida, 'pdf', d), { recursive: true });
let css = ''; fs.mkdirSync(path.join(saida, 'fontes'));
for (const [fam, nome, pesos] of [['barlow', 'Barlow', [400, 500, 600]], ['barlow-condensed', 'Barlow Condensed', [800]]]) for (const p of pesos) {
  const f = `${fam}-latin-${p}-normal.woff2`; fs.copyFileSync(mod('@fontsource', fam, 'files', f), path.join(saida, 'fontes', f));
  css += `@font-face{font-family:"${nome}";font-weight:${p};font-display:swap;src:url(fontes/${f}) format("woff2")}\n`;
}
fs.writeFileSync(path.join(saida, 'fontes.css'), css);
const v = createHash('sha256').update(fs.readFileSync(path.join(saida, 'app.js'))).update(fs.readFileSync(path.join(saida, 'app.css'))).update(fs.readFileSync(path.join(saida, 'index.html'))).digest('hex').slice(0, 10);
fs.writeFileSync(path.join(saida, 'sw.js'), fs.readFileSync(de('leitor/sw.js'), 'utf8').replace('__VERSAO__', v));
fs.copyFileSync(mod('sortablejs/Sortable.min.js'), de('server/public/admin/sortable.min.js'));
console.log(`App montado em server/public/app (versão ${v})`);
