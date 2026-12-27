// Ponte com detector.wasm (código em leitor/nativo): os pixels de uma página entram, balões e quadros saem.
let mod = null, aberta = null; // aberta: página que está na memória do módulo agora
export async function iniciar(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes, {}); mod = instance.exports;
}
function abrir(p) {
  if (aberta?.p === p) return aberta.em;
  if (aberta) mod.free(aberta.em);
  const em = mod.malloc(p.data.length); new Uint8Array(mod.memory.buffer, em, p.data.length).set(p.data);
  aberta = { p, em }; return em;
}
/** Libera a cópia da página, se for a que está aberta. */
export function largar(p) { if (aberta && (!p || aberta.p === p)) { mod.free(aberta.em); aberta = null; } }
function lerBalao(em) {
  const [x, y, w, h, tx, ty, tw, th, m] = new Int32Array(mod.memory.buffer, em, 9);
  const mascara = new Uint8Array(mod.memory.buffer, m, w * h).slice(); mod.free(m);
  return { x, y, w, h, mascara, texto: { x: tx, y: ty, w: tw, h: th } };
}
export function acharBalao(p, x, y) {
  const em = abrir(p), s = mod.malloc(36), b = mod.det_balao(em, p.width, p.height, x, y, s) ? lerBalao(s) : null;
  mod.free(s); return b;
}
export function acharTodos(p) {
  const em = abrir(p), s = mod.malloc(36 * 200), n = mod.det_todos(em, p.width, p.height, s, 200), l = [];
  for (let i = 0; i < n; i++) l.push(lerBalao(s + i * 36));
  mod.free(s); return l;
}
export function listarQuadros(p, direitaEsquerda) {
  const em = abrir(p), s = mod.malloc(16 * 200), n = mod.det_quadros(em, p.width, p.height, direitaEsquerda ? 1 : 0, s, 200), v = new Int32Array(mod.memory.buffer, s, n * 4), l = [];
  for (let i = 0; i < n; i++) l.push({ x: v[i * 4], y: v[i * 4 + 1], w: v[i * 4 + 2], h: v[i * 4 + 3] });
  mod.free(s); return l;
}
export const memoria = () => mod.memory.buffer.byteLength;
