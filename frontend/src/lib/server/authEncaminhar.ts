import type { NextRequest } from 'next/server';
import {
  errorResponse,
  extractAuthTokens,
  requestBackendAuth,
  setAuthCookies,
  successResponse,
} from '@/lib/server/authBff';

/**
 * POST do navegador para uma rota de login do backend, com o mesmo corpo JSON. Quando a resposta
 * traz a sessão (token e refreshToken), grava os cookies no domínio do site e tira os tokens do
 * corpo. Sem sessão (esqueci a senha, reenvio), só repassa a resposta.
 */
export async function encaminharAuth(rota: string, request: NextRequest, falha: string) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse(400, null, 'Corpo JSON inválido.');
  }

  const upstream = await requestBackendAuth(rota, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cliente: request,
  });

  if (!upstream.response || upstream.networkError) {
    return errorResponse(upstream.timedOut ? 504 : 502, null, 'Falha ao comunicar com o serviço de autenticação.');
  }
  if (!upstream.response.ok) {
    return errorResponse(upstream.response.status, upstream.payload, falha);
  }

  const response = successResponse(upstream.payload, upstream.response.status);
  const { accessToken, refreshToken } = extractAuthTokens(upstream.payload);
  if (accessToken && refreshToken) setAuthCookies(response, accessToken, refreshToken);
  return response;
}
