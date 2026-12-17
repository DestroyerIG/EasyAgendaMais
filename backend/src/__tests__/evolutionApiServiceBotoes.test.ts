import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const resposta = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status });
const mockFetch = vi.fn();

const carregar = async () => {
  vi.resetModules();
  return import('../services/evolutionApiService.js');
};

beforeEach(() => {
  mockFetch.mockReset();
  vi.stubGlobal('fetch', mockFetch);
  vi.stubEnv('EVOLUTION_API_URL', 'https://evolution.test');
  vi.stubEnv('EVOLUTION_API_KEY', 'chave');
  vi.stubEnv('EVOLUTION_API_RETRY_ATTEMPTS', '2');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('evolutionSuportaBotoes', () => {
  it.each([['2.3.7', false], ['2.3.8', false], ['2.4.0', true], ['2.4.0-rc2', true], ['2.10.1', true], ['3.0.0', true], [undefined, false]])(
    'versão %s → %s', async (version, esperado) => {
      mockFetch.mockResolvedValue(resposta(200, { version }));
      const { evolutionSuportaBotoes } = await carregar();
      expect(await evolutionSuportaBotoes()).toBe(esperado);
    });

  it('guarda a resposta e não pergunta a cada mensagem', async () => {
    mockFetch.mockResolvedValue(resposta(200, { version: '2.4.0' }));
    const { evolutionSuportaBotoes } = await carregar();
    await evolutionSuportaBotoes();
    await evolutionSuportaBotoes();
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('servidor fora do ar: false', async () => {
    mockFetch.mockRejectedValue(new Error('fora'));
    const { evolutionSuportaBotoes } = await carregar();
    expect(await evolutionSuportaBotoes()).toBe(false);
  });
});

describe('sendInteractiveMessage', () => {
  const envio = { phone: '5583999999999', rota: 'sendList' as const, corpo: { title: 'T' }, instanceName: 'loja' };

  it('manda para a rota certa com o número', async () => {
    mockFetch.mockResolvedValue(resposta(201, { key: { id: 'M1' } }));
    const { sendInteractiveMessage } = await carregar();
    const r = await sendInteractiveMessage(envio);
    expect(r.payload).toEqual({ key: { id: 'M1' } });
    expect(mockFetch.mock.calls[0]![0]).toBe('https://evolution.test/message/sendList/loja');
    expect(JSON.parse(mockFetch.mock.calls[0]![1].body)).toEqual({ number: '5583999999999', title: 'T' });
  });

  it('não repete o envio quando falha', async () => {
    mockFetch.mockResolvedValue(resposta(500, { message: 'erro' }));
    const { sendInteractiveMessage } = await carregar();
    await expect(sendInteractiveMessage(envio)).rejects.toMatchObject({ status: 500 });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
