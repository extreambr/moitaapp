// Acha o quadrinho do catálogo que corresponde a um arquivo baixado: mesmo nome e tamanho parecido.
// O Telegram pode acrescentar " (1)" ao baixar de novo; isso só é tirado do arquivo baixado,
// para não confundir com anos no título, como "(2015)".
const norm = (n) => (n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9.]+/g, '');
export function casar(arquivo, itens) {
  const nomes = [norm(arquivo.name), norm(arquivo.name.replace(/\s*\(\d{1,3}\)(?=\.\w+$)/, ''))];
  const perto = (x) => !x.tamanho || Math.abs(x.tamanho - arquivo.size) < x.tamanho * 0.03 + 4096;
  const c = itens.filter((x) => x.arquivo && nomes.includes(norm(x.arquivo)) && perto(x));
  return c.sort((a, b) => Math.abs((a.tamanho || 0) - arquivo.size) - Math.abs((b.tamanho || 0) - arquivo.size))[0] || null;
}
