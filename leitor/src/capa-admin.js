// Usado pelo admin: tira a capa do arquivo no próprio navegador. O quadrinho não é enviado a lugar nenhum.
import { primeiraPagina, miniatura } from './arquivo.js';
export { casar } from './casar.js';
export async function capaDoArquivo(f) {
  const c = await primeiraPagina(f);
  try { return await miniatura(c, 600); } finally { c.width = c.height = 0; }
}
