import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const lib = vi.hoisted(() => ({ ultimaImportacao: vi.fn(), desfazerImportacao: vi.fn() }));
vi.mock('@/lib/importacaoClientes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/importacaoClientes')>()),
  ...lib,
}));

const { UltimaImportacao } = await import('../UltimaImportacao');

const ULTIMA = {
  id: 'i1', arquivo: 'clientes.xlsx', criadaEm: '2026-12-24T15:00:00.000Z', cadastradas: 15, completadas: 2, comProblema: 1,
  desfeitaEm: null, podeDesfazer: true,
};

beforeEach(() => vi.clearAllMocks());

describe('UltimaImportacao', () => {
  it('desfaz depois de confirmar e diz quantas ficaram', async () => {
    lib.ultimaImportacao.mockResolvedValue(ULTIMA);
    lib.desfazerImportacao.mockResolvedValue({ removidas: 12, ficaram: 3 });
    const onDesfez = vi.fn();
    render(<UltimaImportacao versao={0} onDesfez={onDesfez} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Desfazer esta importação' }));
    expect(lib.desfazerImportacao).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Desfazer' }));
    expect(await screen.findByText('12 clientes removidas. 3 ficaram porque já têm agendamento ou mensagem.')).toBeInTheDocument();
    expect(lib.desfazerImportacao).toHaveBeenCalledWith('i1');
    expect(onDesfez).toHaveBeenCalled();
  });

  it('sem poder desfazer, não mostra o botão', async () => {
    lib.ultimaImportacao.mockResolvedValue({ ...ULTIMA, podeDesfazer: false });
    render(<UltimaImportacao versao={0} onDesfez={vi.fn()} />);
    await screen.findByTestId('ultima-importacao-carregada');
    expect(screen.queryByRole('button', { name: 'Desfazer esta importação' })).not.toBeInTheDocument();
  });

  it('sem importação não mostra nada', async () => {
    lib.ultimaImportacao.mockResolvedValue(null);
    render(<UltimaImportacao versao={0} onDesfez={vi.fn()} />);
    await screen.findByTestId('ultima-importacao-carregada');
    expect(screen.queryByText(/clientes.xlsx/)).not.toBeInTheDocument();
  });
});
