// Procura balões e cenas em segundo plano, para a tela nunca travar. Guarda só a última página recebida.
import { acharBalao, acharTodos, iniciar, largar, listarQuadros } from './nativo.js';
let pronto = null, pagina = null;
export async function responder({ tipo, img, x, y, wasm }) {
  await (pronto ??= fetch(wasm).then((r) => r.arrayBuffer()).then(iniciar));
  if (img) { largar(); pagina = img; }
  if (tipo === 'esquecer') { largar(); pagina = null; return true; }
  if (!pagina) return null;
  if (tipo === 'balao') return acharBalao(pagina, x, y);
  if (tipo === 'cenas') return listarQuadros(pagina, false);
  const l = acharTodos(pagina); largar(); pagina = null; return l; // 'todos': é o último pedido de cada página
}
if (typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope)
  onmessage = async ({ data }) => { let r = null; try { r = await responder(data); } catch (e) { console.error(e); } postMessage({ n: data.n, r }); };
