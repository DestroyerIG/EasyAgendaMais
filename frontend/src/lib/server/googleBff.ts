import { NextResponse, type NextRequest } from 'next/server';
import { resolveAppUrl } from '@/lib/appUrl';

// Login com Google pelo BFF: o backend devolve selos (HMAC) e este lado guarda em cookies httpOnly
// no domínio do site e faz os redirecionamentos.

export const COOKIE_FLUXO = 'g_fluxo';
export const COOKIE_CADASTRO = 'g_cadastro';
export const VALIDADE_FLUXO_S = 10 * 60;
export const VALIDADE_CADASTRO_S = 30 * 60;

export const cookieGoogle = (name: string, value: string, maxAge: number) => ({
  name,
  value,
  maxAge,
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  // A volta do Google é navegação vinda de outro site: "lax" manda o cookie nela.
  sameSite: 'lax' as const,
  path: '/api/auth/google',
});

export const apagarCookieGoogle = (res: NextResponse, name: string) => res.cookies.set(cookieGoogle(name, '', 0));

export type ResultadoGoogle = 'entrou' | 'completar' | 'erro';

/** Volta para a tela do site que conclui o login. Usa a URL configurada, não a origem interna do container. */
export function voltarAoSite(resultado: ResultadoGoogle, motivo?: string): NextResponse {
  const url = new URL('/auth/callback', resolveAppUrl());
  url.searchParams.set('google', resultado);
  if (motivo) url.searchParams.set('motivo', motivo);
  return NextResponse.redirect(url, 302);
}

/** Código de erro do backend → motivo mostrado na tela. */
export function motivoDoErro(codigo: unknown): string {
  switch (codigo) {
    case 'GOOGLE_CANCELADO': return 'cancelado';
    case 'GOOGLE_EXPIRADO': return 'expirado';
    case 'GOOGLE_OUTRA_CONTA': return 'outra_conta';
    case 'GOOGLE_INDISPONIVEL': return 'indisponivel';
    case 'UNAUTHORIZED': return 'bloqueada';
    case 'RATE_LIMIT_AUTH': return 'tentativas';
    default: return 'google';
  }
}

export const lerCookie = (request: NextRequest, name: string): string | null => request.cookies.get(name)?.value || null;
