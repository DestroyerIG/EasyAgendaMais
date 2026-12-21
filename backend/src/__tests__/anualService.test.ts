import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const subs = vi.hoisted(() => ({
  getBusinessBillingContext: vi.fn(),
  setAsaasCustomerId: vi.fn(),
  upsertBillingPayment: vi.fn(),
  findBillingPaymentByProviderPaymentId: vi.fn(),
}));
const asaas = vi.hoisted(() => ({
  criarCheckoutAnual: vi.fn(),
  createPixCharge: vi.fn(),
  getPaymentWithPixData: vi.fn(),
  getOrCreateAsaasCustomer: vi.fn(),
}));
const repo = vi.hoisted(() => ({
  criar: vi.fn(),
  gravarCheckout: vi.fn(),
  gravarCobranca: vi.fn(),
  cancelar: vi.fn(),
  doNegocio: vi.fn(),
  confirmarPagamento: vi.fn(),
}));
const troca = vi.hoisted(() => ({ contarProfissionaisAtivas: vi.fn() }));
const cupons = vi.hoisted(() => ({ validate: vi.fn(), reserve: vi.fn(), release: vi.fn() }));
const indicacoes = vi.hoisted(() => ({ descontoDisponivel: vi.fn() }));
const estado = vi.hoisted(() => ({ invalidar: vi.fn() }));

vi.mock('../repositories/subscriptionRepository.js', () => ({ subscriptionRepository: subs }));
vi.mock('../integrations/asaas/service.js', () => ({
  asaasService: asaas,
  referenciaAnual: (n: string, p: string, c: string) => `business:${n}:plan:${p}:anual:${c}`,
}));
vi.mock('../modules/anual/anual.repository.js', () => ({ anualRepository: repo }));
vi.mock('../modules/billing/planChange.repository.js', () => ({ planChangeRepository: troca }));
vi.mock('../services/couponService.js', () => ({ couponService: cupons }));
vi.mock('../modules/indicacoes/indicacoes.service.js', () => ({ indicacoesService: indicacoes }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({ estadoContaService: estado }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const { anualService } = await import('../modules/anual/anual.service.js');
const { somarUmAno } = await import('../modules/anual/anual.rules.js');

const ID = '11111111-1111-4111-8111-111111111111';
const CONTRATO = '22222222-2222-4222-8222-222222222222';
const DIA = 86_400_000;
const AGORA = new Date('2027-03-10T15:00:00.000Z');
const dias = (n: number) => new Date(AGORA.getTime() + n * DIA);

const negocio = (extra: Record<string, unknown> = {}) => ({
  id: ID, name: 'Studio Bela', plan: 'basico', ciclo: 'mensal', subscription_status: 'active',
  provider: 'asaas', payment_method: 'pix', provider_customer_id: 'cus_1',
  current_period_end: dias(10), metadata: {}, ja_pagou: true,
  ...extra,
});
const anual = (plan: string, faltam: number, extra: Record<string, unknown> = {}) =>
  negocio({ plan, ciclo: 'anual', current_period_end: dias(faltam), ...extra });

const comprar = (p: Record<string, unknown> = {}) =>
  anualService.comprar(ID, { plan: 'profissional', finalidade: 'assinar', paymentMethod: 'card', ...p } as never);
const previa = (p: Record<string, unknown> = {}) =>
  anualService.previa(ID, { plan: 'profissional', finalidade: 'assinar', paymentMethod: 'card', ...p } as never);
const nadaNoAsaas = () => {
  for (const f of Object.values(asaas)) expect(f).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AGORA);
  vi.stubEnv('PLANO_ANUAL_ATIVO', 'true');
  vi.stubEnv('FRONTEND_URL', 'https://app.teste');
  subs.getBusinessBillingContext.mockResolvedValue(negocio());
  troca.contarProfissionaisAtivas.mockResolvedValue(1);
  cupons.validate.mockResolvedValue({ discount: 0, finalAmount: 0, coupon: null });
  indicacoes.descontoDisponivel.mockResolvedValue(null);
  repo.criar.mockImplementation(async (d: Record<string, unknown>) => ({
    contrato: { id: CONTRATO, providerPaymentId: null, ...d },
    reaproveitado: false,
  }));
  repo.cancelar.mockResolvedValue(true);
  cupons.release.mockResolvedValue(undefined);
  repo.confirmarPagamento.mockResolvedValue({ id: CONTRATO });
  asaas.criarCheckoutAnual.mockResolvedValue({ checkoutId: 'chk-1', url: 'https://asaas.test/chk-1' });
  asaas.createPixCharge.mockResolvedValue({ id: 'pay_1', status: 'PENDING', dueDate: '2027-03-11' });
  asaas.getPaymentWithPixData.mockResolvedValue({ pixData: { qrCode: 'qr', pixCopyPaste: 'copia', expiresAt: '2027-03-11' } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('prévia do anual', () => {
  it('mostra total, parcelas e as duas datas; o plano maior vale na hora', async () => {
    expect(await previa()).toEqual({
      finalidade: 'compra', valorTabela: 958.8, desconto: 0, origemDesconto: null, valorTotal: 958.8, parcelasMax: 12,
      inicio: dias(10).toISOString(), fim: somarUmAno(dias(10)).toISOString(), planoValeEm: AGORA.toISOString(),
    });
  });

  it('sem período valendo, começa hoje', async () => {
    subs.getBusinessBillingContext.mockResolvedValue(negocio({ subscription_status: 'unpaid', current_period_end: dias(20) }));
    expect((await previa()).inicio).toBe(AGORA.toISOString());
  });

  it('plano menor vale no fim do período atual', async () => {
    subs.getBusinessBillingContext.mockResolvedValue(negocio({ plan: 'profissional' }));
    expect((await previa({ plan: 'basico' })).planoValeEm).toBe(dias(10).toISOString());
  });

  it('desconto da indicação é 30% de uma mensalidade, uma vez', async () => {
    indicacoes.descontoDisponivel.mockResolvedValue({ nome: 'Ana', percentual: 30, valor: 29.97 });
    expect(await previa()).toMatchObject({ desconto: 29.97, origemDesconto: 'indicacao', valorTotal: 928.83 });
    expect(indicacoes.descontoDisponivel).toHaveBeenCalledWith(expect.anything(), 'profissional', 99.9);
  });

  it('entre cupom e indicação vale o maior; cupom de 100% tira uma mensalidade', async () => {
    indicacoes.descontoDisponivel.mockResolvedValue({ nome: 'Ana', percentual: 30, valor: 29.97 });
    cupons.validate.mockResolvedValue({ discount: 99.9, finalAmount: 0, coupon: { id: 'c1', code: 'LIVRE' } });
    expect(await previa({ couponCode: 'LIVRE' })).toMatchObject({ desconto: 99.9, origemDesconto: 'cupom', valorTotal: 858.9 });
    expect(cupons.validate).toHaveBeenCalledWith('LIVRE', 99.9);
    expect(cupons.reserve).not.toHaveBeenCalled();
  });
});

describe('recusas antes de cobrar', () => {
  it('chave desligada bloqueia só a primeira compra', async () => {
    vi.stubEnv('PLANO_ANUAL_ATIVO', '');
    await expect(comprar()).rejects.toMatchObject({ statusCode: 409, code: 'ANUAL_INDISPONIVEL' });
    nadaNoAsaas();

    subs.getBusinessBillingContext.mockResolvedValue(anual('basico', 20));
    expect((await previa({ plan: 'basico' })).finalidade).toBe('renovacao');
    subs.getBusinessBillingContext.mockResolvedValue(anual('basico', 182));
    expect((await previa({ finalidade: 'upgrade' })).finalidade).toBe('upgrade');
  });

  it('quem deixou o anual vencer renova mesmo com a chave desligada', async () => {
    vi.stubEnv('PLANO_ANUAL_ATIVO', '');
    subs.getBusinessBillingContext.mockResolvedValue(anual('basico', -3, { subscription_status: 'unpaid' }));
    expect(await previa({ plan: 'basico' })).toMatchObject({ finalidade: 'renovacao', inicio: AGORA.toISOString() });
  });

  it('Salão sem valor anual é sob consulta', async () => {
    await expect(comprar({ plan: 'premium' })).rejects.toMatchObject({ statusCode: 409, code: 'SALAO_SOB_CONSULTA' });
    nadaNoAsaas();
  });

  it('renova só nos últimos 30 dias', async () => {
    subs.getBusinessBillingContext.mockResolvedValue(anual('basico', 31));
    await expect(comprar({ plan: 'basico' })).rejects.toMatchObject({ statusCode: 409, code: 'RENOVACAO_CEDO' });
    subs.getBusinessBillingContext.mockResolvedValue(anual('basico', 30));
    expect(await previa({ plan: 'basico' })).toMatchObject({ finalidade: 'renovacao', inicio: dias(30).toISOString() });
  });

  it('upgrade exige anual vigente e um plano maior', async () => {
    await expect(comprar({ finalidade: 'upgrade' })).rejects.toMatchObject({ statusCode: 409, code: 'SEM_ANUAL' });
    subs.getBusinessBillingContext.mockResolvedValue(anual('profissional', 182));
    await expect(comprar({ finalidade: 'upgrade' })).rejects.toMatchObject({ statusCode: 400, code: 'PLANO_INVALIDO' });
    await expect(comprar({ finalidade: 'upgrade', plan: 'basico' })).rejects.toMatchObject({ code: 'PLANO_INVALIDO' });
    nadaNoAsaas();
  });

  it('Solo anual com 3 profissionais ativas é recusado com o motivo', async () => {
    subs.getBusinessBillingContext.mockResolvedValue(negocio({ plan: 'profissional' }));
    troca.contarProfissionaisAtivas.mockResolvedValue(3);
    await expect(comprar({ plan: 'basico' })).rejects.toMatchObject({
      statusCode: 409, code: 'DOWNGRADE_BLOQUEADO', message: expect.stringContaining('Desative 2 profissionais'),
    });
    expect(repo.criar).not.toHaveBeenCalled();
    nadaNoAsaas();
  });
});

describe('compra', () => {
  it('cartão abre o checkout parcelado e guarda o id dele no contrato', async () => {
    expect(await comprar()).toEqual({ contratoId: CONTRATO, valorTotal: 958.8, checkoutUrl: 'https://asaas.test/chk-1' });
    expect(repo.criar).toHaveBeenCalledWith(expect.objectContaining({
      businessId: ID, plano: 'profissional', finalidade: 'compra', valorTabela: 958.8, desconto: 0, valorTotal: 958.8,
      forma: 'card', cupom: null, indicacao: false,
    }));
    expect(asaas.criarCheckoutAnual).toHaveBeenCalledWith({
      businessId: ID, contratoId: CONTRATO, plano: 'profissional', finalidade: 'compra', valor: 958.8, parcelasMax: 12,
      urlRetorno: `https://app.teste/dashboard/planos?anual=${CONTRATO}`,
    });
    expect(repo.gravarCheckout).toHaveBeenCalledWith(CONTRATO, 'chk-1');
    expect(subs.upsertBillingPayment).not.toHaveBeenCalled();
  });

  it('Pix leva o contrato na referência e já grava a cobrança pendente', async () => {
    expect(await comprar({ paymentMethod: 'pix' })).toEqual({
      contratoId: CONTRATO, valorTotal: 958.8, paymentId: 'pay_1', qrCode: 'qr', pixCopyPaste: 'copia', expiresAt: '2027-03-11',
    });
    expect(asaas.createPixCharge).toHaveBeenCalledWith(expect.objectContaining({
      customerId: 'cus_1', amount: 958.8, externalReference: `business:${ID}:plan:profissional:anual:${CONTRATO}`,
    }));
    expect(repo.gravarCobranca).toHaveBeenCalledWith(CONTRATO, 'pay_1');
    expect(subs.upsertBillingPayment).toHaveBeenCalledWith(expect.objectContaining({
      providerPaymentId: 'pay_1', tipo: 'anual', internalStatus: 'pending', amount: 958.8, plano: 'profissional',
    }));
  });

  it('dois cliques no mesmo Pix devolvem a mesma cobrança', async () => {
    repo.criar.mockResolvedValue({ contrato: { id: CONTRATO, providerPaymentId: 'pay_1', valorTotal: 958.8 }, reaproveitado: true });
    subs.findBillingPaymentByProviderPaymentId.mockResolvedValue({ pix_copy_paste: 'copia', qr_code: 'qr', due_date: null });
    expect(await comprar({ paymentMethod: 'pix' })).toMatchObject({ contratoId: CONTRATO, paymentId: 'pay_1', pixCopyPaste: 'copia' });
    expect(asaas.createPixCharge).not.toHaveBeenCalled();
    expect(cupons.reserve).not.toHaveBeenCalled();
  });

  it('upgrade com 182 dias cobra R$ 239,34 e mantém a data de fim', async () => {
    subs.getBusinessBillingContext.mockResolvedValue(anual('basico', 182));
    expect(await previa({ finalidade: 'upgrade' })).toMatchObject({ valorTotal: 239.34, desconto: 0, fim: dias(182).toISOString() });
    await comprar({ finalidade: 'upgrade', paymentMethod: 'pix' });
    expect(subs.upsertBillingPayment).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'upgrade', amount: 239.34 }));
  });

  it('diferença abaixo de R$ 5 aplica o plano sem cobrar', async () => {
    subs.getBusinessBillingContext.mockResolvedValue(anual('basico', 3));
    expect(await comprar({ finalidade: 'upgrade' })).toEqual({ contratoId: CONTRATO, valorTotal: 0, ativado: true });
    expect(repo.confirmarPagamento).toHaveBeenCalledWith(CONTRATO, expect.objectContaining({ paymentId: null }));
    expect(estado.invalidar).toHaveBeenCalledWith(ID);
    nadaNoAsaas();
  });

  it('com o Solo anual na fila, o upgrade cobra a partir do Solo que foi pago', async () => {
    const naFila = (plan: string) => anual(plan, 375, { plano_agendado: 'basico', plano_agendado_em: dias(10), metadata: { valorAnualCombinado: 1998.8 } });
    subs.getBusinessBillingContext.mockResolvedValue(naFila('profissional'));
    // Equipe: já está nele por 10 dias; paga só os 365 do ano.
    expect(await previa({ finalidade: 'upgrade' })).toMatchObject({ valorTotal: 480, planoValeEm: AGORA.toISOString() });
    // Salão: 10 dias sobre o Equipe (28,49) e 365 sobre o Solo (1520).
    expect(await previa({ finalidade: 'upgrade', plan: 'premium' })).toMatchObject({ valorTotal: 1548.49 });
    await expect(previa({ finalidade: 'upgrade', plan: 'basico' })).rejects.toMatchObject({ code: 'PLANO_INVALIDO' });
    // Do Salão para o Equipe: nada a cobrar pelos dias do Salão, e o Equipe entra na data da troca.
    subs.getBusinessBillingContext.mockResolvedValue(naFila('premium'));
    expect(await previa({ finalidade: 'upgrade' })).toMatchObject({ valorTotal: 480, planoValeEm: dias(10).toISOString() });
  });

  it('o upgrade guarda a data de fim para a qual foi calculado', async () => {
    subs.getBusinessBillingContext.mockResolvedValue(anual('basico', 182));
    await comprar({ finalidade: 'upgrade', paymentMethod: 'pix' });
    expect(repo.criar).toHaveBeenCalledWith(expect.objectContaining({ finalidade: 'upgrade', fim: dias(182) }));
  });

  it('renovação e upgrade não usam cupom nem indicação', async () => {
    indicacoes.descontoDisponivel.mockResolvedValue({ nome: 'Ana', percentual: 30, valor: 29.97 });
    subs.getBusinessBillingContext.mockResolvedValue(anual('basico', 20));
    expect(await previa({ plan: 'basico', couponCode: 'DEZ' })).toMatchObject({ desconto: 0, valorTotal: 478.8 });
    expect(cupons.validate).not.toHaveBeenCalled();
  });

  it('falha no Asaas cancela o contrato e devolve o cupom', async () => {
    cupons.validate.mockResolvedValue({ discount: 9.99, finalAmount: 89.91, coupon: { id: 'c1', code: 'DEZ' } });
    asaas.criarCheckoutAnual.mockRejectedValue(new Error('fora do ar'));
    await expect(comprar({ couponCode: 'DEZ' })).rejects.toThrow('fora do ar');
    expect(cupons.reserve).toHaveBeenCalledWith('c1');
    expect(repo.cancelar).toHaveBeenCalledWith(CONTRATO);
    expect(cupons.release).toHaveBeenCalledWith('c1');
  });
});

describe('situação', () => {
  it('só mostra contrato do próprio negócio', async () => {
    repo.doNegocio.mockResolvedValue(null);
    await expect(anualService.situacao(ID, CONTRATO)).rejects.toMatchObject({ statusCode: 404 });
    repo.doNegocio.mockResolvedValue({ status: 'pago', inicio: dias(0), fim: dias(365) });
    expect(await anualService.situacao(ID, CONTRATO)).toEqual({ status: 'pago', inicio: dias(0).toISOString(), fim: dias(365).toISOString() });
  });
});
