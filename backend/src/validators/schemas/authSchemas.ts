import { z } from 'zod';
import { passwordSchema } from './common.js';
import { isValidCpfCnpj, normalizeDocumentDigits } from '../../utils/cpfCnpj.js';

const planSchema = z.enum(['basico', 'profissional', 'premium']);

const authConfirmRedirectSchema = z
  .string()
  .trim()
  .url('URL de confirmação inválida')
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.pathname.replace(/\/+$/, '') === '/auth/confirm';
    } catch {
      return false;
    }
  }, 'URL de confirmação deve apontar para /auth/confirm')
  .optional();

export const registerSchema = z.object({
  businessName: z.string().min(2, 'Nome do negócio deve ter pelo menos 2 caracteres').max(255),
  ownerName: z.string().min(2, 'Nome do responsável deve ter pelo menos 2 caracteres').max(255),
  email: z.string().email('Email inválido').max(255),
  whatsapp: z.string().min(10, 'WhatsApp inválido').max(20),
  cpfCnpj: z
    .string()
    .trim()
    .min(1, 'CPF/CNPJ é obrigatório')
    .transform((value) => normalizeDocumentDigits(value))
    .refine((value) => value.length === 11 || value.length === 14, {
      message: 'CPF/CNPJ deve ter 11 ou 14 dígitos',
    })
    .refine((value) => isValidCpfCnpj(value), {
      message: 'CPF/CNPJ inválido',
    }),
  password: passwordSchema,
  desiredPlan: planSchema.default('basico'),
  emailRedirectTo: authConfirmRedirectSchema,
});

// Login com Google (fase 7): o token é a sessão do Supabase devolvida pelo OAuth.
const oauthAccessTokenSchema = z.string().min(20, 'Sessão do Google inválida').max(4096);

export const oauthSessaoSchema = z.object({ accessToken: oauthAccessTokenSchema });

/** Os dados do cadastro, sem e-mail e senha: o e-mail vem do Google. */
export const oauthCompletarSchema = registerSchema
  .omit({ email: true, password: true, emailRedirectTo: true })
  .extend({ accessToken: oauthAccessTokenSchema });

export const loginSchema = z.object({
  email: z.string().email('Email inválido'),
  password: z.string().min(1, 'Senha é obrigatória'),
});

const verificationTokenSchema = z
  .string()
  .trim()
  .min(20, 'Token de verificação inválido')
  .max(512, 'Token de verificação inválido');

export const verifyEmailSchema = z
  .object({
    token: verificationTokenSchema.optional(),
    token_hash: verificationTokenSchema.optional(),
    tokenHash: verificationTokenSchema.optional(),
    type: z
      .string()
      .trim()
      .min(3, 'Tipo de token inválido')
      .max(32, 'Tipo de token inválido')
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.token && !data.token_hash && !data.tokenHash) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Token de verificação inválido',
        path: ['token'],
      });
    }
  })
  .transform((data) => ({
    token: data.token,
    tokenHash: data.token_hash || data.tokenHash,
    type: data.type,
  }));

export const resendVerificationSchema = z.object({
  email: z.string().email('Email inválido').max(255),
  emailRedirectTo: authConfirmRedirectSchema,
});

const accessTokenSchema = z
  .string()
  .trim()
  .min(20, 'Sessão de confirmação inválida')
  .max(4096, 'Sessão de confirmação inválida');

export const verifyEmailSessionSchema = z
  .object({
    accessToken: accessTokenSchema.optional(),
    access_token: accessTokenSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.accessToken && !data.access_token) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Sessão de confirmação inválida',
        path: ['accessToken'],
      });
    }
  })
  .transform((data) => ({
    accessToken: data.accessToken || data.access_token,
  }));

// Login próprio: o código vai no link do e-mail (32 bytes em base64url).
const codigoSchema = z.string().trim().regex(/^[A-Za-z0-9_-]{43}$/, 'Link inválido ou expirado');

export const confirmarEmailSchema = z.object({ codigo: codigoSchema });

/** Cadastro de quem entrou com o Google: os dados do negócio. E-mail e nome vêm do Google. */
const seladoSchema = z.string().min(20).max(4096);

export const googleCompletarSchema = registerSchema
  .omit({ email: true, password: true, emailRedirectTo: true })
  .extend({ cadastro: seladoSchema });

export const googleInicioSchema = z.object({ plano: z.string().max(30).optional() });

export const googleCallbackSchema = z.object({
  fluxo: seladoSchema.optional(),
  state: z.string().max(200).optional(),
  code: z.string().max(2048).optional(),
  error: z.string().max(200).optional(),
});

export const googleCadastroSchema = z.object({ cadastro: seladoSchema });

export const esqueciSenhaSchema = z.object({ email: z.string().trim().email('Email inválido').max(255) });

export const redefinirSenhaSchema = z.object({ codigo: codigoSchema, senha: passwordSchema });

export type Register = z.infer<typeof registerSchema>;
export type Login = z.infer<typeof loginSchema>;
export type VerifyEmail = z.infer<typeof verifyEmailSchema>;
export type ResendVerification = z.infer<typeof resendVerificationSchema>;
export type VerifyEmailSession = z.infer<typeof verifyEmailSessionSchema>;
