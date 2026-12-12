import { vi, describe, it, expect, beforeEach } from 'vitest';

const mockQuery = vi.hoisted(() => vi.fn());
const mockRelease = vi.hoisted(() => vi.fn());
const mockClientQuery = vi.hoisted(() => vi.fn());
const mockGetClient = vi.hoisted(() => vi.fn().mockResolvedValue({
  query: mockClientQuery,
  release: mockRelease,
}));

vi.mock('../config/database.js', () => ({
  default: { query: mockQuery, end: vi.fn(), connect: vi.fn() },
}));

vi.mock('../utils/logger.js', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), fatal: vi.fn() },
}));

vi.mock('../services/whatsappClient.js', () => ({
  initWhatsApp: vi.fn(),
  getWhatsAppStatus: vi.fn(),
  getWhatsAppClient: vi.fn(),
  connectWhatsApp: vi.fn(),
  disconnectWhatsApp: vi.fn(),
  getWhatsAppQrCode: vi.fn(),
  sendWhatsAppText: vi.fn(),
  refreshWhatsAppStatus: vi.fn(),
  logoutWhatsApp: vi.fn(),
  restartWhatsApp: vi.fn(),
}));

vi.mock('../services/whatsapp/index.js', () => ({
  handleWebhook: vi.fn(),
  handleIncomingMessage: vi.fn(),
  sendWhatsAppMessage: vi.fn(),
}));

vi.mock('../services/cronService.js', () => ({
  startReminderCron: vi.fn(),
}));

const mockAuthRepository = {
  getClient: mockGetClient,
  findUserByEmail: vi.fn(),
  findUserByEmailIncludingBlocked: vi.fn(),
  findUserBySupabaseUserId: vi.fn(),
  findAnyUserByEmail: vi.fn(),
  findUserByEmailForSync: vi.fn(),
  findUserBySupabaseUserIdForUpdate: vi.fn(),
  findBusinessByEmailForUpdate: vi.fn(),
  createBusiness: vi.fn(),
  createUser: vi.fn(),
  upsertPendingRegistration: vi.fn(),
  findPendingRegistrationByEmail: vi.fn(),
  findPendingRegistrationForReconciliation: vi.fn(),
  completePendingRegistration: vi.fn(),
  touchPendingRegistrationVerificationSentAt: vi.fn(),
  markEmailAsVerifiedWithSupabaseIdentity: vi.fn(),
  updateUserIdentitySync: vi.fn(),
  upsertTenantAdminUser: vi.fn(),
  saveRefreshToken: vi.fn(),
  revokeUserRefreshTokens: vi.fn(),
  findValidRefreshToken: vi.fn(),
  revokeRefreshTokenById: vi.fn(),
  revokeRefreshTokenByHash: vi.fn(),
};

vi.mock('../repositories/authRepository.js', () => ({
  authRepository: mockAuthRepository,
}));

const mockRefreshTokenState = vi.hoisted(() => ({
  validToken: null as Record<string, unknown> | null,
}));

vi.mock('../repositories/refreshTokenRepository.js', () => ({
  refreshTokenRepository: {
    saveRefreshToken: vi.fn().mockResolvedValue(undefined),
    findValidRefreshToken: vi.fn(async () => mockRefreshTokenState.validToken),
    revokeUserRefreshTokens: vi.fn().mockResolvedValue(undefined),
    revokeRefreshTokenById: vi.fn().mockResolvedValue(undefined),
    revokeRefreshTokenByHash: vi.fn().mockResolvedValue(undefined),
  },
}));

const mockBillingContextState = vi.hoisted(() => ({
  current: null as Record<string, unknown> | null,
}));

vi.mock('../repositories/subscriptionRepository.js', () => ({
  subscriptionRepository: {
    getBusinessBillingContext: vi.fn(async () =>
      mockBillingContextState.current ? { ...mockBillingContextState.current } : null
    ),
  },
}));

vi.mock('../config/prisma.js', () => ({
  prisma: {
    $queryRaw: vi.fn().mockResolvedValue([]),
    $executeRaw: vi.fn().mockResolvedValue(0),
    $transaction: vi.fn(async (cb: unknown) => {
      if (typeof cb === 'function') return (cb as (tx: unknown) => unknown)({});
      return cb;
    }),
    $connect: vi.fn().mockResolvedValue(undefined),
    $disconnect: vi.fn().mockResolvedValue(undefined),
  },
}));

const mockSupabaseAuthService = {
  signInWithPassword: vi.fn(),
  signUpForEmailVerification: vi.fn(),
  resendVerificationEmail: vi.fn(),
  verifyEmailToken: vi.fn(),
  getVerifiedIdentityFromAccessToken: vi.fn(),
  getUserByEmail: vi.fn(),
  getUserById: vi.fn(),
};

vi.mock('../services/supabaseAuthService.js', () => ({
  supabaseAuthService: mockSupabaseAuthService,
}));

const { createTestApp } = await import('./helpers/testApp.js');
const supertest = (await import('supertest')).default;
const jwt = (await import('jsonwebtoken')).default;
const bcrypt = (await import('bcryptjs')).default;

// Custo baixo só para o teste ficar rápido; o login lê o custo do próprio hash.
const hashDaSenha = await bcrypt.hash('Senha123!', 4);

const app = createTestApp();
const request = supertest(app);

const verifiedSupabaseIdentity = {
  userId: 'supabase-user-uuid',
  email: 'joao@teste.com',
  emailVerified: true,
  emailVerifiedAt: new Date().toISOString(),
  sessionExpiresAt: null,
  user: {
    id: 'supabase-user-uuid',
    email: 'joao@teste.com',
    email_confirmed_at: new Date().toISOString(),
    confirmed_at: new Date().toISOString(),
  },
};

const localUser = {
  id: 'user-uuid',
  email: 'joao@teste.com',
  email_verified: true,
  business_id: 'business-uuid',
  business_name: 'Negócio Teste',
  plan: 'premium',
  role: 'tenant_admin',
  auth_provider: 'supabase',
  supabase_user_id: 'supabase-user-uuid',
  blocked: false,
  subscription_status: 'active',
  subscription_current_period_end: null,
};

const resetMocks = () => {
  vi.clearAllMocks();
  process.env.AUTH_PROVIDER_MODE = 'legacy';
  process.env.JWT_SECRET = 'test-secret';
  mockClientQuery.mockResolvedValue({ rows: [] });
  mockSupabaseAuthService.signInWithPassword.mockResolvedValue(verifiedSupabaseIdentity);
  mockSupabaseAuthService.signUpForEmailVerification.mockResolvedValue({
    userId: 'supabase-user-uuid',
    email: 'joao@teste.com',
    verificationEmailSent: true,
  });
  mockSupabaseAuthService.resendVerificationEmail.mockResolvedValue({ accepted: true });
  mockSupabaseAuthService.getUserByEmail.mockResolvedValue(null);
  mockAuthRepository.updateUserIdentitySync.mockResolvedValue({
    id: 'user-uuid',
    supabase_user_id: 'supabase-user-uuid',
    auth_provider: 'supabase',
  });
  mockAuthRepository.revokeUserRefreshTokens.mockResolvedValue(undefined);
  mockAuthRepository.saveRefreshToken.mockResolvedValue(undefined);
};

describe('Auth API — login próprio', () => {
  beforeEach(resetMocks);

  describe('POST /api/v1/auth/register', () => {
    const validBody = {
      businessName: 'Negócio Teste',
      ownerName: 'Joao Silva',
      email: 'joao@teste.com',
      whatsapp: '11999999999',
      cpfCnpj: '52998224725',
      password: 'Senha123!',
      desiredPlan: 'premium',
    };

    it.each([
      ['basico', 'basico'],
      ['profissional', 'profissional'],
    ])('o teste roda no plano escolhido (%s)', async (escolhido, esperado) => {
      mockAuthRepository.findAnyUserByEmail.mockResolvedValue(null);
      mockAuthRepository.upsertPendingRegistration.mockResolvedValue({
        id: 'pending-uuid', email: 'joao@teste.com', supabase_user_id: 'supabase-user-uuid',
      });

      const res = await request.post('/api/v1/auth/register').send({ ...validBody, desiredPlan: escolhido });

      expect(res.status).toBe(201);
      expect(res.body.data.business.plan).toBe(esperado);
      expect(res.body.data.business.desiredPlan).toBe(escolhido);
    });

    it('grava o cadastro pendente com a senha em bcrypt, sem passar pelo Supabase', async () => {
      mockAuthRepository.findAnyUserByEmail.mockResolvedValue(null);
      mockAuthRepository.upsertPendingRegistration.mockResolvedValue({ id: 'pending-uuid', email: 'joao@teste.com' });

      const res = await request.post('/api/v1/auth/register').send(validBody);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.verificationRequired).toBe(true);
      // Salão é sob consulta: o teste dele roda no Equipe.
      expect(res.body.data.business.plan).toBe('profissional');
      expect(res.body.data.business.desiredPlan).toBe('premium');
      expect(mockSupabaseAuthService.signUpForEmailVerification).not.toHaveBeenCalled();
      expect(mockAuthRepository.createUser).not.toHaveBeenCalled();
      const gravado = mockAuthRepository.upsertPendingRegistration.mock.calls[0][1];
      expect(gravado).toMatchObject({ email: 'joao@teste.com', supabaseUserId: null, authProvider: 'senha' });
      expect(await bcrypt.compare('Senha123!', gravado.passwordHash)).toBe(true);
    });

    it('recusa e-mail que já tem conta', async () => {
      mockAuthRepository.findAnyUserByEmail.mockResolvedValue(localUser);
      const res = await request.post('/api/v1/auth/register').send(validBody);
      expect(res.status).toBe(409);
      expect(mockAuthRepository.upsertPendingRegistration).not.toHaveBeenCalled();
    });
  });

  describe('POST /api/v1/auth/login', () => {
    const login = (password = 'Senha123!', email = 'joao@teste.com') =>
      request.post('/api/v1/auth/login').send({ email, password });

    it('confere a senha no banco e abre a sessão com o JWT interno', async () => {
      mockAuthRepository.findUserByEmailIncludingBlocked.mockResolvedValue({ ...localUser, password_hash: hashDaSenha });

      const res = await login();

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.data.token).toBe('string');
      expect(typeof res.body.data.refreshToken).toBe('string');
      expect(res.body.data.user.email).toBe('joao@teste.com');
      expect(mockSupabaseAuthService.signInWithPassword).not.toHaveBeenCalled();
    });

    it('senha errada e e-mail inexistente dão a mesma resposta', async () => {
      mockAuthRepository.findUserByEmailIncludingBlocked.mockResolvedValue({ ...localUser, password_hash: hashDaSenha });
      const errada = await login('Outra123!');

      mockAuthRepository.findUserByEmailIncludingBlocked.mockResolvedValue(null);
      mockAuthRepository.findPendingRegistrationByEmail.mockResolvedValue(null);
      const inexistente = await login('Senha123!', 'ninguem@teste.com');

      expect(errada.status).toBe(401);
      expect(inexistente.status).toBe(401);
      expect(errada.body.error).toEqual(inexistente.body.error);
    });

    it('marcador antigo do Supabase no lugar da senha não entra', async () => {
      mockAuthRepository.findUserByEmailIncludingBlocked.mockResolvedValue({ ...localUser, password_hash: 'supabase:abc' });
      const res = await login();
      expect(res.status).toBe(401);
    });

    it('cadastro ainda não confirmado: com a senha certa, pede a confirmação do e-mail', async () => {
      mockAuthRepository.findUserByEmailIncludingBlocked.mockResolvedValue(null);
      mockAuthRepository.findPendingRegistrationByEmail.mockResolvedValue({ status: 'pending', password_hash: hashDaSenha });

      const certa = await login();
      const errada = await login('Outra123!');

      expect(certa.status).toBe(403);
      expect(certa.body.error.code).toBe('EMAIL_NOT_VERIFIED');
      expect(errada.status).toBe(401);
    });

    it('conta só do Google, sem senha, explica como entrar', async () => {
      mockAuthRepository.findUserByEmailIncludingBlocked.mockResolvedValue({
        ...localUser, auth_provider: 'google', password_hash: 'supabase:abc',
      });
      const res = await login();
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('CONTA_GOOGLE');
    });

    it('bloqueia usuário bloqueado mesmo com a senha certa', async () => {
      mockAuthRepository.findUserByEmailIncludingBlocked.mockResolvedValue({ ...localUser, password_hash: hashDaSenha, blocked: true });
      const res = await login();
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('e-mail não confirmado não entra', async () => {
      mockAuthRepository.findUserByEmailIncludingBlocked.mockResolvedValue({ ...localUser, password_hash: hashDaSenha, email_verified: false });
      const res = await login();
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    });
  });

  describe('GET /api/v1/auth/me', () => {
    it('continua funcionando com JWT interno', async () => {
      const token = jwt.sign(
        {
          userId: 'user-uuid',
          businessId: 'business-uuid',
          email: 'joao@teste.com',
          plan: 'premium',
          role: 'tenant_admin',
        },
        process.env.JWT_SECRET as string,
        { expiresIn: '15m' }
      );

      mockAuthRepository.findUserByEmail.mockResolvedValue(localUser);

      const res = await request.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.email).toBe('joao@teste.com');
    });
  });

  describe('bloqueio por assinatura', () => {
    const buildTenantToken = () => jwt.sign(
      {
        userId: 'user-uuid',
        businessId: 'business-uuid',
        email: 'joao@teste.com',
        plan: 'premium',
        role: 'tenant_admin',
      },
      process.env.JWT_SECRET as string,
      { expiresIn: '15m' }
    );

    it('bloqueia dashboard quando assinatura está incompleta', async () => {
      mockBillingContextState.current = {
        business_id: 'business-uuid',
        subscription_status: 'incomplete',
        provider: null,
        payment_method: null,
        provider_payment_id: null,
        provider_subscription_id: null,
        stripe_subscription_id: null,
        last_payment_date: null,
      };
      mockQuery.mockResolvedValueOnce({
        rows: [{
          id: 'business-uuid',
          subscription_status: 'incomplete',
          provider: null,
          payment_method: null,
          provider_payment_id: null,
          provider_subscription_id: null,
          stripe_subscription_id: null,
          last_payment_date: null,
        }],
      });

      const res = await request
        .get('/api/v1/dashboard')
        .set('Authorization', `Bearer ${buildTenantToken()}`);

      expect(res.status).toBe(402);
      expect(res.body.error.code).toBe('SUBSCRIPTION_REQUIRED');
      expect(res.body.message).toBe('Finalize o pagamento para acessar o sistema.');
    });

    // Behavior removed: middleware now trusts DB subscription_status as source of
    // truth. An 'active' status implies the webhook/admin/coupon already
    // confirmed payment, so there is no longer an extra payment-evidence gate.
    // Test kept (skipped) to document the change rather than silently delete it.
    it.skip('bloqueia status active sem evidência de pagamento', async () => {
      // Middleware reads billing context from the (mocked) repository.
      mockBillingContextState.current = {
        business_id: 'business-uuid',
        subscription_status: 'active',
        provider: null,
        payment_method: null,
        provider_payment_id: null,
        provider_subscription_id: null,
        stripe_subscription_id: null,
        last_payment_date: null,
      };
      mockQuery.mockResolvedValueOnce({
        rows: [{
          id: 'business-uuid',
          subscription_status: 'active',
          provider: null,
          payment_method: null,
          provider_payment_id: null,
          provider_subscription_id: null,
          stripe_subscription_id: null,
          last_payment_date: null,
        }],
      });

      const res = await request
        .get('/api/v1/dashboard')
        .set('Authorization', `Bearer ${buildTenantToken()}`);

      expect(res.status).toBe(402);
      expect(res.body.error.code).toBe('SUBSCRIPTION_REQUIRED');
      expect(res.body.error.reason).toBe('missing_payment_evidence');
    });
  });

  describe('POST /api/v1/auth/refresh', () => {
    it('continua renovando access/refresh tokens via cookie httpOnly', async () => {
      // refresh service uses refreshTokenRepository, not authRepository.
      mockRefreshTokenState.validToken = {
        id: 'refresh-token-id',
        user_id: 'user-uuid',
        email: 'joao@teste.com',
        role: 'tenant_admin',
        email_verified: true,
        business_id: 'business-uuid',
        business_name: 'Negócio Teste',
        plan: 'premium',
        subscription_status: 'active',
        subscription_current_period_end: null,
      };
      mockAuthRepository.findValidRefreshToken.mockResolvedValue({
        id: 'refresh-token-id',
        user_id: 'user-uuid',
        email: 'joao@teste.com',
        role: 'tenant_admin',
        email_verified: true,
        business_id: 'business-uuid',
        business_name: 'Negócio Teste',
        plan: 'premium',
        subscription_status: 'active',
        subscription_current_period_end: null,
      });
      mockAuthRepository.revokeRefreshTokenById.mockResolvedValue(undefined);

      const res = await request
        .post('/api/v1/auth/refresh')
        .set('Cookie', ['refresh_token=refresh-token-value']);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.data.token).toBe('string');
      expect(typeof res.body.data.refreshToken).toBe('string');
    });
  });
});
