import { vi, describe, it, expect, beforeEach } from 'vitest';

const db = vi.hoisted(() => ({
  $queryRaw: vi.fn().mockResolvedValue([]),
  $executeRaw: vi.fn().mockResolvedValue(0),
  business: { findMany: vi.fn().mockResolvedValue([]) },
}));
const estado = vi.hoisted(() => ({ doNegocio: vi.fn(), invalidar: vi.fn() }));

vi.mock('../config/prisma.js', () => ({ prisma: db }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({ estadoContaService: estado }));
vi.mock('../utils/logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const { subscriptionRepository } = await import('../repositories/subscriptionRepository.js');
const { planChangeRepository } = await import('../modules/billing/planChange.repository.js');
const { semCortesia } = await import('../modules/cortesias/semCortesia.middleware.js');

/** Texto do SQL de uma chamada (Prisma.sql ou template literal). */
const sqlDe = (arg: unknown): string => {
  const a = arg as { strings?: readonly string[] } & readonly string[];
  return (a.strings ?? a).join('?');
};

beforeEach(() => vi.clearAllMocks());

describe('rotinas de cobrança ignoram quem está em cortesia', () => {
  it('Pix vencido não expira durante a cortesia', async () => {
    await subscriptionRepository.expireOneTimeSubscriptions();
    expect(sqlDe(db.$queryRaw.mock.calls[0][0])).toContain('cortesia_id IS NULL');
  });

  it('webhook do Asaas não troca o plano da cortesia', async () => {
    await subscriptionRepository.updateSubscriptionState('b1', { plan: 'basico' } as never);
    expect(sqlDe(db.$queryRaw.mock.calls[0][0])).toMatch(/plan = CASE WHEN cortesia_id IS NULL/);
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
    const erro = await chamar({ tipo: 'ativa', cortesia: { fim: new Date('2027-04-10T12:00:00Z'), diasRestantes: 90 } });
    expect(erro).toMatchObject({ statusCode: 409, code: 'EM_CORTESIA', message: 'Você está em cortesia até 10/04/2027.' });
  });

  it('cortesia sem prazo', async () => {
    const erro = await chamar({ tipo: 'ativa', cortesia: { fim: null, diasRestantes: null } });
    expect(erro).toMatchObject({ code: 'EM_CORTESIA', message: 'Você está em cortesia sem prazo.' });
  });

  it('fora da cortesia segue', async () => {
    expect(await chamar({ tipo: 'ativa' })).toBeUndefined();
    expect(await chamar({ tipo: 'bloqueada', motivo: 'cobranca' })).toBeUndefined();
  });
});

describe('rotas do dono', () => {
  it('checkout, cancelar, reativar e trocar plano passam pelo semCortesia', async () => {
    const { default: router } = await import('../modules/billing/billing.routes.js');
    const protegidas = (router as unknown as { stack: { route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] } }[] }).stack
      .filter((l) => l.route?.stack.some((s) => s.handle === semCortesia))
      .map((l) => `${Object.keys(l.route!.methods)[0].toUpperCase()} ${l.route!.path}`);
    expect(protegidas.sort()).toEqual([
      'POST /cancel', 'POST /change-plan', 'POST /change-plan/preview', 'POST /checkout/session', 'POST /reactivate',
    ]);
  });
});
