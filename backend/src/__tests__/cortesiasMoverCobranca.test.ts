import { vi, describe, it, expect, beforeEach } from 'vitest';

const repo = vi.hoisted(() => ({
  getBusinessBillingContext: vi.fn(), cobrancasAbertas: vi.fn(), getSubscriptionStatus: vi.fn(),
  marcarCobrancasCanceladas: vi.fn(), updateSubscriptionState: vi.fn(), upsertBillingPayment: vi.fn(),
  hasProcessedBillingWebhookEvent: vi.fn(), storeBillingWebhookEvent: vi.fn(), findBillingPaymentByProviderPaymentId: vi.fn(),
  mesclarMetadataCobranca: vi.fn(),
}));
const asaas = vi.hoisted(() => ({
  atualizarCobranca: vi.fn(), atualizarAssinatura: vi.fn(), cancelarCobranca: vi.fn(), cancelSubscription: vi.fn(), buscarAssinatura: vi.fn(),
  resolveBillingPeriodFromPayment: vi.fn(() => ({ periodStart: null, periodEnd: null })),
}));

// Nenhuma cobrança destes testes é de contrato anual (anualConvivencia.test.ts cobre esse caso).
vi.mock('../modules/anual/anual.webhook.js', () => ({ contratoDoAviso: async () => null, tratarAvisoAnual: vi.fn() }));
vi.mock('../repositories/subscriptionRepository.js', () => ({ subscriptionRepository: repo }));
vi.mock('../integrations/asaas/service.js', () => ({ asaasService: asaas }));
vi.mock('../services/couponService.js', () => ({ couponService: {} }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({ estadoContaService: { invalidar: vi.fn() } }));
vi.mock('../modules/billing/planChange.service.js', () => ({ planChangeService: {} }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../config/prisma.js', () => ({ prisma: { $queryRaw: vi.fn().mockResolvedValue([]), $executeRaw: vi.fn() } }));

const { billingService } = await import('../services/billingService.js');

const ID = '11111111-1111-4111-8111-111111111111';
const ctx = (extra: Record<string, unknown> = {}) => ({
  id: ID, provider: 'asaas', payment_method: 'card', provider_subscription_id: 'sub_1', plan: 'basico',
  subscription_status: 'active', subscription_cancel_at_period_end: false, metadata: {}, ...extra,
});
// Como o checkout grava de verdade: Pix é cobrança avulsa, sem assinatura.
const pix = { provider_payment_id: 'pay_pix', payment_method: 'pix', tipo: 'mensalidade', provider_subscription_id: null };
const upgrade = { provider_payment_id: 'pay_up', payment_method: 'card', tipo: 'upgrade', provider_subscription_id: null };
const mensal = (id: string) => ({ provider_payment_id: id, payment_method: 'card', tipo: 'mensalidade', provider_subscription_id: 'sub_1' });

beforeEach(() => {
  vi.stubEnv('ASAAS_WEBHOOK_TOKEN', '');
  vi.clearAllMocks();
  repo.getBusinessBillingContext.mockResolvedValue(ctx());
  repo.cobrancasAbertas.mockResolvedValue([]);
});

describe('moverCobrancaRecorrente', () => {
  it('move a mensalidade do cartão, nunca o upgrade em aberto', async () => {
    repo.cobrancasAbertas.mockResolvedValue([upgrade, mensal('pay_1')]);
    expect(await billingService.moverCobrancaRecorrente(ID, new Date('2027-04-10T15:00:00Z'))).toBe(true);
    expect(asaas.atualizarCobranca.mock.calls).toEqual([['pay_1', { dueDate: '2027-04-10' }]]);
    expect(asaas.atualizarAssinatura).toHaveBeenCalledWith('sub_1', { nextDueDate: '2027-05-10', updatePendingPayments: false });
  });

  it('duas mensalidades já geradas: uma por mês, sem cobrar durante a cortesia', async () => {
    repo.cobrancasAbertas.mockResolvedValue([mensal('pay_1'), mensal('pay_2')]);
    await billingService.moverCobrancaRecorrente(ID, new Date('2027-04-10T15:00:00Z'));
    expect(asaas.atualizarCobranca.mock.calls).toEqual([['pay_1', { dueDate: '2027-04-10' }], ['pay_2', { dueDate: '2027-05-10' }]]);
    expect(asaas.atualizarAssinatura).toHaveBeenCalledWith('sub_1', { nextDueDate: '2027-06-10', updatePendingPayments: false });
  });

  it('sem cobrança gerada: a próxima cai na nova data', async () => {
    expect(await billingService.moverCobrancaRecorrente(ID, new Date('2027-04-10T15:00:00Z'))).toBe(true);
    expect(asaas.atualizarCobranca).not.toHaveBeenCalled();
    expect(asaas.atualizarAssinatura).toHaveBeenCalledWith('sub_1', { nextDueDate: '2027-04-10', updatePendingPayments: false });
  });

  it('sem assinatura de cartão valendo não mexe no Asaas', async () => {
    for (const extra of [
      { provider_subscription_id: null, payment_method: 'pix' },
      { subscription_cancel_at_period_end: true },
      { subscription_status: 'canceled' },
      { provider: 'coupon' },
    ]) {
      repo.getBusinessBillingContext.mockResolvedValue(ctx(extra));
      expect(await billingService.moverCobrancaRecorrente(ID, new Date())).toBe(false);
    }
    expect(asaas.atualizarAssinatura).not.toHaveBeenCalled();
  });
});

describe('cancelarCobrancasAvulsas', () => {
  it('cancela o Pix e o upgrade em aberto e deixa a mensalidade do cartão', async () => {
    repo.cobrancasAbertas.mockResolvedValue([pix, upgrade, mensal('pay_1')]);
    expect(await billingService.cancelarCobrancasAvulsas(ID)).toEqual(['pay_pix', 'pay_up']);
    expect(asaas.cancelarCobranca.mock.calls).toEqual([['pay_pix'], ['pay_up']]);
  });

  it('cobrança que o Asaas não tem mais (404) conta como cancelada; outro erro sobe', async () => {
    repo.cobrancasAbertas.mockResolvedValue([pix]);
    asaas.cancelarCobranca.mockRejectedValueOnce(Object.assign(new Error('x'), { statusCode: 404 }));
    expect(await billingService.cancelarCobrancasAvulsas(ID)).toEqual(['pay_pix']);
    asaas.cancelarCobranca.mockRejectedValueOnce(Object.assign(new Error('Asaas fora'), { statusCode: 502 }));
    await expect(billingService.cancelarCobrancasAvulsas(ID)).rejects.toThrow('Asaas fora');
  });
});

describe('webhook do Asaas durante a cortesia', () => {
  const emCortesia = (extra: Record<string, unknown> = {}) => ctx({
    plan: 'premium', subscription_status: 'active', cortesia_id: 'c1',
    cortesia_plano_anterior: 'profissional', cortesia_status_anterior: 'trialing', ...extra,
  });

  it('1ª cobrança do teste com cartão paga: grava o plano escolhido no checkout, não o da cortesia', async () => {
    repo.getBusinessBillingContext.mockResolvedValue(emCortesia({ metadata: { cartao: { token: 't' }, checkoutCartao: { id: 'chk', plano: 'basico' } } }));
    await billingService.handleAsaasWebhook({
      event: 'PAYMENT_CONFIRMED',
      payment: { id: 'pay_1', status: 'CONFIRMED', billingType: 'CREDIT_CARD', subscription: 'sub_1', externalReference: `business:${ID}`, dueDate: '2027-04-10', value: 49.9 },
    });
    expect(repo.updateSubscriptionState).toHaveBeenCalledWith(ID, expect.objectContaining({ plan: 'basico', subscriptionStatus: 'active' }), null);
  });

  it('Pix apagado na concessão: só marca a cobrança, não mexe na conta', async () => {
    repo.getBusinessBillingContext.mockResolvedValue(emCortesia({ payment_method: 'pix', provider_subscription_id: null }));
    await billingService.handleAsaasWebhook({
      event: 'PAYMENT_DELETED',
      payment: { id: 'pay_pix', status: 'PENDING', billingType: 'PIX', deleted: true, externalReference: `business:${ID}` },
    });
    expect(repo.marcarCobrancasCanceladas).toHaveBeenCalledWith(['pay_pix']);
    expect(repo.updateSubscriptionState).not.toHaveBeenCalled();
  });
});

describe('assinatura cancelada pelo admin durante a cortesia', () => {
  it('guarda o status que a conta teria sem a cortesia, com o cancelamento marcado', async () => {
    repo.getBusinessBillingContext.mockResolvedValue(ctx({
      cortesia_id: 'c1', cortesia_plano_anterior: 'basico', cortesia_status_anterior: 'trialing',
      subscription_current_period_end: new Date(Date.now() + 864e5),
    }));
    await billingService.cancelSubscription(ID);
    expect(asaas.cancelSubscription).toHaveBeenCalledWith('sub_1');
    expect(repo.updateSubscriptionState).toHaveBeenCalledWith(ID, expect.objectContaining({ subscriptionStatus: 'trialing', cancelAtPeriodEnd: true }));
  });
});

describe('GET /billing/status em cortesia', () => {
  const status = (fim: Date | null) => ({
    plan: 'profissional', subscription_status: 'active', provider: 'asaas', metadata: {},
    cortesia_id: 'c1', cortesia_plano: 'profissional', cortesia_fim: fim,
  });

  it('traz o plano e o fim da cortesia', async () => {
    const fim = new Date(Date.now() + 864e5 * 30);
    repo.getSubscriptionStatus.mockResolvedValue(status(fim));
    expect((await billingService.getStatus(ID)).cortesia).toEqual({ plano: 'profissional', fim: fim.toISOString(), gratuidade: null });
    repo.getSubscriptionStatus.mockResolvedValue({ ...status(fim), cortesia_gratuidade: 'automatica' });
    expect((await billingService.getStatus(ID)).cortesia).toEqual({ plano: 'profissional', fim: null, gratuidade: 'automatica' });
    repo.getSubscriptionStatus.mockResolvedValue(status(null));
    expect((await billingService.getStatus(ID)).cortesia).toEqual({ plano: 'profissional', fim: null, gratuidade: null });
  });

  it('já terminou (antes da rotina das 3h10) ou sem cortesia: null', async () => {
    repo.getSubscriptionStatus.mockResolvedValue(status(new Date(Date.now() - 60_000)));
    expect((await billingService.getStatus(ID)).cortesia).toBeNull();
    repo.getSubscriptionStatus.mockResolvedValue({ plan: 'basico', subscription_status: 'active', provider: 'asaas', metadata: {} });
    expect((await billingService.getStatus(ID)).cortesia).toBeNull();
  });
});
