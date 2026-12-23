// Abre PDF, CBR/RAR e CBZ/ZIP. O formato vem do conteúdo, porque muito ".cbr" é ZIP renomeado.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { ZipReader, ZipWriter, BlobReader, BlobWriter, configure } from '@zip.js/zip.js';
import { createExtractorFromData } from 'node-unrar-js/esm/index.esm.js';

configure({ useWebWorkers: false });
const BASE = globalThis.GIBITECA_RECURSOS || document.baseURI; // o admin usa os arquivos do app
const url = (p) => new URL(p, BASE).href;
pdfjs.GlobalWorkerOptions.workerSrc = url('pdf.worker.js');

const IMAGEM = /\.(jpe?g|png|webp|gif|bmp|avif)$/i;
const ordem = new Intl.Collator('pt', { numeric: true, sensitivity: 'base' });
const servePagina = (n) => IMAGEM.test(n) && !/(^|[\\/])(__MACOSX|\.)/.test(n);
const TIPOS = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif' };
const tipo = (n) => TIPOS[n.split('.').pop().toLowerCase()];
export const LADO_MAX = 2600;

export async function formatoDe(blob) {
  const s = String.fromCharCode(...new Uint8Array(await blob.slice(0, 8).arrayBuffer()));
  return s.startsWith('%PDF') ? 'pdf' : s.startsWith('PK') ? 'zip' : s.startsWith('Rar!') ? 'rar' : null;
}

/** Prepara o arquivo para guardar. CBR vira um ZIP sem compressão: depois cada página abre na hora. */
export async function preparar(blob, aoProgredir) {
  const f = await formatoDe(blob);
  if (!f) throw new Error('Esse arquivo não é PDF, CBR nem CBZ');
  if (f !== 'rar') return { formato: f, blob };
  const wasmBinary = await (await fetch(url('unrar.wasm'))).arrayBuffer();
  let paginas;
  const zip = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
  try {
    const rar = await createExtractorFromData({ wasmBinary, data: await blob.arrayBuffer() });
    const total = [...rar.getFileList().fileHeaders].filter((h) => servePagina(h.name)).length;
    paginas = 0;
    for (const a of rar.extract({ files: (h) => !h.flags.directory && servePagina(h.name) }).files) {
      if (!a.extraction) continue;
      await zip.add(a.fileHeader.name.replaceAll('\\', '/'), new BlobReader(new Blob([a.extraction])));
      aoProgredir?.(++paginas / total);
      await new Promise((r) => setTimeout(r)); // deixa a tela respirar
    }
  } catch (e) {
    throw new Error(/password/i.test(`${e.reason} ${e.message}`) ? 'Esse CBR tem senha' : 'Não consegui abrir esse CBR. O arquivo pode estar incompleto');
  }
  if (!paginas) throw new Error('Não achei páginas dentro desse arquivo');
  return { formato: 'zip', blob: await zip.close() };
}

/** Devolve { total, desenhar(i) -> canvas, fechar() } */
export async function abrirLivro(blob, formato) {
  return formato === 'pdf' ? abrirPdf(blob) : abrirZip(blob);
}

async function abrirZip(blob) {
  const zip = new ZipReader(new BlobReader(blob));
  let ent;
  try { ent = (await zip.getEntries()).filter((e) => !e.directory && servePagina(e.filename)); }
  catch { throw new Error('Arquivo incompleto ou danificado'); }
  if (!ent.length) throw new Error('Não achei páginas dentro desse arquivo');
  ent.sort((a, b) => ordem.compare(a.filename, b.filename));
  return {
    total: ent.length,
    async desenhar(i) {
      const b = await ent[i].getData(new BlobWriter(tipo(ent[i].filename)));
      const im = await createImageBitmap(b);
      const k = Math.min(1, LADO_MAX / Math.max(im.width, im.height));
      const c = tela(im.width * k, im.height * k), g = c.getContext('2d');
      g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height); im.close();
      return c;
    },
    /** pedaço da página (frações) lido do arquivo original, com `larg` pixels de largura */
    async recorte(i, q, larg) {
      const im = await createImageBitmap(await ent[i].getData(new BlobWriter(tipo(ent[i].filename))));
      const sw = q.w * im.width, sh = q.h * im.height, c = tela(larg, (larg * sh) / sw), g = c.getContext('2d');
      g.imageSmoothingQuality = 'high'; g.drawImage(im, q.x * im.width, q.y * im.height, sw, sh, 0, 0, c.width, c.height); im.close();
      return c;
    },
    fechar: () => zip.close(),
  };
}
const tela = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });

class Pedacos extends pdfjs.PDFDataRangeTransport { // lê o PDF aos pedaços, sem pôr tudo na memória
  constructor(blob) { super(blob.size, null); this.blob = blob; }
  requestDataRange(a, b) { this.blob.slice(a, b).arrayBuffer().then((d) => this.onDataRange(a, new Uint8Array(d))); }
}
async function abrirPdf(blob) {
  const t = pdfjs.getDocument({ range: new Pedacos(blob), disableAutoFetch: true, disableStream: true, rangeChunkSize: 262144, isEvalSupported: false, verbosity: 0,
    cMapUrl: url('pdf/cmaps/'), cMapPacked: true, standardFontDataUrl: url('pdf/standard_fonts/'), wasmUrl: url('pdf/wasm/') });
  let pdf;
  try { pdf = await t.promise; } catch (e) { await t.destroy(); throw new Error(e.name === 'PasswordException' ? 'Esse PDF tem senha' : 'Não consegui abrir esse PDF. O arquivo pode estar incompleto'); }
  return {
    total: pdf.numPages,
    async desenhar(i) {
      const p = await pdf.getPage(i + 1), v1 = p.getViewport({ scale: 1 });
      const v = p.getViewport({ scale: Math.min(1800 / v1.width, LADO_MAX / v1.height) });
      const c = tela(v.width, v.height);
      await p.render({ canvas: c, viewport: v }).promise; p.cleanup();
      return c;
    },
    async recorte(i, q, larg) { // no PDF, desenha de novo no tamanho final
      const p = await pdf.getPage(i + 1), v1 = p.getViewport({ scale: 1 }), scale = larg / (q.w * v1.width);
      const v = p.getViewport({ scale, offsetX: -q.x * v1.width * scale, offsetY: -q.y * v1.height * scale });
      const c = tela(larg, q.h * v1.height * scale);
      await p.render({ canvas: c, viewport: v }).promise; p.cleanup();
      return c;
    },
    fechar: () => t.destroy(),
  };
}

/** Só a primeira página, sem converter o arquivo inteiro. Aceita também uma imagem. */
export async function primeiraPagina(blob) {
  const f = await formatoDe(blob);
  if (!f && (/^image\//.test(blob.type) || IMAGEM.test(blob.name || ''))) return desenharImagem(blob);
  if (!f) throw new Error('Esse arquivo não é PDF, CBR, CBZ nem imagem');
  if (f !== 'rar') { const l = await abrirLivro(blob, f); try { return await l.desenhar(0); } finally { l.fechar(); } }
  let primeira;
  try {
    const wasmBinary = await (await fetch(url('unrar.wasm'))).arrayBuffer();
    const rar = await createExtractorFromData({ wasmBinary, data: await blob.arrayBuffer() });
    const nome = [...rar.getFileList().fileHeaders].filter((h) => !h.flags.directory && servePagina(h.name)).map((h) => h.name).sort(ordem.compare)[0];
    if (!nome) throw new Error('vazio');
    const [a] = [...rar.extract({ files: [nome] }).files];
    primeira = new Blob([a.extraction], { type: tipo(nome) });
  } catch { throw new Error('Não consegui abrir esse CBR. O arquivo pode estar incompleto ou ter senha'); }
  return desenharImagem(primeira);
}
async function desenharImagem(b) {
  const im = await createImageBitmap(b), k = Math.min(1, LADO_MAX / Math.max(im.width, im.height));
  const c = tela(im.width * k, im.height * k), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height); im.close();
  return c;
}

export async function miniatura(canvas, largura = 360) {
  const c = tela(largura, (canvas.height * largura) / canvas.width), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.drawImage(canvas, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.84));
}
