import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const bff = vi.hoisted(() => ({
  requestBackendAuth: vi.fn(),
  setAuthCookies: vi.fn(),
  clearAuthCookies: vi.fn(),
  extractAuthTokens: vi.fn((p: { data?: { token?: string; refreshToken?: string } }) => ({
    accessToken: p?.data?.token ?? null,
    refreshToken: p?.data?.refreshToken ?? null,
  })),
  successResponse: vi.fn(),
  errorResponse: vi.fn(),
}));
vi.mock('@/lib/server/authBff', () => bff);

const { encaminharAuth } = await import('../authEncaminhar');
const { ipDoCliente, cabecalhosDoCliente } = await import('../clienteIp');
const rotaGoogle = await import('@/app/api/auth/google/route');
const rotaCallback = await import('@/app/api/auth/google/callback/route');
const rotaCompletar = await import('@/app/api/auth/google/completar/route');

const upstream = (status: number, payload: unknown) => ({ response: { ok: status < 400, status }, payload, networkError: false });
const pedidoJson = (corpo: unknown) => new NextRequest('http://site.test/api/auth/x', { method: 'POST', body: JSON.stringify(corpo) });
const pedidoGet = (url: string, cookies = '') =>
  new NextRequest(url, { headers: cookies ? { cookie: cookies } : {} });
const corpoEnviado = () => JSON.parse(bff.requestBackendAuth.mock.calls[0][1].body as string);

// Respostas de verdade (as rotas gravam cookies nelas), com o corpo à mão para conferir.
const resposta = (payload: unknown, status: number) => Object.assign(NextResponse.json(payload ?? {}, { status }), { payload });

beforeEach(() => {
  vi.clearAllMocks();
  bff.successResponse.mockImplementation((payload: unknown, status = 200) => resposta(payload, status));
  bff.errorResponse.mockImplementation((status: number, payload: unknown) => resposta(payload, status));
});

describe('encaminharAuth', () => {
  it('resposta com sessão grava os cookies no domínio do site', async () => {
    bff.requestBackendAuth.mockResolvedValue(upstream(200, { data: { token: 'a', refreshToken: 'r' } }));
    const req = pedidoJson({ codigo: 'x' });
    await encaminharAuth('confirmar-email', req, 'falhou');
    expect(bff.requestBackendAuth).toHaveBeenCalledWith('confirmar-email', expect.objectContaining({ method: 'POST', cliente: req }));
    expect(corpoEnviado()).toEqual({ codigo: 'x' });
    expect(bff.setAuthCookies).toHaveBeenCalledWith(expect.anything(), 'a', 'r');
  });

  it('resposta sem sessão só repassa', async () => {
    bff.requestBackendAuth.mockResolvedValue(upstream(200, { data: { message: 'ok' } }));
    const r = (await encaminharAuth('esqueci-senha', pedidoJson({ email: 'a@b.com' }), 'falhou')) as unknown as { payload: unknown };
    expect(bff.setAuthCookies).not.toHaveBeenCalled();
    expect(r.payload).toEqual({ data: { message: 'ok' } });
  });

  it('erro do backend volta com o status dele', async () => {
    bff.requestBackendAuth.mockResolvedValue(upstream(400, { error: { code: 'CODIGO_INVALIDO' } }));
    const r = (await encaminharAuth('redefinir-senha', pedidoJson({}), 'falhou')) as unknown as { status: number };
    expect(r.status).toBe(400);
    expect(bff.setAuthCookies).not.toHaveBeenCalled();
  });
});

describe('IP de quem usa o site', () => {
  afterEach(() => {
    delete process.env.BFF_SHARED_SECRET;
  });

  it('usa o x-real-ip do proxy, ou o último item do x-forwarded-for (o começo vem do navegador)', () => {
    expect(ipDoCliente(new Request('http://x', { headers: { 'x-real-ip': '200.1.1.1', 'x-forwarded-for': '6.6.6.6' } }))).toBe('200.1.1.1');
    expect(ipDoCliente(new Request('http://x', { headers: { 'x-forwarded-for': '6.6.6.6, 200.1.1.1' } }))).toBe('200.1.1.1');
    expect(ipDoCliente(new Request('http://x'))).toBeNull();
  });

  it('só manda o IP ao backend com o segredo compartilhado', () => {
    const req = new Request('http://x', { headers: { 'x-real-ip': '200.1.1.1' } });
    expect(cabecalhosDoCliente(req)).toEqual({});
    process.env.BFF_SHARED_SECRET = 's'.repeat(40);
    expect(cabecalhosDoCliente(req)).toEqual({ 'x-cliente-ip': '200.1.1.1', 'x-bff-segredo': 's'.repeat(40) });
  });
});

describe('GET /api/auth/google', () => {
  it('guarda o fluxo num cookie httpOnly e vai para o Google', async () => {
    bff.requestBackendAuth.mockResolvedValue(upstream(200, { data: { url: 'https://accounts.google.com/o/oauth2/v2/auth?x=1', fluxo: 'selo-do-fluxo' } }));
    const res = await rotaGoogle.GET(pedidoGet('http://site.test/api/auth/google?plano=premium'));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://accounts.google.com/o/oauth2/v2/auth?x=1');
    expect(corpoEnviado()).toEqual({ plano: 'premium' });
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^g_fluxo=selo-do-fluxo/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Path=\/api\/auth\/google/);
    expect(cookie).toMatch(/SameSite=lax/i);
  });

  it('URL que não é do Google: não redireciona para ela', async () => {
    bff.requestBackendAuth.mockResolvedValue(upstream(200, { data: { url: 'https://malicioso.test/', fluxo: 'x' } }));
    const res = await rotaGoogle.GET(pedidoGet('http://site.test/api/auth/google'));
    expect(res.headers.get('location')).toMatch(/\/auth\/callback\?google=erro&motivo=indisponivel$/);
  });
});

describe('GET /api/auth/google/callback', () => {
  const voltar = () => rotaCallback.GET(pedidoGet('http://site.test/api/auth/google/callback?state=s1&code=c1', 'g_fluxo=selo'));

  it('manda fluxo do cookie, state e code ao backend; com sessão grava os cookies', async () => {
    bff.requestBackendAuth.mockResolvedValue(upstream(200, { data: { resultado: 'entrou', token: 'a', refreshToken: 'r' } }));
    const res = await voltar();
    expect(corpoEnviado()).toEqual({ fluxo: 'selo', state: 's1', code: 'c1' });
    expect(res.headers.get('location')).toMatch(/\/auth\/callback\?google=entrou$/);
    expect(bff.setAuthCookies).toHaveBeenCalledWith(expect.anything(), 'a', 'r');
    // O fluxo só vale uma volta.
    expect(res.headers.get('set-cookie')).toMatch(/g_fluxo=;/);
  });

  it('sem conta: guarda a identidade selada e vai completar', async () => {
    bff.requestBackendAuth.mockResolvedValue(upstream(200, { data: { resultado: 'completar', cadastro: 'selo-cadastro' } }));
    const res = await voltar();
    expect(res.headers.get('location')).toMatch(/\/auth\/callback\?google=completar$/);
    expect(res.headers.get('set-cookie')).toMatch(/g_cadastro=selo-cadastro/);
    expect(bff.setAuthCookies).not.toHaveBeenCalled();
  });

  it('erro do backend vira o motivo na URL', async () => {
    bff.requestBackendAuth.mockResolvedValue(upstream(409, { error: { code: 'GOOGLE_OUTRA_CONTA' } }));
    const res = await voltar();
    expect(res.headers.get('location')).toMatch(/google=erro&motivo=outra_conta$/);
    expect(bff.setAuthCookies).not.toHaveBeenCalled();
  });
});

describe('POST /api/auth/google/completar', () => {
  it('sem o cookie da identidade: 401 sem chamar o backend', async () => {
    const r = (await rotaCompletar.POST(pedidoJson({ businessName: 'X' }))) as unknown as { status: number };
    expect(r.status).toBe(401);
    expect(bff.requestBackendAuth).not.toHaveBeenCalled();
  });

  it('a identidade vem do cookie, não do corpo', async () => {
    bff.requestBackendAuth.mockResolvedValue(upstream(200, { data: { token: 'a', refreshToken: 'r' } }));
    const req = new NextRequest('http://site.test/api/auth/google/completar', {
      method: 'POST',
      headers: { cookie: 'g_cadastro=do-cookie' },
      body: JSON.stringify({ businessName: 'X', cadastro: 'forjado' }),
    });
    await rotaCompletar.POST(req);
    expect(corpoEnviado()).toEqual({ businessName: 'X', cadastro: 'do-cookie' });
    expect(bff.setAuthCookies).toHaveBeenCalledWith(expect.anything(), 'a', 'r');
  });
});

describe('indicação no cadastro', () => {
  const pedido = (corpo: unknown, cookies: string) =>
    new NextRequest('http://site.test/api/auth/x', { method: 'POST', body: JSON.stringify(corpo), headers: { cookie: cookies } });
  beforeEach(() => bff.requestBackendAuth.mockResolvedValue(upstream(200, { data: { token: 'a', refreshToken: 'r' } })));

  it('cadastro por e-mail leva o link guardado', async () => {
    const rotaRegister = await import('@/app/api/auth/register/route');
    await rotaRegister.POST(pedido({ email: 'x@y.z' }, 'indicacao=ana'));
    expect(corpoEnviado()).toEqual({ email: 'x@y.z', codigoIndicacao: 'ana', origemIndicacao: 'link' });
  });
  it('cadastro pelo Google leva o código digitado', async () => {
    await rotaCompletar.POST(pedido({ businessName: 'S', codigoIndicacao: 'bia' }, 'g_cadastro=selo; indicacao=ana'));
    expect(corpoEnviado()).toEqual({ businessName: 'S', codigoIndicacao: 'bia', origemIndicacao: 'codigo', cadastro: 'selo' });
  });
});
