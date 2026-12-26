import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const lib = vi.hoisted(() => ({
  previaImportacao: vi.fn(), criarImportacao: vi.fn(), gravarLote: vi.fn(),
}));
const leitura = vi.hoisted(() => ({ lerPlanilha: vi.fn() }));
vi.mock('@/lib/importacaoClientes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/importacaoClientes')>()),
  ...lib,
}));
vi.mock('@/lib/lerPlanilha', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/lerPlanilha')>()),
  ...leitura,
}));

const { ImportarClientesModal } = await import('../ImportarClientesModal');

const abrir = (onImportou = vi.fn(), onFechar = vi.fn()) => {
  render(<ImportarClientesModal aberto onFechar={onFechar} onImportou={onImportou} />);
  return { onImportou, onFechar };
};
const escolherArquivo = () => {
  fireEvent.change(screen.getByLabelText('Arquivo da planilha'), { target: { files: [new File(['x'], 'clientes.xlsx')] } });
};
type Res = { linha: number; status: string; motivos: string[]; telefone: string | null };
const ecoPrevia = (fn: (l: { linha: number; telefone: string }) => Partial<Res> = () => ({})) =>
  lib.previaImportacao.mockImplementation(async (linhas: { linha: number; telefone: string }[]) =>
    linhas.map((l) => ({ linha: l.linha, status: 'nova', motivos: [], telefone: `55${l.telefone}`, ...fn(l) })));

beforeEach(() => {
  vi.clearAllMocks();
  leitura.lerPlanilha.mockResolvedValue({
    cabecalho: ['Cliente', 'Celular', 'Total gasto'],
    linhas: [['Ana', '11900000001', '10'], ['Bia', '11900000002', ''], ['Cris', '11900000003', ''], ['Duda', '123', '']],
  });
});

describe('ImportarClientesModal', () => {
  it('sem colunas de nome e telefone não deixa continuar', async () => {
    leitura.lerPlanilha.mockResolvedValue({ cabecalho: ['Coisa', 'Outra'], linhas: [['a', 'b']] });
    abrir();
    escolherArquivo();
    expect(await screen.findByRole('button', { name: 'Continuar' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Campo da coluna Coisa'), { target: { value: 'nome' } });
    fireEvent.change(screen.getByLabelText('Campo da coluna Outra'), { target: { value: 'telefone' } });
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeEnabled();
  });

  it('mostra a prévia com os números e o motivo', async () => {
    ecoPrevia((l) => (l.linha === 3 ? { status: 'existe' } : l.linha === 5 ? { status: 'problema', motivos: ['telefone_invalido'], telefone: null } : {}));
    abrir();
    escolherArquivo();
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar' }));
    expect(await screen.findByText('2 novas')).toBeInTheDocument();
    expect(screen.getByText('1 já existe')).toBeInTheDocument();
    expect(screen.getByText('1 com problema')).toBeInTheDocument();
    expect(screen.getByText(/Linha 5: Telefone inválido/)).toBeInTheDocument();
  });

  it('telefone repetido entre lotes conta como repetida', async () => {
    const linhas = Array.from({ length: 501 }, (_, i) => [`Cliente ${i}`, `119${String(i).padStart(8, '0')}`]);
    linhas[500][1] = linhas[0][1];
    leitura.lerPlanilha.mockResolvedValue({ cabecalho: ['Nome', 'Celular'], linhas });
    ecoPrevia();
    abrir();
    escolherArquivo();
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar' }));
    expect(await screen.findByText('1 repetida')).toBeInTheDocument();
    expect(screen.getByText('500 novas')).toBeInTheDocument();
    expect(lib.previaImportacao).toHaveBeenCalledTimes(2);
    expect(lib.previaImportacao.mock.calls[0][0]).toHaveLength(500);
  });

  it('importa em lotes, uma importação só mesmo com dois cliques', async () => {
    ecoPrevia((l) => (l.linha === 2 ? { motivos: ['email_invalido'] } : {}));
    lib.criarImportacao.mockResolvedValue({ id: 'i1' });
    lib.gravarLote.mockResolvedValue({ cadastradas: 4, completadas: 0, repetidas: 0, comProblema: 0, linhas: [] });
    const { onImportou } = abrir();
    escolherArquivo();
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar' }));
    fireEvent.click(await screen.findByLabelText('Importar mesmo assim, sem o campo com problema'));
    const botao = screen.getByRole('button', { name: 'Importar' });
    fireEvent.click(botao);
    fireEvent.click(botao);
    expect(await screen.findByText(/4 clientes cadastradas/)).toBeInTheDocument();
    expect(lib.criarImportacao).toHaveBeenCalledTimes(1);
    expect(lib.criarImportacao).toHaveBeenCalledWith('clientes.xlsx', 4);
    expect(lib.gravarLote).toHaveBeenCalledTimes(1);
    expect(lib.gravarLote.mock.calls[0][0]).toBe('i1');
    expect(lib.gravarLote.mock.calls[0][2]).toBe(true);
    expect(lib.gravarLote.mock.calls[0][1][0]).toMatchObject({ linha: 2, nome: 'Ana', telefone: '11900000001' });
    fireEvent.click(screen.getByRole('button', { name: 'Concluir' }));
    expect(onImportou).toHaveBeenCalled();
  });

  it('erro no meio avisa para subir de novo', async () => {
    ecoPrevia();
    lib.criarImportacao.mockResolvedValue({ id: 'i1' });
    lib.gravarLote.mockRejectedValue(new Error('rede'));
    abrir();
    escolherArquivo();
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Importar' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(
      'A importação parou no meio. Suba o mesmo arquivo de novo: quem já entrou não será duplicada.',
    ));
  });

  it('erro de leitura aparece na tela', async () => {
    leitura.lerPlanilha.mockRejectedValue(new Error('Não achamos dados nesta planilha.'));
    abrir();
    escolherArquivo();
    expect(await screen.findByRole('alert')).toHaveTextContent('Não achamos dados nesta planilha.');
  });

  it('tentar de novo depois do erro continua a mesma importação', async () => {
    ecoPrevia();
    lib.criarImportacao.mockResolvedValue({ id: 'i1' });
    lib.gravarLote.mockRejectedValueOnce(new Error('rede'))
      .mockResolvedValue({ cadastradas: 4, completadas: 0, repetidas: 0, comProblema: 0, linhas: [] });
    abrir();
    escolherArquivo();
    fireEvent.click(await screen.findByRole('button', { name: 'Continuar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Importar' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Importar' }));
    expect(await screen.findByText(/4 clientes cadastradas/)).toBeInTheDocument();
    expect(lib.criarImportacao).toHaveBeenCalledTimes(1);
    expect(lib.gravarLote).toHaveBeenCalledTimes(2);
    expect(lib.gravarLote.mock.calls[1][0]).toBe('i1');
  });
});
