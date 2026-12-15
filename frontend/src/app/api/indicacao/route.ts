import type { NextRequest } from 'next/server';
import { limparCodigo } from '@/lib/indicacao';
import { apelidoDoCookie, conferirNoBackend, gravarCookieIndicacao, responderIndicacao } from '@/lib/server/indicacaoBff';

// Sem ?codigo: a indicação guardada neste navegador. Com ?codigo: confere o que foi digitado.
export async function GET(request: NextRequest) {
  const codigo = request.nextUrl.searchParams.get('codigo');
  return responderIndicacao(
    await conferirNoBackend(request, codigo === null ? apelidoDoCookie(request) : limparCodigo(codigo)),
  );
}

// Link ?ref: o primeiro clique vence, a não ser que aquele embaixador não esteja mais ativo.
export async function POST(request: NextRequest) {
  const corpo = (await request.json().catch(() => null)) as { apelido?: unknown } | null;

  const guardada = await conferirNoBackend(request, apelidoDoCookie(request));
  if (guardada !== null) return responderIndicacao(guardada);

  const nova = await conferirNoBackend(request, limparCodigo(corpo?.apelido));
  const res = responderIndicacao(nova);
  if (nova) gravarCookieIndicacao(res, nova.apelido);
  return res;
}
