import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

// Dois checkouts de cartão abertos ao mesmo tempo (duas abas, ou voltar e escolher outro plano): vale o
// plano e o desconto do que foi pago, não os do último que foi aberto.
const repo = vi.hoisted(() => ({
  hasProcessedBillingWebhookEvent: vi.fn(),
  getBusinessBillingContext: vi.fn(),
  getSubscriptionStatus: vi.fn(),
  findByProviderPaymentId: vi.fn(),
  findBillingPaymentByProviderPaymentId: vi.fn(),
  findByProviderSubscriptionId: vi.fn(),
  findByCheckoutCartao: vi.fn(),
  updateSubscriptionState: vi.fn(),
  upsertBillingPayment: vi.fn(),
  storeBillingWebhookEvent: vi.fn(),
  mesclarMetadataCobranca: vi.fn(),
  ligarCartaoNoTeste: vi.fn(),
  setDesiredPlan: vi.fn(),
  cobrancasAbertas: vi.fn(),
  marcarCobrancasCanceladas: vi.fn(),
}));
const asaas = vi.hoisted(() => ({
  resolveBillingPeriodFromPayment: vi.fn(() => ({ periodStart: null, periodEnd: null })),
  buscarAssinatura: vi.fn(),
  atualizarCobranca: vi.fn(),
  atualizarAssinatura: vi.fn(),
  cancelarCobranca: vi.fn(),
  cancelSubscription: vi.fn(),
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

const ID = '11111111-1111-4111-8111-111111111111';
// O negócio guarda o que o serviço grava, como o banco (mescla rasa do metadata).
let conta: Record<string, unknown>;
const metadata = () => conta.metadata as Record<string, unknown>;
const abrir = async (id: string, plano: string, cupom: string | null = null) => {
  asaas.criarCheckoutCartao.mockResolvedValueOnce({ checkoutId: id, url: `https://asaas.test/${id}` });
  await billingService.createCheckoutSession(ID, plano, 'card', cupom);
};
let seq = 0;
const webhook = (event: string, payment: Record<string, unknown>) =>
  billingService.handleAsaasWebhook({
    id: `evt_${(seq += 1)}`, event,
    payment: { customer: 'cus_1', billingType: 'CREDIT_CARD', externalReference: null, confirmedDate: null, ...payment },
  });

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.ASAAS_WEBHOOK_TOKEN;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-03T12:00:00-03:00'));
  conta = {
    id: ID, name: 'Studio', email: 'a@b.c', plan: 'profissional', created_at: new Date('2026-11-01T15:00:00Z'),
    subscription_status: 'trialing', subscription_current_period_end: new Date('2026-11-08T15:00:00Z'),
    subscription_cancel_at_period_end: false, ja_pagou: false, provider_subscription_id: null, payment_method: null,
    metadata: { valorMensalCombinado: 450 },
  };
  const ler = async () => structuredClone(conta);
  repo.getBusinessBillingContext.mockImplementation(ler);
  repo.getSubscriptionStatus.mockImplementation(ler);
  repo.findByCheckoutCartao.mockImplementation(ler);
  repo.findByProviderPaymentId.mockResolvedValue(null);
  repo.findBillingPaymentByProviderPaymentId.mockResolvedValue(null);
  repo.findByProviderSubscriptionId.mockImplementation(async (_p: string, id: string) =>
    id === conta.provider_subscription_id ? structuredClone(conta) : null);
  repo.cobrancasAbertas.mockResolvedValue([]);
  repo.hasProcessedBillingWebhookEvent.mockResolvedValue(false);
  repo.mesclarMetadataCobranca.mockImplementation(async (_id: string, parcial: Record<string, unknown>) => {
    conta.metadata = { ...metadata(), ...structuredClone(parcial) };
  });
  repo.ligarCartaoNoTeste.mockImplementation(async (_id: string, d: { subscriptionId: string }) => {
    Object.assign(conta, { provider_subscription_id: d.subscriptionId, payment_method: 'card', provider: 'asaas' });
  });
  repo.updateSubscriptionState.mockImplementation(async (_id: string, d: Record<string, unknown>) => {
    Object.assign(conta, {
      plan: d.plan, subscription_status: d.subscriptionStatus, payment_method: d.paymentMethod, provider: d.provider,
      provider_subscription_id: d.providerSubscriptionId, provider_payment_id: d.providerPaymentId, next_due_date: d.nextDueDate,
    });
  });
  asaas.buscarAssinatura.mockResolvedValue({ creditCard: { creditCardToken: 'tok' } });
  cupons.validate.mockImplementation(async (codigo: string | null, base: number) =>
    codigo
      ? { discount: 10, finalAmount: base - 10, coupon: { id: 'c1', code: codigo, discount_type: 'fixed', discount_value: 10 } }
      : { discount: 0, finalAmount: base, coupon: null });
  ind.descontoDoNegocio.mockResolvedValue(null);
  ind.gastarDesconto.mockResolvedValue(true);
});
afterEach(() => {
  vi.useRealTimers();
});

const noTeste = (session: string, value: number) =>
  ({ id: `pay_${session}`, subscription: `sub_${session}`, checkoutSession: session, status: 'PENDING', value, dueDate: '2026-11-15' });
const hoje = (session: string, value: number) =>
  ({ id: `pay_${session}`, subscription: `sub_${session}`, checkoutSession: session, status: 'CONFIRMED', value, dueDate: '2026-11-03', confirmedDate: '2026-11-03' });

describe('dois checkouts de cartão abertos', () => {
  it('no teste: paga o primeiro e o plano que vale é o dele', async () => {
    await abrir('A', 'basico');
    await abrir('B', 'premium');
    await webhook('PAYMENT_CREATED', noTeste('A', 49.9));
    vi.setSystemTime(new Date('2026-11-15T12:00:00-03:00'));
    // No fim do teste a cobrança pode vir sem o checkout: vale o que foi adotado.
    await webhook('PAYMENT_CONFIRMED', { ...noTeste('A', 49.9), checkoutSession: null, status: 'CONFIRMED', confirmedDate: '2026-11-15' });
    expect(conta.plan).toBe('basico');
  });

  it('fora do teste: paga o primeiro e o plano que vale é o dele, também no histórico', async () => {
    conta.subscription_status = 'incomplete';
    await abrir('A', 'basico');
    await abrir('B', 'premium');
    await webhook('PAYMENT_CONFIRMED', hoje('A', 49.9));
    expect(conta.plan).toBe('basico');
    expect(repo.upsertBillingPayment).toHaveBeenLastCalledWith(expect.objectContaining({ plano: 'basico' }), null);
  });

  it('paga os dois: vale o último pago, e a assinatura do outro é removida', async () => {
    conta.subscription_status = 'incomplete';
    await abrir('A', 'basico');
    await abrir('B', 'premium');
    await webhook('PAYMENT_CONFIRMED', hoje('A', 49.9));
    await webhook('PAYMENT_CONFIRMED', hoje('B', 450));
    expect(conta.plan).toBe('premium');
    expect(asaas.cancelSubscription).toHaveBeenCalledWith('sub_A');
  });

  it('o cupom do plano abandonado não baixa o valor do outro', async () => {
    await abrir('A', 'basico', 'DEZ');
    await abrir('B', 'premium');
    await webhook('PAYMENT_CREATED', noTeste('B', 450));
    expect(asaas.atualizarCobranca).not.toHaveBeenCalled();
  });

  it('o desconto da indicação volta quando o checkout pago é o que tinha direito', async () => {
    ind.descontoDoNegocio.mockResolvedValue({ nome: 'Ana', percentual: 30 });
    await abrir('A', 'basico');
    await abrir('B', 'premium');
    await webhook('PAYMENT_CREATED', noTeste('A', 49.9));
    expect(asaas.atualizarCobranca).toHaveBeenCalledWith('pay_A', { value: 34.93 });
    expect(repo.upsertBillingPayment).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 34.93 }), null);
  });

  it('mesmo plano aberto de novo sem o cupom: o cupom, que já foi consumido, continua valendo', async () => {
    await abrir('A', 'basico', 'DEZ');
    await abrir('B', 'basico');
    await webhook('PAYMENT_CREATED', noTeste('B', 49.9));
    expect(asaas.atualizarCobranca).toHaveBeenCalledWith('pay_B', { value: 39.9 });
  });

  it('outro plano aberto duas vezes não herda o cupom do primeiro', async () => {
    await abrir('A', 'basico', 'DEZ');
    await abrir('B', 'premium');
    await abrir('C', 'premium');
    await webhook('PAYMENT_CREATED', noTeste('C', 450));
    expect(asaas.atualizarCobranca).not.toHaveBeenCalled();
  });

  it('aviso repetido do Asaas não dá o desconto duas vezes', async () => {
    // Fora do teste, a cobrança futura não liga a assinatura: todo aviso parece de assinatura nova.
    conta.subscription_status = 'incomplete';
    await abrir('A', 'basico', 'DEZ');
    // Checkout aberto no teste (valor cheio) e pago depois de o teste acabar.
    metadata().detalhesCheckout = { A: { plano: 'basico', desconto: { valor: 10, cupom: 'DEZ' } } };
    await webhook('PAYMENT_CREATED', noTeste('A', 49.9));
    await webhook('PAYMENT_UPDATED', noTeste('A', 39.9));
    expect(asaas.atualizarCobranca).toHaveBeenCalledTimes(1);
  });
});

describe('fora do teste: o desconto já entra na primeira, cobrada na hora', () => {
  const guardado = () => metadata().descontoPrimeiraMensalidade ?? null;
  const valorDoCheckout = () => asaas.criarCheckoutCartao.mock.calls.at(-1)![0];
  const cheia = { value: 49.9, updatePendingPayments: true };

  beforeEach(() => {
    conta.subscription_status = 'incomplete';
    ind.descontoDoNegocio.mockResolvedValue({ nome: 'Ana', percentual: 30 });
  });

  it('cobra R$ 34,93 e avisa na página do Asaas o valor das próximas', async () => {
    await abrir('A', 'basico');
    expect(valorDoCheckout()).toMatchObject({ valor: 34.93, valorDepois: 49.9 });
  });

  it('paga a primeira: a assinatura volta ao valor cheio, com a próxima cobrança já gerada, e o direito é gasto', async () => {
    await abrir('A', 'basico');
    await webhook('PAYMENT_CREATED', { ...hoje('A', 34.93), status: 'PENDING', confirmedDate: null });
    // Ainda não paga: mudar agora encareceria a própria primeira cobrança.
    expect(asaas.atualizarAssinatura).not.toHaveBeenCalled();
    await webhook('PAYMENT_CONFIRMED', hoje('A', 34.93));
    expect(asaas.atualizarAssinatura.mock.calls).toEqual([['sub_A', cheia]]);
    expect(ind.gastarDesconto).toHaveBeenCalledTimes(1);
    expect(conta.subscription_status).toBe('active');
    expect(guardado()).toBeNull();
    expect(repo.upsertBillingPayment).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 34.93 }), null);
  });

  it('a segunda mensalidade não ganha outro desconto', async () => {
    await abrir('A', 'basico');
    await webhook('PAYMENT_CONFIRMED', hoje('A', 34.93));
    await webhook('PAYMENT_CREATED', { id: 'pay_2', subscription: 'sub_A', status: 'PENDING', value: 49.9, dueDate: '2026-12-03' });
    expect(asaas.atualizarCobranca).not.toHaveBeenCalled();
    expect((await billingService.getStatus(ID)).descontoProximaCobranca).toBeNull();
  });

  it('a segunda gerada antes da confirmação da primeira também não', async () => {
    await abrir('A', 'basico');
    await webhook('PAYMENT_CREATED', { id: 'pay_2', subscription: 'sub_A', checkoutSession: 'A', status: 'PENDING', value: 34.93, dueDate: '2026-12-03' });
    expect(asaas.atualizarCobranca).not.toHaveBeenCalled();
    await webhook('PAYMENT_CONFIRMED', hoje('A', 34.93));
    expect(asaas.atualizarAssinatura).toHaveBeenCalledWith('sub_A', cheia);
  });

  it('Asaas fora do ar ao voltar o valor: falha, para o aviso ser repetido, e a repetição resolve', async () => {
    await abrir('A', 'basico');
    asaas.atualizarAssinatura.mockRejectedValueOnce(new Error('asaas fora'));
    await expect(webhook('PAYMENT_CONFIRMED', hoje('A', 34.93))).rejects.toThrow('asaas fora');
    expect(repo.storeBillingWebhookEvent).not.toHaveBeenCalled();
    expect(ind.gastarDesconto).not.toHaveBeenCalled();
    await webhook('PAYMENT_CONFIRMED', hoje('A', 34.93));
    expect(asaas.atualizarAssinatura).toHaveBeenCalledTimes(2);
    expect(guardado()).toBeNull();
  });

  it('Pix aberto com o mesmo desconto é cancelado', async () => {
    repo.cobrancasAbertas.mockResolvedValue([{ provider_payment_id: 'pix_1', payment_method: 'pix', tipo: 'mensalidade', provider_subscription_id: null }]);
    await abrir('A', 'basico');
    await webhook('PAYMENT_CONFIRMED', hoje('A', 34.93));
    expect(asaas.cancelarCobranca).toHaveBeenCalledWith('pix_1');
  });

  it('cupom segue a mesma regra, sem gastar a indicação', async () => {
    ind.descontoDoNegocio.mockResolvedValue(null);
    await abrir('A', 'basico', 'DEZ');
    expect(valorDoCheckout()).toMatchObject({ valor: 39.9, valorDepois: 49.9 });
    await webhook('PAYMENT_CONFIRMED', hoje('A', 39.9));
    expect(asaas.atualizarAssinatura).toHaveBeenCalledWith('sub_A', cheia);
    expect(ind.gastarDesconto).not.toHaveBeenCalled();
  });

  it('mesmo plano aberto de novo sem o cupom, que já foi consumido: sai com o desconto', async () => {
    ind.descontoDoNegocio.mockResolvedValue(null);
    await abrir('A', 'basico', 'DEZ');
    await abrir('B', 'basico');
    expect(valorDoCheckout()).toMatchObject({ valor: 39.9, valorDepois: 49.9 });
  });

  it('abriu o Solo com desconto e pagou o Salão: o valor do Salão não é mexido', async () => {
    await abrir('A', 'basico');
    await abrir('B', 'premium');
    expect(valorDoCheckout().valor).toBe(450);
    expect(guardado()).toBeNull();
    await webhook('PAYMENT_CONFIRMED', hoje('B', 450));
    expect(asaas.atualizarAssinatura).not.toHaveBeenCalled();
  });

  it('cobrança de outro valor, de uma assinatura anterior, não muda o valor dela', async () => {
    Object.assign(conta, { subscription_status: 'past_due', payment_method: 'card', provider_subscription_id: 'sub_velha' });
    await abrir('A', 'basico');
    await webhook('PAYMENT_CONFIRMED', { id: 'pay_v', subscription: 'sub_velha', status: 'CONFIRMED', value: 89.9, dueDate: '2026-11-03', confirmedDate: '2026-11-03' });
    expect(asaas.atualizarAssinatura).not.toHaveBeenCalled();
  });
});

// Quem pagou a primeira cheia, antes de o desconto passar a entrar nela.
describe('status: desconto que ficou para a segunda mensalidade', () => {
  const desconto = async () => (await billingService.getStatus(ID)).descontoProximaCobranca;
  const segunda = { id: 'pay_2', subscription: 'sub_A', status: 'PENDING', value: 49.9, dueDate: '2026-12-03' };

  beforeEach(async () => {
    conta.subscription_status = 'incomplete';
    ind.descontoDoNegocio.mockResolvedValue({ nome: 'Ana', percentual: 30 });
    const semValorCheio = { valor: 14.97, indicacao: true };
    conta.metadata = {
      ...metadata(), checkoutsCartao: ['A'], checkoutCartao: { id: 'A', plano: 'basico' },
      detalhesCheckout: { A: { plano: 'basico', desconto: semValorCheio } }, descontoPrimeiraMensalidade: semValorCheio,
    };
    expect(await desconto()).toBeNull();
    await webhook('PAYMENT_CONFIRMED', hoje('A', 49.9));
    expect(asaas.atualizarAssinatura).not.toHaveBeenCalled();
  });

  it('aparece ao pagar a primeira, continua com a segunda já gerada e some quando ela é paga', async () => {
    expect(await desconto()).toEqual({ valor: 14.97, indicacao: true });
    await webhook('PAYMENT_CREATED', segunda);
    expect(asaas.atualizarCobranca).toHaveBeenCalledWith('pay_2', { value: 34.93 });
    expect(await desconto()).toEqual({ valor: 14.97, indicacao: true });
    vi.setSystemTime(new Date('2026-12-03T12:00:00-03:00'));
    await webhook('PAYMENT_CONFIRMED', { ...segunda, value: 34.93, status: 'CONFIRMED', confirmedDate: '2026-12-03' });
    expect(await desconto()).toBeNull();
  });

  it('a terceira mensalidade não mostra o desconto da segunda', async () => {
    await webhook('PAYMENT_CREATED', segunda);
    conta.provider_payment_id = 'pay_3';
    vi.setSystemTime(new Date('2026-12-20T12:00:00-03:00'));
    expect(await desconto()).toBeNull();
  });

  it('desconto que já tinha sido gasto no Pix não é prometido', async () => {
    ind.gastarDesconto.mockResolvedValue(false);
    await webhook('PAYMENT_CREATED', segunda);
    expect(await desconto()).toBeNull();
  });

  it('cancelada ou com outro valor de plano: não promete', async () => {
    await webhook('PAYMENT_CREATED', segunda);
    conta.plan = 'profissional';
    expect(await desconto()).toBeNull();
    conta.plan = 'basico';
    conta.subscription_cancel_at_period_end = true;
    expect(await desconto()).toBeNull();
  });
});
