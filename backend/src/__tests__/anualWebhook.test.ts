import { beforeEach, describe, expect, it, vi } from 'vitest';

const repo = vi.hoisted(() => ({
  buscar: vi.fn(), confirmarPagamento: vi.fn(), cancelar: vi.fn(), estornar: vi.fn(), contestar: vi.fn(), alertar: vi.fn(),
  concluirLimpeza: vi.fn(), agendarRemocao: vi.fn(),
}));
const subs = vi.hoisted(() => ({ cobrancasAbertas: vi.fn(), marcarCobrancasCanceladas: vi.fn(), mesclarMetadataCobranca: vi.fn() }));
const asaas = vi.hoisted(() => ({ cancelSubscription: vi.fn(), cancelarCobranca: vi.fn(), getPayment: vi.fn(), statusDasParcelas: vi.fn() }));
const indicacoes = vi.hoisted(() => ({ gastarDesconto: vi.fn() }));
const estado = vi.hoisted(() => ({ invalidar: vi.fn() }));

vi.mock('../modules/anual/anual.repository.js', () => ({ anualRepository: repo }));
vi.mock('../repositories/subscriptionRepository.js', () => ({ subscriptionRepository: subs }));
vi.mock('../integrations/asaas/service.js', () => ({ asaasService: asaas }));
vi.mock('../modules/indicacoes/indicacoes.service.js', () => ({ indicacoesService: indicacoes }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({ estadoContaService: estado }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const { contratoDoAviso, limparMensal, removerAssinaturaNoAnual, tratarAvisoAnual } = await import('../modules/anual/anual.webhook.js');
const { normalizeAsaasWebhookPayload } = await import('../integrations/asaas/mapper.js');

const ID = '22222222-2222-4222-8222-222222222222';
const contrato = (extra: Record<string, unknown> = {}) => ({
  id: ID, businessId: 'n1', plano: 'profissional', finalidade: 'compra', status: 'aguardando', valorTotal: 958.8, forma: 'card',
  providerPaymentId: null, providerInstallmentId: null, indicacao: false, alerta: null, estadoAnterior: null, ...extra,
}) as never;
// Parcela como o sandbox devolveu (docs/design/asaas-anual-conferencia.md).
const aviso = (event: string, payment: Record<string, unknown> = {}) =>
  normalizeAsaasWebhookPayload({
    id: `evt_${Math.random()}`, event,
    payment: {
      id: 'pay_1', status: 'CONFIRMED', value: 79.9, billingType: 'CREDIT_CARD', customer: 'cus_9', confirmedDate: '2026-12-21',
      installment: 'ins_1', installmentNumber: 1, checkoutSession: 'chk_1', externalReference: null, ...payment,
    },
  } as never);
const pago = contrato({ status: 'pago', limpezaPendente: true, providerPaymentId: 'pay_1', estadoAnterior: { subscriptionId: 'sub_1' } });

beforeEach(() => {
  vi.resetAllMocks();
  subs.cobrancasAbertas.mockResolvedValue([]);
  repo.confirmarPagamento.mockResolvedValue(pago);
  repo.estornar.mockResolvedValue(pago);
  repo.contestar.mockResolvedValue(pago);
  repo.alertar.mockResolvedValue(undefined);
  indicacoes.gastarDesconto.mockResolvedValue(true);
});

describe('achar o contrato do aviso', () => {
  it('usa a referência do Pix, o checkout, o parcelamento e a cobrança', async () => {
    repo.buscar.mockResolvedValue(pago);
    await contratoDoAviso(aviso('PAYMENT_CONFIRMED', { externalReference: `business:n1:plan:basico:anual:${ID}` }));
    expect(repo.buscar).toHaveBeenCalledWith({ contratoId: ID, checkoutId: 'chk_1', installmentId: 'ins_1', paymentId: 'pay_1' });
  });

  it('referência curta (sem o plano) também acha o contrato', async () => {
    repo.buscar.mockResolvedValue(pago);
    await contratoDoAviso(aviso('PAYMENT_CONFIRMED', { externalReference: `business:n1:anual:${ID}` }));
    expect(repo.buscar).toHaveBeenCalledWith({ contratoId: ID, checkoutId: 'chk_1', installmentId: 'ins_1', paymentId: 'pay_1' });
  });

  it('referência mensal não vira contrato', async () => {
    await contratoDoAviso(aviso('PAYMENT_CONFIRMED', { externalReference: 'business:n1:plan:basico', checkoutSession: null, installment: null }));
    expect(repo.buscar).toHaveBeenCalledWith({ contratoId: null, checkoutId: null, installmentId: null, paymentId: 'pay_1' });
  });
});

describe('pagamento', () => {
  it('a primeira parcela confirma o contrato, com 12 parcelas', async () => {
    await tratarAvisoAnual(contrato(), aviso('PAYMENT_CONFIRMED'));
    expect(repo.confirmarPagamento).toHaveBeenCalledWith(ID, expect.objectContaining({
      paymentId: 'pay_1', installmentId: 'ins_1', parcelas: 12, forma: 'card', customerId: 'cus_9',
    }));
    expect(estado.invalidar).toHaveBeenCalledWith('n1');
  });

  it('em 1x não há parcelamento; o dia do pagamento é preservado em São Paulo', async () => {
    await tratarAvisoAnual(contrato({ valorTotal: 478.8 }), aviso('PAYMENT_CONFIRMED', { installment: null, value: 478.8, confirmedDate: '2026-12-01' }));
    expect(repo.confirmarPagamento).toHaveBeenCalledWith(ID, expect.objectContaining({
      installmentId: null, parcelas: 1, pagoEm: new Date('2026-12-01T15:00:00.000Z'),
    }));
  });

  it('outra parcela, aviso repetido ou recebimento posterior não mudam nada', async () => {
    await tratarAvisoAnual(pago, aviso('PAYMENT_CONFIRMED', { id: 'pay_2', installmentNumber: 2 }));
    await tratarAvisoAnual(pago, aviso('PAYMENT_RECEIVED', { status: 'RECEIVED' }));
    await tratarAvisoAnual(contrato({ status: 'estornado' }), aviso('PAYMENT_CONFIRMED'));
    expect(repo.confirmarPagamento).not.toHaveBeenCalled();
    expect(asaas.cancelSubscription).not.toHaveBeenCalled();
  });

  it('perdeu a corrida para outro aviso: não limpa de novo', async () => {
    repo.confirmarPagamento.mockResolvedValue(null);
    await tratarAvisoAnual(contrato(), aviso('PAYMENT_CONFIRMED'));
    expect(subs.cobrancasAbertas).not.toHaveBeenCalled();
  });

  it('Pix pago depois de cancelado vale', async () => {
    await tratarAvisoAnual(contrato({ status: 'cancelado', forma: 'pix' }), aviso('PAYMENT_RECEIVED', { status: 'RECEIVED', billingType: 'PIX', installment: null, value: 958.8 }));
    expect(repo.confirmarPagamento).toHaveBeenCalledWith(ID, expect.objectContaining({ forma: 'pix', parcelas: 1 }));
  });

  it('vencido ou apagado cancela só o que não foi pago', async () => {
    await tratarAvisoAnual(contrato(), aviso('PAYMENT_OVERDUE', { status: 'OVERDUE' }));
    await tratarAvisoAnual(contrato(), aviso('PAYMENT_DELETED', { status: 'PENDING', deleted: true }));
    expect(repo.cancelar).toHaveBeenCalledTimes(2);
    expect(subs.marcarCobrancasCanceladas).toHaveBeenCalledWith(['pay_1']);
    await tratarAvisoAnual(pago, aviso('PAYMENT_OVERDUE', { status: 'OVERDUE' }));
    expect(repo.cancelar).toHaveBeenCalledTimes(2);
  });

  it('cobrança criada e pendente não muda nada', async () => {
    await tratarAvisoAnual(contrato(), aviso('PAYMENT_CREATED', { status: 'PENDING' }));
    expect(repo.confirmarPagamento).not.toHaveBeenCalled();
    expect(repo.cancelar).not.toHaveBeenCalled();
  });
});

describe('estorno e contestação', () => {
  it('no parcelado, só estorna quando todas as parcelas foram devolvidas', async () => {
    asaas.statusDasParcelas.mockResolvedValueOnce(['REFUNDED', 'CONFIRMED']);
    await tratarAvisoAnual(pago, aviso('PAYMENT_REFUNDED', { status: 'REFUNDED' }));
    expect(repo.estornar).not.toHaveBeenCalled();
    expect(repo.alertar).toHaveBeenCalledWith(ID, 'estorno_parcial');

    asaas.statusDasParcelas.mockResolvedValueOnce(['REFUNDED', 'REFUNDED']);
    await tratarAvisoAnual(pago, aviso('PAYMENT_REFUNDED', { status: 'REFUNDED' }));
    expect(repo.estornar).toHaveBeenCalledWith(ID);
    expect(estado.invalidar).toHaveBeenCalledWith('n1');
  });

  it('em 1x ou no Pix estorna direto; repetido não faz nada', async () => {
    await tratarAvisoAnual(pago, aviso('PAYMENT_REFUNDED', { status: 'REFUNDED', installment: null }));
    expect(repo.estornar).toHaveBeenCalledTimes(1);
    await tratarAvisoAnual(contrato({ status: 'estornado' }), aviso('PAYMENT_REFUNDED', { status: 'REFUNDED', installment: null }));
    expect(repo.estornar).toHaveBeenCalledTimes(1);
  });

  it('devolução ou contestação que chega antes da confirmação fica registrada', async () => {
    for (const status of ['aguardando', 'cancelado']) {
      await tratarAvisoAnual(contrato({ status }), aviso('PAYMENT_REFUNDED', { status: 'REFUNDED', installment: null }));
      await tratarAvisoAnual(contrato({ status }), aviso('PAYMENT_CHARGEBACK_REQUESTED', { status: 'CHARGEBACK_REQUESTED' }));
    }
    expect(repo.estornar).toHaveBeenCalledTimes(2);
    expect(repo.contestar).toHaveBeenCalledTimes(2);
  });

  it('estorno parcial só avisa', async () => {
    await tratarAvisoAnual(pago, aviso('PAYMENT_PARTIALLY_REFUNDED', { status: 'CONFIRMED' }));
    expect(repo.alertar).toHaveBeenCalledWith(ID, 'estorno_parcial');
    expect(repo.estornar).not.toHaveBeenCalled();
  });

  it('contestação de qualquer parcela contesta o contrato', async () => {
    await tratarAvisoAnual(pago, aviso('PAYMENT_CHARGEBACK_REQUESTED', { status: 'CHARGEBACK_REQUESTED' }));
    expect(repo.contestar).toHaveBeenCalledWith(ID);
    expect(estado.invalidar).toHaveBeenCalledWith('n1');
  });
});

describe('limpeza depois do pagamento', () => {
  it('remove a assinatura do cartão, cancela Pix abertos e gasta a indicação', async () => {
    subs.cobrancasAbertas.mockResolvedValue([
      { provider_payment_id: 'pix_a', payment_method: 'pix', tipo: 'mensalidade' },
      { provider_payment_id: 'pix_b', payment_method: 'pix', tipo: 'anual' },
      { provider_payment_id: 'pay_1', payment_method: 'pix', tipo: 'anual' },
      { provider_payment_id: 'card_a', payment_method: 'card', tipo: 'mensalidade' },
    ]);
    expect(await limparMensal({ ...(pago as object), indicacao: true } as never)).toBe(true);
    expect(asaas.cancelSubscription).toHaveBeenCalledWith('sub_1');
    expect(asaas.cancelarCobranca.mock.calls.map((c) => c[0])).toEqual(['pix_a', 'pix_b']);
    expect(indicacoes.gastarDesconto).toHaveBeenCalledWith('n1');
    expect(subs.mesclarMetadataCobranca).toHaveBeenCalledWith('n1', { descontoPrimeiraMensalidade: null, descontoAplicado: null });
    expect(repo.concluirLimpeza).toHaveBeenCalledWith(ID, ['sub_1']);
  });

  it('assinatura que o Asaas não tem mais conta como removida', async () => {
    asaas.cancelSubscription.mockRejectedValue(Object.assign(new Error('x'), { statusCode: 404 }));
    expect(await limparMensal(pago)).toBe(true);
    expect(repo.concluirLimpeza).toHaveBeenCalled();
  });

  it('Asaas fora do ar: fica pendente e avisa, sem desfazer o anual', async () => {
    asaas.cancelSubscription.mockRejectedValue(Object.assign(new Error('x'), { statusCode: 500 }));
    expect(await limparMensal(pago)).toBe(false);
    expect(repo.concluirLimpeza).not.toHaveBeenCalled();
    expect(repo.alertar).toHaveBeenCalledWith(ID, 'assinatura_mensal_ativa');
  });

  it('não troca um alerta mais importante pelo de limpeza', async () => {
    asaas.cancelSubscription.mockRejectedValue(new Error('x'));
    await limparMensal({ ...(pago as object), alerta: 'pagamento_duplicado' } as never);
    expect(repo.alertar).not.toHaveBeenCalled();
  });

  it('Pix que já foi pago não é cancelado: o aviso dele resolve', async () => {
    subs.cobrancasAbertas.mockResolvedValue([{ provider_payment_id: 'pix_a', payment_method: 'pix', tipo: 'mensalidade' }]);
    asaas.cancelarCobranca.mockRejectedValue(Object.assign(new Error('x'), { statusCode: 400 }));
    asaas.getPayment.mockResolvedValue({ status: 'RECEIVED' });
    expect(await limparMensal(pago)).toBe(true);
    expect(subs.marcarCobrancasCanceladas).not.toHaveBeenCalled();
  });

  it('assinatura criada depois do anual é removida, sem gastar outra indicação', async () => {
    const limpo = { ...(pago as object), indicacao: true, estadoAnterior: { subscriptionId: 'sub_1', assinaturasRemovidas: ['sub_1'] } } as never;
    repo.agendarRemocao.mockResolvedValue({ ...(limpo as object), estadoAnterior: { subscriptionId: 'sub_1', assinaturasRemovidas: ['sub_1'], assinaturasExtras: ['sub_2'] } });
    await removerAssinaturaNoAnual(limpo, 'sub_2');
    expect(repo.agendarRemocao).toHaveBeenCalledWith(ID, 'sub_2');
    expect(asaas.cancelSubscription.mock.calls).toEqual([['sub_2']]);
    expect(repo.concluirLimpeza).toHaveBeenCalledWith(ID, ['sub_2']);
    expect(indicacoes.gastarDesconto).not.toHaveBeenCalled();

    await removerAssinaturaNoAnual(limpo, 'sub_1');
    expect(repo.agendarRemocao).toHaveBeenCalledTimes(1);
  });

  it('contrato já estornado só remove a assinatura antiga', async () => {
    await limparMensal({ ...(pago as object), status: 'estornado', indicacao: true } as never);
    expect(asaas.cancelSubscription).toHaveBeenCalledWith('sub_1');
    expect(subs.cobrancasAbertas).not.toHaveBeenCalled();
    expect(indicacoes.gastarDesconto).not.toHaveBeenCalled();
  });
});
