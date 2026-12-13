import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// Login com Google feito pelo backend (OAuth 2.0 + OpenID Connect, com PKCE). Regras puras.

export const VALIDADE_FLUXO_MS = 10 * 60 * 1000;
export const VALIDADE_CADASTRO_MS = 30 * 60 * 1000;

const aleatorio = (): string => randomBytes(32).toString('base64url');

/** PKCE (RFC 7636): o verificador fica no cookie; o desafio vai para o Google. */
export const desafioPkce = (verificador: string): string => createHash('sha256').update(verificador).digest('base64url');

export interface FluxoGoogle {
  state: string;
  verificador: string;
  nonce: string;
  /** Plano escolhido na página de preços, para o cadastro de quem é novo. */
  plano: string | null;
  exp: number;
}

export const novoFluxo = (plano: string | null, agora: number = Date.now()): FluxoGoogle => ({
  state: aleatorio(),
  verificador: aleatorio(),
  nonce: aleatorio(),
  plano,
  exp: agora + VALIDADE_FLUXO_MS,
});

/** Identidade do Google de quem ainda não tem conta: vai assinada num cookie até completar o cadastro. */
export interface IdentidadeGoogle {
  sub: string;
  email: string;
  nome: string;
  plano: string | null;
  exp: number;
}

// ─── Cookies assinados ────────────────────────────────────────────────────────

const chave = (): string => {
  const segredo = process.env.JWT_SECRET || (process.env.NODE_ENV === 'test' ? 'test-secret' : '');
  if (!segredo) throw new Error('JWT_SECRET não configurado');
  return segredo;
};

// Prefixo por uso: uma assinatura de um cookie não vale para outro.
const assinar = (uso: string, carga: string): string =>
  createHmac('sha256', chave()).update(`google-login:${uso}:${carga}`).digest('base64url');

export const selar = (uso: string, dados: object): string => {
  const carga = Buffer.from(JSON.stringify(dados)).toString('base64url');
  return `${carga}.${assinar(uso, carga)}`;
};

/** Devolve os dados se a assinatura confere e não venceu; senão null. */
export const abrir = <T extends { exp: number }>(uso: string, selado: unknown, agora: number = Date.now()): T | null => {
  if (typeof selado !== 'string') return null;
  const [carga, assinatura] = selado.split('.');
  if (!carga || !assinatura) return null;
  const esperada = Buffer.from(assinar(uso, carga));
  const recebida = Buffer.from(assinatura);
  if (esperada.length !== recebida.length || !timingSafeEqual(esperada, recebida)) return null;
  try {
    const dados = JSON.parse(Buffer.from(carga, 'base64url').toString('utf8')) as T;
    if (typeof dados.exp !== 'number' || dados.exp < agora) return null;
    return dados;
  } catch {
    return null;
  }
};

export const mesmoTexto = (a: unknown, b: unknown): boolean => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

// ─── id_token ─────────────────────────────────────────────────────────────────

const EMISSORES = new Set(['https://accounts.google.com', 'accounts.google.com']);

export interface IdTokenValido {
  sub: string;
  email: string;
  nome: string;
}

/**
 * Confere o id_token que veio direto do endpoint de token do Google (HTTPS, com o segredo do
 * cliente). Nesse caso o OpenID Connect (3.1.3.7) dispensa conferir a assinatura: valem o TLS
 * e estas checagens. Devolve null se qualquer uma falhar.
 */
export const validarIdToken = (
  idToken: unknown,
  { clientId, nonce, agora = Date.now() }: { clientId: string; nonce: string; agora?: number }
): IdTokenValido | null => {
  if (typeof idToken !== 'string') return null;
  let c: Record<string, unknown>;
  try {
    c = JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!EMISSORES.has(String(c.iss))) return null;
  if (!clientId || !aud.includes(clientId)) return null;
  if (aud.length > 1 && c.azp !== clientId) return null;
  if (typeof c.exp !== 'number' || c.exp * 1000 <= agora) return null;
  if (!mesmoTexto(c.nonce, nonce)) return null;
  if (c.email_verified !== true && c.email_verified !== 'true') return null;
  if (typeof c.sub !== 'string' || !c.sub || typeof c.email !== 'string' || !c.email) return null;
  return {
    sub: c.sub,
    email: c.email.trim().toLowerCase(),
    nome: typeof c.name === 'string' ? c.name.slice(0, 255) : '',
  };
};

const PLANOS = new Set(['basico', 'profissional', 'premium']);
export const planoValido = (plano: unknown): string | null =>
  typeof plano === 'string' && PLANOS.has(plano) ? plano : null;
