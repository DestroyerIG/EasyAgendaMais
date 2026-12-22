import { vi, describe, it, expect, beforeEach } from 'vitest';
import express from 'express';
import cookieParser from 'cookie-parser';

// Rotas do login próprio: confirmar e-mail, esqueci a senha, redefinir a senha, reenviar a confirmação.

const repo = vi.hoisted(() => ({
  findUserByEmail: vi.fn(),
  findUserByEmailIncludingBlocked: vi.fn(),
  findAnyUserByEmail: vi.fn(),
  findUserByEmailForSync: vi.fn(),
  findBusinessByEmailForUpdate: vi.fn(),
  findBusinessById: vi.fn(),
  findPendingRegistrationByEmail: vi.fn(),
  findPendingRegistrationForReconciliation: vi.fn(),
  createBusiness: vi.fn(),
  upsertTenantAdminUser: vi.fn(),
  upsertPlatformAdminUser: vi.fn(),
  updateUserIdentitySync: vi.fn(),
  markEmailAsVerifiedWithSupabaseIdentity: vi.fn(),
  completePendingRegistration: vi.fn(),
  touchPendingRegistrationVerificationSentAt: vi.fn(),
  definirSenha: vi.fn(),
}));
const tokens = vi.hoisted(() => ({
  saveRefreshToken: vi.fn(),
  revokeUserRefreshTokens: vi.fn(),
}));
const codigos = vi.hoisted(() => ({ emitir: vi.fn(), consumir: vi.fn(), anularDoUsuario: vi.fn() }));
const email = vi.hoisted(() => ({
  sendAccountVerificationEmail: vi.fn(),
  sendRedefinirSenha: vi.fn(),
}));

vi.mock('../config/prisma.js', () => ({ prisma: {} }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../repositories/authRepository.js', () => ({ authRepository: repo }));
vi.mock('../repositories/refreshTokenRepository.js', () => ({ refreshTokenRepository: tokens }));
vi.mock('../modules/authProprio/codigos.service.js', () => ({ codigosService: codigos }));
vi.mock('../services/emailService.js', () => ({ emailService: email }));
const router = (await import('../routes/auth.js')).default;
const { errorHandler } = await import('../middleware/errorHandler.js');
const supertest = (await import('supertest')).default;
const bcrypt = (await import('bcryptjs')).default;

// Os limites de tentativa valem para o processo todo: cada app de teste usa um IP próprio.
let ipDoTeste = 0;
const criarApp = () => {
  const app = express();
  const ip = `10.0.0.${++ipDoTeste}`;
  app.set('trust proxy', true);
  app.use((req, _res, next) => { req.headers['x-forwarded-for'] = ip; next(); });
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/v1/auth', router);
  app.use(errorHandler);
  return supertest(app);
};
let request = criarApp();

const CODIGO = 'A'.repeat(43);
const usuario = {
  id: 'u1', email: 'dona@x.com', role: 'tenant_admin', blocked: false, email_verified: true,
  business_id: 'b1', business_name: 'Studio X', plan: 'basico', subscription_status: 'trialing',
};

beforeEach(() => {
  vi.clearAllMocks();
  process.env.JWT_SECRET = 'test-secret';
  codigos.emitir.mockResolvedValue('codigo-novo');
  email.sendAccountVerificationEmail.mockResolvedValue({ delivered: true, mode: 'smtp' });
  email.sendRedefinirSenha.mockResolvedValue({ delivered: true, mode: 'smtp' });
  tokens.saveRefreshToken.mockResolvedValue(undefined);
  tokens.revokeUserRefreshTokens.mockResolvedValue(undefined);
  repo.touchPendingRegistrationVerificationSentAt.mockResolvedValue(undefined);
});

describe('POST /auth/confirmar-email', () => {
  it('código válido: cria negócio e usuário a partir do cadastro pendente e abre a sessão', async () => {
    codigos.consumir.mockResolvedValue({ userId: null, email: 'dona@x.com' });
    repo.findUserByEmailForSync.mockResolvedValue(null);
    repo.findAnyUserByEmail.mockResolvedValue(null);
    repo.findPendingRegistrationForReconciliation.mockResolvedValue({
      id: 'p1', email: 'dona@x.com', business_name: 'Studio X', owner_name: 'Ana', whatsapp: '11999999999',
      cpf_cnpj: null, desired_plan: 'basico', password_hash: '$2a$10$' + 'a'.repeat(53),
    });
    repo.findBusinessByEmailForUpdate.mockResolvedValue(null);
    repo.createBusiness.mockResolvedValue({ id: 'b1' });
    repo.findBusinessById.mockResolvedValue({ id: 'b1', subscription_status: 'trialing', desired_plan: 'basico' });
    repo.upsertTenantAdminUser.mockResolvedValue({ id: 'u1', business_id: 'b1' });
    repo.markEmailAsVerifiedWithSupabaseIdentity.mockResolvedValue({ id: 'u1' });
    repo.completePendingRegistration.mockResolvedValue({ id: 'p1' });
    repo.findUserByEmailIncludingBlocked.mockResolvedValue(usuario);

    const res = await request.post('/api/v1/auth/confirmar-email').send({ codigo: CODIGO });

    expect(res.status).toBe(200);
    expect(codigos.consumir).toHaveBeenCalledWith(CODIGO, 'confirmar_email');
    expect(repo.upsertTenantAdminUser).toHaveBeenCalledWith(null, expect.objectContaining({
      email: 'dona@x.com', passwordHash: '$2a$10$' + 'a'.repeat(53), supabaseUserId: null, authProvider: 'senha',
    }));
    expect(repo.completePendingRegistration).toHaveBeenCalled();
    expect(res.body.data.paymentRequired).toBe(false);
    expect(typeof res.body.data.token).toBe('string');
    expect(String(res.headers['set-cookie'])).toContain('refresh_token=');
  });

  it('usuário que já existia mantém o provedor que tinha', async () => {
    codigos.consumir.mockResolvedValue({ userId: null, email: 'dona@x.com' });
    repo.findUserByEmailForSync.mockResolvedValue({ id: 'u1', business_id: 'b1' });
    repo.findPendingRegistrationForReconciliation.mockResolvedValue(null);
    repo.findBusinessById.mockResolvedValue({ id: 'b1', subscription_status: 'active' });
    repo.updateUserIdentitySync.mockResolvedValue({ id: 'u1' });
    repo.markEmailAsVerifiedWithSupabaseIdentity.mockResolvedValue({ id: 'u1' });
    repo.findUserByEmailIncludingBlocked.mockResolvedValue(usuario);

    const res = await request.post('/api/v1/auth/confirmar-email').send({ codigo: CODIGO });

    expect(res.status).toBe(200);
    expect(repo.createBusiness).not.toHaveBeenCalled();
    expect(repo.updateUserIdentitySync).toHaveBeenCalledWith(null, expect.objectContaining({ authProvider: null }));
    expect(repo.markEmailAsVerifiedWithSupabaseIdentity).toHaveBeenCalledWith(null, expect.objectContaining({ authProvider: null }));
  });

  it('e-mail sem cadastro pendente e sem conta: não cria negócio com o e-mail como nome', async () => {
    codigos.consumir.mockResolvedValue({ userId: null, email: 'sem.cadastro@x.com' });
    repo.findUserByEmailForSync.mockResolvedValue(null);
    repo.findPendingRegistrationForReconciliation.mockResolvedValue(null);
    repo.findAnyUserByEmail.mockResolvedValue(null);
    repo.findBusinessByEmailForUpdate.mockResolvedValue(null);

    const res = await request.post('/api/v1/auth/confirmar-email').send({ codigo: CODIGO });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CADASTRO_INCOMPLETO');
    expect(res.body.error.message).toBe('Termine seu cadastro para entrar: faltam os dados do negócio.');
    expect(repo.createBusiness).not.toHaveBeenCalled();
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('código vencido, usado ou de outro tipo: 400 sem abrir sessão', async () => {
    codigos.consumir.mockResolvedValue(null);
    const res = await request.post('/api/v1/auth/confirmar-email').send({ codigo: CODIGO });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_VERIFICATION_TOKEN');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('código mal formado nem chega ao serviço', async () => {
    const res = await request.post('/api/v1/auth/confirmar-email').send({ codigo: 'curto' });
    expect(res.status).toBe(400);
    expect(codigos.consumir).not.toHaveBeenCalled();
  });
});

describe('POST /auth/esqueci-senha', () => {
  const pedir = (e = 'dona@x.com') => request.post('/api/v1/auth/esqueci-senha').send({ email: e });

  it('com conta: emite o código e manda o link', async () => {
    repo.findUserByEmailIncludingBlocked.mockResolvedValue(usuario);
    const res = await pedir(' Dona@X.com ');
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(email.sendRedefinirSenha).toHaveBeenCalledWith({ to: 'dona@x.com', codigo: 'codigo-novo' }));
    expect(codigos.emitir).toHaveBeenCalledWith({ tipo: 'redefinir_senha', userId: 'u1' });
  });

  it('sem conta ou bloqueada: mesma resposta e nenhum e-mail', async () => {
    request = criarApp();
    repo.findUserByEmailIncludingBlocked.mockResolvedValue(usuario);
    const comConta = await pedir();
    await vi.waitFor(() => expect(email.sendRedefinirSenha).toHaveBeenCalled());
    email.sendRedefinirSenha.mockClear();

    repo.findUserByEmailIncludingBlocked.mockResolvedValue(null);
    const semConta = await pedir('ninguem@x.com');
    repo.findUserByEmailIncludingBlocked.mockResolvedValue({ ...usuario, blocked: true });
    const bloqueada = await pedir('bloq@x.com');

    expect(semConta.body).toEqual(comConta.body);
    expect(bloqueada.body).toEqual(comConta.body);
    await new Promise((r) => setTimeout(r, 20));
    expect(email.sendRedefinirSenha).not.toHaveBeenCalled();
  });

  it('falha no envio não aparece para quem pediu', async () => {
    request = criarApp();
    repo.findUserByEmailIncludingBlocked.mockResolvedValue(usuario);
    email.sendRedefinirSenha.mockRejectedValue(new Error('Resend fora do ar'));
    const res = await pedir();
    expect(res.status).toBe(200);
  });

  it('no máximo 3 pedidos por e-mail por hora', async () => {
    request = criarApp();
    repo.findUserByEmailIncludingBlocked.mockResolvedValue(null);
    const respostas = [];
    for (let i = 0; i < 4; i++) respostas.push(await pedir('alvo@x.com'));
    expect(respostas.slice(0, 3).every((r) => r.status === 200)).toBe(true);
    expect(respostas[3].status).toBe(429);
    expect(respostas[3].body.error.code).toBe('RATE_LIMIT_AUTH');
  });
});

describe('POST /auth/redefinir-senha', () => {
  it('código válido: grava o hash da senha nova, anula os outros links e encerra as sessões', async () => {
    codigos.consumir.mockResolvedValue({ userId: 'u1', email: null });
    const res = await request.post('/api/v1/auth/redefinir-senha').send({ codigo: CODIGO, senha: 'NovaSenha9' });

    expect(res.status).toBe(200);
    expect(codigos.consumir).toHaveBeenCalledWith(CODIGO, 'redefinir_senha');
    const [userId, hash] = repo.definirSenha.mock.calls[0];
    expect(userId).toBe('u1');
    expect(await bcrypt.compare('NovaSenha9', hash)).toBe(true);
    expect(codigos.anularDoUsuario).toHaveBeenCalledWith('u1', 'redefinir_senha');
    expect(tokens.revokeUserRefreshTokens).toHaveBeenCalledWith('u1');
  });

  it('código inválido: 400 e nada muda', async () => {
    codigos.consumir.mockResolvedValue(null);
    const res = await request.post('/api/v1/auth/redefinir-senha').send({ codigo: CODIGO, senha: 'NovaSenha9' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('CODIGO_INVALIDO');
    expect(repo.definirSenha).not.toHaveBeenCalled();
    expect(tokens.revokeUserRefreshTokens).not.toHaveBeenCalled();
  });

  it.each([
    ['curta', 'Ab1'],
    ['sem maiúscula', 'semmaiuscula9'],
    ['comum', 'Password1'.toLowerCase()],
    ['acima de 72 bytes', 'A1' + 'á'.repeat(36)],
  ])('senha fraca (%s) é recusada antes de gastar o código', async (_caso, senha) => {
    const res = await request.post('/api/v1/auth/redefinir-senha').send({ codigo: CODIGO, senha });
    expect(res.status).toBe(400);
    expect(codigos.consumir).not.toHaveBeenCalled();
  });
});

describe('POST /auth/reenviar-confirmacao', () => {
  const reenviar = (e = 'pendente@x.com') => request.post('/api/v1/auth/reenviar-confirmacao').send({ email: e });
  const MINUTO = 60 * 1000;

  beforeEach(() => {
    request = criarApp();
  });

  it('cadastro pendente: manda um novo link', async () => {
    repo.findPendingRegistrationByEmail.mockResolvedValue({
      id: 'p1', status: 'pending', business_name: 'Studio X', owner_name: 'Ana',
      verification_sent_at: new Date(Date.now() - 5 * MINUTO).toISOString(),
    });
    repo.findUserByEmail.mockResolvedValue(null);

    const res = await reenviar();

    expect(res.status).toBe(200);
    expect(codigos.emitir).toHaveBeenCalledWith({ tipo: 'confirmar_email', email: 'pendente@x.com' });
    expect(email.sendAccountVerificationEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'pendente@x.com', token: 'codigo-novo' }));
    expect(repo.touchPendingRegistrationVerificationSentAt).toHaveBeenCalledWith(null, 'p1');
  });

  it('pedido repetido em menos de 1 minuto não manda outro e-mail', async () => {
    repo.findPendingRegistrationByEmail.mockResolvedValue({
      id: 'p1', status: 'pending', verification_sent_at: new Date(Date.now() - 10 * 1000).toISOString(),
    });
    repo.findUserByEmail.mockResolvedValue(null);
    const res = await reenviar();
    expect(res.status).toBe(200);
    expect(email.sendAccountVerificationEmail).not.toHaveBeenCalled();
  });

  it('conta já confirmada ou inexistente: mesma resposta e nenhum e-mail', async () => {
    repo.findPendingRegistrationByEmail.mockResolvedValue(null);
    repo.findUserByEmail.mockResolvedValue(usuario);
    const confirmada = await reenviar();
    repo.findUserByEmail.mockResolvedValue(null);
    const inexistente = await reenviar('ninguem@x.com');

    expect(confirmada.body).toEqual(inexistente.body);
    expect(email.sendAccountVerificationEmail).not.toHaveBeenCalled();
  });
});
