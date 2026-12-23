// Certificado próprio, para o admin de fora da VPS trafegar criptografado sem precisar de domínio.
// O navegador avisa que não conhece o certificado: é esperado, a conexão continua criptografada.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { X509Certificate } from 'node:crypto';

export async function certificado(dados) {
  const pasta = path.join(dados, 'tls'), k = path.join(pasta, 'chave.pem'), c = path.join(pasta, 'certificado.pem');
  try { // também serve para colocar aqui um certificado de verdade
    const cert = fs.readFileSync(c, 'utf8');
    if (new Date(new X509Certificate(cert).validTo) - Date.now() > 15 * 864e5) return { key: fs.readFileSync(k, 'utf8'), cert };
  } catch { /* primeira vez */ }
  const m = await import('selfsigned'), { generate } = m.default ?? m;
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => ({ type: 7, ip: i.address }));
  const p = await generate([{ name: 'commonName', value: 'Gibiteca' }], { keySize: 2048, algorithm: 'sha256', notAfterDate: new Date(Date.now() + 800 * 864e5),
    extensions: [{ name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, ...ips] }] });
  fs.mkdirSync(pasta, { recursive: true });
  fs.writeFileSync(k, p.private, { mode: 0o600 }); fs.writeFileSync(c, p.cert);
  return { key: p.private, cert: p.cert };
}
