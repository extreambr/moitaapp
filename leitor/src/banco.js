// Biblioteca interna: tudo fica no aparelho (IndexedDB). Nada é enviado para fora.
let db, memoria; // memoria: só quando o navegador bloqueia o armazenamento (navegação privada)
const pedido = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
/** Devolve false se nada puder ser guardado depois de fechar. */
export async function abrirBanco() {
  try { await abrirDeVerdade(); return true; }
  catch (e) { console.warn('Sem IndexedDB:', e); memoria = {}; return false; }
}
async function abrirDeVerdade() {
  const r = indexedDB.open('gibiteca', 2);
  r.onupgradeneeded = (e) => {
    if (e.oldVersion < 2) r.result.createObjectStore('analises'); // quadros e balões de cada página: "livro:página"
    if (e.oldVersion >= 1) return;
    r.result.createObjectStore('livros', { keyPath: 'id' });
    r.result.createObjectStore('arquivos');      // conteúdo separado, para listar sem carregar
    r.result.createObjectStore('prateleiras', { keyPath: 'id' });
    r.result.createObjectStore('config');
  };
  db = await pedido(r); db.onversionchange = () => db.close();
  navigator.storage?.persist?.().catch(() => {});
}
function lojaEmMemoria(nome) {
  const m = memoria[nome] ??= new Map(), ped = (v) => { const r = { result: v }; queueMicrotask(() => r.onsuccess?.()); return r; };
  return { getAll: () => ped([...m.values()]), get: (k) => ped(m.get(k)), put: (v, k) => { m.set(k ?? v.id, v); }, delete: (k) => { m.delete(k); }, count: () => ped(0) };
}
async function tx(lojas, modo, f) {
  if (memoria) return f(...[].concat(lojas).map(lojaEmMemoria));
  const t = db.transaction(lojas, modo);
  const fim = new Promise((ok, no) => { t.oncomplete = ok; t.onabort = t.onerror = () => no(t.error || new Error('Falha ao gravar')); });
  const [v] = await Promise.all([f(...[].concat(lojas).map((l) => t.objectStore(l))), fim]);
  return v;
}
export const listar = (loja) => tx(loja, 'readonly', (s) => pedido(s.getAll()));
export const gravar = (loja, v) => tx(loja, 'readwrite', (s) => { s.put(v); });
export const gravarVarios = (loja, l) => tx(loja, 'readwrite', (s) => { l.forEach((v) => s.put(v)); });
export const apagar = (loja, k) => tx(loja, 'readwrite', (s) => { s.delete(k); });
export const gravarLivro = (livro, blob) => tx(['livros', 'arquivos'], 'readwrite', (l, a) => { l.put(livro); a.put(blob, livro.id); });
const paginasDe = (id) => IDBKeyRange.bound(`${id}:`, `${id}:\uffff`);
export const apagarLivro = (id) => tx(['livros', 'arquivos', 'analises'], 'readwrite', (l, a, n) => { l.delete(id); a.delete(id); n.delete(paginasDe(id)); });
export const lerAnalise = (k) => tx('analises', 'readonly', (s) => pedido(s.get(k)));
export const gravarAnalise = (k, v) => tx('analises', 'readwrite', (s) => { s.put(v, k); });
export const contarAnalises = (id) => tx('analises', 'readonly', (s) => pedido(s.count(paginasDe(id))));
export const lerArquivo = (id) => tx('arquivos', 'readonly', (s) => pedido(s.get(id)));
export const lerConfig = (k, padrao) => tx('config', 'readonly', (s) => pedido(s.get(k))).then((v) => v ?? padrao);
export const gravarConfig = (k, v) => tx('config', 'readwrite', (s) => { s.put(v, k); });
