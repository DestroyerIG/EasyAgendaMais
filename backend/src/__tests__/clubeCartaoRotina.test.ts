import { describe, it, expect, vi, beforeEach } from 'vitest';

// O que muda no clube para o contrato no cartão: cobrança do ciclo sem Pix, cancelamento da assinatura e a rotina do cartão.
const db = vi.hoisted(() => ({
  clubeContrato: { update: vi.fn(), updateMany: vi.fn() },
  clubeCobranca: { create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
}));
vi.mock('../config/prisma.js', () => ({ prisma: db }));

const repo = vi.hoisted(() => ({
  data: (d: string) => new Date(`${d}T00:00:00Z`),
  transacao: vi.fn(), travarContrato: vi.fn(), buscarContrato: vi.fn(), negocioParaPix: vi.fn(),
  negociosComContratos: vi.fn(), clubesARenovar: vi.fn(), marcarAtraso: vi.fn(), expirarPacotes: vi.fn(), adesoesVencidas: vi.fn(),
  usosNoCiclo: vi.fn(),
}));
vi.mock('../modules/clube/clube.repository.js', () => ({ clubeRepository: repo, POR_PAGINA: 20 }));
vi.mock('../services/scheduleSettingsService.js', () => ({ getBusinessScheduleSettings: async () => ({ timezone: 'America/Sao_Paulo' }) }));
const fila = vi.hoisted(() => ({ enfileirar: vi.fn() }));
vi.mock('../modules/whatsappFila/fila.service.js', () => ({ filaEnvios: fila }));
vi.mock('../modules/notifications/notifications.service.js', () => ({ notificationsService: { notify: async () => undefined } }));

const cartao = vi.hoisted(() => ({ cancelarAssinatura: vi.fn(), rotinaCartao: vi.fn() }));
vi.mock('../modules/clube/clubeCartao.service.js', async (orig) => ({
  ...(await orig<typeof import('../modules/clube/clubeCartao.service.js')>()),
  clubeCartaoService: cartao,
}));

const { clubeService } = await import('../modules/clube/clube.service.js');

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const contratoRow = (over: Record<string, unknown> = {}) => ({
  id: 'ct1', tipo: 'clube', status: 'ativo', origem: 'publico', preco: '89.90', valorSessao: '22.47', sessoesPorCiclo: 4,
  intervaloMinimoDias: 0, totalSessoes: null, sessoesUsadas: 0, validadeDias: null, ativadoEm: d('2026-12-10'),
  cicloInicio: d('2026-12-10'), cicloFim: d('2027-01-09'), validoAte: null, cancelaEm: null, canceladoEm: null,
  createdAt: new Date('2026-12-10T12:00:00Z'), ofertaId: 'of1', clientId: 'c1', businessId: 'b1',
  formaCobranca: 'cartao', assinaturaGatewayId: 'pre_1', assinaturaStatus: 'authorized',
  oferta: { id: 'of1', nome: 'Clube Barba', descontoExtrasPct: '0', faltaDebita: false },
  client: { id: 'c1', name: 'Ana', phone: '5583999990000' }, cobrancas: [], ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-06T12:00:00-03:00'));
  repo.transacao.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
  repo.negocioParaPix.mockResolvedValue({ id: 'b1', name: 'Barbearia Norte', pixKey: 'pix@norte.com', pixKeyType: 'email' });
  repo.negociosComContratos.mockResolvedValue([{ businessId: 'b1' }]);
  repo.clubesARenovar.mockResolvedValue([]);
  repo.marcarAtraso.mockResolvedValue([]);
  repo.expirarPacotes.mockResolvedValue(0);
  repo.adesoesVencidas.mockResolvedValue([]);
  repo.usosNoCiclo.mockResolvedValue(new Map());
  repo.buscarContrato.mockResolvedValue(contratoRow());
  db.clubeCobranca.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'cb1', ...data }));
  db.clubeContrato.updateMany.mockResolvedValue({ count: 1 });
  fila.enfileirar.mockResolvedValue([]);
  cartao.cancelarAssinatura.mockResolvedValue(true);
  cartao.rotinaCartao.mockResolvedValue({ planoB: 0 });
});

describe('cobrança do ciclo', () => {
  it('no cartão: cria a cobrança sem Pix e não manda WhatsApp', async () => {
    repo.clubesARenovar.mockResolvedValue([contratoRow()]);
    const r = await clubeService.rotina();
    expect(db.clubeCobranca.create).toHaveBeenCalledWith({ data: expect.objectContaining({ competencia: d('2027-01-10'), pixCopiaCola: null }) });
    expect(fila.enfileirar).not.toHaveBeenCalled();
    expect(r.cobrancas).toBe(1);
  });

  it('no Pix: igual a hoje, com Pix e WhatsApp', async () => {
    repo.clubesARenovar.mockResolvedValue([contratoRow({ formaCobranca: 'pix', assinaturaGatewayId: null })]);
    await clubeService.rotina();
    const data = db.clubeCobranca.create.mock.calls[0]![0].data as { pixCopiaCola: string };
    expect(data.pixCopiaCola).toMatch(/^000201/);
    expect(fila.enfileirar).toHaveBeenCalledTimes(1);
  });

  it('a rotina roda a parte do cartão de cada negócio, com a data de hoje', async () => {
    await clubeService.rotina();
    expect(cartao.rotinaCartao).toHaveBeenCalledWith('b1', '2027-01-06');
  });

  it('falha na parte do cartão não derruba o resto', async () => {
    cartao.rotinaCartao.mockRejectedValue(new Error('fora do ar'));
    repo.clubesARenovar.mockResolvedValue([contratoRow()]);
    await expect(clubeService.rotina()).resolves.toMatchObject({ cobrancas: 1 });
  });
});

describe('cancelamento', () => {
  it('a dona cancela: a assinatura é cancelada no Mercado Pago', async () => {
    await clubeService.cancelar('b1', 'ct1');
    expect(db.clubeContrato.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'cancelado' }) }));
    expect(cartao.cancelarAssinatura).toHaveBeenCalledWith('b1', 'pre_1');
  });

  it('se o Mercado Pago falhar, o cancelamento do contrato vale assim mesmo', async () => {
    cartao.cancelarAssinatura.mockResolvedValue(false);
    await expect(clubeService.cancelar('b1', 'ct1')).resolves.toBeTruthy();
  });

  it('assinatura já cancelada: não chama o Mercado Pago', async () => {
    repo.buscarContrato.mockResolvedValue(contratoRow({ assinaturaStatus: 'cancelled' }));
    await clubeService.cancelar('b1', 'ct1');
    expect(cartao.cancelarAssinatura).not.toHaveBeenCalled();
  });

  it('adesão no cartão vencida: cancela também a assinatura pendente', async () => {
    repo.adesoesVencidas.mockResolvedValue([{ id: 'ct9', assinaturaGatewayId: 'pre_9' }, { id: 'ct8', assinaturaGatewayId: null }]);
    await clubeService.rotina();
    expect(cartao.cancelarAssinatura).toHaveBeenCalledTimes(1);
    expect(cartao.cancelarAssinatura).toHaveBeenCalledWith('b1', 'pre_9');
  });
});
