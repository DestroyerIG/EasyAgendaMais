import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const bff = vi.hoisted(() => ({ requestBackendAuth: vi.fn() }));
vi.mock('@/lib/server/authBff', () => bff);

const { GET, POST } = await import('@/app/api/indicacao/route');
const { comIndicacao } = await import('../indicacaoBff');

const ativos: Record<string, string> = { ana: 'Ana', bia: 'Bia' };
const pedido = (url = '', cookie = '', corpo?: unknown) =>
  new NextRequest(`http://site.test/api/indicacao${url}`, {
    method: corpo === undefined ? 'GET' : 'POST',
    headers: cookie ? { cookie: `indicacao=${cookie}` } : {},
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
const gravado = (r: Response & { cookies: { get(n: string): { value: string; maxAge?: number; httpOnly?: boolean; sameSite?: unknown } | undefined } }) =>
  r.cookies.get('indicacao');

beforeEach(() => {
  vi.clearAllMocks();
  bff.requestBackendAuth.mockImplementation(async (path: string) => {
    const apelido = path.split('/')[1];
    return { response: { ok: true, status: 200 }, payload: { data: ativos[apelido] ? { apelido, nome: ativos[apelido] } : null } };
  });
});

describe('POST /api/indicacao', () => {
  it('apelido de embaixador ativo grava o cookie por 60 dias', async () => {
    const r = await POST(pedido('', '', { apelido: 'Ana' }));
    expect(await r.json()).toEqual({ indicacao: { apelido: 'ana', nome: 'Ana' } });
    expect(gravado(r)).toMatchObject({ value: 'ana', maxAge: 60 * 24 * 60 * 60, httpOnly: true, sameSite: 'lax' });
  });
  it('apelido desconhecido ou malformado não grava cookie', async () => {
    for (const apelido of ['ninguem', '../admin', '', 5]) {
      const r = await POST(pedido('', '', { apelido }));
      expect(await r.json()).toEqual({ indicacao: null });
      expect(gravado(r)).toBeUndefined();
    }
  });
  it('o primeiro clique vence: cookie de embaixador ativo não é trocado nem renovado', async () => {
    const r = await POST(pedido('', 'bia', { apelido: 'ana' }));
    expect(await r.json()).toEqual({ indicacao: { apelido: 'bia', nome: 'Bia' } });
    expect(gravado(r)).toBeUndefined();
  });
  it('cookie de embaixador inativo é trocado pelo link novo', async () => {
    const r = await POST(pedido('', 'saiu', { apelido: 'ana' }));
    expect(gravado(r)?.value).toBe('ana');
  });
  it('backend fora do ar mantém o cookie que já existe', async () => {
    bff.requestBackendAuth.mockResolvedValue({ payload: null, networkError: new Error('fora') });
    const r = await POST(pedido('', 'bia', { apelido: 'ana' }));
    expect(r.status).toBe(502);
    expect(gravado(r)).toBeUndefined();
  });
});

describe('GET /api/indicacao', () => {
  it('sem código, lê a do cookie', async () => {
    expect(await (await GET(pedido('', 'ana'))).json()).toEqual({ indicacao: { apelido: 'ana', nome: 'Ana' } });
    expect(await (await GET(pedido())).json()).toEqual({ indicacao: null });
  });
  it('com código, confere o código', async () => {
    expect(await (await GET(pedido('?codigo=Bia', 'ana'))).json()).toEqual({ indicacao: { apelido: 'bia', nome: 'Bia' } });
    expect(await (await GET(pedido('?codigo=xyz', 'ana'))).json()).toEqual({ indicacao: null });
  });
  it('falha ou limite de consultas não viram "código desconhecido"', async () => {
    bff.requestBackendAuth.mockResolvedValue({ response: { ok: false, status: 429 }, payload: null });
    expect((await GET(pedido('?codigo=ana'))).status).toBe(502);
  });
});

describe('comIndicacao', () => {
  const com = (cookie: string, corpo: Record<string, unknown>) => comIndicacao(pedido('', cookie), corpo);
  it('campo ausente usa o cookie, com origem link', () => {
    expect(com('ana', { email: 'x' })).toEqual({ email: 'x', codigoIndicacao: 'ana', origemIndicacao: 'link' });
  });
  it('campo igual ao cookie é link; outro é código', () => {
    expect(com('ana', { codigoIndicacao: ' Ana ' })).toEqual({ codigoIndicacao: 'ana', origemIndicacao: 'link' });
    expect(com('ana', { codigoIndicacao: 'bia' })).toEqual({ codigoIndicacao: 'bia', origemIndicacao: 'codigo' });
  });
  it('campo vazio é sem indicação, mesmo com cookie', () => {
    expect(com('ana', { email: 'x', codigoIndicacao: '  ' })).toEqual({ email: 'x' });
  });
  it('aceita o link inteiro colado no campo', () => {
    expect(com('', { codigoIndicacao: 'https://site.test/?ref=ana&x=1' })).toEqual({ codigoIndicacao: 'ana', origemIndicacao: 'codigo' });
  });
  it('a origem nunca vem do navegador', () => {
    expect(com('', { email: 'x', origemIndicacao: 'link' })).toEqual({ email: 'x' });
  });
});
