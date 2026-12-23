// Extrai a primeira página (capa) de PDF, CBR/RAR ou CBZ/ZIP e devolve um JPEG reduzido.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { createExtractorFromData } from 'node-unrar-js';
import { ZipReader, BlobReader, Uint8ArrayWriter, configure } from '@zip.js/zip.js';

configure({ useWebWorkers: false });
const IMAGEM = /\.(jpe?g|png|webp|gif|bmp|avif)$/i;
const LARGURA = 480;
export const naturais = new Intl.Collator('pt', { numeric: true, sensitivity: 'base' });
const servePagina = (n) => IMAGEM.test(n) && !/(^|\/)(__MACOSX|\.)/.test(n);

async function reduzir(fonte, w, h) {
  const lw = Math.min(LARGURA, w), lh = Math.round((h * lw) / w);
  const c = createCanvas(lw, lh), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, lw, lh);
  g.drawImage(fonte, 0, 0, lw, lh);
  return c.encode('jpeg', 82);
}

export async function capaDeImagem(buffer) {
  const img = await loadImage(buffer);
  if (!img.width || !img.height || img.width * img.height > 120e6) throw new Error('Imagem inválida');
  return reduzir(img, img.width, img.height);
}

async function capaPdf(arquivo) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const raiz = path.dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json')));
  const dir = (n) => path.join(raiz, n) + path.sep;
  const tarefa = pdfjs.getDocument({
    data: new Uint8Array(await fs.promises.readFile(arquivo)), verbosity: 0, isEvalSupported: false,
    standardFontDataUrl: dir('standard_fonts'), cMapUrl: dir('cmaps'), cMapPacked: true, wasmUrl: dir('wasm'),
  });
  try {
    const pdf = await tarefa.promise, pag = await pdf.getPage(1);
    const v1 = pag.getViewport({ scale: 1 });
    const v = pag.getViewport({ scale: 960 / v1.width });
    const c = createCanvas(Math.ceil(v.width), Math.ceil(v.height));
    await pag.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: v }).promise;
    return await reduzir(c, c.width, c.height);
  } finally { await tarefa.destroy(); }
}

async function capaZip(arquivo) {
  const zip = new ZipReader(new BlobReader(await fs.openAsBlob(arquivo)));
  try {
    const ent = (await zip.getEntries()).filter((e) => !e.directory && servePagina(e.filename))
      .sort((a, b) => naturais.compare(a.filename, b.filename))[0];
    if (!ent) throw new Error('Nenhuma imagem dentro do arquivo');
    return await capaDeImagem(Buffer.from(await ent.getData(new Uint8ArrayWriter())));
  } finally { await zip.close(); }
}

async function capaRar(arquivo) {
  const b = await fs.promises.readFile(arquivo);
  const rar = await createExtractorFromData({ data: b.buffer.slice(b.byteOffset, b.byteOffset + b.length) });
  const nomes = [...rar.getFileList().fileHeaders].filter((h) => !h.flags.directory && servePagina(h.name.replaceAll('\\', '/')))
    .map((h) => h.name).sort(naturais.compare);
  if (!nomes.length) throw new Error('Nenhuma imagem dentro do arquivo');
  const [f] = [...rar.extract({ files: [nomes[0]] }).files];
  if (!f?.extraction) throw new Error('Não consegui abrir a primeira página');
  return capaDeImagem(Buffer.from(f.extraction));
}

// Muitos ".cbr" são ZIP renomeados: o formato vem do conteúdo, não da extensão.
export async function extrairCapa(arquivo) {
  const fd = await fs.promises.open(arquivo), b = Buffer.alloc(8);
  await fd.read(b, 0, 8, 0); await fd.close();
  const s = b.toString('latin1');
  if (s.startsWith('%PDF')) return capaPdf(arquivo);
  if (s.startsWith('PK')) return capaZip(arquivo);
  if (s.startsWith('Rar!')) return capaRar(arquivo);
  throw new Error('Formato não reconhecido (esperado PDF, CBR ou CBZ)');
}
