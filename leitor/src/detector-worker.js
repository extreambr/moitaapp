// Procura balões e cenas em segundo plano, para a tela nunca travar.
import { acharBalao } from './balao.js';
import { acharQuadro, listarQuadros } from './quadro.js';
const paginas = new Map();
export function responder({ tipo, chave, img, x, y, de }) {
  if (tipo === 'pagina') { paginas.set(chave, img); return true; }
  if (tipo === 'soltar') return paginas.delete(chave); // a tela avisa quando a página sai; nunca some a que está aberta
  if (tipo === 'esquecer') { paginas.clear(); return true; }
  const p = paginas.get(chave); if (!p) return null;
  if (tipo === 'balao') return acharBalao(p, x, y);
  if (tipo === 'quadro') return acharQuadro(p, x, y);
  return listarQuadros(p, de);
}
if (typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope)
  onmessage = ({ data }) => { let r = null; try { r = responder(data); } catch (e) { console.error(e); } postMessage({ n: data.n, r }); };
