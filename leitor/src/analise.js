// Quadros e balões de cada página: procura uma vez e guarda no aparelho.
import * as B from './banco.js';
import { analisar } from './detector.js';
const LADO = 1100, VERSAO = 1; // muda quando o detector mudar, para refazer o que está guardado

export function medida(t) { const k = Math.min(1, LADO / Math.max(t.width, t.height)); return [Math.round(t.width * k), Math.round(t.height * k)]; }
export function pixels(t) {
  const c = document.createElement('canvas'); [c.width, c.height] = medida(t);
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(t, 0, 0, c.width, c.height);
  const { data, width, height } = g.getImageData(0, 0, c.width, c.height); c.width = c.height = 0; return { data, width, height };
}
const fechar = (m) => { const b = new Uint8Array((m.length + 7) >> 3); for (let i = 0; i < m.length; i++) if (m[i]) b[i >> 3] |= 1 << (i & 7); return b; }; // 8 pontos por byte
const abrir = (b, n) => { const m = new Uint8Array(n); for (let i = 0; i < n; i++) m[i] = (b[i >> 3] >> (i & 7)) & 1; return m; };
export const guardar = (chave, { quadros, baloes, w, h }) => B.gravarAnalise(chave, { v: VERSAO, w, h, quadros, baloes: baloes.map((b) => ({ ...b, mascara: fechar(b.mascara) })) }).catch((e) => console.warn('Análise não guardada', e));
const ler = async (chave, w, h) => { const g = chave && await B.lerAnalise(chave).catch(() => null); return g && g.v === VERSAO && Math.abs(g.w - w) < 2 && Math.abs(g.h - h) < 2 ? g : null; };

/** chave: "livro:página". Devolve { quadros, baloes, w, h }. */
export async function analisarPagina(chave, tela, aoQuadros) {
  const [w, h] = medida(tela), g = await ler(chave, w, h);
  if (g) { aoQuadros?.(g.quadros); return { ...g, baloes: g.baloes.map((b) => ({ ...b, mascara: abrir(b.mascara, b.w * b.h) })) }; }
  if (!tela.width) return { quadros: [], baloes: [], w, h }; // a página saiu da memória enquanto esperava
  const r = { ...(await analisar(pixels(tela), aoQuadros)), w, h };
  if (r.baloes && chave) await guardar(chave, r);
  r.baloes ??= []; return r;
}
