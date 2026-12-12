import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { authRepository } from '../repositories/authRepository.js';
import { refreshTokenRepository } from '../repositories/refreshTokenRepository.js';
import { AppError, ConflictError, UnauthorizedError } from '../utils/errors.js';
import logger from '../utils/logger.js';
import { maskEmail } from '../utils/mask.js';
import { normalizeRole } from '../utils/roles.js';
import { getAuthProviderMode } from '../config/authProviderMode.js';
import { supabaseAuthService } from './supabaseAuthService.js';
import type { Response } from 'express';
import type { UserRole } from '../types/domain.js';
import { onboardingService } from '../modules/onboarding/onboarding.service.js';
import { vocabularioDe } from '../config/vocabulario.js';
import { emailService } from './emailService.js';
import { conferirSenha, ehHashBcrypt, hashSenha } from '../modules/authProprio/senha.js';
import { codigosService } from '../modules/authProprio/codigos.service.js';

// ─── Interfaces ──────────────────────────────────────────────────────────────

interface JwtPayload {
  userId: string;
  businessId: string | null;
  email: string;
  plan: string;
  role: UserRole | undefined;
  subscriptionStatus: string | null;
  subscriptionCurrentPeriodEnd: string | null;
}

interface UserPayload {
  businessId: string | null;
  email: string;
  role: UserRole | undefined;
  businessName: string | null;
  plan: string;
  emailVerified: boolean;
  subscriptionStatus: string | null;
  subscriptionCurrentPeriodEnd: string | null;
}

interface RegisterResponse {
  verificationRequired: true;
  verificationEmailSent: boolean;
  message: string;
  user: UserPayload;
  business: {
    id: string | null;
    name: string;
    plan: string;
    desiredPlan: string;
  };
}

interface VerificationResponse {
  message: string;
  user: {
    email: string;
    emailVerified: boolean;
    emailVerifiedAt: string;
  };
  businessId?: string | null;
  desiredPlan?: string;
  subscriptionStatus?: string;
  paymentRequired: boolean;
  confirmation?: ReconcileSummary | null;
}

interface ReconcileSummary {
  operation: string;
  email: string;
  supabaseUserId: string | null;
  supabaseEmailConfirmed: boolean;
  localUserFound: boolean;
  pendingRegistrationFound: boolean;
  localUserCreated: boolean;
  localUserUpdated: boolean;
  businessCreated: boolean;
  businessReused: boolean;
  pendingRegistrationCompleted: boolean;
  syncApplied: boolean;
  reason: string;
  businessId?: string | null;
  desiredPlan?: string;
  subscriptionStatus?: string;
  paymentRequired?: boolean;
}

interface LoginResponse {
  token: string;
  refreshToken: string;
  user: UserPayload;
}

interface RefreshResponse {
  token: string;
  refreshToken: string;
  user: UserPayload;
}

export interface InternalSessionResult {
  token: string;
  refreshToken: string;
  user: UserPayload;
  desiredPlan: string;
  subscriptionStatus: string;
  businessId: string | null;
}

interface CookieOptions {
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'none' | 'lax';
  path: string;
  maxAge: number;
  domain?: string;
}

interface CookieOptionsSet {
  access: CookieOptions;
  refresh: CookieOptions;
}

interface RegisterParams {
  businessName: string;
  ownerName: string;
  email: string;
  whatsapp: string;
  cpfCnpj: string;
  password: string;
  desiredPlan?: string;
  emailRedirectTo?: string | null;
}

interface LoginParams {
  email: string;
  password: string;
}

interface SessionUser {
  userId: string;
  businessId: string | null;
  email: string;
  plan: string;
  role: string;
  businessName?: string | null;
  emailVerified?: boolean;
  subscriptionStatus?: string | null;
  subscriptionCurrentPeriodEnd?: string | null;
}

interface GetMeParams {
  userId: string;
  businessId: string | null;
  email: string;
  plan: string;
  role: string;
}

interface VerifyEmailTokenInput {
  token?: string;
  tokenHash?: string;
  token_hash?: string;
  type?: string;
  accessToken?: string;
  access_token?: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const COMMON_PASSWORDS = new Set([
  'password', '123456', '12345678', 'qwerty', 'abc123', 'password1',
  'senha123', 'barbearia', 'easyagenda', '123456789', '1234567890',
  'admin123', 'welcome', 'letmein', 'monkey', 'master', 'dragon',
]);

const DEFAULT_PLAN = 'basico';
/** Salão é sob consulta (o valor é combinado), então o teste dele roda no Equipe. */
const SALAO_TRIAL_PLAN = 'profissional';

/** O teste roda no plano que a pessoa escolheu: quem escolhe Solo testa o Solo. */
const planoDoTeste = (desiredPlan?: string | null): string => {
  const escolhido = String(desiredPlan || '').trim().toLowerCase();
  if (escolhido === 'basico' || escolhido === 'profissional') return escolhido;
  if (escolhido === 'premium') return SALAO_TRIAL_PLAN;
  return DEFAULT_PLAN;
};
const PASSWORD_HASH_PLACEHOLDER_PREFIX = 'supabase:';
/** Intervalo mínimo entre dois e-mails de confirmação para o mesmo cadastro. */
const REENVIO_INTERVALO_MS = 60 * 1000;

const PLATFORM_ADMIN_EMAILS = new Set(['contato@easyconnectcg.com.br']);

// ─── Helpers ──────────────────────────────────────────────────────────────────

const resolveJwtSecret = (): string => {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'test') return 'test-secret';
  throw new AppError('JWT_SECRET não configurado', 500, 'JWT_SECRET_MISSING');
};

const generateAccessToken = (payload: JwtPayload): string => {
  return jwt.sign(payload as object, resolveJwtSecret(), { expiresIn: '15m' });
};

const hashToken = (token: string): string =>
  crypto.createHash('sha256').update(token).digest('hex');

const generateSupabasePasswordHashPlaceholder = (): string => {
  return `${PASSWORD_HASH_PLACEHOLDER_PREFIX}${crypto.randomBytes(64).toString('hex').slice(0, 51)}`;
};

const normalizeEmail = (email: unknown): string =>
  String(email || '').trim().toLowerCase();

const generateRefreshToken = async (dbClient: unknown, userId: string): Promise<string> => {
  const token = crypto.randomBytes(64).toString('hex');
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  await refreshTokenRepository.saveRefreshToken({ userId, tokenHash, expiresAt });
  return token;
};

const getCookieOptions = (): CookieOptionsSet => {
  const isProduction = process.env.NODE_ENV === 'production';
  const sameSite: 'none' | 'lax' = isProduction ? 'none' : 'lax';
  const domain = process.env.AUTH_COOKIE_DOMAIN || undefined;

  const shared = {
    httpOnly: true as const,
    secure: isProduction,
    sameSite,
    path: '/',
    ...(domain ? { domain } : {}),
  };

  return {
    access: {
      ...shared,
      maxAge: 15 * 60 * 1000,
    },
    refresh: {
      ...shared,
      maxAge: 30 * 24 * 60 * 60 * 1000,
    },
  };
};

const setAuthCookies = (res: Response, accessToken: string, refreshToken: string): void => {
  const cookieOptions = getCookieOptions();

  res.cookie('access_token', accessToken, cookieOptions.access);
  res.cookie('refresh_token', refreshToken, cookieOptions.refresh);
};

const clearAuthCookies = (res: Response): void => {
  const cookieOptions = getCookieOptions();

  res.clearCookie('access_token', {
    path: cookieOptions.access.path,
    httpOnly: cookieOptions.access.httpOnly,
    secure: cookieOptions.access.secure,
    sameSite: cookieOptions.access.sameSite,
    ...(cookieOptions.access.domain ? { domain: cookieOptions.access.domain } : {}),
  });

  res.clearCookie('refresh_token', {
    path: cookieOptions.refresh.path,
    httpOnly: cookieOptions.refresh.httpOnly,
    secure: cookieOptions.refresh.secure,
    sameSite: cookieOptions.refresh.sameSite,
    ...(cookieOptions.refresh.domain ? { domain: cookieOptions.refresh.domain } : {}),
  });
};

const buildUserPayload = ({
  businessId,
  email,
  role,
  businessName,
  plan,
  emailVerified,
  subscriptionStatus,
  subscriptionCurrentPeriodEnd,
}: UserPayload): UserPayload => ({
  businessId,
  email,
  role,
  businessName,
  plan,
  emailVerified,
  subscriptionStatus,
  subscriptionCurrentPeriodEnd,
});

const buildRegisterResponse = ({
  email,
  role,
  businessName,
  plan,
  desiredPlan,
  verificationEmailSent,
  businessId,
  message,
}: {
  email: string;
  role: UserRole | undefined;
  businessName: string;
  plan: string;
  desiredPlan: string;
  verificationEmailSent: boolean;
  businessId: string | null;
  message: string;
}): RegisterResponse => ({
  verificationRequired: true,
  verificationEmailSent,
  message,
  user: buildUserPayload({
    businessId,
    email,
    role,
    businessName,
    plan,
    emailVerified: false,
    subscriptionStatus: 'incomplete',
    subscriptionCurrentPeriodEnd: null,
  }),
  business: {
    id: businessId,
    name: businessName,
    plan,
    desiredPlan,
  },
});

const buildVerificationResponse = ({
  email,
  emailVerifiedAt,
  confirmation = null,
}: {
  email: string;
  emailVerifiedAt: string;
  confirmation?: ReconcileSummary | null;
}): VerificationResponse => ({
  message: 'E-mail confirmado com sucesso',
  user: {
    email,
    emailVerified: true,
    emailVerifiedAt,
  },
  ...(confirmation?.businessId ? { businessId: confirmation.businessId } : {}),
  ...(confirmation?.desiredPlan ? { desiredPlan: confirmation.desiredPlan } : {}),
  ...(confirmation?.subscriptionStatus ? { subscriptionStatus: confirmation.subscriptionStatus } : {}),
  paymentRequired: confirmation
    ? !['active', 'trialing'].includes(confirmation.subscriptionStatus || 'incomplete')
    : true,
  ...(confirmation ? { confirmation } : {}),
});

const buildResendVerificationResponse = (): { message: string } => ({
  message: 'Se existir uma conta pendente para este e-mail, um novo link de verificação foi enviado.',
});

const isSupabaseUserConfirmed = (supabaseUser: Record<string, unknown> | null | undefined): boolean =>
  Boolean(supabaseUser?.email_confirmed_at || supabaseUser?.confirmed_at);

const resolveSupabaseConfirmedAt = (
  supabaseUser: Record<string, unknown> | null | undefined,
  fallbackValue: string | null = null
): string | null => {
  return (supabaseUser?.email_confirmed_at as string) ||
    (supabaseUser?.confirmed_at as string) ||
    fallbackValue ||
    null;
};

const mapResendVerificationSupabaseError = (error: unknown): AppError => {
  if (error instanceof AppError) {
    if (error.code === 'INVALID_VERIFICATION_TOKEN') {
      return new AppError(
        'Não foi possível localizar a identidade pendente no provedor de autenticação. Revise a configuração do Supabase Auth e a URL de redirecionamento.',
        502,
        'RESEND_VERIFICATION_IDENTITY_NOT_FOUND'
      );
    }

    if (error.code === 'SUPABASE_NETWORK_ERROR' || error.code === 'SUPABASE_AUTH_ERROR') {
      return new AppError(
        'Não foi possível reenviar o e-mail de verificação no provedor de identidade. Tente novamente.',
        503,
        'RESEND_VERIFICATION_PROVIDER_UNAVAILABLE'
      );
    }

    return error;
  }

  return new AppError(
    'Não foi possível processar o reenvio do e-mail de verificação. Tente novamente.',
    500,
    'RESEND_VERIFICATION_ERROR'
  );
};

// ─── Core flows ───────────────────────────────────────────────────────────────

/** Manda o e-mail com o link de confirmação. Devolve se foi entregue; nunca lança. */
const enviarConfirmacaoDeEmail = async ({
  email,
  businessName,
  ownerName,
}: {
  email: string;
  businessName?: string | null;
  ownerName?: string | null;
}): Promise<boolean> => {
  try {
    const codigo = await codigosService.emitir({ tipo: 'confirmar_email', email });
    const entrega = await emailService.sendAccountVerificationEmail({
      to: email,
      token: codigo,
      businessName: businessName || undefined,
      ownerName: ownerName || undefined,
    });
    // Fora da produção, sem e-mail configurado, o link vai para o log: conta como enviado.
    return entrega.delivered || entrega.mode === 'log';
  } catch (error: unknown) {
    logger.error({ err: error, email: maskEmail(email) }, 'Falha ao enviar o e-mail de confirmação');
    return false;
  }
};

const registerFlow = async ({
  businessName,
  ownerName,
  email,
  whatsapp,
  cpfCnpj,
  password,
  desiredPlan,
}: RegisterParams): Promise<RegisterResponse> => {
  const normalizedEmail = normalizeEmail(email);
  const onboardingDesiredPlan = desiredPlan || DEFAULT_PLAN;
  const plan = planoDoTeste(onboardingDesiredPlan);

  const existingUser = await authRepository.findAnyUserByEmail(normalizedEmail);
  if (existingUser) {
    throw new ConflictError('Email já cadastrado');
  }

  // O cadastro fica pendente até a confirmação do e-mail; a senha já vai com hash.
  let pendingRegistration: Record<string, unknown> | null = null;
  try {
    pendingRegistration = await authRepository.upsertPendingRegistration(null, {
      email: normalizedEmail,
      supabaseUserId: null,
      businessName,
      ownerName,
      whatsapp,
      cpfCnpj,
      desiredPlan: onboardingDesiredPlan,
      passwordHash: await hashSenha(password),
      authProvider: 'senha',
    });
  } catch (error: unknown) {
    const err = error as Record<string, unknown>;
    if (err.code === '23505') {
      throw new ConflictError('Email já cadastrado');
    }
    if (error instanceof AppError) {
      throw error;
    }
    logger.error({ err: error, email: maskEmail(normalizedEmail) }, 'Erro ao gravar o cadastro pendente');
    throw new AppError('Erro ao iniciar cadastro. Tente novamente.', 500, 'REGISTER_ERROR');
  }

  const verificationEmailSent = await enviarConfirmacaoDeEmail({ email: normalizedEmail, businessName, ownerName });

  logger.info(
    { email: maskEmail(normalizedEmail), desiredPlan: onboardingDesiredPlan, verificationEmailSent, pendingRegistrationId: pendingRegistration?.id || null },
    'Cadastro iniciado'
  );

  return buildRegisterResponse({
    email: normalizedEmail,
    role: normalizeRole('tenant_admin'),
    businessName,
    plan,
    desiredPlan: onboardingDesiredPlan,
    verificationEmailSent,
    businessId: (pendingRegistration?.id as string) || null,
    message: verificationEmailSent
      ? 'Cadastro realizado com sucesso. Verifique seu e-mail para ativar a conta.'
      : 'Cadastro iniciado, mas não foi possível enviar o e-mail de verificação no momento. Solicite o reenvio para ativar a conta.',
  });
};

const reconcileSupabaseConfirmedUser = async ({
  email,
  supabaseUser,
  reason = 'unspecified',
  authProvider = 'supabase',
  manterProvedorExistente = false,
}: {
  email: string;
  /** Identidade confirmada. No login próprio não há id do Supabase: só e-mail e data. */
  supabaseUser: Record<string, unknown>;
  reason?: string;
  /** Provedor gravado no usuário criado agora. */
  authProvider?: string;
  /** Usuário que já existia mantém o provedor que tinha. */
  manterProvedorExistente?: boolean;
}): Promise<ReconcileSummary> => {
  const provedorDoExistente = manterProvedorExistente ? null : authProvider;
  const normalizedEmail = normalizeEmail(email || supabaseUser?.email || '');
  const supabaseUserId = (supabaseUser?.id as string) || null;
  const supabaseEmailConfirmed = isSupabaseUserConfirmed(supabaseUser);
  const emailVerifiedAt = resolveSupabaseConfirmedAt(supabaseUser, new Date().toISOString()) as string;

  const summary: ReconcileSummary = {
    operation: 'confirmSignup',
    email: normalizedEmail,
    supabaseUserId,
    supabaseEmailConfirmed,
    localUserFound: false,
    pendingRegistrationFound: false,
    localUserCreated: false,
    localUserUpdated: false,
    businessCreated: false,
    businessReused: false,
    pendingRegistrationCompleted: false,
    syncApplied: false,
    reason,
  };

  if (!normalizedEmail || !supabaseEmailConfirmed) {
    logger.info(summary, 'Reconciliação Supabase ignorada');
    return summary;
  }

  const client = null;

  try {
    const [userBySupabaseId, userByEmail, pendingRegistration] = await Promise.all([
      supabaseUserId ? authRepository.findUserBySupabaseUserIdForUpdate(client, supabaseUserId) : Promise.resolve(null),
      authRepository.findUserByEmailForSync(client, normalizedEmail),
      authRepository.findPendingRegistrationForReconciliation(client, {
        email: normalizedEmail,
        supabaseUserId,
      }),
    ]);

    const userBySupabaseIdRow = userBySupabaseId as Record<string, unknown> | null;
    const userByEmailRow = userByEmail as Record<string, unknown> | null;
    const pendingReg = pendingRegistration as Record<string, unknown> | null;

    summary.pendingRegistrationFound = Boolean(pendingReg);

    if (
      userBySupabaseIdRow &&
      userByEmailRow &&
      userBySupabaseIdRow.id !== userByEmailRow.id
    ) {
      logger.error(
        {
          ...summary,
          localUserBySupabaseId: userBySupabaseIdRow.id,
          localUserByEmail: userByEmailRow.id,
          reason: 'local_user_conflict',
        },
        'Reconciliação Supabase encontrou conflito de usuários locais'
      );

      throw new ConflictError('Conflito de identidade local detectado para este e-mail.');
    }

    let localUser: Record<string, unknown> | null = userBySupabaseIdRow || userByEmailRow || null;

    // Broader fallback: targeted queries may return null if optional columns missing.
    // findAnyUserByEmail has its own fallback and no b.active filter dependency.
    if (!localUser) {
      const anyUser = await authRepository.findAnyUserByEmail(normalizedEmail);
      if (anyUser) {
        localUser = anyUser as Record<string, unknown>;
        logger.info(
          { event: 'tenant_resolution_strategy', strategy: 'findAnyUserByEmail_fallback', email: normalizedEmail, supabaseUserId, reason },
          'Reconciliação: usuário encontrado via fallback findAnyUserByEmail'
        );
      }
    }

    summary.localUserFound = Boolean(localUser);

    // INVARIANT: if user has business_id, ALWAYS reuse — NEVER create new tenant
    let businessId: string | null = (localUser?.business_id as string) || null;

    if (businessId) {
      // User already has tenant — hard reuse, no further lookup needed
      summary.businessReused = true;
      logger.info(
        { event: 'tenant_reused_existing_user', businessId, userId: localUser?.id, email: normalizedEmail, supabaseUserId, reason },
        'Reconciliação: tenant existente reutilizado via usuário local'
      );
    } else if (localUser) {
      // User exists but business_id is null — data integrity issue, try email fallback
      const reusableBusiness = await authRepository.findBusinessByEmailForUpdate(client, normalizedEmail);
      if (reusableBusiness) {
        businessId = (reusableBusiness as Record<string, unknown>).id as string;
        summary.businessReused = true;
        logger.info(
          { event: 'tenant_reused_existing_business', businessId, userId: localUser?.id, email: normalizedEmail, supabaseUserId, reason },
          'Reconciliação: tenant existente reutilizado via email (usuário sem business_id)'
        );
      } else {
        // INVARIANT VIOLATION: user exists but no business found — block creation
        logger.error(
          { event: 'tenant_integrity_error', userId: localUser.id, email: normalizedEmail, supabaseUserId, reason },
          'INVARIANT: usuário local existe sem business associado — criação de tenant bloqueada'
        );
        throw new AppError(
          'Erro de integridade: usuário sem tenant associado. Contate o suporte.',
          500,
          'TENANT_INTEGRITY_ERROR'
        );
      }
    } else {
      // No local user at all — check for existing business by email before creating
      const lookupEmail = (pendingReg?.email as string) || normalizedEmail;
      const reusableBusiness = await authRepository.findBusinessByEmailForUpdate(client, lookupEmail);

      if (reusableBusiness) {
        businessId = (reusableBusiness as Record<string, unknown>).id as string;
        summary.businessReused = true;
        logger.info(
          { event: 'tenant_reused_existing_business', businessId, email: normalizedEmail, supabaseUserId, reason },
          'Reconciliação: tenant existente reutilizado via email (sem usuário local)'
        );
      } else if (pendingReg) {
        const createdBusiness = await authRepository.createBusiness(client, {
          name: pendingReg.business_name as string,
          ownerName: pendingReg.owner_name as string,
          email: pendingReg.email as string,
          whatsapp: pendingReg.whatsapp as string,
          cpfCnpj: (pendingReg.cpf_cnpj as string) || null,
          plan: planoDoTeste(pendingReg.desired_plan as string),
          desiredPlan: (pendingReg.desired_plan as string) || DEFAULT_PLAN,
        });
        businessId = (createdBusiness as Record<string, unknown>).id as string;
        summary.businessCreated = true;
        logger.info(
          { event: 'tenant_created_new', businessId, email: normalizedEmail, supabaseUserId, reason, source: 'pending_registration' },
          'Reconciliação: novo tenant criado a partir de pending_registration'
        );
      } else {
        const meta = (supabaseUser.user_metadata as Record<string, unknown>) || {};
        const displayName = (meta.full_name as string) || (meta.name as string) || normalizedEmail;
        const createdBusiness = await authRepository.createBusiness(client, {
          name: displayName,
          ownerName: displayName,
          email: normalizedEmail,
          whatsapp: '',
          cpfCnpj: null,
          plan: planoDoTeste(DEFAULT_PLAN),
          desiredPlan: DEFAULT_PLAN,
        });
        businessId = (createdBusiness as Record<string, unknown>).id as string;
        summary.businessCreated = true;
        logger.info(
          { event: 'tenant_created_new', businessId, email: normalizedEmail, supabaseUserId, reason, source: 'supabase_identity' },
          'Reconciliação: novo tenant criado a partir de identidade Supabase'
        );
      }
    }

    summary.businessId = businessId;

    // Get real subscription status from business — never infer incomplete blindly
    if (businessId) {
      const business = await authRepository.findBusinessById(client, businessId);
      summary.subscriptionStatus = (business?.subscription_status as string) || 'incomplete';
      summary.desiredPlan = (pendingReg?.desired_plan as string) ||
        (business?.desired_plan as string) ||
        (localUser?.desired_plan as string) ||
        DEFAULT_PLAN;
    } else {
      summary.subscriptionStatus = 'incomplete';
      summary.desiredPlan = (pendingReg?.desired_plan as string) || (localUser?.desired_plan as string) || DEFAULT_PLAN;
    }

    summary.paymentRequired = !['active', 'trialing'].includes(summary.subscriptionStatus || '');

    if (!localUser && businessId) {
      const passwordHash = (pendingReg?.password_hash as string) || generateSupabasePasswordHashPlaceholder();
      const isPlatformAdmin = PLATFORM_ADMIN_EMAILS.has(normalizedEmail);
      const upsertUser = isPlatformAdmin
        ? authRepository.upsertPlatformAdminUser
        : authRepository.upsertTenantAdminUser;

      localUser = await upsertUser(client, {
        businessId,
        email: normalizedEmail,
        passwordHash,
        supabaseUserId,
        emailVerified: true,
        authProvider,
      }) as Record<string, unknown> | null;

      logger.info(
        {
          event: 'admin_role_resolution',
          email: normalizedEmail,
          userId: localUser?.id,
          role: localUser?.role,
          isPlatformAdmin,
          reason,
        },
        'Admin role resolved during reconcile'
      );

      // INVARIANT: upsert must not silently adopt a different business_id
      const returnedBusinessId = localUser?.business_id as string | null;
      if (returnedBusinessId && returnedBusinessId !== businessId) {
        logger.error(
          { event: 'tenant_invariant_violated', intendedBusinessId: businessId, actualBusinessId: returnedBusinessId, email: normalizedEmail, supabaseUserId },
          'INVARIANT VIOLATED: upsert retornou business_id diferente'
        );
        throw new AppError('Erro de integridade de tenant detectado.', 500, 'TENANT_INVARIANT_VIOLATED');
      }

      summary.localUserCreated = Boolean(localUser);
      summary.localUserFound = Boolean(localUser);
      logger.info(
        { event: 'user_created', userId: localUser?.id, businessId, email: normalizedEmail, supabaseUserId, reason, isPlatformAdmin },
        'Reconciliação: usuário local criado'
      );
    } else if (localUser) {
      const syncedUser = await authRepository.updateUserIdentitySync(client, {
        userId: localUser.id as string,
        supabaseUserId,
        authProvider: provedorDoExistente,
      });

      if (syncedUser) {
        summary.localUserUpdated = true;
      }
      logger.info(
        { event: 'user_reconciled', userId: localUser.id, businessId, email: normalizedEmail, supabaseUserId, reason },
        'Reconciliação: usuário local sincronizado'
      );
    }

    if (localUser?.id) {
      const verifiedUser = await authRepository.markEmailAsVerifiedWithSupabaseIdentity(client, {
        userId: localUser.id as string,
        supabaseUserId,
        emailVerifiedAt,
        authProvider: summary.localUserCreated ? authProvider : provedorDoExistente,
      });

      summary.localUserUpdated = summary.localUserUpdated || Boolean(verifiedUser);
    }

    if (pendingReg?.id) {
      const completedPending = await authRepository.completePendingRegistration(client, {
        pendingRegistrationId: pendingReg.id as string,
        confirmedAt: emailVerifiedAt,
        supabaseUserId,
      });

      summary.pendingRegistrationCompleted = Boolean(completedPending);
    }

    summary.syncApplied = Boolean(localUser?.id || summary.pendingRegistrationCompleted);

    logger.info(
      {
        operation: 'confirmSignup',
        supabaseUserId,
        email: normalizedEmail,
        localSyncApplied: summary.syncApplied,
        pendingRegistrationCompleted: summary.pendingRegistrationCompleted,
        localUserCreatedOrUpdated: summary.localUserCreated || summary.localUserUpdated,
        reason,
        summary,
      },
      'Reconciliação Supabase concluída'
    );
    return summary;
  } catch (error: unknown) {
    logger.error(
      {
        err: error,
        ...summary,
      },
      'Reconciliação Supabase falhou'
    );
    throw error;
  }
};

const verifyEmailWithSupabaseToken = async ({
  tokenHash,
  type,
}: {
  tokenHash: string;
  type?: string;
}): Promise<VerificationResponse> => {
  const verification = await supabaseAuthService.verifyEmailToken({ tokenHash, type });
  const supabaseUser: Record<string, unknown> = verification.user
    ? (verification.user as unknown as Record<string, unknown>)
    : {
        id: verification.userId,
        email: verification.email,
        email_confirmed_at: verification.verifiedAt,
        confirmed_at: verification.verifiedAt,
      };
  let confirmation: ReconcileSummary | null = null;

  try {
    confirmation = await reconcileSupabaseConfirmedUser({
      email: verification.email,
      supabaseUser,
      reason: 'verify_email_token',
    });
  } catch (error: unknown) {
    const err = error as Record<string, unknown>;
    if (err.code === '23505') {
      throw new ConflictError('Email já cadastrado');
    }

    if (error instanceof AppError) {
      throw error;
    }

    logger.error({ err: error, email: maskEmail(verification.email) }, 'Erro ao sincronizar confirmação de e-mail via token Supabase');
    throw new AppError('Não foi possível confirmar o e-mail. Tente novamente.', 500, 'VERIFY_EMAIL_ERROR');
  }

  return buildVerificationResponse({
    email: verification.email,
    emailVerifiedAt: verification.verifiedAt || new Date().toISOString(),
    confirmation,
  });
};

const verifyEmailWithSupabaseSession = async ({
  accessToken,
}: {
  accessToken: string;
}): Promise<VerificationResponse> => {
  const identity = await supabaseAuthService.getVerifiedIdentityFromAccessToken(accessToken);

  if (!identity.emailVerified) {
    throw new AppError(
      'Conta não verificada. Verifique seu e-mail antes de fazer login.',
      403,
      'EMAIL_NOT_VERIFIED'
    );
  }
  let confirmation: ReconcileSummary | null = null;

  try {
    const supabaseUser: Record<string, unknown> = identity.user
      ? (identity.user as unknown as Record<string, unknown>)
      : {
          id: identity.userId,
          email: identity.email,
          email_confirmed_at: identity.verifiedAt,
          confirmed_at: identity.verifiedAt,
        };

    confirmation = await reconcileSupabaseConfirmedUser({
      email: identity.email,
      supabaseUser,
      reason: 'verify_email_session',
    });
  } catch (error: unknown) {
    const err = error as Record<string, unknown>;
    if (err.code === '23505') {
      throw new ConflictError('Email já cadastrado');
    }

    if (error instanceof AppError) {
      throw error;
    }

    logger.error({ err: error, email: maskEmail(identity.email) }, 'Erro ao sincronizar confirmação de e-mail via sessão Supabase');
    throw new AppError('Não foi possível confirmar o e-mail. Tente novamente.', 500, 'VERIFY_EMAIL_ERROR');
  }

  return buildVerificationResponse({
    email: identity.email,
    emailVerifiedAt: identity.verifiedAt || new Date().toISOString(),
    confirmation,
  });
};

const createInternalSessionForConfirmedUser = async (
  res: Response,
  { email, supabaseUserId = null }: { email: string; supabaseUserId?: string | null }
): Promise<InternalSessionResult> => {
  let user = supabaseUserId
    ? await authRepository.findUserBySupabaseUserId(supabaseUserId) as Record<string, unknown> | null
    : null;

  if (!user) {
    user = await authRepository.findUserByEmailIncludingBlocked(email) as Record<string, unknown> | null;
  }

  if (user?.blocked) {
    throw new UnauthorizedError('Conta bloqueada');
  }

  if (!user) {
    throw new AppError(
      'Usuário local não encontrado após reconciliação. Contate o suporte.',
      500,
      'LOCAL_USER_NOT_FOUND_AFTER_RECONCILE'
    );
  }

  await refreshTokenRepository.revokeUserRefreshTokens(user.id as string);

  const normalizedRole = normalizeRole(user.role as string);
  const accessToken = generateAccessToken({
    userId: user.id as string,
    businessId: (user.business_id as string) || null,
    email: user.email as string,
    plan: user.plan as string,
    role: normalizedRole,
    subscriptionStatus: (user.subscription_status as string) || null,
    subscriptionCurrentPeriodEnd: (user.subscription_current_period_end as string) || null,
  });
  const refreshToken = await generateRefreshToken(null, user.id as string);

  setAuthCookies(res, accessToken, refreshToken);

  return {
    token: accessToken,
    refreshToken,
    user: buildUserPayload({
      businessId: (user.business_id as string) || null,
      email: user.email as string,
      role: normalizedRole,
      businessName: (user.business_name as string) || null,
      plan: user.plan as string,
      emailVerified: Boolean(user.email_verified),
      subscriptionStatus: (user.subscription_status as string) || null,
      subscriptionCurrentPeriodEnd: (user.subscription_current_period_end as string) || null,
    }),
    desiredPlan: (user.desired_plan as string) || (user.plan as string) || DEFAULT_PLAN,
    subscriptionStatus: (user.subscription_status as string) || 'incomplete',
    businessId: (user.business_id as string) || null,
  };
};

/**
 * E-mail confirmado no login próprio (link do e-mail ou Google): conclui o cadastro e abre a sessão.
 * Mesma resposta do antigo confirmSignup, que as telas de confirmação e de pagamento já leem.
 */
const concluirConfirmacao = async (
  res: Response,
  {
    email,
    reason,
    authProvider,
    manterProvedorExistente,
    nome = null,
  }: { email: string; reason: string; authProvider: string; manterProvedorExistente: boolean; nome?: string | null }
): Promise<Record<string, unknown>> => {
  const normalizedEmail = normalizeEmail(email);
  const confirmadoEm = new Date().toISOString();
  let confirmation: ReconcileSummary | null = null;

  try {
    confirmation = await reconcileSupabaseConfirmedUser({
      email: normalizedEmail,
      supabaseUser: {
        id: null,
        email: normalizedEmail,
        email_confirmed_at: confirmadoEm,
        user_metadata: nome ? { full_name: nome } : {},
      },
      reason,
      authProvider,
      manterProvedorExistente,
    });
  } catch (error: unknown) {
    const err = error as Record<string, unknown>;
    if (err.code === '23505') {
      throw new ConflictError('Email já cadastrado');
    }
    if (error instanceof AppError) {
      throw error;
    }
    logger.error({ err: error, email: maskEmail(normalizedEmail) }, 'Erro ao concluir o cadastro confirmado');
    throw new AppError('Não foi possível finalizar o cadastro. Tente novamente.', 500, 'CONFIRM_SIGNUP_ERROR');
  }

  const session = await createInternalSessionForConfirmedUser(res, { email: normalizedEmail });
  const desiredPlan = confirmation?.desiredPlan || session.desiredPlan || DEFAULT_PLAN;
  const subscriptionStatus = session.subscriptionStatus || confirmation?.subscriptionStatus || 'incomplete';
  const paymentRequired = !['active', 'trialing'].includes(subscriptionStatus);

  return {
    ...buildVerificationResponse({
      email: normalizedEmail,
      emailVerifiedAt: confirmadoEm,
      confirmation: { ...confirmation, businessId: session.businessId, desiredPlan, subscriptionStatus, paymentRequired } as ReconcileSummary,
    }),
    ...session,
    desiredPlan,
    subscriptionStatus,
    paymentRequired,
  };
};

// ─── Exported service ─────────────────────────────────────────────────────────

export const authService = {
  isCommonPassword(password: string): boolean {
    return COMMON_PASSWORDS.has(password.toLowerCase());
  },

  /** Abre a sessão de quem já tem conta confirmada no Supabase (aceite do convite da profissional). */
  abrirSessaoConfirmada(res: Response, dados: { email: string; supabaseUserId: string }): Promise<InternalSessionResult> {
    return createInternalSessionForConfirmedUser(res, dados);
  },

  /** Senha placeholder do usuário local: a senha de verdade fica no Supabase. */
  senhaPlaceholder(): string {
    return generateSupabasePasswordHashPlaceholder();
  },

  async register(
    _res: Response,
    {
      businessName,
      ownerName,
      email,
      whatsapp,
      cpfCnpj,
      password,
      desiredPlan,
    }: RegisterParams
  ): Promise<RegisterResponse> {
    return registerFlow({
      businessName,
      ownerName,
      email,
      whatsapp,
      cpfCnpj,
      password,
      desiredPlan,
    });
  },

  async login(res: Response, { email, password }: LoginParams): Promise<LoginResponse> {
    const normalizedEmail = normalizeEmail(email);
    let user = await authRepository.findUserByEmailIncludingBlocked(normalizedEmail) as Record<string, unknown> | null;

    // Sempre compara (com um hash fictício quando não há usuário): o tempo não revela o cadastro.
    const senhaConfere = await conferirSenha(password, user?.password_hash as string | null | undefined);

    if (!user || !senhaConfere) {
      if (!user) {
        // Cadastro feito e ainda não confirmado: com a senha certa, avisa para confirmar o e-mail.
        const pendente = await authRepository.findPendingRegistrationByEmail(normalizedEmail).catch(() => null) as Record<string, unknown> | null;
        if (pendente?.status === 'pending' && await conferirSenha(password, pendente.password_hash as string | null)) {
          throw new AppError('Conta não verificada. Verifique seu e-mail antes de fazer login.', 403, 'EMAIL_NOT_VERIFIED');
        }
      } else if (user.auth_provider === 'google' && !ehHashBcrypt(user.password_hash as string | null)) {
        // Conta criada pelo Google não tem senha: explica em vez de "senha incorreta".
        throw new AppError(
          'Essa conta entra com o Google. Use "Continuar com Google" ou crie uma senha em "Esqueci minha senha".',
          401,
          'CONTA_GOOGLE'
        );
      }
      logger.warn({ email: maskEmail(normalizedEmail), reason: user ? 'senha_errada' : 'sem_usuario' }, 'Login negado');
      throw new UnauthorizedError('Email ou senha incorretos');
    }

    if (user.blocked) {
      logger.warn({ email: maskEmail(normalizedEmail), userId: user.id, reason: 'blocked_user' }, 'Login negado: usuário bloqueado');
      throw new UnauthorizedError('Email ou senha incorretos');
    }

    if (!user.email_verified) {
      logger.warn({ email: maskEmail(normalizedEmail), userId: user.id, reason: 'email_not_verified' }, 'Login negado: e-mail não verificado');
      throw new AppError('Conta não verificada. Verifique seu e-mail antes de fazer login.', 403, 'EMAIL_NOT_VERIFIED');
    }

    const normalizedRole = normalizeRole(user.role as string);
    await refreshTokenRepository.revokeUserRefreshTokens(user.id as string);

    const accessToken = generateAccessToken({
      userId: user.id as string,
      businessId: (user.business_id as string) || null,
      email: user.email as string,
      plan: user.plan as string,
      role: normalizedRole,
      subscriptionStatus: (user.subscription_status as string) || null,
      subscriptionCurrentPeriodEnd: (user.subscription_current_period_end as string) || null,
    });
    const refreshToken = await generateRefreshToken(null, user.id as string);
    setAuthCookies(res, accessToken, refreshToken);

    logger.info({ userId: user.id, email: maskEmail(normalizedEmail) }, 'Login realizado');

    user = user as Record<string, unknown>;
    return {
      token: accessToken,
      refreshToken,
      user: buildUserPayload({
        businessId: (user.business_id as string) || null,
        email: user.email as string,
        role: normalizedRole,
        businessName: (user.business_name as string) || null,
        plan: user.plan as string,
        emailVerified: true,
        subscriptionStatus: (user.subscription_status as string) || null,
        subscriptionCurrentPeriodEnd: (user.subscription_current_period_end as string) || null,
      }),
    };
  },

  /**
   * Link do e-mail de confirmação: conclui o cadastro (cria negócio e usuário a partir do
   * cadastro pendente) e abre a sessão. Resposta no mesmo formato de antes (confirmSignup).
   */
  async confirmarEmail(res: Response, codigo: string): Promise<Record<string, unknown>> {
    const consumido = await codigosService.consumir(codigo, 'confirmar_email');
    if (!consumido?.email) {
      throw new AppError('Link de confirmação inválido ou expirado. Peça um novo e-mail.', 400, 'INVALID_VERIFICATION_TOKEN');
    }
    return concluirConfirmacao(res, {
      email: consumido.email,
      reason: 'confirmar_email',
      authProvider: 'senha',
      manterProvedorExistente: true,
    });
  },

  /** Sempre a mesma resposta, exista ou não a conta. O envio roda depois da resposta. */
  esqueciSenha(email: string): { message: string; envio: Promise<void> } {
    const normalizedEmail = normalizeEmail(email);
    const envio = (async () => {
      const user = await authRepository.findUserByEmailIncludingBlocked(normalizedEmail) as Record<string, unknown> | null;
      if (!user || user.blocked) return;
      const codigo = await codigosService.emitir({ tipo: 'redefinir_senha', userId: user.id as string });
      await emailService.sendRedefinirSenha({ to: user.email as string, codigo });
      logger.info({ userId: user.id }, 'Link de nova senha enviado');
    })().catch((error: unknown) => {
      logger.error({ err: error, email: maskEmail(normalizedEmail) }, 'Falha ao enviar o link de nova senha');
    });
    return {
      message: 'Se houver uma conta com este e-mail, enviamos um link para criar uma nova senha.',
      envio,
    };
  },

  /**
   * Login com Google feito pelo backend: o Google já confirmou o e-mail. Conta existente (pela
   * conta Google ligada ou pelo e-mail) entra; sem conta, a tela pede os dados do negócio.
   */
  async entrarComGoogle(
    res: Response,
    google: { sub: string; email: string; nome: string }
  ): Promise<{ resultado: 'entrou'; sessao: Record<string, unknown> } | { resultado: 'completar' }> {
    const porSub = await authRepository.findUserByGoogleSub(google.sub);
    const conta = porSub ?? await authRepository.findUserByEmailIncludingBlocked(google.email) as Record<string, unknown> | null;
    if (!conta) return { resultado: 'completar' };
    if (conta.blocked) throw new UnauthorizedError('Conta bloqueada');

    if (!porSub && !await authRepository.vincularGoogleSub(conta.id as string, google.sub)) {
      logger.warn({ userId: conta.id }, 'Login com Google negado: a conta já está ligada a outra conta Google');
      throw new AppError('Esta conta já está ligada a outra conta Google.', 409, 'GOOGLE_OUTRA_CONTA');
    }

    const sessao = await concluirConfirmacao(res, {
      email: conta.email as string,
      reason: 'google_login',
      authProvider: 'google',
      manterProvedorExistente: true,
    });
    logger.info({ userId: conta.id, ligouAgora: !porSub }, 'Login com Google');
    return { resultado: 'entrou', sessao };
  },

  /** Conta nova pelo Google: grava o cadastro com os dados do formulário e confirma na hora. */
  async completarCadastroGoogle(
    res: Response,
    google: { sub: string; email: string; nome: string },
    dados: { businessName: string; ownerName: string; whatsapp: string; cpfCnpj: string; desiredPlan: string }
  ): Promise<Record<string, unknown>> {
    // Abriu a tela em duas abas, ou criou a conta por outro caminho no meio: só entra.
    const ja = await this.entrarComGoogle(res, google);
    if (ja.resultado === 'entrou') return ja.sessao;

    const email = normalizeEmail(google.email);
    // O upsert por e-mail substitui um cadastro por senha que nunca foi confirmado.
    await authRepository.upsertPendingRegistration(null, {
      email,
      supabaseUserId: null,
      businessName: dados.businessName,
      ownerName: dados.ownerName,
      whatsapp: dados.whatsapp,
      cpfCnpj: dados.cpfCnpj,
      desiredPlan: dados.desiredPlan,
      // Sem senha: o marcador não é hash de bcrypt, então o login por senha nunca confere.
      passwordHash: generateSupabasePasswordHashPlaceholder(),
      authProvider: 'google',
    });

    const sessao = await concluirConfirmacao(res, {
      email,
      reason: 'google_cadastro',
      authProvider: 'google',
      manterProvedorExistente: false,
      nome: google.nome,
    });

    const criado = await authRepository.findUserByEmailIncludingBlocked(email) as Record<string, unknown> | null;
    if (criado?.id) await authRepository.vincularGoogleSub(criado.id as string, google.sub);
    logger.info({ userId: criado?.id ?? null }, 'Cadastro pelo Google concluído');
    return sessao;
  },

  /** Grava a senha nova, anula os outros links e encerra todas as sessões abertas. */
  async redefinirSenha(codigo: string, senha: string): Promise<{ message: string }> {
    const consumido = await codigosService.consumir(codigo, 'redefinir_senha');
    if (!consumido?.userId) {
      throw new AppError('Link inválido ou expirado. Peça um novo em "Esqueci minha senha".', 400, 'CODIGO_INVALIDO');
    }
    await authRepository.definirSenha(consumido.userId, await hashSenha(senha));
    await codigosService.anularDoUsuario(consumido.userId, 'redefinir_senha');
    await refreshTokenRepository.revokeUserRefreshTokens(consumido.userId);
    logger.info({ userId: consumido.userId }, 'Senha redefinida');
    return { message: 'Senha alterada. Entre com a nova senha.' };
  },

  async refresh(res: Response, refreshCookieToken: string | undefined): Promise<RefreshResponse> {
    if (!refreshCookieToken) {
      throw new UnauthorizedError('Refresh token não fornecido');
    }

    const tokenHash = hashToken(refreshCookieToken);
    const row = await refreshTokenRepository.findValidRefreshToken(tokenHash) as Record<string, unknown> | null;

    if (!row) {
      throw new UnauthorizedError('Refresh token inválido ou expirado');
    }

    const normalizedRole = normalizeRole(row.role as string);

    await refreshTokenRepository.revokeRefreshTokenById(row.id as string);

    const newRefreshToken = await generateRefreshToken(null, row.user_id as string);

    const accessToken = generateAccessToken({
      userId: row.user_id as string,
      businessId: (row.business_id as string) || null,
      email: row.email as string,
      plan: row.plan as string,
      role: normalizedRole,
      subscriptionStatus: (row.subscription_status as string) || null,
      subscriptionCurrentPeriodEnd: (row.subscription_current_period_end as string) || null,
    });

    setAuthCookies(res, accessToken, newRefreshToken);

    return {
      token: accessToken,
      refreshToken: newRefreshToken,
      user: buildUserPayload({
        businessId: (row.business_id as string) || null,
        email: row.email as string,
        role: normalizedRole,
        businessName: (row.business_name as string) || null,
        plan: row.plan as string,
        emailVerified: Boolean(row.email_verified),
        subscriptionStatus: (row.subscription_status as string) || null,
        subscriptionCurrentPeriodEnd: (row.subscription_current_period_end as string) || null,
      }),
    };
  },

  async refreshAuthenticatedSession(res: Response, sessionUser: SessionUser): Promise<RefreshResponse> {
    await refreshTokenRepository.revokeUserRefreshTokens(sessionUser.userId);

    const normalizedRole = normalizeRole(sessionUser.role);
    const accessToken = generateAccessToken({
      userId: sessionUser.userId,
      businessId: sessionUser.businessId,
      email: sessionUser.email,
      plan: sessionUser.plan,
      role: normalizedRole,
      subscriptionStatus: sessionUser.subscriptionStatus ?? null,
      subscriptionCurrentPeriodEnd: sessionUser.subscriptionCurrentPeriodEnd ?? null,
    });

    const refreshToken = await generateRefreshToken(null, sessionUser.userId);

    setAuthCookies(res, accessToken, refreshToken);

    return {
      token: accessToken,
      refreshToken,
      user: buildUserPayload({
        businessId: sessionUser.businessId,
        email: sessionUser.email,
        role: normalizedRole,
        businessName: sessionUser.businessName ?? null,
        plan: sessionUser.plan,
        emailVerified: Boolean(sessionUser.emailVerified),
        subscriptionStatus: sessionUser.subscriptionStatus ?? null,
        subscriptionCurrentPeriodEnd: sessionUser.subscriptionCurrentPeriodEnd ?? null,
      }),
    };
  },

  async logout(refreshCookieToken: string | undefined, res: Response): Promise<void> {
    if (refreshCookieToken) {
      const tokenHash = hashToken(refreshCookieToken);
      await refreshTokenRepository.revokeRefreshTokenByHash(tokenHash);
    }

    clearAuthCookies(res);
  },

  async verifyEmail(token: string | VerifyEmailTokenInput): Promise<VerificationResponse> {
    const tokenPayload: VerifyEmailTokenInput =
      typeof token === 'string'
        ? { token }
        : {
            token: token?.token,
            tokenHash: token?.tokenHash || token?.token_hash,
            type: token?.type,
            accessToken: token?.accessToken || token?.access_token,
          };

    if (tokenPayload?.accessToken) {
      return verifyEmailWithSupabaseSession({
        accessToken: tokenPayload.accessToken,
      });
    }

    if (tokenPayload?.tokenHash) {
      return verifyEmailWithSupabaseToken({
        tokenHash: tokenPayload.tokenHash,
        type: tokenPayload.type,
      });
    }

    throw new AppError(
      'Link de verificação inválido ou expirado. Solicite um novo e-mail.',
      400,
      'INVALID_VERIFICATION_TOKEN'
    );
  },

  async confirmSignup(
    res: Response,
    { accessToken }: { accessToken: string }
  ): Promise<Record<string, unknown>> {
    const identity = await supabaseAuthService.getVerifiedIdentityFromAccessToken(accessToken);

    if (!identity.emailVerified) {
      throw new AppError(
        'Conta não verificada. Verifique seu e-mail antes de continuar para o pagamento.',
        403,
        'EMAIL_NOT_VERIFIED'
      );
    }

    let confirmation: ReconcileSummary | null = null;

    try {
      const supabaseUser: Record<string, unknown> = identity.user
        ? (identity.user as unknown as Record<string, unknown>)
        : {
            id: identity.userId,
            email: identity.email,
            email_confirmed_at: identity.verifiedAt,
            confirmed_at: identity.verifiedAt,
          };

      confirmation = await reconcileSupabaseConfirmedUser({
        email: identity.email,
        supabaseUser,
        reason: 'confirm_signup_payment_onboarding',
      });
    } catch (error: unknown) {
      const err = error as Record<string, unknown>;
      if (err.code === '23505') {
        throw new ConflictError('Email já cadastrado');
      }

      if (error instanceof AppError) {
        throw error;
      }

      logger.error({ err: error, email: maskEmail(identity.email) }, 'Erro ao sincronizar cadastro confirmado');
      throw new AppError('Não foi possível finalizar o cadastro. Tente novamente.', 500, 'CONFIRM_SIGNUP_ERROR');
    }

    const session = await createInternalSessionForConfirmedUser(res, {
      email: identity.email,
      supabaseUserId: identity.userId,
    });

    const desiredPlan = confirmation?.desiredPlan || session.desiredPlan || DEFAULT_PLAN;
    const subscriptionStatus = session.subscriptionStatus || confirmation?.subscriptionStatus || 'incomplete';
    const paymentRequired = !['active', 'trialing'].includes(subscriptionStatus);

    logger.info(
      {
        email: identity.email,
        businessId: session.businessId,
        desiredPlan,
        subscriptionStatus,
        paymentRequired,
        checkoutCreated: false,
        paymentProvider: null,
        reason: 'email_confirmed_payment_required',
      },
      'Cadastro confirmado e sessão interna criada para pagamento'
    );

    return {
      ...buildVerificationResponse({
        email: identity.email,
        emailVerifiedAt: identity.verifiedAt || new Date().toISOString(),
        confirmation: {
          ...confirmation,
          businessId: session.businessId,
          desiredPlan,
          subscriptionStatus,
          paymentRequired,
        } as ReconcileSummary,
      }),
      ...session,
      desiredPlan,
      subscriptionStatus,
      paymentRequired,
    };
  },

  /**
   * Login com Google (fase 7). Conta existente (pelo id do Supabase ou pelo e-mail) entra pelo mesmo
   * caminho da confirmação do cadastro; sem conta, pede os dados do negócio antes de criar.
   */
  async oauthSessao(res: Response, accessToken: string): Promise<Record<string, unknown>> {
    const identity = await supabaseAuthService.getVerifiedIdentityFromAccessToken(accessToken);
    if (!identity.emailVerified) {
      throw new AppError('Conta não verificada. Verifique seu e-mail antes de fazer login.', 403, 'EMAIL_NOT_VERIFIED');
    }

    const existente = (await authRepository.findUserBySupabaseUserId(identity.userId)
      ?? await authRepository.findUserByEmailIncludingBlocked(identity.email)) as Record<string, unknown> | null;

    if (!existente) {
      const meta = ((identity.user as unknown as Record<string, unknown> | null)?.user_metadata ?? {}) as Record<string, unknown>;
      const nome = typeof meta.full_name === 'string' ? meta.full_name : typeof meta.name === 'string' ? meta.name : '';
      return { completarCadastro: true, email: identity.email, nome };
    }
    if (existente.blocked) throw new UnauthorizedError('Conta bloqueada');

    const sessao = await this.confirmSignup(res, { accessToken });
    // A reconciliação marca o provedor como "supabase"; quem nasceu pelo Google continua "google".
    if (existente.auth_provider === 'google') {
      await authRepository.updateUserIdentitySync(null, {
        userId: existente.id as string, supabaseUserId: identity.userId, authProvider: 'google',
      });
    }
    return { ...sessao, completarCadastro: false };
  },

  /** Conta nova pelo Google: grava o cadastro pendente com os dados do formulário e confirma na hora. */
  async oauthCompletar(
    res: Response,
    dados: { accessToken: string; businessName: string; ownerName: string; whatsapp: string; cpfCnpj: string; desiredPlan: string }
  ): Promise<Record<string, unknown>> {
    const identity = await supabaseAuthService.getVerifiedIdentityFromAccessToken(dados.accessToken);
    if (!identity.emailVerified) {
      throw new AppError('Conta não verificada. Verifique seu e-mail antes de fazer login.', 403, 'EMAIL_NOT_VERIFIED');
    }

    const existente = (await authRepository.findUserBySupabaseUserId(identity.userId)
      ?? await authRepository.findUserByEmailIncludingBlocked(identity.email)) as Record<string, unknown> | null;
    if (existente) return this.oauthSessao(res, dados.accessToken);

    // O upsert por e-mail substitui um cadastro por senha que nunca foi confirmado.
    await authRepository.upsertPendingRegistration(null, {
      email: normalizeEmail(identity.email),
      supabaseUserId: identity.userId,
      businessName: dados.businessName,
      ownerName: dados.ownerName,
      whatsapp: dados.whatsapp,
      cpfCnpj: dados.cpfCnpj,
      desiredPlan: dados.desiredPlan,
      passwordHash: generateSupabasePasswordHashPlaceholder(),
    });

    const sessao = await this.confirmSignup(res, { accessToken: dados.accessToken });
    const criado = await authRepository.findUserBySupabaseUserId(identity.userId) as Record<string, unknown> | null;
    if (criado) {
      await authRepository.updateUserIdentitySync(null, {
        userId: criado.id as string, supabaseUserId: identity.userId, authProvider: 'google',
      });
    }
    return { ...sessao, completarCadastro: false };
  },

  /**
   * Reenvia o link de confirmação. Mesma resposta sempre; só envia se houver cadastro pendente
   * ou usuário sem e-mail confirmado, e no máximo um envio por minuto para o mesmo e-mail.
   */
  async resendVerificationEmail(
    email: string,
    _emailRedirectTo: string | null = null
  ): Promise<{ message: string }> {
    const normalizedEmail = normalizeEmail(email);
    const safeResponse = buildResendVerificationResponse();

    const [pendingRegistration, user] = await Promise.all([
      authRepository.findPendingRegistrationByEmail(normalizedEmail),
      authRepository.findUserByEmail(normalizedEmail),
    ]);
    const pendingReg = pendingRegistration as Record<string, unknown> | null;
    const userRow = user as Record<string, unknown> | null;

    const pendenteAberto = Boolean(pendingReg && pendingReg.status === 'pending');
    const precisaConfirmar = userRow ? !userRow.email_verified : pendenteAberto;
    if (!precisaConfirmar) {
      logger.info({ email: maskEmail(normalizedEmail), userFound: Boolean(userRow) }, 'Reenvio de confirmação sem envio');
      return safeResponse;
    }

    const ultimoEnvio = pendingReg?.verification_sent_at ? new Date(pendingReg.verification_sent_at as string).getTime() : 0;
    if (pendenteAberto && Date.now() - ultimoEnvio < REENVIO_INTERVALO_MS) {
      logger.info({ email: maskEmail(normalizedEmail) }, 'Reenvio de confirmação ignorado: pedido repetido em menos de 1 minuto');
      return safeResponse;
    }

    const enviado = await enviarConfirmacaoDeEmail({
      email: normalizedEmail,
      businessName: (pendingReg?.business_name as string) || null,
      ownerName: (pendingReg?.owner_name as string) || null,
    });

    if (enviado && pendingReg?.id) {
      await authRepository.touchPendingRegistrationVerificationSentAt(null, pendingReg.id as string).catch((error: unknown) => {
        logger.error({ err: error, pendingRegistrationId: pendingReg.id }, 'Erro ao atualizar a data do envio da confirmação');
      });
    }

    return safeResponse;
  },

  async getMe({
    userId: _userId,
    businessId,
    email,
    plan: _plan,
    role: _role,
  }: GetMeParams): Promise<{ user: Record<string, unknown> }> {
    const user = await authRepository.findUserByEmail(email) as Record<string, unknown> | null;

    if (!user) {
      throw new UnauthorizedError('Usuário não encontrado');
    }

    const normalizedRole = normalizeRole(user.role as string);
    const negocioId = businessId || (user.business_id as string) || null;
    // Onboarding guiado e vocabulário do segmento (fase 6). Nunca derruba o /me.
    const { onboarding, vocabulario, logoUrl } = await onboardingService.resumo(negocioId).catch(() => ({ onboarding: null, vocabulario: vocabularioDe(null), logoUrl: null }));

    return {
      user: {
        id: user.id as string,
        businessId: negocioId,
        email: user.email as string,
        role: normalizedRole,
        businessName: (user.business_name as string) || null,
        plan: user.plan as string,
        emailVerified: Boolean(user.email_verified),
        subscriptionStatus: (user.subscription_status as string) || null,
        subscriptionCurrentPeriodEnd: (user.subscription_current_period_end as string) || null,
        onboarding,
        vocabulario,
        logoUrl,
      },
    };
  },
};
