import { describe, it, expect, vi, beforeEach } from 'vitest';

// Adesão pública no cartão (assinatura do Mercado Pago do salão) e a chave do salão.
const db = vi.hoisted(() => ({
  business: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  client: { updateMany: vi.fn() },
  clubeContrato: { create: vi.fn(), update: vi.fn(), delete: vi.fn(), findFirst: vi.fn() },
  clubeCobranca: { create: vi.fn(), update: vi.fn() },
}));
vi.mock('../config/prisma.js', () => ({ prisma: db }));
vi.mock('../modules/conta/estadoConta.service.js', () => ({ estadoContaService: { doNegocio: async () => ({ tipo: 'ativa' }) } }));

const repo = vi.hoisted(() => ({
  data: (d: string) => new Date(`${d}T00:00:00Z`),
  transacao: vi.fn(), travarAdesao: vi.fn(), travarContrato: vi.fn(),
  buscarOferta: vi.fn(), listarOfertas: vi.fn(), temContratoVigente: vi.fn(), negocioParaPix: vi.fn(),
  pendenteDoContrato: vi.fn(), buscarContrato: vi.fn(),
}));
vi.mock('../modules/clube/clube.repository.js', () => ({ clubeRepository: repo, POR_PAGINA: 20 }));
vi.mock('../services/scheduleSettingsService.js', () => ({ getBusinessScheduleSettings: async () => ({ timezone: 'America/Sao_Paulo' }) }));
const fila = vi.hoisted(() => ({ enfileirar: vi.fn() }));
vi.mock('../modules/whatsappFila/fila.service.js', () => ({ filaEnvios: fila }));
const notif = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock('../modules/notifications/notifications.service.js', () => ({ notificationsService: notif }));
const pub = vi.hoisted(() => ({ findOrCreateClient: vi.fn(), registrarConsentimento: vi.fn() }));
vi.mock('../modules/publicBooking/publicBooking.repository.js', () => ({ publicBookingRepository: pub }));

const cartao = vi.hoisted(() => ({
  tokenMercadoPago: vi.fn(),
  clubeCartaoService: { criarAssinatura: vi.fn(), cancelarAssinatura: vi.fn() },
}));
vi.mock('../modules/clube/clubeCartao.service.js', async (orig) => ({
  ...(await orig<typeof import('../modules/clube/clubeCartao.service.js')>()),
  tokenMercadoPago: cartao.tokenMercadoPago,
  clubeCartaoService: cartao.clubeCartaoService,
}));

const { clubePublicService } = await import('../modules/clube/clube.public.service.js');
const { clubeService } = await import('../modules/clube/clube.service.js');
const { AdesaoSchema } = await import('../modules/clube/clube.types.js');
const { ConflictError } = await import('../utils/errors.js');

const oferta = (over: Record<string, unknown> = {}) => ({
  id: 'of1', tipo: 'clube', nome: 'Clube Barba', descricao: null, preco: '89.90', sessoesPorCiclo: 4, sessoesReferencia: 4,
  intervaloMinimoDias: 0, totalSessoes: null, validadeDias: null, faltaDebita: false, descontoExtrasPct: '0', beneficios: [],
  publica: true, status: 'ativa', createdAt: new Date(), servicos: [{ service: { id: 's1', name: 'Barba' } }], profissionais: [], ...over,
});
const negocio = (over: Record<string, unknown> = {}) => ({
  id: 'b1', name: 'Barbearia Norte', slug: 'norte', logoUrl: null, brandColor: null, pixKey: 'pix@norte.com', pixKeyType: 'email',
  plan: 'premium', subscriptionStatus: 'active', clubeCartaoAutomatico: true, ...over,
});
const entrada = { nome: 'Ana Lima', telefone: '83999990000', consentimento: true as const };

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-10T12:00:00-03:00'));
  process.env.FRONTEND_URL = 'https://www.exemplo.com.br';
  repo.transacao.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
  repo.buscarOferta.mockResolvedValue(oferta());
  repo.listarOfertas.mockResolvedValue([oferta()]);
  repo.temContratoVigente.mockResolvedValue(null);
  repo.negocioParaPix.mockResolvedValue({ id: 'b1', name: 'Barbearia Norte', pixKey: 'pix@norte.com', pixKeyType: 'email' });
  repo.buscarContrato.mockResolvedValue(null);
  db.business.findFirst.mockResolvedValue(negocio());
  db.clubeContrato.create.mockResolvedValue({ id: 'ct1' });
  db.clubeCobranca.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'cb1', ...data }));
  pub.findOrCreateClient.mockResolvedValue({ id: 'c1' });
  pub.registrarConsentimento.mockResolvedValue(undefined);
  notif.notify.mockResolvedValue(undefined);
  fila.enfileirar.mockResolvedValue([]);
  cartao.tokenMercadoPago.mockResolvedValue({ gateway: 'mercadopago', accessToken: 'tok' });
  cartao.clubeCartaoService.criarAssinatura.mockResolvedValue({ assinaturaId: 'pre_1', checkoutUrl: 'https://mp/checkout/pre_1' });
  cartao.clubeCartaoService.cancelarAssinatura.mockResolvedValue(true);
});

describe('AdesaoSchema', () => {
  it('cartão sem e-mail: "Informe seu e-mail"', () => {
    const r = AdesaoSchema.safeParse({ ...entrada, forma: 'cartao' });
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toContain('Informe seu e-mail');
  });

  it('Pix sem e-mail continua valendo', () => {
    expect(AdesaoSchema.safeParse(entrada).success).toBe(true);
    expect(AdesaoSchema.safeParse({ ...entrada, forma: 'pix' }).success).toBe(true);
  });

  it('cartão com e-mail vale', () => {
    expect(AdesaoSchema.safeParse({ ...entrada, forma: 'cartao', email: 'ana@x.com' }).success).toBe(true);
  });
});

describe('oferta e vitrine dizem se aceita cartão', () => {
  it('chave ligada e Mercado Pago conectado: aceita', async () => {
    expect((await clubePublicService.oferta('norte', 'of1')).aceitaCartao).toBe(true);
    expect((await clubePublicService.vitrine('norte')).aceitaCartao).toBe(true);
  });

  it('chave desligada: não aceita, nem consulta a conexão', async () => {
    db.business.findFirst.mockResolvedValue(negocio({ clubeCartaoAutomatico: false }));
    expect((await clubePublicService.oferta('norte', 'of1')).aceitaCartao).toBe(false);
    expect(cartao.tokenMercadoPago).not.toHaveBeenCalled();
  });

  it('chave ligada sem Mercado Pago: não aceita', async () => {
    cartao.tokenMercadoPago.mockResolvedValue(null);
    expect((await clubePublicService.oferta('norte', 'of1')).aceitaCartao).toBe(false);
  });
});

describe('aderir no cartão', () => {
  it('cria o contrato no cartão, a cobrança sem Pix e a assinatura, e devolve o link', async () => {
    const r = await clubePublicService.aderir('norte', 'of1', { ...entrada, forma: 'cartao', email: 'ana@x.com' });
    expect(db.clubeContrato.create).toHaveBeenCalledWith({ data: expect.objectContaining({ status: 'aguardando_pagamento', origem: 'publico' }) });
    expect(db.clubeCobranca.create).toHaveBeenCalledWith({ data: expect.objectContaining({ pixCopiaCola: null }) });
    expect(db.client.updateMany).toHaveBeenCalledWith({ where: { id: 'c1', businessId: 'b1', email: null }, data: { email: 'ana@x.com' } });
    expect(cartao.clubeCartaoService.criarAssinatura).toHaveBeenCalledWith('b1', 'ct1', {
      valor: 89.9, descricao: 'Clube Barba', email: 'ana@x.com',
      voltaUrl: 'https://www.exemplo.com.br/agendar/norte/clube/of1?cartao=voltou',
    });
    expect(db.clubeContrato.update).toHaveBeenCalledWith({
      where: { id: 'ct1' }, data: { formaCobranca: 'cartao', assinaturaGatewayId: 'pre_1', assinaturaStatus: 'pending' },
    });
    expect(r).toMatchObject({ checkoutUrl: 'https://mp/checkout/pre_1', repetida: false, cobranca: { pixCopiaCola: null } });
    expect(fila.enfileirar).not.toHaveBeenCalled();
    expect(notif.notify).toHaveBeenCalledWith('b1', expect.objectContaining({
      type: 'clube_adesao', description: expect.stringContaining('Nova adesão no cartão: ativa sozinha quando o Mercado Pago aprovar'),
    }));
  });

  it('Mercado Pago recusou: 409 e o contrato é desfeito', async () => {
    cartao.clubeCartaoService.criarAssinatura.mockRejectedValue(new ConflictError('O pagamento no cartão não está disponível agora. Escolha o Pix.'));
    await expect(clubePublicService.aderir('norte', 'of1', { ...entrada, forma: 'cartao', email: 'ana@x.com' }))
      .rejects.toThrow('O pagamento no cartão não está disponível agora. Escolha o Pix.');
    expect(db.clubeContrato.delete).toHaveBeenCalledWith({ where: { id: 'ct1' } });
    expect(notif.notify).not.toHaveBeenCalled();
  });

  it('chave desligada: 409 e nada é criado', async () => {
    db.business.findFirst.mockResolvedValue(negocio({ clubeCartaoAutomatico: false }));
    await expect(clubePublicService.aderir('norte', 'of1', { ...entrada, forma: 'cartao', email: 'ana@x.com' }))
      .rejects.toBeInstanceOf(ConflictError);
    expect(db.clubeContrato.create).not.toHaveBeenCalled();
  });

  it('segunda tentativa no cartão: nova assinatura no mesmo contrato, cancelando a pendente', async () => {
    repo.temContratoVigente.mockResolvedValue({ id: 'ct1', status: 'aguardando_pagamento' });
    repo.pendenteDoContrato.mockResolvedValue({ id: 'cb1', valor: '89.90', pixCopiaCola: null, vencimento: new Date('2027-01-10T00:00:00Z') });
    db.clubeContrato.findFirst.mockResolvedValue({ assinaturaGatewayId: 'pre_velho' });
    cartao.clubeCartaoService.criarAssinatura.mockResolvedValue({ assinaturaId: 'pre_2', checkoutUrl: 'https://mp/checkout/pre_2' });
    const r = await clubePublicService.aderir('norte', 'of1', { ...entrada, forma: 'cartao', email: 'ana@x.com' });
    expect(db.clubeContrato.create).not.toHaveBeenCalled();
    expect(cartao.clubeCartaoService.cancelarAssinatura).toHaveBeenCalledWith('b1', 'pre_velho');
    expect(r).toMatchObject({ checkoutUrl: 'https://mp/checkout/pre_2', repetida: true });
  });

  it('a adesão no Pix segue como hoje, sem assinatura', async () => {
    const r = await clubePublicService.aderir('norte', 'of1', entrada);
    expect(cartao.clubeCartaoService.criarAssinatura).not.toHaveBeenCalled();
    expect(r.cobranca.pixCopiaCola).toMatch(/^000201/);
    expect(r).not.toHaveProperty('checkoutUrl');
  });
});

describe('configuração do clube', () => {
  it('mostra a chave e se o Mercado Pago está conectado', async () => {
    db.business.findUnique.mockResolvedValue({ clubeCartaoAutomatico: true });
    expect(await clubeService.configuracao('b1')).toEqual({ cartaoAutomatico: true, mercadoPagoConectado: true });
  });

  it('ligar sem Mercado Pago: 409', async () => {
    cartao.tokenMercadoPago.mockResolvedValue(null);
    await expect(clubeService.salvarConfiguracao('b1', { cartaoAutomatico: true }))
      .rejects.toThrow('Conecte o Mercado Pago em Recebimentos para cobrar no cartão');
    expect(db.business.update).not.toHaveBeenCalled();
  });

  it('desligar sempre pode', async () => {
    cartao.tokenMercadoPago.mockResolvedValue(null);
    db.business.update.mockResolvedValue({ clubeCartaoAutomatico: false });
    expect(await clubeService.salvarConfiguracao('b1', { cartaoAutomatico: false }))
      .toEqual({ cartaoAutomatico: false, mercadoPagoConectado: false });
    expect(db.business.update).toHaveBeenCalledWith({ where: { id: 'b1' }, data: { clubeCartaoAutomatico: false }, select: { clubeCartaoAutomatico: true } });
  });
});
