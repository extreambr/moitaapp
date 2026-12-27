// Procura balões e cenas em segundo plano, para a tela nunca travar.
import { acharBalao } from './balao.js';
import { acharQuadro, listarQuadros } from './quadro.js';
import { acharTodos, ordenarBaloes, mesmoBalao } from './baloes.js';
const achados = new WeakMap(); // todos os balões de cada página
const paginas = new Map();
export function responder({ tipo, chave, img, x, y, de, pontos, extra }) {
  if (tipo === 'pagina') { paginas.set(chave, img); return true; }
  if (tipo === 'soltar') return paginas.delete(chave); // a tela avisa quando a página sai; nunca some a que está aberta
  if (tipo === 'esquecer') { paginas.clear(); return true; }
  const p = paginas.get(chave); if (!p) return null;
  if (tipo === 'balao') return acharBalao(p, x, y);
  if (tipo === 'quadro') return acharQuadro(p, x, y);
  if (tipo === 'lista') return listar(p, de, pontos, extra);
  return listarQuadros(p, de);
}
// pontos: a ordem ajustada pela pessoa (em frações da página). extra: balão que só o toque achou
function listar(p, de, pontos = [], extra) {
  let l = achados.get(p); if (!l) achados.set(p, l = acharTodos(p));
  if (extra && !l.some((b) => mesmoBalao(b, extra))) l.push(extra);
  const em = ([x, y]) => (b) => x * p.width >= b.x && x * p.width <= b.x + b.w && y * p.height >= b.y && y * p.height <= b.y + b.h;
  for (const q of pontos) if (!l.some(em(q))) { const b = acharBalao(p, q[0] * p.width, q[1] * p.height); if (b) l.push(b); }
  const resto = ordenarBaloes(l, listarQuadros(p, de), de, p.width, p.height), escolhidos = [];
  for (const q of pontos) { const k = resto.findIndex(em(q)); if (k >= 0) escolhidos.push(...resto.splice(k, 1)); }
  return [...escolhidos, ...resto];
}
if (typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope)
  onmessage = ({ data }) => { let r = null; try { r = responder(data); } catch (e) { console.error(e); } postMessage({ n: data.n, r }); };
