import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

// Estorno ou contestação de um pagamento que não sustenta mais a conta: fica só no histórico. Antes,
// removia no Asaas a assinatura que estava valendo e cancelava a conta de quem está em dia.
const repo = vi.hoisted(() => ({
  hasProcessedBillingWebhookEvent: vi.fn(),
  getBusinessBillingContext: vi.fn(),
  findByProviderPaymentId: vi.fn(),
  findBillingPaymentByProviderPaymentId: vi.fn(),
  findByProviderSubscriptionId: vi.fn(),
  findByProviderCustomerId: vi.fn(),
  updateSubscriptionState: vi.fn(),
  upsertBillingPayment: vi.fn(),
  storeBillingWebhookEvent: vi.fn(),
  mesclarMetadataCobranca: vi.fn(),
  cobrancasAbertas: vi.fn(),
  cobrancasPagas: vi.fn(),
}));
const asaas = vi.hoisted(() => ({
  // Como no serviço: um mês a partir do pagamento.
  resolveBillingPeriodFromPayment: vi.fn((p: { confirmedDate?: string | null }) => {
    if (!p?.confirmedDate) return { periodStart: null, periodEnd: null };
    const ini = new Date(p.confirmedDate);
    const fim = new Date(ini);
    fim.setUTCMonth(fim.getUTCMonth() + 1);
    return { periodStart: ini, periodEnd: fim };
  }),
  buscarAssinatura: vi.fn(),
  cancelSubscription: vi.fn(),
  getPaymentWithPixData: vi.fn(),
}));

// Nenhuma cobrança destes testes é de contrato anual (anualConvivencia.test.ts cobre esse caso).
vi.mock('../modules/anual/anual.webhook.js', () => ({ contratoDoAviso: async () => null, tratarAvisoAnual: vi.fn() }));
vi.mock('../repositories/subscriptionRepository.js', () => ({ subscriptionRepository: repo }));
vi.mock('../integrations/asaas/service.js', () => ({ asaasService: asaas }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({ estadoContaService: { invalidar: vi.fn() } }));
vi.mock('../modules/billing/planChange.service.js', () => ({ planChangeService: { webhookUpgradePix: vi.fn() } }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../config/prisma.js', () => ({ prisma: { $queryRaw: vi.fn().mockResolvedValue([]), $executeRaw: vi.fn().mockResolvedValue(0) } }));

const { billingService } = await import('../services/billingService.js');

const ID = '11111111-1111-4111-8111-111111111111';
const usar = (extra: Record<string, unknown> = {}) => {
  const conta = {
    id: ID, name: 'Studio', email: 'a@b.c', plan: 'premium', subscription_status: 'active',
    subscription_cancel_at_period_end: false, payment_method: 'card', provider: 'asaas',
    provider_subscription_id: 'sub_B', provider_payment_id: 'pay_B', next_due_date: new Date('2026-11-03T00:00:00Z'),
    metadata: { cartao: { token: 'tok' } }, ...extra,
  };
  repo.getBusinessBillingContext.mockResolvedValue(conta);
  repo.findBillingPaymentByProviderPaymentId.mockResolvedValue({ business_id: ID, paid_at: new Date('2026-11-03T12:00:00Z') });
};
let seq = 0;
const estorno = (payment: Record<string, unknown>, status = 'REFUNDED') =>
  billingService.handleAsaasWebhook({
    id: `evt_${(seq += 1)}`, event: `PAYMENT_${status}`,
    payment: {
      customer: 'cus_1', billingType: 'CREDIT_CARD', externalReference: null, value: 49.9, dueDate: '2026-11-03',
      confirmedDate: '2026-11-03', status, ...payment,
    },
  });
const cartaoA = { id: 'pay_A', subscription: 'sub_A' };
const pix = { id: 'pix_1', subscription: null, billingType: 'PIX' };

const soHistorico = (id: string, metodo: string) => {
  expect(asaas.cancelSubscription).not.toHaveBeenCalled();
  expect(repo.updateSubscriptionState).not.toHaveBeenCalled();
  expect(repo.mesclarMetadataCobranca).not.toHaveBeenCalled();
  // Sem plano: o histórico mantém o da época, não o atual.
  expect(repo.upsertBillingPayment).toHaveBeenCalledWith(
    expect.objectContaining({ providerPaymentId: id, internalStatus: 'canceled', paymentMethod: metodo, plano: null }),
    null
  );
};
const cancelou = () =>
  expect(repo.updateSubscriptionState).toHaveBeenCalledWith(
    ID, expect.objectContaining({ subscriptionStatus: 'canceled', cancelAtPeriodEnd: true }), null
  );

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.ASAAS_WEBHOOK_TOKEN;
  repo.hasProcessedBillingWebhookEvent.mockResolvedValue(false);
  repo.findByProviderPaymentId.mockResolvedValue(null);
  repo.cobrancasAbertas.mockResolvedValue([]);
  repo.cobrancasPagas.mockResolvedValue([]);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-05T12:00:00-03:00'));
  asaas.buscarAssinatura.mockResolvedValue(null);
  usar();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('estorno de um pagamento antigo', () => {
  it.each(['REFUNDED', 'REFUND_REQUESTED', 'CHARGEBACK_REQUESTED', 'CHARGEBACK_DISPUTE'])(
    '%s da assinatura de cartão substituída: a atual continua valendo',
    async (status) => {
      await estorno(cartaoA, status);
      soHistorico('pay_A', 'card');
    }
  );

  it('a atual está atrasada: também não é removida', async () => {
    usar({ subscription_status: 'past_due' });
    await estorno(cartaoA);
    soHistorico('pay_A', 'card');
  });

  it('cartão antigo de quem hoje paga no Pix', async () => {
    // A conta guarda a última assinatura de cartão mesmo depois de passar para o Pix.
    usar({ payment_method: 'pix', provider_subscription_id: 'sub_A', provider_payment_id: 'pix_9' });
    await estorno(cartaoA);
    soHistorico('pay_A', 'card');
  });

  it('Pix antigo de quem hoje paga no cartão', async () => {
    await estorno(pix);
    soHistorico('pix_1', 'pix');
  });

  it('consultado pela tela de pagamento: mesma regra', async () => {
    asaas.getPaymentWithPixData.mockResolvedValue({
      payment: { ...cartaoA, billingType: 'CREDIT_CARD', status: 'REFUNDED', value: 49.9, dueDate: '2026-11-03' }, pixData: null,
    });
    await billingService.getPixPaymentStatus(ID, 'pay_A');
    soHistorico('pay_A', 'card');
  });
});

describe('estorno do que sustenta a conta continua cancelando', () => {
  it('assinatura de cartão atual', async () => {
    await estorno({ id: 'pay_B', subscription: 'sub_B' });
    cancelou();
  });

  it('reativou com o cartão salvo: a assinatura é outra, mas o período em uso é o estornado', async () => {
    usar({ provider_subscription_id: 'sub_C', provider_payment_id: 'pay_A' });
    await estorno(cartaoA);
    cancelou();
    expect(asaas.cancelSubscription).toHaveBeenCalledWith('sub_C');
  });

  it('Pix atual', async () => {
    usar({ payment_method: 'pix', provider_subscription_id: null, provider_payment_id: 'pix_1' });
    await estorno(pix);
    cancelou();
  });

  it('cartão estornado com um Pix só gerado, ainda não pago', async () => {
    usar({ payment_method: 'pix', subscription_status: 'pending', provider_subscription_id: 'sub_A', provider_payment_id: 'pix_9' });
    await estorno(cartaoA);
    cancelou();
  });
});

describe('dois Pix pagos por engano', () => {
  // pix_2, pago por último, é a cobrança em vigor; pix_1 foi pago um dia antes.
  const pago = (id: string, dia: string, extra: Record<string, unknown> = {}) => ({
    provider_payment_id: id, payment_method: 'pix', tipo: 'mensalidade', plano: 'basico',
    due_date: new Date(`${dia}T00:00:00Z`), paid_at: new Date(`${dia}T00:00:00Z`), ...extra,
  });
  const pix2 = { ...pix, id: 'pix_2' };
  beforeEach(() => {
    usar({ plan: 'basico', payment_method: 'pix', provider_subscription_id: null, provider_payment_id: 'pix_2' });
  });

  it('devolve o primeiro: o segundo sustenta a conta', async () => {
    repo.cobrancasPagas.mockResolvedValue([pago('pix_2', '2026-11-03')]);
    await estorno(pix);
    expect(repo.cobrancasPagas).toHaveBeenCalledWith(ID, 'pix_1');
    soHistorico('pix_1', 'pix');
  });

  it('devolve o segundo: a conta segue com o período do primeiro, sem mexer no status', async () => {
    repo.cobrancasPagas.mockResolvedValue([pago('pix_1', '2026-11-02')]);
    await estorno(pix2);
    expect(repo.updateSubscriptionState).toHaveBeenCalledTimes(1);
    expect(repo.updateSubscriptionState).toHaveBeenCalledWith(ID, {
      plan: 'basico', providerPaymentId: 'pix_1', nextDueDate: new Date('2026-11-02T00:00:00Z'),
      lastPaymentDate: new Date('2026-11-02T00:00:00Z'),
      currentPeriodStart: new Date('2026-11-02T00:00:00Z'), currentPeriodEnd: new Date('2026-12-02T00:00:00Z'), seMensal: true,
    });
    expect(repo.upsertBillingPayment).toHaveBeenCalledWith(
      expect.objectContaining({ providerPaymentId: 'pix_2', internalStatus: 'canceled' }), null
    );
  });

  it('planos diferentes: devolvido o Salão, vale o Solo que ficou pago', async () => {
    usar({ plan: 'premium', payment_method: 'pix', provider_subscription_id: null, provider_payment_id: 'pix_2' });
    repo.cobrancasPagas.mockResolvedValue([pago('pix_1', '2026-11-02')]);
    await estorno(pix2);
    expect(repo.updateSubscriptionState).toHaveBeenCalledWith(ID, expect.objectContaining({ plan: 'basico' }));
  });

  it('upgrade pago entre os dois: o plano novo continua', async () => {
    usar({ plan: 'profissional', payment_method: 'pix', provider_subscription_id: null, provider_payment_id: 'pix_2' });
    repo.cobrancasPagas.mockResolvedValue([
      pago('up_1', '2026-11-03', { tipo: 'upgrade', plano: 'profissional' }), pago('pix_1', '2026-11-02'),
    ]);
    await estorno(pix2);
    expect(repo.updateSubscriptionState).toHaveBeenCalledWith(
      ID, expect.objectContaining({ plan: 'profissional', providerPaymentId: 'pix_1' })
    );
  });

  it('devolve os dois: o segundo estorno cancela', async () => {
    await estorno(pix2);
    cancelou();
  });

  it('o outro Pix é de um mês que já acabou: cancela', async () => {
    repo.cobrancasPagas.mockResolvedValue([pago('pix_1', '2026-10-03')]);
    await estorno(pix2);
    cancelou();
  });

  it('só um upgrade pago não sustenta a mensalidade devolvida', async () => {
    repo.cobrancasPagas.mockResolvedValue([pago('up_1', '2026-11-03', { tipo: 'upgrade' })]);
    await estorno(pix2);
    cancelou();
  });
});
