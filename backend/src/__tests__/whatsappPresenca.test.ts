import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { findMany, executeRaw, mockFetch } = vi.hoisted(() => ({ findMany: vi.fn(), executeRaw: vi.fn(), mockFetch: vi.fn() }));
vi.mock('../config/prisma.js', () => ({ prisma: { business: { findMany }, $executeRaw: executeRaw } }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const { agendarOffline, marcarConectadasOffline } = await import('../services/whatsapp/whatsappPresenca.js');
const { handleConnectionUpdate } = await import('../services/whatsapp/handlers/connectionUpdateHandler.js');

const chamadas = () => mockFetch.mock.calls.map(([url, init]) => ({ url, corpo: init?.body ? JSON.parse(init.body) : undefined }));
const offline = (nome: string) => ({ url: `https://evolution.test/instance/setPresence/${nome}`, corpo: { presence: 'unavailable' } });

beforeEach(() => {
  vi.useFakeTimers();
  findMany.mockReset();
  executeRaw.mockReset().mockResolvedValue(1);
  mockFetch.mockReset().mockImplementation(async () => new Response('{"presence":"unavailable"}', { status: 201 }));
  vi.stubGlobal('fetch', mockFetch);
  vi.stubEnv('EVOLUTION_API_URL', 'https://evolution.test');
  vi.stubEnv('EVOLUTION_API_KEY', 'chave');
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('agendarOffline', () => {
  it('junta envios seguidos em um aviso só por instância', async () => {
    agendarOffline('Loja');
    await vi.advanceTimersByTimeAsync(2_000);
    agendarOffline('loja');
    agendarOffline('outra');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(mockFetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(chamadas()).toEqual([offline('loja'), offline('outra')]);
  });

  it('sem instância não chama nada', async () => {
    agendarOffline(null);
    agendarOffline(' ');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe('connection-update', () => {
  it('ao conectar avisa que está offline', async () => {
    await handleConnectionUpdate({ instance: 'loja', data: { state: 'open' } });
    await vi.advanceTimersByTimeAsync(3_500);
    expect(chamadas()).toEqual([offline('loja')]);
  });

  it.each(['connecting', 'close'])('em %s não avisa', async (state) => {
    await handleConnectionUpdate({ instance: 'loja', data: { state } });
    await vi.advanceTimersByTimeAsync(3_500);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

const sqlDe = (c: unknown[]): string => ((c[0] as { strings?: string[] }).strings ?? []).join(' ');
const limpezas = () => executeRaw.mock.calls.filter((c) => sqlDe(c).includes('whatsapp_connected_at = NULL'));
const responder = (rotas: Record<string, Response | (() => Response)>) =>
  mockFetch.mockImplementation(async (url: string) => {
    const rota = Object.keys(rotas).find((r) => url.includes(r));
    const r = rota ? rotas[rota] : undefined;
    return (typeof r === 'function' ? r() : r?.clone()) ?? new Response('{"presence":"unavailable"}', { status: 201 });
  });
const json = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status });

describe('marcarConectadasOffline', () => {
  it('uma instância com erro não impede as outras', async () => {
    findMany.mockResolvedValue([{ whatsappInstanceName: 'a' }, { whatsappInstanceName: 'b' }]);
    responder({ 'setPresence/a': json(500, { message: 'fora' }), 'connectionState/a': json(500, {}) });
    await marcarConectadasOffline();
    expect(chamadas().filter((c) => c.url.includes('setPresence'))).toEqual([offline('a'), offline('b')]);
    expect(limpezas()).toHaveLength(0);
  });

  it.each([
    ['fechada', json(200, { instance: { instanceName: 'a', state: 'close' } })],
    ['apagada', json(404, { message: 'The "a" instance does not exist' })],
  ])('instância %s deixa de contar como conectada', async (_, estado) => {
    findMany.mockResolvedValue([{ whatsappInstanceName: 'a' }]);
    responder({ setPresence: json(400, { message: 'Connection Closed' }), connectionState: estado });
    await marcarConectadasOffline();
    expect(limpezas()).toHaveLength(1);
    expect((limpezas()[0]![0] as { values: unknown[] }).values).toContain('a');
  });

  it('reconectando continua como conectada', async () => {
    findMany.mockResolvedValue([{ whatsappInstanceName: 'a' }]);
    responder({ setPresence: json(400, {}), connectionState: json(200, { instance: { state: 'connecting' } }) });
    await marcarConectadasOffline();
    expect(limpezas()).toHaveLength(0);
  });

  it('aviso que deu certo não consulta o estado', async () => {
    findMany.mockResolvedValue([{ whatsappInstanceName: 'a' }]);
    await marcarConectadasOffline();
    expect(chamadas().map((c) => c.url)).toEqual([offline('a').url]);
  });

  it('banco fora do ar não lança', async () => {
    findMany.mockRejectedValue(new Error('fora'));
    await expect(marcarConectadasOffline()).resolves.toBeUndefined();
  });
});

describe('desconexão pedida pelo sistema', () => {
  it.each(['logoutInstance', 'deleteInstance'] as const)('%s limpa a marca de conectado', async (funcao) => {
    const servico = await import('../services/evolutionApiService.js');
    responder({});
    mockFetch.mockImplementation(async () => json(200, { status: 'SUCCESS' }));
    await servico[funcao]({ instanceName: 'Loja' });
    expect(limpezas()).toHaveLength(1);
    expect((limpezas()[0]![0] as { values: unknown[] }).values).toContain('loja');
  });

  it('instância que já não existe também limpa', async () => {
    const { deleteInstance } = await import('../services/evolutionApiService.js');
    mockFetch.mockImplementation(async () => json(404, { message: 'The "loja" instance does not exist' }));
    await expect(deleteInstance({ instanceName: 'loja' })).rejects.toBeTruthy();
    expect(limpezas()).toHaveLength(1);
  });

  it('falha do servidor não limpa', async () => {
    const { logoutInstance } = await import('../services/evolutionApiService.js');
    vi.stubEnv('EVOLUTION_API_RETRY_ATTEMPTS', '0');
    mockFetch.mockImplementation(async () => json(500, { message: 'erro' }));
    await expect(logoutInstance({ instanceName: 'loja' })).rejects.toBeTruthy();
    expect(limpezas()).toHaveLength(0);
  });

  it.each(['logoutInstance', 'deleteInstance'] as const)('%s do módulo novo limpa a marca', async (funcao) => {
    const { evolutionApi } = await import('../modules/whatsapp/evolution-api.service.js');
    mockFetch.mockImplementation(async () => json(200, { status: 'SUCCESS' }));
    await evolutionApi[funcao]('loja');
    expect(limpezas()).toHaveLength(1);
  });

  it('webhook close continua limpando', async () => {
    await handleConnectionUpdate({ instance: 'loja', data: { state: 'close' } });
    expect(limpezas()).toHaveLength(1);
  });
});
