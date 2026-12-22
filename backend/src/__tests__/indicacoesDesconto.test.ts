import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { Request, Response } from 'express';

// 30% na primeira mensalidade do indicado: checkout, webhook e prévia.
const repo = vi.hoisted(() => ({
  hasProcessedBillingWebhookEvent: vi.fn(),
  getBusinessBillingContext: vi.fn(),
  findByProviderPaymentId: vi.fn(),
  findBillingPaymentByProviderPaymentId: vi.fn(),
  findByProviderSubscriptionId: vi.fn(),
  findByCheckoutCartao: vi.fn(),
  findByProviderCustomerId: vi.fn(),
  updateSubscriptionState: vi.fn(),
  upsertBillingPayment: vi.fn(),
  storeBillingWebhookEvent: vi.fn(),
  mesclarMetadataCobranca: vi.fn(),
  ligarCartaoNoTeste: vi.fn(),
  setDesiredPlan: vi.fn(),
  setAsaasCustomerId: vi.fn(),
  cobrancasAbertas: vi.fn(),
  marcarCobrancasCanceladas: vi.fn(),
}));
const asaas = vi.hoisted(() => ({
  resolveBillingPeriodFromPayment: vi.fn(() => ({ periodStart: null, periodEnd: null })),
  buscarAssinatura: vi.fn(),
  atualizarCobranca: vi.fn(),
  cancelSubscription: vi.fn(),
  cancelarCobranca: vi.fn(),
  getPayment: vi.fn(),
  criarCheckoutCartao: vi.fn(),
}));
const cupons = vi.hoisted(() => ({ validate: vi.fn(), reserve: vi.fn(), release: vi.fn() }));
const ind = vi.hoisted(() => ({ descontoDoNegocio: vi.fn(), gastarDesconto: vi.fn(), devolverDesconto: vi.fn() }));

// Nenhuma cobrança destes testes é de contrato anual (anualConvivencia.test.ts cobre esse caso).
// O checkout confere as vagas do plano; aqui a dona tem 1 profissional ativa.
vi.mock('../modules/billing/planChange.repository.js', () => ({ planChangeRepository: { contarProfissionaisAtivas: async () => 1 } }));
vi.mock('../modules/anual/anual.webhook.js', () => ({ contratoDoAviso: async () => null, tratarAvisoAnual: vi.fn() }));
vi.mock('../repositories/subscriptionRepository.js', () => ({ subscriptionRepository: repo }));
vi.mock('../integrations/asaas/service.js', () => ({ asaasService: asaas }));
vi.mock('../services/couponService.js', () => ({ couponService: cupons }));
vi.mock('../modules/indicacoes/indicacoes.repository.js', () => ({ indicacoesRepository: ind }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({ estadoContaService: { invalidar: vi.fn() } }));
vi.mock('../modules/billing/planChange.service.js', () => ({ planChangeService: { webhookUpgradePix: vi.fn() } }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../config/prisma.js', () => ({ prisma: { $queryRaw: vi.fn().mockResolvedValue([]), $executeRaw: vi.fn().mockResolvedValue(0) } }));

const { billingService } = await import('../services/billingService.js');
const { billingProviderFactory } = await import('../services/billing/billingProviderFactory.js');
const { validateCoupon, descontoIndicacao } = await import('../modules/billing/billing.controller.js');

const ID = '11111111-1111-4111-8111-111111111111';
const negocio = (extra: Record<string, unknown> = {}) => ({
  id: ID, name: 'Studio', email: 'a@b.c', plan: 'profissional', desired_plan: 'basico',
  created_at: new Date('2026-11-01T15:00:00Z'), subscription_status: 'trialing',
  subscription_current_period_end: new Date('2026-11-08T15:00:00Z'),
  subscription_cancel_at_period_end: false, ja_pagou: false, metadata: {}, ...extra,
});
const usar = (n: Record<string, unknown>) => {
  repo.getBusinessBillingContext.mockResolvedValue(n);
  repo.findByProviderSubscriptionId.mockResolvedValue(n);
};
const criarPix = vi.fn();
const cupom = (desconto: number, base = 49.9) => ({
  discount: desconto, finalAmount: Number((base - desconto).toFixed(2)), coupon: { id: 'cup-1', code: 'DEZ', discount_type: 'fixed', discount_value: desconto },
});

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.ASAAS_WEBHOOK_TOKEN;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-03T12:00:00-03:00'));
  usar(negocio());
  ind.descontoDoNegocio.mockResolvedValue({ nome: 'Ana Souza', percentual: 30 });
  ind.gastarDesconto.mockResolvedValue(true);
  cupons.validate.mockImplementation(async (_c: string, base: number) => ({ discount: 0, finalAmount: base, coupon: null }));
  asaas.criarCheckoutCartao.mockResolvedValue({ checkoutId: 'chk-1', url: 'https://asaas.test/chk-1' });
  asaas.atualizarCobranca.mockResolvedValue({});
  asaas.cancelarCobranca.mockResolvedValue(undefined);
  repo.cobrancasAbertas.mockResolvedValue([]);
  repo.findBillingPaymentByProviderPaymentId.mockResolvedValue(null);
  criarPix.mockResolvedValue({ payment: { id: 'pay_1', status: 'PENDING', value: 34.93 }, pixData: null });
  const original = billingProviderFactory.getProvider('asaas');
  vi.spyOn(billingProviderFactory, 'getProvider').mockReturnValue({ ...original, createSubscription: criarPix } as never);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('checkout', () => {
  const valorPix = () => criarPix.mock.calls[0][0].amount;

  it('Pix do Básico sai por R$ 34,93 e informa quem indicou', async () => {
    const r = await billingService.createCheckoutSession(ID, 'basico', 'pix');
    expect(valorPix()).toBe(34.93);
    expect(r).toMatchObject({ discount: 14.97, coupon: null, indicacao: { nome: 'Ana', percentual: 30 } });
  });
  it('cupom menor perde e não é gasto', async () => {
    cupons.validate.mockResolvedValue(cupom(5));
    await billingService.createCheckoutSession(ID, 'basico', 'pix', 'DEZ');
    expect(valorPix()).toBe(34.93);
    expect(cupons.reserve).not.toHaveBeenCalled();
  });
  it('cupom maior vence, sem somar', async () => {
    cupons.validate.mockResolvedValue(cupom(20));
    const r = await billingService.createCheckoutSession(ID, 'basico', 'pix', 'DEZ');
    expect(valorPix()).toBe(29.9);
    expect(cupons.reserve).toHaveBeenCalledWith('cup-1');
    expect(r).toMatchObject({ indicacao: null });
  });
  it('Salão não tem desconto', async () => {
    usar(negocio({ metadata: { valorMensalCombinado: 450 } }));
    await billingService.createCheckoutSession(ID, 'premium', 'pix');
    expect(valorPix()).toBe(450);
  });
  it('quem já pagou não tem desconto', async () => {
    usar(negocio({ ja_pagou: true }));
    await billingService.createCheckoutSession(ID, 'basico', 'pix');
    expect(valorPix()).toBe(49.9);
  });
  it('pagou a 1ª no cartão fora do teste e ainda espera o desconto: continua valendo', async () => {
    usar(negocio({ ja_pagou: true, metadata: { descontoPrimeiraMensalidade: { valor: 14.97, indicacao: true } } }));
    await billingService.createCheckoutSession(ID, 'basico', 'pix');
    expect(valorPix()).toBe(34.93);
  });
  it('cartão: assinatura com valor cheio e desconto guardado', async () => {
    await billingService.createCheckoutSession(ID, 'basico', 'card');
    expect(asaas.criarCheckoutCartao.mock.calls[0][0].valor).toBe(49.9);
    expect(repo.mesclarMetadataCobranca).toHaveBeenCalledWith(ID, expect.objectContaining({
      descontoPrimeiraMensalidade: { valor: 14.97, indicacao: true },
    }));
  });
  it('desistiu do Solo e assinou o Salão: o desconto guardado sai', async () => {
    usar(negocio({ metadata: { valorMensalCombinado: 450, descontoPrimeiraMensalidade: { valor: 14.97, indicacao: true } } }));
    await billingService.createCheckoutSession(ID, 'premium', 'card');
    expect(repo.mesclarMetadataCobranca).toHaveBeenCalledWith(ID, expect.objectContaining({ descontoPrimeiraMensalidade: null }));
  });
  it('desconto de cupom já guardado não é mexido por um checkout sem desconto', async () => {
    usar(negocio({ metadata: { valorMensalCombinado: 450, descontoPrimeiraMensalidade: { valor: 10, cupom: 'DEZ' } } }));
    await billingService.createCheckoutSession(ID, 'premium', 'card');
    expect(repo.mesclarMetadataCobranca.mock.calls[0][1]).not.toHaveProperty('descontoPrimeiraMensalidade');
  });
  it('falha ao consultar a indicação não impede o pagamento', async () => {
    ind.descontoDoNegocio.mockRejectedValue(new Error('caiu'));
    await billingService.createCheckoutSession(ID, 'basico', 'pix');
    expect(valorPix()).toBe(49.9);
  });
});

describe('webhook', () => {
  const webhook = (event: string, payment: Record<string, unknown>) =>
    billingService.handleAsaasWebhook({ id: `evt_${event}`, event, payment });
  const cartao = { id: 'pay_1', customer: 'cus_1', subscription: 'sub_1', billingType: 'CREDIT_CARD', status: 'PENDING', value: 49.9, dueDate: '2026-11-15' };
  const comDesconto = { descontoPrimeiraMensalidade: { valor: 14.97, indicacao: true }, cartao: { token: 't' } };

  it('primeira cobrança do cartão no teste cai para R$ 34,93 e gasta o direito', async () => {
    usar(negocio({ provider_subscription_id: 'sub_1', payment_method: 'card', metadata: comDesconto }));
    await webhook('PAYMENT_CREATED', cartao);
    expect(ind.gastarDesconto).toHaveBeenCalledWith(ID);
    expect(asaas.atualizarCobranca).toHaveBeenCalledWith('pay_1', { value: 34.93 });
    expect(repo.mesclarMetadataCobranca).toHaveBeenCalledWith(ID, expect.objectContaining({ descontoPrimeiraMensalidade: null }));
  });
  it('direito já gasto (pagou um Pix com desconto): não baixa e limpa o aviso', async () => {
    ind.gastarDesconto.mockResolvedValue(false);
    usar(negocio({ provider_subscription_id: 'sub_1', payment_method: 'card', metadata: comDesconto }));
    await webhook('PAYMENT_CREATED', cartao);
    expect(asaas.atualizarCobranca).not.toHaveBeenCalled();
    expect(repo.mesclarMetadataCobranca).toHaveBeenCalledWith(ID, { descontoPrimeiraMensalidade: null });
  });
  it('Asaas recusa: devolve o direito e falha, para o webhook ser repetido', async () => {
    asaas.atualizarCobranca.mockRejectedValue(new Error('asaas fora'));
    usar(negocio({ provider_subscription_id: 'sub_1', payment_method: 'card', metadata: comDesconto }));
    await expect(webhook('PAYMENT_CREATED', cartao)).rejects.toThrow('asaas fora');
    expect(ind.devolverDesconto).toHaveBeenCalledWith(ID);
    expect(repo.storeBillingWebhookEvent).not.toHaveBeenCalled();
  });
  it('desconto de cupom no cartão continua como antes, sem gastar a indicação', async () => {
    usar(negocio({ provider_subscription_id: 'sub_1', payment_method: 'card', metadata: { ...comDesconto, descontoPrimeiraMensalidade: { valor: 10, cupom: 'DEZ' } } }));
    await webhook('PAYMENT_CREATED', cartao);
    expect(ind.gastarDesconto).not.toHaveBeenCalled();
    expect(asaas.atualizarCobranca).toHaveBeenCalledWith('pay_1', { value: 39.9 });
  });
  it('Pix pago gasta o direito; pendente não', async () => {
    const pix = { id: 'pay_2', customer: 'cus_1', billingType: 'PIX', value: 34.93, dueDate: '2026-11-03', externalReference: `business:${ID}:plan:basico` };
    await webhook('PAYMENT_CREATED', { ...pix, status: 'PENDING' });
    expect(ind.gastarDesconto).not.toHaveBeenCalled();
    await webhook('PAYMENT_RECEIVED', { ...pix, status: 'RECEIVED', confirmedDate: '2026-11-03' });
    expect(ind.gastarDesconto).toHaveBeenCalledWith(ID);
  });
});

describe('um desconto só, com mais de uma cobrança aberta', () => {
  const webhook = (event: string, payment: Record<string, unknown>) =>
    billingService.handleAsaasWebhook({ id: `evt_${event}`, event, payment });
  const cartao = { id: 'pay_1', customer: 'cus_1', subscription: 'sub_1', billingType: 'CREDIT_CARD', status: 'PENDING', value: 49.9, dueDate: '2026-11-15' };
  const pix = { id: 'pix_1', customer: 'cus_1', billingType: 'PIX', status: 'RECEIVED', value: 34.93, dueDate: '2026-11-03', confirmedDate: '2026-11-03', externalReference: `business:${ID}:plan:basico` };
  const aberta = (id: string, extra: Record<string, unknown> = {}) => ({ provider_payment_id: id, payment_method: 'pix', tipo: 'mensalidade', provider_subscription_id: null, ...extra });
  const noCartao = () => usar(negocio({
    provider_subscription_id: 'sub_1', payment_method: 'card',
    metadata: { descontoPrimeiraMensalidade: { valor: 14.97, indicacao: true }, cartao: { token: 't' } },
  }));
  const ordem = (f: { mock: { invocationCallOrder: number[] } }) => f.mock.invocationCallOrder[0];

  it('cartão usa o desconto: cancela antes o Pix aberto, e só ele', async () => {
    noCartao();
    repo.cobrancasAbertas.mockResolvedValue([
      aberta('pix_1'), aberta('pay_1', { payment_method: 'card' }), aberta('up_1', { tipo: 'upgrade' }),
    ]);
    await webhook('PAYMENT_CREATED', cartao);
    expect(asaas.cancelarCobranca.mock.calls).toEqual([['pix_1']]);
    expect(repo.marcarCobrancasCanceladas).toHaveBeenCalledWith(['pix_1']);
    expect(asaas.atualizarCobranca).toHaveBeenCalledWith('pay_1', { value: 34.93 });
    expect(ordem(asaas.cancelarCobranca)).toBeLessThan(ordem(asaas.atualizarCobranca));
  });

  it('o Pix já tinha sido pago e o aviso ainda não chegou: o cartão fica com o valor cheio', async () => {
    noCartao();
    repo.cobrancasAbertas.mockResolvedValue([aberta('pix_1')]);
    asaas.cancelarCobranca.mockRejectedValue(new Error('cobrança recebida não pode ser removida'));
    asaas.getPayment.mockResolvedValue({ id: 'pix_1', status: 'RECEIVED' });
    await webhook('PAYMENT_CREATED', cartao);
    expect(asaas.atualizarCobranca).not.toHaveBeenCalled();
    expect(ind.devolverDesconto).not.toHaveBeenCalled();
    expect(repo.marcarCobrancasCanceladas).not.toHaveBeenCalled();
    expect(repo.mesclarMetadataCobranca).toHaveBeenCalledWith(ID, { descontoPrimeiraMensalidade: null });
  });

  it('não deu para cancelar o Pix: devolve o direito e falha, para o webhook ser repetido', async () => {
    noCartao();
    repo.cobrancasAbertas.mockResolvedValue([aberta('pix_1')]);
    asaas.cancelarCobranca.mockRejectedValue(new Error('asaas fora'));
    asaas.getPayment.mockResolvedValue({ id: 'pix_1', status: 'PENDING' });
    await expect(webhook('PAYMENT_CREATED', cartao)).rejects.toThrow('asaas fora');
    expect(ind.devolverDesconto).toHaveBeenCalledWith(ID);
    expect(asaas.atualizarCobranca).not.toHaveBeenCalled();
  });

  it('Pix que o Asaas não tem mais (404) conta como cancelado', async () => {
    noCartao();
    repo.cobrancasAbertas.mockResolvedValue([aberta('pix_1')]);
    asaas.cancelarCobranca.mockRejectedValue(Object.assign(new Error('não existe'), { statusCode: 404 }));
    await webhook('PAYMENT_CREATED', cartao);
    expect(repo.marcarCobrancasCanceladas).toHaveBeenCalledWith(['pix_1']);
    expect(asaas.atualizarCobranca).toHaveBeenCalled();
  });

  it('Pix já apagado no Asaas não trava o desconto do cartão', async () => {
    noCartao();
    repo.cobrancasAbertas.mockResolvedValue([aberta('pix_1')]);
    asaas.cancelarCobranca.mockRejectedValue(new Error('cobrança já removida'));
    asaas.getPayment.mockResolvedValue({ id: 'pix_1', status: 'PENDING', deleted: true });
    await webhook('PAYMENT_CREATED', cartao);
    expect(repo.marcarCobrancasCanceladas).toHaveBeenCalledWith(['pix_1']);
    expect(asaas.atualizarCobranca).toHaveBeenCalledWith('pay_1', { value: 34.93 });
  });

  it('dois Pix com desconto: pagar um cancela o outro', async () => {
    repo.cobrancasAbertas.mockResolvedValue([aberta('pix_1'), aberta('pix_2')]);
    await webhook('PAYMENT_RECEIVED', pix);
    expect(asaas.cancelarCobranca.mock.calls).toEqual([['pix_2']]);
  });

  it('Pix pago sem desconto a gastar não mexe nas outras cobranças', async () => {
    ind.gastarDesconto.mockResolvedValue(false);
    repo.cobrancasAbertas.mockResolvedValue([aberta('pix_2')]);
    await webhook('PAYMENT_RECEIVED', pix);
    expect(asaas.cancelarCobranca).not.toHaveBeenCalled();
  });

  it('falha ao cancelar o outro Pix não derruba o pagamento que entrou', async () => {
    repo.cobrancasAbertas.mockResolvedValue([aberta('pix_2')]);
    asaas.cancelarCobranca.mockRejectedValue(new Error('asaas fora'));
    asaas.getPayment.mockRejectedValue(new Error('asaas fora'));
    await expect(webhook('PAYMENT_RECEIVED', pix)).resolves.toMatchObject({ processed: true });
  });

  it('aviso de Pix apagado não muda a conta de quem está no cartão nem de quem pagou outro Pix', async () => {
    const apagado = { ...pix, status: 'PENDING', confirmedDate: undefined, deleted: true };
    noCartao();
    repo.getBusinessBillingContext.mockResolvedValue(negocio({ payment_method: 'card' }));
    await webhook('PAYMENT_DELETED', apagado);
    repo.getBusinessBillingContext.mockResolvedValue(negocio({ payment_method: 'pix', provider_payment_id: 'pix_2' }));
    await webhook('PAYMENT_DELETED', apagado);
    expect(repo.updateSubscriptionState).not.toHaveBeenCalled();
    expect(repo.marcarCobrancasCanceladas).toHaveBeenCalledTimes(2);
  });

  it('tela do Pix aberta numa cobrança apagada: mostra cancelada, sem mexer na conta', async () => {
    vi.spyOn(billingProviderFactory, 'getProvider').mockReturnValue({
      getPaymentStatus: vi.fn().mockResolvedValue({ payment: { ...pix, status: 'PENDING', deleted: true }, pixData: null }),
      mapExternalStatusToInternalStatus: () => 'pending',
    } as never);
    expect(await billingService.getPixPaymentStatus(ID, 'pix_1')).toMatchObject({ status: 'canceled', qrCode: null });
    expect(repo.updateSubscriptionState).not.toHaveBeenCalled();
    expect(repo.upsertBillingPayment).not.toHaveBeenCalled();
  });
});

describe('prévia', () => {
  const chamar = async (fn: typeof validateCoupon, body: unknown = {}) => {
    const json = vi.fn();
    const next = vi.fn();
    const res = { json, status: vi.fn().mockReturnThis() } as unknown as Response;
    await fn({ body, user: { businessId: ID } } as unknown as Request, res, next);
    expect(next).not.toHaveBeenCalled();
    return json.mock.calls[0][0];
  };

  it('cupom menor: mostra o desconto da indicação', async () => {
    cupons.validate.mockResolvedValue(cupom(5));
    expect(await chamar(validateCoupon, { code: 'DEZ', plan: 'basico' })).toMatchObject({ discount: 14.97, finalAmount: 34.93, indicacaoMaior: true });
  });
  it('cupom maior: mostra o do cupom', async () => {
    cupons.validate.mockResolvedValue(cupom(20));
    expect(await chamar(validateCoupon, { code: 'DEZ', plan: 'basico' })).toMatchObject({ discount: 20, indicacaoMaior: false });
  });
  it('informa o desconto, no teste e fora dele', async () => {
    const base = { nome: 'Ana', percentual: 30, planos: ['basico', 'profissional'] };
    expect((await chamar(descontoIndicacao)).data).toEqual(base);
    usar(negocio({ subscription_status: 'incomplete' }));
    expect((await chamar(descontoIndicacao)).data).toEqual(base);
  });
  it('sem direito devolve nulo', async () => {
    ind.descontoDoNegocio.mockResolvedValue(null);
    expect((await chamar(descontoIndicacao)).data).toBeNull();
  });
});
