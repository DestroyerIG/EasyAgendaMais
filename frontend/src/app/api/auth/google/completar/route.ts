import type { NextRequest } from 'next/server';
import { errorResponse, extractAuthTokens, requestBackendAuth, setAuthCookies, successResponse } from '@/lib/server/authBff';
import { COOKIE_CADASTRO, apagarCookieGoogle, lerCookie } from '@/lib/server/googleBff';
import { comIndicacao } from '@/lib/server/indicacaoBff';

const EXPIROU = 'O tempo para completar o cadastro acabou. Entre com o Google de novo.';

// Dados do negócio de quem entrou com o Google: cria a conta e abre a sessão.
export async function POST(request: NextRequest) {
  const cadastro = lerCookie(request, COOKIE_CADASTRO);
  if (!cadastro) return errorResponse(401, null, EXPIROU);

  let dados: Record<string, unknown>;
  try {
    const lido = await request.json();
    dados = lido && typeof lido === 'object' && !Array.isArray(lido) ? (lido as Record<string, unknown>) : {};
  } catch {
    return errorResponse(400, null, 'Corpo JSON inválido.');
  }

  const upstream = await requestBackendAuth('google/completar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // A identidade vem só do cookie: o corpo não escolhe de quem é a conta.
    body: JSON.stringify({ ...comIndicacao(request, dados), cadastro }),
    cliente: request,
  });
  if (!upstream.response || upstream.networkError) {
    return errorResponse(502, null, 'Falha ao comunicar com o serviço de autenticação.');
  }
  if (!upstream.response.ok) {
    return errorResponse(upstream.response.status, upstream.payload, 'Não foi possível criar a conta.');
  }
  const { accessToken, refreshToken } = extractAuthTokens(upstream.payload);
  if (!accessToken || !refreshToken) return errorResponse(502, upstream.payload, 'Contrato de autenticação inválido.');

  const res = successResponse(upstream.payload);
  setAuthCookies(res, accessToken, refreshToken);
  apagarCookieGoogle(res, COOKIE_CADASTRO);
  return res;
}
