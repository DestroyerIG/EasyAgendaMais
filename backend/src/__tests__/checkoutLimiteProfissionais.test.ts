import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const subs = vi.hoisted(() => ({
  getBusinessBillingContext: vi.fn(),
  getSubscriptionStatus: vi.fn(),
  setDesiredPlan: vi.fn(),
  updateSubscriptionState: vi.fn(),
  mesclarMetadataCobranca: vi.fn(),
  upsertBillingPayment: vi.fn(),
  setAsaasCustomerId: vi.fn(),
}));
const asaas = vi.hoisted(() => ({
  criarCheckoutCartao: vi.fn(),
  createPixCharge: vi.fn(),
  criarCobrancaCartao: vi.fn(),
  getPaymentWithPixData: vi.fn(),
  getOrCreateAsaasCustomer: vi.fn(),
  atualizarAssinatura: vi.fn(),
  cancelSubscription: vi.fn(),
}));
const repoTroca = vi.hoisted(() => ({
  upgradePendente: vi.fn(),
  contarProfissionaisAtivas: vi.fn(),
  agendarPlano: vi.fn(),
  aplicarPlano: vi.fn(),
}));
const cupons = vi.hoisted(() => ({ validate: vi.fn(), validateAndApply: vi.fn(), reserve: vi.fn(), release: vi.fn() }));

vi.mock('../repositories/subscriptionRepository.js', () => ({ subscriptionRepository: subs }));
vi.mock('../integrations/asaas/service.js', () => ({ asaasService: asaas }));
vi.mock('../integrations/asaas/client.js', () => ({ asaasClient: { delete: vi.fn() } }));
vi.mock('../modules/billing/planChange.repository.js', () => ({ planChangeRepository: repoTroca }));
vi.mock('../services/couponService.js', () => ({ couponService: cupons }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({ estadoContaService: { invalidar: vi.fn() } }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../config/prisma.js', () => ({ prisma: { $queryRaw: vi.fn().mockResolvedValue([]) } }));

const { billingService } = await import('../services/billingService.js');

const ID = '11111111-1111-4111-8111-111111111111';
const negocio = (extra: Record<string, unknown> = {}) => ({
  id: ID, name: 'Studio Bela', plan: 'profissional', desired_plan: 'profissional', subscription_status: 'incomplete',
  provider: null, payment_method: null, provider_customer_id: 'cus_1', provider_subscription_id: null,
  created_at: new Date('2026-12-01T15:00:00Z'), current_period_start: null, current_period_end: null,
  metadata: {}, cpf_cnpj: '52998224725',
  ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  cupons.validate.mockImplementation(async (_c: string, base: number) => ({ finalAmount: base, discount: 0, coupon: null }));
  repoTroca.upgradePendente.mockResolvedValue(null);
  asaas.criarCheckoutCartao.mockResolvedValue({ checkoutId: 'chk-1', url: 'https://asaas/c/1' });
  subs.getBusinessBillingContext.mockResolvedValue(negocio());
});

afterEach(() => {
  vi.useRealTimers();
});

describe('checkout mensal respeita o limite de profissionais do plano', () => {
  it('Solo com 3 profissionais ativas é recusado antes de qualquer cobrança', async () => {
    repoTroca.contarProfissionaisAtivas.mockResolvedValue(3);
    await expect(billingService.createCheckoutSession(ID, 'basico', 'card')).rejects.toMatchObject({
      statusCode: 409,
      code: 'LIMITE_PROFISSIONAIS',
      message: 'O plano Solo permite 1 profissional. Desative 2 profissionais antes de mudar.',
    });
    expect(asaas.criarCheckoutCartao).not.toHaveBeenCalled();
    expect(asaas.createPixCharge).not.toHaveBeenCalled();
    expect(subs.setDesiredPlan).not.toHaveBeenCalled();
    expect(cupons.reserve).not.toHaveBeenCalled();
  });

  it('Solo com 1 profissional segue para o checkout', async () => {
    repoTroca.contarProfissionaisAtivas.mockResolvedValue(1);
    await billingService.createCheckoutSession(ID, 'basico', 'card');
    expect(asaas.criarCheckoutCartao).toHaveBeenCalled();
  });

  it('Equipe com 3 profissionais segue para o checkout', async () => {
    repoTroca.contarProfissionaisAtivas.mockResolvedValue(3);
    await billingService.createCheckoutSession(ID, 'profissional', 'card');
    expect(asaas.criarCheckoutCartao).toHaveBeenCalled();
  });
});
