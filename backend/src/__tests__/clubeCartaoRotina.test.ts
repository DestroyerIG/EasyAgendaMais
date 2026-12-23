import { describe, it, expect, vi, beforeEach } from 'vitest';

// O que muda no clube para o contrato no cartão: cobrança do ciclo sem Pix, cancelamento da assinatura e a rotina do cartão.
const db = vi.hoisted(() => ({
  business: { findUnique: vi.fn() },
  client: { updateMany: vi.fn() },
  clubeContrato: { update: vi.fn(), updateMany: vi.fn() },
  clubeCobranca: { create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
}));
vi.mock('../config/prisma.js', () => ({ prisma: db }));

const repo = vi.hoisted(() => ({
  data: (d: string) => new Date(`${d}T00:00:00Z`),
  transacao: vi.fn(), travarContrato: vi.fn(), buscarContrato: vi.fn(), negocioParaPix: vi.fn(),
  negociosComContratos: vi.fn(), clubesARenovar: vi.fn(), marcarAtraso: vi.fn(), expirarPacotes: vi.fn(), adesoesVencidas: vi.fn(),
  usosNoCiclo: vi.fn(), pendenteDoContrato: vi.fn(),
}));
vi.mock('../modules/clube/clube.repository.js', () => ({ clubeRepository: repo, POR_PAGINA: 20 }));
vi.mock('../services/scheduleSettingsService.js', () => ({ getBusinessScheduleSettings: async () => ({ timezone: 'America/Sao_Paulo' }) }));
const fila = vi.hoisted(() => ({ enfileirar: vi.fn() }));
vi.mock('../modules/whatsappFila/fila.service.js', () => ({ filaEnvios: fila }));
vi.mock('../modules/notifications/notifications.service.js', () => ({ notificationsService: { notify: async () => undefined } }));

const cartao = vi.hoisted(() => ({ cancelarAssinatura: vi.fn(), rotinaCartao: vi.fn(), criarAssinatura: vi.fn(), tokenMercadoPago: vi.fn() }));
vi.mock('../modules/clube/clubeCartao.service.js', async (orig) => ({
  ...(await orig<typeof import('../modules/clube/clubeCartao.service.js')>()),
  clubeCartaoService: cartao,
  tokenMercadoPago: cartao.tokenMercadoPago,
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
  cartao.tokenMercadoPago.mockResolvedValue({ gateway: 'mercadopago', accessToken: 'tok' });
  cartao.criarAssinatura.mockResolvedValue({ assinaturaId: 'pre_2', checkoutUrl: 'https://mp/checkout/pre_2' });
  repo.pendenteDoContrato.mockResolvedValue(null);
  db.business.findUnique.mockResolvedValue({ slug: 'norte' });
  process.env.FRONTEND_URL = 'https://www.exemplo.com.br';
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

  it('cancelar cancela também o link do cartão ainda pendente', async () => {
    repo.buscarContrato.mockResolvedValue(contratoRow({ formaCobranca: 'pix', assinaturaGatewayId: null, assinaturaStatus: null, assinaturaPendenteId: 'pre_link' }));
    await clubeService.cancelar('b1', 'ct1');
    expect(cartao.cancelarAssinatura).toHaveBeenCalledWith('b1', 'pre_link');
  });

  it('adesão no cartão vencida: cancela também a assinatura pendente', async () => {
    repo.adesoesVencidas.mockResolvedValue([{ id: 'ct9', assinaturaGatewayId: 'pre_9' }, { id: 'ct8', assinaturaGatewayId: null }]);
    await clubeService.rotina();
    expect(cartao.cancelarAssinatura).toHaveBeenCalledTimes(1);
    expect(cartao.cancelarAssinatura).toHaveBeenCalledWith('b1', 'pre_9');
  });
});

describe('atraso no cartão', () => {
  it('no cartão, o atraso só conta um dia depois do vencimento; no Pix, segue igual', async () => {
    // Hoje é 6/1. Ciclo até 4/1: venceu dia 5, o Mercado Pago ainda pode cobrar. Ciclo até 3/1: venceu dia 4.
    repo.marcarAtraso.mockResolvedValue([
      { id: 'ctA', cicloFim: d('2027-01-04'), formaCobranca: 'cartao', client: { name: 'A' }, oferta: { nome: 'Clube' } },
      { id: 'ctB', cicloFim: d('2027-01-03'), formaCobranca: 'cartao', client: { name: 'B' }, oferta: { nome: 'Clube' } },
      { id: 'ctC', cicloFim: d('2027-01-04'), formaCobranca: 'pix', client: { name: 'C' }, oferta: { nome: 'Clube' } },
    ]);
    await clubeService.rotina();
    const marcados = db.clubeContrato.updateMany.mock.calls
      .filter(([a]) => (a as { data: { status?: string } }).data.status === 'em_atraso')
      .map(([a]) => (a as { where: { id: string } }).where.id);
    expect(marcados).toEqual(['ctB', 'ctC']);
  });
});

describe('link do cartão', () => {
  it('assinante com o mês pago: a assinatura só começa no próximo ciclo', async () => {
    repo.buscarContrato.mockResolvedValue(contratoRow({ formaCobranca: 'pix', assinaturaGatewayId: null, assinaturaStatus: null }));
    const r = await clubeService.linkCartao('b1', 'ct1', 'ana@x.com');
    expect(db.client.updateMany).toHaveBeenCalledWith({ where: { id: 'c1', businessId: 'b1' }, data: { email: 'ana@x.com' } });
    const [, contratoId, dados] = cartao.criarAssinatura.mock.calls[0]!;
    expect(contratoId).toBe('ct1');
    expect(dados).toMatchObject({
      valor: 89.9, descricao: 'Clube Barba', email: 'ana@x.com',
      voltaUrl: 'https://www.exemplo.com.br/agendar/norte/clube/of1?cartao=voltou',
    });
    expect((dados.inicio as Date).toISOString().slice(0, 10)).toBe('2027-01-10');
    expect(fila.enfileirar).toHaveBeenCalledTimes(1);
    expect(fila.enfileirar.mock.calls[0]![0][0].body).toContain(
      'Para pagar o clube Clube Barba no cartão, com renovação automática, cadastre seu cartão aqui: https://mp/checkout/pre_2',
    );
    // A assinatura nova fica guardada até a cliente autorizar: a rotina confere se o aviso se perder.
    expect(db.clubeContrato.update).toHaveBeenCalledWith({ where: { id: 'ct1' }, data: { assinaturaPendenteId: 'pre_2' } });
    expect(r).toEqual({ checkoutUrl: 'https://mp/checkout/pre_2', enviada: true });
  });

  it('cobrança pendente que vence daqui a dias: o cartão começa no vencimento', async () => {
    repo.pendenteDoContrato.mockResolvedValue({ id: 'cb1', status: 'pendente', vencimento: d('2027-01-10') });
    await clubeService.linkCartao('b1', 'ct1', 'ana@x.com');
    expect((cartao.criarAssinatura.mock.calls[0]![2].inicio as Date).toISOString()).toBe('2027-01-10T15:00:00.000Z');
  });

  it('cobrança pendente que vence hoje: cobra já', async () => {
    repo.pendenteDoContrato.mockResolvedValue({ id: 'cb1', status: 'pendente', vencimento: d('2027-01-06') });
    await clubeService.linkCartao('b1', 'ct1', 'ana@x.com');
    expect(cartao.criarAssinatura.mock.calls[0]![2]).not.toHaveProperty('inicio');
  });

  it('em atraso: o mês vencido fica no Pix e o cartão começa no próximo vencimento, no mesmo dia do mês', async () => {
    repo.buscarContrato.mockResolvedValue(contratoRow({
      status: 'em_atraso', ativadoEm: d('2026-10-10'), cicloInicio: d('2026-11-10'), cicloFim: d('2026-12-09'),
    }));
    repo.pendenteDoContrato.mockResolvedValue({ id: 'cb1', status: 'pendente', vencimento: d('2026-12-10') });
    await clubeService.linkCartao('b1', 'ct1', 'ana@x.com');
    expect((cartao.criarAssinatura.mock.calls[0]![2].inicio as Date).toISOString()).toBe('2027-01-10T15:00:00.000Z');
  });

  it('link anterior ainda pendente: é cancelado no Mercado Pago', async () => {
    repo.buscarContrato.mockResolvedValue(contratoRow({ formaCobranca: 'pix', assinaturaGatewayId: null, assinaturaPendenteId: 'pre_old' }));
    await clubeService.linkCartao('b1', 'ct1', 'ana@x.com');
    expect(cartao.cancelarAssinatura).toHaveBeenCalledWith('b1', 'pre_old');
  });

  it('pacote: 409', async () => {
    repo.buscarContrato.mockResolvedValue(contratoRow({ tipo: 'pacote' }));
    await expect(clubeService.linkCartao('b1', 'ct1', 'ana@x.com')).rejects.toThrow('O link do cartão é só para assinantes ativos do clube');
    expect(cartao.criarAssinatura).not.toHaveBeenCalled();
  });

  it('contrato cancelado: 409', async () => {
    repo.buscarContrato.mockResolvedValue(contratoRow({ status: 'cancelado' }));
    await expect(clubeService.linkCartao('b1', 'ct1', 'ana@x.com')).rejects.toThrow('O link do cartão é só para assinantes ativos do clube');
  });

  it('sem Mercado Pago conectado: 409', async () => {
    cartao.tokenMercadoPago.mockResolvedValue(null);
    await expect(clubeService.linkCartao('b1', 'ct1', 'ana@x.com')).rejects.toThrow('Conecte o Mercado Pago em Recebimentos para cobrar no cartão');
  });
});

describe('dados do cartão na lista', () => {
  it('a lista mostra a forma, o status da assinatura e o motivo da recusa', async () => {
    const { paraContratoDto } = await import('../modules/clube/clube.service.js');
    const dto = paraContratoDto(contratoRow({
      cobrancas: [{
        id: 'cb1', competencia: d('2027-01-10'), valor: '89.90', vencimento: d('2027-01-10'), status: 'pendente',
        pixCopiaCola: null, forma: null, pagoEm: null, enviadoEm: null, motivoRecusa: 'cc_rejected_insufficient_amount',
      }, {
        id: 'cb0', competencia: d('2026-12-10'), valor: '89.90', vencimento: d('2026-12-10'), status: 'paga',
        pixCopiaCola: null, forma: 'cartao_automatico', pagoEm: new Date(), enviadoEm: null, motivoRecusa: null,
      }],
    }) as never, 0);
    expect(dto).toMatchObject({
      formaCobranca: 'cartao', assinaturaStatus: 'authorized', motivoRecusa: 'cc_rejected_insufficient_amount',
      ultimaForma: 'cartao_automatico',
    });
  });
});
