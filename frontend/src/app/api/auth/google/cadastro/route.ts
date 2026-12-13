import type { NextRequest } from 'next/server';
import { errorResponse, requestBackendAuth, successResponse } from '@/lib/server/authBff';
import { COOKIE_CADASTRO, lerCookie } from '@/lib/server/googleBff';

const EXPIROU = 'O tempo para completar o cadastro acabou. Entre com o Google de novo.';

// E-mail, nome e plano de quem entrou com o Google e ainda vai se cadastrar.
export async function GET(request: NextRequest) {
  const cadastro = lerCookie(request, COOKIE_CADASTRO);
  if (!cadastro) return errorResponse(401, null, EXPIROU);
  const upstream = await requestBackendAuth('google/cadastro', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cadastro }),
    cliente: request,
  });
  if (!upstream.response) return errorResponse(502, null, 'Falha ao comunicar com o serviço de autenticação.');
  if (!upstream.response.ok) return errorResponse(upstream.response.status, upstream.payload, EXPIROU);
  return successResponse(upstream.payload);
}
