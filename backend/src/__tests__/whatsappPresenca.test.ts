import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { findMany, executeRaw, mockFetch } = vi.hoisted(() => ({ findMany: vi.fn(), executeRaw: vi.fn(), mockFetch: vi.fn() }));
vi.mock('../config/prisma.js', () => ({ prisma: { business: { findMany }, $executeRaw: executeRaw } }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const { agendarOffline, marcarConectadasOffline } = await import('../services/whatsapp/whatsappPresenca.js');
const { handleConnectionUpdate } = await import('../services/whatsapp/handlers/connectionUpdateHandler.js');

const chamadas = () => mockFetch.mock.calls.map(([url, init]) => ({ url, corpo: JSON.parse(init.body) }));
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

describe('marcarConectadasOffline', () => {
  it('uma instância com erro não impede as outras', async () => {
    findMany.mockResolvedValue([{ whatsappInstanceName: 'a' }, { whatsappInstanceName: 'b' }]);
    mockFetch.mockImplementationOnce(async () => new Response('{"message":"fora"}', { status: 500 }));
    await marcarConectadasOffline();
    expect(chamadas()).toEqual([offline('a'), offline('b')]);
  });

  it('banco fora do ar não lança', async () => {
    findMany.mockRejectedValue(new Error('fora'));
    await expect(marcarConectadasOffline()).resolves.toBeUndefined();
  });
});
