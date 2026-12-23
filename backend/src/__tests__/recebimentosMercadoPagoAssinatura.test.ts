import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GatewayRecusou, GatewayTokenInvalido } from '../modules/recebimentos/gateways/tipos.js';
import { gateways } from '../modules/recebimentos/gateways/index.js';

// Assinaturas (preapproval), estorno e cancelamento do Pix do clube no Mercado Pago do salão.
const mp = gateways.mercadopago;
const TOKEN = 'APP_USR-segredo-do-token';

const resposta = (status: number, corpo: unknown = {}) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => corpo }) as unknown as Response;

let fetchMock: ReturnType<typeof vi.fn>;
const chamada = (i = 0) => {
  const [url, init] = fetchMock.mock.calls[i] as [string, RequestInit];
  return { url: String(url), init, corpo: typeof init.body === 'string' ? JSON.parse(init.body) : null };
};

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('criarAssinatura', () => {
  const nova = { referencia: 'clube:c1', valor: 89.9, descricao: 'Clube Barba', pagadorEmail: 'ana@x.com', voltaUrl: 'https://www.x.com/agendar/s/clube/o1?cartao=voltou' };

  it('cria a preapproval mensal pendente e devolve o link', async () => {
    fetchMock.mockResolvedValue(resposta(201, { id: 'pre_1', init_point: 'https://mp/checkout/pre_1' }));
    const r = await mp.criarAssinatura(TOKEN, nova);
    const { url, init, corpo } = chamada();
    expect(url).toBe('https://api.mercadopago.com/preapproval');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(corpo).toEqual({
      reason: 'Clube Barba', external_reference: 'clube:c1', payer_email: 'ana@x.com',
      back_url: nova.voltaUrl, status: 'pending',
      auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: 89.9, currency_id: 'BRL' },
    });
    expect(r).toEqual({ idExterno: 'pre_1', checkoutUrl: 'https://mp/checkout/pre_1' });
  });

  it('com início, manda o start_date', async () => {
    fetchMock.mockResolvedValue(resposta(201, { id: 'pre_2', init_point: 'https://mp/x' }));
    const inicio = new Date('2027-02-10T12:00:00.000Z');
    await mp.criarAssinatura(TOKEN, { ...nova, inicio });
    expect(chamada().corpo.auto_recurring.start_date).toBe('2027-02-10T12:00:00.000Z');
  });

  it('sem init_point: recusa', async () => {
    fetchMock.mockResolvedValue(resposta(201, { id: 'pre_3' }));
    await expect(mp.criarAssinatura(TOKEN, nova)).rejects.toBeInstanceOf(GatewayRecusou);
  });

  it('401: token inválido', async () => {
    fetchMock.mockResolvedValue(resposta(401, {}));
    await expect(mp.criarAssinatura(TOKEN, nova)).rejects.toBeInstanceOf(GatewayTokenInvalido);
  });
});

describe('consultarAssinatura e cancelarAssinatura', () => {
  it('traduz status e referência', async () => {
    fetchMock.mockResolvedValue(resposta(200, { id: 'pre_1', status: 'authorized', external_reference: 'clube:c1' }));
    expect(await mp.consultarAssinatura(TOKEN, 'pre_1')).toEqual({ id: 'pre_1', status: 'authorized', referencia: 'clube:c1' });
    expect(chamada().url).toBe('https://api.mercadopago.com/preapproval/pre_1');
  });

  it('404: null', async () => {
    fetchMock.mockResolvedValue(resposta(404, {}));
    expect(await mp.consultarAssinatura(TOKEN, 'pre_x')).toBeNull();
  });

  it('cancela com PUT status cancelled', async () => {
    fetchMock.mockResolvedValue(resposta(200, { id: 'pre_1', status: 'cancelled' }));
    await mp.cancelarAssinatura(TOKEN, 'pre_1');
    const { url, init, corpo } = chamada();
    expect(url).toBe('https://api.mercadopago.com/preapproval/pre_1');
    expect(init.method).toBe('PUT');
    expect(corpo).toEqual({ status: 'cancelled' });
  });

  it('já cancelada (400): conta como sucesso', async () => {
    fetchMock.mockResolvedValue(resposta(400, { message: 'You can not modify a cancelled preapproval.' }));
    await expect(mp.cancelarAssinatura(TOKEN, 'pre_1')).resolves.toBeUndefined();
  });

  it('outro 400: recusa', async () => {
    fetchMock.mockResolvedValue(resposta(400, { message: 'outra coisa' }));
    await expect(mp.cancelarAssinatura(TOKEN, 'pre_1')).rejects.toBeInstanceOf(GatewayRecusou);
  });
});

describe('cobranças da assinatura', () => {
  const aprovada = {
    id: 7001, preapproval_id: 'pre_1', status: 'processed',
    payment: { id: 9001, status: 'approved', status_detail: 'accredited' }, transaction_amount: 89.9,
  };
  const recusada = {
    id: 7002, preapproval_id: 'pre_1', status: 'recycling', rejection_code: 'cc_rejected_insufficient_amount',
    payment: { id: 9002, status: 'rejected', status_detail: 'cc_rejected_other_reason' }, transaction_amount: 89.9,
  };

  it('consulta uma cobrança aprovada', async () => {
    fetchMock.mockResolvedValue(resposta(200, aprovada));
    const c = await mp.consultarCobrancaAssinatura(TOKEN, '7001');
    expect(chamada().url).toBe('https://api.mercadopago.com/authorized_payments/7001');
    expect(c).toEqual({
      id: '7001', assinaturaId: 'pre_1', status: 'processed', motivoRecusa: null,
      pagamento: { id: '9001', status: 'approved', valor: 89.9, referencia: null, formaPaga: 'credito' },
    });
  });

  it('recusada: motivo vem do rejection_code', async () => {
    fetchMock.mockResolvedValue(resposta(200, recusada));
    const c = await mp.consultarCobrancaAssinatura(TOKEN, '7002');
    expect(c?.motivoRecusa).toBe('cc_rejected_insufficient_amount');
    expect(c?.pagamento?.status).toBe('rejected');
  });

  it('sem rejection_code: motivo vem do status_detail', async () => {
    fetchMock.mockResolvedValue(resposta(200, { ...recusada, rejection_code: undefined }));
    expect((await mp.consultarCobrancaAssinatura(TOKEN, '7002'))?.motivoRecusa).toBe('cc_rejected_other_reason');
  });

  it('404: null', async () => {
    fetchMock.mockResolvedValue(resposta(404, {}));
    expect(await mp.consultarCobrancaAssinatura(TOKEN, '1')).toBeNull();
  });

  it('lista as cobranças da assinatura', async () => {
    fetchMock.mockResolvedValue(resposta(200, { results: [aprovada, recusada] }));
    const lista = await mp.listarCobrancasAssinatura(TOKEN, 'pre_1');
    expect(chamada().url).toBe('https://api.mercadopago.com/authorized_payments/search?preapproval_id=pre_1');
    expect(lista.map((c) => c.id)).toEqual(['7001', '7002']);
  });
});

describe('estornar e cancelarPixOnline', () => {
  it('estorna com chave de idempotência', async () => {
    fetchMock.mockResolvedValue(resposta(201, { id: 1 }));
    await mp.estornar(TOKEN, '9001');
    const { url, init } = chamada();
    expect(url).toBe('https://api.mercadopago.com/v1/payments/9001/refunds');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['X-Idempotency-Key']).toBe('estorno-9001');
  });

  it('cancela a ordem do Pix', async () => {
    fetchMock.mockResolvedValue(resposta(200, { id: 'ORD1', status: 'canceled' }));
    await mp.cancelarPixOnline(TOKEN, 'ORD1');
    const { url, init } = chamada();
    expect(url).toBe('https://api.mercadopago.com/v1/orders/ORD1/cancel');
    expect(init.method).toBe('POST');
  });

  it('ordem já paga ou encerrada (4xx): conta como sucesso', async () => {
    fetchMock.mockResolvedValue(resposta(409, { errors: [{ code: 'cannot_cancel_order' }] }));
    await expect(mp.cancelarPixOnline(TOKEN, 'ORD1')).resolves.toBeUndefined();
  });

  it('401 no cancelamento do Pix: token inválido', async () => {
    fetchMock.mockResolvedValue(resposta(401, {}));
    await expect(mp.cancelarPixOnline(TOKEN, 'ORD1')).rejects.toBeInstanceOf(GatewayTokenInvalido);
  });
});
