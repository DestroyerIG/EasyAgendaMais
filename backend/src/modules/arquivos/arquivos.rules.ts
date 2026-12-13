import { createHmac, timingSafeEqual } from 'node:crypto';

// Fotos guardadas no próprio servidor (sem Supabase Storage). Plano: docs/design/auth-proprio-postgres.md, 2.7.
//
// Duas áreas, com os mesmos caminhos que os arquivos tinham nos buckets do Supabase, para a cópia ser direta:
// - publico  (antigo bucket professional-photos): logo, capa, galeria e foto da profissional. Qualquer um vê.
// - clientes (antigo bucket client-photos): fotos das clientes (LGPD). Só por link assinado e de vida curta.

export type Area = 'publico' | 'clientes';
export const AREAS: readonly Area[] = ['publico', 'clientes'];

export type TipoImagem = 'image/jpeg' | 'image/png' | 'image/webp';

export const EXTENSAO: Record<TipoImagem, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

const TIPO_PELA_EXTENSAO: Record<string, TipoImagem> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export const VALIDADE_LINK_S = 600;

/**
 * Caminho aceito dentro de uma área: pastas e nome só com letras, números, ponto, hífen e sublinhado,
 * sem "." ou ".." como pasta, terminando numa extensão de imagem. Barra a saída da pasta (../) e
 * qualquer arquivo que não seja foto.
 */
export function caminhoValido(caminho: string): boolean {
  if (caminho.length === 0 || caminho.length > 300) return false;
  const partes = caminho.split('/');
  if (partes.length > 4) return false;
  if (!partes.every((p) => /^[A-Za-z0-9._-]+$/.test(p) && p !== '.' && p !== '..')) return false;
  return tipoPeloCaminho(caminho) !== null;
}

export function tipoPeloCaminho(caminho: string): TipoImagem | null {
  const ext = caminho.slice(caminho.lastIndexOf('.') + 1).toLowerCase();
  return TIPO_PELA_EXTENSAO[ext] ?? null;
}

/**
 * Tipo real da imagem pelos primeiros bytes. Agora é o nosso domínio que entrega o arquivo: um HTML
 * enviado como "image/png" não pode ser guardado.
 */
export function tipoPelosBytes(buffer: Buffer): TipoImagem | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.length >= 12 && buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const chave = (): string => {
  const segredo = process.env.JWT_SECRET || (process.env.NODE_ENV === 'test' ? 'test-secret' : '');
  if (!segredo) throw new Error('JWT_SECRET não configurado');
  return segredo;
};

const assinatura = (caminho: string, exp: number): string =>
  createHmac('sha256', chave()).update(`arquivo:clientes:${caminho}:${exp}`).digest('base64url');

/**
 * Base pública dos links: ARQUIVOS_URL_BASE ou BACKEND_URL + /api/v1/arquivos. O banco guarda o link
 * inteiro (as telas validam como URL), então em produção a base precisa ser absoluta.
 */
export function baseUrl(): string {
  const configurada = (process.env.ARQUIVOS_URL_BASE ?? '').trim();
  const backend = (process.env.BACKEND_URL ?? '').trim().replace(/\/+$/, '')
    || (process.env.NODE_ENV === 'production' ? '' : `http://localhost:${process.env.PORT || 5000}`);
  const base = (configurada || (backend ? `${backend}/api/v1/arquivos` : '')).replace(/\/+$/, '');
  if (!/^https?:\/\//.test(base)) {
    throw new Error('Defina BACKEND_URL (ou ARQUIVOS_URL_BASE) para montar os links das fotos');
  }
  return base;
}

const codificar = (caminho: string): string => caminho.split('/').map(encodeURIComponent).join('/');

export const urlPublica = (caminho: string): string => `${baseUrl()}/publico/${codificar(caminho)}`;

/** Link de uma foto de cliente, válido por VALIDADE_LINK_S segundos. */
export function urlAssinada(caminho: string, agoraMs = Date.now()): string {
  const exp = Math.floor(agoraMs / 1000) + VALIDADE_LINK_S;
  return `${baseUrl()}/clientes/${codificar(caminho)}?exp=${exp}&sig=${assinatura(caminho, exp)}`;
}

export function assinaturaValida(caminho: string, exp: unknown, sig: unknown, agoraMs = Date.now()): boolean {
  if (typeof exp !== 'string' || typeof sig !== 'string' || !/^\d{1,12}$/.test(exp)) return false;
  const expNum = Number(exp);
  if (expNum * 1000 < agoraMs) return false;
  const esperada = Buffer.from(assinatura(caminho, expNum));
  const recebida = Buffer.from(sig);
  return esperada.length === recebida.length && timingSafeEqual(esperada, recebida);
}
