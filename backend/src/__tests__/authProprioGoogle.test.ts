import { vi, describe, it, expect, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';

// Login com Google feito pelo backend: regras (cookies assinados, PKCE, id_token) e o fluxo pelas rotas.

const repo = vi.hoisted(() => ({
  findUserByGoogleSub: vi.fn(),
  vincularGoogleSub: vi.fn(),
  findUserByEmailIncludingBlocked: vi.fn(),
  findAnyUserByEmail: vi.fn(),
  findUserByEmailForSync: vi.fn(),
  findBusinessByEmailForUpdate: vi.fn(),
  findBusinessById: vi.fn(),
  findPendingRegistrationForReconciliation: vi.fn(),
  createBusiness: vi.fn(),
  upsertTenantAdminUser: vi.fn(),
  upsertPlatformAdminUser: vi.fn(),
  upsertPendingRegistration: vi.fn(),
  updateUserIdentitySync: vi.fn(),
  markEmailAsVerifiedWithSupabaseIdentity: vi.fn(),
  completePendingRegistration: vi.fn(),
}));
const tokens = vi.hoisted(() => ({ saveRefreshToken: vi.fn(), revokeUserRefreshTokens: vi.fn() }));
const api = vi.hoisted(() => ({ trocarCodigo: vi.fn() }));

vi.mock('../config/prisma.js', () => ({ prisma: {} }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../repositories/authRepository.js', () => ({ authRepository: repo }));
vi.mock('../repositories/refreshTokenRepository.js', () => ({ refreshTokenRepository: tokens }));
vi.mock('../services/supabaseAuthService.js', () => ({ supabaseAuthService: {} }));
vi.mock('../modules/authProprio/google.api.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../modules/authProprio/google.api.js')>();
  return { ...original, googleLoginApi: { ...original.googleLoginApi, trocarCodigo: api.trocarCodigo } };
});

process.env.GOOGLE_CLIENT_ID = 'cliente-teste.apps.googleusercontent.com';
process.env.FRONTEND_URL = 'https://site.test';
process.env.BACKEND_URL = 'https://api.site.test';

const regras = await import('../modules/authProprio/google.rules.js');
const router = (await import('../routes/auth.js')).default;
const { errorHandler } = await import('../middleware/errorHandler.js');
const supertest = (await import('supertest')).default;

let ipDoTeste = 0;
const criarApp = () => {
  const app = express();
  const ip = `10.1.0.${++ipDoTeste}`;
  app.set('trust proxy', true);
  app.use((req, _res, next) => { req.headers['x-forwarded-for'] = ip; next(); });
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/v1/auth', router);
  app.use(errorHandler);
  return supertest(app);
};

const AGORA = Date.UTC(2026, 11, 12, 12);
const CLIENTE = process.env.GOOGLE_CLIENT_ID as string;

const idToken = (claims: Record<string, unknown>) =>
  ['eyJhbGciOiJSUzI1NiJ9', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'assinatura'].join('.');

const claimsValidas = (nonce: string, extra: Record<string, unknown> = {}) => ({
  iss: 'https://accounts.google.com',
  aud: CLIENTE,
  sub: 'google-sub-1',
  email: 'Dona@Gmail.com',
  email_verified: true,
  name: 'Ana Dona',
  nonce,
  exp: Math.floor(Date.now() / 1000) + 300,
  ...extra,
});

describe('regras do login com Google', () => {
  it('selar/abrir: devolve os dados com a assinatura certa e dentro da validade', () => {
    const selado = regras.selar('fluxo', { a: 1, exp: AGORA + 1000 });
    expect(regras.abrir('fluxo', selado, AGORA)).toEqual({ a: 1, exp: AGORA + 1000 });
  });

  it('abrir recusa cookie vencido, adulterado ou selado para outro uso', () => {
    const selado = regras.selar('fluxo', { a: 1, exp: AGORA + 1000 });
    expect(regras.abrir('fluxo', selado, AGORA + 2000)).toBeNull();
    expect(regras.abrir('cadastro', selado, AGORA)).toBeNull();
    const [, assinatura] = selado.split('.');
    const outraCarga = Buffer.from(JSON.stringify({ a: 2, exp: AGORA + 1000 })).toString('base64url');
    expect(regras.abrir('fluxo', `${outraCarga}.${assinatura}`, AGORA)).toBeNull();
    expect(regras.abrir('fluxo', 'lixo', AGORA)).toBeNull();
    expect(regras.abrir('fluxo', undefined, AGORA)).toBeNull();
  });

  it('PKCE: o desafio é o SHA-256 do verificador em base64url', () => {
    const fluxo = regras.novoFluxo(null, AGORA);
    expect(regras.desafioPkce(fluxo.verificador)).toBe(createHash('sha256').update(fluxo.verificador).digest('base64url'));
    expect(fluxo.exp).toBe(AGORA + regras.VALIDADE_FLUXO_MS);
  });

  it('id_token válido devolve sub, e-mail em minúsculas e nome', () => {
    expect(regras.validarIdToken(idToken(claimsValidas('n1')), { clientId: CLIENTE, nonce: 'n1' })).toEqual({
      sub: 'google-sub-1', email: 'dona@gmail.com', nome: 'Ana Dona',
    });
  });

  it.each([
    ['emissor de outro site', { iss: 'https://outro.com' }],
    ['outro cliente', { aud: 'outro-cliente' }],
    ['vencido', { exp: Math.floor(Date.now() / 1000) - 1 }],
    ['nonce diferente', { nonce: 'outro' }],
    ['e-mail não confirmado no Google', { email_verified: false }],
    ['sem sub', { sub: '' }],
    ['vários públicos sem azp', { aud: [process.env.GOOGLE_CLIENT_ID, 'x'] }],
  ])('id_token recusado: %s', (_caso, extra) => {
    expect(regras.validarIdToken(idToken(claimsValidas('n1', extra)), { clientId: CLIENTE, nonce: 'n1' })).toBeNull();
  });

  it('id_token ilegível é recusado', () => {
    expect(regras.validarIdToken('a.b.c', { clientId: CLIENTE, nonce: 'n1' })).toBeNull();
    expect(regras.validarIdToken(undefined, { clientId: CLIENTE, nonce: 'n1' })).toBeNull();
  });
});

// ─── Fluxo pelas rotas ────────────────────────────────────────────────────────

const cookieDe = (res: { headers: Record<string, unknown> }, nome: string): string | null => {
  const lista = ([] as string[]).concat((res.headers['set-cookie'] as string[] | undefined) ?? []);
  const achado = lista.find((c) => c.startsWith(`${nome}=`) && !c.startsWith(`${nome}=;`));
  return achado ? achado.split(';')[0] : null;
};

/** Começa o login e devolve o cookie do fluxo e o state/nonce que foram para o Google. */
const iniciar = async (request: ReturnType<typeof criarApp>, query = '') => {
  const res = await request.get(`/api/v1/auth/google${query}`);
  const destino = new URL(res.headers.location as string);
  return {
    res,
    destino,
    cookie: cookieDe(res, 'g_fluxo') as string,
    state: destino.searchParams.get('state') as string,
    nonce: destino.searchParams.get('nonce') as string,
  };
};

const contaExistente = {
  id: 'u1', email: 'dona@gmail.com', role: 'tenant_admin', blocked: false, email_verified: true,
  business_id: 'b1', business_name: 'Studio X', plan: 'basico', subscription_status: 'trialing',
};

beforeEach(() => {
  vi.clearAllMocks();
  tokens.saveRefreshToken.mockResolvedValue(undefined);
  tokens.revokeUserRefreshTokens.mockResolvedValue(undefined);
  repo.vincularGoogleSub.mockResolvedValue(true);
  repo.findUserByEmailForSync.mockResolvedValue({ id: 'u1', business_id: 'b1' });
  repo.findPendingRegistrationForReconciliation.mockResolvedValue(null);
  repo.findBusinessById.mockResolvedValue({ id: 'b1', subscription_status: 'trialing' });
  repo.updateUserIdentitySync.mockResolvedValue({ id: 'u1' });
  repo.markEmailAsVerifiedWithSupabaseIdentity.mockResolvedValue({ id: 'u1' });
});

describe('GET /auth/google', () => {
  it('manda para o Google com PKCE S256, state, nonce e o cookie do fluxo', async () => {
    const { res, destino, cookie, state, nonce } = await iniciar(criarApp(), '?plano=profissional');

    expect(res.status).toBe(302);
    expect(destino.origin + destino.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(destino.searchParams.get('client_id')).toBe(CLIENTE);
    expect(destino.searchParams.get('redirect_uri')).toBe('https://api.site.test/api/v1/auth/google/callback');
    expect(destino.searchParams.get('scope')).toBe('openid email profile');
    expect(destino.searchParams.get('code_challenge_method')).toBe('S256');
    expect(state).toHaveLength(43);
    expect(nonce).toHaveLength(43);

    const fluxo = regras.abrir<{ state: string; verificador: string; plano: string; exp: number }>('fluxo', decodeURIComponent(cookie.split('=')[1]));
    expect(fluxo?.state).toBe(state);
    expect(fluxo?.plano).toBe('profissional');
    expect(destino.searchParams.get('code_challenge')).toBe(regras.desafioPkce(fluxo!.verificador));
    expect(String(res.headers['set-cookie'])).toMatch(/HttpOnly/);
    expect(String(res.headers['set-cookie'])).toMatch(/Path=\/api\/v1\/auth\/google/);
  });

  it('plano desconhecido não vai para o cookie', async () => {
    const { cookie } = await iniciar(criarApp(), '?plano=hacker');
    expect(regras.abrir<{ plano: unknown; exp: number }>('fluxo', decodeURIComponent(cookie.split('=')[1]))?.plano).toBeNull();
  });
});

describe('GET /auth/google/callback', () => {
  it('conta existente pelo e-mail: liga a conta Google, abre a sessão e volta ao site', async () => {
    const request = criarApp();
    const { cookie, state, nonce } = await iniciar(request);
    api.trocarCodigo.mockResolvedValue(idToken(claimsValidas(nonce)));
    repo.findUserByGoogleSub.mockResolvedValue(null);
    repo.findUserByEmailIncludingBlocked.mockResolvedValue(contaExistente);

    const res = await request.get(`/api/v1/auth/google/callback?code=abc&state=${state}`).set('Cookie', cookie);

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('https://site.test/auth/callback?google=entrou');
    expect(api.trocarCodigo).toHaveBeenCalledWith('abc', expect.any(String));
    expect(repo.vincularGoogleSub).toHaveBeenCalledWith('u1', 'google-sub-1');
    expect(cookieDe(res, 'refresh_token')).not.toBeNull();
    expect(cookieDe(res, 'access_token')).not.toBeNull();
    // Usuário que já existia mantém o provedor.
    expect(repo.updateUserIdentitySync).toHaveBeenCalledWith(null, expect.objectContaining({ authProvider: null }));
  });

  it('conta já ligada pelo sub entra mesmo se o e-mail do Google mudou', async () => {
    const request = criarApp();
    const { cookie, state, nonce } = await iniciar(request);
    api.trocarCodigo.mockResolvedValue(idToken(claimsValidas(nonce, { email: 'novo@gmail.com' })));
    repo.findUserByGoogleSub.mockResolvedValue({ id: 'u1', email: 'dona@gmail.com', blocked: false });
    repo.findUserByEmailIncludingBlocked.mockResolvedValue(contaExistente);

    const res = await request.get(`/api/v1/auth/google/callback?code=abc&state=${state}`).set('Cookie', cookie);

    expect(res.headers.location).toBe('https://site.test/auth/callback?google=entrou');
    expect(repo.vincularGoogleSub).not.toHaveBeenCalled();
    expect(repo.findUserByEmailIncludingBlocked).toHaveBeenCalledWith('dona@gmail.com');
  });

  it('sem conta: guarda a identidade num cookie assinado e manda completar o cadastro', async () => {
    const request = criarApp();
    const { cookie, state, nonce } = await iniciar(request, '?plano=basico');
    api.trocarCodigo.mockResolvedValue(idToken(claimsValidas(nonce)));
    repo.findUserByGoogleSub.mockResolvedValue(null);
    repo.findUserByEmailIncludingBlocked.mockResolvedValue(null);

    const res = await request.get(`/api/v1/auth/google/callback?code=abc&state=${state}`).set('Cookie', cookie);

    expect(res.headers.location).toBe('https://site.test/auth/callback?google=completar');
    expect(cookieDe(res, 'refresh_token')).toBeNull();
    const cadastro = cookieDe(res, 'g_cadastro') as string;
    const dados = await request.get('/api/v1/auth/google/cadastro').set('Cookie', cadastro);
    expect(dados.body.data).toEqual({ email: 'dona@gmail.com', nome: 'Ana Dona', plano: 'basico' });
  });

  it.each([
    ['state diferente', (s: string) => `code=abc&state=${s}x`, 'expirado'],
    ['sem código', (s: string) => `state=${s}`, 'expirado'],
    ['pessoa cancelou no Google', () => 'error=access_denied', 'cancelado'],
  ])('%s: volta com erro e não abre sessão', async (_caso, query, motivo) => {
    const request = criarApp();
    const { cookie, state } = await iniciar(request);
    const res = await request.get(`/api/v1/auth/google/callback?${query(state)}`).set('Cookie', cookie);
    expect(res.headers.location).toBe(`https://site.test/auth/callback?google=erro&motivo=${motivo}`);
    expect(api.trocarCodigo).not.toHaveBeenCalled();
    expect(cookieDe(res, 'refresh_token')).toBeNull();
  });

  it('sem o cookie do fluxo (outro navegador, CSRF): recusa', async () => {
    const request = criarApp();
    const { state } = await iniciar(request);
    const res = await request.get(`/api/v1/auth/google/callback?code=abc&state=${state}`);
    expect(res.headers.location).toBe('https://site.test/auth/callback?google=erro&motivo=expirado');
    expect(api.trocarCodigo).not.toHaveBeenCalled();
  });

  it('id_token com nonce de outro fluxo: recusa', async () => {
    const request = criarApp();
    const { cookie, state } = await iniciar(request);
    api.trocarCodigo.mockResolvedValue(idToken(claimsValidas('nonce-de-outro-fluxo')));
    const res = await request.get(`/api/v1/auth/google/callback?code=abc&state=${state}`).set('Cookie', cookie);
    expect(res.headers.location).toBe('https://site.test/auth/callback?google=erro&motivo=google');
    expect(repo.findUserByGoogleSub).not.toHaveBeenCalled();
  });

  it('conta bloqueada: volta com erro', async () => {
    const request = criarApp();
    const { cookie, state, nonce } = await iniciar(request);
    api.trocarCodigo.mockResolvedValue(idToken(claimsValidas(nonce)));
    repo.findUserByGoogleSub.mockResolvedValue({ id: 'u1', email: 'dona@gmail.com', blocked: true });
    const res = await request.get(`/api/v1/auth/google/callback?code=abc&state=${state}`).set('Cookie', cookie);
    expect(res.headers.location).toBe('https://site.test/auth/callback?google=erro&motivo=bloqueada');
    expect(cookieDe(res, 'refresh_token')).toBeNull();
  });

  it('conta do e-mail já ligada a outra conta Google: recusa', async () => {
    const request = criarApp();
    const { cookie, state, nonce } = await iniciar(request);
    api.trocarCodigo.mockResolvedValue(idToken(claimsValidas(nonce)));
    repo.findUserByGoogleSub.mockResolvedValue(null);
    repo.findUserByEmailIncludingBlocked.mockResolvedValue(contaExistente);
    repo.vincularGoogleSub.mockResolvedValue(false);
    const res = await request.get(`/api/v1/auth/google/callback?code=abc&state=${state}`).set('Cookie', cookie);
    expect(res.headers.location).toBe('https://site.test/auth/callback?google=erro&motivo=outra_conta');
    expect(cookieDe(res, 'refresh_token')).toBeNull();
  });

  it('o Google recusa a troca do código: volta com erro', async () => {
    const request = criarApp();
    const { cookie, state } = await iniciar(request);
    api.trocarCodigo.mockRejectedValue(new Error('invalid_grant'));
    const res = await request.get(`/api/v1/auth/google/callback?code=abc&state=${state}`).set('Cookie', cookie);
    expect(res.headers.location).toBe('https://site.test/auth/callback?google=erro&motivo=google');
  });
});

describe('POST /auth/google/completar', () => {
  const dadosNegocio = {
    businessName: 'Studio X', ownerName: 'Ana Dona', whatsapp: '11999999999', cpfCnpj: '52998224725', desiredPlan: 'basico',
  };
  const cookieCadastro = () =>
    `g_cadastro=${encodeURIComponent(regras.selar('cadastro', {
      sub: 'google-sub-1', email: 'dona@gmail.com', nome: 'Ana Dona', plano: null, exp: Date.now() + 60_000,
    }))}`;

  it('cria o cadastro com provedor google, sem senha, liga a conta Google e abre a sessão', async () => {
    const request = criarApp();
    repo.findUserByGoogleSub.mockResolvedValue(null);
    // Antes de criar não há conta; depois de criar, há.
    repo.findUserByEmailIncludingBlocked.mockResolvedValueOnce(null).mockResolvedValue(contaExistente);
    repo.findUserByEmailForSync.mockResolvedValue(null);
    repo.findAnyUserByEmail.mockResolvedValue(null);
    repo.findPendingRegistrationForReconciliation.mockResolvedValue({
      id: 'p1', email: 'dona@gmail.com', business_name: 'Studio X', owner_name: 'Ana Dona', whatsapp: '11999999999',
      desired_plan: 'basico', password_hash: 'supabase:sem-senha',
    });
    repo.findBusinessByEmailForUpdate.mockResolvedValue(null);
    repo.createBusiness.mockResolvedValue({ id: 'b1' });
    repo.upsertTenantAdminUser.mockResolvedValue({ id: 'u1', business_id: 'b1' });

    const res = await request.post('/api/v1/auth/google/completar').set('Cookie', cookieCadastro()).send(dadosNegocio);

    expect(res.status).toBe(200);
    expect(repo.upsertPendingRegistration).toHaveBeenCalledWith(null, expect.objectContaining({
      email: 'dona@gmail.com', authProvider: 'google', passwordHash: expect.stringMatching(/^supabase:/),
    }));
    expect(repo.upsertTenantAdminUser).toHaveBeenCalledWith(null, expect.objectContaining({ authProvider: 'google' }));
    expect(repo.vincularGoogleSub).toHaveBeenCalledWith('u1', 'google-sub-1');
    expect(typeof res.body.data.token).toBe('string');
    expect(String(res.headers['set-cookie'])).toMatch(/g_cadastro=;/);
  });

  it('sem o cookie da identidade (ou vencido): 401 e nada é criado', async () => {
    const res = await criarApp().post('/api/v1/auth/google/completar').send(dadosNegocio);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('GOOGLE_CADASTRO_EXPIRADO');
    expect(repo.upsertPendingRegistration).not.toHaveBeenCalled();
  });

  it('cookie forjado (assinado com outra chave) não passa', async () => {
    const forjado = `g_cadastro=${Buffer.from(JSON.stringify({ sub: 'x', email: 'vitima@x.com', exp: Date.now() + 60_000 })).toString('base64url')}.assinaturafalsa`;
    const res = await criarApp().post('/api/v1/auth/google/completar').set('Cookie', forjado).send(dadosNegocio);
    expect(res.status).toBe(401);
    expect(repo.upsertPendingRegistration).not.toHaveBeenCalled();
  });

  it('conta criada no meio do caminho: só entra, sem novo cadastro', async () => {
    repo.findUserByGoogleSub.mockResolvedValue({ id: 'u1', email: 'dona@gmail.com', blocked: false });
    repo.findUserByEmailIncludingBlocked.mockResolvedValue(contaExistente);
    const res = await criarApp().post('/api/v1/auth/google/completar').set('Cookie', cookieCadastro()).send(dadosNegocio);
    expect(res.status).toBe(200);
    expect(repo.upsertPendingRegistration).not.toHaveBeenCalled();
  });
});
