import { vi, describe, it, expect, beforeEach } from 'vitest';

const repo = vi.hoisted(() => ({
  embaixadorPorApelido: vi.fn(),
  gravarNoPendente: vi.fn(),
  doPendente: vi.fn(),
  contatosDoEmbaixador: vi.fn(),
  inserir: vi.fn(),
  ligarEmbaixadorPeloEmail: vi.fn(),
}));
const log = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('../modules/indicacoes/indicacoes.repository.js', () => ({ indicacoesRepository: repo }));
vi.mock('../utils/logger.js', () => ({ default: log }));

const { indicacoesService } = await import('../modules/indicacoes/indicacoes.service.js');

const negocio = { pendenteId: 'pend-1', businessId: 'biz-1', email: 'nova@x.com', whatsapp: '11977776666', cpfCnpj: '52998224725' };

beforeEach(() => {
  vi.resetAllMocks();
  repo.embaixadorPorApelido.mockResolvedValue({ id: 'emb-1', nome: 'Ana Souza', apelido: 'ana' });
  repo.doPendente.mockResolvedValue({ embaixadorId: 'emb-1', origem: 'link' });
  repo.contatosDoEmbaixador.mockResolvedValue([{ email: 'ana@x.com', whatsapp: '11988887777', cpfCnpj: null }]);
});

describe('conferir código', () => {
  it('normaliza e devolve só o apelido e o primeiro nome', async () => {
    expect(await indicacoesService.conferir(' ANA ')).toEqual({ apelido: 'ana', nome: 'Ana' });
    expect(repo.embaixadorPorApelido).toHaveBeenCalledWith('ana');
  });
  it('apelido fora do formato nem consulta o banco', async () => {
    expect(await indicacoesService.conferir('!!')).toBeNull();
    expect(repo.embaixadorPorApelido).not.toHaveBeenCalled();
  });
});

describe('guardar no cadastro pendente', () => {
  it('código de embaixador ativo', async () => {
    await indicacoesService.guardarNoPendente('pend-1', 'ana', 'link');
    expect(repo.gravarNoPendente).toHaveBeenCalledWith('pend-1', 'emb-1', 'link');
  });
  it('origem ausente vale como código digitado', async () => {
    await indicacoesService.guardarNoPendente('pend-1', 'ana', undefined);
    expect(repo.gravarNoPendente).toHaveBeenCalledWith('pend-1', 'emb-1', 'codigo');
  });
  it('refazer o cadastro sem código, ou com código desconhecido, apaga a indicação anterior', async () => {
    await indicacoesService.guardarNoPendente('pend-1', undefined, undefined);
    repo.embaixadorPorApelido.mockResolvedValue(null);
    await indicacoesService.guardarNoPendente('pend-1', 'ninguem', 'codigo');
    expect(repo.gravarNoPendente.mock.calls).toEqual([['pend-1', null, null], ['pend-1', null, null]]);
  });
  it('banco fora do ar não derruba o cadastro', async () => {
    repo.gravarNoPendente.mockRejectedValue(new Error('caiu'));
    await expect(indicacoesService.guardarNoPendente('pend-1', 'ana', 'link')).resolves.toBeUndefined();
    expect(log.error).toHaveBeenCalled();
  });
});

describe('registrar no negócio novo', () => {
  it('indicação válida com 30%', async () => {
    await indicacoesService.registrarDoCadastro(negocio);
    expect(repo.inserir).toHaveBeenCalledWith({
      embaixadorId: 'emb-1', businessId: 'biz-1', origem: 'link', situacao: 'valida', motivo: null, descontoPercentual: 30,
    });
  });
  it('mesmo WhatsApp do embaixador: registra sem desconto e com o motivo', async () => {
    await indicacoesService.registrarDoCadastro({ ...negocio, whatsapp: '+55 (11) 98888-7777' });
    expect(repo.inserir).toHaveBeenCalledWith(
      expect.objectContaining({ situacao: 'autoindicacao', motivo: 'whatsapp', descontoPercentual: 0 }),
    );
  });
  it('sem indicação não grava, mas liga o embaixador de mesmo e-mail ao negócio', async () => {
    repo.doPendente.mockResolvedValue(null);
    await indicacoesService.registrarDoCadastro(negocio);
    expect(repo.inserir).not.toHaveBeenCalled();
    expect(repo.ligarEmbaixadorPeloEmail).toHaveBeenCalledWith('biz-1', 'nova@x.com');
  });
  it('erro ao registrar não impede a conta, nem a ligação do embaixador', async () => {
    repo.inserir.mockRejectedValue(new Error('caiu'));
    await expect(indicacoesService.registrarDoCadastro(negocio)).resolves.toBeUndefined();
    expect(repo.ligarEmbaixadorPeloEmail).toHaveBeenCalled();
    expect(log.error).toHaveBeenCalled();
  });
});
