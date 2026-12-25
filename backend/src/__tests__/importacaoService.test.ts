import { describe, it, expect, vi, beforeEach } from 'vitest';

const tx = vi.hoisted(() => ({
  $executeRaw: vi.fn(),
  client: { findMany: vi.fn(), createMany: vi.fn(), update: vi.fn(), count: vi.fn(), deleteMany: vi.fn() },
  clientImportacao: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn() },
}));
const ordem = vi.hoisted(() => [] as string[]);
const db = vi.hoisted(() => ({
  ...tx,
  $transaction: vi.fn(),
}));
vi.mock('../config/prisma.js', () => ({ prisma: db }));

const { importacaoService } = await import('../modules/importacaoClientes/importacao.service.js');
const { NotFoundError } = await import('../utils/errors.js');

const HOJE = new Date('2026-12-25T12:00:00Z');
const IMP = '11111111-1111-4111-8111-111111111111';
const existente = (o: Record<string, unknown> = {}) => ({
  id: 'c1', phone: '11987654321', email: null, birthDate: null, address: null, notes: null, importacaoId: null, ...o,
});
const linha = (n: number, telefone: string, o: Record<string, string> = {}) => ({ linha: n, nome: `Cliente ${n}`, telefone, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  ordem.length = 0;
  db.$transaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));
  tx.$executeRaw.mockImplementation(async () => { ordem.push('trava'); return 1; });
  tx.client.findMany.mockImplementation(async () => { ordem.push('leitura'); return [existente()]; });
  tx.clientImportacao.findFirst.mockResolvedValue({ id: IMP });
  tx.client.createMany.mockResolvedValue({ count: 0 });
});

describe('previa', () => {
  it('marca nova, existe, repetida e problema, com o telefone normalizado', async () => {
    const r = await importacaoService.previa('b1', [
      linha(2, '(11) 98765-4321'),
      linha(3, '11912345678'),
      linha(4, '119 1234-5678'),
      linha(5, '123'),
    ], HOJE);
    expect(r).toEqual([
      { linha: 2, status: 'existe', motivos: [], telefone: '5511987654321' },
      { linha: 3, status: 'nova', motivos: [], telefone: '5511912345678' },
      { linha: 4, status: 'repetida', motivos: [], telefone: '5511912345678' },
      { linha: 5, status: 'problema', motivos: ['telefone_invalido'], telefone: null },
    ]);
    expect(tx.client.findMany.mock.calls[0][0].where).toEqual({ businessId: 'b1' });
  });

  it('motivo que não barra fica na lista e a linha continua nova', async () => {
    const [r] = await importacaoService.previa('b1', [linha(2, '11912345678', { email: 'x@' })], HOJE);
    expect(r).toEqual({ linha: 2, status: 'nova', motivos: ['email_invalido'], telefone: '5511912345678' });
  });

  it('telefone repetido no cadastro: vale a cliente mais antiga', async () => {
    tx.client.findMany.mockResolvedValue([existente({ id: 'velha' }), existente({ id: 'nova', phone: '5511987654321' })]);
    const mapa = await (await import('../modules/importacaoClientes/importacao.repository.js')).importacaoRepository.clientesPorTelefone('b1');
    expect(mapa.get('5511987654321')!.id).toBe('velha');
    expect(tx.client.findMany.mock.calls[0][0].orderBy).toEqual({ createdAt: 'asc' });
  });
});

describe('gravarLote', () => {
  it('com aceitarSemCampo false, linha de e-mail inválido não entra', async () => {
    const r = await importacaoService.gravarLote('b1', IMP, { linhas: [linha(2, '11912345678', { email: 'x@' })], aceitarSemCampo: false }, HOJE);
    expect(r.comProblema).toBe(1);
    expect(r.cadastradas).toBe(0);
    expect(tx.client.createMany).not.toHaveBeenCalled();
    expect(r.linhas[0].status).toBe('problema');
  });

  it('com aceitarSemCampo true, grava sem o e-mail', async () => {
    const r = await importacaoService.gravarLote('b1', IMP, { linhas: [linha(2, '11912345678', { email: 'x@' })], aceitarSemCampo: true }, HOJE);
    expect(r.cadastradas).toBe(1);
    expect(tx.client.createMany.mock.calls[0][0].data).toEqual([{
      businessId: 'b1', name: 'Cliente 2', phone: '5511912345678', email: null, birthDate: null,
      address: null, notes: null, importacaoId: IMP,
    }]);
  });

  it('cria as novas com a data de aniversário e completa a que já existe sem mexer em active', async () => {
    tx.client.findMany.mockResolvedValue([existente({ email: 'ana@x.com' })]);
    const r = await importacaoService.gravarLote('b1', IMP, {
      linhas: [
        linha(2, '11987654321', { email: 'outra@x.com', aniversario: '15/03/1990', observacoes: 'Total gasto: R$ 350,00' }),
        linha(3, '11912345678', { aniversario: '1990-03-15' }),
      ],
      aceitarSemCampo: false,
    }, HOJE);
    expect(r).toMatchObject({ cadastradas: 1, completadas: 1, repetidas: 0, comProblema: 0 });
    expect(tx.client.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { birthDate: new Date('1990-03-15T00:00:00Z'), notes: 'Total gasto: R$ 350,00' },
    });
    expect(tx.client.createMany.mock.calls[0][0].data[0].birthDate).toEqual(new Date('1990-03-15T00:00:00Z'));
    expect(r.linhas.map((l) => l.status)).toEqual(['existe', 'nova']);
  });

  it('existente sem nada a completar não é atualizada', async () => {
    const r = await importacaoService.gravarLote('b1', IMP, { linhas: [linha(2, '11987654321')], aceitarSemCampo: false }, HOJE);
    expect(tx.client.update).not.toHaveBeenCalled();
    expect(r).toMatchObject({ cadastradas: 0, completadas: 0 });
  });

  it('cliente criada por esta mesma importação conta como repetida e não completa nada', async () => {
    tx.client.findMany.mockResolvedValue([existente({ importacaoId: IMP })]);
    const r = await importacaoService.gravarLote('b1', IMP, { linhas: [linha(2, '11987654321', { email: 'a@b.com' })], aceitarSemCampo: false }, HOJE);
    expect(r.repetidas).toBe(1);
    expect(tx.client.update).not.toHaveBeenCalled();
  });

  it('o mesmo telefone duas vezes no lote: só a primeira entra', async () => {
    const r = await importacaoService.gravarLote('b1', IMP, { linhas: [linha(2, '11912345678'), linha(3, '11 91234-5678')], aceitarSemCampo: false }, HOJE);
    expect(r).toMatchObject({ cadastradas: 1, repetidas: 1 });
    expect(tx.client.createMany.mock.calls[0][0].data).toHaveLength(1);
  });

  it('soma os totais na importação', async () => {
    await importacaoService.gravarLote('b1', IMP, { linhas: [linha(2, '11912345678'), linha(3, '1')], aceitarSemCampo: false }, HOJE);
    expect(tx.clientImportacao.update).toHaveBeenCalledWith({
      where: { id: IMP },
      data: {
        cadastradas: { increment: 1 }, completadas: { increment: 0 },
        repetidas: { increment: 0 }, comProblema: { increment: 1 },
      },
    });
  });

  it('importação de outro salão ou já desfeita → NotFoundError', async () => {
    tx.clientImportacao.findFirst.mockResolvedValue(null);
    await expect(importacaoService.gravarLote('b1', IMP, { linhas: [linha(2, '11912345678')], aceitarSemCampo: false }, HOJE))
      .rejects.toBeInstanceOf(NotFoundError);
    expect(tx.clientImportacao.findFirst.mock.calls[0][0].where).toEqual({ id: IMP, businessId: 'b1', desfeitaEm: null });
  });

  it('trava o salão antes de ler os telefones, dentro da transação', async () => {
    await importacaoService.gravarLote('b1', IMP, { linhas: [linha(2, '11912345678')], aceitarSemCampo: false }, HOJE);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(ordem).toEqual(['trava', 'leitura']);
    const [partes, ...valores] = tx.$executeRaw.mock.calls[0];
    expect((partes as string[]).join('?')).toContain('pg_advisory_xact_lock(hashtext(');
    expect(valores).toEqual(['b1']);
  });
});

describe('criar', () => {
  it('grava o arquivo, o total e quem importou', async () => {
    db.clientImportacao.create.mockResolvedValue({ id: IMP });
    expect(await importacaoService.criar('b1', 'u1', { arquivo: 'clientes.xlsx', totalLinhas: 10 })).toEqual({ id: IMP });
    expect(db.clientImportacao.create).toHaveBeenCalledWith({
      data: { businessId: 'b1', userId: 'u1', arquivo: 'clientes.xlsx', totalLinhas: 10 }, select: { id: true },
    });
  });
});

describe('ultima e desfazer', () => {
  const CRIADA = new Date('2026-12-20T12:00:00Z');
  const imp = (o: Record<string, unknown> = {}) => ({
    id: IMP, arquivo: 'clientes.xlsx', createdAt: CRIADA, cadastradas: 15, completadas: 2, comProblema: 1, desfeitaEm: null, ...o,
  });
  const SETE_DIAS = 7 * 86_400_000;

  it('ultima devolve a mais recente do salão', async () => {
    tx.clientImportacao.findFirst.mockResolvedValue(imp());
    const r = await importacaoService.ultima('b1', new Date(CRIADA.getTime() + SETE_DIAS - 3_600_000));
    expect(r).toEqual({
      id: IMP, arquivo: 'clientes.xlsx', criadaEm: CRIADA.toISOString(), cadastradas: 15, completadas: 2, comProblema: 1,
      desfeitaEm: null, podeDesfazer: true,
    });
    expect(tx.clientImportacao.findFirst.mock.calls[0][0]).toMatchObject({ where: { businessId: 'b1' }, orderBy: { createdAt: 'desc' } });
  });

  it('com 7 dias completos não pode mais desfazer', async () => {
    tx.clientImportacao.findFirst.mockResolvedValue(imp());
    expect((await importacaoService.ultima('b1', new Date(CRIADA.getTime() + SETE_DIAS)))!.podeDesfazer).toBe(false);
  });

  it('sem cadastradas ou já desfeita não pode desfazer', async () => {
    tx.clientImportacao.findFirst.mockResolvedValue(imp({ cadastradas: 0 }));
    expect((await importacaoService.ultima('b1', CRIADA))!.podeDesfazer).toBe(false);
    tx.clientImportacao.findFirst.mockResolvedValue(imp({ desfeitaEm: CRIADA }));
    expect((await importacaoService.ultima('b1', CRIADA))!.podeDesfazer).toBe(false);
  });

  it('sem importação devolve null', async () => {
    tx.clientImportacao.findFirst.mockResolvedValue(null);
    expect(await importacaoService.ultima('b1', CRIADA)).toBeNull();
  });

  it('desfazer remove só quem não tem movimento e diz quantas ficaram', async () => {
    tx.clientImportacao.findFirst.mockResolvedValue(imp());
    tx.client.count.mockResolvedValue(15);
    tx.client.deleteMany.mockResolvedValue({ count: 12 });
    const agora = new Date(CRIADA.getTime() + 86_400_000);
    expect(await importacaoService.desfazer('b1', IMP, agora)).toEqual({ removidas: 12, ficaram: 3 });
    const where = tx.client.deleteMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      businessId: 'b1', importacaoId: IMP,
      appointments: { none: {} }, comandas: { none: {} }, clubeContratos: { none: {} }, whatsappEnvios: { none: {} },
      whatsappConversations: { none: {} }, photos: { none: {} }, consents: { none: {} }, waitlistEntries: { none: {} },
      technicalSheet: { is: null },
    });
    expect(where.tags).toBeUndefined();
    expect(tx.client.count).toHaveBeenCalledWith({ where: { businessId: 'b1', importacaoId: IMP } });
    expect(tx.clientImportacao.update).toHaveBeenCalledWith({ where: { id: IMP }, data: { desfeitaEm: agora } });
    expect(db.$transaction).toHaveBeenCalled();
  });

  it.each([
    ['outra que não a última', imp({ id: 'outra' }), CRIADA],
    ['já desfeita', imp({ desfeitaEm: CRIADA }), CRIADA],
    ['com 7 dias', imp(), new Date(CRIADA.getTime() + SETE_DIAS)],
    ['de outro salão (nenhuma)', null, CRIADA],
  ])('desfazer %s → ConflictError', async (_n, ultima, agora) => {
    tx.clientImportacao.findFirst.mockResolvedValue(ultima);
    const { ConflictError } = await import('../utils/errors.js');
    const p = importacaoService.desfazer('b1', IMP, agora as Date);
    await expect(p).rejects.toBeInstanceOf(ConflictError);
    await expect(importacaoService.desfazer('b1', IMP, agora as Date)).rejects.toThrow('Esta importação não pode mais ser desfeita.');
    expect(tx.client.deleteMany).not.toHaveBeenCalled();
  });
});

describe('correções da revisão', () => {
  it('ultima e desfazer ignoram importações que não cadastraram ninguém', async () => {
    tx.clientImportacao.findFirst.mockResolvedValue(null);
    await importacaoService.ultima('b1', HOJE);
    expect(tx.clientImportacao.findFirst.mock.calls[0][0].where).toEqual({ businessId: 'b1', cadastradas: { gt: 0 } });
    tx.clientImportacao.findFirst.mockResolvedValue({ id: IMP, createdAt: HOJE, desfeitaEm: null });
    tx.client.count.mockResolvedValue(1);
    tx.client.deleteMany.mockResolvedValue({ count: 1 });
    await importacaoService.desfazer('b1', IMP, HOJE);
    expect(tx.clientImportacao.findFirst.mock.calls[1][0].where).toEqual({ businessId: 'b1', cadastradas: { gt: 0 } });
  });

  it('desfazer trava o salão e tem prazo de 30 s', async () => {
    tx.clientImportacao.findFirst.mockResolvedValue({ id: IMP, createdAt: HOJE, desfeitaEm: null });
    tx.client.count.mockResolvedValue(0);
    tx.client.deleteMany.mockResolvedValue({ count: 0 });
    await importacaoService.desfazer('b1', IMP, HOJE);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(db.$transaction.mock.calls[0][1]).toEqual({ timeout: 30_000 });
  });
});

