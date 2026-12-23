import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Request, Response } from 'express';

// Avisos do Mercado Pago que são do clube: assinatura, cobrança da assinatura e o Pix de plano B.
const conexao = vi.hoisted(() => ({
  porContaExterna: vi.fn(), tokenAtivo: vi.fn(), acessoRevogado: vi.fn(), marcarReconectar: vi.fn(),
}));
vi.mock('../modules/recebimentos/conexao.service.js', () => ({ conexaoService: conexao }));
const gw = vi.hoisted(() => ({ referenciaDoRecurso: vi.fn(), buscarPorReferencia: vi.fn() }));
vi.mock('../modules/recebimentos/gateways/index.js', async (orig) => ({
  ...(await orig<typeof import('../modules/recebimentos/gateways/index.js')>()), gateways: { mercadopago: gw },
}));
const repo = vi.hoisted(() => ({ cobrancaDoNegocio: vi.fn() }));
vi.mock('../modules/recebimentos/recebimentos.repository.js', () => ({ recebimentosRepository: repo }));
const cartao = vi.hoisted(() => ({
  aoAvisoAssinatura: vi.fn(), aoAvisoCobrancaAssinatura: vi.fn(), conferirPixPlanoB: vi.fn(),
}));
vi.mock('../modules/clube/clubeCartao.service.js', () => ({ clubeCartaoService: cartao }));
vi.mock('../config/prisma.js', () => ({ prisma: {} }));

const { pagamentosService } = await import('../modules/recebimentos/pagamentos.service.js');
const { webhookMercadoPago } = await import('../modules/recebimentos/recebimentos.controller.js');

const CB = '33333333-3333-4333-8333-333333333333';
const SINAL = '11111111-1111-4111-8111-111111111111';
const ENVS = ['MERCADOPAGO_CLIENT_ID', 'MERCADOPAGO_CLIENT_SECRET', 'MERCADOPAGO_REDIRECT_URI', 'RECEBIMENTOS_TOKEN_KEY'];

beforeEach(() => {
  vi.clearAllMocks();
  for (const v of ENVS) process.env[v] = 'x';
  conexao.porContaExterna.mockResolvedValue({ businessId: 'b1' });
  conexao.tokenAtivo.mockResolvedValue({ gateway: 'mercadopago', accessToken: 'tok' });
  cartao.aoAvisoAssinatura.mockResolvedValue(undefined);
  cartao.aoAvisoCobrancaAssinatura.mockResolvedValue(undefined);
  cartao.conferirPixPlanoB.mockResolvedValue(undefined);
  repo.cobrancaDoNegocio.mockResolvedValue(null);
});

// Os espiões do controller substituem o processarAviso: saem depois de cada teste.
afterEach(() => vi.restoreAllMocks());

describe('webhookMercadoPago', () => {
  const chamar = (body: Record<string, unknown>) => {
    const res = { sendStatus: vi.fn() } as unknown as Response;
    webhookMercadoPago({ body, query: {} } as unknown as Request, res);
    return res;
  };

  it('aceita o aviso de assinatura com id alfanumérico', () => {
    const spy = vi.spyOn(pagamentosService, 'processarAviso').mockResolvedValue(undefined);
    const res = chamar({ type: 'subscription_preapproval', user_id: 999, data: { id: '2c9380847e9b451c' } });
    expect(res.sendStatus).toHaveBeenCalledWith(200);
    expect(spy).toHaveBeenCalledWith({ contaId: '999', tipo: 'subscription_preapproval', recursoId: '2c9380847e9b451c' });
  });

  it('aceita o aviso de cobrança da assinatura com id numérico', () => {
    const spy = vi.spyOn(pagamentosService, 'processarAviso').mockResolvedValue(undefined);
    chamar({ type: 'subscription_authorized_payment', user_id: 999, data: { id: 7001 } });
    expect(spy).toHaveBeenCalledWith({ contaId: '999', tipo: 'subscription_authorized_payment', recursoId: '7001' });
  });

  it('cobrança da assinatura com id fora do formato: ignorada', () => {
    const spy = vi.spyOn(pagamentosService, 'processarAviso').mockResolvedValue(undefined);
    chamar({ type: 'subscription_authorized_payment', user_id: 999, data: { id: 'abc' } });
    expect(spy).not.toHaveBeenCalled();
  });

  it('outros tipos continuam ignorados', () => {
    const spy = vi.spyOn(pagamentosService, 'processarAviso').mockResolvedValue(undefined);
    chamar({ type: 'subscription_preapproval_plan', user_id: 999, data: { id: 'x1' } });
    chamar({ type: 'merchant_order', user_id: 999, data: { id: '1' } });
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('processarAviso: clube', () => {
  it('assinatura vai para o clube', async () => {
    await pagamentosService.processarAviso({ contaId: '999', tipo: 'subscription_preapproval', recursoId: 'pre_1' });
    expect(cartao.aoAvisoAssinatura).toHaveBeenCalledWith('b1', 'pre_1');
    expect(gw.referenciaDoRecurso).not.toHaveBeenCalled();
  });

  it('cobrança da assinatura vai para o clube', async () => {
    await pagamentosService.processarAviso({ contaId: '999', tipo: 'subscription_authorized_payment', recursoId: '7001' });
    expect(cartao.aoAvisoCobrancaAssinatura).toHaveBeenCalledWith('b1', '7001');
  });

  it('pagamento do Pix de plano B vai para a conferência do clube', async () => {
    gw.referenciaDoRecurso.mockResolvedValue(`clube-pix:${CB}`);
    await pagamentosService.processarAviso({ contaId: '999', tipo: 'payment', recursoId: '555' });
    expect(cartao.conferirPixPlanoB).toHaveBeenCalledWith('b1', CB);
    expect(gw.buscarPorReferencia).not.toHaveBeenCalled();
  });

  it('referência de clube fora do formato: ignorada', async () => {
    gw.referenciaDoRecurso.mockResolvedValue('clube-pix:nao-e-uuid');
    await pagamentosService.processarAviso({ contaId: '999', tipo: 'order', recursoId: 'ORD1' });
    expect(cartao.conferirPixPlanoB).not.toHaveBeenCalled();
  });

  it('o sinal segue como antes', async () => {
    gw.referenciaDoRecurso.mockResolvedValue(SINAL);
    await pagamentosService.processarAviso({ contaId: '999', tipo: 'payment', recursoId: '555' });
    expect(repo.cobrancaDoNegocio).toHaveBeenCalledWith(SINAL, 'b1');
    expect(cartao.conferirPixPlanoB).not.toHaveBeenCalled();
  });

  it('erro no clube não escapa do aviso', async () => {
    cartao.aoAvisoAssinatura.mockRejectedValue(new Error('falhou'));
    await expect(pagamentosService.processarAviso({ contaId: '999', tipo: 'subscription_preapproval', recursoId: 'pre_1' }))
      .resolves.toBeUndefined();
  });
});
