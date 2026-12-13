import crypto from 'node:crypto';

// Códigos de uso único mandados por e-mail. Só o hash vai para o banco; o código, só no link.

export const TIPOS_CODIGO = ['confirmar_email', 'redefinir_senha', 'trocar_email'] as const;
export type TipoCodigo = (typeof TIPOS_CODIGO)[number];

const HORA_MS = 60 * 60 * 1000;

export const VALIDADE_MS: Record<TipoCodigo, number> = {
  confirmar_email: 24 * HORA_MS,
  redefinir_senha: 1 * HORA_MS,
  trocar_email: 24 * HORA_MS,
};

export const gerarCodigo = (): string => crypto.randomBytes(32).toString('base64url');

export const hashCodigo = (codigo: string): string => crypto.createHash('sha256').update(codigo).digest('hex');

export const expiraEm = (tipo: TipoCodigo, agora: Date): Date => new Date(agora.getTime() + VALIDADE_MS[tipo]);

// 32 bytes em base64url dão 43 caracteres. Barra entrada lixo antes de ir ao banco.
const FORMATO_CODIGO = /^[A-Za-z0-9_-]{43}$/;
export const codigoBemFormado = (codigo: unknown): codigo is string =>
  typeof codigo === 'string' && FORMATO_CODIGO.test(codigo);
