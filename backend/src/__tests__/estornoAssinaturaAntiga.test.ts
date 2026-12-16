import { vi, describe, it, expect, beforeEach } from 'vitest';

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
}));
const asaas = vi.hoisted(() => ({
  resolveBillingPeriodFromPayment: vi.fn(() => ({ periodStart: null, periodEnd: null })),
  buscarAssinatura: vi.fn(),
  cancelSubscription: vi.fn(),
  getPaymentWithPixData: vi.fn(),
}));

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
  asaas.buscarAssinatura.mockResolvedValue(null);
  usar();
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
