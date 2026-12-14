import { vi, describe, it, expect, beforeEach } from 'vitest';

const repo = vi.hoisted(() => ({ getBusinessBillingContext: vi.fn(), cobrancaPendente: vi.fn(), getSubscriptionStatus: vi.fn() }));
const asaas = vi.hoisted(() => ({ atualizarCobranca: vi.fn(), atualizarAssinatura: vi.fn() }));

vi.mock('../repositories/subscriptionRepository.js', () => ({ subscriptionRepository: repo }));
vi.mock('../integrations/asaas/service.js', () => ({ asaasService: asaas }));
vi.mock('../services/couponService.js', () => ({ couponService: {} }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({ estadoContaService: { invalidar: vi.fn() } }));
vi.mock('../modules/billing/planChange.service.js', () => ({ planChangeService: {} }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../config/prisma.js', () => ({ prisma: { $queryRaw: vi.fn().mockResolvedValue([]), $executeRaw: vi.fn() } }));

const { billingService } = await import('../services/billingService.js');

const ctx = (extra: Record<string, unknown> = {}) => ({
  business_id: 'b1', provider: 'asaas', payment_method: 'pix', provider_subscription_id: 'sub_1',
  subscription_status: 'active', subscription_cancel_at_period_end: false, ...extra,
});

describe('moverCobrancaRecorrente', () => {
  beforeEach(() => vi.clearAllMocks());

  it('Pix com cobrança pendente: move a cobrança e a próxima vai um mês depois', async () => {
    repo.getBusinessBillingContext.mockResolvedValue(ctx());
    repo.cobrancaPendente.mockResolvedValue('pay_1');
    expect(await billingService.moverCobrancaRecorrente('b1', new Date('2027-04-10T15:00:00Z'))).toBe(true);
    expect(asaas.atualizarCobranca).toHaveBeenCalledWith('pay_1', { dueDate: '2027-04-10' });
    expect(asaas.atualizarAssinatura).toHaveBeenCalledWith('sub_1', { nextDueDate: '2027-05-10', updatePendingPayments: false });
  });

  it('cartão sem cobrança pendente: a próxima cobrança cai na nova data', async () => {
    repo.getBusinessBillingContext.mockResolvedValue(ctx({ payment_method: 'card' }));
    repo.cobrancaPendente.mockResolvedValue(null);
    expect(await billingService.moverCobrancaRecorrente('b1', new Date('2027-04-10T15:00:00Z'))).toBe(true);
    expect(asaas.atualizarCobranca).not.toHaveBeenCalled();
    expect(asaas.atualizarAssinatura).toHaveBeenCalledWith('sub_1', { nextDueDate: '2027-04-10', updatePendingPayments: false });
  });

  it('sem assinatura, cancelada ou com cancelamento agendado não mexe no Asaas', async () => {
    for (const extra of [
      { provider_subscription_id: null },
      { subscription_cancel_at_period_end: true },
      { subscription_status: 'canceled' },
      { provider: 'stripe' },
    ]) {
      repo.getBusinessBillingContext.mockResolvedValue(ctx(extra));
      expect(await billingService.moverCobrancaRecorrente('b1', new Date())).toBe(false);
    }
    expect(asaas.atualizarAssinatura).not.toHaveBeenCalled();
  });
});

describe('GET /billing/status em cortesia', () => {
  it('traz o plano e o fim da cortesia', async () => {
    repo.getSubscriptionStatus.mockResolvedValue({
      plan: 'profissional', subscription_status: 'active', provider: 'asaas', metadata: {},
      cortesia_id: 'c1', cortesia_plano: 'profissional', cortesia_fim: new Date('2027-04-10T12:00:00Z'),
    });
    const s = await billingService.getStatus('b1');
    expect(s.cortesia).toEqual({ plano: 'profissional', fim: '2027-04-10T12:00:00.000Z' });
  });

  it('sem cortesia vem null', async () => {
    repo.getSubscriptionStatus.mockResolvedValue({ plan: 'basico', subscription_status: 'active', provider: 'asaas', metadata: {} });
    expect((await billingService.getStatus('b1')).cortesia).toBeNull();
  });
});
