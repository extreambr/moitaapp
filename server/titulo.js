// Transforma nome de arquivo em título legível.
export function limparTitulo(nome) {
  let t = String(nome || '').replace(/\.(cbr|cbz|cb7|pdf|rar|zip)$/i, '');
  t = t.replace(/\[[^\]]*\]|\{[^}]*\}/g, ' ')          // [scan], {grupo}
    .replace(/(^|[\s_(-])@\w+/g, '$1')                  // @canal
    .replace(/https?:\/\/\S+|t\.me\/\S+/gi, ' ')
    .replace(/_/g, ' ');
  if (!/\s/.test(t.trim())) t = t.replace(/[.+]/g, ' '); // Nome.do.Arquivo
  t = t.replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–.]+|[\s\-–.]+$/g, '').trim();
  return t.slice(0, 200) || 'Sem título';
}
export const ehQuadrinho = (nome) => /\.(cbr|cbz|pdf|rar|zip)$/i.test(nome || '');
