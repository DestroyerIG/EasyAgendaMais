import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

const repo = vi.hoisted(() => ({ doNegocio: vi.fn(), listarDoNegocio: vi.fn(), estornar: vi.fn() }));
const asaas = vi.hoisted(() => ({ estornarParcelamento: vi.fn(), estornarCobranca: vi.fn(), statusDasParcelas: vi.fn(), getPayment: vi.fn() }));
const subs = vi.hoisted(() => ({ getBusinessBillingContext: vi.fn(), mesclarMetadataCobranca: vi.fn() }));
const audit = vi.hoisted(() => ({ logAdminAction: vi.fn(), safeLogFailure: vi.fn() }));
const estado = vi.hoisted(() => ({ invalidar: vi.fn() }));
const papel = vi.hoisted(() => ({ atual: 'platform_admin' }));

vi.mock('../config/prisma.js', () => ({ prisma: {} }));
vi.mock('../modules/anual/anual.repository.js', () => ({ anualRepository: repo }));
vi.mock('../integrations/asaas/service.js', () => ({ asaasService: asaas }));
vi.mock('../repositories/subscriptionRepository.js', () => ({ subscriptionRepository: subs }));
vi.mock('../services/auditLogService.js', () => ({ auditLogService: audit }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({ estadoContaService: estado }));
vi.mock('../middleware/auth.js', () => ({
  authMiddleware: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as unknown as { user: unknown }).user = { userId: 'u1', businessId: null, role: papel.atual };
    next();
  },
}));

const router = (await import('../routes/admin.js')).default;
const { errorHandler } = await import('../middleware/errorHandler.js');
const { AppError } = await import('../utils/errors.js');
const supertest = (await import('supertest')).default;
const app = express();
app.use(express.json());
app.use('/api/v1/admin', router);
app.use(errorHandler);
const request = supertest(app);

const ID = '11111111-1111-4111-8111-111111111111';
const [BASE, UP, NOVO] = ['2', '3', '4'].map((n) => `${n.repeat(8)}-2222-4222-8222-222222222222`) as [string, string, string];
const dias = (n: number) => new Date(Date.now() + n * 86_400_000);
const FIM = dias(360);
const contrato = (id: string, extra: Record<string, unknown> = {}) => ({
  id, businessId: ID, plano: 'basico', finalidade: 'compra', status: 'pago', valorTotal: 478.8, pagoEm: dias(-5), fim: FIM,
  providerPaymentId: `pay_${id[0]}`, providerInstallmentId: `ins_${id[0]}`, ...extra,
});
const estornar = (contratoId: string, extra: Record<string, unknown> = {}) =>
  request.post(`/api/v1/admin/subscriptions/${ID}/anual/${contratoId}/estornar`).send({ confirmation: 'CONFIRM', reason: 'Desistiu em 5 dias', ...extra });
const com = (...cs: ReturnType<typeof contrato>[]) => {
  repo.doNegocio.mockImplementation(async (_n: string, id: string) => cs.find((c) => c.id === id) ?? null);
  repo.listarDoNegocio.mockResolvedValue(cs);
};

beforeEach(() => {
  vi.resetAllMocks();
  papel.atual = 'platform_admin';
  asaas.statusDasParcelas.mockResolvedValue(['CONFIRMED', 'CONFIRMED']);
  asaas.getPayment.mockResolvedValue({ status: 'CONFIRMED' });
});

describe('POST /admin/subscriptions/:id/anual/:contratoId/estornar', () => {
  it('pede o estorno do parcelamento e não muda a conta: quem muda é o aviso do Asaas', async () => {
    com(contrato(BASE));
    const res = await estornar(BASE);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ contratos: [BASE], valor: 478.8 });
    expect(asaas.estornarParcelamento).toHaveBeenCalledWith('ins_2');
    expect(repo.estornar).not.toHaveBeenCalled();
    expect(audit.logAdminAction).toHaveBeenCalledWith(expect.objectContaining({
      actionType: 'ANUAL_REFUND_REQUESTED', targetBusinessId: ID,
      details: expect.objectContaining({ contratos: [BASE], valor: 478.8, reason: 'Desistiu em 5 dias', foraDoPrazo: false }),
    }));
  });

  it('à vista ou no Pix estorna a cobrança', async () => {
    com(contrato(BASE, { providerInstallmentId: null }));
    expect((await estornar(BASE)).status).toBe(200);
    expect(asaas.estornarCobranca).toHaveBeenCalledWith('pay_2');
    expect(asaas.estornarParcelamento).not.toHaveBeenCalled();
  });

  it('depois de 7 dias, só com a confirmação de fora do prazo', async () => {
    com(contrato(BASE, { pagoEm: dias(-8) }));
    const recusa = await estornar(BASE);
    expect([recusa.status, recusa.body.error?.code ?? recusa.body.code]).toEqual([409, 'FORA_DO_PRAZO']);
    expect(asaas.estornarParcelamento).not.toHaveBeenCalled();
    expect((await estornar(BASE, { foraDoPrazo: true })).status).toBe(200);
  });

  it('com upgrade pago no mesmo ano, estorna os dois, o upgrade primeiro', async () => {
    com(contrato(BASE), contrato(UP, { finalidade: 'upgrade', valorTotal: 400, pagoEm: dias(-2) }));
    const res = await estornar(BASE);
    expect(res.body.data).toEqual({ contratos: [UP, BASE], valor: 878.8 });
    expect(asaas.estornarParcelamento.mock.calls).toEqual([['ins_3'], ['ins_2']]);
  });

  it('upgrade que saiu sem cobrança é desfeito aqui mesmo', async () => {
    com(contrato(BASE), contrato(UP, { finalidade: 'upgrade', valorTotal: 0, pagoEm: dias(-2), providerPaymentId: null, providerInstallmentId: null }));
    expect((await estornar(BASE)).status).toBe(200);
    expect(repo.estornar.mock.calls).toEqual([[UP]]);
    expect(asaas.estornarParcelamento.mock.calls).toEqual([['ins_2']]);
  });

  it('com um ano ou um upgrade mais novo pago, pede para começar por ele', async () => {
    com(contrato(BASE), contrato(NOVO, { finalidade: 'renovacao', pagoEm: dias(-1), fim: dias(725) }));
    const res = await estornar(BASE);
    expect([res.status, res.body.error?.code ?? res.body.code]).toEqual([409, 'ESTORNE_O_MAIS_RECENTE']);
    com(contrato(UP, { finalidade: 'upgrade' }), contrato(NOVO, { finalidade: 'upgrade', pagoEm: dias(-1) }));
    expect((await estornar(UP)).status).toBe(409);
    expect(asaas.estornarParcelamento).not.toHaveBeenCalled();
  });

  it('repetido depois de uma falha no meio: não pede de novo o que o Asaas já devolveu', async () => {
    com(contrato(BASE), contrato(UP, { finalidade: 'upgrade', pagoEm: dias(-2) }));
    asaas.statusDasParcelas.mockImplementation(async (id: string) => (id === 'ins_3' ? ['REFUNDED', 'REFUNDED'] : ['CONFIRMED']));
    expect((await estornar(BASE)).status).toBe(200);
    expect(asaas.estornarParcelamento.mock.calls).toEqual([['ins_2']]);
  });

  it('upgrade que não teve efeito é devolvido sozinho, mesmo com um ano mais novo, e não trava os outros', async () => {
    const semEfeito = contrato(UP, { finalidade: 'upgrade', fim: null, estadoAnterior: null });
    com(semEfeito, contrato(NOVO, { finalidade: 'renovacao', pagoEm: dias(-1), fim: dias(725) }));
    expect((await estornar(UP)).body.data.contratos).toEqual([UP]);
    com(contrato(BASE, { finalidade: 'upgrade' }), { ...semEfeito, pagoEm: dias(-1) });
    expect((await estornar(BASE)).body.data.contratos).toEqual([BASE]);
  });

  it('falha entre os dois estornos: diz o que já saiu, na tela e na auditoria', async () => {
    com(contrato(BASE), contrato(UP, { finalidade: 'upgrade', valorTotal: 400, pagoEm: dias(-2) }));
    asaas.estornarParcelamento.mockImplementation(async (id: string) => {
      if (id === 'ins_2') throw new AppError('Saldo insuficiente.', 400, 'ASAAS_API_ERROR');
    });
    const res = await estornar(BASE);
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toMatch(/mudança de plano já foi pedida.*Saldo insuficiente/);
    expect(audit.safeLogFailure).toHaveBeenCalledWith(expect.objectContaining({
      details: expect.objectContaining({ pedidos: [UP], valorPedido: 400, falhou: BASE }),
    }));
  });

  it('estorno do ano recusado: o upgrade sem cobrança continua valendo', async () => {
    com(contrato(BASE), contrato(UP, { finalidade: 'upgrade', valorTotal: 0, pagoEm: dias(-2), providerPaymentId: null, providerInstallmentId: null }));
    asaas.estornarParcelamento.mockRejectedValue(new AppError('Saldo insuficiente.', 400, 'ASAAS_API_ERROR'));
    expect((await estornar(BASE)).status).toBe(400);
    expect(repo.estornar).not.toHaveBeenCalled();
  });

  it('o Asaas já devolveu e o aviso se perdeu: desfaz o ano aqui', async () => {
    com(contrato(BASE));
    asaas.statusDasParcelas.mockResolvedValue(['REFUNDED', 'REFUNDED']);
    expect((await estornar(BASE)).status).toBe(200);
    expect(asaas.estornarParcelamento).not.toHaveBeenCalled();
    expect(repo.estornar).toHaveBeenCalledWith(BASE);
  });

  it('contrato de outro negócio, não pago ou já estornado', async () => {
    com();
    expect((await estornar(BASE)).status).toBe(404);
    com(contrato(BASE, { status: 'estornado' }));
    const res = await estornar(BASE);
    expect([res.status, res.body.error?.code ?? res.body.code]).toEqual([409, 'CONTRATO_NAO_PAGO']);
  });

  it('recusa do Asaas (saldo insuficiente) chega na tela e fica na auditoria', async () => {
    com(contrato(BASE));
    asaas.estornarParcelamento.mockRejectedValue(new AppError('Saldo insuficiente para o estorno.', 400, 'ASAAS_API_ERROR'));
    const res = await estornar(BASE);
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('Saldo insuficiente');
    expect(audit.safeLogFailure).toHaveBeenCalledWith(expect.objectContaining({ actionType: 'ANUAL_REFUND_REQUESTED' }));
    expect(audit.logAdminAction).not.toHaveBeenCalled();
  });

  it('exige motivo, confirmação e ser da plataforma', async () => {
    com(contrato(BASE));
    expect((await estornar(BASE, { reason: undefined })).status).toBe(400);
    expect((await estornar(BASE, { confirmation: 'sim' })).status).toBe(400);
    papel.atual = 'tenant_admin';
    expect((await estornar(BASE)).status).toBe(403);
    expect(asaas.estornarParcelamento).not.toHaveBeenCalled();
  });
});

describe('PATCH /admin/subscriptions/:id/valor-anual-salao', () => {
  const definir = (b: Record<string, unknown>) => request.patch(`/api/v1/admin/subscriptions/${ID}/valor-anual-salao`).send({ confirmation: 'CONFIRM', reason: 'Combinado por e-mail', ...b });

  it('grava o valor do ano e registra na auditoria', async () => {
    subs.getBusinessBillingContext.mockResolvedValue({ id: ID, plan: 'premium', metadata: { valorAnualCombinado: 1500 } });
    const res = await definir({ valor: 1999.9 });
    expect([res.status, res.body.data]).toEqual([200, { tenantId: ID, valorAnualSalao: 1999.9 }]);
    expect(subs.mesclarMetadataCobranca).toHaveBeenCalledWith(ID, { valorAnualCombinado: 1999.9 });
    expect(audit.logAdminAction).toHaveBeenCalledWith(expect.objectContaining({
      actionType: 'SALAO_ANNUAL_VALUE_SET', details: expect.objectContaining({ valor: 1999.9, valorAnterior: 1500 }),
    }));
  });

  it('recusa valor fora da faixa e negócio inexistente', async () => {
    expect((await definir({ valor: 0 })).status).toBe(400);
    expect((await definir({ valor: 10.999 })).status).toBe(400);
    subs.getBusinessBillingContext.mockResolvedValue(null);
    expect((await definir({ valor: 1999 })).status).toBe(404);
    expect(subs.mesclarMetadataCobranca).not.toHaveBeenCalled();
  });
});
