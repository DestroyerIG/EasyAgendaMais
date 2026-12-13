import { NextResponse, type NextRequest } from 'next/server';
import { requestBackendAuth } from '@/lib/server/authBff';
import { COOKIE_FLUXO, VALIDADE_FLUXO_S, cookieGoogle, voltarAoSite } from '@/lib/server/googleBff';

// "Continuar com Google": pede ao backend a URL do Google e o fluxo selado, guarda o fluxo e vai.
export async function GET(request: NextRequest) {
  const plano = request.nextUrl.searchParams.get('plano');
  const upstream = await requestBackendAuth('google/inicio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(plano ? { plano } : {}),
    cliente: request,
  });
  const dados = (upstream.payload?.data ?? null) as { url?: unknown; fluxo?: unknown } | null;
  const url = typeof dados?.url === 'string' ? dados.url : '';
  if (!upstream.response?.ok || !url.startsWith('https://accounts.google.com/') || typeof dados?.fluxo !== 'string') {
    return voltarAoSite('erro', 'indisponivel');
  }
  const res = NextResponse.redirect(url, 302);
  res.cookies.set(cookieGoogle(COOKIE_FLUXO, dados.fluxo, VALIDADE_FLUXO_S));
  return res;
}
