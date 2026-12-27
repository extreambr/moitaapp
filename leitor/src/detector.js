// Fala com o detector em segundo plano: um trabalhador para os toques (resposta rápida) e outro para analisar
// páginas inteiras. Se o aparelho não permitir, faz na própria tela.
const wasm = new URL('detector.wasm', document.baseURI).href;
let aqui = null;
const local = (m) => (aqui ??= import('./detector-worker.js')).then((d) => d.responder({ ...m, wasm })).catch(() => null);
function criar(aoPerder) {
  let w = null, n = 0; const espera = new Map();
  try {
    w = new Worker(new URL('detector.js', document.baseURI));
    w.onmessage = ({ data }) => { espera.get(data.n)?.ok(data.r); espera.delete(data.n); };
    w.onerror = async (e) => {
      console.warn('Detector em segundo plano indisponível', e.message); w = null; aoPerder?.();
      const pend = [...espera.values()]; espera.clear(); for (const p of pend) p.ok(await local(p.m));
    };
  } catch { w = null; }
  return (m) => {
    if (!w) return local(m);
    return new Promise((ok) => { const k = ++n; espera.set(k, { ok, m }); w.postMessage({ ...m, wasm, n: k }); });
  };
}
let noToque = null; // página que o trabalhador dos toques já tem
const toques = criar(() => { noToque = null; }), fundo = criar();
/** Balão que contém o ponto. `pixels` só é chamada se a página ainda não foi mandada. */
export function balaoEm(chave, pixels, x, y) {
  const img = noToque === chave ? undefined : pixels(); noToque = chave;
  return toques({ tipo: 'balao', img, x, y });
}
export function esquecer() { if (noToque !== null) { noToque = null; toques({ tipo: 'esquecer' }); } }
let fila = Promise.resolve();
/** Quadros e balões da página, sem ordem. aoQuadros recebe os quadros antes, porque saem mais rápido. */
export function analisar(img, aoQuadros) {
  const f = fila.then(async () => {
    const quadros = (await fundo({ tipo: 'cenas', img })) || []; aoQuadros?.(quadros);
    return { quadros, baloes: await fundo({ tipo: 'todos' }) }; // baloes null: não deu para procurar
  });
  fila = f.catch(() => {}); return f;
}
