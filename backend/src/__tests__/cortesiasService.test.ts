import { vi, describe, it, expect, beforeEach } from 'vitest';

const repo = vi.hoisted(() => ({
  ativaDoNegocio: vi.fn(),
  embaixadorAprovado: vi.fn(),
  conceder: vi.fn(),
  renovar: vi.fn(),
  finalizar: vi.fn(),
  expiradas: vi.fn(),
  doNegocio: vi.fn(),
}));
const painel = vi.hoisted(() => ({ linhaNegocio: vi.fn() }));
const subs = vi.hoisted(() => ({ getBusinessBillingContext: vi.fn() }));
const billing = vi.hoisted(() => ({ moverCobrancaRecorrente: vi.fn(), cancelarCobrancasAvulsas: vi.fn() }));
const asaas = vi.hoisted(() => ({ cancelSubscription: vi.fn() }));
const audit = vi.hoisted(() => ({ logAdminAction: vi.fn(), safeLogFailure: vi.fn() }));
const estado = vi.hoisted(() => ({ invalidar: vi.fn() }));

vi.mock('../modules/cortesias/cortesias.repository.js', () => ({ cortesiasRepository: repo }));
vi.mock('../modules/admin/painel.repository.js', () => ({ painelRepository: painel }));
vi.mock('../repositories/subscriptionRepository.js', () => ({ subscriptionRepository: subs }));
vi.mock('../services/billingService.js', () => ({ billingService: billing }));
vi.mock('../integrations/asaas/service.js', () => ({ asaasService: asaas }));
vi.mock('../services/auditLogService.js', () => ({ auditLogService: audit }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({ estadoContaService: estado }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const { cortesiasService } = await import('../modules/cortesias/cortesias.service.js');

const DIA = 86_400_000;
const admin = { userId: 'adm1', businessId: null, role: 'super_admin' };
const req = {} as never;

const ctx = (extra: Record<string, unknown> = {}) => ({
  business_id: 'b1', plan: 'basico', provider: 'asaas', payment_method: 'card', provider_subscription_id: 'sub_1',
  subscription_status: 'active', subscription_cancel_at_period_end: false,
  subscription_current_period_end: null, current_period_end: null, ...extra,
});

const linhaAtiva = (extra: Record<string, unknown> = {}) => ({
  id: 'c1', business_id: 'b1', embaixador_id: null, plano: 'profissional',
  inicio: new Date('2026-12-14T12:00:00Z'), fim: new Date('2027-03-14T12:00:00Z'), motivo: 'Embaixadora aprovada',
  plano_anterior: 'basico', status_assinatura_anterior: 'active', cobranca_adiada: true, assinatura_cancelada: false,
  situacao: 'ativa', concedida_em: new Date('2026-12-14T12:00:00Z'), concedida_por: 'adm1',
  embaixador_nome: null, embaixador_apelido: null, ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  painel.linhaNegocio.mockResolvedValue({ id: 'b1', ativo: true });
  repo.ativaDoNegocio.mockResolvedValue(null);
  repo.embaixadorAprovado.mockResolvedValue(null);
  repo.conceder.mockResolvedValue(linhaAtiva());
  repo.renovar.mockResolvedValue(linhaAtiva({ id: 'c2' }));
  repo.finalizar.mockResolvedValue(linhaAtiva({ situacao: 'encerrada' }));
  billing.moverCobrancaRecorrente.mockResolvedValue(true);
  billing.cancelarCobrancasAvulsas.mockResolvedValue([]);
  asaas.cancelSubscription.mockResolvedValue(undefined);
  subs.getBusinessBillingContext.mockResolvedValue(ctx());
});

describe('conceder', () => {
  const entrada = { plano: 'profissional', prazoMeses: 3 as const, reason: 'Embaixadora aprovada' };

  it('quem já pagou o mês: começa no fim do período pago e a cobrança vai para o fim', async () => {
    const fimPago = new Date(Date.now() + 10 * DIA);
    subs.getBusinessBillingContext.mockResolvedValue(ctx({ subscription_current_period_end: fimPago }));
    await cortesiasService.conceder('b1', entrada, admin, req);

    const dados = repo.conceder.mock.calls[0][0];
    expect(dados.inicio).toEqual(fimPago);
    expect(dados.fim.getTime()).toBeGreaterThan(fimPago.getTime() + 85 * DIA);
    expect(billing.moverCobrancaRecorrente).toHaveBeenCalledWith('b1', dados.fim);
    expect(dados).toMatchObject({
      businessId: 'b1', plano: 'profissional', planoAnterior: 'basico', statusAssinaturaAnterior: 'active',
      cobrancaAdiada: true, assinaturaCancelada: false, concedidaPor: 'adm1', motivo: 'Embaixadora aprovada',
    });
    expect(estado.invalidar).toHaveBeenCalledWith('b1');
    expect(audit.logAdminAction).toHaveBeenCalledWith(expect.objectContaining({ actionType: 'CORTESIA_CONCEDIDA', targetBusinessId: 'b1' }));
  });

  it('o prazo do admin fica garantido; a concessão automática nasce conquistada e sem garantia', async () => {
    await cortesiasService.conceder('b1', entrada, admin, req);
    const manual = repo.conceder.mock.calls[0][0];
    expect(manual).toMatchObject({ garantidaAte: manual.fim, conquistadaEm: null });
    await cortesiasService.conceder('b1', { ...entrada, prazoMeses: 1 }, null, null, { automatica: true });
    expect(repo.conceder.mock.calls[1][0]).toMatchObject({ garantidaAte: null, conquistadaEm: expect.any(Date), conquistaAvisadaEm: null });
    expect(audit.logAdminAction).toHaveBeenLastCalledWith(expect.objectContaining({ actionType: 'GRATUIDADE_REATIVADA', actorUserId: null }));
  });

  it('renovar conserva a conquista e garante o novo prazo', async () => {
    const quando = new Date('2027-01-01T00:00:00Z');
    repo.ativaDoNegocio.mockResolvedValue(linhaAtiva({ conquistada_em: quando, conquista_avisada_em: quando }));
    await cortesiasService.renovar('b1', { prazoMeses: 3, reason: 'Renovação' }, admin, req);
    const nova = repo.renovar.mock.calls[0][1];
    expect(nova).toMatchObject({ garantidaAte: nova.fim, conquistadaEm: quando, conquistaAvisadaEm: quando });
  });

  it('liga ao embaixador aprovado do negócio', async () => {
    subs.getBusinessBillingContext.mockResolvedValue(ctx());
    repo.embaixadorAprovado.mockResolvedValue('emb1');
    await cortesiasService.conceder('b1', entrada, admin, req);
    expect(repo.conceder.mock.calls[0][0].embaixadorId).toBe('emb1');
  });

  it('já em cortesia: 409 sem chamar o Asaas', async () => {
    repo.ativaDoNegocio.mockResolvedValue(linhaAtiva());
    await expect(cortesiasService.conceder('b1', entrada, admin, req)).rejects.toMatchObject({ statusCode: 409, code: 'CORTESIA_ATIVA' });
    expect(billing.moverCobrancaRecorrente).not.toHaveBeenCalled();
    expect(repo.conceder).not.toHaveBeenCalled();
  });

  it('negócio bloqueado pelo admin: 409', async () => {
    painel.linhaNegocio.mockResolvedValue({ id: 'b1', ativo: false });
    await expect(cortesiasService.conceder('b1', entrada, admin, req)).rejects.toMatchObject({ code: 'NEGOCIO_BLOQUEADO' });
  });

  it('o Asaas recusou: nada grava e a falha é auditada', async () => {
    subs.getBusinessBillingContext.mockResolvedValue(ctx());
    billing.moverCobrancaRecorrente.mockRejectedValue(new Error('Asaas fora'));
    await expect(cortesiasService.conceder('b1', entrada, admin, req)).rejects.toThrow('Asaas fora');
    expect(repo.conceder).not.toHaveBeenCalled();
    expect(audit.safeLogFailure).toHaveBeenCalled();
  });

  it('sem prazo com assinatura: cancela a assinatura no Asaas', async () => {
    subs.getBusinessBillingContext.mockResolvedValue(ctx());
    await cortesiasService.conceder('b1', { ...entrada, prazoMeses: null }, admin, req);
    expect(asaas.cancelSubscription).toHaveBeenCalledWith('sub_1');
    expect(billing.moverCobrancaRecorrente).not.toHaveBeenCalled();
    expect(repo.conceder.mock.calls[0][0]).toMatchObject({ fim: null, assinaturaCancelada: true, cobrancaAdiada: false });
  });

  it('sem assinatura no Asaas: nada a adiar', async () => {
    subs.getBusinessBillingContext.mockResolvedValue(ctx({ provider_subscription_id: null, subscription_status: 'incomplete' }));
    billing.moverCobrancaRecorrente.mockResolvedValue(false);
    await cortesiasService.conceder('b1', entrada, admin, req);
    expect(repo.conceder.mock.calls[0][0]).toMatchObject({ cobrancaAdiada: false, statusAssinaturaAnterior: 'incomplete' });
  });
});

describe('conceder: cobranças em aberto', () => {
  const entrada = { plano: 'profissional', prazoMeses: 3 as const, reason: 'Embaixadora aprovada' };

  it('Pix em aberto é cancelado no Asaas antes de gravar a cortesia', async () => {
    subs.getBusinessBillingContext.mockResolvedValue(ctx({ payment_method: 'pix', provider_subscription_id: null }));
    billing.moverCobrancaRecorrente.mockResolvedValue(false);
    billing.cancelarCobrancasAvulsas.mockResolvedValue(['pay_pix']);
    await cortesiasService.conceder('b1', entrada, admin, req);
    expect(billing.cancelarCobrancasAvulsas).toHaveBeenCalledWith('b1');
    expect(billing.cancelarCobrancasAvulsas.mock.invocationCallOrder[0]).toBeLessThan(repo.conceder.mock.invocationCallOrder[0]);
    expect(audit.logAdminAction).toHaveBeenCalledWith(expect.objectContaining({
      details: expect.objectContaining({ cobrancasCanceladas: ['pay_pix'] }),
    }));
  });

  it('o Asaas recusou cancelar o Pix: nada grava', async () => {
    billing.cancelarCobrancasAvulsas.mockRejectedValue(new Error('Asaas fora'));
    await expect(cortesiasService.conceder('b1', entrada, admin, req)).rejects.toThrow('Asaas fora');
    expect(repo.conceder).not.toHaveBeenCalled();
  });

  it('cartão em atraso com a cobrança adiada volta como ativo no fim', async () => {
    subs.getBusinessBillingContext.mockResolvedValue(ctx({ subscription_status: 'past_due' }));
    await cortesiasService.conceder('b1', entrada, admin, req);
    expect(repo.conceder.mock.calls[0][0].statusAssinaturaAnterior).toBe('active');
  });

  it('assinatura que o Asaas não tem mais (404) conta como cancelada', async () => {
    asaas.cancelSubscription.mockRejectedValue(Object.assign(new Error('x'), { statusCode: 404 }));
    await cortesiasService.conceder('b1', { ...entrada, prazoMeses: null }, admin, req);
    expect(repo.conceder.mock.calls[0][0].assinaturaCancelada).toBe(true);
  });
});

describe('negócio bloqueado pelo admin', () => {
  it('renovar e encerrar: 409 sem chamar o Asaas nem gravar', async () => {
    repo.ativaDoNegocio.mockResolvedValue(linhaAtiva());
    painel.linhaNegocio.mockResolvedValue({ id: 'b1', ativo: false });
    await expect(cortesiasService.renovar('b1', { prazoMeses: 3, reason: 'Trouxe 3 pagantes' }, admin, req)).rejects.toMatchObject({ code: 'NEGOCIO_BLOQUEADO' });
    await expect(cortesiasService.encerrar('b1', { reason: 'Saiu do programa' }, admin, req)).rejects.toMatchObject({ code: 'NEGOCIO_BLOQUEADO' });
    expect(billing.moverCobrancaRecorrente).not.toHaveBeenCalled();
    expect(repo.renovar).not.toHaveBeenCalled();
    expect(repo.finalizar).not.toHaveBeenCalled();
  });
});

describe('renovar', () => {
  it('mês pago depois do fim da cortesia não se perde: o novo período começa quando ele acaba', async () => {
    repo.ativaDoNegocio.mockResolvedValue(linhaAtiva());
    subs.getBusinessBillingContext.mockResolvedValue(ctx({ subscription_current_period_end: new Date('2027-04-14T12:00:00Z') }));
    await cortesiasService.renovar('b1', { prazoMeses: 3, reason: 'Trouxe 3 pagantes' }, admin, req);
    expect(repo.renovar.mock.calls[0][1].inicio).toEqual(new Date('2027-04-14T12:00:00Z'));
  });

  it('o novo período começa no fim do atual e herda plano e flags', async () => {
    const atual = linhaAtiva();
    repo.ativaDoNegocio.mockResolvedValue(atual);
    subs.getBusinessBillingContext.mockResolvedValue(ctx());
    await cortesiasService.renovar('b1', { prazoMeses: 3, reason: 'Trouxe 3 pagantes' }, admin, req);
    const [anteriorId, nova] = repo.renovar.mock.calls[0];
    expect(anteriorId).toBe('c1');
    expect(nova.inicio).toEqual(atual.fim);
    expect(nova.fim).toEqual(new Date('2027-06-14T12:00:00Z'));
    expect(nova).toMatchObject({ plano: 'profissional', planoAnterior: 'basico', statusAssinaturaAnterior: 'active', cobrancaAdiada: true });
    expect(billing.moverCobrancaRecorrente).toHaveBeenCalledWith('b1', nova.fim);
    expect(audit.logAdminAction).toHaveBeenCalledWith(expect.objectContaining({ actionType: 'CORTESIA_RENOVADA' }));
  });

  it('sem cortesia ativa: 409', async () => {
    await expect(cortesiasService.renovar('b1', { prazoMeses: 3, reason: 'Trouxe 3 pagantes' }, admin, req))
      .rejects.toMatchObject({ code: 'SEM_CORTESIA' });
  });

  it('assinatura já cancelada na concessão: renovar não chama o Asaas', async () => {
    repo.ativaDoNegocio.mockResolvedValue(linhaAtiva({ cobranca_adiada: false, assinatura_cancelada: true }));
    subs.getBusinessBillingContext.mockResolvedValue(ctx({ provider_subscription_id: null }));
    await cortesiasService.renovar('b1', { prazoMeses: 6, reason: 'Trouxe 3 pagantes' }, admin, req);
    expect(billing.moverCobrancaRecorrente).not.toHaveBeenCalled();
    expect(asaas.cancelSubscription).not.toHaveBeenCalled();
  });
});

describe('encerrar', () => {
  it('com dias já pagos, a cobrança volta para o fim do período pago, não para hoje', async () => {
    repo.ativaDoNegocio.mockResolvedValue(linhaAtiva());
    const fimPago = new Date(Date.now() + 20 * DIA);
    subs.getBusinessBillingContext.mockResolvedValue(ctx({ plan: 'profissional', subscription_current_period_end: fimPago }));
    await cortesiasService.encerrar('b1', { reason: 'Saiu do programa' }, admin, req);
    expect(billing.moverCobrancaRecorrente).toHaveBeenCalledWith('b1', fimPago);
  });

  it('cobrança adiada volta para hoje antes de gravar', async () => {
    repo.ativaDoNegocio.mockResolvedValue(linhaAtiva());
    const ordem: string[] = [];
    billing.moverCobrancaRecorrente.mockImplementation(async () => { ordem.push('asaas'); return true; });
    repo.finalizar.mockImplementation(async () => { ordem.push('banco'); return linhaAtiva({ situacao: 'encerrada' }); });
    await cortesiasService.encerrar('b1', { reason: 'Saiu do programa' }, admin, req);
    expect(ordem).toEqual(['asaas', 'banco']);
    const quando = billing.moverCobrancaRecorrente.mock.calls[0][1] as Date;
    expect(Math.abs(quando.getTime() - Date.now())).toBeLessThan(60_000);
    expect(repo.finalizar).toHaveBeenCalledWith('c1', 'encerrada', 'adm1');
    expect(audit.logAdminAction).toHaveBeenCalledWith(expect.objectContaining({ actionType: 'CORTESIA_ENCERRADA' }));
  });

  it('assinatura cancelada na concessão: não chama o Asaas', async () => {
    repo.ativaDoNegocio.mockResolvedValue(linhaAtiva({ cobranca_adiada: false, assinatura_cancelada: true, fim: null }));
    await cortesiasService.encerrar('b1', { reason: 'Saiu do programa' }, admin, req);
    expect(billing.moverCobrancaRecorrente).not.toHaveBeenCalled();
    expect(repo.finalizar).toHaveBeenCalled();
  });

  it('sem cortesia ativa: 409', async () => {
    await expect(cortesiasService.encerrar('b1', { reason: 'Saiu do programa' }, admin, req)).rejects.toMatchObject({ code: 'SEM_CORTESIA' });
  });
});

describe('vencerExpiradas', () => {
  it('vence as expiradas e audita cada uma', async () => {
    repo.expiradas.mockResolvedValue([linhaAtiva(), linhaAtiva({ id: 'c9', business_id: 'b9' })]);
    repo.finalizar.mockResolvedValueOnce(linhaAtiva({ situacao: 'vencida' })).mockResolvedValueOnce(linhaAtiva({ id: 'c9', business_id: 'b9' }));
    expect(await cortesiasService.vencerExpiradas()).toBe(2);
    expect(repo.finalizar).toHaveBeenCalledWith('c1', 'vencida', null);
    expect(estado.invalidar).toHaveBeenCalledWith('b9');
    expect(audit.logAdminAction).toHaveBeenCalledWith(expect.objectContaining({ actionType: 'CORTESIA_VENCIDA' }));
  });

  it('não vence as que a rotina da gratuidade não conferiu', async () => {
    repo.expiradas.mockResolvedValue([linhaAtiva()]);
    expect(await cortesiasService.vencerExpiradas(new Date(), new Set(['c1']))).toBe(0);
    expect(repo.finalizar).not.toHaveBeenCalled();
  });

  it('já vencida por outra execução (ou encerrada): não conta nem audita', async () => {
    repo.expiradas.mockResolvedValue([linhaAtiva()]);
    repo.finalizar.mockResolvedValue(null);
    expect(await cortesiasService.vencerExpiradas()).toBe(0);
    expect(audit.logAdminAction).not.toHaveBeenCalled();
  });
});
