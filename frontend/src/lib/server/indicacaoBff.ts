import { NextResponse, type NextRequest } from 'next/server';
import { limparCodigo, type Indicacao } from '@/lib/indicacao';
import { requestBackendAuth } from '@/lib/server/authBff';

// O cookie guarda só o apelido do embaixador. Quem decide se ele vale é o backend, no cadastro.
export const COOKIE_INDICACAO = 'indicacao';
const VALIDADE_S = 60 * 24 * 60 * 60;

export const apelidoDoCookie = (request: NextRequest): string => limparCodigo(request.cookies.get(COOKIE_INDICACAO)?.value);

/** Null = não é embaixador ativo. Undefined = não deu para conferir. */
export async function conferirNoBackend(request: NextRequest, apelido: string): Promise<Indicacao | null | undefined> {
  if (!apelido) return null;
  const r = await requestBackendAuth(`indicacao/${encodeURIComponent(apelido)}`, { cliente: request }, 'embaixadores');
  if (!r.response || r.networkError) return undefined;
  if (r.response.status === 400 || r.response.status === 404) return null;
  if (!r.response.ok) return undefined;
  return (r.payload?.data as Indicacao | null | undefined) ?? null;
}

export function responderIndicacao(indicacao: Indicacao | null | undefined): NextResponse {
  if (indicacao === undefined) return NextResponse.json({ error: 'Não foi possível conferir a indicação.' }, { status: 502 });
  return NextResponse.json({ indicacao });
}

export function gravarCookieIndicacao(res: NextResponse, apelido: string): void {
  res.cookies.set({
    name: COOKIE_INDICACAO,
    value: apelido,
    maxAge: VALIDADE_S,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  });
}

/**
 * Corpo do cadastro com a indicação. Campo ausente: vale o cookie. Campo vazio: a pessoa apagou, então
 * não há indicação. A origem é decidida aqui, nunca pelo navegador.
 */
export function comIndicacao(request: NextRequest, corpo: Record<string, unknown>): Record<string, unknown> {
  const { codigoIndicacao, ...resto } = corpo;
  delete resto.origemIndicacao;
  const doCookie = apelidoDoCookie(request);
  const codigo = codigoIndicacao === undefined ? doCookie : limparCodigo(codigoIndicacao);
  if (!codigo) return resto;
  return { ...resto, codigoIndicacao: codigo, origemIndicacao: codigo === doCookie ? 'link' : 'codigo' };
}
