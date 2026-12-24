import { describe, it, expect, vi, beforeEach } from 'vitest';

// Clube no cartão: vale o primeiro pagamento da competência; o segundo é estornado.
const db = vi.hoisted(() => ({
  clubeContrato: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  clubeCobranca: { findFirst: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
  clubeEstorno: { findUnique: vi.fn(), create: vi.fn(), deleteMany: vi.fn(), updateMany: vi.fn() },
}));
vi.mock('../config/prisma.js', () => ({ prisma: db }));

const repo = vi.hoisted(() => ({
  transacao: vi.fn(),
  travarContrato: vi.fn(),
  pendenteDoContrato: vi.fn(),
  negocioParaPix: vi.fn(),
  assinaturasACancelar: vi.fn(),
  contratosCartaoAConferir: vi.fn(),
  cobrancasCartaoVencidas: vi.fn(),
  assinaturasPendentes: vi.fn(),
  estornosPedidos: vi.fn(),
}));
vi.mock('../modules/clube/clube.repository.js', () => ({ clubeRepository: repo, POR_PAGINA: 20 }));

const clube = vi.hoisted(() => ({ aplicarPagamento: vi.fn(), cancelar: vi.fn(), gerarPix: vi.fn() }));
vi.mock('../modules/clube/clube.service.js', () => ({
  aplicarPagamento: clube.aplicarPagamento, gerarPix: clube.gerarPix, clubeService: { cancelar: clube.cancelar },
}));
const fila = vi.hoisted(() => ({ enfileirar: vi.fn() }));
vi.mock('../modules/whatsappFila/fila.service.js', () => ({ filaEnvios: fila }));

const gw = vi.hoisted(() => ({
  consultarAssinatura: vi.fn(), cancelarAssinatura: vi.fn(), consultarCobrancaAssinatura: vi.fn(),
  estornar: vi.fn(), cancelarPixOnline: vi.fn(), buscarPorReferencia: vi.fn(), criarAssinatura: vi.fn(),
  listarCobrancasAssinatura: vi.fn(), criarPix: vi.fn(),
}));
vi.mock('../modules/recebimentos/gateways/porId.js', () => ({ gatewayDe: () => gw }));

const conexao = vi.hoisted(() => ({ tokenAtivo: vi.fn(), acessoRevogado: vi.fn(), marcarReconectar: vi.fn() }));
vi.mock('../modules/recebimentos/conexao.service.js', () => ({ conexaoService: conexao }));

const notif = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock('../modules/notifications/notifications.service.js', () => ({ notificationsService: notif }));
vi.mock('../services/scheduleSettingsService.js', () => ({
  getBusinessScheduleSettings: async () => ({ timezone: 'America/Sao_Paulo' }),
}));

const { clubeCartaoService } = await import('../modules/clube/clubeCartao.service.js');
const { GatewayTokenInvalido, GatewayRecusou } = await import('../modules/recebimentos/gateways/tipos.js');

const CT = '11111111-2222-3333-4444-555555555555';
const d = (s: string) => new Date(`${s}T00:00:00Z`);
const contrato = (over: Record<string, unknown> = {}) => ({
  id: CT, businessId: 'b1', status: 'ativo', tipo: 'clube', formaCobranca: 'cartao',
  assinaturaGatewayId: 'pre_1', assinaturaStatus: 'authorized', preco: '89.90',
  oferta: { nome: 'Clube Barba' }, client: { name: 'Ana' }, ...over,
});
const pendente = (over: Record<string, unknown> = {}) => ({
  id: 'cb1', contratoId: CT, competencia: d('2027-01-10'), status: 'pendente', pixGatewayId: null, ...over,
});
const cobrancaAprovada = (over: Record<string, unknown> = {}) => ({
  id: '7001', assinaturaId: 'pre_1', status: 'processed', motivoRecusa: null,
  pagamento: { id: '9001', status: 'approved', valor: 89.9, referencia: null, formaPaga: 'credito' }, ...over,
});

let estornos: Set<string>;
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-10T12:00:00-03:00'));
  estornos = new Set();
  repo.transacao.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
  repo.pendenteDoContrato.mockResolvedValue(pendente());
  db.clubeContrato.findFirst.mockResolvedValue(contrato());
  db.clubeCobranca.findFirst.mockResolvedValue(null);
  db.clubeCobranca.updateMany.mockResolvedValue({ count: 1 });
  db.clubeEstorno.findUnique.mockImplementation(async ({ where }: { where: { pagamentoGatewayId: string } }) =>
    (estornos.has(where.pagamentoGatewayId) ? { id: 'e1' } : null));
  db.clubeEstorno.create.mockImplementation(async ({ data }: { data: { pagamentoGatewayId: string } }) => {
    estornos.add(data.pagamentoGatewayId);
    return { id: 'e1' };
  });
  db.clubeEstorno.updateMany.mockResolvedValue({ count: 1 });
  db.clubeEstorno.deleteMany.mockImplementation(async ({ where }: { where: { pagamentoGatewayId: string } }) => {
    estornos.delete(where.pagamentoGatewayId);
    return { count: 1 };
  });
  conexao.tokenAtivo.mockResolvedValue({ gateway: 'mercadopago', accessToken: 'tok' });
  conexao.acessoRevogado.mockResolvedValue(true);
  notif.notify.mockResolvedValue(undefined);
  gw.estornar.mockResolvedValue(undefined);
  gw.cancelarPixOnline.mockResolvedValue(undefined);
  gw.cancelarAssinatura.mockResolvedValue(undefined);
});

describe('registrarPagamento', () => {
  it('cartão aprovado paga a pendente mais antiga e renova', async () => {
    const r = await clubeCartaoService.registrarPagamento('b1', CT, { pagamentoId: '9001', valor: 89.9, forma: 'cartao_automatico' });
    expect(r).toBe('pago');
    expect(db.clubeCobranca.updateMany).toHaveBeenCalledWith({
      where: { id: 'cb1', status: 'pendente' },
      data: expect.objectContaining({ status: 'paga', forma: 'cartao_automatico', pagamentoGatewayId: '9001', motivoRecusa: null }),
    });
    expect(clube.aplicarPagamento).toHaveBeenCalledWith(db, CT, '2027-01-10', '2027-01-10');
    expect(gw.estornar).not.toHaveBeenCalled();
  });

  it('o mesmo pagamento duas vezes: repetido, sem pagar de novo', async () => {
    db.clubeCobranca.findFirst.mockResolvedValue({ id: 'cb1' });
    const r = await clubeCartaoService.registrarPagamento('b1', CT, { pagamentoId: '9001', valor: 89.9, forma: 'cartao_automatico' });
    expect(r).toBe('repetido');
    expect(clube.aplicarPagamento).not.toHaveBeenCalled();
    expect(db.clubeCobranca.updateMany).not.toHaveBeenCalled();
  });

  it('Pix já pagou o mês: o cartão é estornado uma vez só, mesmo com aviso repetido', async () => {
    repo.pendenteDoContrato.mockResolvedValue(null);
    const p = { pagamentoId: '9002', valor: 89.9, forma: 'cartao_automatico' as const };
    expect(await clubeCartaoService.registrarPagamento('b1', CT, p)).toBe('estornado');
    expect(await clubeCartaoService.registrarPagamento('b1', CT, p)).toBe('repetido');
    expect(await clubeCartaoService.registrarPagamento('b1', CT, p)).toBe('repetido');
    expect(gw.estornar).toHaveBeenCalledTimes(1);
    expect(gw.estornar).toHaveBeenCalledWith('tok', '9002');
    expect(db.clubeEstorno.create).toHaveBeenCalledWith({
      data: { businessId: 'b1', contratoId: CT, pagamentoGatewayId: '9002', valor: 89.9, status: 'pedido' },
    });
    expect(db.clubeEstorno.updateMany).toHaveBeenCalledWith({ where: { pagamentoGatewayId: '9002', status: 'pedido' }, data: { status: 'feito' } });
    expect(notif.notify).toHaveBeenCalledWith('b1', expect.objectContaining({
      type: 'clube_estorno', title: 'Pagamento em dobro estornado',
    }));
    expect(clube.aplicarPagamento).not.toHaveBeenCalled();
  });

  it('falha ao estornar: o pedido fica guardado e o aviso repetido não estorna de novo', async () => {
    repo.pendenteDoContrato.mockResolvedValue(null);
    gw.estornar.mockRejectedValueOnce(new Error('fora do ar'));
    const p = { pagamentoId: '9003', valor: 89.9, forma: 'pix' as const };
    expect(await clubeCartaoService.registrarPagamento('b1', CT, p)).toBe('estorno_pendente');
    expect(db.clubeEstorno.deleteMany).not.toHaveBeenCalled();
    expect(db.clubeEstorno.updateMany).not.toHaveBeenCalled();
    expect(await clubeCartaoService.registrarPagamento('b1', CT, p)).toBe('repetido');
    expect(gw.estornar).toHaveBeenCalledTimes(1);
  });

  it('cartão aprovado com Pix de plano B aberto: cancela o Pix', async () => {
    repo.pendenteDoContrato.mockResolvedValue(pendente({ pixGatewayId: 'ORD9' }));
    await clubeCartaoService.registrarPagamento('b1', CT, { pagamentoId: '9001', valor: 89.9, forma: 'cartao_automatico' });
    expect(gw.cancelarPixOnline).toHaveBeenCalledWith('tok', 'ORD9');
  });

  it('o Pix de plano B pago não cancela nada', async () => {
    repo.pendenteDoContrato.mockResolvedValue(pendente({ pixGatewayId: 'ORD9' }));
    await clubeCartaoService.registrarPagamento('b1', CT, { pagamentoId: '9100', valor: 89.9, forma: 'pix' });
    expect(gw.cancelarPixOnline).not.toHaveBeenCalled();
  });

  it('contrato de outro negócio: ignorado', async () => {
    db.clubeContrato.findFirst.mockResolvedValue(null);
    const r = await clubeCartaoService.registrarPagamento('b2', CT, { pagamentoId: '9001', valor: 89.9, forma: 'cartao_automatico' });
    expect(r).toBe('ignorado');
    expect(db.clubeCobranca.updateMany).not.toHaveBeenCalled();
    expect(gw.estornar).not.toHaveBeenCalled();
  });
});

describe('registrarRecusa', () => {
  it('grava o motivo na pendente mais antiga', async () => {
    await clubeCartaoService.registrarRecusa('b1', CT, 'cc_rejected_insufficient_amount');
    expect(db.clubeCobranca.updateMany).toHaveBeenCalledWith({
      where: { id: 'cb1', status: 'pendente' }, data: { motivoRecusa: 'cc_rejected_insufficient_amount' },
    });
  });
});

describe('aoAvisoCobrancaAssinatura', () => {
  it('aprovada: paga pelo contrato da assinatura', async () => {
    gw.consultarCobrancaAssinatura.mockResolvedValue(cobrancaAprovada());
    await clubeCartaoService.aoAvisoCobrancaAssinatura('b1', '7001');
    expect(db.clubeContrato.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { assinaturaGatewayId: 'pre_1', businessId: 'b1' },
    }));
    expect(db.clubeCobranca.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'paga', pagamentoGatewayId: '9001' }),
    }));
  });

  it('chega antes da assinatura ficar gravada: acha o contrato pela referência', async () => {
    gw.consultarCobrancaAssinatura.mockResolvedValue(cobrancaAprovada({ assinaturaId: 'pre_novo' }));
    gw.consultarAssinatura.mockResolvedValue({ id: 'pre_novo', status: 'authorized', referencia: `clube:${CT}` });
    db.clubeContrato.findFirst.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
      (where.assinaturaGatewayId ? null : contrato()));
    await clubeCartaoService.aoAvisoCobrancaAssinatura('b1', '7001');
    expect(gw.consultarAssinatura).toHaveBeenCalledWith('tok', 'pre_novo');
    expect(db.clubeCobranca.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'paga', pagamentoGatewayId: '9001' }),
    }));
  });

  it('recusada: grava o motivo', async () => {
    gw.consultarCobrancaAssinatura.mockResolvedValue(cobrancaAprovada({
      status: 'recycling', motivoRecusa: 'cc_rejected_insufficient_amount',
      pagamento: { id: '9002', status: 'rejected', valor: 89.9, referencia: null, formaPaga: 'credito' },
    }));
    await clubeCartaoService.aoAvisoCobrancaAssinatura('b1', '7002');
    expect(db.clubeCobranca.updateMany).toHaveBeenCalledWith({
      where: { id: 'cb1', status: 'pendente' }, data: { motivoRecusa: 'cc_rejected_insufficient_amount' },
    });
  });

  it('token revogado: nada é pago nem estornado, e a conexão pede reconexão', async () => {
    gw.consultarCobrancaAssinatura.mockRejectedValue(new GatewayTokenInvalido());
    await expect(clubeCartaoService.aoAvisoCobrancaAssinatura('b1', '7001')).rejects.toBeInstanceOf(GatewayTokenInvalido);
    expect(conexao.marcarReconectar).toHaveBeenCalledWith('b1', expect.any(String));
    expect(db.clubeCobranca.updateMany).not.toHaveBeenCalled();
    expect(gw.estornar).not.toHaveBeenCalled();
  });

  it('sem Mercado Pago conectado: não faz nada', async () => {
    conexao.tokenAtivo.mockResolvedValue(null);
    await clubeCartaoService.aoAvisoCobrancaAssinatura('b1', '7001');
    expect(gw.consultarCobrancaAssinatura).not.toHaveBeenCalled();
  });
});

describe('aoAvisoAssinatura', () => {
  it('autorizada nova: cancela a antiga e passa o contrato para o cartão', async () => {
    gw.consultarAssinatura.mockResolvedValue({ id: 'pre_novo', status: 'authorized', referencia: `clube:${CT}` });
    db.clubeContrato.findFirst.mockResolvedValue(contrato({ assinaturaGatewayId: 'pre_velho', formaCobranca: 'pix', assinaturaPendenteId: 'pre_novo' }));
    await clubeCartaoService.aoAvisoAssinatura('b1', 'pre_novo');
    expect(gw.cancelarAssinatura).toHaveBeenCalledWith('tok', 'pre_velho');
    expect(db.clubeContrato.update).toHaveBeenCalledWith({
      where: { id: CT },
      data: { assinaturaGatewayId: 'pre_novo', assinaturaStatus: 'authorized', formaCobranca: 'cartao', assinaturaPendenteId: null },
    });
  });

  it('autorizada nova, mas a antiga não cancelou: o contrato fica na antiga e a nova espera a rotina', async () => {
    gw.consultarAssinatura.mockResolvedValue({ id: 'pre_novo', status: 'authorized', referencia: `clube:${CT}` });
    db.clubeContrato.findFirst.mockResolvedValue(contrato({ assinaturaGatewayId: 'pre_velho', assinaturaPendenteId: null }));
    gw.cancelarAssinatura.mockRejectedValue(new Error('fora do ar'));
    await clubeCartaoService.aoAvisoAssinatura('b1', 'pre_novo');
    expect(db.clubeContrato.update).toHaveBeenCalledTimes(1);
    expect(db.clubeContrato.update).toHaveBeenCalledWith({ where: { id: CT }, data: { assinaturaPendenteId: 'pre_novo' } });
  });

  it('antiga cancelada no meio de uma troca, com a nova já autorizada: termina a troca e não encerra o contrato', async () => {
    gw.consultarAssinatura.mockImplementation(async (_t: string, id: string) =>
      ({ id, status: id === 'pre_1' ? 'cancelled' : 'authorized', referencia: `clube:${CT}` }));
    db.clubeContrato.findFirst.mockResolvedValue(contrato({ assinaturaPendenteId: 'pre_novo' }));
    await clubeCartaoService.aoAvisoAssinatura('b1', 'pre_1');
    expect(clube.cancelar).not.toHaveBeenCalled();
    expect(db.clubeContrato.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ assinaturaGatewayId: 'pre_novo', formaCobranca: 'cartao' }),
    }));
  });

  it('link do cartão cancelado no Mercado Pago: só esquece a assinatura pendente', async () => {
    gw.consultarAssinatura.mockResolvedValue({ id: 'pre_link', status: 'cancelled', referencia: `clube:${CT}` });
    db.clubeContrato.findFirst.mockResolvedValue(contrato({ assinaturaPendenteId: 'pre_link' }));
    await clubeCartaoService.aoAvisoAssinatura('b1', 'pre_link');
    expect(clube.cancelar).not.toHaveBeenCalled();
    expect(db.clubeContrato.update).toHaveBeenCalledWith({ where: { id: CT }, data: { assinaturaPendenteId: null } });
  });

  it('a mesma assinatura: só atualiza o status', async () => {
    gw.consultarAssinatura.mockResolvedValue({ id: 'pre_1', status: 'authorized', referencia: `clube:${CT}` });
    db.clubeContrato.findFirst.mockResolvedValue(contrato({ assinaturaStatus: 'pending' }));
    await clubeCartaoService.aoAvisoAssinatura('b1', 'pre_1');
    expect(gw.cancelarAssinatura).not.toHaveBeenCalled();
    expect(db.clubeContrato.update).toHaveBeenCalledWith({
      where: { id: CT },
      data: { assinaturaGatewayId: 'pre_1', assinaturaStatus: 'authorized', formaCobranca: 'cartao', assinaturaPendenteId: null },
    });
  });

  it('cancelada no Mercado Pago: encerra o contrato no fim do ciclo e avisa a dona', async () => {
    gw.consultarAssinatura.mockResolvedValue({ id: 'pre_1', status: 'cancelled', referencia: `clube:${CT}` });
    await clubeCartaoService.aoAvisoAssinatura('b1', 'pre_1');
    expect(clube.cancelar).toHaveBeenCalledWith('b1', CT);
    expect(db.clubeContrato.update).toHaveBeenCalledWith({ where: { id: CT }, data: { assinaturaStatus: 'cancelled' } });
    expect(notif.notify).toHaveBeenCalledWith('b1', expect.objectContaining({ title: 'Assinatura no cartão cancelada' }));
  });

  it('cancelada uma assinatura antiga (já trocada): não mexe no contrato', async () => {
    gw.consultarAssinatura.mockResolvedValue({ id: 'pre_velho', status: 'cancelled', referencia: `clube:${CT}` });
    await clubeCartaoService.aoAvisoAssinatura('b1', 'pre_velho');
    expect(clube.cancelar).not.toHaveBeenCalled();
    expect(db.clubeContrato.update).not.toHaveBeenCalled();
  });

  it('referência que não é do clube: ignorada', async () => {
    gw.consultarAssinatura.mockResolvedValue({ id: 'pre_x', status: 'authorized', referencia: 'outra-coisa' });
    await clubeCartaoService.aoAvisoAssinatura('b1', 'pre_x');
    expect(db.clubeContrato.findFirst).not.toHaveBeenCalled();
    expect(db.clubeContrato.update).not.toHaveBeenCalled();
  });
});

describe('aoPagamentoPix', () => {
  it('Pix de plano B aprovado: paga como pix', async () => {
    db.clubeCobranca.findFirst.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
      (where.pagamentoGatewayId ? null : { id: 'cb1', contratoId: CT, businessId: 'b1' }));
    await clubeCartaoService.aoPagamentoPix('b1', 'cb1', { id: '9100', status: 'approved', valor: 89.9, referencia: 'clube-pix:cb1', formaPaga: 'pix' });
    expect(db.clubeCobranca.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'paga', forma: 'pix', pagamentoGatewayId: '9100' }),
    }));
  });

  it('Pix ainda não pago: nada', async () => {
    await clubeCartaoService.aoPagamentoPix('b1', 'cb1', { id: '9100', status: 'pending', valor: 89.9, referencia: 'clube-pix:cb1', formaPaga: 'pix' });
    expect(db.clubeCobranca.updateMany).not.toHaveBeenCalled();
  });
});

describe('conferirPixPlanoB', () => {
  it('busca os pagamentos pela referência e paga o aprovado', async () => {
    db.clubeCobranca.findFirst.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
      (where.pagamentoGatewayId ? null : { id: 'cb1', contratoId: CT, businessId: 'b1' }));
    gw.buscarPorReferencia.mockResolvedValue([
      { id: '9100', status: 'approved', valor: 89.9, referencia: 'clube-pix:cb1', formaPaga: 'pix' },
    ]);
    await clubeCartaoService.conferirPixPlanoB('b1', 'cb1');
    expect(gw.buscarPorReferencia).toHaveBeenCalledWith('tok', 'clube-pix:cb1');
    expect(db.clubeCobranca.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'paga', forma: 'pix', pagamentoGatewayId: '9100' }),
    }));
  });

  it('cobrança de outro negócio: nem consulta o Mercado Pago', async () => {
    db.clubeCobranca.findFirst.mockResolvedValue(null);
    await clubeCartaoService.conferirPixPlanoB('b2', 'cb1');
    expect(gw.buscarPorReferencia).not.toHaveBeenCalled();
  });
});

describe('criarAssinatura', () => {
  const dados = { valor: 89.9, descricao: 'Clube Barba', email: 'ana@x.com', voltaUrl: 'https://x/volta' };

  it('cria com a referência do contrato', async () => {
    gw.criarAssinatura.mockResolvedValue({ idExterno: 'pre_1', checkoutUrl: 'https://mp/pre_1' });
    expect(await clubeCartaoService.criarAssinatura('b1', CT, dados)).toEqual({ assinaturaId: 'pre_1', checkoutUrl: 'https://mp/pre_1' });
    expect(gw.criarAssinatura).toHaveBeenCalledWith('tok', {
      referencia: `clube:${CT}`, valor: 89.9, descricao: 'Clube Barba', pagadorEmail: 'ana@x.com', voltaUrl: 'https://x/volta',
    });
  });

  it('Mercado Pago recusou: 409 com o texto para a cliente', async () => {
    gw.criarAssinatura.mockRejectedValue(new GatewayRecusou('x'));
    await expect(clubeCartaoService.criarAssinatura('b1', CT, dados))
      .rejects.toThrow('O pagamento no cartão não está disponível agora. Escolha o Pix.');
  });

  it('sem Mercado Pago conectado: 409', async () => {
    conexao.tokenAtivo.mockResolvedValue(null);
    await expect(clubeCartaoService.criarAssinatura('b1', CT, dados))
      .rejects.toThrow('O pagamento no cartão não está disponível agora. Escolha o Pix.');
    expect(gw.criarAssinatura).not.toHaveBeenCalled();
  });
});

describe('cancelarAssinatura', () => {
  it('cancela e grava o status', async () => {
    expect(await clubeCartaoService.cancelarAssinatura('b1', 'pre_1')).toBe(true);
    expect(gw.cancelarAssinatura).toHaveBeenCalledWith('tok', 'pre_1');
    expect(db.clubeContrato.updateMany).toHaveBeenCalledWith({
      where: { assinaturaGatewayId: 'pre_1', businessId: 'b1' }, data: { assinaturaStatus: 'cancelled' },
    });
    expect(db.clubeContrato.updateMany).toHaveBeenCalledWith({
      where: { assinaturaPendenteId: 'pre_1', businessId: 'b1' }, data: { assinaturaPendenteId: null },
    });
  });

  it('falha: devolve false, sem lançar', async () => {
    gw.cancelarAssinatura.mockRejectedValue(new Error('fora do ar'));
    expect(await clubeCartaoService.cancelarAssinatura('b1', 'pre_1')).toBe(false);
    expect(db.clubeContrato.updateMany).not.toHaveBeenCalled();
  });
});

describe('rotinaCartao', () => {
  const vencida = (over: Record<string, unknown> = {}) => ({
    id: 'cb5', businessId: 'b1', contratoId: CT, valor: '89.90', vencimento: d('2027-01-10'), status: 'pendente',
    pixGatewayId: null, pixCopiaCola: null,
    contrato: { clientId: 'c1', client: { name: 'Ana Lima', phone: '5583999990000', email: 'ana@x.com' }, oferta: { nome: 'Clube Barba' } },
    ...over,
  });

  beforeEach(() => {
    repo.assinaturasACancelar.mockResolvedValue([]);
    repo.contratosCartaoAConferir.mockResolvedValue([]);
    repo.cobrancasCartaoVencidas.mockResolvedValue([]);
    repo.assinaturasPendentes.mockResolvedValue([]);
    repo.estornosPedidos.mockResolvedValue([]);
    repo.negocioParaPix.mockResolvedValue({ id: 'b1', name: 'Barbearia Norte', pixKey: 'pix@norte.com', pixKeyType: 'email' });
    clube.gerarPix.mockReturnValue('000201PIXFIXO');
    fila.enfileirar.mockResolvedValue([]);
    gw.criarPix.mockResolvedValue({ idExterno: 'ORD5', codigoPix: '000201PIXMP' });
    gw.listarCobrancasAssinatura.mockResolvedValue([]);
  });

  it('cartão não pagou até o dia seguinte ao vencimento: um Pix do Mercado Pago e um WhatsApp', async () => {
    repo.cobrancasCartaoVencidas.mockResolvedValue([vencida({ vencimento: d('2027-01-08') })]);
    const r = await clubeCartaoService.rotinaCartao('b1', '2027-01-10');
    // Vence no dia 8: o Mercado Pago cobra no dia 8 e pode tentar até o dia 9; o Pix sai no dia 10.
    expect(repo.cobrancasCartaoVencidas).toHaveBeenCalledWith('b1', '2027-01-08');
    expect(gw.criarPix).toHaveBeenCalledWith('tok', expect.objectContaining({
      cobrancaId: 'clube-pix:cb5', valor: 89.9, descricao: 'Clube Barba', pagadorEmail: 'ana@x.com',
    }));
    expect(db.clubeCobranca.updateMany).toHaveBeenCalledWith({
      where: { id: 'cb5', status: 'pendente', pixGatewayId: null, pixCopiaCola: null },
      data: { pixGatewayId: 'ORD5', pixCopiaCola: '000201PIXMP' },
    });
    expect(fila.enfileirar).toHaveBeenCalledTimes(1);
    const body = fila.enfileirar.mock.calls[0]![0][0].body as string;
    expect(body).toContain('Não conseguimos cobrar seu cartão para o clube Clube Barba. Pague por este Pix para continuar usando:');
    expect(body).toContain('000201PIXMP');
    expect(r.planoB).toBe(1);
  });

  it('cobrança já com Pix (corrida): não manda de novo e cancela o Pix criado', async () => {
    repo.cobrancasCartaoVencidas.mockResolvedValue([vencida()]);
    db.clubeCobranca.updateMany.mockResolvedValue({ count: 0 });
    const r = await clubeCartaoService.rotinaCartao('b1', '2027-01-10');
    expect(fila.enfileirar).not.toHaveBeenCalled();
    expect(gw.cancelarPixOnline).toHaveBeenCalledWith('tok', 'ORD5');
    expect(r.planoB).toBe(0);
  });

  it('Mercado Pago recusou o Pix: usa a chave Pix do salão', async () => {
    repo.cobrancasCartaoVencidas.mockResolvedValue([vencida()]);
    gw.criarPix.mockRejectedValue(new GatewayRecusou('x'));
    await clubeCartaoService.rotinaCartao('b1', '2027-01-10');
    expect(db.clubeCobranca.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { pixGatewayId: null, pixCopiaCola: '000201PIXFIXO' },
    }));
    expect(fila.enfileirar).toHaveBeenCalledTimes(1);
  });

  it('cliente sem e-mail: o Pix usa um e-mail técnico', async () => {
    repo.cobrancasCartaoVencidas.mockResolvedValue([vencida({
      contrato: { clientId: 'c1', client: { name: 'Ana', phone: '5583999990000', email: null }, oferta: { nome: 'Clube Barba' } },
    })]);
    await clubeCartaoService.rotinaCartao('b1', '2027-01-10');
    expect(gw.criarPix.mock.calls[0]![1].pagadorEmail).toMatch(/^clube-cb5@/);
  });

  it('confere a assinatura antes: pagamento aprovado sem aviso é registrado', async () => {
    repo.contratosCartaoAConferir.mockResolvedValue([{ id: CT, assinaturaGatewayId: 'pre_1', cobrancas: [{ id: 'cb1', pixGatewayId: null }] }]);
    gw.listarCobrancasAssinatura.mockResolvedValue([cobrancaAprovada()]);
    await clubeCartaoService.rotinaCartao('b1', '2027-01-10');
    expect(gw.listarCobrancasAssinatura).toHaveBeenCalledWith('tok', 'pre_1');
    expect(db.clubeCobranca.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'paga', forma: 'cartao_automatico', pagamentoGatewayId: '9001' }),
    }));
  });

  it('confere também o Pix de plano B já enviado', async () => {
    repo.contratosCartaoAConferir.mockResolvedValue([{ id: CT, assinaturaGatewayId: 'pre_1', cobrancas: [{ id: 'cb5', pixGatewayId: 'ORD5' }] }]);
    db.clubeCobranca.findFirst.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
      (where.pagamentoGatewayId ? null : { id: 'cb5', contratoId: CT, businessId: 'b1' }));
    gw.buscarPorReferencia.mockResolvedValue([{ id: '9100', status: 'approved', valor: 89.9, referencia: 'clube-pix:cb5', formaPaga: 'pix' }]);
    await clubeCartaoService.rotinaCartao('b1', '2027-01-10');
    expect(gw.buscarPorReferencia).toHaveBeenCalledWith('tok', 'clube-pix:cb5');
  });

  it('tenta de novo cancelar a assinatura de contrato encerrado, e o link pendente dele', async () => {
    repo.assinaturasACancelar.mockResolvedValue([
      { assinaturaGatewayId: 'pre_7', assinaturaPendenteId: null }, { assinaturaGatewayId: null, assinaturaPendenteId: 'pre_8' },
    ]);
    await clubeCartaoService.rotinaCartao('b1', '2027-01-10');
    expect(gw.cancelarAssinatura).toHaveBeenCalledWith('tok', 'pre_7');
    expect(gw.cancelarAssinatura).toHaveBeenCalledWith('tok', 'pre_8');
  });

  it('confere a assinatura pendente (link do cartão ou troca que não terminou)', async () => {
    repo.assinaturasPendentes.mockResolvedValue([{ assinaturaPendenteId: 'pre_link' }]);
    gw.consultarAssinatura.mockResolvedValue({ id: 'pre_link', status: 'authorized', referencia: `clube:${CT}` });
    db.clubeContrato.findFirst.mockResolvedValue(contrato({ assinaturaGatewayId: null, formaCobranca: 'pix', assinaturaPendenteId: 'pre_link' }));
    await clubeCartaoService.rotinaCartao('b1', '2027-01-10');
    expect(gw.consultarAssinatura).toHaveBeenCalledWith('tok', 'pre_link');
    expect(db.clubeContrato.update).toHaveBeenCalledWith({
      where: { id: CT },
      data: { assinaturaGatewayId: 'pre_link', assinaturaStatus: 'authorized', formaCobranca: 'cartao', assinaturaPendenteId: null },
    });
  });

  it('tenta de novo o estorno que ficou pedido', async () => {
    repo.estornosPedidos.mockResolvedValue([{ pagamentoGatewayId: '9003', contratoId: CT, valor: '89.90' }]);
    await clubeCartaoService.rotinaCartao('b1', '2027-01-10');
    expect(gw.estornar).toHaveBeenCalledWith('tok', '9003');
    expect(db.clubeEstorno.updateMany).toHaveBeenCalledWith({ where: { pagamentoGatewayId: '9003', status: 'pedido' }, data: { status: 'feito' } });
    expect(notif.notify).toHaveBeenCalledWith('b1', expect.objectContaining({ title: 'Pagamento em dobro estornado' }));
  });

  it('sem Mercado Pago conectado: o plano B usa a chave Pix do salão', async () => {
    conexao.tokenAtivo.mockResolvedValue(null);
    repo.cobrancasCartaoVencidas.mockResolvedValue([vencida()]);
    await clubeCartaoService.rotinaCartao('b1', '2027-01-10');
    expect(gw.criarPix).not.toHaveBeenCalled();
    expect(fila.enfileirar).toHaveBeenCalledTimes(1);
  });
});
