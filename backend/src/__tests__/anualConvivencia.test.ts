import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const subs = vi.hoisted(() => ({
  hasProcessedBillingWebhookEvent: vi.fn(), storeBillingWebhookEvent: vi.fn(), getBusinessBillingContext: vi.fn(),
  getSubscriptionStatus: vi.fn(), findByProviderPaymentId: vi.fn(), findByProviderSubscriptionId: vi.fn(),
  findByProviderCustomerId: vi.fn(), findByCheckoutCartao: vi.fn(), findBillingPaymentByProviderPaymentId: vi.fn(),
  updateSubscriptionState: vi.fn(), upsertBillingPayment: vi.fn(), marcarCobrancasCanceladas: vi.fn(),
  mesclarMetadataCobranca: vi.fn(), setDesiredPlan: vi.fn(), cobrancasAbertas: vi.fn(),
}));
const asaas = vi.hoisted(() => ({
  resolveBillingPeriodFromPayment: vi.fn(() => ({ periodStart: new Date('2027-03-10T12:00:00Z'), periodEnd: new Date('2027-04-10T12:00:00Z') })),
  buscarAssinatura: vi.fn(), cancelSubscription: vi.fn(), criarCheckoutCartao: vi.fn(), getPaymentWithPixData: vi.fn(), getPayment: vi.fn(),
}));
const webhook = vi.hoisted(() => ({ contratoDoAviso: vi.fn(), tratarAvisoAnual: vi.fn(), removerAssinaturaNoAnual: vi.fn() }));
const anual = vi.hoisted(() => ({ vigenteDoNegocio: vi.fn(), alertar: vi.fn() }));

vi.mock('../repositories/subscriptionRepository.js', () => ({ subscriptionRepository: subs }));
vi.mock('../integrations/asaas/service.js', () => ({ asaasService: asaas }));
vi.mock('../modules/anual/anual.webhook.js', () => webhook);
vi.mock('../modules/anual/anual.repository.js', () => ({ anualRepository: anual }));
vi.mock('../modules/indicacoes/indicacoes.service.js', () => ({ indicacoesService: { descontoPagoNoPix: vi.fn(async () => false) } }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({ estadoContaService: { invalidar: vi.fn() } }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../config/prisma.js', () => ({ prisma: { $queryRaw: vi.fn(async () => []), $executeRaw: vi.fn(async () => 0) } }));

const { billingService } = await import('../services/billingService.js');
const { planChangeService } = await import('../modules/billing/planChange.service.js');

const ID = '11111111-1111-4111-8111-111111111111';
const AGORA = new Date('2027-03-10T15:00:00.000Z');
const FIM = new Date('2028-01-10T15:00:00.000Z');
const headers = { 'asaas-access-token': 'segredo' };
const negocio = (extra: Record<string, unknown> = {}) => ({
  id: ID, name: 'Studio', plan: 'profissional', desired_plan: 'profissional', ciclo: 'anual', subscription_status: 'active',
  provider: 'asaas', payment_method: 'card', provider_customer_id: 'cus_1', provider_subscription_id: null,
  provider_payment_id: 'pay_anual', current_period_end: FIM, subscription_current_period_end: FIM, metadata: {}, created_at: AGORA,
  ...extra,
});
const mensalidade = (extra: Record<string, unknown> = {}) => ({
  id: 'pay_mensal', status: 'CONFIRMED', value: 99.9, billingType: 'CREDIT_CARD', customer: 'cus_1', subscription: 'sub_velha',
  confirmedDate: '2027-03-10', dueDate: '2027-03-10', externalReference: `business:${ID}:plan:profissional`, ...extra,
});
const receber = (event: string, payment: Record<string, unknown>) =>
  billingService.handleAsaasWebhook({ id: `evt_${event}`, event, payment } as never, headers);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AGORA);
  vi.stubEnv('ASAAS_WEBHOOK_TOKEN', 'segredo');
  subs.hasProcessedBillingWebhookEvent.mockResolvedValue(false);
  subs.getBusinessBillingContext.mockResolvedValue(negocio());
  subs.findBillingPaymentByProviderPaymentId.mockResolvedValue(null);
  webhook.contratoDoAviso.mockResolvedValue(null);
  anual.vigenteDoNegocio.mockResolvedValue({ id: 'c1', plano: 'profissional', fim: FIM, alerta: null });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('avisos do Asaas', () => {
  it('aviso de contrato anual não passa pelo fluxo mensal', async () => {
    webhook.contratoDoAviso.mockResolvedValue({ id: 'c1', businessId: ID });
    await receber('PAYMENT_CONFIRMED', mensalidade({ externalReference: null, checkoutSession: 'chk' }));
    expect(webhook.tratarAvisoAnual).toHaveBeenCalledTimes(1);
    expect(subs.updateSubscriptionState).not.toHaveBeenCalled();
    expect(subs.upsertBillingPayment).not.toHaveBeenCalled();
    expect(subs.storeBillingWebhookEvent).toHaveBeenCalledWith(expect.objectContaining({ businessId: ID, status: 'processed' }), null);
  });

  it('mensalidade paga com o anual valendo não encurta o prazo: registra, avisa e remove a assinatura', async () => {
    await receber('PAYMENT_CONFIRMED', mensalidade());
    expect(subs.updateSubscriptionState).not.toHaveBeenCalled();
    expect(subs.upsertBillingPayment).toHaveBeenCalledWith(expect.objectContaining({ providerPaymentId: 'pay_mensal' }), null);
    expect(anual.alertar).toHaveBeenCalledWith('c1', 'mensalidade_paga_no_anual');
    expect(webhook.removerAssinaturaNoAnual).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1' }), 'sub_velha');
  });

  it('assinatura do cartão criada depois do anual é removida já na cobrança pendente, antes de cobrar', async () => {
    await receber('PAYMENT_CREATED', mensalidade({ status: 'PENDING', confirmedDate: null, dueDate: '2027-03-20', subscription: 'sub_nova' }));
    expect(webhook.removerAssinaturaNoAnual).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1' }), 'sub_nova');
    expect(anual.alertar).not.toHaveBeenCalled();
  });

  it('recebimento de mensalidade antiga, já paga, só registra', async () => {
    subs.findBillingPaymentByProviderPaymentId.mockResolvedValue({ paid_at: new Date('2027-02-10') });
    await receber('PAYMENT_RECEIVED', mensalidade({ status: 'RECEIVED' }));
    expect(subs.updateSubscriptionState).not.toHaveBeenCalled();
    expect(anual.alertar).not.toHaveBeenCalled();
  });

  it('mensalidade apagada junto com a assinatura antiga não muda a conta', async () => {
    await receber('PAYMENT_DELETED', mensalidade({ status: 'PENDING', deleted: true, confirmedDate: null }));
    expect(subs.updateSubscriptionState).not.toHaveBeenCalled();
    expect(subs.marcarCobrancasCanceladas).toHaveBeenCalledWith(['pay_mensal']);
    expect(anual.alertar).not.toHaveBeenCalled();
  });

  it('mensalidade paga depois do fim do anual volta para o mensal', async () => {
    subs.getBusinessBillingContext.mockResolvedValue(negocio({ subscription_status: 'unpaid', payment_method: 'pix', current_period_end: new Date('2027-03-01') }));
    await receber('PAYMENT_RECEIVED', mensalidade({ status: 'RECEIVED', billingType: 'PIX', subscription: null }));
    expect(subs.updateSubscriptionState).toHaveBeenCalledWith(ID, expect.objectContaining({ subscriptionStatus: 'active', ciclo: 'mensal', seMensal: true }), null);
  });
});

describe('consulta do pagamento ("já paguei" e ressincronização)', () => {
  it('Pix anual pago vira contrato pago, não um mês', async () => {
    asaas.getPaymentWithPixData.mockResolvedValue({ payment: mensalidade({ id: 'pay_anual', billingType: 'PIX' }), pixData: null });
    webhook.contratoDoAviso.mockResolvedValue({ id: 'c1', businessId: ID });
    expect(await billingService.getPixPaymentStatus(ID, 'pay_anual')).toMatchObject({ status: 'active', paymentId: 'pay_anual' });
    expect(webhook.tratarAvisoAnual).toHaveBeenCalledTimes(1);
    expect(subs.updateSubscriptionState).not.toHaveBeenCalled();
  });

  it('contrato de outro negócio é recusado', async () => {
    asaas.getPaymentWithPixData.mockResolvedValue({ payment: mensalidade({ id: 'pay_x', externalReference: null }), pixData: null });
    webhook.contratoDoAviso.mockResolvedValue({ id: 'c2', businessId: 'outro' });
    await expect(billingService.getPixPaymentStatus(ID, 'pay_x')).rejects.toMatchObject({ statusCode: 401 });
    expect(webhook.tratarAvisoAnual).not.toHaveBeenCalled();
  });

  it('mensalidade antiga consultada durante o anual não encurta o prazo', async () => {
    asaas.getPaymentWithPixData.mockResolvedValue({ payment: mensalidade({ billingType: 'PIX', subscription: null }), pixData: null });
    await billingService.getPixPaymentStatus(ID, 'pay_mensal');
    expect(subs.updateSubscriptionState).not.toHaveBeenCalled();
  });
});

describe('ações do mensal com o anual valendo', () => {
  it.each([
    ['assinar o mensal', () => billingService.createCheckoutSession(ID, 'basico', 'card')],
    ['cancelar', () => billingService.cancelSubscription(ID)],
    ['reativar', () => billingService.reactivateSubscription(ID)],
    ['prévia da troca', () => planChangeService.previa(ID, 'premium')],
    ['trocar de plano', () => planChangeService.trocar(ID, 'basico')],
    ['desfazer a troca', () => planChangeService.cancelar(ID)],
  ])('%s é recusado', async (_nome, acao) => {
    await expect(acao()).rejects.toMatchObject({ statusCode: 409, code: 'ANUAL_VIGENTE' });
    expect(asaas.criarCheckoutCartao).not.toHaveBeenCalled();
    expect(subs.updateSubscriptionState).not.toHaveBeenCalled();
  });
});

describe('status da assinatura', () => {
  it('mostra o contrato e se já pode renovar', async () => {
    subs.getSubscriptionStatus.mockResolvedValue(negocio({ metadata: { valorAnualCombinado: 1999 } }));
    expect(await billingService.getStatus(ID)).toMatchObject({
      ciclo: 'anual', valorAnualSalao: 1999,
      anual: { contratoId: 'c1', plano: 'profissional', fim: FIM.toISOString(), podeRenovar: false },
    });
    vi.setSystemTime(new Date('2027-12-20T15:00:00Z'));
    expect(await billingService.getStatus(ID)).toMatchObject({ anual: { podeRenovar: true } });
  });

  it('no mensal não consulta contratos', async () => {
    subs.getSubscriptionStatus.mockResolvedValue(negocio({ ciclo: 'mensal' }));
    expect(await billingService.getStatus(ID)).toMatchObject({ ciclo: 'mensal', anual: null, valorAnualSalao: null });
    expect(anual.vigenteDoNegocio).not.toHaveBeenCalled();
  });
});
