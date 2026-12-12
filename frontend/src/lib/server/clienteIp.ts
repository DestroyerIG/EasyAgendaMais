// IP de quem abriu o site, para os limites de tentativa do backend. A conexão com a API sai sempre
// deste servidor, então o IP da pessoa vai num cabeçalho, junto com o segredo compartilhado
// (BFF_SHARED_SECRET): o backend só confia nele quando o segredo confere.

export const CABECALHO_IP = 'x-cliente-ip';
export const CABECALHO_SEGREDO = 'x-bff-segredo';

/**
 * O proxy da frente (Traefik no EasyPanel, a borda da Vercel) grava x-real-ip com o endereço da
 * conexão e acrescenta esse endereço no fim do x-forwarded-for. O começo do x-forwarded-for pode
 * ter vindo do próprio navegador, então só vale o último item.
 */
export function ipDoCliente(request: Request): string | null {
  const real = request.headers.get('x-real-ip')?.trim();
  if (real) return real;
  const ultimo = request.headers
    .get('x-forwarded-for')
    ?.split(',')
    .map((parte) => parte.trim())
    .filter(Boolean)
    .pop();
  return ultimo || null;
}

/** Cabeçalhos para o backend. Vazio sem o segredo configurado (o backend usa o IP da conexão). */
export function cabecalhosDoCliente(request?: Request | null): Record<string, string> {
  const segredo = process.env.BFF_SHARED_SECRET;
  if (!request || !segredo) return {};
  const ip = ipDoCliente(request);
  return ip ? { [CABECALHO_IP]: ip, [CABECALHO_SEGREDO]: segredo } : {};
}
