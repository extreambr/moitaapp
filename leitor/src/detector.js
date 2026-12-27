// Fala com o detector em segundo plano: um trabalhador para os toques (resposta rápida) e outro para a
// lista de cenas (demorada). Se o aparelho não permitir, faz na própria tela.
let aqui = null;
const local = (m) => (aqui ??= import('./detector-worker.js')).then((d) => d.responder(m)).catch(() => null);
function criar() {
  let w = null, n = 0; const espera = new Map(), paginas = [];
  try {
    w = new Worker(new URL('detector.js', document.baseURI));
    w.onmessage = ({ data }) => { espera.get(data.n)?.ok(data.r); espera.delete(data.n); };
    w.onerror = (e) => {
      console.warn('Detector em segundo plano indisponível', e.message); w = null;
      const pend = [...espera.values()]; espera.clear();
      Promise.all(paginas.map(local)).then(() => pend.forEach((p) => local(p.m).then(p.ok)));
    };
  } catch { w = null; }
  return (m) => {
    if (m.tipo === 'pagina') { paginas.push(m); } else if (m.tipo === 'soltar') { const i = paginas.findIndex((p) => p.chave === m.chave); if (i >= 0) paginas.splice(i, 1); } else if (m.tipo === 'esquecer') paginas.length = 0;
    if (!w) return local(m);
    return new Promise((ok) => { const k = ++n; espera.set(k, { ok, m }); w.postMessage({ ...m, n: k }); });
  };
}
const toques = criar(), cenas = criar(), listas = criar(); // listas: todos os balões da página, a mais demorada
export function pedir(m) {
  if (m.tipo === 'cenas') return cenas(m);
  if (m.tipo === 'lista') return listas(m);
  if (['pagina', 'soltar', 'esquecer'].includes(m.tipo)) { cenas(m); listas(m); }
  return toques(m);
}
