import type { NextRequest } from 'next/server';
import { extractAuthTokens, requestBackendAuth, setAuthCookies } from '@/lib/server/authBff';
import {
  COOKIE_CADASTRO,
  COOKIE_FLUXO,
  VALIDADE_CADASTRO_S,
  apagarCookieGoogle,
  cookieGoogle,
  lerCookie,
  motivoDoErro,
  voltarAoSite,
} from '@/lib/server/googleBff';

// O Google volta para cá. O backend confere fluxo, state e código; aqui só guardamos o resultado.
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const corpo = {
    fluxo: lerCookie(request, COOKIE_FLUXO) ?? undefined,
    state: q.get('state') ?? undefined,
    code: q.get('code') ?? undefined,
    error: q.get('error') ?? undefined,
  };
  const upstream = await requestBackendAuth('google/callback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
    cliente: request,
  });

  const dados = (upstream.payload?.data ?? null) as Record<string, unknown> | null;
  let res;
  if (!upstream.response?.ok || !dados) {
    const erro = upstream.payload?.error as { code?: unknown } | undefined;
    res = voltarAoSite('erro', upstream.response ? motivoDoErro(erro?.code) : 'indisponivel');
  } else if (dados.resultado === 'completar' && typeof dados.cadastro === 'string') {
    res = voltarAoSite('completar');
    res.cookies.set(cookieGoogle(COOKIE_CADASTRO, dados.cadastro, VALIDADE_CADASTRO_S));
  } else {
    const { accessToken, refreshToken } = extractAuthTokens(upstream.payload);
    if (dados.resultado === 'entrou' && accessToken && refreshToken) {
      res = voltarAoSite('entrou');
      setAuthCookies(res, accessToken, refreshToken);
    } else {
      res = voltarAoSite('erro', 'google');
    }
  }
  apagarCookieGoogle(res, COOKIE_FLUXO);
  return res;
}
