import { vi, describe, it, expect, beforeEach } from 'vitest';

const db = vi.hoisted(() => ({
  $queryRaw: vi.fn().mockResolvedValue([]),
  $executeRaw: vi.fn().mockResolvedValue(0),
  business: { findMany: vi.fn().mockResolvedValue([]), findUnique: vi.fn(), update: vi.fn() },
  cortesia: { update: vi.fn() },
  $transaction: vi.fn(),
}));
const estado = vi.hoisted(() => ({ doNegocio: vi.fn(), invalidar: vi.fn() }));

vi.mock('../config/prisma.js', () => ({ prisma: db }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({ estadoContaService: estado }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const { subscriptionRepository } = await import('../repositories/subscriptionRepository.js');
const { cortesiasRepository } = await import('../modules/cortesias/cortesias.repository.js');
const { planChangeRepository } = await import('../modules/billing/planChange.repository.js');
const { semCortesia } = await import('../modules/cortesias/semCortesia.middleware.js');
const { default: router } = await import('../modules/billing/billing.routes.js');

/** Texto do SQL de uma chamada (Prisma.sql ou template literal). */
const sqlDe = (arg: unknown): string => {
  const a = arg as { strings?: readonly string[] } & readonly string[];
  return (a.strings ?? a).join('?');
};

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
});

describe('rotinas de cobrança ignoram quem está em cortesia', () => {
  it('Pix vencido não expira durante a cortesia', async () => {
    await subscriptionRepository.expireOneTimeSubscriptions();
    expect(sqlDe(db.$queryRaw.mock.calls[0][0])).toContain('cortesia_id IS NULL');
  });

  it('webhook do Asaas não troca o plano da cortesia', async () => {
    await subscriptionRepository.updateSubscriptionState('b1', { plan: 'basico' } as never);
    expect(sqlDe(db.$queryRaw.mock.calls[0][0])).toMatch(/plan = CASE WHEN cortesia_id IS NULL/);
  });

  it('webhook do Asaas não troca o status durante a cortesia: guarda na cortesia para o fim', async () => {
    await subscriptionRepository.updateSubscriptionState('b1', { plan: 'basico', subscriptionStatus: 'past_due' } as never);
    const sql = sqlDe(db.$queryRaw.mock.calls[0][0]);
    expect(sql).toMatch(/subscription_status = CASE WHEN cortesia_id IS NULL/);
    expect(sql).toMatch(/UPDATE cortesias[\s\S]*status_assinatura_anterior = COALESCE/);
  });

  it('downgrade agendado igual ao plano da cortesia continua na fila', async () => {
    await subscriptionRepository.updateSubscriptionState('b1', { subscriptionStatus: 'active' } as never);
    expect(sqlDe(db.$queryRaw.mock.calls[0][0])).toMatch(/plano_agendado = COALESCE\(\?::text, CASE WHEN cortesia_id IS NULL THEN plan END\)/);
  });

  it('upgrade pago durante a cortesia vale no fim dela', async () => {
    db.business.findUnique.mockResolvedValue({ cortesiaId: 'c1' });
    await planChangeRepository.aplicarPlano('b1', 'profissional');
    expect(db.cortesia.update).toHaveBeenCalledWith({ where: { id: 'c1' }, data: expect.objectContaining({ planoAnterior: 'profissional' }) });
    expect(db.business.update.mock.calls[0][0].data).not.toHaveProperty('plan');
  });

  it('downgrade agendado espera a cortesia acabar', async () => {
    await planChangeRepository.downgradesVencidos(new Date());
    expect(db.business.findMany.mock.calls[0][0].where).toMatchObject({ cortesiaId: null });
  });

  it('teste grátis vencido não vira incomplete durante a cortesia', async () => {
    await subscriptionRepository.expirarTestesGratuitos();
    expect(sqlDe(db.$executeRaw.mock.calls[0][0])).toContain('cortesia_id IS NULL');
  });
});

describe('semCortesia', () => {
  const chamar = async (estadoConta: unknown) => {
    estado.doNegocio.mockResolvedValue(estadoConta);
    const next = vi.fn();
    await semCortesia({ user: { businessId: 'b1' } } as never, {} as never, next);
    return next.mock.calls[0]?.[0];
  };

  it('em cortesia: 409 EM_CORTESIA com a data', async () => {
    const erro = await chamar({ tipo: 'ativa', cortesia: { fim: new Date('2027-04-10T12:00:00Z'), diasRestantes: 90, cobrancaVolta: true } });
    expect(erro).toMatchObject({ statusCode: 409, code: 'EM_CORTESIA', message: 'Você está em cortesia até 10/04/2027.' });
  });

  it('cortesia sem prazo', async () => {
    const erro = await chamar({ tipo: 'ativa', cortesia: { fim: null, diasRestantes: null } });
    expect(erro).toMatchObject({ code: 'EM_CORTESIA', message: 'Você está em cortesia sem prazo.' });
  });

  it('gratuidade automática explica a regra, sem data', async () => {
    const erro = await chamar({ tipo: 'ativa', cortesia: { fim: null, diasRestantes: null, gratuidade: 'automatica' } });
    expect(erro).toMatchObject({ message: 'Seu plano está grátis enquanto você tiver 3 indicados ativos.' });
  });

  it('fora da cortesia segue', async () => {
    expect(await chamar({ tipo: 'ativa' })).toBeUndefined();
    expect(await chamar({ tipo: 'bloqueada', motivo: 'cobranca' })).toBeUndefined();
  });
});

describe('rotas do dono', () => {
  it('checkout, cancelar, reativar e trocar plano passam pelo semCortesia', async () => {
    const protegidas = (router as unknown as { stack: { route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] } }[] }).stack
      .filter((l) => l.route?.stack.some((s) => s.handle === semCortesia))
      .map((l) => `${Object.keys(l.route!.methods)[0].toUpperCase()} ${l.route!.path}`);
    expect(protegidas.sort()).toEqual([
      'DELETE /change-plan', 'POST /cancel', 'POST /change-plan', 'POST /change-plan/preview', 'POST /checkout/session', 'POST /reactivate',
    ]);
  });
});

describe('finalizar', () => {
  const linha = (extra: Record<string, unknown> = {}) => ({
    id: 'c1', business_id: 'b1', plano_anterior: 'basico', status_assinatura_anterior: 'active',
    cobranca_adiada: false, assinatura_cancelada: false, ...extra,
  });
  const gravado = async (c: Record<string, unknown>, negocio: Record<string, unknown>) => {
    db.$queryRaw.mockResolvedValueOnce([{ id: 'c1' }]).mockResolvedValueOnce([linha(c)]).mockResolvedValueOnce([negocio]);
    await cortesiasRepository.finalizar('c1', 'encerrada', null);
    return (db.$executeRaw.mock.calls[0][0] as { values: unknown[] }).values;
  };

  it('Pix com dias pagos continua ativo; sem dias pagos pede assinatura', async () => {
    expect(await gravado({}, { cancelada: true, pago_ate: new Date(Date.now() + 864e5) })).toContain('active');
    vi.clearAllMocks();
    expect(await gravado({}, { cancelada: true, pago_ate: new Date(Date.now() - 864e5) })).toContain('incomplete');
  });
});
